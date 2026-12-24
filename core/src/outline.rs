//! The outline a shape carries itself (0.3.89: with formulas and arcs; freeforms since 0.3.2x):
//! vertices 0x145, segments 0x146 and formulas 0x156, drawn in the box 0x140-0x143, turned into
//! an SVG path of lines and curves in that box. The format is Microsoft's published one
//! ([MS-ODRAW] pVertices, pSegmentInfo, pGuides). Publisher writes it for freeforms, and for
//! shapes of its designs that it cuts (a circle hanging over the edge of the page).

use crate::model::Path;
use std::collections::HashMap;

/// A property array: number of items, items allocated, size of one, then the items.
pub fn mso_array(b: &[u8]) -> Option<(usize, &[u8])> {
    let n = u16::from_le_bytes([*b.first()?, *b.get(1)?]) as usize;
    let cb = match u16::from_le_bytes([*b.get(4)?, *b.get(5)?]) {
        0xfff0 => 4,
        v => v as usize,
    };
    if n == 0 || cb == 0 || b.len() < 6 + n * cb {
        return None;
    }
    Some((cb, &b[6..6 + n * cb]))
}

/// The values of a shape's formulas. A parameter is a number, or names a property (the box's
/// edges 0x140-0x143, the adjustments 0x147-0x14e) or an earlier formula (0x400 and up).
fn guides(raw: &[u8], prop: &dyn Fn(u16) -> f64) -> Vec<f64> {
    let mut g: Vec<f64> = Vec::new();
    const DEG: f64 = 65536.0;
    for f in raw.chunks_exact(8).take(128) {
        let w = |i: usize| u16::from_le_bytes([f[i * 2], f[i * 2 + 1]]);
        let op = w(0) & 0x1fff;
        let p = |i: usize| -> f64 {
            let v = w(i + 1);
            if w(0) & (0x2000 << i) == 0 {
                v as i16 as f64
            } else if v >= 0x400 {
                g.get(v as usize - 0x400).copied().unwrap_or(0.0)
            } else {
                prop(v)
            }
        };
        let (a, b, c) = (p(0), p(1), p(2));
        let v = match op {
            0 => a + b - c,
            1 => a * b / if c == 0.0 { 1.0 } else { c },
            2 => (a + b) / 2.0,
            3 => a.abs(),
            4 => a.min(b),
            5 => a.max(b),
            6 => if a > 0.0 { b } else { c },
            7 => (a * a + b * b + c * c).sqrt(),
            8 => b.atan2(a).to_degrees() * DEG,
            9 => a * (b / DEG).to_radians().sin(),
            10 => a * (b / DEG).to_radians().cos(),
            11 => a * c.atan2(b).cos(),
            12 => a * c.atan2(b).sin(),
            13 => a.max(0.0).sqrt(),
            14 => a + (b - c) * DEG,
            15 => c * (1.0 - (a / if b == 0.0 { 1.0 } else { b }).powi(2)).max(0.0).sqrt(),
            16 => a * (b / DEG).to_radians().tan(),
            _ => 0.0,
        };
        g.push(if v.is_finite() { v } else { 0.0 });
    }
    g
}

type P = (f64, f64);

fn put(d: &mut String, cmd: char, p: &[P]) {
    d.push(cmd);
    let r = |v: f64| (v * 100.0).round() / 100.0 + 0.0; // (never -0)
    for (x, y) in p {
        d.push_str(&format!("{} {} ", r(*x), r(*y)));
    }
}

/// An arc of the ellipse in the box `a`-`b`, from the direction of `s` to the direction of `e`,
/// as curves of a quarter turn at most.
fn arc(d: &mut String, a: P, b: P, s: P, e: P, clockwise: bool, join: bool) {
    let (cx, cy, rx, ry) = ((a.0 + b.0) / 2.0, (a.1 + b.1) / 2.0, (b.0 - a.0).abs() / 2.0, (b.1 - a.1).abs() / 2.0);
    if rx <= 0.0 || ry <= 0.0 {
        return put(d, if join { 'L' } else { 'M' }, &[s]);
    }
    let angle = |p: P| ((p.1 - cy) / ry).atan2((p.0 - cx) / rx);
    let (t0, t1) = (angle(s), angle(e));
    let full = std::f64::consts::TAU;
    // (y runs down the page: a growing angle goes clockwise)
    let mut sweep = if clockwise { (t1 - t0).rem_euclid(full) } else { -(t0 - t1).rem_euclid(full) };
    if sweep.abs() < 1e-9 {
        sweep = if clockwise { full } else { -full };
    }
    let at = |t: f64| (cx + rx * t.cos(), cy + ry * t.sin());
    put(d, if join { 'L' } else { 'M' }, &[at(t0)]);
    let n = (sweep.abs() / std::f64::consts::FRAC_PI_2 - 1e-6).ceil().max(1.0);
    let step = sweep / n;
    let k = 4.0 / 3.0 * (step / 4.0).tan();
    for i in 0..n as usize {
        let (u, v) = (t0 + step * i as f64, t0 + step * (i + 1) as f64);
        let (p, q) = (at(u), at(v));
        put(d, 'C', &[(p.0 - k * rx * u.sin(), p.1 + k * ry * u.cos()), (q.0 + k * rx * v.sin(), q.1 - k * ry * v.cos()), q]);
    }
}

/// `strict`: nothing unless every part of the outline is understood (a shape that has a usual
/// outline to fall back on).
pub fn outline(props: &HashMap<u16, u32>, complex: &HashMap<u16, Vec<u8>>, strict: bool) -> Option<Path> {
    let (cb, raw) = mso_array(complex.get(&0x145)?)?;
    let geo_v = |id: u16, d: i32| props.get(&id).map(|v| *v as i32).unwrap_or(d) as f64;
    let geo = [geo_v(0x140, 0), geo_v(0x141, 0), geo_v(0x142, 21600), geo_v(0x143, 21600)];
    if !(geo[2] > geo[0] && geo[3] > geo[1]) {
        return None;
    }
    let prop = |id: u16| match id {
        0x140..=0x143 => geo[id as usize - 0x140],
        _ => geo_v(id, 0),
    };
    let g = complex.get(&0x156).and_then(|b| mso_array(b)).filter(|(cb, _)| *cb == 8).map(|(_, raw)| guides(raw, &prop)).unwrap_or_default();
    // a coordinate 0x8000nnnn is the value of formula nnnn
    let mut known = true;
    let mut coord = |v: u32| {
        if v & 0xffff_0000 == 0x8000_0000 {
            g.get((v & 0xffff) as usize).copied().unwrap_or_else(|| {
                known = false;
                0.0
            })
        } else {
            v as i32 as f64
        }
    };
    let pts: Vec<P> = match cb {
        8 => raw.chunks_exact(8).map(|c| (coord(u32::from_le_bytes([c[0], c[1], c[2], c[3]])), coord(u32::from_le_bytes([c[4], c[5], c[6], c[7]])))).collect(),
        4 => raw.chunks_exact(4).map(|c| (i16::from_le_bytes([c[0], c[1]]) as f64, i16::from_le_bytes([c[2], c[3]]) as f64)).collect(),
        _ => return None,
    };
    if pts.len() < 2 || (strict && !known) {
        return None;
    }
    let segs: Vec<u16> = complex.get(&0x146).and_then(|b| mso_array(b)).filter(|(cb, _)| *cb == 2).map(|(_, raw)| raw.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect()).unwrap_or_default();
    let mut d = String::new();
    let mut i = 0;
    let mut open = false;
    for v in &segs {
        let n = (v & 0x1fff).max(1) as usize;
        match v >> 13 {
            kind @ (0 | 1) => {
                let per = if kind == 0 { 1 } else { 3 };
                for _ in 0..n {
                    if i + per > pts.len() {
                        break;
                    }
                    if !open {
                        // (a path that doesn't start with a move starts at its last point)
                        put(&mut d, 'M', &pts[i.saturating_sub(1)..i.max(1)]);
                        open = true;
                    }
                    put(&mut d, if kind == 0 { 'L' } else { 'C' }, &pts[i..i + per]);
                    i += per;
                }
            }
            2 => {
                if i < pts.len() {
                    put(&mut d, 'M', &pts[i..i + 1]);
                    i += 1;
                    open = true;
                }
            }
            3 => {
                if open {
                    d.push('Z');
                }
            }
            4 => open = false,
            5 => {
                let (code, n) = ((v >> 8) & 0x1f, (v & 0xff) as usize);
                match code {
                    // arcs: the box of the ellipse (two points), where it starts and where it ends;
                    // 3 and 5 are joined to the line so far, 5 and 6 go clockwise
                    3..=6 => {
                        for k in 0..n / 4 {
                            let Some(q) = pts.get(i + k * 4..i + k * 4 + 4) else { break };
                            arc(&mut d, q[0], q[1], q[2], q[3], code >= 5, open && (code == 3 || code == 5));
                            open = true;
                        }
                    }
                    // (no fill, no line and the like draw nothing themselves)
                    10..=16 => {}
                    _ if strict => return None,
                    _ => {}
                }
                i += n;
            }
            _ if strict => return None,
            _ => i += (v & 0xff) as usize,
        }
    }
    if segs.is_empty() {
        put(&mut d, 'M', &pts[..1]);
        put(&mut d, 'L', &pts[1..]);
    }
    let d = d.trim().to_string();
    (d.len() >= 3).then_some(Path { d, geo, ..Default::default() })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn array(cb: u16, items: &[u8]) -> Vec<u8> {
        let n = (items.len() / cb as usize) as u16;
        [n.to_le_bytes(), n.to_le_bytes(), cb.to_le_bytes()].concat().into_iter().chain(items.iter().copied()).collect()
    }
    /// 0.3.89: half a circle, its flat side at a place worked out by formulas: the ellipse
    /// function gives where the cut meets the circle.
    #[test]
    fn a_cut_circle() {
        let f = |op: u16, p: [u16; 3]| [op.to_le_bytes(), p[0].to_le_bytes(), p[1].to_le_bytes(), p[2].to_le_bytes()].concat();
        // g0 = the adjustment; g1 = the height of the circle there; g2 = -g1
        let g = [f(0x2000, [0x147, 0, 0]), f(15 | 0x2000, [0x400, 1000, 1000]), f(0x8000, [0, 0, 0x401])].concat();
        let pt = |x: u32, y: u32| [x.to_le_bytes(), y.to_le_bytes()].concat();
        let neg = (-1000i32) as u32;
        let v = [pt(neg, neg), pt(1000, 1000), pt(0x8000_0000, 0x8000_0002), pt(0x8000_0000, 0x8000_0001)].concat();
        let segs: Vec<u8> = [0xa604u16, 0x6001, 0x8000].iter().flat_map(|s| s.to_le_bytes()).collect();
        let mut props: HashMap<u16, u32> = [(0x140, neg), (0x141, neg), (0x142, 1000), (0x143, 1000), (0x147, 600)].into();
        let mut complex: HashMap<u16, Vec<u8>> = [(0x145, array(8, &v)), (0x146, array(2, &segs)), (0x156, array(8, &g))].into();
        let p = outline(&props, &complex, true).unwrap();
        assert!(p.d.starts_with("M600 -800 C") && p.d.ends_with("600 800 Z"), "{}", p.d);
        // cut through the middle: from the top to the bottom, by the right
        props.insert(0x147, 0);
        let p = outline(&props, &complex, true).unwrap();
        assert!(p.d.starts_with("M0 -1000 C") && p.d.contains(" 1000 0 C") && p.d.ends_with("0 1000 Z"), "{}", p.d);
        // a formula that isn't there: not drawn from guesses
        complex.remove(&0x156);
        assert!(outline(&props, &complex, true).is_none());
    }
}
