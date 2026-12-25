// Building the document model from the parsed streams.
// (Included into pubfile.rs so it can use the parser's private types.)

use crate::model::*;

const PT: f64 = 12700.0; // EMU per point

fn emu(v: u32) -> f64 {
    v as i32 as f64 / PT
}

use crate::outline::{mso_array, outline};

/// Gradient colours (fill colour at 0, second colour at 1) laid out for a focus (-1 to 1): 0 as
/// they are, 1 or -1 the other way round, and anything between there and back - from the fill
/// colour when it is above 0, from the second colour when below (0.4.2, tools/makeprobe33.vbs;
/// Publisher draws them all with the turn in the middle).
fn focus_stops(stops: &[(String, f64)], focus: f64) -> Vec<(String, f64)> {
    let back = || stops.iter().rev().map(|(c, p)| (c.clone(), 1.0 - p));
    if focus.abs() <= 0.005 {
        return stops.to_vec();
    }
    if focus.abs() >= 0.995 {
        return back().collect();
    }
    let there: Vec<(String, f64)> = if focus > 0.0 { stops.to_vec() } else { back().collect() };
    let mut out: Vec<(String, f64)> = there.iter().map(|(c, p)| (c.clone(), p / 2.0)).collect();
    out.extend(there.iter().rev().skip(1).map(|(c, p)| (c.clone(), 1.0 - p / 2.0)));
    out
}

/// A colour given as a change of the fill's own (0x10PP01F0 darker, 0x10PP02F0 lighter; PP 255 for
/// no change): the second colour of Publisher's one-colour blends (0.4.2).
fn changed_color(c: u32, fill: &str) -> Option<String> {
    if c >> 24 != 0x10 || c & 0xff != 0xf0 {
        return None;
    }
    let k = ((c >> 16) & 0xff) as f64 / 255.0;
    let mut out = String::from("#");
    for i in 0..3 {
        let v = u8::from_str_radix(fill.get(1 + i * 2..3 + i * 2)?, 16).ok()? as f64;
        let v = match (c >> 8) & 0xf {
            1 => v * k,
            2 => 255.0 - (255.0 - v) * k,
            _ => return None,
        };
        out.push_str(&format!("{:02x}", v.round() as u8));
    }
    Some(out)
}

#[cfg(test)]
mod freeform_tests {
    use super::*;

    fn array(cb: u16, items: &[u8]) -> Vec<u8> {
        let n = (items.len() / cb as usize) as u16;
        let mut v = Vec::new();
        for x in [n, n, cb] {
            v.extend_from_slice(&x.to_le_bytes());
        }
        v.extend_from_slice(items);
        v
    }

    #[test]
    fn move_curve_line_close() {
        let mut s = EShape::default();
        let mut p = Vec::new();
        for (x, y) in [(0i32, 0i32), (10, 0), (20, 10), (20, 20), (0, 20)] {
            p.extend_from_slice(&x.to_le_bytes());
            p.extend_from_slice(&y.to_le_bytes());
        }
        s.complex.insert(0x145, array(8, &p));
        let mut g = Vec::new();
        for v in [0x4000u16, 0x2001, 0x0001, 0x6001, 0x8000] {
            g.extend_from_slice(&v.to_le_bytes());
        }
        s.complex.insert(0x146, array(2, &g));
        s.props.insert(0x142, 20);
        s.props.insert(0x143, 20);
        let path = outline(&s.props, &s.complex, false).unwrap();
        assert_eq!(path.d, "M0 0 C10 0 20 10 20 20 L0 20 Z");
        assert_eq!(path.geo, [0.0, 0.0, 20.0, 20.0]);
    }

    /// Damaged outlines (any bytes, sizes and counts) give a path or nothing - no crash, and
    /// never more drawing than the points they hold.
    #[test]
    fn damaged_freeforms() {
        let mut seed: u64 = 0x2026_1128;
        let mut next = || {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (seed >> 33) as u32
        };
        for _ in 0..4000 {
            let mut s = EShape::default();
            for id in [0x145u16, 0x146, 0x156] {
                let len = (next() % 200) as usize;
                let mut b: Vec<u8> = (0..len).map(|_| next() as u8).collect();
                if b.len() >= 6 && next() % 2 == 0 {
                    // a plausible header with a random count and element size
                    let n = (next() % 70000) as u16;
                    let cb = [2u16, 4, 8, 0xfff0, 0, 3, 0xffff][(next() % 7) as usize];
                    b[0..2].copy_from_slice(&n.to_le_bytes());
                    b[4..6].copy_from_slice(&cb.to_le_bytes());
                }
                s.complex.insert(id, b);
            }
            for id in 0x140u16..=0x143 {
                if next() % 3 == 0 {
                    s.props.insert(id, next());
                }
            }
            if let Some(p) = outline(&s.props, &s.complex, false) {
                assert!(p.d.len() < 200 * 40, "path too long: {}", p.d.len());
                assert!(p.geo[2] > p.geo[0] && p.geo[3] > p.geo[1]);
            }
        }
    }

    #[test]
    fn merge_columns_and_quotation_marks() {
        let c: Vec<String> = ["First name", "Price  £", ""].map(String::from).to_vec();
        assert_eq!(merge_name(&c, 0, "First name").as_deref(), Some("First name"));
        assert_eq!(merge_name(&c, 1, "Price £").as_deref(), Some("Price £"));
        // (words somebody put in such marks, another column, a column without a name, none there)
        assert_eq!(merge_name(&c, 0, "Bonjour"), None);
        assert_eq!(merge_name(&c, 1, "First name"), None);
        assert_eq!(merge_name(&c, 2, ""), None);
        assert_eq!(merge_name(&c, 9, "First name"), None);
    }

    #[test]
    fn gradient_focus() {
        let two = vec![("#000000".to_string(), 0.0), ("#ffffff".to_string(), 1.0)];
        assert_eq!(focus_stops(&two, 0.0), two);
        // 100: the other way round
        assert_eq!(focus_stops(&two, 1.0), vec![("#ffffff".to_string(), 0.0), ("#000000".to_string(), 1.0)]);
        // 50: fill colour, second colour in the middle, fill colour; -50: the other way about
        assert_eq!(focus_stops(&two, 0.5), vec![("#000000".to_string(), 0.0), ("#ffffff".to_string(), 0.5), ("#000000".to_string(), 1.0)]);
        assert_eq!(focus_stops(&two, -0.5), vec![("#ffffff".to_string(), 0.0), ("#000000".to_string(), 0.5), ("#ffffff".to_string(), 1.0)]);
    }
}

struct TableInfo {
    col_w: Vec<f64>,
    row_h: Vec<f64>,
    cells_seq: Option<u32>,
}

#[derive(Clone, Default)]
struct CellInfo {
    r0: u32,
    r1: u32,
    c0: u32,
    c1: u32,
    margins: [f64; 4],
    valign: u32,
    /// the words are turned on their side (field 6: 2; tools/makeprobe39.vbs)
    turned: bool,
    /// the height and the width it was given for its words (fields 9 and 14), without its lines
    needs: [f64; 2],
}

#[derive(Default, Debug)]
struct PageInfo {
    seq: u32,
    shapes: Vec<u32>,
    master: Option<u32>,
    is_master: bool,
    visible: bool,
    /// One side of a two-page master (0 the left, 1 the right).
    master_half: bool,
    /// The page-sized shape that carries the page background's fill.
    background: Option<u32>,
    /// The master page's items are left off ("None" in Publisher's list of master pages).
    ignore_master: bool,
    /// The chunks with its margins and columns (a master page's) and its ruler guides.
    layout: Option<u32>,
    guides: Option<u32>,
    name: String,
}

/// A chunk of guides (type 0x4c, measured with tools/makeprobe15.vbs): places across the page,
/// then down it. For margins: the left and right margin with the middles of the gaps between the
/// columns in between, then the same for the top and bottom; the gaps are kept as their halves.
#[derive(Default, Debug, Clone)]
struct GuideChunk {
    v: Vec<f64>,
    h: Vec<f64>,
    gap: [f64; 2],
}
impl GuideChunk {
    /// As margins, for a page `w` by `h` points; `None` if they can't be.
    fn layout(&self, w: f64, h: f64) -> Option<Layout> {
        let (l, r) = (*self.v.first()?, *self.v.last()?);
        let (t, b) = (*self.h.first()?, *self.h.last()?);
        if self.v.len() < 2 || self.h.len() < 2 || !(l >= 0.0 && t >= 0.0 && r > l && b > t && r <= w + 0.5 && b <= h + 0.5) {
            return None;
        }
        let r2 = |v: f64| (v * 100.0).round() / 100.0;
        Some(Layout {
            left: r2(l),
            top: r2(t),
            right: r2((w - r).max(0.0)),
            bottom: r2((h - b).max(0.0)),
            columns: (self.v.len() - 1).min(20) as u32,
            rows: (self.h.len() - 1).min(20) as u32,
            column_gap: r2((self.gap[0] * 2.0).clamp(0.0, 200.0)),
            row_gap: r2((self.gap[1] * 2.0).clamp(0.0, 200.0)),
        })
    }
    /// As guides dragged out of the rulers.
    fn guides(&self, w: f64, h: f64) -> Guides {
        let on = |list: &[f64], max: f64| list.iter().copied().filter(|v| *v >= 0.0 && *v <= max).take(100).map(|v| (v * 100.0).round() / 100.0).collect();
        Guides { h: on(&self.h, h), v: on(&self.v, w) }
    }
}

#[derive(Default)]
struct ContentsInfo {
    width: Option<f64>,
    height: Option<f64>,
    pages: Vec<PageInfo>,
    guides: HashMap<u32, GuideChunk>,
    /// What is on the scratch area, beside the pages.
    scratch: Vec<u32>,
    palette: Vec<[u8; 3]>,
    default_tab: Option<f64>,
    /// page numbers: the first section's style (0 1, 1 I, 2 i, 3 A, 4 a) and first number
    number_format: u32,
    number_start: u32,
    /// the other sections: the page each starts with (its place in the list of all pages, master
    /// pages too, until that list is known; then its seq), its first number (0: it carries on
    /// from the page before) and its style
    sections: Vec<(u32, u32, u32)>,
    tables: HashMap<u32, TableInfo>,
    cells: HashMap<u32, Vec<CellInfo>>,
    /// inline object number -> shape chunk seq
    inline_ids: HashMap<u32, u32>,
    /// shape seq -> how text flows around it (Publisher's wrap type: 0 none, 1 square,
    /// 2 tight, 3 through, 4 top and bottom); square when not stored
    wrap_types: HashMap<u32, u32>,
    wrap_sides: HashMap<u32, u32>,
    /// picture seq -> the shape it is cropped to (0.4.1, tools/makeprobe32.vbs)
    crop_shapes: HashMap<u32, u32>,
    /// text frame seq -> the shapes Publisher found in its way
    wraps: HashMap<u32, Vec<u32>>,
    /// text frame seq -> vertical alignment of its text (0 top, 1 middle, 2 bottom)
    valigns: HashMap<u32, u32>,
    /// stories Publisher doesn't hyphenate, and how the text of others keeps fitting its box
    no_hyphen: HashSet<u32>,
    fits: HashMap<u32, u32>,
    /// text frame seq -> its position in a chain of linked frames sharing one story
    chains: HashMap<u32, u32>,
    /// text frame seq -> the stories of its "(Continued on page...)" and "(Continued from...)"
    /// notices, where they are switched on
    notices: HashMap<u32, (Option<u32>, Option<u32>)>,
    /// the publication's picture borders: for each, its eight tiles as indices into its pictures
    /// (Windows metafiles)
    border_arts: Vec<(Vec<usize>, Vec<Vec<u8>>)>,
    /// shape seq -> which picture border it has
    border_art_of: HashMap<u32, u32>,
    /// mail merge (0.4.4): the names of the list's columns, the picture frames that take their
    /// picture from one (counted from 1), and the groups repeated for each row
    merge_columns: Vec<String>,
    merge_pictures: HashMap<u32, u32>,
    merge_areas: HashSet<u32>,
    /// web form boxes (0.4.5): what each is and says
    forms: HashMap<u32, FormBox>,
}

/// A box of a web form (page record type 0x21; tools/makeprobe37.vbs). `kind`: 0 one line to type
/// in, 1 several lines, 2 option button, 3 tick box, 4 list, 5 button.
#[derive(Default)]
struct FormBox {
    kind: u32,
    words: String,
    /// ticked, or the option chosen
    on: bool,
    /// a list's lines, and whether each is chosen
    items: Vec<(String, bool)>,
}

fn form_box(bs: &[Block]) -> FormBox {
    let mut f = FormBox { kind: int(bs, 0x51).unwrap_or(0), ..Default::default() };
    let sub: &[Block] = match find(bs, 0x52).map(|b| &b.val) {
        Some(BVal::List(l)) => l,
        _ => &[],
    };
    let words = |l: &[Block], id: u8| match find(l, id).map(|b| &b.val) {
        Some(BVal::Str(s)) => s.chars().take(4000).collect::<String>(),
        _ => String::new(),
    };
    f.words = words(sub, if f.kind == 5 { 0x07 } else { 0x05 });
    f.on = has(sub, 0x04);
    for e in list(sub, 0x0d).unwrap_or(&[]).iter().take(500) {
        if let BVal::List(l) = &e.val {
            f.items.push((words(l, 0x00), has(l, 0x02)));
        }
    }
    f
}

/// Draws a web form box with ordinary shapes, so that the form can be seen, printed and filled in by
/// hand. (Publisher shows them on the screen only; its PDFs and printouts leave them out.)
fn draw_form(sh: &mut Shape, f: &FormBox) {
    const GREY: &str = "#767676";
    let size = (sh.h * 0.62).clamp(6.0, 9.0);
    let para = |text: &str, bold: bool, align: &str| Para {
        align: align.into(),
        spacing: 1.0,
        runs: vec![Run { text: text.into(), font: "Arial".into(), size, bold, color: "#000000".into(), scale: 1.0, ..Default::default() }],
        ..Default::default()
    };
    sh.kind = "shape".into();
    sh.shape_type = 1;
    sh.fill = Some(Fill::default());
    sh.line = Some(Line { color: GREY.into(), width: 0.75, ..Default::default() });
    let body = |paras: Vec<Para>, valign: &str| Some(TextBody { margins: [3.0, 1.0, 3.0, 1.0], valign: valign.into(), columns: 1, paras, no_hyphen: true, ..Default::default() });
    match f.kind {
        // (the space Publisher gives a tick box or option button is wider than its drawing)
        2 | 3 => {
            let d = sh.w.min(sh.h).max(6.0);
            sh.y += (sh.h - d) / 2.0;
            sh.w = d;
            sh.h = d;
            if f.kind == 2 {
                sh.shape_type = 3;
                if f.on {
                    // (a dot in the middle)
                    sh.fill = Some(Fill { color: "#ffffff".into(), color2: Some("#000000".into()), radial: true, rect: Some([0.5; 4]), stops: vec![("#ffffff".into(), 0.0), ("#ffffff".into(), 0.45), ("#000000".into(), 0.55), ("#000000".into(), 1.0)], ..Default::default() });
                }
            } else if f.on {
                let mut p = para("\u{2713}", true, "center");
                p.runs[0].font = "Segoe UI Symbol".into();
                p.runs[0].size = (d * 0.8).clamp(4.0, 72.0);
                sh.text = body(vec![p], "middle");
                if let Some(t) = &mut sh.text {
                    t.margins = [0.0; 4];
                }
            }
        }
        4 => {
            let room = ((sh.h - 2.0) / (size * 1.15)).floor().max(1.0) as usize;
            let paras: Vec<Para> = f.items.iter().take(room).map(|(t, on)| {
                let mut p = para(t, false, "left");
                if *on {
                    p.runs[0].highlight = Some("#cfe2f7".into());
                }
                p
            }).collect();
            sh.text = if paras.is_empty() { None } else { body(paras, "top") };
        }
        5 => {
            sh.fill = Some(Fill { color: "#e6e6e6".into(), ..Default::default() });
            sh.shape_type = 2;
            sh.text = body(vec![para(&f.words, false, "center")], "middle");
        }
        k if !f.words.is_empty() => {
            sh.text = body(f.words.split(['\r', '\n']).filter(|l| !l.is_empty()).map(|l| para(l, false, "left")).collect(), if k == 1 { "top" } else { "middle" });
        }
        _ => {}
    }
}

fn ints(bs: &[Block]) -> Vec<u32> {
    bs.iter().filter_map(|b| if let BVal::Int(v) = b.val { Some(v) } else { None }).collect()
}

fn parse_contents(d: &[u8]) -> ContentsInfo {
    let chunks = contents_chunks(d);
    let mut info = ContentsInfo::default();
    let mut page_order: Vec<u32> = Vec::new();
    let mut pages: HashMap<u32, PageInfo> = HashMap::new();
    for (seq, (t, off, _parent)) in &chunks {
        match t {
            0x44 => {
                let bs = chunk_blocks(d, *off);
                if let Some(sz) = list(&bs, 0x12) {
                    info.width = int(sz, 1).map(emu);
                    info.height = int(sz, 2).map(emu);
                }
                if let Some(pl) = list(&bs, 2) {
                    page_order = ints(pl);
                }
                info.default_tab = int(&bs, 0x15).map(emu).filter(|v| *v > 1.0);
            }
            // sections: the page numbers of each (tools/makeprobe13.ps1, makeprobe26.vbs). (4 and 5
            // are there when the header isn't to show on a section's first page, but Publisher
            // prints it all the same.)
            0x75 => {
                let bs = chunk_blocks(d, *off);
                if let Some(BVal::List(sec)) = list(&bs, 2).and_then(|l| l.first()).map(|b| &b.val) {
                    info.number_start = int(sec, 2).unwrap_or(0);
                    info.number_format = int(sec, 3).unwrap_or(0);
                }
                for e in list(&bs, 2).unwrap_or(&[]).iter().skip(1) {
                    if let BVal::List(sec) = &e.val {
                        if let Some(at) = int(sec, 1) {
                            info.sections.push((at, int(sec, 2).unwrap_or(0), int(sec, 3).unwrap_or(0)));
                        }
                    }
                }
            }
            0x5c => {
                let bs = chunk_blocks(d, *off);
                for e in list(&bs, 2).unwrap_or(&[]) {
                    let c = match &e.val {
                        BVal::List(sub) => int(sub, 1).unwrap_or(0),
                        _ => 0,
                    };
                    info.palette.push([(c & 0xff) as u8, ((c >> 8) & 0xff) as u8, ((c >> 16) & 0xff) as u8]);
                }
            }
            0x43 => {
                let bs = chunk_blocks(d, *off);
                let shapes = list(&bs, 2).map(ints).unwrap_or_default();
                let kind = int(&bs, 0x10).unwrap_or(5);
                let visible = match find(&bs, 6).map(|b| &b.val) {
                    Some(BVal::Bytes(x)) => x.first().copied().unwrap_or(0) != 0,
                    _ => true,
                };
                let name = match find(&bs, 0xf).map(|b| &b.val) {
                    Some(BVal::Str(s)) => s.trim().chars().take(80).collect(),
                    _ => String::new(),
                };
                pages.insert(*seq, PageInfo { seq: *seq, shapes, master: int(&bs, 0xd), is_master: kind == 3, master_half: kind < 2, visible, background: int(&bs, 0xa), ignore_master: has(&bs, 7), layout: int(&bs, 3), guides: int(&bs, 4), name });
            }
            // how each story is laid out (0.3.89; found by asking Publisher itself about 141 boxes
            // of its designs): 4 there = hyphenation switched off; 5 = Text Fit, 1 best, 3 shrink
            0x65 => {
                let bs = chunk_blocks(d, *off);
                for e in list(&bs, 2).unwrap_or(&[]) {
                    let BVal::List(sub) = &e.val else { continue };
                    let Some(id) = int(sub, 1) else { continue };
                    if has(sub, 4) {
                        info.no_hyphen.insert(id);
                    }
                    if let Some(v) = int(sub, 5) {
                        info.fits.insert(id, v);
                    }
                }
            }
            // the columns of the mail merge list. (Where the list is, the chunk before says: that
            // is somebody's file and is left alone.)
            0x5d if info.merge_columns.is_empty() => {
                let bs = chunk_blocks(d, *off);
                for e in list(&bs, 2).unwrap_or(&[]).iter().take(255) {
                    let name = match &e.val {
                        BVal::List(sub) => match find(sub, 2).map(|b| &b.val) {
                            Some(BVal::Str(s)) => s.clone(),
                            _ => String::new(),
                        },
                        _ => String::new(),
                    };
                    info.merge_columns.push(name);
                }
            }
            0x4c => {
                let bs = chunk_blocks(d, *off);
                let at: Vec<f64> = list(&bs, 2).unwrap_or(&[]).iter().filter_map(|b| if let BVal::List(e) = &b.val { Some(emu(int(e, 1).unwrap_or(0))) } else { None }).collect();
                let across = (int(&bs, 6).unwrap_or(0) as usize).min(at.len());
                info.guides.insert(*seq, GuideChunk { v: at[..across].to_vec(), h: at[across..].to_vec(), gap: [emu(int(&bs, 4).unwrap_or(0)), emu(int(&bs, 5).unwrap_or(0))] });
            }
            0x46 => {
                // picture borders (BorderArt): each has a list of pictures and, for its eight
                // tiles, where the tile's picture block sits (counted from the entry's length field)
                let bs = chunk_blocks(d, *off);
                for e in list(&bs, 2).unwrap_or(&[]).iter().take(1000) {
                    let BVal::List(sub) = &e.val else { continue };
                    let blocks: Vec<&Block> = list(sub, 0x0a).unwrap_or(&[]).iter().filter_map(|b| if let BVal::List(l) = &b.val { find(l, 1) } else { None }).collect();
                    let pictures: Vec<Vec<u8>> = blocks.iter().map(|b| d.get(b.span.0..b.span.1).unwrap_or(&[]).to_vec()).collect();
                    // (the tiles' offsets, in order of position, name the pictures in order)
                    let offsets = list(sub, 8).map(ints).unwrap_or_default();
                    let mut distinct = offsets.clone();
                    distinct.sort_unstable();
                    distinct.dedup();
                    let tiles: Vec<usize> = offsets.iter().map(|o| distinct.iter().position(|d| d == o).unwrap_or(0)).collect();
                    info.border_arts.push((tiles, pictures));
                }
            }
            0x10 => {
                let bs = chunk_blocks(d, *off);
                let cols = int(&bs, 0x67).unwrap_or(0) as usize;
                let rows = int(&bs, 0x66).unwrap_or(0) as usize;
                let mut sizes: Vec<f64> = Vec::new();
                for e in list(&bs, 0x6d).unwrap_or(&[]) {
                    if let BVal::List(sub) = &e.val {
                        sizes.push(int(sub, 2).map(emu).unwrap_or(0.0));
                    }
                }
                if sizes.len() >= cols + rows && cols > 0 && rows > 0 {
                    info.tables.insert(*seq, TableInfo { col_w: sizes[..cols].to_vec(), row_h: sizes[cols..cols + rows].to_vec(), cells_seq: int(&bs, 0x6b) });
                }
            }
            0x63 => {
                let bs = chunk_blocks(d, *off);
                let mut cells = Vec::new();
                for e in list(&bs, 2).unwrap_or(&[]) {
                    if let BVal::List(sub) = &e.val {
                        let g = |id: u8| int(sub, id).unwrap_or(0);
                        cells.push(CellInfo { r0: g(1), r1: g(2), c0: g(3), c1: g(4), margins: [emu(g(0x0a)), emu(g(0x0c)), emu(g(0x0b)), emu(g(0x0d))], valign: g(7) & 0xff, turned: g(6) == 2, needs: [emu(g(9)), emu(g(14))] });
                    }
                }
                info.cells.insert(*seq, cells);
            }
            _ => {}
        }
        if !matches!(t, 0x43 | 0x44 | 0x5c | 0x63) {
            let bs = chunk_blocks(d, *off);
            if has(&bs, 0xaa) || has(&bs, 0x68) || has(&bs, 0x27) {
                if let Some(n) = int(&bs, 0x0f) {
                    info.inline_ids.insert(n, *seq);
                }
                if let Some(l) = list(&bs, 0x47) {
                    info.wraps.insert(*seq, ints(l));
                }
                if let Some(v) = int(&bs, 0x35) {
                    info.valigns.insert(*seq, v);
                }
                if let Some(v) = int(&bs, 0x28) {
                    info.chains.insert(*seq, v);
                }
                if has(&bs, 0x31) || has(&bs, 0x32) {
                    let on = if has(&bs, 0x31) { int(&bs, 0x39) } else { None };
                    let from = if has(&bs, 0x32) { int(&bs, 0x38) } else { None };
                    info.notices.insert(*seq, (on, from));
                }
                if let Some(b) = bs.iter().find(|b| b.id == 0x09 && b.ty == 0x18) {
                    if let BVal::Int(v) = b.val {
                        info.border_art_of.insert(*seq, v);
                    }
                }

            }
            // shapes (0x01), tables (0x10), WordArt (0x20) and groups (0x30): a 16-bit field whose
            // low byte is the wrap type (0x05 holds it for top-and-bottom)
            if let Some(v) = int(&bs, 0xb7).filter(|v| has(&bs, 0xb6) && (2..=202).contains(v) && *v != 75) {
                info.crop_shapes.insert(*seq, v);
            }
            if *t == 0x01 {
                if let Some(v) = int(&bs, 0x4a).filter(|v| *v > 0) {
                    info.merge_pictures.insert(*seq, v);
                }
            }
            if *t == 0x21 {
                info.forms.insert(*seq, form_box(&bs));
            }
            if *t == 0x30 && int(&bs, 0xb4) == Some(1) {
                info.merge_areas.insert(*seq);
            }
            if matches!(t, 0x01 | 0x10 | 0x20 | 0x30) || has(&bs, 0xaa) {
                // 0x04: the kind of wrapping; 0x05: the side the text goes on (1 left, 2 right,
                // 3 the wider, 4 neither: above and below only; tools/makeprobe38.vbs. Until
                // 0.4.13 the side was taken for the kind.)
                let short = |id: u8| bs.iter().find(|b| b.id == id && b.ty == 0x10).and_then(|b| if let BVal::Int(v) = b.val { Some(v & 0xff) } else { None });
                let (kind, side) = (short(0x04), short(0x05));
                if let Some(v) = if side == Some(4) && kind != Some(0) { side } else { kind } {
                    info.wrap_types.insert(*seq, v);
                }
                if let Some(v @ 1..=3) = side {
                    info.wrap_sides.insert(*seq, v);
                }
            }
        }
    }
    let masters: HashSet<u32> = pages.values().filter_map(|p| p.master).collect();
    for p in pages.values_mut() {
        if masters.contains(&p.seq) {
            p.is_master = true;
        }
    }
    if page_order.is_empty() {
        page_order = pages.keys().copied().collect();
        page_order.sort();
    }
    // Every file's list ends with four pages of Publisher's own, always these numbers and never
    // shown. In files made from its ready-made designs the first of them is marked as if it were
    // in use, and came up as an empty page at the end. (An empty page somebody added stands before
    // them.) One with something on it is kept, to be safe.
    let own = built_in_pages(&page_order).to_vec();
    info.sections = info.sections.iter().filter_map(|&(at, start, f)| page_order.get(at as usize).map(|&seq| (seq, start, f))).collect();
    for seq in page_order {
        // (the first of them is the scratch area, the grey beside the pages: tools/makeprobe25.vbs)
        if own.first() == Some(&seq) {
            info.scratch = pages.remove(&seq).map(|p| p.shapes).unwrap_or_default();
            continue;
        }
        if own.contains(&seq) && pages.get(&seq).is_some_and(|p| p.shapes.is_empty()) {
            continue;
        }
        // (until 0.4.1 a page without the mark in 0x06 was left out. The mark only says Publisher
        // had laid the page out when it saved: pages full of content are without it in files made
        // by a program or a merge, and Publisher shows them). Still left out without it: Publisher's
        // own pages, even with something on them (the school's files have leftovers there), and the
        // side of a two-page master that no page uses.
        if pages.get(&seq).is_some_and(|p| !p.is_master && !p.visible && (own.contains(&seq) || p.master_half || own.is_empty() && p.shapes.is_empty())) {
            continue;
        }
        if let Some(p) = pages.remove(&seq) {
            info.pages.push(p);
        }
    }
    info
}

/// Makes rows (or columns) bigger, where words on their side need more than they have: `needs` has
/// the first and last row of each cell, and what it needs. A merged cell adds what is still missing
/// after the smaller ones, to its last row. Publisher keeps the sizes from before the words were turned.
fn grow(sizes: &mut [f64], mut needs: Vec<(u32, u32, f64)>) {
    needs.sort_by_key(|(first, last, _)| last.saturating_sub(*first));
    for (first, last, need) in needs {
        let (a, b) = (first as usize, last as usize);
        if a > b || b >= sizes.len() || !need.is_finite() || need > 4000.0 {
            continue;
        }
        let short = need - sizes[a..=b].iter().sum::<f64>();
        if short > 0.0 {
            sizes[b] += short;
        }
    }
}

#[cfg(test)]
#[test]
fn rows_and_columns_grow_for_turned_words() {
    let mut s = [70.0, 70.0, 50.0];
    grow(&mut s, vec![(0, 0, 74.0), (1, 2, 130.0), (0, 2, 100.0), (2, 3, 900.0)]);
    assert_eq!(s, [74.0, 70.0, 60.0]);
    // (the merged cell comes first in the file, and needs no more than the other gives)
    let mut s = [24.0; 3];
    grow(&mut s, vec![(0, 2, 100.0), (0, 0, 48.0)]);
    assert_eq!(s, [48.0, 24.0, 28.0]);
}

/// A cell with a diagonal is two cells in the file, one for each half, each with its own words.
/// They are one here: the words of the upper half come first (going down to the right, the first
/// cell is the lower half).
fn join_halves(first: &mut Cell, other: Vec<Para>, upward: bool) {
    let empty = |paras: &[Para]| paras.iter().all(|p| p.runs.iter().all(|r| r.inline.is_none() && r.text.trim().is_empty()));
    if empty(&other) {
        return;
    }
    if empty(&first.paras) {
        first.paras = other;
    } else if upward {
        first.paras.extend(other);
    } else {
        first.paras.splice(0..0, other);
    }
}

#[cfg(test)]
#[test]
fn both_halves_of_a_cell_with_a_diagonal_are_kept() {
    let paras = |t: &str| vec![Para { runs: vec![Run { text: t.into(), ..Default::default() }], ..Default::default() }];
    let words = |c: &Cell| c.paras.iter().map(|p| p.runs[0].text.clone()).collect::<Vec<_>>().join("/");
    let cell = |t: &str| Cell { paras: paras(t), ..Default::default() };
    let mut c = cell("Day");
    join_halves(&mut c, paras("Lesson"), false);
    assert_eq!(words(&c), "Lesson/Day");
    let mut c = cell("Day");
    join_halves(&mut c, paras("Lesson"), true);
    assert_eq!(words(&c), "Day/Lesson");
    join_halves(&mut c, paras(""), true);
    assert_eq!(words(&c), "Day/Lesson");
    let mut c = cell("");
    join_halves(&mut c, paras("Lesson"), false);
    assert_eq!(words(&c), "Lesson");
}

/// The pages of Publisher's own at the end of a file's page list.
fn built_in_pages(order: &[u32]) -> &[u32] {
    // (the second in what a mail merge or catalogue merge makes)
    const OWN: [[u32; 4]; 2] = [[269, 272, 275, 279], [267, 269, 271, 274]];
    if OWN.iter().any(|own| order.ends_with(own)) { &order[order.len() - 4..] } else { &[] }
}

#[cfg(test)]
#[test]
fn publishers_own_pages_are_told_from_the_users() {
    assert_eq!(built_in_pages(&[300, 310, 269, 272, 275, 279]), &[269, 272, 275, 279]);
    assert_eq!(built_in_pages(&[287, 265, 303, 267, 269, 271, 274]), &[267, 269, 271, 274]);
    assert!(built_in_pages(&[300, 269, 272]).is_empty());
    assert!(built_in_pages(&[269, 272, 275, 279, 300]).is_empty());
}

fn hex_color(c: [u8; 3]) -> String {
    format!("#{:02x}{:02x}{:02x}", c[0], c[1], c[2])
}

/// Office colour reference: 0x08xxxxxx = scheme colour index, 0xFFFFFFFF = none, else 0x00BBGGRR.
fn resolve_color(c: u32, palette: &[[u8; 3]]) -> Option<[u8; 3]> {
    if c == 0xffff_ffff {
        return None;
    }
    let flags = c >> 24;
    if flags & 0x08 != 0 {
        let idx = (c & 0xff) as usize;
        const DEFAULT: [[u8; 3]; 8] = [[0, 0, 0], [0x5b, 0x9b, 0xd5], [0xed, 0x7d, 0x31], [0x9e, 0x9e, 0x9e], [0xff, 0xc0, 0], [0x44, 0x72, 0xc4], [0x70, 0xad, 0x47], [255, 255, 255]];
        return Some(palette.get(idx).copied().unwrap_or(DEFAULT[idx.min(7)]));
    }
    if flags & 0x10 != 0 {
        return Some([0, 0, 0]); // system colour
    }
    Some([(c & 0xff) as u8, ((c >> 8) & 0xff) as u8, ((c >> 16) & 0xff) as u8])
}

/// The scheme colour an Office colour reference names, if it does (`Run::sc` and the like).
fn scheme_slot(c: u32) -> Option<String> {
    (c != 0xffff_ffff && (c >> 24) & 0x08 != 0 && c & 0xff < 8).then(|| (c & 0xff).to_string())
}

/// The same for a colour that may be a scheme colour made lighter or darker: Publisher writes the
/// colour it comes to, and beside it the scheme colour and the change (0x10PP02F4: lighter,
/// 0x10PP01F4: darker; PP 255 for no change - Worksheet_7's half-strength link blue is 0x108001F4).
fn scheme_shade(c: Option<u32>, base: Option<u32>, change: Option<u32>) -> Option<String> {
    if let Some(slot) = c.and_then(scheme_slot) {
        return Some(slot);
    }
    c.filter(|c| c >> 24 == 0)?;
    let (slot, m) = (scheme_slot(base?)?, change?);
    let by = 255 - ((m >> 16) & 0xff);
    match (m >> 24, (m >> 8) & 0xff) {
        (0x10, 1) => Some(format!("{slot}-{by}")),
        (0x10, 2) => Some(format!("{slot}+{by}")),
        _ => None,
    }
}

struct TextCtx<'a> {
    q: &'a QuillData,
    palette: &'a [[u8; 3]],
    merge_columns: &'a [String],
}

/// The name of a column of the mail merge list as a field has it, if there is that column and it
/// is called `shown` (ordinary words in «quotation marks» are never taken for a field).
fn merge_name(columns: &[String], column: u32, shown: &str) -> Option<String> {
    let tidy = |s: &str| s.split_whitespace().collect::<Vec<_>>().join(" ");
    let n = tidy(columns.get(column as usize)?);
    let good = !n.is_empty() && n.chars().count() <= 60 && !n.contains(|c: char| c.is_control() || c == '«' || c == '»');
    (good && n == tidy(shown)).then_some(n)
}

impl TextCtx<'_> {
    fn font(&self, idx: Option<u32>) -> String {
        self.q.fonts.get(idx.unwrap_or(0) as usize).cloned().unwrap_or_else(|| "Calibri".into())
    }

    fn color(&self, idx: Option<u32>) -> String {
        let c = idx.and_then(|i| self.q.colors.get(i as usize)).and_then(|c| resolve_color(*c, self.palette)).unwrap_or([0, 0, 0]);
        hex_color(c)
    }

    fn slot(&self, idx: Option<u32>) -> Option<String> {
        let i = idx? as usize;
        let m = self.q.color_mods.get(i).copied().flatten();
        scheme_shade(self.q.colors.get(i).copied(), m.map(|m| m.0), m.map(|m| m.1))
    }

    /// The publication's named styles worth listing (0.3.78): those some text is in, and those
    /// the user made. Publisher has 36 of its own in every file, most of them alike.
    fn named_styles(&self) -> std::collections::BTreeMap<String, TextStyle> {
        let q = self.q;
        let used: HashSet<usize> = q.paras.iter().filter_map(|p| p.style.map(|n| n as usize)).filter(|n| *n > 0).collect();
        let mut out = std::collections::BTreeMap::new();
        for (n, name) in q.style_names.iter().enumerate() {
            let Some((name, own)) = name else { continue };
            if !(*own || used.contains(&n)) || out.contains_key(name) {
                continue;
            }
            let (Some(r), Some(p)) = (q.style_runs.get(n), q.style_paras.get(n)) else { continue };
            let para = make_para(p, self);
            out.insert(
                name.clone(),
                TextStyle {
                    font: Some(self.font(r.font)),
                    size: Some(r.size.unwrap_or(10.0) as f64),
                    bold: Some(r.bold.unwrap_or(false)),
                    italic: Some(r.italic.unwrap_or(false)),
                    color: Some(self.color(r.color)),
                    sc: self.slot(r.color),
                    align: Some(para.align),
                    after: Some(para.after.clamp(0.0, 1600.0)),
                    underline: Some(r.underline.unwrap_or(false)),
                    underline_style: r.underline_kind.filter(|_| r.underline == Some(true)).and_then(underline_name).map(str::to_string),
                    strike: Some(r.strike.unwrap_or(false)),
                    caps: Some(if r.all_caps == Some(true) { 2 } else if r.small_caps == Some(true) { 1 } else { 0 }),
                    tracking: None,
                    before: Some(para.before.clamp(0.0, 1600.0)),
                    left: Some(para.left.clamp(0.0, 1600.0)),
                    right: Some(para.right.clamp(0.0, 1600.0)),
                    first: Some(para.first.clamp(-1600.0, 1600.0)),
                    spacing: Some(para.spacing),
                    spacing_exact: Some(para.spacing_exact),
                    bullet: Some(para.bullet.map(|b| Bullet { start: None, ..b }).unwrap_or_default()),
                },
            );
        }
        out
    }

    /// Paragraphs for the characters `a..b` of the text stream.
    fn paras(&self, a: usize, b: usize) -> Vec<Para> {
        let q = self.q;
        let b = b.min(q.chars.len());
        let base_run = q.style_runs.first().cloned().unwrap_or_default();
        let base_para = q.style_paras.first().cloned().unwrap_or_default();
        let mut out = Vec::new();
        let mut starts = Vec::new();
        let mut i = a;
        while i < b {
            let mut j = i;
            while j < b && q.chars[j] != 0x0d {
                j += 1;
            }
            let mark = j.min(b - 1);
            let raw = q.pprops[mark].map(|x| q.paras[x].clone()).unwrap_or_default();
            // a paragraph that names a style takes what it doesn't set itself from that style, and
            // so do its characters; the others from the first style
            let styled = raw.style.map(|n| n as usize).filter(|&n| n > 0 && n < q.style_paras.len() && n < q.style_runs.len());
            let base_para = styled.map(|n| &q.style_paras[n]).unwrap_or(&base_para);
            let base_run = styled.map(|n| &q.style_runs[n]).unwrap_or(&base_run);
            let pp = raw.over(base_para);
            let mut para = make_para(&pp, self);
            starts.push(pp.list_start.unwrap_or(1));
            para.style = styled.and_then(|n| q.style_names.get(n).cloned().flatten()).map(|(name, _)| name);
            let mut k = i;
            while k <= mark {
                // (a guide's own text goes above the words, not among them)
                if q.cguide[k] == Some(NOT_SHOWN) {
                    k += 1;
                    continue;
                }
                let mut m = k;
                while m <= mark && q.cprops[m] == q.cprops[k] && q.clink[m] == q.clink[k] && q.cdate[m] == q.cdate[k] && q.cguide[m] == q.cguide[k] && q.cmerge[m] == q.cmerge[k] {
                    m += 1;
                }
                // a date field is one run, in the look of its first letter
                let date = q.cdate[k].and_then(|i| q.dates.get(i as usize));
                if date.is_some() && k > 0 && q.cdate[k - 1] == q.cdate[k] {
                    k = m;
                    continue;
                }
                // ...and so is a place for a word from a list
                let merge = q.cmerge[k].and_then(|i| q.merges.get(i as usize)).and_then(|(column, name)| merge_name(self.merge_columns, *column, name));
                if merge.is_some() && k > 0 && q.cmerge[k - 1] == q.cmerge[k] {
                    k = m;
                    continue;
                }
                let own = q.cprops[k].map(|x| q.runs[x].clone()).unwrap_or_default();
                let mut rp = own.over(base_run);
                // (bold on words whose style is bold already turns it off, as in Word: 0.4.2, a
                // note of the A4 guide's and a heading of Publisher's own newsletter)
                if own.bold == Some(true) && base_run.bold == Some(true) {
                    rp.bold = Some(false);
                }
                if own.italic == Some(true) && base_run.italic == Some(true) {
                    rp.italic = Some(false);
                }
                let mut text = String::new();
                let mut inline = None;
                if m == k + 1 && q.chars[k] == 0xfffc {
                    inline = q.eobj.get(&k).copied();
                }
                for &ch in &q.chars[k..m] {
                    match ch {
                        0x0d => {}
                        0x0b | 0x0a => text.push('\n'),
                        0x09 => text.push('\t'),
                        0x1e => text.push('\u{2011}'),
                        0x1f => text.push('\u{ad}'),
                        x if x < 0x20 || x >= 0xfffe => {}
                        x => text.push(char::from_u32(x as u32).unwrap_or('\u{fffd}')),
                    }
                }
                if date.is_some() {
                    text = "#".into();
                }
                if let Some(name) = &merge {
                    text = format!("«{name}»");
                }
                let guide = q.cguide[k].and_then(|i| q.guides.get(i as usize)).map(|g| {
                    let look = q.cprops.get(g.at).copied().flatten().map(|x| q.runs[x].clone()).unwrap_or_default().over(base_run);
                    let color = self.color(look.color);
                    crate::model::Guide {
                        text: g.text.clone(),
                        font: self.font(look.font),
                        size: (look.size.unwrap_or(10.0) as f64 / g.times).clamp(1.0, 200.0),
                        raise: g.raise,
                        align: if g.align == 3 { 0 } else { g.align },
                        color: Some(color).filter(|c| *c != self.color(rp.color)),
                    }
                });
                let run = Run {
                    text,
                    letters: rp.letter_shapes(),
                    guide,
                    font: self.font(rp.font),
                    size: rp.size.unwrap_or(10.0) as f64,
                    bold: rp.bold.unwrap_or(false),
                    italic: rp.italic.unwrap_or(false),
                    underline: rp.underline.unwrap_or(false),
                    color: self.color(rp.color),
                    sc: self.slot(rp.color),
                    script: rp.script.unwrap_or(0),
                    strike: rp.strike.unwrap_or(false),
                    effect: rp.effect.unwrap_or(0),
                    caps: if rp.all_caps == Some(true) { 2 } else if rp.small_caps == Some(true) { 1 } else { 0 },
                    tracking: match rp.tracking {
                        Some(t) if t != 1000 && (100..=6000).contains(&t) => t as f64 / 1000.0,
                        _ => 0.0,
                    },
                    kerning: rp.kerning.map(|k| k as f64 / EMU_PER_PT).filter(|k| k.abs() < 200.0).unwrap_or(0.0),
                    kern_from: rp.kern_from.map(|k| k as f64 / EMU_PER_PT).filter(|k| *k > 0.0 && *k < 2000.0 && (*k - 14.0).abs() > 0.01).unwrap_or(0.0),
                    // (measured: tools/makeprobe9.ps1)
                    scale: match rp.scale {
                        Some(t) if t != 1000 && (10..=6000).contains(&t) => t as f64 / 1000.0,
                        _ => 0.0,
                    },
                    field: if let Some(name) = merge { Some(format!("merge:{name}")) } else if let Some((p, _)) = date { Some(format!("date:{p}")) } else if rp.field == Some(5) { Some("page".into()) } else { None },
                    lang: date.map(|(_, l)| *l).or(rp.lang).filter(|l| *l > 0 && *l < 0x10000).unwrap_or(0),
                    highlight: None,
                    link: q.clink[k].and_then(|i| q.links.get(i as usize)).cloned(),
                    underline_style: rp.underline_kind.filter(|_| rp.underline == Some(true)).and_then(underline_name).map(str::to_string),
                    object: None,
                    inline,
                };
                // the paragraph mark keeps its formatting as an empty run, so that empty
                // paragraphs get the right height
                let same_format = |a: &Run, b: &Run| {
                    a.inline.is_none() && b.inline.is_none() && a.letters == b.letters && a.guide == b.guide && a.font == b.font && a.size == b.size && a.bold == b.bold && a.italic == b.italic && a.underline == b.underline && a.color == b.color && a.script == b.script && a.strike == b.strike && a.effect == b.effect && a.caps == b.caps && a.tracking == b.tracking && a.kerning == b.kerning && a.kern_from == b.kern_from && a.scale == b.scale && a.field == b.field && a.link == b.link && a.underline_style == b.underline_style
                };
                match para.runs.last_mut() {
                    // (words of one colour, only some of them marked as following the scheme, stay together)
                    Some(last) if !run.text.is_empty() && same_format(last, &run) => {
                        last.text.push_str(&run.text);
                        last.sc = last.sc.take().or(run.sc);
                    }
                    Some(_) if run.text.is_empty() => {}
                    _ => para.runs.push(run),
                }
                k = m;
            }
            // (a size that is that of the words anyway isn't one of its own: it follows them)
            if let (Some(b), Some(r)) = (para.bullet.as_mut(), para.runs.first()) {
                b.size = b.size.filter(|s| (s - r.size).abs() > 0.05);
            }
            out.push(para);
            i = j + 1;
        }
        count_lists(&mut out, &starts);
        out
    }
}

/// The numbers of the lists in a text (0.4.15, measured with tools/makeprobe35.vbs). Every line of
/// a list stores the number the list starts at: Publisher counts on while that and the kind of
/// number stay the same, however far in the lines are, and starts again where they change or after
/// a line that has no number. In the model a paragraph has a `start` only where its number isn't
/// the one that counting on (`renderFlow` in render.js) would give it. `stored`: each line's own.
fn count_lists(paras: &mut [Para], stored: &[u32]) {
    let mut last: Option<(u32, u32, u32)> = None; // (kind, stored start, number)
    let mut plain: Option<(u32, f64, u32)> = None; // (kind, left, number), as the page counts
    for (p, &from) in paras.iter_mut().zip(stored) {
        let left = p.left;
        if let Some((b, kind)) = p.bullet.as_mut().and_then(|b| b.number.map(|n| (b, n))) {
            let n = match last {
                Some((k, s, n)) if k == kind && s == from => n + 1,
                _ => from,
            };
            let counted = match plain {
                Some((k, l, n)) if k == kind && l == left => n + 1,
                _ => 1,
            };
            b.start = Some(n).filter(|n| *n != counted);
            last = Some((kind, from, n));
            plain = Some((kind, left, n));
        } else {
            last = None;
            if p.runs.iter().any(|r| !r.text.is_empty() || r.object.is_some() || r.inline.is_some()) {
                plain = None;
            }
        }
    }
}

#[cfg(test)]
#[test]
fn lists_count_as_publisher_does() {
    // (number kind or none, stored start, left) -> the starts that are kept, and the numbers shown
    let check = |lines: &[(Option<u32>, u32, f64)], starts: &[Option<u32>]| {
        let mut paras: Vec<Para> = lines
            .iter()
            .map(|(kind, _, left)| {
                let mut p: Para = serde_json::from_str(r##"{"align":"left","runs":[{"text":"a","font":"Arial","size":12,"color":"#000000"}]}"##).unwrap();
                p.left = *left;
                p.bullet = kind.map(|k| Bullet { text: String::new(), font: None, number: Some(k), start: None, separator: None, size: None });
                p
            })
            .collect();
        count_lists(&mut paras, &lines.iter().map(|l| l.1).collect::<Vec<_>>());
        let got: Vec<_> = paras.iter().map(|p| p.bullet.as_ref().and_then(|b| b.start)).collect();
        assert_eq!(got, starts, "{lines:?}");
    };
    let n = Some(0);
    check(&[(n, 1, 18.0), (n, 1, 18.0)], &[None, None]);
    // 7, 8, 9: each line stores the 7
    check(&[(n, 7, 18.0), (n, 7, 18.0), (n, 7, 18.0)], &[Some(7), None, None]);
    // a line further in counts on; the page alone would start it at 1
    check(&[(n, 1, 18.0), (n, 1, 36.0), (n, 1, 18.0)], &[None, Some(2), Some(3)]);
    // another start, another kind, or a line without a number between them: a new list
    check(&[(n, 1, 18.0), (n, 5, 18.0)], &[None, Some(5)]);
    check(&[(n, 1, 18.0), (Some(4), 1, 18.0)], &[None, None]);
    check(&[(n, 3, 18.0), (None, 1, 0.0), (n, 3, 18.0)], &[Some(3), None, Some(3)]);
}

fn make_para(p: &ParaProps, cx: &TextCtx) -> Para {
    let (spacing, spacing_exact) = match p.spacing {
        Some(v) if v & 1 != 0 => (((v - 1) as f64 / 8.0 / PT).clamp(1.0, 1000.0), true),
        Some(v) if v & 2 != 0 => (((v - 2) as f64 / 1_219_200.0).clamp(0.1, 20.0), false),
        _ => (1.0, false),
    };
    let numbered = matches!(p.list_style, Some(s) if s < 0x17);
    let bullet = if numbered {
        // Publisher's list styles -> the model's number formats (see Bullet::number)
        let number = match p.list_style.unwrap_or(0) {
            1 => 7,
            2 => 6,
            3 => 4,
            4 => 2,
            5 => 13,
            6 => 14,
            7 => 15,
            _ => 0,
        };
        let separator = match p.list_sep {
            Some(0) => Some(")".to_string()),
            Some(1) => Some("()".to_string()),
            Some(3) => Some(String::new()),
            Some(4) => Some(":".to_string()),
            _ => None,
        };
        Some(Bullet { text: String::new(), font: None, number: Some(number), start: p.list_start.filter(|s| *s != 1), separator, size: None })
    } else {
        p.bullet.filter(|c| *c >= 0x20).map(|code| Bullet { text: char::from_u32(code).unwrap_or('\u{2022}').to_string(), font: p.bullet_font.map(|f| cx.font(Some(f))), number: None, start: None, separator: None, size: p.bullet_size.map(|v| v as f64 / PT).filter(|v| *v >= 1.0 && *v <= 999.0) })
    };
    // (kinds and leaders measured with tools/makeprobe10.ps1: 1 is a right stop and 2 a centre
    // one; the leader is the character that fills the gap, ".", "-" or "_")
    let tab = |(pos, kind, leader): &(u32, u32, u32)| Tab {
        pos: *pos as f64 / PT,
        align: match kind & 0xff {
            1 => "right",
            2 => "center",
            3 => "decimal",
            _ => "left",
        }
        .into(),
        leader: char::from_u32(*leader).filter(|c| *c > ' ' && !c.is_control()),
    };
    Para {
        style: None,
        align: match p.align.unwrap_or(0) {
            1 => "right",
            2 => "center",
            3 | 6 => "justify",
            _ => "left",
        }
        .into(),
        left: p.left.map(|v| v as f64 / PT).unwrap_or(0.0),
        right: p.right.map(|v| v as f64 / PT).unwrap_or(0.0),
        first: p.first.map(|v| v as f64 / PT).unwrap_or(0.0),
        before: p.before.map(|v| v as f64 / PT).unwrap_or(0.0),
        after: p.after.map(|v| v as f64 / PT).unwrap_or(0.0),
        spacing,
        spacing_exact,
        bullet,
        drop: p.drop.as_ref().map(|d| DropCap {
            lines: d.lines,
            up: d.up,
            letters: d.letters,
            font: d.font.map(|f| cx.font(Some(f))),
            bold: (d.bold || d.font.is_some()).then_some(d.bold),
            italic: (d.italic || d.font.is_some()).then_some(d.italic),
            color: d.color.filter(|c| *c != 0).map(|c| cx.color(Some(c))),
            sc: d.color.filter(|c| *c != 0).and_then(|c| cx.slot(Some(c))),
            near: false,
        }),
        tabs: p.tabs.iter().map(tab).collect(),
        runs: Vec::new(),
    }
}

struct Conv<'a> {
    info: &'a ContentsInfo,
    esc: &'a Escher,
    text: Option<TextCtx<'a>>,
    /// story id -> (index, first char, end char)
    stories: HashMap<u32, (usize, usize, usize)>,
    /// table chunk seq -> cell index -> styling shape
    cell_shapes: HashMap<u32, HashMap<u32, &'a EShape>>,
    by_seq: HashMap<u32, &'a EShape>,
    /// table chunk seq -> border segments in drawing order
    border_shapes: HashMap<u32, Vec<&'a EShape>>,
    page_w: f64,
    page_h: f64,
    images: Vec<Image>,
    image_of_blip: HashMap<u32, usize>,
    /// picture border number -> its tiles as pictures of the document (None: couldn't be drawn)
    /// The shape being read has a bevel that isn't drawn.
    unbevelled: bool,
    border_tiles: HashMap<(u32, Option<[u8; 3]>), Option<(Vec<usize>, Vec<f64>)>>,
    /// keyed_image results: (picture, colour) -> picture with that colour see-through
    keyed: HashMap<(usize, u32), usize>,
    /// `Document::losses`, and the shapes already counted (a master page's are met on every page)
    losses: std::collections::BTreeMap<String, u32>,
    counted: std::collections::HashSet<u32>,
}

#[derive(Clone, Copy)]
struct GroupMap {
    from: [f64; 4],
    to: [f64; 4],
}

impl GroupMap {
    fn map(&self, r: [i32; 4]) -> [f64; 4] {
        let sx = (self.to[2] - self.to[0]) / (self.from[2] - self.from[0]).abs().max(1.0);
        let sy = (self.to[3] - self.to[1]) / (self.from[3] - self.from[1]).abs().max(1.0);
        [
            self.to[0] + (r[0] as f64 - self.from[0]) * sx,
            self.to[1] + (r[1] as f64 - self.from[1]) * sy,
            self.to[0] + (r[2] as f64 - self.from[0]) * sx,
            self.to[1] + (r[3] as f64 - self.from[1]) * sy,
        ]
    }
}

fn sniff_mime(b: &[u8]) -> &'static str {
    if b.starts_with(&[0x89, b'P', b'N', b'G']) {
        "image/png"
    } else if b.starts_with(&[0xff, 0xd8]) {
        "image/jpeg"
    } else if b.starts_with(b"GIF8") {
        "image/gif"
    } else if b.starts_with(b"BM") {
        "image/bmp"
    } else if b.starts_with(b"II*\0") || b.starts_with(b"MM\0*") {
        "image/tiff"
    } else {
        "application/octet-stream"
    }
}

impl<'a> Conv<'a> {
    fn color(&self, c: u32) -> Option<String> {
        resolve_color(c, &self.info.palette).map(hex_color)
    }

    /// Whether a shape's picture is the nothing Publisher keeps in an empty picture frame.
    fn empty_frame(&self, pib: u32) -> bool {
        pib != 0 && self.esc.blips.get(pib as usize - 1).and_then(|b| b.as_ref()).is_some_and(|(_, label)| label.as_deref() == Some(crate::pubfile::EMPTY_FRAME))
    }

    fn image(&mut self, pib: u32) -> Option<usize> {
        if pib == 0 {
            return None;
        }
        if let Some(i) = self.image_of_blip.get(&pib) {
            return Some(*i);
        }
        let (bytes, _label) = self.esc.blips.get(pib as usize - 1)?.as_ref()?;
        if bytes.is_empty() {
            return None;
        }
        let mut bytes = bytes.clone();
        let mut mime = sniff_mime(&bytes);
        if mime == "image/tiff" || mime == "image/bmp" {
            // browsers don't show these: re-encode as PNG
            if let Ok(img) = image::load_from_memory(&bytes) {
                let mut png = Vec::new();
                if img.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).is_ok() {
                    bytes = png;
                    mime = "image/png";
                }
            }
        }
        let orientation = if mime == "image/jpeg" { crate::images::jpeg_orientation(&bytes) } else { 1 };
        self.images.push(Image { mime: mime.into(), bytes, orientation });
        self.image_of_blip.insert(pib, self.images.len() - 1);
        Some(self.images.len() - 1)
    }

    /// Picture `i` with every pixel of colour `key` (#rrggbb) see-through, as a PNG (once per
    /// picture and colour); the picture itself if it can't be decoded (metafiles).
    fn keyed_image(&mut self, i: usize, key: &str) -> usize {
        let Ok(rgb) = u32::from_str_radix(key.trim_start_matches('#'), 16) else { return i };
        let k = (i, rgb);
        if let Some(j) = self.keyed.get(&k) {
            return *j;
        }
        let src = &self.images[i];
        let orientation = src.orientation;
        let out = image::load_from_memory(&src.bytes).ok().and_then(|img| {
            let mut px = img.to_rgba8();
            let [r, g, b] = [(rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8];
            for p in px.pixels_mut() {
                if p[0] == r && p[1] == g && p[2] == b {
                    p[3] = 0;
                }
            }
            let mut png = Vec::new();
            px.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).ok().map(|_| png)
        });
        let j = match out {
            Some(bytes) => {
                self.images.push(Image { mime: "image/png".into(), bytes, orientation });
                self.images.len() - 1
            }
            None => i,
        };
        self.keyed.insert(k, j);
        j
    }

    /// The tiles of picture border `n`, drawn as PNG pictures (once per publication and colour),
    /// and how long each is along its edge (empty: all square).
    fn border_art(&mut self, n: u32, tint: Option<[u8; 3]>) -> Option<(Vec<usize>, Vec<f64>)> {
        if let Some(t) = self.border_tiles.get(&(n, tint)) {
            return t.clone();
        }
        let info = self.info;
        let mut made = None;
        if let Some((tiles, pictures)) = info.border_arts.get(n as usize) {
            if tiles.len() == 8 && pictures.len() <= 64 {
                let mut at: Vec<Option<usize>> = Vec::new();
                let shape: Vec<f64> = pictures.iter().map(|p| crate::metafile::wmf_size(p).map_or(1.0, |(w, h)| (w / h).clamp(0.1, 10.0))).collect();
                for (p, k) in pictures.iter().zip(&shape) {
                    let png = crate::metafile::to_png(p, true, (160.0 * k.max(1.0)) as u32, (160.0 / k.min(1.0)) as u32);
                    let png = match tint {
                        Some(c) => png.and_then(|b| crate::metafile::tinted(&b, c)),
                        None => png,
                    };
                    at.push(png.map(|bytes| {
                        self.images.push(Image { mime: "image/png".into(), bytes, orientation: 1 });
                        self.images.len() - 1
                    }));
                }
                // (the tiles go round from the top left corner: 1 and 5 lie along, 3 and 7 stand)
                let mut long: Vec<f64> = tiles.iter().enumerate().map(|(i, t)| { let k = shape.get(*t).copied().unwrap_or(1.0); [1.0, k, 1.0, 1.0 / k][i % 4] }).collect();
                if long.iter().all(|k| (0.9..1.1).contains(k)) {
                    long.clear();
                }
                made = tiles.iter().map(|t| at.get(*t).copied().flatten()).collect::<Option<Vec<usize>>>().map(|t| (t, long));
            }
        }
        self.border_tiles.insert((n, tint), made.clone());
        made
    }

    /// The 8 × 8 dots of a pattern fill's bitmap as 16 hex digits: the light dots are the fill
    /// colour (set), the dark ones the second colour (measured against Publisher: probe-background p4).
    fn pattern_bits(&self, pib: u32) -> Option<String> {
        let (bytes, _) = self.esc.blips.get((pib as usize).checked_sub(1)?)?.as_ref()?;
        let img = image::load_from_memory(bytes).ok()?.into_luma8();
        if img.width() < 8 || img.height() < 8 {
            return None;
        }
        let mut bits: u64 = 0;
        for y in 0..8 {
            for x in 0..8 {
                bits <<= 1;
                if img.get_pixel(x, y)[0] >= 128 {
                    bits |= 1;
                }
            }
        }
        Some(format!("{bits:016x}"))
    }

    fn fill(&mut self, s: &EShape, default_on: bool) -> Option<Fill> {
        let bools = s.props.get(&0x1bf).copied();
        let filled = match bools {
            Some(v) if v & (1 << 20) != 0 => v & (1 << 4) != 0,
            _ => default_on,
        };
        if !filled {
            return None;
        }
        let fill_type = s.props.get(&0x180).copied().unwrap_or(0);
        let opacity = s.props.get(&0x182).map(|v| (*v as f64 / 65536.0).clamp(0.0, 1.0)).unwrap_or(1.0);
        let color = match s.props.get(&0x181) {
            Some(v) => self.color(*v)?,
            None => "#ffffff".into(),
        };
        let slot = |v: Option<&u32>| v.and_then(|v| scheme_slot(*v)).unwrap_or_default();
        let mut f = Fill { color, opacity, ..Default::default() };
        // the scheme's colours in it, in the order of `Fill::sc`
        let prop = |id: u16| s.props.get(&id).copied();
        let mut slots = vec![scheme_shade(prop(0x181), prop(0x19e), prop(0x1a0)).unwrap_or_default()];
        let back_slot = scheme_shade(prop(0x183), prop(0x1a2), prop(0x1a4)).unwrap_or_default();
        if (4..=7).contains(&fill_type) {
            let back = s.props.get(&0x183).and_then(|v| changed_color(*v, &f.color).or_else(|| self.color(*v))).unwrap_or_else(|| "#ffffff".into());
            let mut angle = s.props.get(&0x18b).map(|v| *v as i32 as f64 / 65536.0).unwrap_or(0.0);
            // "focus" (percent): see focus_stops. An angle below 0 is half a turn on, which
            // turns a there-and-back blend about.
            let mut focus = s.props.get(&0x18c).map(|v| (*v as i32 as f64 / 100.0).clamp(-1.0, 1.0)).unwrap_or(0.0);
            if angle < 0.0 {
                angle += 180.0;
                if focus.abs() > 0.005 && focus.abs() < 0.995 {
                    focus = -focus;
                }
            }
            // (the model's angle is where the last colour lies, clockwise from the top)
            f.angle = (-angle).rem_euclid(360.0);
            // (0x19c: how the colours are mixed; 0, in the ready-made ones, evenly)
            f.blend = Some(if s.props.get(&0x19c).is_none_or(|v| v & 0x4000_0000 != 0) { "soft" } else { "even" }.into());
            // the colours from the fill colour (0) to the second colour (1): two, or a list of
            // colours and positions (0x197: WordArt's rainbow, chrome and gold styles)
            let mut stops: Vec<(String, f64)> = s
                .complex
                .get(&0x197)
                .and_then(|b| mso_array(b))
                .filter(|(cb, _)| *cb == 8)
                .map(|(_, raw)| {
                    raw.chunks_exact(8)
                        .filter_map(|c| {
                            let v = u32::from_le_bytes([c[0], c[1], c[2], c[3]]);
                            let pos = i32::from_le_bytes([c[4], c[5], c[6], c[7]]) as f64 / 65536.0;
                            Some((format!("{} {}", self.color(v)?, slot(Some(&v))), pos.clamp(0.0, 1.0)))
                        })
                        .collect()
                })
                .unwrap_or_default();
            if stops.len() < 2 {
                stops = vec![(format!("{} {}", f.color, slots[0]), 0.0), (format!("{back} {back_slot}"), 1.0)];
            }
            stops = focus_stops(&stops, focus);
            // (each colour was carried with its scheme colour, if any, after a space)
            let marks: Vec<String> = stops.iter().map(|(c, _)| c.split_once(' ').map_or("", |x| x.1).to_string()).collect();
            for (c, _) in &mut stops {
                c.truncate(c.find(' ').unwrap_or(c.len()));
            }
            slots = vec![marks[0].clone(), marks[marks.len() - 1].clone(), String::new()];
            if stops.len() > 2 {
                slots.extend(marks);
            }
            // from the middle out (the "from centre" and "from shape" styles)
            f.radial = fill_type == 5 || fill_type == 6;
            if f.radial {
                let part = |id: u16| s.props.get(&id).map(|v| *v as i32 as f64 / 65536.0).unwrap_or(0.0).clamp(0.0, 1.0);
                let (l, t) = (part(0x18d), part(0x18e));
                f.rect = Some([l, t, part(0x18f).max(l), part(0x190).max(t)]);
                f.shaped = fill_type == 6;
            }
            f.color = stops[0].0.clone();
            f.color2 = Some(stops[stops.len() - 1].0.clone());
            if stops.len() > 2 {
                f.stops = stops;
            }
        } else if fill_type == 3 || fill_type == 2 {
            f.image = s.props.get(&0x186).copied().and_then(|p| self.image(p));
            // (a texture is repeated at its own size; a picture is stretched over the shape)
            // (on the letters of WordArt it is spread as well)
            if fill_type == 2 && !s.complex.contains_key(&0xc0) {
                f.tile = f.image.and_then(|i| self.images.get(i)).and_then(|im| crate::images::natural_size(&im.bytes));
            }
        } else if fill_type == 1 {
            // a pattern: a small two-colour bitmap
            if let Some(bits) = s.props.get(&0x186).copied().and_then(|p| self.pattern_bits(p)) {
                f.pattern = Some(bits);
                f.back = Some(s.props.get(&0x183).and_then(|v| self.color(*v)).unwrap_or_else(|| "#ffffff".into()));
                slots.extend([String::new(), back_slot]);
            }
        }
        if slots.iter().any(|x| !x.is_empty()) {
            f.sc = Some(slots.join(","));
        }
        // (0x1bf bit 0x20 with its "use" bit: "rotate fill effect with shape"; 0.4.22)
        f.upright = (f.color2.is_some() || f.image.is_some() || f.pattern.is_some()) && !bools.is_some_and(|v| v & 0x0020_0020 == 0x0020_0020);
        Some(f)
    }

    /// A glow (0x87f, with its "use" bit): its colour (0x840), how strong (0x842, 65536ths) and how
    /// far it reaches (0x843; tools/makeprobe34.vbs).
    fn glow(&self, s: &EShape) -> Option<Glow> {
        if !s.props.get(&0x87f).is_some_and(|v| v & 0x10001 == 0x10001) {
            return None;
        }
        let color = s.props.get(&0x840).copied()?;
        let size = s.props.get(&0x843).map(|v| emu(*v)).filter(|r| (0.1..=400.0).contains(r))?;
        let opacity = s.props.get(&0x842).map(|v| (*v as f64 / 65536.0).clamp(0.0, 1.0)).unwrap_or(1.0);
        (opacity > 0.0).then_some(())?;
        Some(Glow { color: self.color(color)?, sc: scheme_slot(color), opacity, size })
    }

    /// Line style from the property set starting at `base` (0x1c0 for the outline).
    fn line(&self, s: &EShape, base: u16, default_on: bool, default_width: f64) -> Option<Line> {
        let on = match s.props.get(&(base + 0x3f)).copied() {
            Some(v) if v & (1 << 19) != 0 => v & (1 << 3) != 0,
            _ => default_on,
        };
        if !on {
            return None;
        }
        let color = match s.props.get(&base) {
            Some(v) => self.color(*v)?,
            None => "#000000".into(),
        };
        let width = s.props.get(&(base + 0x0b)).map(|v| emu(*v)).unwrap_or(default_width);
        if width <= 0.0 {
            return None;
        }
        let get = |off: u16, d: u32| s.props.get(&(base + off)).copied().unwrap_or(d);
        let bools = get(0x3f, 0);
        Some(Line {
            color,
            sc: scheme_shade(s.props.get(&base).copied(), s.props.get(&(base + 0x19)).copied(), s.props.get(&(base + 0x1b)).copied()),
            width,
            dash: get(0x0e, 0),
            start_arrow: get(0x10, 0),
            end_arrow: get(0x11, 0),
            start_arrow_w: get(0x12, 1).min(2),
            start_arrow_l: get(0x13, 1).min(2),
            end_arrow_w: get(0x14, 1).min(2),
            end_arrow_l: get(0x15, 1).min(2),
            // fInsetPen, when its "use" bit is set
            inset: bools & (1 << 22) != 0 && bools & (1 << 6) != 0,
            compound: get(0x0d, 0).min(4),
            // lineEndCapStyle: 0 round, 1 square, 2 flat (the default)
            round: get(0x17, 2) == 0,
        })
    }

    /// Drop shadow (fShadow in the shadow booleans, with its "use" bit).
    fn shadow(&self, s: &EShape) -> Option<Shadow> {
        let bools = s.props.get(&0x23f).copied().unwrap_or(0);
        if bools & (1 << 17) == 0 || bools & (1 << 1) == 0 {
            return None;
        }
        let color = s.props.get(&0x201).and_then(|v| self.color(*v)).unwrap_or_else(|| "#808080".into());
        // a "rich" shadow (type 2): the shape's copy stretched and slanted by four numbers in
        // 65536ths (0x209-0x20c: x from x, x from y, y from x, y from y) about a fixed point
        // (0x210, 0x211: -0.5 to 0.5 of the shape from its middle). Measured on Publisher's
        // WordArt gallery (tools/makeprobe.ps1, page 1).
        let fixed = |id: u16, default: f64| s.props.get(&id).map(|v| *v as i32 as f64 / 65536.0).filter(|v| v.abs() <= 8.0).unwrap_or(default);
        let rich = s.props.get(&0x200).copied() == Some(2);
        let m = [fixed(0x209, 1.0), fixed(0x20a, 0.0), fixed(0x20b, 0.0), fixed(0x20c, 1.0)];
        let matrix = (rich && m != [1.0, 0.0, 0.0, 1.0]).then_some(m);
        let origin = matrix.map(|_| [(fixed(0x210, 0.0) + 0.5).clamp(0.0, 1.0), (fixed(0x211, 0.0) + 0.5).clamp(0.0, 1.0)]);
        Some(Shadow {
            color,
            sc: s.props.get(&0x201).and_then(|v| scheme_slot(*v)),
            opacity: s.props.get(&0x204).map(|v| (*v as f64 / 65536.0).clamp(0.0, 1.0)).unwrap_or(1.0),
            dx: s.props.get(&0x205).map(|v| emu(*v)).unwrap_or(2.0),
            dy: s.props.get(&0x206).map(|v| emu(*v)).unwrap_or(2.0),
            matrix,
            origin,
            blur: s.props.get(&0x21c).map(|v| emu(*v)).filter(|b| (0.0..=200.0).contains(b)).unwrap_or(0.0),
        })
    }

    /// WordArt: the text and font are "geometry text" properties of the shape.
    fn wordart(&self, s: &EShape) -> Option<WordArt> {
        let utf16 = |b: &Vec<u8>| -> String {
            let u: Vec<u16> = b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).take_while(|c| *c != 0).collect();
            String::from_utf16_lossy(&u)
        };
        let text = s.complex.get(&0xc0).map(utf16)?;
        let font = s.complex.get(&0xc5).map(utf16).filter(|f| !f.is_empty()).unwrap_or_else(|| "Arial".into());
        let bools = s.props.get(&0xff).copied().unwrap_or(0);
        let flag = |bit: u32| bools & (1 << (bit + 16)) != 0 && bools & (1 << bit) != 0;
        Some(WordArt {
            text: text.replace("\r\n", "\n").replace('\r', "\n"),
            font,
            bold: flag(5),
            italic: flag(4),
            size: s.props.get(&0xc3).map(|v| *v as f64 / 65536.0).unwrap_or(36.0),
            // gtextFStretch, on unless explicitly off
            stretch: bools & (1 << 26) == 0 || bools & (1 << 10) != 0,
            vertical: flag(13),
            // gtextSpacing and gtextAlign (tools/makeprobe38.vbs)
            spacing: s.props.get(&0xc4).map(|v| *v as f64 / 65536.0).filter(|v| (0.1..=10.0).contains(v) && (v - 1.0).abs() > 0.001).map(|v| (v * 1000.0).round() / 1000.0),
            align: s.props.get(&0xc2).and_then(|v| match v { 0 => Some("stretch"), 2 => Some("left"), 3 => Some("right"), 4 => Some("letters"), 5 => Some("words"), _ => None }).map(str::to_string),
            extrude: self.extrude(s),
        })
    }

    /// 3-D depth (Office 3-D properties 0x280-0x2ff), drawn flat: how far and which way the sides
    /// of the letters show. Office's own projection isn't reproduced; the direction follows the
    /// object's turn when it has one, else its viewpoint (perspective) or skew (parallel)
    /// (compared with Publisher's renders of tools/makeprobe2.ps1's WordArt).
    fn extrude(&self, s: &EShape) -> Option<Extrude> {
        let b = s.props.get(&0x2bf).copied().unwrap_or(0);
        if b & 0x8 == 0 || b & 0x8_0000 == 0 {
            return None;
        }
        let depth = s.props.get(&0x285).map(|v| emu(*v)).unwrap_or(36.0).clamp(0.0, 400.0);
        let deg = |id: u16| s.props.get(&id).map(|v| (*v as i32 as f64 / 65536.0).to_radians());
        let style = s.props.get(&0x2ff).copied().unwrap_or(0);
        let (yrot, xrot) = (deg(0x2c0).unwrap_or(0.0), deg(0x2c1).unwrap_or(0.0));
        let (mut dx, mut dy);
        if yrot.abs() > 1e-6 || xrot.abs() > 1e-6 {
            // turned: the side turned towards the viewer shows
            dx = -yrot.sin();
            dy = xrot.sin();
        } else if style & 0x4 == 0 {
            // perspective: the sides show away from the viewpoint
            let vx = s.props.get(&0x2cb).map(|v| *v as i32).unwrap_or(1_250_000);
            let vy = s.props.get(&0x2cc).map(|v| *v as i32).unwrap_or(-1_250_000);
            dx = -(vx.signum() as f64) * 0.35;
            dy = (vy.signum() as f64) * 0.35;
        } else {
            // parallel: along the skew angle, by the skew amount
            let a = deg(0x2d0).unwrap_or(225f64.to_radians());
            let amount = s.props.get(&0x2d1).map(|v| *v as i32 as f64 / 100.0).unwrap_or(0.5).clamp(0.0, 1.0);
            dx = a.cos() * amount;
            dy = -a.sin() * amount;
        }
        if dx.abs() + dy.abs() < 1e-3 {
            dy = 0.3;
        }
        // (the full depth seen edge-on is too much: Office draws it foreshortened)
        let k = depth * 0.45;
        dx *= k;
        dy *= k;
        let int = |id: u16, d: i32| s.props.get(&id).map(|v| *v as i32).unwrap_or(d) as f64;
        let fixed = |id: u16, d: i32| int(id, d) / 65536.0;
        let view = View3d {
            depth,
            rot_x: xrot.to_degrees(),
            rot_y: yrot.to_degrees(),
            parallel: style & 0x4 != 0,
            skew_angle: fixed(0x2d0, 225 << 16),
            skew_amount: int(0x2d1, 50).clamp(0.0, 100.0) / 100.0,
            vx: int(0x2cb, 1_250_000) / 12700.0,
            vy: int(0x2cc, -1_250_000) / 12700.0,
            vz: int(0x2cd, 9_000_000) / 12700.0,
            ox: fixed(0x2ce, 32768),
            oy: fixed(0x2cf, -32768),
            ambient: fixed(0x2d2, 22178),
            key: [int(0x2d3, 50000), int(0x2d4, 0), int(0x2d5, 10000), fixed(0x2d6, 43712)],
            fill: [int(0x2d7, -50000), int(0x2d8, 0), int(0x2d9, 10000), fixed(0x2da, 43712)],
            light_face: b & 0x1_0000 == 0 || b & 0x1 != 0,
            metallic: b & 0x4_0000 != 0 && b & 0x4 != 0,
            wire: s.props.get(&0x2c9) == Some(&1),
        };
        Some(Extrude { dx, dy, color: s.props.get(&0x287).and_then(|v| self.color(*v)), sc: s.props.get(&0x287).and_then(|v| scheme_slot(*v)), view: Some(view), alt: false, set_off: false })
    }

    fn rect_pt(&self, r: [f64; 4]) -> [f64; 4] {
        // Publisher measures from the centre of the page
        let (cx, cy) = (self.page_w / 2.0, self.page_h / 2.0);
        [cx + r[0] / PT, cy + r[1] / PT, cx + r[2] / PT, cy + r[3] / PT]
    }

    /// Replaces inline-object markers in the text with the shapes they stand for.
    fn attach_objects(&mut self, paras: &mut [Para]) {
        for p in paras.iter_mut() {
            for r in p.runs.iter_mut() {
                let Some(n) = r.inline else { continue };
                let Some(sh) = self.info.inline_ids.get(&n).and_then(|seq| self.by_seq.get(seq)).copied() else { continue };
                let mut out = Vec::new();
                self.convert(sh, None, false, &mut out);
                if let Some(mut shape) = out.pop() {
                    let (dx, dy) = (shape.x, shape.y);
                    shift(&mut shape, -dx, -dy);
                    r.text.clear();
                    r.object = Some(Box::new(shape));
                }
            }
        }
    }

    fn text_body(&mut self, s: &EShape, story: u32) -> Option<TextBody> {
        let (_, a, b) = *self.stories.get(&story)?;
        let m = |id: u16, d: f64| s.props.get(&id).map(|v| emu(*v)).unwrap_or(d);
        let mut paras = self.text.as_ref()?.paras(a, b);
        self.attach_objects(&mut paras);
        if paras.is_empty() {
            paras.push(Para::default());
        }
        Some(TextBody {
            margins: [m(0x81, 7.2), m(0x82, 3.6), m(0x83, 7.2), m(0x84, 3.6)],
            // Office anchors: 0 top, 1 middle, 2 bottom, 3-5 the same centred, 6 top baseline,
            // 7 bottom baseline, 8 top centred baseline, 9 bottom centred baseline
            valign: match s.props.get(&0x87).copied().unwrap_or(0) {
                1 | 4 => "middle",
                2 | 5 | 7 | 9 => "bottom",
                _ => "top",
            }
            .into(),
            // columns and the gap between them (drawing properties 0x8c and 0x8d; measured with
            // tools/makeprobe7.ps1)
            columns: s.props.get(&0x8c).copied().filter(|n| (2..=63).contains(n)).unwrap_or(1) as _,
            column_gap: s.props.get(&0x8d).map(|v| emu(*v)).filter(|g| (0.0..=720.0).contains(g)).unwrap_or(COLUMN_GAP),
            rotate: match s.props.get(&0x88).copied().unwrap_or(0) {
                1 | 3 | 5 => 90.0,
                2 => 270.0,
                _ => 0.0,
            },
            // (the sizes stored are the fitted ones; how "Grow text box to fit" is stored isn't known)
            fit: match self.info.fits.get(&story) {
                Some(1) => Some("best".into()),
                Some(3) => Some("shrink".into()),
                _ => None,
            },
            no_hyphen: self.info.no_hyphen.contains(&story),
            paras,
            story,
            chain: 0,
            continued_on: None,
            continued_from: None,
            wrap: Vec::new(),
            wrap_seq: Vec::new(),
            wrap_with: None,
            exact: None,
        })
    }

    fn table(&mut self, seq: u32, story: Option<u32>) -> Option<Table> {
        let info = self.info;
        let t = info.tables.get(&seq)?;
        let cells_info = t.cells_seq.and_then(|c| info.cells.get(&c)).cloned().unwrap_or_default();
        let (mut taller, mut wider) = (Vec::new(), Vec::new());
        let mut cells = Vec::new();
        let story_range = story.and_then(|id| self.stories.get(&id).copied());
        let ends: Vec<usize> = match (story_range, self.text.as_ref()) {
            (Some((idx, _, _)), Some(cx)) => cx.q.tcd.get(&idx).cloned().unwrap_or_default(),
            _ => Vec::new(),
        };
        let styles = self.cell_shapes.get(&seq).cloned().unwrap_or_default();
        let borders = self.border_shapes.get(&seq).cloned().unwrap_or_default();
        let mut upward = false;
        let (mut cols, mut rows) = (t.col_w.clone(), t.row_h.clone());
        for (i, ci) in cells_info.iter().enumerate() {
            let mut paras = Vec::new();
            if let (Some((_, a, b)), Some(cx)) = (story_range, self.text.as_ref()) {
                let start = if i == 0 { 0 } else { ends.get(i - 1).map(|e| e + 1).unwrap_or(usize::MAX) };
                let end = if i + 1 == cells_info.len() { b - a } else { ends.get(i).map(|e| e + 1).unwrap_or(0) };
                if start < end && a + end <= b {
                    paras = cx.paras(a + start, a + end);
                }
            }
            if paras.iter().any(|p| p.runs.iter().any(|r| r.inline.is_some())) {
                self.attach_objects(&mut paras);
            }
            // (the low byte: Cymru p78's first cell stores 0x8401, middle with flags above it)
            let valign = match ci.valign {
                1 => "middle",
                2 => "bottom",
                _ => "top",
            };
            let mut cell = Cell { r0: ci.r0, r1: ci.r1.max(ci.r0), c0: ci.c0, c1: ci.c1.max(ci.c0), margins: ci.margins, valign: valign.into(), fill: None, borders: [None, None, None, None], paras, diagonal: None, diagonal_up: false, rotate: if ci.turned { 90.0 } else { 0.0 }, exact: None };
            if let Some(cs) = styles.get(&(i as u32)).copied() {
                cell.fill = self.cell_fill(cs);
            }
            // each side takes the last border segment drawn over it; a diagonal is one more
            let (r0, r1, c0, c1) = (cell.r0, cell.r1.saturating_add(1), cell.c0, cell.c1.saturating_add(1));
            // (the side of a merged cell can be in pieces, one to a row or column: it has a line
            // when they reach from end to end - tools/makeprobe39.vbs. 0.4.20)
            let mut pieces: [Vec<(u32, u32, Option<Line>)>; 4] = Default::default();
            for b in &borders {
                let Some((_, kind, [br0, bc0, br1, bc1])) = b.border_ref else { continue };
                let line = self.border_line(b);
                let (at, from, to, sides, ends) = if kind == 1 { (br0, bc0, bc1, [(r0, 1), (r1, 3)], (c0, c1)) } else { (bc0, br0, br1, [(c0, 0), (c1, 2)], (r0, r1)) };
                if matches!(kind, 1 | 2) && from < ends.1 && to > ends.0 && (from > ends.0 || to < ends.1) {
                    for (_, side) in sides.iter().filter(|(edge, _)| *edge == at) {
                        pieces[*side as usize].push((from, to, line.clone()));
                    }
                }
                if kind == 1 && bc0 <= c0 && bc1 >= c1 {
                    if br0 == r0 {
                        cell.borders[1] = line.clone();
                    }
                    if br0 == r1 {
                        cell.borders[3] = line;
                    }
                } else if kind == 2 && br0 <= r0 && br1 >= r1 {
                    if bc0 == c0 {
                        cell.borders[0] = line.clone();
                    }
                    if bc0 == c1 {
                        cell.borders[2] = line;
                    }
                } else if kind == 3 && br0 == r0 && bc0 == c0 && br1 == r1 && bc1 == c1 {
                    // a diagonal (0.4.1): a line, not a bar; mirrored when it goes up
                    cell.diagonal = self.line(b, 0x1c0, true, 0.75);
                    upward = b.flags & 0x40 != 0;
                    cell.diagonal_up = upward && cell.diagonal.is_some();
                }
            }
            for (side, mut parts) in pieces.into_iter().enumerate() {
                let (from, to) = if side % 2 == 1 { (c0, c1) } else { (r0, r1) };
                parts.sort_by_key(|p| p.0);
                let reach = parts.iter().filter(|p| p.2.is_some()).fold(from, |at, p| if p.0 <= at { at.max(p.1) } else { at });
                if cell.borders[side].is_none() && reach >= to {
                    cell.borders[side] = parts.into_iter().find_map(|p| p.2);
                }
            }
            // Publisher widens a column for turned words, and keeps the height their row had: the
            // sizes stored for the table are those from before (tools/makeprobe39.vbs)
            if ci.turned {
                let line = |k: usize| cell.borders[k].as_ref().map_or(0.0, |l| l.width);
                let (last_row, last_col) = (cell.r1 as usize + 1 >= rows.len(), cell.c1 as usize + 1 >= cols.len());
                let half = |edge: bool| if edge { 1.0 } else { 0.5 };
                taller.push((cell.r0, cell.r1, ci.needs[0] + line(1) * half(cell.r0 == 0) + line(3) * half(last_row)));
                wider.push((cell.c0, cell.c1, ci.needs[1] + line(0) * half(cell.c0 == 0) + line(2) * half(last_col)));
            }
            match cells.iter_mut().find(|c: &&mut Cell| (c.r0, c.c0, c.r1, c.c1) == (cell.r0, cell.c0, cell.r1, cell.c1)) {
                Some(first) => {
                    if first.paras.iter().all(|p| p.runs.iter().all(|r| r.inline.is_none() && r.text.trim().is_empty())) {
                        first.rotate = cell.rotate; // (the only words there are)
                    }
                    join_halves(first, cell.paras, upward)
                }
                None => cells.push(cell),
            }
        }
        grow(&mut rows, taller);
        grow(&mut cols, wider);
        Some(Table { cols, rows, cells, no_hyphen: story.is_some_and(|id| info.no_hyphen.contains(&id)), exact_rows: None })
    }

    fn cell_fill(&mut self, cs: &EShape) -> Option<Fill> {
        // a cell is only filled when it names a colour, or a pattern, texture, picture or blend
        if cs.props.contains_key(&0x181) || cs.props.get(&0x180).is_some_and(|k| *k != 0) { self.fill(cs, true) } else { None }
    }

    /// Table borders are stored as thin filled bars: the fill colour is the line colour.
    fn border_line(&self, b: &EShape) -> Option<Line> {
        let filled = match b.props.get(&0x1bf).copied() {
            Some(v) if v & (1 << 20) != 0 => v & (1 << 4) != 0,
            _ => true,
        };
        // (no colour stored: white, as for any fill; black is stored as 0. 0.4.2)
        let color = self.color(b.props.get(&0x181).copied().unwrap_or(0xff_ffff))?;
        let width = b.props.get(&0x1cb).map(|v| emu(*v)).unwrap_or(0.75);
        if !filled || width <= 0.0 {
            return None;
        }
        Some(Line { color, sc: scheme_shade(b.props.get(&0x181).copied(), b.props.get(&0x19e).copied(), b.props.get(&0x1a0).copied()), width, ..Default::default() })
    }

    fn convert(&mut self, s: &EShape, group: Option<GroupMap>, from_master: bool, out: &mut Vec<Shape>) {
        if s.props.get(&0x3bf).map(|v| v & 0x2_0002 == 0x2_0002).unwrap_or(false) {
            return; // hidden
        }
        let emu_rect = match (group, s.child_anchor, s.anchor) {
            (Some(g), Some(c), _) => g.map(c),
            (_, _, Some(a)) => [a[0] as f64, a[1] as f64, a[2] as f64, a[3] as f64],
            _ => {
                // (said, not dropped in silence)
                if let Some(seq) = s.seq.filter(|seq| self.counted.insert(*seq)) {
                    if self.info.tables.contains_key(&seq) || s.text_id.is_some() || s.props.contains_key(&0x104) || s.flags & 0x8 == 0 {
                        *self.losses.entry("place".into()).or_default() += 1;
                    }
                }
                return;
            }
        };
        if !s.children.is_empty() || s.flags & 0x1 != 0 {
            let from = s.group_rect.map(|r| [r[0] as f64, r[1] as f64, r[2] as f64, r[3] as f64]).unwrap_or(emu_rect);
            // (a group on its side: the stored box is the turned one, as for a single object below)
            let mut to = emu_rect;
            let turn = s.props.get(&0x04).map(|v| *v as i32 as f64 / 65536.0).unwrap_or(0.0).rem_euclid(360.0);
            if (45.0..135.0).contains(&turn) || (225.0..315.0).contains(&turn) {
                let (cx, cy, w, h) = ((to[0] + to[2]) / 2.0, (to[1] + to[3]) / 2.0, to[2] - to[0], to[3] - to[1]);
                to = [cx - h / 2.0, cy - w / 2.0, cx + h / 2.0, cy + w / 2.0];
            }
            let gm = GroupMap { from, to };
            let r = self.rect_pt(to);
            let mut g = Shape { seq: s.seq.unwrap_or(0), kind: "group".into(), x: r[0], y: r[1], w: r[2] - r[0], h: r[3] - r[1], from_master, ..Default::default() };
            g.rotation = s.props.get(&0x04).map(|v| *v as i32 as f64 / 65536.0).unwrap_or(0.0);
            g.flip_h = s.flags & 0x40 != 0;
            g.flip_v = s.flags & 0x80 != 0;
            // (a catalogue's block: its first object is only the frame Publisher shows on screen)
            g.merge_area = self.info.merge_areas.contains(&g.seq);
            let frame = |c: &&EShape| g.merge_area && c.shape_type == 75 && c.text_id.is_none() && !c.props.contains_key(&0x104);
            let inside: Vec<_> = s.children.iter().filter(|c| !frame(c)).collect();
            for c in inside {
                self.convert(c, Some(gm), from_master, &mut g.children);
            }
            out.push(g);
            return;
        }
        if s.flags & 0x8 != 0 {
            return; // deleted
        }
        let [x0, y0, x1, y1] = self.rect_pt(emu_rect);
        let (mut x, mut y, mut w, mut h) = (x0.min(x1), y0.min(y1), (x1 - x0).abs(), (y1 - y0).abs());
        let rotation = s.props.get(&0x04).map(|v| *v as i32 as f64 / 65536.0).unwrap_or(0.0);
        let r = rotation.rem_euclid(360.0);
        if (45.0..135.0).contains(&r) || (225.0..315.0).contains(&r) {
            // the stored box is the rotated one: swap to get the shape's own size
            let (cx, cy) = (x + w / 2.0, y + h / 2.0);
            std::mem::swap(&mut w, &mut h);
            x = cx - w / 2.0;
            y = cy - h / 2.0;
        }
        let seq = s.seq.unwrap_or(0);
        let is_text_box = s.shape_type == 202;
        let is_table = self.info.tables.contains_key(&seq);
        let is_line = matches!(s.shape_type, 20 | 32..=40);
        let mut sh = Shape { seq, shape_type: s.shape_type, x, y, w, h, rotation, flip_h: s.flags & 0x40 != 0, flip_v: s.flags & 0x80 != 0, from_master, ..Default::default() };        // Office defaults: shapes are filled white and outlined black unless they say otherwise;
        // pictures have neither by default
        let default_on = !s.props.contains_key(&0x104);
        sh.fill = if is_line || is_table { None } else { self.fill(s, default_on) };
        sh.line = if is_table { None } else { self.line(s, 0x1c0, default_on, 0.75) };
        // (Publisher keeps a shadow, soft edges or a reflection given to a table, but draws none of
        // them, on the screen or on paper: tools/makeprobe29.vbs)
        if !is_table {
            sh.shadow = self.shadow(s);
            (sh.soft_edge, sh.reflection) = (soft_edge(s), reflection(s));
            sh.glow = self.glow(s);
            let bevel = bevel(s);
            let flat = s.props.get(&0x285) == Some(&0) && [0x2c0, 0x2c1].iter().all(|p| s.props.get(p).is_none_or(|v| *v == 0));
            if bevel.is_some() && flat {
                // (a bevel is kept among the 3-D settings: with no depth and no turn it is all there is)
                if s.complex.contains_key(&0xc0) || is_line { self.unbevelled = true } else { sh.bevel = bevel }
            } else if !s.complex.contains_key(&0xc0) {
                self.unbevelled = bevel.is_some();
                sh.extrude = self.extrude(s);
                // (some of Publisher's styles go back "for ever": to a point, nearly)
                if let (Some(v), Some(d)) = (sh.extrude.as_mut().and_then(|e| e.view.as_mut()), s.props.get(&0x285)) {
                    v.depth = emu(*d).clamp(0.0, 20_000.0);
                }
                // (the sides are in the fill colour, which a colour blend may end with)
                let own = s.props.get(&0x181).and_then(|v| self.color(*v));
                if let (Some(e), Some(f), Some(c)) = (sh.extrude.as_mut(), &sh.fill, own) {
                    e.alt = f.color != c && f.color2.as_ref() == Some(&c);
                }
            }
        }
        if let Some(&n) = self.info.border_art_of.get(&seq) {
            let size = s.props.get(&0x1cb).map(|v| emu(*v)).unwrap_or(0.0);
            // (a one-colour border takes the line's second colour: tools/makeprobe33.vbs, "A4 guide" p4)
            let tint = s.props.get(&0x1c2).and_then(|v| resolve_color(*v, &self.info.palette)).filter(|c| *c != [0, 0, 0]);
            if let (true, Some((tiles, long))) = ((1.0..=400.0).contains(&size), self.border_art(n, tint)) {
                sh.border_art = Some(BorderArt { tiles, size, long, design: None });
                sh.line = None;
            }
        }
        if (136..=175).contains(&s.shape_type) {
            sh.wordart = self.wordart(s);
            if sh.wordart.is_some() {
                sh.kind = "shape".into();
            }
        }
        if let Some(pib) = s.props.get(&0x104).copied() {
            sh.image = self.image(pib);
            // Crop to Shape: the picture itself stays a rectangle in the drawing
            if let (true, Some(v)) = (matches!(s.shape_type, 1 | 75), self.info.crop_shapes.get(&seq)) {
                sh.shape_type = *v as u16;
            }
            // "Set Transparent Color": that colour of the picture is see-through (Cymru p39: a
            // white grid picture over a pink frame)
            if let (Some(i), Some(key)) = (sh.image, s.props.get(&0x107).copied().filter(|v| *v != 0xffff_ffff).and_then(|v| self.color(v))) {
                sh.image = Some(self.keyed_image(i, &key));
            }
            let crop = [0x102u16, 0x100, 0x103, 0x101].map(|id| s.props.get(&id).map(|v| *v as i32 as f64 / 65536.0).unwrap_or(0.0));
            if crop.iter().any(|c| *c != 0.0) {
                sh.crop = Some(crop);
            }
        }
        // a freeform (drawn with the freeform, curve or scribble tool): its own outline
        // - and shapes of other kinds that Publisher has cut (0.3.89: a circle over the page's edge)
        if sh.image.is_none() && sh.wordart.is_none() && !is_line && !is_table {
            sh.path = outline(&s.props, &s.complex, s.shape_type != 0);
        }
        for id in 0x147u16..=0x150 {
            sh.adjust.push(s.props.get(&id).map(|v| *v as i32));
        }
        while sh.adjust.last() == Some(&None) {
            sh.adjust.pop();
        }
        let story = s.text_id.or_else(|| s.props.get(&0x80).copied());
        if is_table {
            sh.table = self.table(seq, story);
        } else if let Some(id) = story {
            sh.text = self.text_body(s, id);
            if let Some(t) = sh.text.as_mut() {
                // later frames of a linked chain show the rest of the first frame's story
                if let Some(&k) = self.info.chains.get(&seq) {
                    if k > 0 {
                        t.chain = k;
                        t.paras.clear();
                    }
                }
                if let Some(&(on, from)) = self.info.notices.get(&seq) {
                    let notice = |story: Option<u32>| {
                        let (_, a, b) = *self.stories.get(&story?)?;
                        self.text.as_ref()?.paras(a, b).into_iter().next().map(Box::new)
                    };
                    t.continued_on = notice(on);
                    t.continued_from = notice(from);
                }
                // Publisher's own setting wins over the drawing's text anchor
                match self.info.valigns.get(&seq) {
                    Some(1) => t.valign = "middle".into(),
                    Some(2) => t.valign = "bottom".into(),
                    Some(0) => t.valign = "top".into(),
                    _ => {}
                }
                // Publisher stores the shapes a frame's text wraps around (only for frames that
                // have some) when it lays the pages out. A file it saved without laying them out
                // (made through automation) has no lists at all: then work them out from the shapes.
                t.wrap_with = if self.info.wraps.is_empty() { None } else { Some(self.info.wraps.get(&seq).cloned().unwrap_or_default()) };
            }
        }
        sh.wrap = Some(
            match self.info.wrap_types.get(&seq).copied().unwrap_or(1) {
                0 => "none",
                2 => "tight",
                3 => "through",
                4 => "topbottom",
                _ => "square",
            }
            .into(),
        );
        // when the file doesn't say: Publisher keeps text 0.04 inch (2.88pt) away on every side
        // (Cymru p41's photos), not the drawing format's 1/8 inch left and right
        let dist = [(0x384u16, 2.88), (0x385, 2.88), (0x386, 2.88), (0x387, 2.88)].map(|(id, d)| s.props.get(&id).map(|v| emu(*v)).unwrap_or(d));
        sh.wrap_dist = Some(dist);
        if matches!(sh.wrap.as_deref(), Some("square" | "tight" | "through")) {
            sh.wrap_side = self.info.wrap_sides.get(&seq).map(|v| match v { 1 => "left", 2 => "right", _ => "largest" }.to_string());
        }
        sh.kind = if sh.table.is_some() {
            "table"
        } else if sh.image.is_some() {
            "picture"
        } else if is_line {
            "line"
        } else if is_text_box {
            "text"
        } else {
            "shape"
        }
        .into();
        // a box of a web form
        if let Some(f) = self.info.forms.get(&seq).filter(|_| s.shape_type == 201) {
            draw_form(&mut sh, f);
        }
        // what it shows, in words
        sh.alt = s.complex.get(&0x381).map(|b| utf16(b).chars().map(|c| if c.is_control() { ' ' } else { c }).take(2000).collect::<String>().trim().to_string()).filter(|w| !w.is_empty());
        // an empty picture frame: Publisher offers to put a picture in it, and so does OpenPub
        sh.placeholder = sh.kind == "shape" && sh.wordart.is_none() && s.props.get(&0x104).is_some_and(|pib| self.empty_frame(*pib));
        if sh.placeholder {
            sh.merge_picture = self.info.merge_pictures.get(&sh.seq).and_then(|n| merge_name(&self.info.merge_columns, *n - 1, self.info.merge_columns.get(*n as usize - 1)?));
        }
        if is_text_box && sh.text.is_none() && sh.fill.is_none() && sh.line.is_none() {
            return; // an empty, invisible frame
        }
        // a picture's contrast (1.0 = as it is) and brightness (-0.5 to 0.5), both in 65536ths.
        // (Not the "grey" and "black and white" flags of 0x13f: the Year 7 booklet's photos have
        // the grey one set and Publisher shows them in colour, as it does tools/makeprobe10.ps1's.)
        if sh.image.is_some() {
            let c = s.props.get(&0x108).map(|v| *v as f64 / 65536.0).filter(|c| (0.0..=100.0).contains(c) && (*c - 1.0).abs() > 0.001);
            let b = s.props.get(&0x109).map(|v| *v as i32 as f64 / 65536.0).filter(|b| b.abs() <= 0.5 && b.abs() > 0.001);
            if c.is_some() || b.is_some() {
                // (a contrast of exactly 0 can't be told from "not set": the least there is)
                sh.lum_contrast = c.map(|c| c.max(0.001)).unwrap_or(0.0);
                sh.lum_bright = b.unwrap_or(0.0);
            }
        }
        // a picture redrawn in shades of one colour (0.3.89). ("Leave black parts black", 0x40 of
        // 0x13f, makes no difference on Publisher's screen. In its PDFs some of those pictures come
        // out in greys, on some pages and not on others: not followed. tools/makeprobe24.vbs)
        if sh.image.is_some() {
            if let Some(v) = s.props.get(&0x11a).copied().filter(|v| *v != 0xffff_ffff) {
                sh.recolor = self.color(v).map(|color| Recolor { color, sc: scheme_slot(v) });
            }
        }
        // a web or e-mail address the object links to, or a page
        if sh.link.is_none() {
            sh.link = s.complex.get(&0x382).and_then(|b| hlink_address(b));
        }
        let unbevelled = std::mem::take(&mut self.unbevelled);
        if seq == 0 || self.counted.insert(seq) {
            self.count_losses(s, &sh);
            // (a bevel on WordArt, or on a shape that has depth as well)
            if unbevelled {
                *self.losses.entry("bevel".into()).or_default() += 1;
            }
        }
        out.push(sh);
    }

    /// Notes what this shape has in Publisher that OpenPub doesn't draw the same way
    /// (`Document::losses`).
    fn count_losses(&mut self, s: &EShape, sh: &Shape) {
        let mut lost = Vec::new();
        // (its words are named but aren't in the file's text)
        if s.text_id.is_some_and(|id| id != 0 && !self.stories.contains_key(&id)) {
            lost.push("text");
        }
        if s.props.get(&0x104).is_some_and(|pib| *pib != 0 && !self.empty_frame(*pib)) && sh.image.is_none() {
            lost.push("picture");
        }
        // (every WordArt shape is drawn since 0.3.97, 3-D shapes since 0.3.99 and 3-D lines since
        // 0.4.0; Publisher won't make a table 3-D: tools/makeprobe31.vbs)
        // (shadow type 0 is the plain offset shadow OpenPub draws, and 2 the stretched or slanted
        // one it draws for WordArt since 0.3.63)
        if sh.shadow.is_some() && s.props.get(&0x200).is_some_and(|v| *v != 0 && !(*v == 2 && sh.wordart.is_some())) {
            lost.push("shadow_kind");
        }
        if s.flags & 0x10 != 0 {
            lost.push("object");
        }
        // (a link to a file: addresses and pages are kept)
        if s.complex.contains_key(&0x382) && sh.link.is_none() {
            lost.push("link");
        }
        for what in lost {
            *self.losses.entry(what.into()).or_default() += 1;
        }
    }
}

/// Soft edges (0x83f, with its "use" bit): the radius is 0x800 (tools/makeprobe28.vbs).
fn soft_edge(s: &EShape) -> Option<f64> {
    let on = s.props.get(&0x83f).is_some_and(|v| v & 0x10001 == 0x10001);
    s.props.get(&0x800).map(|v| emu(*v)).filter(|r| on && (0.1..=400.0).contains(r))
}

/// A bevel (among the 3-D settings, 0x2bf, when they are on): its width (0x298), height (0x299) and
/// kind (0x29a, from 1; 5 when it doesn't say; tools/makeprobe34.vbs).
fn bevel(s: &EShape) -> Option<Bevel> {
    if !s.props.get(&0x2bf).is_some_and(|v| v & 0x8_0008 == 0x8_0008) {
        return None;
    }
    let len = |id: u16| s.props.get(&id).map(|v| emu(*v)).filter(|v| (0.05..=1000.0).contains(v));
    let (w, h) = (len(0x298)?, len(0x299)?);
    let kind = s.props.get(&0x29a).copied().unwrap_or(5) as usize;
    Some(Bevel { kind: BEVELS.get(kind.checked_sub(1)?)?.to_string(), w, h })
}

/// A reflection (0x8bf, with its "use" bit): how blurred (0x880), how strong at the top (0x881,
/// 65536ths), how much of the height shows (0x884, 65536ths), the gap (0x885).
fn reflection(s: &EShape) -> Option<Reflection> {
    if !s.props.get(&0x8bf).is_some_and(|v| v & 0x10001 == 0x10001) {
        return None;
    }
    let part = |id: u16, d: f64| s.props.get(&id).map(|v| *v as i32 as f64 / 65536.0).unwrap_or(d).clamp(0.0, 1.0);
    let len = |id: u16| s.props.get(&id).map(|v| emu(*v)).filter(|v| (0.0..=1000.0).contains(v)).unwrap_or(0.0);
    let r = Reflection { opacity: part(0x881, 1.0), size: part(0x884, 1.0), distance: len(0x885), blur: len(0x880).min(100.0) };
    (r.opacity > 0.0 && r.size > 0.0).then_some(r)
}

/// Works out, for every text frame, the areas its text has to keep clear of: the shapes in front
/// of it on the same page whose wrapping isn't "none" (`TextBody::wrap`, relative to the frame).
/// The renderer does the same at draw time; this copy is for exporters.
/// Shapes created in OpenPub get sequence numbers from here up.
pub const NEW_SHAPE_SEQ: u32 = 1_000_000;
/// Gap between text columns when a frame does not say (0.2 cm).
const COLUMN_GAP: f64 = 72000.0 / EMU_PER_PT;

pub fn compute_wraps(doc: &mut Document) {
    fn bounds(s: &Shape) -> [f64; 4] {
        if s.rotation == 0.0 {
            return [s.x, s.y, s.x + s.w, s.y + s.h];
        }
        let (c, si) = (s.rotation.to_radians().cos().abs(), s.rotation.to_radians().sin().abs());
        let (w, h) = (s.w * c + s.h * si, s.w * si + s.h * c);
        let (cx, cy) = (s.x + s.w / 2.0, s.y + s.h / 2.0);
        [cx - w / 2.0, cy - h / 2.0, cx + w / 2.0, cy + h / 2.0]
    }
    for page in &mut doc.pages {
        type Obstacle = (usize, u32, [f64; 4], String, [f64; 4], bool, bool, Option<String>);
        let obstacle = |i: usize, s: &Shape| -> Obstacle { (i, s.seq, bounds(s), s.wrap.clone().unwrap_or_else(|| "square".into()), s.wrap_dist.unwrap_or([9.0, 0.0, 9.0, 0.0]), s.from_master, s.wordart.is_some(), s.wrap_side.clone()) };
        let obstacles: Vec<Obstacle> = page.shapes.iter().enumerate().map(|(i, s)| obstacle(i, s)).collect();
        // the objects in groups: Publisher names those in a text's way, not their group (0.3.89:
        // a picture with its caption)
        fn members(s: &Shape, turned: bool, i: usize, out: &mut Vec<(usize, Shape)>) {
            let turned = turned || s.rotation != 0.0 || s.flip_h || s.flip_v;
            for c in &s.children {
                let c = if turned { placed_in(c, s) } else { c.clone() };
                members(&c, turned, i, out);
                out.push((i, Shape { children: Vec::new(), text: None, table: None, ..c }));
            }
        }
        let mut inside: Vec<Vec<Obstacle>> = Vec::new();
        for (i, s) in page.shapes.iter().enumerate() {
            let mut list = Vec::new();
            if s.kind == "group" && s.seq < NEW_SHAPE_SEQ {
                members(s, false, i, &mut list);
            }
            inside.push(list.iter().map(|(i, s)| obstacle(*i, s)).collect());
        }
        for (i, frame) in page.shapes.iter_mut().enumerate() {
            let fr = [frame.x, frame.y, frame.x + frame.w, frame.y + frame.h];
            let from_master = frame.from_master;
            let Some(t) = frame.text.as_mut() else { continue };
            let m = t.margins;
            let allowed = t.wrap_with.clone();
            t.wrap.clear();
            t.wrap_seq.clear();
            // shapes Publisher didn't count as in the way stay out of it (new shapes count)
            let found = obstacles.iter().flat_map(|o| match &allowed {
                Some(a) if o.1 < NEW_SHAPE_SEQ && !a.contains(&o.1) => inside[o.0].iter().filter(|c| a.contains(&c.1)).collect::<Vec<_>>(),
                _ => vec![o],
            });
            for (j, seq, r, wrap, d, master, wordart, side) in found {
                // WordArt wrapped tightly: around its letters, not its whole box
                let mut r = *r;
                if *wordart && (wrap == "tight" || wrap == "through") {
                    let h = r[3] - r[1];
                    r[1] += h * 0.2;
                    r[3] -= h * 0.2;
                }
                let r = &r;
                // only shapes in front of the frame, not master items over page text, not "none"
                if *j <= i || (*master && !from_master) || wrap == "none" {
                    continue;
                }
                if r[2] <= fr[0] || r[0] >= fr[2] || r[3] <= fr[1] || r[1] >= fr[3] {
                    continue;
                }
                // a shape covering the frame's whole text area - but for strips at the sides too
                // narrow for text - doesn't push its text away
                const SIDE: f64 = 12.0;
                if r[0] - d[0] <= fr[0] + m[0] + SIDE && r[1] - d[1] <= fr[1] + m[1] && r[2] + d[2] >= fr[2] - m[2] - SIDE && r[3] + d[3] >= fr[3] - m[3] {
                    continue;
                }
                // a shape reaching only a sliver into the top of the text (under 4pt, wrap distance
                // included) leaves the first line alone - square wrapping only (as web/render.js:
                // Cymru p1; a text box wrapped through does move it, Year 7 p11)
                if wrap == "square" && r[1] - d[1] <= fr[1] + m[1] && r[3] + d[3] - (fr[1] + m[1]) < 4.0 {
                    continue;
                }
                // tight and through wrapping keep the distance at the sides only
                let close = wrap == "tight" || wrap == "through";
                let mut w = [r[0] - d[0], if close { r[1] } else { r[1] - d[1] }, r[2] + d[2], if close { r[3] } else { r[3] + d[3] }];
                if wrap == "topbottom" {
                    w[0] = fr[0] - 1.0;
                    w[2] = fr[2] + 1.0;
                } else if let Some(side) = side {
                    // text on one side only: the other is closed to it (the wider: as Publisher,
                    // the right where both are the same)
                    let left = match side.as_str() {
                        "left" => true,
                        "right" => false,
                        _ => w[0] - fr[0] - m[0] > fr[2] - m[2] - w[2],
                    };
                    if left {
                        w[2] = fr[2] + 1.0;
                    } else {
                        w[0] = fr[0] - 1.0;
                    }
                }
                t.wrap.push([w[0] - fr[0], w[1] - fr[1], w[2] - fr[0], w[3] - fr[1]]);
                t.wrap_seq.push(*seq);
            }
        }
    }
}

/// A member of a turned or mirrored group as it stands on the page (its place and its turn; for a
/// member that is itself a group, its members too).
fn placed_in(c: &Shape, group: &Shape) -> Shape {
    let (gx, gy) = (group.x + group.w / 2.0, group.y + group.h / 2.0);
    let (mut dx, mut dy) = (c.x + c.w / 2.0 - gx, c.y + c.h / 2.0 - gy);
    if group.flip_h {
        dx = -dx;
    }
    if group.flip_v {
        dy = -dy;
    }
    let (si, co) = group.rotation.to_radians().sin_cos();
    let (x, y) = (gx + dx * co - dy * si - c.w / 2.0, gy + dx * si + dy * co - c.h / 2.0);
    let mut out = c.clone();
    shift(&mut out, x - c.x, y - c.y);
    out.rotation = (if group.flip_h != group.flip_v { -c.rotation } else { c.rotation }) + group.rotation;
    out
}

fn shift(s: &mut Shape, dx: f64, dy: f64) {
    s.x += dx;
    s.y += dy;
    for c in s.children.iter_mut() {
        shift(c, dx, dy);
    }
}

pub fn load(path: &std::path::Path) -> Result<Document, String> {
    let s = read_streams(path)?;
    let info = parse_contents(&s.contents);
    let esc = parse_escher(&s.escher, &s.delay);
    let quill = parse_quill(&s.quill);
    let page_w = info.width.unwrap_or(612.0).clamp(36.0, 14400.0);
    let page_h = info.height.unwrap_or(792.0).clamp(36.0, 14400.0);
    let mut doc = Document { width: page_w, height: page_h, default_tab: info.default_tab.unwrap_or(36.0), ..Default::default() };
    let number_format = |f: u32| match f { 1 => Some("I"), 2 => Some("i"), 3 => Some("A"), 4 => Some("a"), _ => None }.map(str::to_string);
    doc.number_format = number_format(info.number_format);
    doc.number_start = if (2..100_000).contains(&info.number_start) { info.number_start } else { 0 };

    let mut by_seq: HashMap<u32, &EShape> = HashMap::new();
    let mut cell_shapes: HashMap<u32, HashMap<u32, &EShape>> = HashMap::new();
    let mut border_shapes: HashMap<u32, Vec<&EShape>> = HashMap::new();
    // the drawing order is the stacking order (later = in front)
    let mut stack: HashMap<u32, (usize, usize)> = HashMap::new();
    for (di, dr) in esc.drawings.iter().enumerate() {
        for (si, sh) in dr.iter().enumerate() {
            if let Some(seq) = sh.seq {
                by_seq.insert(seq, sh);
                stack.insert(seq, (di, si));
            }
            if let Some((t, i)) = sh.cell_ref {
                cell_shapes.entry(t).or_default().insert(i, sh);
            }
            if let Some((t, _, _)) = sh.border_ref {
                border_shapes.entry(t).or_default().push(sh);
            }
        }
    }
    if info.palette.len() >= 8 {
        doc.scheme = Some(Scheme { name: String::new(), colors: info.palette.iter().take(8).map(|c| hex_color(*c)).collect() });
    }
    let mut stories = HashMap::new();
    if let Some(q) = &quill {
        for (k, (id, a, b)) in q.stories.iter().enumerate() {
            stories.insert(*id, (k, *a, *b));
        }
    }
    let mut cv = Conv { info: &info, esc: &esc, text: quill.as_ref().map(|q| TextCtx { q, palette: &info.palette, merge_columns: &info.merge_columns }), stories, cell_shapes, by_seq: by_seq.clone(), border_shapes, page_w, page_h, images: Vec::new(), image_of_blip: HashMap::new(), unbevelled: false, border_tiles: HashMap::new(), keyed: HashMap::new(), losses: Default::default(), counted: Default::default() };
    let masters: HashMap<u32, &PageInfo> = info.pages.iter().filter(|p| p.is_master).map(|p| (p.seq, p)).collect();
    let mut section = None;
    for p in info.pages.iter().filter(|p| !p.is_master) {
        // (a section whose first page isn't shown starts with the next one)
        if let Some(&(_, start, f)) = info.sections.iter().find(|s| s.0 == p.seq) {
            section = Some(Section { format: number_format(f), start: if start < 100_000 { start } else { 0 } });
        }
        let number = doc.pages.len() as u32 + 1;
        let mut page = Page { name: format!("Page {number}"), number, id: p.seq, shapes: Vec::new(), ..Default::default() };
        match section.take() {
            Some(s) if number == 1 => {
                doc.number_format = s.format;
                doc.number_start = if s.start > 1 { s.start } else { 0 };
            }
            s => page.section = s,
        }
        // the page's own background, or else its master page's
        let used = p.master.and_then(|m| masters.get(&m));
        // ("Ignore master page": nothing of it on this page)
        let master = used.filter(|_| !p.ignore_master);
        page.master = Some(master.map_or(0, |m| m.seq));
        page.guides = p.guides.and_then(|g| info.guides.get(&g)).map(|g| g.guides(page_w, page_h)).unwrap_or_default();
        page.layout = used.and_then(|m| m.layout).and_then(|g| info.guides.get(&g)).and_then(|g| g.layout(page_w, page_h));
        let back = p.background.or(master.and_then(|m| m.background)).and_then(|seq| by_seq.get(&seq));
        if let Some(f) = back.and_then(|sh| cv.fill(sh, true)).map(|f| Fill { upright: false, ..f }) {
            if f.color2.is_some() || f.image.is_some() || f.pattern.is_some() {
                page.background_fill = Some(f);
            } else if !f.color.eq_ignore_ascii_case("#ffffff") {
                page.background = Some(f.color);
                page.background_sc = f.sc;
            }
        }
        let in_stack_order = |list: &[u32]| {
            let mut v: Vec<u32> = list.to_vec();
            v.sort_by_key(|s| stack.get(s).copied().unwrap_or((usize::MAX, 0)));
            v
        };
        if let Some(m) = master {
            for seq in in_stack_order(&m.shapes) {
                if let Some(sh) = by_seq.get(&seq) {
                    cv.convert(sh, None, true, &mut page.shapes);
                }
            }
        }
        for seq in in_stack_order(&p.shapes) {
            if let Some(sh) = by_seq.get(&seq) {
                cv.convert(sh, None, false, &mut page.shapes);
            }
        }
        doc.pages.push(page);
    }
    if doc.pages.is_empty() {
        doc.notes.push("No pages could be read from this file.".into());
        doc.pages.push(Page { name: "Page 1".into(), number: 1, shapes: Vec::new(), ..Default::default() });
    }
    // the margins most pages have are the publication's; the master pages, with what is on one
    // no page uses (its items are otherwise on the pages)
    {
        let common = doc.pages.iter().filter_map(|p| p.layout.as_ref()).max_by_key(|l| doc.pages.iter().filter(|p| p.layout.as_ref() == Some(*l)).count()).cloned();
        for p in &mut doc.pages {
            if p.layout == common {
                p.layout = None;
            }
        }
        doc.layout = common.filter(|l| *l != Layout::default());
        let losses = cv.losses.clone();
        for m in info.pages.iter().filter(|p| p.is_master) {
            let mut out = Master { id: m.seq, name: m.name.clone(), ..Default::default() };
            out.guides = m.guides.and_then(|g| info.guides.get(&g)).map(|g| g.guides(page_w, page_h)).unwrap_or_default();
            if let Some(f) = m.background.and_then(|seq| by_seq.get(&seq)).and_then(|sh| cv.fill(sh, true)).map(|f| Fill { upright: false, ..f }) {
                if f.color2.is_some() || f.image.is_some() || f.pattern.is_some() {
                    out.background_fill = Some(f);
                } else if !f.color.eq_ignore_ascii_case("#ffffff") {
                    out.background = Some(f.color);
                    out.background_sc = f.sc;
                }
            }
            if !doc.pages.iter().any(|p| p.master == Some(m.seq)) {
                let mut v: Vec<u32> = m.shapes.clone();
                v.sort_by_key(|s| stack.get(s).copied().unwrap_or((usize::MAX, 0)));
                for sh in v.iter().filter_map(|s| by_seq.get(s)) {
                    cv.convert(sh, None, true, &mut out.shapes);
                }
            }
            doc.masters.push(out);
        }
        cv.losses = losses;
        // the usual single master page needs no saying
        if doc.masters.len() == 1 && doc.masters[0].guides.is_empty() && doc.masters[0].shapes.is_empty() && doc.masters[0].background.is_none() && doc.masters[0].background_fill.is_none() && doc.masters[0].name == "Master Page A" {
            doc.masters.clear();
        }
    }
    // what is parked beside the pages: read as one more page, which is taken off again at the end.
    // (Its objects are measured from the corner of the page they are nearest to, not from its middle.)
    {
        let (hw, hh) = ((page_w / 2.0 * PT) as i32, (page_h / 2.0 * PT) as i32);
        let mut page = Page::default();
        let mut v = info.scratch.clone();
        v.sort_by_key(|s| stack.get(s).copied().unwrap_or((usize::MAX, 0)));
        for sh in v.iter().filter_map(|s| by_seq.get(s)) {
            let mut sh = EShape::clone(sh);
            if let Some(a) = sh.anchor.as_mut() {
                let dx = if sh.edges & 1 != 0 { hw } else { -hw };
                let dy = if sh.edges & 2 != 0 { hh } else { -hh };
                *a = [a[0].saturating_add(dx), a[1].saturating_add(dy), a[2].saturating_add(dx), a[3].saturating_add(dy)];
            }
            cv.convert(&sh, None, false, &mut page.shapes);
        }
        doc.pages.push(page);
    }
    doc.images = cv.images;
    if let Some(t) = &cv.text {
        doc.styles = t.named_styles();
    }
    doc.losses = cv.losses;
    // links to another page: kept where the page is one of the publication's
    {
        fn gone(link: &Option<String>, ids: &HashSet<u32>) -> bool {
            let to = link.as_deref().and_then(|l| l.strip_prefix("page:"));
            to.is_some_and(|to| !matches!(to, "first" | "last" | "next" | "back") && !to.parse::<u32>().is_ok_and(|id| ids.contains(&id)))
        }
        fn walk(s: &mut Shape, ids: &HashSet<u32>, lost: &mut u32) {
            if gone(&s.link, ids) {
                s.link = None;
                *lost += 1;
            }
            let paras = |ps: &mut [Para], lost: &mut u32| {
                for r in ps.iter_mut().flat_map(|p| p.runs.iter_mut()) {
                    if gone(&r.link, ids) {
                        r.link = None;
                        *lost += 1;
                    }
                    if let Some(o) = r.object.as_deref_mut() {
                        walk(o, ids, lost);
                    }
                }
            };
            if let Some(t) = s.text.as_mut() {
                paras(&mut t.paras, lost);
            }
            if let Some(t) = s.table.as_mut() {
                for c in &mut t.cells {
                    paras(&mut c.paras, lost);
                }
            }
            for c in &mut s.children {
                walk(c, ids, lost);
            }
        }
        let ids: HashSet<u32> = doc.pages.iter().map(|p| p.id).filter(|id| *id != 0).collect();
        let mut lost = 0;
        for s in doc.pages.iter_mut().flat_map(|p| p.shapes.iter_mut()) {
            walk(s, &ids, &mut lost);
        }
        if lost > 0 {
            *doc.losses.entry("link".into()).or_default() += lost;
        }
    }
    if let Some(n) = quill.as_ref().map(|q| q.other_links).filter(|n| *n > 0) {
        *doc.losses.entry("link".into()).or_default() += n;
    }
    compute_wraps(&mut doc);
    crate::fonts::attach(&mut doc);
    doc.scratch = doc.pages.pop().map(|p| p.shapes).unwrap_or_default();
    Ok(doc)
}
