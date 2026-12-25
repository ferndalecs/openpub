//! Reader for Microsoft Publisher .pub files (Publisher 2003 and later, best effort for others).
//!
//! A .pub file is an OLE compound file holding:
//! * `Contents` – document/page/shape chunks (page size, page list, colour scheme),
//! * `Escher/EscherStm` (+ `EscherDelayStm`) – Office drawing records: shapes, positions, colours, pictures,
//! * `Quill/QuillSub/CONTENTS` – the text stories with character and paragraph formatting.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Read;

const EMU_PER_PT: f64 = 12700.0;

fn u16_at(d: &[u8], o: usize) -> Option<u16> {
    d.get(o..o + 2).map(|b| u16::from_le_bytes([b[0], b[1]]))
}
fn u32_at(d: &[u8], o: usize) -> Option<u32> {
    d.get(o..o + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
}
fn i32_at(d: &[u8], o: usize) -> Option<i32> {
    u32_at(d, o).map(|v| v as i32)
}

// ---------------------------------------------------------------------------------------------
// The tagged block format shared by `Contents` and the Quill text stream.

#[derive(Clone, Debug)]
enum BVal {
    None,
    Int(u32),
    Bytes(Vec<u8>),
    Str(String),
    List(Vec<Block>),
}

#[derive(Clone, Debug)]
struct Block {
    id: u8,
    ty: u8,
    val: BVal,
    /// Where the block's data sits in the stream (after its length field for variable-length blocks).
    span: (usize, usize),
}

fn block_len(ty: u8) -> i32 {
    match ty {
        0x78 | 0x05 | 0x08 | 0x0a => 0,
        0x10 | 0x12 | 0x18 | 0x1a | 0x07 => 2,
        0x20 | 0x22 | 0x58 | 0x68 | 0x70 | 0xb8 => 4,
        0x28 => 8,
        0x38 => 16,
        0x48 => 24,
        0xc0 | 0x80 | 0x82 | 0x88 | 0x8a | 0x90 | 0x98 | 0xa0 => -1,
        _ => 0,
    }
}

fn parse_blocks(d: &[u8], mut o: usize, end: usize, depth: u32) -> Vec<Block> {
    let mut out = Vec::new();
    let end = end.min(d.len());
    while o + 2 <= end {
        let id = d[o];
        let ty = d[o + 1];
        let p = o + 2;
        let l = block_len(ty);
        if l < 0 {
            let Some(len) = u32_at(d, p) else { break };
            let len = len as usize;
            if len < 4 || p + len > end {
                break;
            }
            let val = if ty == 0xc0 {
                BVal::Str(utf16(&d[p + 4..p + len]))
            } else if depth < 12 {
                BVal::List(parse_blocks(d, p + 4, p + len, depth + 1))
            } else {
                BVal::None
            };
            out.push(Block { id, ty, val, span: (p + 4, p + len) });
            o = p + len;
        } else {
            let l = l as usize;
            if p + l > end {
                break;
            }
            let val = match l {
                0 => BVal::None,
                2 => BVal::Int(u16_at(d, p).unwrap() as u32),
                4 => BVal::Int(u32_at(d, p).unwrap()),
                _ => BVal::Bytes(d[p..p + l].to_vec()),
            };
            out.push(Block { id, ty, val, span: (p, p + l) });
            o = p + l;
        }
    }
    out
}

fn utf16(b: &[u8]) -> String {
    let u: Vec<u16> = b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
    String::from_utf16_lossy(&u).trim_end_matches('\0').to_string()
}

fn find<'a>(bs: &'a [Block], id: u8) -> Option<&'a Block> {
    bs.iter().find(|b| b.id == id)
}
fn int(bs: &[Block], id: u8) -> Option<u32> {
    match find(bs, id).map(|b| &b.val) {
        Some(BVal::Int(v)) => Some(*v),
        _ => None,
    }
}
fn list<'a>(bs: &'a [Block], id: u8) -> Option<&'a [Block]> {
    match find(bs, id).map(|b| &b.val) {
        Some(BVal::List(l)) => Some(l.as_slice()),
        _ => None,
    }
}
fn has(bs: &[Block], id: u8) -> bool {
    find(bs, id).is_some()
}

/// Reads a chunk: a u32 length followed by blocks.
fn chunk_blocks(d: &[u8], off: usize) -> Vec<Block> {
    match u32_at(d, off) {
        Some(len) if len >= 4 => parse_blocks(d, off + 4, off + len as usize, 0),
        _ => Vec::new(),
    }
}
// ---------------------------------------------------------------------------------------------
// Escher (Office drawing) stream

#[derive(Clone, Debug, Default)]
struct EShape {
    spid: u32,
    shape_type: u16,
    flags: u32,
    props: HashMap<u16, u32>,
    complex: HashMap<u16, Vec<u8>>,
    anchor: Option<[i32; 4]>,
    /// For an object on the scratch area: measured from the page's right (1) or bottom (2) edge.
    edges: u32,
    child_anchor: Option<[i32; 4]>,
    group_rect: Option<[i32; 4]>,
    seq: Option<u32>,
    text_id: Option<u32>,
    children: Vec<EShape>,
    /// (record type, instance, offset of body, length) of every record in the shape container
    recs: Vec<(u16, u16, usize, usize)>,
    /// For the hidden shapes that style table cells: (table chunk seq, cell index).
    cell_ref: Option<(u32, u32)>,
    /// For the hidden shapes that draw table borders: (table chunk seq, kind 1 = horizontal /
    /// 2 = vertical, [first row line, first column line, last row line, last column line]).
    border_ref: Option<(u32, u32, [u32; 4])>,
    anchor_dbg: String,
}

#[derive(Default)]
struct Escher {
    drawings: Vec<Vec<EShape>>,
    blips: Vec<Option<(Vec<u8>, Option<String>)>>,
}

fn rec_header(d: &[u8], o: usize) -> Option<(u16, u16, u16, usize)> {
    let vi = u16_at(d, o)?;
    let ty = u16_at(d, o + 2)?;
    let len = u32_at(d, o + 4)? as usize;
    Some((vi & 0xf, vi >> 4, ty, len))
}

fn parse_escher(d: &[u8], delay: &[u8]) -> Escher {
    let mut e = Escher::default();
    let mut o = 0;
    while let Some((ver, _inst, ty, len)) = rec_header(d, o) {
        let body = o + 8;
        let end = (body + len).min(d.len());
        if ver == 0xf {
            match ty {
                0xF000 => parse_dgg(d, body, end, delay, &mut e),
                0xF002 => {
                    let mut shapes = Vec::new();
                    let mut q = body;
                    while let Some((_, _, cty, clen)) = rec_header(d, q) {
                        if q + 8 + clen > end {
                            break;
                        }
                        if cty == 0xF003 {
                            parse_spgr(d, q + 8, q + 8 + clen, &mut shapes, 0);
                        }
                        q += 8 + clen;
                    }
                    e.drawings.push(shapes);
                }
                _ => {}
            }
        }
        o = body + len;
        if ty == 0xF000 || ty == 0xF002 {
            o += 4; // Publisher stores a 4-byte tail after these containers
        }
        if o >= d.len() {
            break;
        }
    }
    e
}

fn parse_dgg(d: &[u8], start: usize, end: usize, delay: &[u8], e: &mut Escher) {
    let mut o = start;
    while let Some((_, _, ty, len)) = rec_header(d, o) {
        if o + 8 + len > end {
            break;
        }
        if ty == 0xF001 {
            let mut q = o + 8;
            let qend = o + 8 + len;
            while let Some((_, _, bty, blen)) = rec_header(d, q) {
                if q + 8 + blen > qend {
                    break;
                }
                if bty == 0xF007 {
                    e.blips.push(parse_bse(d, q + 8, q + 8 + blen, delay));
                } else {
                    e.blips.push(None);
                }
                q += 8 + blen;
            }
        }
        o += 8 + len;
    }
}

/// One BStore entry: the picture data is embedded after the 36-byte header, or in the delay stream.
fn parse_bse(d: &[u8], start: usize, end: usize, delay: &[u8]) -> Option<(Vec<u8>, Option<String>)> {
    let size = u32_at(d, start + 20)? as usize;
    let fo = u32_at(d, start + 28)? as usize;
    let name_len = *d.get(start + 33)? as usize;
    let blip_at = start + 36 + name_len * 2;
    if blip_at + 8 <= end {
        if let Some(b) = parse_blip(d, blip_at) {
            return Some(b);
        }
    }
    if size > 0 && fo + 8 <= delay.len() {
        return parse_blip(delay, fo);
    }
    None
}

/// What `parse_blip` calls the picture of an empty picture frame.
pub const EMPTY_FRAME: &str = "empty picture frame";

/// Publisher gives an empty picture frame (Insert > Picture placeholder) a metafile that draws
/// nothing: its header record and its end record, and no more (tools/makeprobe22.vbs).
fn emf_draws_nothing(d: &[u8]) -> bool {
    u32_at(d, 0) == Some(1) && u32_at(d, 4).is_some_and(|n| n >= 88 && u32_at(d, n as usize) == Some(14))
}

#[cfg(test)]
#[test]
fn an_empty_frame_is_told_from_a_drawing() {
    let mut emf = vec![0u8; 108];
    emf[0] = 1;
    emf[4] = 108;
    let end = [14u8, 0, 0, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 20, 0, 0, 0];
    let empty = [emf.clone(), end.to_vec()].concat();
    assert!(emf_draws_nothing(&empty));
    // (a record between the two: something is drawn; and cut short: not known)
    let drawn = [emf.clone(), vec![43, 0, 0, 0, 8, 0, 0, 0], end.to_vec()].concat();
    assert!(!emf_draws_nothing(&drawn));
    assert!(!emf_draws_nothing(&emf) && !emf_draws_nothing(&[]));
}

fn parse_blip(d: &[u8], o: usize) -> Option<(Vec<u8>, Option<String>)> {
    let (_, inst, ty, len) = rec_header(d, o)?;
    let body = o + 8;
    let end = (body + len).min(d.len());
    // header size: one or two 16-byte UIDs, then for raster blips a 1-byte tag; metafiles have a 34-byte header
    let two_uids = |a: u16, b: u16| inst == a || inst == b;
    match ty {
        0xF01D | 0xF02A | 0xF01E | 0xF01F | 0xF029 => {
            let (a, b) = match ty {
                0xF01D | 0xF02A => (0x46A, 0x6E2),
                0xF01E => (0x6E0, 0x6E0),
                0xF01F => (0x7A8, 0x7A8),
                _ => (0x6E4, 0x6E4),
            };
            let hdr = if two_uids(a + 1, b + 1) { 33 } else { 17 };
            let data = d.get(body + hdr..end)?.to_vec();
            if ty == 0xF01F {
                return Some((dib_to_bmp(&data), None));
            }
            Some((data, None))
        }
        0xF01A | 0xF01B | 0xF01C => {
            let label = match ty {
                0xF01A => "EMF picture",
                0xF01B => "WMF picture",
                _ => "PICT picture",
            };
            let placeholder = Some((Vec::new(), Some(label.to_string())));
            if ty == 0xF01C {
                return placeholder; // Mac PICT drawings aren't drawn
            }
            // one or two 16-byte ids, then a 34-byte header: uncompressed size, bounds,
            // size in EMU, stored size, compression (0 = deflate, 0xFE = none)
            let second = matches!(inst, 0x3D5 | 0x217);
            let h = body + if second { 32 } else { 16 };
            let raw_size = u32_at(d, h)? as usize;
            let (ex, ey) = (i32_at(d, h + 20)?, i32_at(d, h + 24)?);
            let saved = u32_at(d, h + 28)? as usize;
            let compression = *d.get(h + 32)?;
            let stored = d.get(h + 34..(h + 34 + saved).min(end))?;
            let data = if compression == 0 { inflate(stored, raw_size) } else { Some(stored.to_vec()) };
            let Some(data) = data else { return placeholder };
            if ty == 0xF01A && emf_draws_nothing(&data) {
                return Some((Vec::new(), Some(EMPTY_FRAME.to_string())));
            }
            // draw at 150 dots per inch from the picture's own size
            let (mut w, mut hh) = ((ex.max(0) as f64 / 914_400.0 * 150.0) as u32, (ey.max(0) as f64 / 914_400.0 * 150.0) as u32);
            if w < 8 || hh < 8 {
                (w, hh) = (600, 600);
            }
            // (small clip art is drawn larger than that: Publisher's designs enlarge it, and draw
            // it with sharp edges)
            let longest = w.max(hh) as f64;
            let k = (2400.0 / longest).min((1200.0 / longest).max(1.0));
            let (w, hh) = (((w as f64) * k) as u32, ((hh as f64) * k) as u32);
            match crate::metafile::to_png(&data, ty == 0xF01B, w, hh) {
                Some(png) => Some((png, None)),
                None => placeholder,
            }
        }
        _ => None,
    }
}

/// Office compresses metafiles with deflate (usually with a zlib header).
fn inflate(data: &[u8], expected: usize) -> Option<Vec<u8>> {
    use std::io::Read;
    let limit = (expected.max(1) as u64).min(256 * 1024 * 1024) + 1024;
    let mut out = Vec::with_capacity(expected.min(64 * 1024 * 1024));
    if flate2::read::ZlibDecoder::new(data).take(limit).read_to_end(&mut out).is_ok() && !out.is_empty() {
        return Some(out);
    }
    out.clear();
    flate2::read::DeflateDecoder::new(data).take(limit).read_to_end(&mut out).ok()?;
    (!out.is_empty()).then_some(out)
}

/// A DIB without its file header: add one so image decoders accept it.
fn dib_to_bmp(dib: &[u8]) -> Vec<u8> {
    let hdr_size = u32_at(dib, 0).unwrap_or(40);
    let bits = u16_at(dib, 14).unwrap_or(24) as u32;
    let colors = u32_at(dib, 32).unwrap_or(0);
    let palette = if bits <= 8 { (if colors == 0 { 1 << bits } else { colors }) * 4 } else { 0 };
    let offset = 14 + hdr_size + palette;
    let mut out = Vec::with_capacity(dib.len() + 14);
    out.extend_from_slice(b"BM");
    out.extend_from_slice(&((dib.len() + 14) as u32).to_le_bytes());
    out.extend_from_slice(&[0, 0, 0, 0]);
    out.extend_from_slice(&offset.to_le_bytes());
    out.extend_from_slice(dib);
    out
}

fn parse_spgr(d: &[u8], start: usize, end: usize, out: &mut Vec<EShape>, depth: u32) {
    let mut o = start;
    let mut group: Option<EShape> = None;
    let mut first = true;
    while let Some((_, _, ty, len)) = rec_header(d, o) {
        if o + 8 + len > end {
            break;
        }
        match ty {
            0xF004 => {
                let sh = parse_sp(d, o + 8, o + 8 + len);
                if first {
                    // the first shape of a group container describes the group itself
                    group = Some(sh);
                } else if let Some(g) = group.as_mut() {
                    g.children.push(sh);
                } else {
                    out.push(sh);
                }
            }
            0xF003 if depth < 16 => {
                let mut kids = Vec::new();
                parse_spgr(d, o + 8, o + 8 + len, &mut kids, depth + 1);
                if let Some(g) = group.as_mut() {
                    g.children.extend(kids);
                } else {
                    out.extend(kids);
                }
            }
            _ => {}
        }
        first = false;
        o += 8 + len;
    }
    if let Some(g) = group {
        if g.flags & 0x4 != 0 {
            // patriarch: its children are the top-level shapes of the drawing
            out.extend(g.children);
        } else {
            out.push(g);
        }
    }
}

fn client_blocks(d: &[u8], start: usize, end: usize) -> Vec<Block> {
    // Publisher writes the length again, then tagged blocks
    match u32_at(d, start) {
        Some(len) if len as usize >= 4 && start + len as usize <= end => parse_blocks(d, start + 4, start + len as usize, 0),
        _ => Vec::new(),
    }
}

fn parse_sp(d: &[u8], start: usize, end: usize) -> EShape {
    let mut sh = EShape::default();
    let mut o = start;
    while let Some((_, inst, ty, len)) = rec_header(d, o) {
        if o + 8 + len > end {
            break;
        }
        let b = o + 8;
        sh.recs.push((ty, inst, b, len));
        match ty {
            0xF00A => {
                sh.shape_type = inst;
                sh.spid = u32_at(d, b).unwrap_or(0);
                sh.flags = u32_at(d, b + 4).unwrap_or(0);
            }
            0xF009 => {
                sh.group_rect = Some([i32_at(d, b).unwrap_or(0), i32_at(d, b + 4).unwrap_or(0), i32_at(d, b + 8).unwrap_or(0), i32_at(d, b + 12).unwrap_or(0)]);
            }
            0xF00B | 0xF121 | 0xF122 => {
                let primary = ty == 0xF00B;
                let n = inst as usize;
                let mut cpos = b + n * 6;
                for i in 0..n {
                    let pid = u16_at(d, b + i * 6).unwrap_or(0);
                    let val = u32_at(d, b + i * 6 + 2).unwrap_or(0);
                    let id = pid & 0x3fff;
                    let complex = pid & 0x8000 != 0;
                    if complex {
                        let mut l = val as usize;
                        // a list's size is sometimes given without its own six-byte head (0.4.1: a
                        // ribbon of Publisher's was drawn as a plain box, and what followed was
                        // read six bytes out)
                        if matches!(id, 0x145 | 0x146 | 0x151 | 0x152 | 0x155..=0x157) && l > 0 {
                            let (n, cb) = (u16_at(d, cpos).unwrap_or(0) as usize, u16_at(d, cpos + 4).unwrap_or(0));
                            if n * if cb == 0xfff0 { 4 } else { cb as usize } == l {
                                l += 6;
                            }
                        }
                        if cpos + l <= b + len {
                            sh.complex.insert(id, d[cpos..cpos + l].to_vec());
                        }
                        cpos += l;
                        continue;
                    }
                    let is_bool = id & 0x3f == 0x3f;
                    match sh.props.get(&id) {
                        Some(old) if is_bool => {
                            let merged = *old | val;
                            sh.props.insert(id, merged);
                        }
                        Some(_) if !primary => {}
                        _ => {
                            sh.props.insert(id, val);
                        }
                    }
                }
            }
            0xF010 => {
                let bs = client_blocks(d, b, b + len);
                sh.anchor_dbg = blocks_inline(&bs);
                // (measured from the middle of the page, and a 0 is left out: a box with an edge on the
                // page's centre line has three numbers, or two - it was dropped before 0.3.88)
                let table = bs.iter().any(|x| x.id == 2 && x.ty == 0x68);
                if !table && (1..=4).filter(|id| int(&bs, *id).is_some()).count() >= 2 {
                    let at = |id: u8| int(&bs, id).unwrap_or(0) as i32;
                    sh.anchor = Some([at(1), at(2), at(3), at(4)]);
                    sh.edges = int(&bs, 5).unwrap_or(0);
                } else if let Some(t) = bs.iter().find(|x| x.id == 2 && x.ty == 0x68).and_then(|x| if let BVal::Int(v) = x.val { Some(v) } else { None }) {
                    let g = |id: u8| int(&bs, id).unwrap_or(0);
                    match int(&bs, 1) {
                        Some(kind) => sh.border_ref = Some((t, kind, [g(4), g(5), g(6), g(7)])),
                        None => sh.cell_ref = Some((t, g(3))),
                    }
                } else if !bs.is_empty() || len == 4 {
                    // other tagged anchors carry no rectangle
                } else if len == 16 {
                    sh.anchor = Some([i32_at(d, b).unwrap(), i32_at(d, b + 4).unwrap(), i32_at(d, b + 8).unwrap(), i32_at(d, b + 12).unwrap()]);
                } else if len == 20 {
                    sh.anchor = Some([i32_at(d, b + 4).unwrap(), i32_at(d, b + 8).unwrap(), i32_at(d, b + 12).unwrap(), i32_at(d, b + 16).unwrap()]);
                }
            }
            0xF00F => {
                if len >= 16 {
                    sh.child_anchor = Some([i32_at(d, b).unwrap(), i32_at(d, b + 4).unwrap(), i32_at(d, b + 8).unwrap(), i32_at(d, b + 12).unwrap()]);
                }
            }
            0xF011 => {
                let bs = client_blocks(d, b, b + len);
                sh.seq = int(&bs, 1).or_else(|| if len == 8 { u32_at(d, b + 4) } else { None });
            }
            0xF00D => {
                let bs = client_blocks(d, b, b + len);
                sh.text_id = int(&bs, 1).or_else(|| if len == 8 { u32_at(d, b + 4) } else { None });
            }
            _ => {}
        }
        o += 8 + len;
    }
    sh
}
// ---------------------------------------------------------------------------------------------
// Quill text stream

#[derive(Clone, Debug)]
struct QRef {
    name: String,
    id: u16,
    offset: usize,
    len: usize,
}
fn quill_refs(d: &[u8]) -> Vec<QRef> {
    let mut refs = Vec::new();
    let mut off = 0x18usize;
    let mut seen = HashSet::new();
    while off != 0xffff_ffff && off + 8 <= d.len() && seen.insert(off) {
        let n = u16_at(d, off + 2).unwrap_or(0) as usize;
        let next = u32_at(d, off + 4).unwrap_or(0xffff_ffff) as usize;
        let mut p = off + 8;
        for _ in 0..n {
            let size = u16_at(d, p).unwrap_or(24) as usize;
            if p + 24 > d.len() {
                break;
            }
            let name = String::from_utf8_lossy(&d[p + 2..p + 6]).to_string();
            let id = u16_at(d, p + 6).unwrap_or(0);
            let offset = u32_at(d, p + 16).unwrap_or(0) as usize;
            let len = u32_at(d, p + 20).unwrap_or(0) as usize;
            refs.push(QRef { name, id, offset, len });
            p += size.max(24);
        }
        off = next;
    }
    refs
}

/// Offsets table used by FONT and STSH chunks: entries start at chunk+0x14, relative to it.
fn table_entries(d: &[u8], r: &QRef) -> Vec<usize> {
    let Some(count) = u32_at(d, r.offset + 4) else { return Vec::new() };
    let base = r.offset + 0x14;
    (0..count.min(10000) as usize).filter_map(|i| u32_at(d, base + i * 4).map(|v| base + v as usize)).filter(|o| *o < r.offset + r.len).collect()
}

/// Formatting pages (FDPC/FDPP): [n][?][(n+1) stream offsets][n prop offsets], props are u32 len + blocks.
fn fdp_runs(d: &[u8], r: &QRef) -> Vec<(usize, usize, Vec<Block>)> {
    let mut out = Vec::new();
    let mut page = r.offset;
    while page + 8 <= r.offset + r.len && page + 8 <= d.len() {
        let n = u16_at(d, page).unwrap_or(0) as usize;
        if n == 0 || n > 200 {
            page += 512;
            continue;
        }
        let fcs: Vec<usize> = (0..=n).filter_map(|i| u32_at(d, page + 4 + i * 4).map(|v| v as usize)).collect();
        let offs_at = page + 4 + (n + 1) * 4;
        for j in 0..n {
            let po = u16_at(d, offs_at + j * 2).unwrap_or(0) as usize;
            let bs = if po == 0 { Vec::new() } else { chunk_blocks(d, page + po) };
            if j + 1 < fcs.len() {
                out.push((fcs[j], fcs[j + 1], bs));
            }
        }
        page += 512;
    }
    out
}

#[derive(Default, Clone)]
struct RunProps {
    bold: Option<bool>,
    italic: Option<bool>,
    underline: Option<bool>,
    /// kind of underline (the low byte of property 0x1e; see `underline_name`)
    underline_kind: Option<u8>,
    size: Option<f32>,
    color: Option<u32>,
    font: Option<u32>,
    script: Option<u8>,
    strike: Option<bool>,
    /// 1 outline, 2 emboss, 3 engrave
    effect: Option<u8>,
    small_caps: Option<bool>,
    all_caps: Option<bool>,
    /// tracking in thousandths (875 = 87.5%)
    tracking: Option<u32>,
    /// extra character spacing in EMU
    kerning: Option<i32>,
    /// the smallest size (EMU) whose letter pairs are kerned; 14 pt when not stored
    kern_from: Option<u32>,
    /// letter shapes, by their place in `LETTER_PROPS`; and the font's sets of shapes, a bit each
    letters: [Option<bool>; 11],
    sets: Option<u32>,
    /// character width in thousandths (500 = 50%)
    scale: Option<u32>,
    /// field type of the character (5 = page number)
    field: Option<u32>,
    /// language (Windows language number: 0x809 English (UK), 0x452 Welsh)
    lang: Option<u32>,
}

#[derive(Default, Clone)]
struct ParaProps {
    style: Option<u32>,
    align: Option<u32>,
    left: Option<i32>,
    right: Option<i32>,
    first: Option<i32>,
    before: Option<u32>,
    after: Option<u32>,
    spacing: Option<u32>,
    bullet: Option<u32>,
    bullet_font: Option<u32>,
    /// the bullet's size in EMU (0: that of the words)
    bullet_size: Option<u32>,
    /// list style: 0 1. 1 I. 2 i. 3 A. 4 a. 5 1st 6 One 7 First; 0x17 = bullet
    list_style: Option<u32>,
    /// list number separator (high word of property 0x58): 0 ")", 2 "."
    list_sep: Option<u32>,
    list_start: Option<u32>,
    /// (position in EMU, kind, leader character or 0)
    tabs: Vec<(u32, u32, u32)>,
    drop: Option<DropProps>,
}

/// A drop cap as stored (measured with tools/makeprobe19.vbs): its height in lines, how many of
/// them stand above the words, how many letters; and its own font, colour, bold and italic.
#[derive(Default, Clone)]
struct DropProps {
    lines: u32,
    up: u32,
    letters: u32,
    font: Option<u32>,
    color: Option<u32>,
    bold: bool,
    italic: bool,
}

/// The character properties that choose letter shapes (measured with tools/makeprobe35.vbs), and
/// what each asks for: `model::LETTERS`. (0x4d comes with 0x4f, both for more joined letters.)
const LETTER_PROPS: [(u8, &str); 11] =
    [(0x4b, "-liga"), (0x4d, "dlig"), (0x4e, "hlig"), (0x4f, "dlig"), (0x54, "-calt"), (0x56, "lnum"), (0x51, "onum"), (0x52, "pnum"), (0x57, "tnum"), (0x53, "swsh"), (0x50, "salt")];

fn run_props(bs: &[Block]) -> RunProps {
    let mut r = RunProps::default();
    // Text effects (measured with tools/makeprobe6.ps1): an outline record (0x59) with the fill
    // switched off (0x58) is "outline"; with a shadow record (0x5c) it is emboss (shadow style
    // 0x8ca) or engrave.
    let (mut no_fill, mut outline, mut shadow) = (false, false, None);
    for b in bs {
        match (b.id, &b.val) {
            (0x58, BVal::List(_)) => no_fill = true,
            (0x59, BVal::List(_)) => outline = true,
            (0x5c, BVal::List(l)) => shadow = Some(int(l, 4).unwrap_or(0)),
            // 0x37 and 0x38 are bold and italic for complex scripts only
            (0x02, BVal::None) => r.bold = Some(true),
            (0x03, BVal::None) => r.italic = Some(true),
            // (only the low byte counts: the one above it is left over from something else, as
            // in a tab stop's kind. Measured with tools/makeprobe10.ps1.)
            (0x1e, BVal::Int(v)) => {
                r.underline = Some(*v & 0xff != 0);
                r.underline_kind = Some((*v & 0xff) as u8);
            }
            (0x1e, BVal::None) => r.underline = Some(true),
            (0x0c, BVal::Int(v)) => r.size = Some((*v as f64 / EMU_PER_PT) as f32),
            (0x44, BVal::List(l)) => r.color = int(l, 0),
            (0x0f, BVal::Int(v)) => r.script = Some(*v as u8),
            (0x10, BVal::None) => r.strike = Some(true),
            (0x10, BVal::Int(v)) => r.strike = Some(*v != 0),
            (0x13, BVal::None) => r.small_caps = Some(true),
            (0x13, BVal::Int(v)) => r.small_caps = Some(*v != 0),
            (0x14, BVal::None) => r.all_caps = Some(true),
            (0x14, BVal::Int(v)) => r.all_caps = Some(*v != 0),
            (0x1f, BVal::Int(v)) => r.tracking = Some(*v),
            (0x1b, BVal::Int(v)) => r.kerning = Some(*v as i32),
            (0x18, BVal::Int(v)) => r.kern_from = Some(*v),
            (0x20, BVal::Int(v)) => r.scale = Some(*v),
            (0x00, BVal::Int(v)) => r.field = Some(*v),
            (0x55, BVal::Int(v)) => r.sets = Some(*v & 0xf_ffff),
            (id, v) if LETTER_PROPS.iter().any(|p| p.0 == id) => {
                let on = match v {
                    BVal::None => true,
                    BVal::Int(n) => *n != 0,
                    _ => continue,
                };
                for (slot, p) in r.letters.iter_mut().zip(LETTER_PROPS) {
                    if p.0 == id {
                        *slot = Some(on);
                    }
                }
            }
            (0x12, BVal::Int(v)) => r.lang = Some(*v),
            (0x24, BVal::List(l)) => {
                // one font per script; entry 0 is the Latin font. Entry 1 almost always holds the
                // same font, and Publisher uses it when entry 0 is missing (Cymru p43: an "8" in
                // Aharoni stored only in entries 1 and 6)
                if let Some(inner) = list(l, 0).or_else(|| list(l, 1)) {
                    r.font = int(inner, 0);
                }
            }
            _ => {}
        }
    }
    if outline {
        r.effect = Some(match shadow {
            _ if no_fill => 1,
            Some(0x8ca) => 2,
            Some(_) => 3,
            None => 1,
        });
    }
    r
}

fn para_props(bs: &[Block]) -> ParaProps {
    let mut p = ParaProps::default();
    if let Some(lines) = int(bs, 0x08).filter(|n| (2..=30).contains(n)) {
        p.drop = Some(DropProps {
            lines,
            up: int(bs, 0x2c).unwrap_or(0).min(lines - 1),
            letters: int(bs, 0x2d).unwrap_or(1).clamp(1, 60),
            font: int(bs, 0x53),
            color: list(bs, 0x56).and_then(|l| int(l, 0)),
            bold: has(bs, 0x54),
            italic: has(bs, 0x55),
        });
    }
    for b in bs {
        match (b.id, &b.val) {
            (0x02, BVal::Int(v)) => p.bullet_size = Some(*v),
            (0x03, BVal::Int(v)) => p.bullet_font = Some(*v),
            (0x32, BVal::List(l)) => {
                for t in list(l, 0x28).unwrap_or(&[]) {
                    if let BVal::List(sub) = &t.val {
                        p.tabs.push((int(sub, 0).unwrap_or(0), int(sub, 1).unwrap_or(0), int(sub, 2).unwrap_or(0)));
                    }
                }
            }
            // (the low byte only, as for underlines: in a style the byte above it is left over)
            (0x04, BVal::Int(v)) => p.align = Some(*v & 0xff),
            // the paragraph's style, where it isn't the first one (Cymru p56: "in Wales" has a
            // style with no space after; the first style has 6pt)
            (0x19, BVal::Int(v)) => p.style = Some(*v),
            (0x0c, BVal::Int(v)) => p.first = Some(*v as i32),
            (0x0d, BVal::Int(v)) => p.left = Some(*v as i32),
            (0x0e, BVal::Int(v)) => p.right = Some(*v as i32),
            (0x12, BVal::Int(v)) => p.before = Some(*v),
            (0x13, BVal::Int(v)) => p.after = Some(*v),
            (0x34, BVal::Int(v)) => p.spacing = Some(*v),
            (0x57, BVal::List(l)) => {
                p.bullet = int(l, 1);
                p.list_style = int(l, 0);
            }
            (0x58, BVal::Int(v)) => p.list_sep = Some(*v >> 16),
            (0x15, BVal::Int(v)) => p.list_start = Some(*v),
            _ => {}
        }
    }
    p
}

impl ParaProps {
    fn over(&self, base: &ParaProps) -> ParaProps {
        ParaProps {
            style: self.style.or(base.style),
            align: self.align.or(base.align),
            left: self.left.or(base.left),
            right: self.right.or(base.right),
            first: self.first.or(base.first),
            before: self.before.or(base.before),
            after: self.after.or(base.after),
            spacing: self.spacing.or(base.spacing),
            bullet: self.bullet.or(base.bullet),
            bullet_font: self.bullet_font.or(base.bullet_font),
            bullet_size: self.bullet_size.or(base.bullet_size),
            list_style: self.list_style.or(base.list_style),
            list_sep: self.list_sep.or(base.list_sep),
            list_start: self.list_start.or(base.list_start),
            drop: self.drop.clone().or_else(|| base.drop.clone()),
            tabs: if self.tabs.is_empty() { base.tabs.clone() } else { self.tabs.clone() },
        }
    }
}

impl RunProps {
    /// The letter shapes asked for, as `Run::letters`.
    fn letter_shapes(&self) -> Option<String> {
        let sets = self.sets.unwrap_or(0);
        let on: Vec<&str> = crate::model::LETTERS
            .into_iter()
            .filter(|t| match t.strip_prefix("ss").and_then(|n| n.parse::<u32>().ok()) {
                Some(n) => sets >> (n - 1) & 1 != 0,
                None => LETTER_PROPS.iter().zip(&self.letters).any(|(p, x)| p.1 == *t && *x == Some(true)),
            })
            .collect();
        (!on.is_empty()).then(|| on.join(","))
    }

    fn over(&self, base: &RunProps) -> RunProps {
        RunProps {
            bold: self.bold.or(base.bold),
            italic: self.italic.or(base.italic),
            underline: self.underline.or(base.underline),
            underline_kind: self.underline_kind.or(base.underline_kind),
            size: self.size.or(base.size),
            color: self.color.or(base.color),
            font: self.font.or(base.font),
            script: self.script.or(base.script),
            strike: self.strike.or(base.strike),
            effect: self.effect.or(base.effect),
            small_caps: self.small_caps.or(base.small_caps),
            all_caps: self.all_caps.or(base.all_caps),
            tracking: self.tracking.or(base.tracking),
            kerning: self.kerning.or(base.kerning),
            kern_from: self.kern_from.or(base.kern_from),
            letters: std::array::from_fn(|i| self.letters[i].or(base.letters[i])),
            sets: self.sets.or(base.sets),
            scale: self.scale.or(base.scale),
            field: self.field,
            lang: self.lang.or(base.lang),
        }
    }
}

struct QuillData {
    chars: Vec<u16>,
    /// (story id, first char, end char)
    stories: Vec<(u32, usize, usize)>,
    fonts: Vec<String>,
    /// raw colour references (Office colour refs) indexed by text colour index
    colors: Vec<u32>,
    /// For a colour that is a lighter or darker scheme colour: that colour, and the change.
    color_mods: Vec<Option<(u32, u32)>>,
    style_runs: Vec<RunProps>,
    style_paras: Vec<ParaProps>,
    cprops: Vec<Option<usize>>,
    runs: Vec<RunProps>,
    run_blocks: Vec<Vec<Block>>,
    pprops: Vec<Option<usize>>,
    paras: Vec<ParaProps>,
    para_blocks: Vec<Vec<Block>>,
    style_blocks: Vec<(Vec<Block>, Vec<Block>)>,
    /// each style's name here, and whether the user made it (`style_names`)
    style_names: Vec<Option<(String, bool)>>,
    /// story index -> index of the last character of each table cell
    tcd: HashMap<usize, Vec<usize>>,
    /// position in the text stream -> number of the inline object anchored there
    eobj: HashMap<usize, u32>,
    /// for each character, the link it is part of (an index into `links`)
    clink: Vec<Option<u32>>,
    /// for each character, the date field it is part of (an index into `dates`: pattern, language)
    cdate: Vec<Option<u32>>,
    dates: Vec<(String, u32)>,
    /// for each character, the place for a word from a mail merge list it is part of (an index
    /// into `merges`: which column, counted from 0, and the name shown there)
    cmerge: Vec<Option<u32>>,
    merges: Vec<(u32, String)>,
    /// for each character, the guide text above it (an index into `guides`); `NOT_SHOWN`: part of
    /// a guide's own text or its marks
    cguide: Vec<Option<u32>>,
    guides: Vec<GuideText>,
    /// web and e-mail addresses of the links on words
    links: Vec<String>,
    /// links on words that go somewhere OpenPub can't follow (another page, a file)
    other_links: u32,
}

/// (`QuillData::cguide`)
const NOT_SHOWN: u32 = u32::MAX;

/// Small text above words: a field whose text is U+FEFF, the guide, U+FFFE, the words, U+FFFF.
struct GuideText {
    text: String,
    /// its first letter (its look is that letter's)
    at: usize,
    raise: f64,
    align: u8,
    /// its size is stored so many times over
    times: f64,
}

/// A field or link in a story's text.
struct Token {
    /// first character, counted from the start of the story, and how many characters
    start: usize,
    len: usize,
    /// 1 a web address, 2 the previous (1), next (2), first (3) or last (4) page, 3 another page
    /// of the publication, 4 an e-mail address, 6 a date or time, -5 the page number
    kind: i32,
    text: Option<String>,
}

/// The fields and links of one story (a TOKN chunk, whose id is the story's index; measured with
/// tools/makeprobe10.ps1):
///   [count] [0x0c] [ffff 0001] [count + 1 positions] [count property blocks]
///   [count blocks: index of the token's string] [string table]
/// A property block holds only what differs from the token before it: 0 = type (0x8c0 for a
/// link), 1 = length in characters, 2 = kind. The string table is [size] [count] [3 numbers]
/// [count offsets, from where the offsets start], each string a character count and UTF-16.
fn tokens(d: &[u8], r: &QRef) -> Vec<Token> {
    let d = &d[..(r.offset + r.len).min(d.len())];
    let count = u32_at(d, r.offset).unwrap_or(0) as usize;
    if count == 0 || count > 10_000 {
        return Vec::new();
    }
    let mut at = r.offset + 12;
    let starts: Vec<usize> = (0..count).filter_map(|i| u32_at(d, at + i * 4).map(|v| v as usize)).collect();
    if starts.len() != count {
        return Vec::new();
    }
    at += (count + 1) * 4;
    let mut out = Vec::new();
    let (mut len, mut kind) = (0usize, 0i32);
    for &start in &starts {
        let Some(size) = u32_at(d, at).filter(|s| *s >= 4) else { return Vec::new() };
        let bs = chunk_blocks(d, at);
        if let Some(v) = int(&bs, 1) {
            len = v as usize;
        }
        if let Some(v) = int(&bs, 2) {
            kind = v as i32;
        }
        out.push(Token { start, len, kind, text: None });
        at += size as usize;
    }
    let mut index = Vec::new();
    let mut last = -1i32;
    for _ in 0..count {
        let Some(size) = u32_at(d, at).filter(|s| *s >= 4) else { return out };
        if let Some(v) = int(&chunk_blocks(d, at), 0) {
            last = v as i32;
        }
        index.push(last);
        at += size as usize;
    }
    let strings = u32_at(d, at + 4).unwrap_or(0) as usize;
    let offs = at + 20;
    for (t, i) in out.iter_mut().zip(index) {
        if i < 0 || i as usize >= strings {
            continue;
        }
        let Some(s) = u32_at(d, offs + i as usize * 4).map(|o| offs + o as usize) else { continue };
        let Some(n) = u16_at(d, s).map(|n| n as usize) else { continue };
        if let Some(b) = d.get(s + 2..s + 2 + n * 2) {
            let u: Vec<u16> = b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
            t.text = Some(String::from_utf16_lossy(&u));
        }
    }
    out
}

/// Where a link stored with an object goes: a web or e-mail address, or a page of the publication
/// (as `Shape::link` says it). It is in the drawing property 0x382 (a
/// "hyperlink object" as Office documents it in [MS-OSHARED] 2.3.7.1): a class id, a version
/// and flags, then whichever of a display name, a frame name and an address the flags say.
fn hlink_address(b: &[u8]) -> Option<String> {
    const URL_MONIKER: [u8; 16] = [0xe0, 0xc9, 0xea, 0x79, 0xf9, 0xba, 0xce, 0x11, 0x8c, 0x82, 0x00, 0xaa, 0x00, 0x4b, 0xa9, 0x0b];
    // a string: its length in characters (with the 0 that ends it), then UTF-16
    fn string(b: &[u8], at: &mut usize) -> Option<String> {
        let n = u32_at(b, *at)? as usize;
        let bytes = b.get(*at + 4..(*at + 4).checked_add(n.checked_mul(2)?)?)?;
        *at += 4 + n * 2;
        let u: Vec<u16> = bytes.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).take_while(|c| *c != 0).collect();
        Some(String::from_utf16_lossy(&u))
    }
    if u32_at(b, 16)? != 2 {
        return None;
    }
    let flags = u32_at(b, 20)?;
    let mut at = 24;
    if flags & 0x10 != 0 {
        string(b, &mut at)?; // the name shown
    }
    if flags & 0x80 != 0 {
        string(b, &mut at)?; // the frame to open it in
    }
    if flags & 0x01 == 0 {
        return None; // (a place in this publication)
    }
    /// A file - or, as Publisher writes a page of the publication (tools/makeprobe27.vbs), a file
    /// called "pubref:<which>,<page>": which is ohpd for that page itself, or first, last, next, back.
    const FILE_MONIKER: [u8; 16] = [0x03, 0x03, 0, 0, 0, 0, 0, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0x46];
    if flags & 0x100 == 0 && b.get(at..at + 16)? == FILE_MONIKER {
        let n = u32_at(b, at + 18)? as usize;
        let name = b.get(at + 22..(at + 22).checked_add(n)?)?.split(|c| *c == 0).next()?;
        let (which, page) = std::str::from_utf8(name).ok()?.strip_prefix("pubref:")?.split_once(',')?;
        return match which {
            "ohpd" => page.parse::<u32>().ok().filter(|p| *p > 0).map(|p| format!("page:{p}")),
            "first" | "last" | "next" | "back" => Some(format!("page:{which}")),
            _ => None,
        };
    }
    let address = if flags & 0x100 != 0 {
        string(b, &mut at)?
    } else if b.get(at..at + 16)? == URL_MONIKER {
        let n = u32_at(b, at + 16)? as usize;
        let bytes = b.get(at + 20..(at + 20).checked_add(n)?)?;
        let u: Vec<u16> = bytes.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).take_while(|c| *c != 0).collect();
        String::from_utf16_lossy(&u)
    } else {
        return None; // (a file)
    };
    crate::model::web_address(&address).map(str::to_string)
}

/// Publisher's name for one of its own text styles, by its number (Word's numbers, and more below
/// -100). As Publisher gave them for every style of a publication (tools/makeprobe14.vbs), but
/// the few marked, which are Word's. The four OpenPub has itself get its names.
fn builtin_style(number: i32) -> Option<&'static str> {
    Some(match number {
        -63 => "Title",
        -2 => "Heading",
        -3 => "Subheading",
        -35 => "Caption", // (Word's)
        -4 => "Heading 3",
        -5 => "Heading 4",
        -6 => "Heading 5",
        -7 => "Heading 6",
        -8 => "Heading 7",
        -9 => "Heading 8",  // (Word's)
        -10 => "Heading 9", // (Word's)
        -32 => "Header",    // (Word's)
        -33 => "Footer",    // (Word's)
        -75 => "Subtitle",  // (Word's)
        -49 => "List Bullet",
        -50 => "List Number", // (Word's)
        -55 => "List Bullet 2",
        -67 => "Body Text",
        -81 => "Body Text 2",
        -82 => "Body Text 3",
        -106 => "Body Text 4",
        -107 => "Body Text 5",
        -102 => "Title 2",
        -103 => "Title 3",
        -104 => "Title 4",
        -105 => "Title 5",
        -108 => "Accent Text",
        -109 => "Accent Text 2",
        -110 => "Accent Text 3",
        -111 => "Accent Text 4",
        -112 => "Accent Text 5",
        -113 => "Accent Text 6",
        -114 => "Accent Text 7",
        -115 => "Accent Text 8",
        -116 => "Accent Text 9",
        -117 => "Accent Text 10",
        -118 => "Organization Name",
        -119 => "Organization Name 2",
        -120 => "Individual Name",
        -121 => "Job Title",
        -122 => "Address",
        -123 => "Tagline",
        _ => return None, // (-1 is Normal: text in no style)
    })
}

/// The styles' names (STSH chunk 0): for each a name in UTF-16 with its length before it, then a
/// number - 0 for a style the user made, which has the name; Publisher's own have only a number.
fn style_names(d: &[u8], r: &QRef) -> Vec<Option<(String, bool)>> {
    let d = &d[..(r.offset + r.len).min(d.len())];
    table_entries(d, r)
        .into_iter()
        .map(|o| {
            let n = u16_at(d, o)? as usize;
            let number = i32_at(d, o + 2 + n * 2)?;
            if number != 0 || n == 0 {
                return builtin_style(number).map(|s| (s.to_string(), false));
            }
            let u: Vec<u16> = d.get(o + 2..o + 2 + n * 2)?.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
            let name: String = String::from_utf16_lossy(&u).chars().filter(|c| !c.is_control()).take(40).collect();
            let name = name.trim().to_string();
            (!name.is_empty() && !name.starts_with("__")).then_some((name, true))
        })
        .collect()
}

/// Publisher's kinds of underline (the low byte of character property 0x1e) by the names
/// Word gives them; a single line (1) has none. Measured with tools/makeprobe10.ps1.
fn underline_name(kind: u8) -> Option<&'static str> {
    Some(match kind {
        2 => "words",
        3 => "double",
        4 => "dotted",
        6 => "thick",
        7 => "dash",
        9 => "dotDash",
        0x0a => "dotDotDash",
        0x0b => "wave",
        0x10 => "wavyHeavy",
        0x11 => "dottedHeavy",
        0x12 => "dashedHeavy",
        0x13 => "dashDotHeavy",
        0x14 => "dashDotDotHeavy",
        0x15 => "dashLong",
        0x16 => "dashLongHeavy",
        0x17 => "wavyDouble",
        _ => return None,
    })
}

fn parse_quill(d: &[u8]) -> Option<QuillData> {
    if d.len() < 0x20 {
        return None;
    }
    let refs = quill_refs(d);
    let text_ref = refs.iter().find(|r| r.name == "TEXT")?;
    let text_bytes = d.get(text_ref.offset..(text_ref.offset + text_ref.len).min(d.len()))?;
    let chars: Vec<u16> = text_bytes.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();

    // story ids and lengths
    let mut ids: Vec<u32> = Vec::new();
    if let Some(r) = refs.iter().find(|r| r.name == "SYID") {
        let n = u32_at(d, r.offset + 4).unwrap_or(0).min(10000) as usize;
        ids = (0..n).filter_map(|i| u32_at(d, r.offset + 8 + i * 4)).collect();
    }
    let mut lengths: Vec<usize> = Vec::new();
    // (the list named STRS first: a "TCD " numbered 2 is the cells of a table when the third text
    // of the publication is one, and taken for the lengths it lost every word - found in 0.3.88)
    if let Some(r) = refs.iter().find(|r| r.name == "STRS").or_else(|| refs.iter().find(|r| r.name == "TCD " && r.id == 2)) {
        let n = u32_at(d, r.offset).unwrap_or(0).min(10000) as usize;
        let skip = u32_at(d, r.offset + 4).unwrap_or(8) as usize;
        let at = r.offset + 4 + skip;
        lengths = (0..n).filter_map(|i| u32_at(d, at + i * 4).map(|v| v as usize)).collect();
    }
    if lengths.iter().sum::<usize>() > chars.len() || lengths.is_empty() {
        // unknown layout: one story per run of text ending with a blank paragraph pair
        lengths = vec![chars.len()];
    }
    if ids.len() != lengths.len() {
        ids = (0..lengths.len() as u32).collect();
    }

    // fonts
    let mut fonts: Vec<String> = Vec::new();
    if let Some(r) = refs.iter().find(|r| r.name == "FONT") {
        for o in table_entries(d, r) {
            let n = u16_at(d, o).unwrap_or(0) as usize;
            if let Some(b) = d.get(o + 2..o + 2 + n * 2) {
                fonts.push(utf16(b));
            }
        }
    }
    // text colours
    let mut colors: Vec<u32> = Vec::new();
    let mut color_mods: Vec<Option<(u32, u32)>> = Vec::new();
    if let Some(r) = refs.iter().find(|r| r.name == "PL  ") {
        let n = u32_at(d, r.offset).unwrap_or(0).min(1000) as usize;
        let mut o = r.offset + 12;
        for _ in 0..n {
            let Some(len) = u32_at(d, o) else { break };
            let bs = parse_blocks(d, o + 4, o + len as usize, 0);
            colors.push(int(&bs, 1).unwrap_or(0));
            color_mods.push(int(&bs, 2).zip(int(&bs, 3)));
            o += (len as usize).max(4);
        }
    }
    // style sheet: pairs of (character props, paragraph props)
    let mut style_runs: Vec<RunProps> = Vec::new();
    let mut style_paras: Vec<ParaProps> = Vec::new();
    let mut style_blocks = Vec::new();
    if let Some(r) = refs.iter().find(|r| r.name == "STSH" && r.id == 1) {
        let entries = table_entries(d, r);
        for pair in entries.chunks(2) {
            let parse = |o: usize| -> Vec<Block> {
                match u32_at(d, o + 2) {
                    Some(len) if len >= 4 => parse_blocks(d, o + 6, o + 2 + len as usize, 0),
                    _ => Vec::new(),
                }
            };
            let rb = parse(pair[0]);
            let pb = pair.get(1).map(|o| parse(*o)).unwrap_or_default();
            style_runs.push(run_props(&rb));
            style_paras.push(para_props(&pb));
            style_blocks.push((rb, pb));
        }
    }

    let style_names = refs.iter().find(|r| r.name == "STSH" && r.id == 0).map(|r| style_names(d, r)).unwrap_or_default();

    // per-char formatting over the whole text
    let base = text_ref.offset;
    let n = chars.len();
    let mut cprops: Vec<Option<usize>> = vec![None; n];
    let mut runs: Vec<RunProps> = Vec::new();
    let mut run_blocks = Vec::new();
    for r in refs.iter().filter(|r| r.name == "FDPC") {
        for (a, b, bs) in fdp_runs(d, r) {
            let idx = runs.len();
            runs.push(run_props(&bs));
            run_blocks.push(bs);
            let s = a.saturating_sub(base) / 2;
            let e = (b.saturating_sub(base) / 2).min(n);
            for c in cprops.iter_mut().take(e).skip(s) {
                *c = Some(idx);
            }
        }
    }
    let mut pprops: Vec<Option<usize>> = vec![None; n];
    let mut paras: Vec<ParaProps> = Vec::new();
    let mut para_blocks = Vec::new();
    for r in refs.iter().filter(|r| r.name == "FDPP") {
        for (a, b, bs) in fdp_runs(d, r) {
            let idx = paras.len();
            paras.push(para_props(&bs));
            para_blocks.push(bs);
            let s = a.saturating_sub(base) / 2;
            let e = (b.saturating_sub(base) / 2).min(n);
            for c in pprops.iter_mut().take(e).skip(s) {
                *c = Some(idx);
            }
        }
    }

    let mut stories = Vec::new();
    let mut pos = 0usize;
    for (k, len) in lengths.iter().enumerate() {
        let e = (pos + len).min(n);
        stories.push((ids[k], pos, e));
        pos = e;
    }
    let mut tcd = HashMap::new();
    for r in refs.iter().filter(|r| r.name == "TCD ") {
        let ends: Vec<usize> = (3..r.len / 4).filter_map(|i| u32_at(d, r.offset + i * 4).map(|v| v as usize)).collect();
        tcd.insert(r.id as usize, ends);
    }
    let mut eobj = HashMap::new();
    for r in refs.iter().filter(|r| r.name == "EOBJ") {
        let Some(&(_, start, _)) = stories.get(r.id as usize) else { continue };
        let count = u32_at(d, r.offset).unwrap_or(0).min(10000) as usize;
        for i in 0..count {
            let at = r.offset + 12 + i * 12;
            if at + 12 > r.offset + r.len {
                break;
            }
            if let (Some(pos), Some(n)) = (u32_at(d, at), u32_at(d, at + 8)) {
                eobj.insert(start + pos as usize, n);
            }
        }
    }
    // links on words
    let mut clink: Vec<Option<u32>> = vec![None; n];
    let mut cdate: Vec<Option<u32>> = vec![None; n];
    let mut dates: Vec<(String, u32)> = Vec::new();
    let mut cmerge: Vec<Option<u32>> = vec![None; n];
    let mut merges: Vec<(u32, String)> = Vec::new();
    let mut cguide: Vec<Option<u32>> = vec![None; n];
    let mut guides: Vec<GuideText> = Vec::new();
    let mut links: Vec<String> = Vec::new();
    let mut other_links = 0;
    for r in refs.iter().filter(|r| r.name == "TOKN") {
        let Some(&(_, start, end)) = stories.get(r.id as usize) else { continue };
        for t in tokens(d, r) {
            // a date or time Publisher keeps up to date: its string is [1] [number of the format]
            // [language] [space] and the pattern
            if t.kind == 6 {
                let c: Vec<char> = t.text.as_deref().unwrap_or("").chars().collect();
                let pattern: String = c.iter().skip(4).collect();
                let a = start.saturating_add(t.start).min(end);
                let b = a.saturating_add(t.len).min(end);
                if c.len() > 4 && c[0] as u32 == 1 && crate::dates::is_pattern(&pattern) && b > a {
                    dates.push((pattern, c[2] as u32));
                    for x in &mut cdate[a..b] {
                        *x = Some(dates.len() as u32 - 1);
                    }
                }
                continue;
            }
            // a word from a mail merge list, shown as «column»: its string starts with the column's
            // number (none: the first). Whether there is such a column is seen by the builder.
            if t.kind == 0 {
                let a = start.saturating_add(t.start).min(end);
                let b = a.saturating_add(t.len).min(end);
                let shown = String::from_utf16_lossy(&chars[a..b]);
                if let Some(name) = shown.strip_prefix('«').and_then(|s| s.strip_suffix('»')) {
                    let column = t.text.as_deref().and_then(|s| s.chars().next()).map_or(0, |c| c as u32);
                    cmerge[a..b].fill(Some(merges.len() as u32));
                    merges.push((column, name.to_string()));
                }
                continue;
            }
            // small text above words. Its string is three characters: how it is lined up ("0" to
            // "5"), its height in tenths of a point (counted from "0"), and how many times over
            // its size is stored (tools/makeprobe35.vbs)
            if t.kind == -4 {
                let a = start.saturating_add(t.start).min(end);
                let b = a.saturating_add(t.len).min(end);
                let c: Vec<u32> = t.text.as_deref().unwrap_or("").chars().map(|c| c as u32).collect();
                let find = |mark: u16| chars[a..b].iter().position(|x| *x == mark).map(|i| a + i);
                if let (Some(from), Some(mid), Some(to)) = (find(0xfeff), find(0xfffe), find(0xffff)) {
                    if from < mid && mid < to && c.len() >= 2 {
                        let u: Vec<u16> = chars[from + 1..mid].iter().copied().filter(|x| *x >= 0x20 && *x < 0xfffc).take(200).collect();
                        let text = String::from_utf16_lossy(&u);
                        cguide[from..=mid].fill(Some(NOT_SHOWN));
                        cguide[to] = Some(NOT_SHOWN);
                        if !text.trim().is_empty() {
                            cguide[mid + 1..to].fill(Some(guides.len() as u32));
                            guides.push(GuideText {
                                text,
                                at: from + 1,
                                raise: (c[1] as f64 - 48.0).clamp(-500.0, 5000.0) / 10.0,
                                align: c[0].wrapping_sub(48).min(5) as u8,
                                times: c.get(2).filter(|t| (1..=4).contains(*t)).copied().unwrap_or(2) as f64,
                            });
                        }
                    }
                }
                continue;
            }
            if !matches!(t.kind, 1..=4) {
                continue;
            }
            // (to another page: the string is one character, the page's number in the file -
            // whether there is such a page is seen when the pages are built)
            let page = t.text.as_deref().filter(|_| matches!(t.kind, 2 | 3)).and_then(|a| {
                let mut c = a.chars();
                let c = c.next().filter(|_| c.next().is_none())? as u32;
                match (t.kind, c) {
                    (3, _) => Some(format!("page:{c}")),
                    (_, 1..=4) => Some(format!("page:{}", ["back", "next", "first", "last"][c as usize - 1])),
                    _ => None,
                }
            });
            let address = t.text.as_deref().filter(|_| !matches!(t.kind, 2 | 3)).map(|a| match crate::model::web_address(a) {
                None if t.kind == 4 => format!("mailto:{}", a.trim()),
                _ => a.to_string(),
            });
            let Some(address) = page.as_deref().or_else(|| address.as_deref().and_then(crate::model::web_address)) else {
                other_links += 1;
                continue;
            };
            let a = start.saturating_add(t.start).min(end);
            let b = a.saturating_add(t.len).min(end);
            let idx = links.iter().position(|l| l == address).unwrap_or_else(|| {
                links.push(address.to_string());
                links.len() - 1
            }) as u32;
            for c in &mut clink[a..b] {
                *c = Some(idx);
            }
        }
    }
    Some(QuillData { cmerge, merges, cguide, guides, eobj, tcd, chars, stories, fonts, colors, color_mods, style_runs, style_paras, cprops, runs, run_blocks, pprops, paras, para_blocks, style_blocks, style_names, cdate, dates, clink, links, other_links })
}

fn esc_text(chars: &[u16]) -> String {
    let mut s = String::new();
    for &c in chars {
        match c {
            0x20..=0x7e => s.push(c as u8 as char),
            c if c < 0x20 => s.push_str(&format!("<{c:02x}>")),
            c => s.push(char::from_u32(c as u32).unwrap_or('?')),
        }
    }
    s
}

fn blocks_inline(bs: &[Block]) -> String {
    let mut parts = Vec::new();
    for b in bs {
        parts.push(match &b.val {
            BVal::None => format!("{:02x}", b.id),
            BVal::Int(v) => format!("{:02x}={:x}", b.id, v),
            BVal::Bytes(x) => format!("{:02x}={:02x?}", b.id, x),
            BVal::Str(s) => format!("{:02x}={s:?}", b.id),
            BVal::List(l) if b.id == 0x24 && l.len() > 8 => format!("24[font {:?}]", int(l, 0)),
            BVal::List(l) => format!("{:02x}[{}]", b.id, blocks_inline(l)),
        });
    }
    parts.join(" ")
}

pub fn dump_text(path: &std::path::Path) -> Result<String, String> {
    use std::fmt::Write;
    let s = read_streams(path)?;
    let q = parse_quill(&s.quill).ok_or("no text")?;
    let mut out = String::new();
    let _ = writeln!(out, "fonts {:?}", q.fonts);
    let _ = writeln!(out, "colors {:x?}", q.colors);
    for (i, (rb, pb)) in q.style_blocks.iter().enumerate() {
        let _ = writeln!(out, "style {i}: C {} | P {}", blocks_inline(rb), blocks_inline(pb));
    }
    for r in quill_refs(&s.quill).iter().filter(|r| r.name == "TOKN") {
        for t in tokens(&s.quill, r) {
            let _ = writeln!(out, "token story {} at {}+{} kind {} {:?}", r.id, t.start, t.len, t.kind, t.text);
        }
    }
    for r in quill_refs(&s.quill).iter().filter(|r| r.name == "TCD " || r.name == "STRS" || r.name == "SYID") {
        let v: Vec<u32> = (0..(r.len / 4).min(40)).filter_map(|i| u32_at(&s.quill, r.offset + i * 4)).collect();
        let _ = writeln!(out, "{} {} : {:?}", r.name, r.id, v);
    }
    for r in quill_refs(&s.quill) {
        let _ = writeln!(out, "TABLE {:?} {} at {:x} length {:x}", r.name, r.id, r.offset, r.len);
    }
    for (k, (id, a, b)) in q.stories.iter().enumerate() {
        let _ = writeln!(out, "STORY {id} index {k} chars {a}..{b}");
        let mut i = *a;
        while i < *b {
            let mut j = i;
            while j < *b && q.chars[j] != 0x0d {
                j += 1;
            }
            let mark = j.min(*b - 1);
            let pb = q.pprops[mark].map(|x| blocks_inline(&q.para_blocks[x])).unwrap_or_default();
            let _ = writeln!(out, "  P {{{pb}}}");
            // runs
            let mut k = i;
            while k <= mark {
                let mut m = k;
                while m <= mark && q.cprops[m] == q.cprops[k] {
                    m += 1;
                }
                let rb = q.cprops[k].map(|x| blocks_inline(&q.run_blocks[x])).unwrap_or_default();
                let _ = writeln!(out, "    R {{{rb}}} \"{}\"", esc_text(&q.chars[k..m]));
                k = m;
            }
            i = j + 1;
        }
    }
    Ok(out)
}

// ---------------------------------------------------------------------------------------------
// Raw structure dump (developer aid)

struct Streams {
    contents: Vec<u8>,
    escher: Vec<u8>,
    delay: Vec<u8>,
    quill: Vec<u8>,
}

fn read_streams(path: &std::path::Path) -> Result<Streams, String> {
    // The compound file is read in 512-byte sectors: from memory that takes milliseconds, from the
    // disk (or a network drive) one request per sector - a second or more for a 30 MB publication.
    // (Very large files are still read from the disk, not loaded whole.)
    let size = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    if size <= 512 * 1024 * 1024 {
        let bytes = std::fs::read(path).map_err(|e| format!("Couldn't open the file: {e}"))?;
        return streams_of(std::io::Cursor::new(bytes));
    }
    let file = std::fs::File::open(path).map_err(|e| format!("Couldn't open the file: {e}"))?;
    streams_of(std::io::BufReader::new(file))
}

fn streams_of<F: std::io::Read + std::io::Seek>(file: F) -> Result<Streams, String> {
    let mut comp = cfb::CompoundFile::open(file).map_err(|_| "This file isn't a Publisher document (it isn't an OLE compound file).".to_string())?;
    let mut read = |name: &str| -> Vec<u8> {
        let mut buf = Vec::new();
        if let Ok(mut s) = comp.open_stream(name) {
            let len = s.len() as usize;
            if len <= 512 * 1024 * 1024 {
                buf = vec![0u8; len];
                if s.read_exact(&mut buf).is_err() {
                    buf.clear();
                }
            } else {
                let _ = s.read_to_end(&mut buf);
            }
        }
        buf
    };
    let s = Streams { contents: read("/Contents"), escher: read("/Escher/EscherStm"), delay: read("/Escher/EscherDelayStm"), quill: read("/Quill/QuillSub/CONTENTS") };
    if s.contents.is_empty() && s.quill.is_empty() && s.escher.is_empty() {
        return Err("This compound file has none of the parts a Publisher document has.".into());
    }
    Ok(s)
}

/// seq -> (chunk type, offset, parent seq)
fn contents_chunks(d: &[u8]) -> BTreeMap<u32, (u32, usize, Option<u32>)> {
    let mut chunks = BTreeMap::new();
    let Some(trailer) = u32_at(d, 0x1a).map(|v| v as usize) else { return chunks };
    if trailer + 4 >= d.len() {
        return chunks;
    }
    let mut o = trailer + 4;
    let mut dir: Option<(usize, usize)> = None;
    for i in 0..3 {
        let Some(&ty) = d.get(o + 1) else { return chunks };
        let l = block_len(ty);
        let p = o + 2;
        if l < 0 {
            let Some(len) = u32_at(d, p).map(|v| v as usize) else { return chunks };
            if i == 2 && ty == 0x90 {
                dir = Some((p + 4, p + len));
            }
            o = p + len;
        } else {
            o = p + l as usize;
        }
    }
    let Some((start, end)) = dir else { return chunks };
    for (seq, b) in parse_blocks(d, start, end, 0).iter().enumerate() {
        if b.ty == 0x88 {
            if let BVal::List(sub) = &b.val {
                if let (Some(t), Some(off)) = (int(sub, 2), int(sub, 4)) {
                    chunks.insert(seq as u32, (t, off as usize, int(sub, 5)));
                }
            }
        }
    }
    chunks
}

fn fmt_blocks(bs: &[Block], indent: usize, out: &mut String) {
    use std::fmt::Write;
    for b in bs {
        let pad = " ".repeat(indent);
        match &b.val {
            BVal::None => { let _ = writeln!(out, "{pad}{:02x}/{:02x}", b.id, b.ty); }
            BVal::Int(v) => { let _ = writeln!(out, "{pad}{:02x}/{:02x} = {v} (0x{v:x})", b.id, b.ty); }
            BVal::Bytes(x) => { let _ = writeln!(out, "{pad}{:02x}/{:02x} = {:02x?}", b.id, b.ty, x); }
            BVal::Str(s) => { let _ = writeln!(out, "{pad}{:02x}/{:02x} = {s:?}", b.id, b.ty); }
            BVal::List(l) => {
                let _ = writeln!(out, "{pad}{:02x}/{:02x} [", b.id, b.ty);
                if l.len() > 400 {
                    let _ = writeln!(out, "{pad}  ... {} blocks", l.len());
                } else {
                    fmt_blocks(l, indent + 2, out);
                }
                let _ = writeln!(out, "{pad}]");
            }
        }
    }
}

fn fmt_eshape(s: &EShape, indent: usize, out: &mut String) {
    use std::fmt::Write;
    let pad = " ".repeat(indent);
    let _ = writeln!(out, "{pad}sp id={} type={} flags=0x{:x} seq={:?} text={:?} anchor={:?} child={:?} grp={:?} cell={:?}", s.spid, s.shape_type, s.flags, s.seq, s.text_id, s.anchor, s.child_anchor, s.group_rect, s.cell_ref);
    let mut keys: Vec<_> = s.props.iter().collect();
    keys.sort();
    let props: Vec<String> = keys.iter().map(|(k, v)| format!("{k:x}={v:x}")).collect();
    let _ = writeln!(out, "{pad}   props {}", props.join(" "));
    if s.cell_ref.is_some() || s.anchor.is_none() {
        let _ = writeln!(out, "{pad}   anchorblocks {}", s.anchor_dbg);
    }
    let rc: Vec<String> = s.recs.iter().map(|(t, i, o, l)| format!("{t:x}/{i:x}@{o:x}+{l}")).collect();
    let _ = writeln!(out, "{pad}   recs {}", rc.join(" "));
    let _ = writeln!(out, "{pad}   anchor {}", s.anchor_dbg);
    let cx: Vec<String> = s.complex.iter().map(|(k, v)| format!("{k:x}:{}b", v.len())).collect();
    if !cx.is_empty() {
        let _ = writeln!(out, "{pad}   complex {}", cx.join(" "));
        if let Some(b) = s.complex.get(&0x382) {
            let _ = writeln!(out, "{pad}   link {}", b.iter().map(|x| format!("{x:02x}")).collect::<String>());
        }
    }
    for c in &s.children {
        fmt_eshape(c, indent + 2, out);
    }
}

pub fn dump_raw(path: &std::path::Path) -> Result<String, String> {
    use std::fmt::Write;
    let s = read_streams(path)?;
    let mut out = String::new();
    let _ = writeln!(out, "== Contents ({} bytes)", s.contents.len());
    for (seq, (t, off, parent)) in contents_chunks(&s.contents) {
        let _ = writeln!(out, "chunk seq={seq} (0x{seq:x}) type=0x{t:x} off=0x{off:x} parent={parent:?}");
        fmt_blocks(&chunk_blocks(&s.contents, off), 2, &mut out);
    }
    let _ = writeln!(out, "== Escher ({} bytes, delay {} bytes)", s.escher.len(), s.delay.len());
    let e = parse_escher(&s.escher, &s.delay);
    let _ = writeln!(out, "blips: {}", e.blips.len());
    for (i, d) in e.drawings.iter().enumerate() {
        let _ = writeln!(out, "drawing {i}");
        for sh in d {
            fmt_eshape(sh, 2, &mut out);
        }
    }
    let _ = writeln!(out, "== Quill ({} bytes)", s.quill.len());
    for r in quill_refs(&s.quill) {
        let _ = writeln!(out, "ref {:?} id={} off=0x{:x} len={}", r.name, r.id, r.offset, r.len);
    }
    Ok(out)
}

pub fn dump_hex(path: &std::path::Path, stream: &str, off: usize, len: usize) -> Result<String, String> {
    use std::fmt::Write;
    let s = read_streams(path)?;
    let d = match stream {
        "quill" => &s.quill,
        "contents" => &s.contents,
        "escher" => &s.escher,
        _ => &s.delay,
    };
    let mut out = String::new();
    let end = (off + len).min(d.len());
    let mut o = off;
    while o < end {
        let row = &d[o..(o + 16).min(end)];
        let hex: Vec<String> = row.iter().map(|b| format!("{b:02x}")).collect();
        let asc: String = row.iter().map(|&b| if (0x20..0x7f).contains(&b) { b as char } else { '.' }).collect();
        let _ = writeln!(out, "{o:06x}  {:<48} {asc}", hex.join(" "));
        o += 16;
    }
    Ok(out)
}

#[cfg(test)]
mod link_tests {
    use super::*;

    fn le(v: u32) -> Vec<u8> {
        v.to_le_bytes().to_vec()
    }
    /// A block of numbers as the text stream stores them: its size, then (id, type 0x22, value)s.
    fn block(items: &[(u8, u32)]) -> Vec<u8> {
        let mut b = le(4 + items.len() as u32 * 6);
        for (id, v) in items {
            b.extend([*id, 0x22]);
            b.extend(le(*v));
        }
        b
    }
    /// A TOKN chunk (see `tokens`) for tokens given as (start, properties, string index).
    fn chunk(story_len: u32, tokens: &[(u32, Vec<(u8, u32)>, u32)], strings: &[&str]) -> Vec<u8> {
        let mut b = le(tokens.len() as u32);
        b.extend(le(0x0c));
        b.extend([0xff, 0xff, 0x01, 0x00]);
        for t in tokens {
            b.extend(le(t.0));
        }
        b.extend(le(story_len));
        for t in tokens {
            b.extend(block(&t.1));
        }
        for t in tokens {
            b.extend(block(&[(0, t.2)]));
        }
        let mut table = le(strings.len() as u32);
        table.extend([0u8; 12]);
        let mut offs = strings.len() as u32 * 4;
        let mut body = Vec::new();
        for s in strings {
            table.extend(le(offs));
            let u: Vec<u16> = s.encode_utf16().collect();
            body.extend((u.len() as u16).to_le_bytes());
            body.extend(u.iter().flat_map(|c| c.to_le_bytes()));
            offs += 2 + u.len() as u32 * 2;
        }
        table.extend(body);
        b.extend(le(table.len() as u32 + 4));
        b.extend(table);
        b
    }
    fn read(bytes: &[u8]) -> Vec<Token> {
        // (the chunk sits somewhere inside the stream)
        let mut d = vec![0xEEu8; 7];
        d.extend(bytes);
        d.extend([0xEE; 9]);
        tokens(&d, &QRef { name: "TOKN".into(), id: 0, offset: 7, len: bytes.len() })
    }

    #[test]
    fn links_on_words_are_read() {
        // one link, as Publisher wrote it for "Some words with a link in the middle of them"
        let one = chunk(45, &[(16, vec![(0, 0x8c0), (1, 6), (2, 1)], 0)], &["https://www.example.org/words"]);
        let t = read(&one);
        assert_eq!(t.len(), 1);
        assert_eq!((t[0].start, t[0].len, t[0].kind, t[0].text.as_deref()), (16, 6, 1, Some("https://www.example.org/words")));
        // two: the second says only what differs from the first (its length); a third nothing at all
        let three = chunk(
            400,
            &[(2, vec![(0, 0x8c0), (1, 14), (2, 1)], 0), (305, vec![(1, 15)], 1), (350, vec![], 1)],
            &["http://example.org/a", "mailto:someone@example.org"],
        );
        let t = read(&three);
        assert_eq!(t.iter().map(|t| (t.start, t.len, t.kind)).collect::<Vec<_>>(), vec![(2, 14, 1), (305, 15, 1), (350, 15, 1)]);
        assert_eq!(t[1].text.as_deref(), Some("mailto:someone@example.org"));
        assert_eq!(t[2].text.as_deref(), Some("mailto:someone@example.org"));
        // a page number: a field with no string (index -1) and no string table
        let mut page = le(1);
        page.extend(le(0x0c));
        page.extend([0xff, 0xff, 0x01, 0x00]);
        page.extend(le(0));
        page.extend(le(2));
        page.extend(block(&[(0, 0), (1, 1), (2, (-5i32) as u32)]));
        page.extend(block(&[(0, u32::MAX)]));
        let t = read(&page);
        assert_eq!((t.len(), t[0].kind, t[0].text.clone()), (1, -5, None));
        // damaged chunks: cut short anywhere, or with wild numbers - never a panic
        for n in 0..three.len() {
            let _ = read(&three[..n]);
        }
        let mut wild = three.clone();
        for i in (0..wild.len()).step_by(3) {
            wild[i] = 0xff;
            let _ = read(&wild);
        }
    }

    #[test]
    fn form_boxes_are_read_and_drawn() {
        let b = |id: u8, val: BVal| Block { id, ty: 0, val, span: (0, 0) };
        let words = |s: &str| BVal::Str(s.into());
        let list = vec![b(0x51, BVal::Int(4)), b(0x52, BVal::List(vec![
            b(0x0d, BVal::List(vec![b(0, BVal::List(vec![b(0x00, words("Red")), b(0x02, BVal::None)])), b(0, BVal::List(vec![b(0x00, words("Blue"))]))])),
        ]))];
        let f = form_box(&list);
        assert_eq!((f.kind, f.items.clone()), (4, vec![("Red".to_string(), true), ("Blue".to_string(), false)]));
        let button = form_box(&[b(0x51, BVal::Int(5)), b(0x52, BVal::List(vec![b(0x07, words("Send"))]))]);
        let mut sh = Shape { w: 80.0, h: 20.0, shape_type: 201, ..Default::default() };
        draw_form(&mut sh, &button);
        assert_eq!(sh.text.as_ref().unwrap().paras[0].runs[0].text, "Send");
        assert!(sh.fill.is_some() && sh.line.is_some());
        // a kind that isn't known, nothing said about it, and no size: still a box
        for (kind, size) in [(0, 0.0), (3, 0.0), (77, 10.0)] {
            let mut sh = Shape { w: size, h: size, shape_type: 201, ..Default::default() };
            draw_form(&mut sh, &form_box(&[b(0x51, BVal::Int(kind))]));
            assert!(sh.shape_type != 201 && sh.line.is_some());
        }
    }

    #[test]
    fn links_on_objects_are_read() {
        // as Publisher stores "https://www.example.org/shape" with a shape (128 bytes)
        fn hlink(flags: u32, parts: &[Vec<u8>]) -> Vec<u8> {
            let mut b = vec![0xd0, 0xc9, 0xea, 0x79, 0xf9, 0xba, 0xce, 0x11, 0x8c, 0x82, 0x00, 0xaa, 0x00, 0x4b, 0xa9, 0x0b];
            b.extend(le(2));
            b.extend(le(flags));
            for p in parts {
                b.extend(p);
            }
            b
        }
        fn wide(s: &str) -> Vec<u8> {
            s.encode_utf16().chain([0]).flat_map(|c| c.to_le_bytes()).collect()
        }
        fn string(s: &str) -> Vec<u8> {
            let mut b = le(s.encode_utf16().count() as u32 + 1);
            b.extend(wide(s));
            b
        }
        fn url(s: &str) -> Vec<u8> {
            let mut b = vec![0xe0, 0xc9, 0xea, 0x79, 0xf9, 0xba, 0xce, 0x11, 0x8c, 0x82, 0x00, 0xaa, 0x00, 0x4b, 0xa9, 0x0b];
            b.extend(le(wide(s).len() as u32 + 24));
            b.extend(wide(s));
            b.extend([0u8; 24]);
            b
        }
        let plain = hlink(3, &[url("https://www.example.org/shape")]);
        assert_eq!(plain.len(), 128);
        assert_eq!(hlink_address(&plain).as_deref(), Some("https://www.example.org/shape"));
        // with a name to show and a frame before the address; and an address stored as a string
        let named = hlink(0x93, &[string("Our site"), string("_blank"), url("http://example.org/")]);
        assert_eq!(hlink_address(&named).as_deref(), Some("http://example.org/"));
        assert_eq!(hlink_address(&hlink(0x103, &[string("mailto:office@example.org")])).as_deref(), Some("mailto:office@example.org"));
        // not web or e-mail addresses: a place in the publication, a file, a script
        assert_eq!(hlink_address(&hlink(8, &[string("page2")])), None);
        // a page of the publication, as Publisher wrote them; and a file
        let file = |s: &str| {
            let mut b = vec![0x03, 0x03, 0, 0, 0, 0, 0, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0x46, 0, 0];
            b.extend(le(s.len() as u32 + 1));
            b.extend(s.as_bytes());
            b.extend([0, 0xff, 0xff, 0xad, 0xde]);
            b.extend([0u8; 20]);
            b
        };
        for (stored, link) in [("pubref:ohpd,296", Some("page:296")), ("pubref:first,266", Some("page:first")), ("pubref:last,299", Some("page:last")), ("pubref:next,293", Some("page:next")), ("pubref:back,299", Some("page:back")), ("pubref:ohpd,0", None), ("pubref:other,1", None), ("pubref:ohpd", None), ("C:\\Files\\notes.docx", None)] {
            assert_eq!(hlink_address(&hlink(1, &[file(stored)])).as_deref(), link, "{stored}");
        }
        assert_eq!(hlink_address(&hlink(1, &[file("pubref:ohpd,296")])[..50]), None, "cut short");
        assert_eq!(hlink_address(&hlink(0x103, &[string("file:///c:/windows/notepad.exe")])), None);
        assert_eq!(hlink_address(&hlink(3, &[url("javascript:alert(1)")])), None);
        // damaged: cut short anywhere, or lengths that run off the end
        for n in 0..named.len() {
            let _ = hlink_address(&named[..n]);
        }
        let mut long = hlink(0x103, &[le(0xffff_ffff)]);
        long.extend([0x41; 40]);
        assert_eq!(hlink_address(&long), None);
    }

    #[test]
    fn style_names_are_read() {
        // as Publisher stores them: Normal, Title, Heading 1, one of the user's, a number not known
        let mut entries: Vec<Vec<u8>> = [-1i32, -63, -2].iter().map(|n| [vec![0, 0], n.to_le_bytes().to_vec()].concat()).collect();
        for (name, n) in [("Dyfyniad \u{175}yl", 0i32), ("", -999), ("__proto__", 0)] {
            let u: Vec<u16> = name.encode_utf16().collect();
            entries.push([(u.len() as u16).to_le_bytes().to_vec(), u.iter().flat_map(|c| c.to_le_bytes()).collect(), n.to_le_bytes().to_vec()].concat());
        }
        let mut d = le(0);
        d.extend(le(entries.len() as u32));
        d.extend([0u8; 12]);
        let mut at = entries.len() * 4;
        for e in &entries {
            d.extend(le(at as u32));
            at += e.len();
        }
        d.extend(entries.concat());
        let read = |d: &[u8]| style_names(d, &QRef { name: "STSH".into(), id: 0, offset: 0, len: d.len() });
        let own = |s: &str, u: bool| Some((s.to_string(), u));
        assert_eq!(read(&d), vec![None, own("Title", false), own("Heading", false), own("Dyfyniad \u{175}yl", true), None, None]);
        // damaged: cut short anywhere, or with wild numbers - never a panic
        for n in 0..d.len() {
            let _ = read(&d[..n]);
        }
        let mut wild = d.clone();
        for i in (0..wild.len()).step_by(5) {
            wild[i] = 0xff;
            let _ = read(&wild);
        }
    }

    #[test]
    fn underlines_and_tab_stops() {
        // the low byte of the property is the kind; the byte above it is whatever was there
        let r = run_props(&parse_blocks(&[0x1e, 0x10, 0x0b, 0x08], 0, 4, 0));
        assert_eq!((r.underline, r.underline_kind.and_then(underline_name)), (Some(true), Some("wave")));
        let r = run_props(&parse_blocks(&[0x1e, 0x10, 0x01, 0x53], 0, 4, 0));
        assert_eq!((r.underline, r.underline_kind.and_then(underline_name)), (Some(true), None));
        let r = run_props(&parse_blocks(&[0x1e, 0x10, 0x00, 0x08], 0, 4, 0));
        assert_eq!(r.underline, Some(false));
        assert_eq!(underline_name(3), Some("double"));
        assert_eq!(underline_name(0x17), Some("wavyDouble"));
        assert_eq!(underline_name(5), None);
        assert_eq!(crate::model::web_address(" https://example.org/a?b=1 "), Some("https://example.org/a?b=1"));
        assert_eq!(crate::model::web_address("https://example.org/\"><script>"), None);
        assert_eq!(crate::model::web_address("www.example.org"), None);
    }
}

include!("builder.rs");

#[cfg(test)]
mod lost_tests {
    use super::*;

    fn le(v: u32) -> Vec<u8> {
        v.to_le_bytes().to_vec()
    }
    /// A shape's place as Publisher stores it: a record 0xF010 with its size and tagged numbers.
    fn place(items: &[(u8, u8, i32)]) -> EShape {
        let mut b = le(4 + items.len() as u32 * 6);
        for (id, ty, v) in items {
            b.extend([*id, *ty]);
            b.extend(v.to_le_bytes());
        }
        let mut d = vec![0, 0, 0x10, 0xf0];
        d.extend(le(b.len() as u32));
        d.extend(b);
        let n = d.len();
        parse_sp(&d, 0, n)
    }

    /// 0.3.88: a coordinate that is 0 (an edge on the page's centre line) is left out.
    #[test]
    fn an_edge_on_the_centre_line() {
        assert_eq!(place(&[(1, 0x20, -9), (2, 0x20, -8), (3, 0x20, 7), (4, 0x20, 6)]).anchor, Some([-9, -8, 7, 6]));
        assert_eq!(place(&[(2, 0x20, -8), (3, 0x20, 7), (4, 0x20, 6)]).anchor, Some([0, -8, 7, 6]));
        assert_eq!(place(&[(1, 0x20, -9), (2, 0x20, -8)]).anchor, Some([-9, -8, 0, 0]));
        // (a table's cell names its table and has no place of its own)
        let cell = place(&[(1, 0x20, 1), (2, 0x68, 310), (4, 0x20, 1), (6, 0x20, 1), (7, 0x20, 1)]);
        assert_eq!((cell.anchor, cell.border_ref.is_some()), (None, true));
        assert_eq!(place(&[(2, 0x68, 310), (3, 0x20, 5)]).cell_ref, Some((310, 5)));
    }

    /// 0.3.88: with a table as the third text of a publication, its list of cells ("TCD " 2) comes
    /// before the lengths of the texts ("STRS") and was taken for them: no word was read.
    #[test]
    fn a_table_as_the_third_text() {
        let text: Vec<u8> = "One\rTwo\rab\r".encode_utf16().flat_map(|c| c.to_le_bytes()).collect();
        let syid: Vec<u8> = [4u32, 3, 7, 8, 9].iter().flat_map(|v| v.to_le_bytes()).collect();
        let cells: Vec<u8> = [2u32, 0, 0xff00, 1, 3].iter().flat_map(|v| v.to_le_bytes()).collect();
        let lens: Vec<u8> = [3u32, 8, 255, 4, 4, 3].iter().flat_map(|v| v.to_le_bytes()).collect();
        let parts: [(&[u8; 4], u16, &Vec<u8>); 4] = [(b"TEXT", 0, &text), (b"SYID", 0, &syid), (b"TCD ", 2, &cells), (b"STRS", 0, &lens)];
        let mut d = vec![0u8; 0x18];
        d.extend([0, 0, parts.len() as u8, 0]);
        d.extend(le(0xffff_ffff));
        let mut at = d.len() + parts.len() * 24;
        for (name, id, b) in &parts {
            d.extend([24, 0]);
            d.extend(name.iter());
            d.extend(id.to_le_bytes());
            d.extend([0u8; 8]);
            d.extend(le(at as u32));
            d.extend(le(b.len() as u32));
            at += b.len();
        }
        for (_, _, b) in &parts {
            d.extend(b.iter());
        }
        assert_eq!(parse_quill(&d).unwrap().stories, vec![(7, 0, 4), (8, 4, 8), (9, 8, 11)]);
    }
}
