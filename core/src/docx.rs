//! Word (.docx) export: every publication page becomes one Word page whose shapes are
//! absolutely positioned floating objects (text boxes, pictures, autoshapes); tables are real
//! Word tables sitting in a borderless text box at the table's position.
//!
//! Numbered lists become Word lists (numbering.xml); linked frames become linked text boxes;
//! WordArt becomes a text box whose text Word stretches over the shape (a text warp), with the
//! shape's fill, outline and shadow as Word 2010 text effects. Office shape types map to
//! DrawingML presets (adjust values converted), shadows to hard outer shadows.

use crate::model::{Glow, BEVELS, Cell, Document, ExactText, Fill, Line, Para, Reflection, Run, Shadow, Shape, Table, TextBody, BorderArt, Image, VisPiece};
use std::collections::HashMap;
use std::fmt::Write as _;
use std::io::Write as _;

const NS_W: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const NS_R: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_WP: &str = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
const NS_A: &str = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_PIC: &str = "http://schemas.openxmlformats.org/drawingml/2006/picture";
const NS_WPS: &str = "http://schemas.microsoft.com/office/word/2010/wordprocessingShape";
/// Word's "Mark as decorative" (in an object's `docPr`).
const DECORATIVE: &str = "<a:extLst xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\"><a:ext uri=\"{C183D7F6-B498-43B3-948B-1728B52AA6E4}\"><adec:decorative xmlns:adec=\"http://schemas.microsoft.com/office/drawing/2017/decorative\" val=\"1\"/></a:ext></a:extLst>";
/// Word 2010 run properties (text fill, outline and shadow: used for WordArt).
const NS_W14: &str = "http://schemas.microsoft.com/office/word/2010/wordml";
const NS_MC: &str = "http://schemas.openxmlformats.org/markup-compatibility/2006";

fn name_merge_fields(s: &mut Shape) {
    let of_table = s.table.iter_mut().flat_map(|t| t.cells.iter_mut()).flat_map(|c| c.paras.iter_mut());
    for r in s.text.iter_mut().flat_map(|t| t.paras.iter_mut()).chain(of_table).flat_map(|p| p.runs.iter_mut()) {
        if let Some(name) = r.field.as_deref().and_then(|f| f.strip_prefix("merge:")) {
            r.text = format!("\u{ab}{name}\u{bb}");
            r.field = None;
        }
    }
    s.children.iter_mut().for_each(name_merge_fields);
}

/// Takes the page number out of an object: its words, a table's cells, and what is in it.
fn no_page_number(s: &mut Shape) {
    let of_table = s.table.iter_mut().flat_map(|t| t.cells.iter_mut()).flat_map(|c| c.paras.iter_mut());
    for r in s.text.iter_mut().flat_map(|t| t.paras.iter_mut()).chain(of_table).flat_map(|p| p.runs.iter_mut()) {
        if r.field.as_deref() == Some("page") {
            r.field = None;
            r.text.clear();
        }
        if let Some(o) = r.object.as_deref_mut() {
            no_page_number(o);
        }
    }
    s.children.iter_mut().for_each(no_page_number);
}

/// A link to the start of a page of the Word document: this and the page's place, from 1.
const BOOKMARK: &str = "#op_page_";

/// Calls `f` for every link of an object and its words. A group's link becomes its members' (Word
/// gets the members one by one).
fn to_bookmarks(s: &mut Shape, group: Option<&str>, f: &mut dyn FnMut(&mut Option<String>)) {
    if s.link.is_none() {
        s.link = group.map(str::to_string);
    }
    let own = s.link.clone().filter(|_| !s.children.is_empty());
    s.children.iter_mut().for_each(|c| to_bookmarks(c, own.as_deref(), f));
    f(&mut s.link);
    let runs = |paras: &mut Vec<Para>, f: &mut dyn FnMut(&mut Option<String>)| {
        for r in paras.iter_mut().flat_map(|p| p.runs.iter_mut()) {
            f(&mut r.link);
            if let Some(o) = r.object.as_deref_mut() {
                to_bookmarks(o, None, f);
            }
        }
    };
    if let Some(t) = s.text.as_mut() {
        runs(&mut t.paras, f);
        t.exact.iter_mut().flat_map(|x| x.styles.iter_mut()).for_each(|r| f(&mut r.link));
    }
    for c in s.table.iter_mut().flat_map(|t| t.cells.iter_mut()) {
        runs(&mut c.paras, f);
        c.exact.iter_mut().flat_map(|x| x.styles.iter_mut()).for_each(|r| f(&mut r.link));
    }
}

/// Writes `doc` as a Word document.
pub fn export_docx(doc: &Document, path: &std::path::Path) -> Result<(), String> {
    // hidden objects aren't exported
    fn any_hidden(list: &[Shape]) -> bool {
        list.iter().any(|s| s.hidden || any_hidden(&s.children))
    }
    fn drop_hidden(list: &mut Vec<Shape>) {
        list.retain(|s| !s.hidden);
        list.iter_mut().for_each(|s| drop_hidden(&mut s.children));
    }
    let shown;
    let doc = if doc.pages.iter().any(|p| any_hidden(&p.shapes)) {
        let mut d = doc.clone();
        d.pages.iter_mut().for_each(|p| drop_hidden(&mut p.shapes));
        shown = d;
        &shown
    } else {
        doc
    };
    // linked text that starts in a box parked beside the pages: it starts in the first box that is
    // on a page (the file has no other place for it)
    let begun;
    let doc = if doc.scratch.iter().any(|s| s.text.as_ref().is_some_and(|t| t.story != 0 && !t.paras.is_empty())) {
        let mut d = doc.clone();
        for s in &doc.scratch {
            let Some(t) = s.text.as_ref().filter(|t| t.story != 0 && !t.paras.is_empty()) else { continue };
            let on_pages = d.pages.iter_mut().flat_map(|p| p.shapes.iter_mut()).filter_map(|s| s.text.as_mut()).filter(|x| x.story == t.story && x.chain > t.chain);
            if let Some(first) = on_pages.min_by_key(|x| x.chain) {
                first.chain = 0;
                first.paras = t.paras.clone();
            }
        }
        begun = d;
        &begun
    } else {
        doc
    };
    // a place for a word from a mail merge list shows the column's name
    let named;
    let doc = if serde_json::to_string(&doc.pages).is_ok_and(|s| s.contains("\"field\":\"merge:")) {
        let mut d = doc.clone();
        d.pages.iter_mut().for_each(|p| p.shapes.iter_mut().for_each(name_merge_fields));
        named = d;
        &named
    } else {
        doc
    };
    // no page number on the first page: taken out of its header and footer
    let without;
    let doc = if doc.hide_first_number && !doc.pages.is_empty() {
        let mut d = doc.clone();
        d.pages[0].shapes.iter_mut().filter(|s| s.from_master).for_each(no_page_number);
        without = d;
        &without
    } else {
        doc
    };
    // a page's background colour becomes a page-sized rectangle behind everything else; a picture
    // border becomes a picture of the border over its shape (Word has picture borders for pages only)
    let with_backgrounds;
    let has_border = |s: &Shape| s.border_art.is_some();
    let doc = if doc.pages.iter().any(|p| p.background.is_some() || p.background_fill.is_some() || p.shapes.iter().any(has_border)) {
        let mut d = doc.clone();
        let (w, h) = (d.width, d.height);
        for pi in 0..d.pages.len() {
            let mut i = 0;
            while i < d.pages[pi].shapes.len() {
                let s = &d.pages[pi].shapes[i];
                if let Some(png) = s.border_art.as_ref().and_then(|b| border_picture(&d.images, b, s.w, s.h)) {
                    let pic = Shape { kind: "picture".into(), shape_type: 75, x: s.x, y: s.y, w: s.w, h: s.h, rotation: s.rotation, image: Some(d.images.len()), wrap: Some("none".into()), ..Default::default() };
                    d.images.push(Image { mime: "image/png".into(), bytes: png, orientation: 1 });
                    d.pages[pi].shapes.insert(i + 1, pic);
                    i += 1;
                }
                i += 1;
            }
        }
        for p in &mut d.pages {
            let fill = p.background_fill.take().or(p.background.take().map(|color| Fill { color, opacity: 1.0, ..Default::default() }));
            if let Some(fill) = fill {
                let rect = Shape { kind: "shape".into(), shape_type: 1, w, h, fill: Some(fill), wrap: Some("none".into()), ..Default::default() };
                p.shapes.insert(0, rect);
            }
        }
        with_backgrounds = d;
        &with_backgrounds
    } else {
        doc
    };
    // The areas each frame's text keeps clear of, worked out afresh: a document edited in the
    // app may carry stale ones. (A copy without the pictures, which aren't needed for this.)
    let mut laid = Document { width: doc.width, height: doc.height, default_tab: doc.default_tab, pages: doc.pages.clone(), fonts: doc.fonts.clone(), number_format: doc.number_format.clone(), number_start: doc.number_start, ..Default::default() };
    crate::pubfile::compute_wraps(&mut laid);
    // Publisher mirrors a flipped line after turning it, which turns it the other way;
    // DrawingML flips first, then turns
    fn turn_lines(list: &mut [Shape]) {
        for s in list {
            if s.kind == "line" && s.flip_h != s.flip_v {
                s.rotation = -s.rotation;
            }
            turn_lines(&mut s.children);
        }
    }
    for p in &mut laid.pages {
        turn_lines(&mut p.shapes);
    }
    // links to a page of the publication: to a bookmark at the start of that page
    let ids: Vec<u32> = laid.pages.iter().map(|p| p.id).collect();
    let mut marked = vec![false; ids.len()];
    for (at, p) in laid.pages.iter_mut().enumerate() {
        for s in &mut p.shapes {
            to_bookmarks(s, None, &mut |link| {
                if link.as_deref().is_some_and(|l| l.starts_with("page:")) {
                    let to = crate::model::linked_page(link.as_deref().unwrap_or(""), at, &ids);
                    to.into_iter().for_each(|to| marked[to] = true);
                    *link = to.map(|to| format!("{BOOKMARK}{}", to + 1));
                }
            });
        }
    }
    let mut ex = Exporter {
        doc: &laid,
        next_id: 1,
        z: 1,
        used: vec![false; doc.images.len()],
        page_field: false,
        m: Metrics::new(&doc.fonts),
        lists: Vec::new(),
        chains: HashMap::new(),
        images: &doc.images,
        image_colors: HashMap::new(),
        links: Vec::new(),
        marked,
        no_hyphen: false,
        link: None,
        descr: None,
        decorative: false,
    };
    let body = ex.body();

    let mut document = String::with_capacity(body.len() + 1024);
    document.push_str("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n");
    let _ = write!(
        document,
        "<w:document xmlns:w=\"{NS_W}\" xmlns:r=\"{NS_R}\" xmlns:wp=\"{NS_WP}\" xmlns:a=\"{NS_A}\" xmlns:pic=\"{NS_PIC}\" xmlns:wps=\"{NS_WPS}\" xmlns:w14=\"{NS_W14}\" xmlns:mc=\"{NS_MC}\" mc:Ignorable=\"w14\"><w:body>"
    );
    document.push_str(&body);
    let last = (0..doc.pages.len()).rev().find(|&i| i == 0 || doc.pages[i].section.is_some()).unwrap_or(0);
    document.push_str(&section_props(doc, last, ex.page_field));
    document.push_str("</w:body></w:document>");

    // pictures that are actually used, with their file extension; each no larger than it needs to
    // be for the largest size it is shown at (220 dpi: a booklet of camera photos was 30 MB),
    // photos as JPEG. Its pixels as stored, as Publisher shows them (no EXIF turn) - but turned when it was
    // added in OpenPub, where it is shown upright and its crop is for that (0.4.10).
    let need = crate::images::picture_pixels(doc, 220.0);
    let mut smaller: std::collections::HashMap<usize, (&'static str, Vec<u8>)> = std::collections::HashMap::new();
    let mut media: Vec<(usize, &'static str)> = Vec::new();
    for (i, img) in doc.images.iter().enumerate() {
        if ex.used[i] {
            if need[i] > 0 {
                if let Some((mime, bytes)) = crate::images::fit_turned(&img.bytes, need[i], img.orientation <= 1) {
                    let e = if mime == "image/jpeg" { "jpg" } else { "png" };
                    smaller.insert(i, (e, bytes));
                    media.push((i, e));
                    continue;
                }
            }
            media.push((i, image_ext(&img.mime, &img.bytes)));
        }
    }

    let mut types = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/>",
    );
    let mut exts: Vec<&str> = media.iter().map(|m| m.1).collect();
    exts.sort();
    exts.dedup();
    for e in exts {
        let ct = match e {
            "png" => "image/png",
            "jpg" => "image/jpeg",
            "gif" => "image/gif",
            "bmp" => "image/bmp",
            "tiff" => "image/tiff",
            "emf" => "image/x-emf",
            "wmf" => "image/x-wmf",
            _ => "application/octet-stream",
        };
        let _ = write!(types, "<Default Extension=\"{e}\" ContentType=\"{ct}\"/>");
    }
    types.push_str("<Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/><Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/><Override PartName=\"/word/settings.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml\"/>");
    let numbering = ex.numbering_xml();
    if numbering.is_some() {
        types.push_str("<Override PartName=\"/word/numbering.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml\"/>");
    }
    // Fonts this computer hasn't got: OpenPub draws their text in Calibri, so Word is told to
    // do the same (a font's "alternate name" is what Word falls back to) - else it picks a
    // stand-in of its own and every line breaks differently. On a computer that has the font,
    // Word uses the font.
    let missing: Vec<String> = if cfg!(windows) { crate::fonts::used(doc).into_iter().filter(|f| !f.is_empty() && !ex.m.installed(f)).collect() } else { Vec::new() };
    let font_table = (!missing.is_empty()).then(|| {
        let mut o = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:fonts xmlns:w=\"{NS_W}\">");
        for f in &missing {
            let _ = write!(o, "<w:font w:name=\"{}\"><w:altName w:val=\"Calibri\"/></w:font>", esc(f));
        }
        o.push_str("</w:fonts>");
        o
    });
    if font_table.is_some() {
        types.push_str("<Override PartName=\"/word/fontTable.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml\"/>");
    }
    types.push_str("</Types>");

    let root_rels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>";

    let mut doc_rels = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings\" Target=\"settings.xml\"/>",
    );
    for (i, e) in &media {
        let _ = write!(
            doc_rels,
            "<Relationship Id=\"rIdImg{i}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/image{i}.{e}\"/>"
        );
    }
    for (i, url) in ex.links.iter().enumerate() {
        let _ = write!(
            doc_rels,
            "<Relationship Id=\"rIdLink{i}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink\" Target=\"{}\" TargetMode=\"External\"/>",
            esc(url)
        );
    }
    if numbering.is_some() {
        doc_rels.push_str("<Relationship Id=\"rIdNum\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering\" Target=\"numbering.xml\"/>");
    }
    if font_table.is_some() {
        doc_rels.push_str("<Relationship Id=\"rIdFonts\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable\" Target=\"fontTable.xml\"/>");
    }
    doc_rels.push_str("</Relationships>");

    // Kerning from 14 pt up, as Publisher and OpenPub do (28 half points; a run may say otherwise).
    // Not where text was placed line by line (the export that looks the same), which allows for
    // Word not kerning.
    let kern = if has_exact(doc) { "" } else { "<w:kern w:val=\"28\"/>" };
    let styles = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:styles xmlns:w=\"{NS_W}\"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii=\"Calibri\" w:hAnsi=\"Calibri\" w:eastAsia=\"Calibri\" w:cs=\"Calibri\"/>{kern}<w:sz w:val=\"20\"/><w:szCs w:val=\"20\"/><w:lang w:val=\"en-GB\"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:widowControl w:val=\"0\"/><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/><w:qFormat/></w:style><w:style w:type=\"paragraph\" w:styleId=\"Title\"><w:name w:val=\"Title\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:qFormat/></w:style><w:style w:type=\"paragraph\" w:styleId=\"Heading1\"><w:name w:val=\"heading 1\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:qFormat/><w:pPr><w:outlineLvl w:val=\"0\"/></w:pPr></w:style><w:style w:type=\"paragraph\" w:styleId=\"Heading2\"><w:name w:val=\"heading 2\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:qFormat/><w:pPr><w:outlineLvl w:val=\"1\"/></w:pPr></w:style><w:style w:type=\"paragraph\" w:styleId=\"Caption\"><w:name w:val=\"caption\"/><w:basedOn w:val=\"Normal\"/><w:next w:val=\"Normal\"/><w:qFormat/></w:style><w:style w:type=\"table\" w:default=\"1\" w:styleId=\"TableNormal\"><w:name w:val=\"Normal Table\"/><w:uiPriority w:val=\"99\"/><w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w=\"0\" w:type=\"dxa\"/><w:tblCellMar><w:top w:w=\"0\" w:type=\"dxa\"/><w:left w:w=\"0\" w:type=\"dxa\"/><w:bottom w:w=\"0\" w:type=\"dxa\"/><w:right w:w=\"0\" w:type=\"dxa\"/></w:tblCellMar></w:tblPr></w:style></w:styles>"
    );

    let default_tab = if doc.default_tab > 1.0 { doc.default_tab } else { 36.0 };
    let settings = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:settings xmlns:w=\"{NS_W}\"><w:zoom w:percent=\"100\"/><w:autoHyphenation/><w:defaultTabStop w:val=\"{}\"/><w:characterSpacingControl w:val=\"doNotCompress\"/><w:compat><w:compatSetting w:name=\"compatibilityMode\" w:uri=\"http://schemas.microsoft.com/office/word\" w:val=\"15\"/></w:compat></w:settings>",
        tw(default_tab).max(1)
    );

    // written next to the target first, so a failure can't destroy a document already there
    let tmp = path.with_extension("docx.tmp");
    let written = (|| -> Result<(), String> {
    let file = std::fs::File::create(&tmp).map_err(|e| format!("Couldn't create {}: {e}", path.display()))?;
    let mut zw = zip::ZipWriter::new(std::io::BufWriter::new(file));
    let deflate = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    let stored = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    let err = |e: zip::result::ZipError| format!("Couldn't write the document: {e}");
    let ioerr = |e: std::io::Error| format!("Couldn't write the document: {e}");
    for (name, data) in [
        ("[Content_Types].xml", types.as_bytes()),
        ("_rels/.rels", root_rels.as_bytes()),
        ("word/document.xml", document.as_bytes()),
        ("word/_rels/document.xml.rels", doc_rels.as_bytes()),
        ("word/styles.xml", styles.replace("</w:styles>", &(own_styles(doc) + "</w:styles>")).as_bytes()),
        ("word/settings.xml", settings.as_bytes()),
    ] {
        zw.start_file(name, deflate).map_err(err)?;
        zw.write_all(data).map_err(ioerr)?;
    }
    if let Some(n) = &numbering {
        zw.start_file("word/numbering.xml", deflate).map_err(err)?;
        zw.write_all(n.as_bytes()).map_err(ioerr)?;
    }
    if let Some(f) = &font_table {
        zw.start_file("word/fontTable.xml", deflate).map_err(err)?;
        zw.write_all(f.as_bytes()).map_err(ioerr)?;
    }
    for (i, e) in &media {
        // png/jpeg/gif are already compressed
        let opt = if matches!(*e, "png" | "jpg" | "gif") { stored } else { deflate };
        zw.start_file(format!("word/media/image{i}.{e}"), opt).map_err(err)?;
        let img = &doc.images[*i];
        if let Some((_, bytes)) = smaller.get(i) {
            zw.write_all(bytes).map_err(ioerr)?;
        } else if img.orientation > 1 && *e == "jpg" {
            // Publisher shows a photo's pixels as stored: drop the EXIF turn other programs apply
            zw.write_all(&upright_jpeg(&img.bytes)).map_err(ioerr)?;
        } else {
            zw.write_all(&img.bytes).map_err(ioerr)?;
        }
    }
    let inner = zw.finish().map_err(err)?;
    inner.into_inner().map_err(|e| ioerr(e.into_error()))?.sync_all().map_err(ioerr)?;
    Ok(())
    })();
    let result = written.and_then(|()| std::fs::rename(&tmp, path).map_err(|e| format!("Couldn't write {}: {e}", path.display())));
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result
}

// ---- helpers ---------------------------------------------------------------------------------

fn emu(v: f64) -> i64 {
    (v * 12700.0).round() as i64
}
fn tw(v: f64) -> i64 {
    (v * 20.0).round() as i64
}

fn esc(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => o.push_str("&amp;"),
            '<' => o.push_str("&lt;"),
            '>' => o.push_str("&gt;"),
            '"' => o.push_str("&quot;"),
            '\t' | '\n' | '\r' => o.push(c),
            c if (c as u32) < 0x20 || c == '\u{fffe}' || c == '\u{ffff}' => {}
            c => o.push(c),
        }
    }
    o
}

/// "#rrggbb" (or "#rgb", "rgb(r,g,b)") to "RRGGBB".
/// An RRGGBB colour at `opacity` over white, as RRGGBB.
fn over_white(rgb: &str, opacity: f64) -> String {
    let a = opacity.clamp(0.0, 1.0);
    if a >= 1.0 || rgb.len() != 6 {
        return rgb.to_string();
    }
    (0..3)
        .map(|i| {
            let v = u8::from_str_radix(&rgb[i * 2..i * 2 + 2], 16).unwrap_or(255) as f64;
            format!("{:02X}", (v * a + 255.0 * (1.0 - a)).round() as u8)
        })
        .collect()
}

fn hex(color: &str) -> String {
    let c = color.trim();
    if let Some(h) = c.strip_prefix('#') {
        if h.len() >= 6 && h[..6].chars().all(|c| c.is_ascii_hexdigit()) {
            return h[..6].to_ascii_uppercase();
        }
        if h.len() == 3 && h.chars().all(|c| c.is_ascii_hexdigit()) {
            return h.chars().flat_map(|c| [c, c]).collect::<String>().to_ascii_uppercase();
        }
    }
    if let Some(inner) = c.strip_prefix("rgb(").or_else(|| c.strip_prefix("rgba(")) {
        let v: Vec<u8> = inner
            .trim_end_matches(')')
            .split(',')
            .take(3)
            .filter_map(|p| p.trim().parse::<f64>().ok())
            .map(|v| v.clamp(0.0, 255.0) as u8)
            .collect();
        if v.len() == 3 {
            return format!("{:02X}{:02X}{:02X}", v[0], v[1], v[2]);
        }
    }
    "000000".into()
}

fn image_ext(mime: &str, bytes: &[u8]) -> &'static str {
    if bytes.starts_with(b"\x89PNG") {
        return "png";
    }
    if bytes.starts_with(b"\xff\xd8") {
        return "jpg";
    }
    if bytes.starts_with(b"GIF8") {
        return "gif";
    }
    if bytes.starts_with(b"BM") {
        return "bmp";
    }
    match mime {
        "image/png" => "png",
        "image/jpeg" | "image/jpg" => "jpg",
        "image/gif" => "gif",
        "image/bmp" => "bmp",
        "image/tiff" => "tiff",
        "image/x-emf" | "image/emf" => "emf",
        "image/x-wmf" | "image/wmf" => "wmf",
        _ => "bin",
    }
}

/// A picture border drawn as one picture of the shape's size (transparent inside), laid out as
/// OpenPub draws it (render.js renderBorderArt): corner tiles, and a whole number of tiles along
/// each edge, squeezed or stretched to fit.
fn border_picture(images: &[Image], b: &BorderArt, w: f64, h: f64) -> Option<Vec<u8>> {
    if b.tiles.len() != 8 || !(w > 2.0 && h > 2.0) {
        return None;
    }
    let size = b.size.min(w / 2.0).min(h / 2.0);
    if size < 1.0 {
        return None;
    }
    // 2 pixels a point (144 dots per inch), at most 4000 pixels a side
    let k = (2.0f64).min(4000.0 / w.max(h));
    let (pw, ph) = ((w * k).round().max(1.0) as u32, (h * k).round().max(1.0) as u32);
    let tiles: Vec<image::RgbaImage> = b.tiles.iter().map(|&i| images.get(i).and_then(|im| image::load_from_memory(&im.bytes).ok()).map(|im| im.into_rgba8())).collect::<Option<_>>()?;
    let mut out = image::RgbaImage::new(pw, ph);
    let mut put = |t: usize, x: f64, y: f64, tw: f64, th: f64| {
        let (tw, th) = (((tw * k).round() as u32).max(1), ((th * k).round() as u32).max(1));
        let scaled = image::imageops::resize(&tiles[t], tw, th, image::imageops::FilterType::Triangle);
        image::imageops::overlay(&mut out, &scaled, (x * k).round() as i64, (y * k).round() as i64);
    };
    for t in [1, 3, 5, 7] {
        let (n, e) = b.along(t, if t % 4 == 1 { w } else { h }, size);
        for i in 0..n {
            let at = size + i as f64 * e;
            match t {
                1 => put(1, at, 0.0, e, size),
                5 => put(5, at, h - size, e, size),
                7 => put(7, 0.0, at, size, e),
                _ => put(3, w - size, at, size, e),
            }
        }
    }
    put(0, 0.0, 0.0, size, size);
    put(2, w - size, 0.0, size, size);
    put(4, w - size, h - size, size, size);
    put(6, 0.0, h - size, size, size);
    let mut png = Vec::new();
    image::DynamicImage::ImageRgba8(out).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).ok()?;
    Some(png)
}

/// A copy of a JPEG whose EXIF orientation tag says "as stored" (1), so no viewer turns it.
fn upright_jpeg(b: &[u8]) -> Vec<u8> {
    let mut out = b.to_vec();
    if b.len() < 4 || b[0] != 0xff || b[1] != 0xd8 {
        return out;
    }
    let mut o = 2;
    while o + 4 <= b.len() && b[o] == 0xff {
        let marker = b[o + 1];
        let len = u16::from_be_bytes([b[o + 2], b[o + 3]]) as usize;
        if marker == 0xda || len < 2 {
            break;
        }
        let start = o + 4;
        let end = (o + 2 + len).min(b.len());
        if marker == 0xe1 && end > start + 14 && &b[start..start + 6] == b"Exif\0\0" {
            let t = start + 6; // TIFF header
            let le = &b[t..t + 2] == b"II";
            let u16_at = |i: usize| b.get(i..i + 2).map(|x| if le { u16::from_le_bytes([x[0], x[1]]) } else { u16::from_be_bytes([x[0], x[1]]) });
            let u32_at = |i: usize| b.get(i..i + 4).map(|x| if le { u32::from_le_bytes([x[0], x[1], x[2], x[3]]) } else { u32::from_be_bytes([x[0], x[1], x[2], x[3]]) });
            let Some(ifd) = u32_at(t + 4).map(|v| t + v as usize) else { break };
            let n = u16_at(ifd).unwrap_or(0) as usize;
            for i in 0..n.min(200) {
                let e = ifd + 2 + i * 12;
                if e + 12 > end {
                    break;
                }
                if u16_at(e) == Some(0x0112) {
                    let one = if le { [1u8, 0] } else { [0u8, 1] };
                    out[e + 8..e + 10].copy_from_slice(&one);
                }
            }
            break;
        }
        o += 2 + len;
    }
    out
}

fn is_symbol_font(font: &str) -> bool {
    matches!(font.to_ascii_lowercase().as_str(), "symbol" | "wingdings" | "wingdings 2" | "wingdings 3" | "webdings")
}

/// What a run's letter spacing ("tracking") adds after each letter, in points: Publisher takes a
/// share of the font's average width, the same for every letter, in whole 600ths of an inch.
fn tracked(r: &Run) -> f64 {
    if r.tracking <= 0.0 || r.tracking == 1.0 {
        return 0.0;
    }
    let avg = crate::fonts::metrics(&r.font).map(|m| m.avg).filter(|v| *v > 0.0).unwrap_or(0.5);
    ((r.tracking - 1.0) * avg * r.size * 600.0 / 72.0).round() * 72.0 / 600.0
}

/// Fallback single-spaced line height (multiple of the font size) and average character width
/// (em) per font, for when the real font can't be measured.
fn font_metrics(font: &str) -> (f64, f64) {
    match font.to_ascii_lowercase().as_str() {
        "calibri" => (1.22, 0.47),
        "century gothic" => (1.23, 0.5),
        "arial" | "helvetica" => (1.15, 0.5),
        "times new roman" => (1.15, 0.44),
        "comic sans ms" => (1.39, 0.54),
        "cooper black" => (1.15, 0.58),
        "verdana" => (1.22, 0.58),
        "tahoma" => (1.21, 0.5),
        "cambria" => (1.17, 0.49),
        "georgia" => (1.14, 0.51),
        _ => (1.2, 0.5),
    }
}

// ---- text measuring --------------------------------------------------------------------------
//
// Word can't flow the text of a text box around other shapes, and it shows text that Publisher
// hides because it doesn't fit its frame. Both are emulated by working out roughly where each
// paragraph falls, which needs font metrics: taken from the installed fonts on Windows, from a
// small table elsewhere.

struct FontM {
    /// Single-spaced line height as Publisher spaces lines, in em.
    line: f64,
    /// Single-spaced line height as Word spaces lines, in em.
    word: f64,
    /// Where Word puts the baseline below the top of a single-spaced line, in em: the font's
    /// leading and its ascent, as Windows gives them (tools/wordprobe.py). 0: not known.
    top: f64,
    /// Fallback character width, in em.
    avg: f64,
    widths: std::collections::HashMap<char, f64>,
    #[cfg(windows)]
    handle: *mut core::ffi::c_void,
}

struct Metrics {
    fonts: std::collections::HashMap<(String, bool, bool), FontM>,
    /// Publisher's line spacing of the document's fonts (Document::fonts).
    publisher: HashMap<String, f64>,
    /// Where Publisher puts a font's baseline below the top of a line, in em: the ascent and
    /// most of the line gap (as render.js draws it).
    baseline: HashMap<String, f64>,
    #[cfg(windows)]
    dc: *mut core::ffi::c_void,
}

#[cfg(windows)]
const GDI_EM: i32 = 2048;

impl Metrics {
    fn new(fonts: &std::collections::BTreeMap<String, crate::model::FontMetrics>) -> Metrics {
        Metrics {
            fonts: Default::default(),
            publisher: fonts.iter().map(|(k, m)| (k.to_ascii_lowercase(), m.ascent + m.descent + m.gap)).filter(|(_, v)| *v > 0.3 && *v < 4.0).collect(),
            baseline: fonts.iter().map(|(k, m)| (k.to_ascii_lowercase(), m.ascent + 0.85 * m.gap)).filter(|(_, v)| *v > 0.3 && *v < 2.0).collect(),
            #[cfg(windows)]
            dc: unsafe { windows_sys::Win32::Graphics::Gdi::CreateCompatibleDC(std::ptr::null_mut()) },
        }
    }

    /// Whether the font is installed (as far as can be told: always false off Windows).
    fn installed(&mut self, name: &str) -> bool {
        #[cfg(windows)]
        {
            !self.font(name, false, false).handle.is_null()
        }
        #[cfg(not(windows))]
        {
            let _ = name;
            false
        }
    }

    /// Width of `text` in em.
    fn text_width(&mut self, font: &str, bold: bool, italic: bool, text: &str) -> f64 {
        let r = Run { font: font.into(), bold, italic, size: 1.0, ..Default::default() };
        text.chars().map(|c| self.char_width(&r, c)).sum()
    }

    fn font(&mut self, name: &str, bold: bool, italic: bool) -> &mut FontM {
        let key = (name.to_ascii_lowercase(), bold, italic);
        if !self.fonts.contains_key(&key) {
            let (line, avg) = font_metrics(name);
            #[allow(unused_mut)]
            let mut f = FontM {
                line,
                word: line,
                top: 0.0,
                avg: avg * if bold { 1.06 } else { 1.0 },
                widths: Default::default(),
                #[cfg(windows)]
                handle: std::ptr::null_mut(),
            };
            #[cfg(windows)]
            unsafe {
                use windows_sys::Win32::Graphics::Gdi::*;
                if !self.dc.is_null() && !name.is_empty() {
                    let wname: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
                    let h = CreateFontW(-GDI_EM, 0, 0, 0, if bold { 700 } else { 400 }, italic as u32, 0, 0, 1, 0, 0, 0, 0, wname.as_ptr());
                    if !h.is_null() {
                        SelectObject(self.dc, h);
                        // (GDI silently substitutes fonts that aren't installed)
                        let mut face = [0u16; 64];
                        let n = GetTextFaceW(self.dc, face.len() as i32, face.as_mut_ptr());
                        let got = String::from_utf16_lossy(&face[..(n.max(1) as usize - 1).min(63)]);
                        let mut tm: TEXTMETRICW = std::mem::zeroed();
                        if got.eq_ignore_ascii_case(name) && GetTextMetricsW(self.dc, &mut tm) != 0 && tm.tmHeight > 0 {
                            f.line = (tm.tmHeight + tm.tmExternalLeading) as f64 / GDI_EM as f64;
                            f.word = f.line;
                            f.top = (tm.tmExternalLeading + tm.tmAscent) as f64 / GDI_EM as f64;
                            f.handle = h;
                        } else {
                            DeleteObject(h);
                        }
                    }
                }
            }
            if let Some(v) = self.publisher.get(&key.0) {
                f.line = *v;
            }
            self.fonts.insert(key.clone(), f);
        }
        self.fonts.get_mut(&key).unwrap()
    }

    /// Height of a single-spaced line of this run (as Publisher spaces lines), in points.
    fn text_height(&mut self, r: &Run) -> f64 {
        self.font(&r.font, r.bold, r.italic).line * r.size
    }

    /// The factor that turns Word's line spacing of a paragraph into Publisher's: Word spaces
    /// lines by the fonts' Windows metrics, Publisher by their typographic ones (much tighter
    /// for fonts such as Comic Sans MS). Lines holding pictures or tables are left alone.
    fn line_factor(&mut self, p: &Para) -> f64 {
        if p.spacing_exact || p.runs.iter().any(|r| r.object.is_some()) {
            return 1.0;
        }
        let texty: Vec<&Run> = p.runs.iter().filter(|r| !r.text.is_empty() || r.field.is_some()).collect();
        let runs: Vec<&Run> = if texty.is_empty() { p.runs.last().into_iter().collect() } else { texty };
        let (mut pub_h, mut word_h) = (0.0_f64, 0.0_f64);
        for r in runs {
            if r.size <= 0.0 {
                continue;
            }
            let f = self.font(&r.font, r.bold, r.italic);
            pub_h = pub_h.max(f.line * r.size);
            word_h = word_h.max(f.word * r.size);
        }
        if pub_h <= 0.0 || word_h <= 0.0 {
            return 1.0;
        }
        let k = (pub_h / word_h).clamp(0.6, 1.6);
        if (k - 1.0).abs() < 0.01 { 1.0 } else { k }
    }

    /// Height of a line of this run in its paragraph, in points.
    fn line_height(&mut self, p: &Para, r: &Run) -> f64 {
        if p.spacing_exact { p.spacing } else { p.spacing.max(0.1) * self.text_height(r) }
    }

    /// Width of a character of this run, in points.
    fn char_width(&mut self, r: &Run, c: char) -> f64 {
        #[cfg(windows)]
        let dc = self.dc;
        let f = self.font(&r.font, r.bold, r.italic);
        if let Some(w) = f.widths.get(&c) {
            return w * r.size;
        }
        #[allow(unused_mut)]
        let mut w = f.avg;
        #[cfg(windows)]
        unsafe {
            use windows_sys::Win32::Graphics::Gdi::*;
            if !f.handle.is_null() {
                SelectObject(dc, f.handle);
                let mut buf = [0u16; 2];
                let s = c.encode_utf16(&mut buf);
                let mut size = windows_sys::Win32::Foundation::SIZE { cx: 0, cy: 0 };
                if GetTextExtentPoint32W(dc, s.as_ptr(), s.len() as i32, &mut size) != 0 {
                    w = size.cx as f64 / GDI_EM as f64;
                }
            }
        }
        f.widths.insert(c, w);
        w * r.size
    }

    /// Height of a paragraph laid out in a column `width` wide (without space before/after).
    fn para_height(&mut self, p: &Para, width: f64, default_tab: f64) -> f64 {
        let Some(first) = p.runs.first() else { return 0.0 };
        let right = (width - p.right).max(p.left + 10.0);
        let mut x = p.left + if p.bullet.is_some() && p.first < 0.0 { 0.0 } else { p.first };
        let mut line_start = x;
        let mut word = 0.0; // width of the unbroken text at the end of the line
        let mut line_h: f64 = 0.0;
        let mut total = 0.0;
        for r in &p.runs {
            if let Some(o) = &r.object {
                if x + word + o.w > right + 0.5 && x + word > line_start + 0.01 {
                    total += line_h;
                    line_h = 0.0;
                    x = p.left;
                    line_start = x;
                    word = 0.0;
                }
                x += word + o.w;
                word = 0.0;
                line_h = line_h.max(o.h);
                continue;
            }
            let lh = self.line_height(p, r);
            if r.field.is_some() {
                word += self.char_width(r, '0') * 2.0;
                line_h = line_h.max(lh);
                continue;
            }
            for c in r.text.chars() {
                match c {
                    '\n' | '\u{b}' => {
                        total += line_h.max(lh);
                        line_h = 0.0;
                        x = p.left;
                        line_start = x;
                        word = 0.0;
                    }
                    '\t' => {
                        x += word;
                        word = 0.0;
                        // (the next stop after the text, however close: render.js layoutTabs)
                        let stop = p.tabs.iter().map(|t| t.pos).filter(|t| *t > x + 0.02).fold(f64::INFINITY, f64::min);
                        x = if stop.is_finite() { stop } else { ((x + 0.02) / default_tab).floor() * default_tab + default_tab };
                        line_h = line_h.max(lh);
                    }
                    ' ' => {
                        // spaces may hang over the end of the line
                        x += word + self.char_width(r, c);
                        word = 0.0;
                        line_h = line_h.max(lh);
                    }
                    c => {
                        let cw = self.char_width(r, c);
                        if x + word + cw > right + 0.01 {
                            if x > line_start + 0.01 {
                                // the word moves to the next line
                                total += line_h.max(lh);
                                line_h = 0.0;
                                x = p.left;
                                line_start = x;
                            } else if word > 0.0 {
                                // a word longer than the line is cut
                                total += line_h.max(lh);
                                line_h = 0.0;
                                word = 0.0;
                            }
                        }
                        word += cw;
                        line_h = line_h.max(lh);
                        if c == '-' {
                            x += word;
                            word = 0.0;
                        }
                    }
                }
            }
        }
        if line_h == 0.0 {
            line_h = self.line_height(p, first);
        }
        total + line_h
    }
}

impl Drop for Metrics {
    fn drop(&mut self) {
        #[cfg(windows)]
        unsafe {
            use windows_sys::Win32::Graphics::Gdi::*;
            for f in self.fonts.values() {
                if !f.handle.is_null() {
                    DeleteObject(f.handle);
                }
            }
            if !self.dc.is_null() {
                DeleteDC(self.dc);
            }
        }
    }
}

// ---- exporter --------------------------------------------------------------------------------

struct Exporter<'a> {
    doc: &'a Document,
    next_id: u32,
    z: u32,
    used: Vec<bool>,
    page_field: bool,
    m: Metrics,
    /// Numbered lists, one Word list (numId = index + 1) per run of paragraphs that count up.
    lists: Vec<ListDef>,
    /// Stories that flow through linked frames: story id -> (Word text box id, the chain
    /// positions of its frames in order).
    chains: HashMap<u32, (u32, Vec<u32>)>,
    /// The document's pictures.
    images: &'a [crate::model::Image],
    /// Average colour of pictures used as WordArt fills (Word can't fill letters with one).
    image_colors: HashMap<usize, Option<String>>,
    /// Web and e-mail addresses (and bookmarks) objects and words link to (relationship rIdLink<index>).
    links: Vec<String>,
    /// The pages something links to: they start with a bookmark.
    marked: Vec<bool>,
    /// Whether the text being written is never hyphenated (`TextBody::no_hyphen`).
    no_hyphen: bool,
    /// The link of the object being written.
    link: Option<usize>,
    /// A description for the next object written (what a picture shows, for a screen reader).
    descr: Option<String>,
    /// The next object written is only decoration (`Shape::alt`).
    decorative: bool,
}

/// One numbered list: its number format and how its numbers look.
struct ListDef {
    fmt: u32,
    sep: Option<String>,
    start: u32,
    left: f64,
    first: f64,
    font: String,
    size: f64,
    color: String,
    bold: bool,
}

/// Where a run of numbered paragraphs stands while a flow of paragraphs is written.
#[derive(Default)]
struct ListState {
    /// (format, left indent, Word list) of the list the next numbered paragraph may continue.
    cur: Option<(u32, f64, u32)>,
}

/// The Word number format and level text of a numbered-list format code (see model::Bullet).
fn num_format(fmt: u32, sep: Option<&str>) -> (&'static str, String) {
    let kind = match fmt {
        2 | 3 => "lowerLetter",
        4 | 5 => "upperLetter",
        6 => "lowerRoman",
        7 => "upperRoman",
        13 => "ordinal",
        14 => "cardinalText",
        15 => "ordinalText",
        _ => "decimal",
    };
    let text = match sep {
        Some("()") => "(%1)".to_string(),
        Some(s) => format!("%1{s}"),
        None => match fmt {
            1 | 3 | 5 => "%1)".into(),
            8 => "(%1)".into(),
            9 => "%1".into(),
            _ => "%1.".into(),
        },
    };
    (kind, text)
}

/// Geometry of a floating object.
struct Frame {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    rotation: f64,
    flip_h: bool,
    flip_v: bool,
}

impl Frame {
    fn of(s: &Shape) -> Frame {
        Frame { x: s.x, y: s.y, w: s.w.max(0.0), h: s.h.max(0.0), rotation: s.rotation, flip_h: s.flip_h, flip_v: s.flip_v }
    }
    fn xfrm(&self) -> String {
        let mut o = String::from("<a:xfrm");
        let rot = self.rotation.rem_euclid(360.0);
        if rot != 0.0 {
            let _ = write!(o, " rot=\"{}\"", (rot * 60000.0).round() as i64);
        }
        if self.flip_h {
            o.push_str(" flipH=\"1\"");
        }
        if self.flip_v {
            o.push_str(" flipV=\"1\"");
        }
        let _ = write!(o, "><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{}\" cy=\"{}\"/></a:xfrm>", emu(self.w), emu(self.h));
        o
    }
}

/// A child of a (possibly rotated or flipped) group, in page coordinates.
fn in_group(g: &Shape, c: &Shape) -> Shape {
    let mut c = c.clone();
    if g.rotation == 0.0 && !g.flip_h && !g.flip_v {
        return c;
    }
    let (gx, gy) = (g.x + g.w / 2.0, g.y + g.h / 2.0);
    let (mut dx, mut dy) = (c.x + c.w / 2.0 - gx, c.y + c.h / 2.0 - gy);
    if g.flip_h {
        dx = -dx;
        c.flip_h = !c.flip_h;
        c.rotation = -c.rotation;
    }
    if g.flip_v {
        dy = -dy;
        c.flip_v = !c.flip_v;
        c.rotation = -c.rotation;
    }
    let a = g.rotation.to_radians();
    let (rx, ry) = (dx * a.cos() - dy * a.sin(), dx * a.sin() + dy * a.cos());
    c.rotation += g.rotation;
    c.x = gx + rx - c.w / 2.0;
    c.y = gy + ry - c.h / 2.0;
    c
}

/// The properties of the Word section that starts with page `first` (from 0): the page's size, and
/// how its pages are numbered.
fn section_props(doc: &Document, first: usize, numbered: bool) -> String {
    let mut out = format!(
        "<w:sectPr><w:pgSz w:w=\"{}\" w:h=\"{}\"{}/><w:pgMar w:top=\"0\" w:right=\"0\" w:bottom=\"0\" w:left=\"0\" w:header=\"0\" w:footer=\"0\" w:gutter=\"0\"/>",
        tw(doc.width),
        tw(doc.height),
        if doc.width > doc.height { " w:orient=\"landscape\"" } else { "" }
    );
    if numbered {
        let number = doc.pages.get(first).map_or(1, |p| p.number.max(1)) - doc.pages.first().map_or(1, |p| p.number.max(1)) + 1;
        let (format, n) = crate::dates::numbering(doc, number);
        let fmt = match format { Some("i") => " w:fmt=\"lowerRoman\"", Some("I") => " w:fmt=\"upperRoman\"", Some("a") => " w:fmt=\"lowerLetter\"", Some("A") => " w:fmt=\"upperLetter\"", _ => "" };
        // (one that carries on says so by not giving a number)
        if first > 0 && doc.pages[first].section.as_ref().is_some_and(|s| s.start == 0) {
            let _ = write!(out, "<w:pgNumType{}/>", if fmt.is_empty() { " w:fmt=\"decimal\"" } else { fmt });
        } else {
            let _ = write!(out, "<w:pgNumType{fmt} w:start=\"{n}\"/>");
        }
    }
    out.push_str("</w:sectPr>");
    out
}

impl<'a> Exporter<'a> {
    fn id(&mut self) -> u32 {
        let v = self.next_id;
        self.next_id += 1;
        v
    }

    fn body(&mut self) -> String {
        let doc = self.doc;
        // PAGE fields give the right number when the pages are numbered consecutively
        self.page_field = doc.pages.iter().enumerate().all(|(i, p)| p.number == doc.pages[0].number + i as u32);
        // linked frames: a story whose first frame (chain 0) is there and that goes on in others
        let mut stories: HashMap<u32, Vec<u32>> = HashMap::new();
        fn walk(list: &[Shape], out: &mut HashMap<u32, Vec<u32>>) {
            for s in list {
                walk(&s.children, out);
                if let (Some(t), None) = (&s.text, &s.wordart) {
                    if t.story != 0 {
                        out.entry(t.story).or_default().push(t.chain);
                    }
                }
            }
        }
        for p in &doc.pages {
            walk(&p.shapes, &mut stories);
        }
        let mut ids: Vec<u32> = stories.keys().copied().collect();
        ids.sort();
        for story in ids {
            let mut frames = stories.remove(&story).unwrap_or_default();
            frames.sort();
            let distinct = frames.windows(2).all(|w| w[0] != w[1]);
            // (the first needn't be number 0: the box before it may have been deleted)
            if frames.len() >= 2 && distinct {
                let id = self.chains.len() as u32 + 1;
                self.chains.insert(story, (id, frames));
            }
        }
        let mut out = String::new();
        let mut section = 0;
        for (pi, page) in doc.pages.iter().enumerate() {
            // (a section ends with the last paragraph of its last page, and the next starts a page)
            let ends = self.page_field && doc.pages.get(pi + 1).is_some_and(|p| p.section.is_some());
            if self.page_field && pi > 0 && page.section.is_some() {
                section = pi;
            }
            let mut drawings = Vec::new();
            for s in &page.shapes {
                self.shape(s, page.number, &mut drawings);
                (self.descr, self.decorative) = (None, false);
            }
            if drawings.is_empty() {
                drawings.push(String::new());
            }
            // one (1pt high) anchor paragraph per shape, so shapes can be deleted separately
            for (i, d) in drawings.iter().enumerate() {
                out.push_str("<w:p><w:pPr>");
                if i == 0 && pi > 0 && section != pi {
                    out.push_str("<w:pageBreakBefore/>");
                }
                out.push_str("<w:spacing w:before=\"0\" w:after=\"0\" w:line=\"20\" w:lineRule=\"exact\"/><w:rPr><w:sz w:val=\"2\"/><w:szCs w:val=\"2\"/></w:rPr>");
                if ends && i + 1 == drawings.len() {
                    out.push_str(&section_props(doc, section, true));
                }
                out.push_str("</w:pPr>");
                if i == 0 && self.marked.get(pi) == Some(&true) {
                    let _ = write!(out, "<w:bookmarkStart w:id=\"{pi}\" w:name=\"{}{}\"/><w:bookmarkEnd w:id=\"{pi}\"/>", &BOOKMARK[1..], pi + 1);
                }
                if !d.is_empty() {
                    out.push_str("<w:r><w:rPr><w:noProof/><w:sz w:val=\"2\"/><w:szCs w:val=\"2\"/></w:rPr>");
                    out.push_str(d);
                    out.push_str("</w:r>");
                }
                out.push_str("</w:p>");
            }
        }
        out
    }

    /// A link around some words: to an address, or to the bookmark of a page.
    fn hyperlink(&mut self, to: &str, runs: &str) -> String {
        if let Some(mark) = to.strip_prefix('#') {
            return format!("<w:hyperlink w:anchor=\"{mark}\" w:history=\"1\">{runs}</w:hyperlink>");
        }
        self.links.push(to.to_string());
        let id = self.links.len() - 1;
        format!("<w:hyperlink xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" r:id=\"rIdLink{id}\" w:history=\"1\">{runs}</w:hyperlink>")
    }

    /// Appends the `<w:drawing>` elements for a shape (groups are flattened).
    fn shape(&mut self, s: &Shape, page: u32, out: &mut Vec<String>) {
        // a link on the object
        self.link = s.link.as_deref().and_then(web_link).map(|u| {
            self.links.push(u.to_string());
            self.links.len() - 1
        });
        // what it shows, in words (a group's: with the first object of it that has none)
        if let Some(alt) = &s.alt {
            self.descr = Some(alt.clone()).filter(|a| !a.is_empty());
            self.decorative = alt.is_empty();
        }
        // A shape Word can't draw alike (WordArt turned in space, a pattern fill), in the export
        // that looks the same: the picture the page made of it, where the page has it - and
        // its text, placed line by line, over it.
        if let Some(ap) = s.as_picture.as_ref().filter(|ap| ap.image < self.used.len() && [ap.x, ap.y, ap.w, ap.h].iter().all(|v| v.is_finite()) && ap.w > 0.0 && ap.h > 0.0) {
            let f = Frame { x: ap.x, y: ap.y, w: ap.w, h: ap.h, rotation: 0.0, flip_h: false, flip_v: false };
            let stand_in = Shape { kind: "picture".into(), shape_type: 75, x: ap.x, y: ap.y, w: ap.w, h: ap.h, image: Some(ap.image), ..Default::default() };
            let g = self.pic(&stand_in, &f);
            if s.alt.is_none() { self.descr = Some(ap.words.chars().filter(|c| !c.is_control()).take(500).collect::<String>()).filter(|w| !w.trim().is_empty()); }
            out.push(self.anchor(&f, &format!("{} {}", if s.wordart.is_some() { "WordArt" } else { "Shape" }, s.seq), NS_PIC, &g));
            if let Some(ex) = s.text.as_ref().and_then(|t| t.exact.as_ref()) {
                self.exact_text(s, ex, page, out);
            }
            return;
        }
        match s.kind.as_str() {
            "group" => {
                for c in &s.children {
                    let c = in_group(s, c);
                    self.shape(&c, page, out);
                }
            }
            "table" => {
                let Some(t) = &s.table else { return };
                // (Word's cells only take one colour: a picture, blend or pattern goes behind the
                // table as an object of its own, 0.4.1)
                if s.rotation == 0.0 {
                    let rows = t.exact_rows.as_ref().filter(|r| r.len() == t.rows.len()).unwrap_or(&t.rows);
                    let sum = |v: &[f64], n: u32| v.iter().take(n as usize).sum::<f64>();
                    for c in &t.cells {
                        let Some(f) = c.fill.as_ref().filter(|f| rich_fill(f)) else { continue };
                        let (x, y) = (sum(&t.cols, c.c0), sum(rows, c.r0));
                        let (w, h) = (sum(&t.cols, c.c1.saturating_add(1)) - x, sum(rows, c.r1.saturating_add(1)) - y);
                        if w > 0.0 && h > 0.0 {
                            let back = Shape { seq: s.seq, kind: "shape".into(), shape_type: 1, x: s.x + x, y: s.y + y, w, h, wrap: Some("none".into()), fill: Some(f.clone()), ..Default::default() };
                            self.autoshape(&back, page, out);
                        }
                    }
                }
                let mut content = self.table(t, page, "left", 0.0);
                content.push_str(TINY_PARA);
                let f = Frame::of(s);
                // the text box would clip the outer half of the table's borders: make it a
                // little bigger than the table and inset the table by as much
                let pad = t.cells.iter().flat_map(|c| c.borders.iter().flatten()).map(|l| l.width).fold(0.0, f64::max) / 2.0 + 1.0;
                // rows may come out a little taller in Word: leave room below the table
                let extra = f.h * 0.25 + 12.0;
                let a = f.rotation.to_radians();
                // (growing downwards moves the centre the shape is rotated about)
                let (cx, cy) = (f.x + f.w / 2.0 - a.sin() * extra / 2.0, f.y + f.h / 2.0 + a.cos() * extra / 2.0);
                let (w2, h2) = (f.w + 2.0 * pad, f.h + 2.0 * pad + extra);
                let f2 = Frame { x: cx - w2 / 2.0, y: cy - h2 / 2.0, w: w2, h: h2, ..f };
                let body = format!(
                    "<wps:bodyPr rot=\"0\" vert=\"horz\" wrap=\"square\" lIns=\"{0}\" tIns=\"{0}\" rIns=\"0\" bIns=\"0\" anchor=\"t\" anchorCtr=\"0\"><a:noAutofit/></wps:bodyPr>",
                    emu(pad)
                );
                let g = format!(
                    "<wps:wsp><wps:cNvSpPr txBox=\"1\"/><wps:spPr>{}<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr><wps:txbx><w:txbxContent>{}</w:txbxContent></wps:txbx>{}</wps:wsp>",
                    f2.xfrm(),
                    content,
                    body
                );
                out.push(self.anchor(&f2, &format!("Table {}", s.seq), NS_WPS, &g));
            }
            "line" => {
                let f = Frame::of(s);
                // (a 3-D line is a plain bar, as Publisher draws it)
                let bar = s.line.as_ref().filter(|_| s.extrude.is_some()).map(|l| Line { dash: 0, start_arrow: 0, end_arrow: 0, compound: 0, round: false, ..l.clone() });
                let g = format!(
                    "<wps:wsp><wps:cNvCnPr/><wps:spPr>{}{}<a:noFill/>{}{}{}</wps:spPr><wps:bodyPr/></wps:wsp>",
                    f.xfrm(),
                    geometry(s),
                    ln_xml(bar.as_ref().or(s.line.as_ref()), false),
                    effects_xml(s),
                    solid_xml(s)
                );
                out.push(self.anchor(&f, &format!("Line {}", s.seq), NS_WPS, &g));
            }
            _ if s.wordart.is_some() => self.wordart(s, out),
            _ => {
                if s.image.is_some() && s.text.is_none() {
                    let s = &inside_border(s);
                    let f = Frame::of(s);
                    let g = self.pic(s, &f);
                    out.push(self.anchor(&f, &format!("Picture {}", s.seq), NS_PIC, &g));
                } else {
                    self.autoshape(s, page, out);
                }
            }
        }
    }

    fn pic(&mut self, s: &Shape, f: &Frame) -> String {
        let i = s.image.unwrap_or(0);
        if let Some(u) = self.used.get_mut(i) {
            *u = true;
        }
        let id = self.id();
        let mut g = format!(
            "<pic:pic><pic:nvPicPr><pic:cNvPr id=\"{id}\" name=\"image{i}\"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed=\"rIdImg{i}\">{}</a:blip>{}<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr>{}{}",
            {
                // adjustments made in OpenPub: black and white, brightness, contrast
                let mut fx = String::new();
                if s.gray {
                    fx.push_str("<a:grayscl/>");
                }
                if s.brightness != 0.0 || s.contrast != 0.0 {
                    let k = |v: f64| (v.clamp(-100.0, 100.0) * 1000.0).round() as i32;
                    let _ = write!(fx, "<a:lum bright=\"{}\" contrast=\"{}\"/>", k(s.brightness), k(s.contrast));
                } else if s.lum_contrast > 0.0 || s.lum_bright != 0.0 {
                    let (bright, contrast) = lum_percent(s.lum_contrast, s.lum_bright);
                    let _ = write!(fx, "<a:lum bright=\"{bright}\" contrast=\"{contrast}\"/>");
                }
                // in shades of one colour, from it to white
                if let Some(c) = s.recolor.as_ref().map(|r| r.color.trim_start_matches('#')).filter(|c| c.len() == 6 && c.bytes().all(|b| b.is_ascii_hexdigit())) {
                    let _ = write!(fx, "<a:duotone><a:srgbClr val=\"{}\"/><a:srgbClr val=\"FFFFFF\"/></a:duotone>", c.to_ascii_uppercase());
                }
                fx.insert_str(0, &alpha_xml(s.transparency));
                fx
            },
            src_rect(s.crop.as_ref()),
            f.xfrm(),
            geometry(s)
        );
        match &s.fill {
            Some(fill) if fill.image.is_none() => g.push_str(&self.fill_xml(Some(fill))),
            _ => {}
        }
        if s.line.is_some() || s.shadow.is_some() || s.reflection.is_some() || s.soft_edge.is_some() || s.extrude.is_some() || s.glow.is_some() || s.bevel.is_some() {
            g.push_str(&ln_xml(s.line.as_ref(), inset_shape(s)));
        }
        g.push_str(&effects_xml(s));
        g.push_str(&solid_xml(s));
        g.push_str("</pic:spPr></pic:pic>");
        g
    }

    fn fill_xml(&mut self, f: Option<&Fill>) -> String {
        let Some(f) = f else { return "<a:noFill/>".into() };
        // (Publisher's own stay upright when the shape is turned: `Fill::upright`)
        let turns = !f.upright as u8;
        if let Some(i) = f.image {
            if i < self.used.len() {
                self.used[i] = true;
                // (a texture is repeated at its own size)
                let how = if f.tile.is_some() { "<a:tile tx=\"0\" ty=\"0\" sx=\"100000\" sy=\"100000\" flip=\"none\" algn=\"tl\"/>" } else { "<a:stretch><a:fillRect/></a:stretch>" };
                let faint = if f.opacity < 1.0 { format!("<a:alphaModFix amt=\"{}\"/>", (f.opacity.max(0.0) * 100_000.0).round() as i64) } else { String::new() };
                // (a picture cut to the shape, in 1000ths of a percent)
                let cut = match f.crop.filter(|c| f.tile.is_none() && c.iter().all(|v| (0.0..0.99).contains(v))) {
                    Some([l, t, r, b]) => { let q = |v: f64| (v * 100_000.0).round() as i64; format!("<a:srcRect l=\"{}\" t=\"{}\" r=\"{}\" b=\"{}\"/>", q(l), q(t), q(r), q(b)) }
                    None => String::new(),
                };
                return format!("<a:blipFill rotWithShape=\"{turns}\"><a:blip r:embed=\"rIdImg{i}\">{faint}</a:blip>{cut}{how}</a:blipFill>");
            }
        }
        let col = |c: &str| {
            if f.opacity < 1.0 {
                format!("<a:srgbClr val=\"{}\"><a:alpha val=\"{}\"/></a:srgbClr>", hex(c), (f.opacity.clamp(0.0, 1.0) * 100000.0).round() as i64)
            } else {
                format!("<a:srgbClr val=\"{}\"/>", hex(c))
            }
        };
        // (a pattern of OpenPub's own: Word gets the colour it looks like from a distance)
        if let Some(blend) = crate::model::pattern_blend(f) {
            return format!("<a:solidFill>{}</a:solidFill>", col(&blend));
        }
        if f.color2.is_some() {
            let gs: String = grad_stops(f).iter().map(|(c, at)| format!("<a:gs pos=\"{}\">{}</a:gs>", (at * 100000.0).round() as i64, col(c))).collect();
            if f.radial {
                if let Some([l, t, r, b]) = f.rect {
                    let part = |v: f64| (v.clamp(0.0, 1.0) * 100_000.0).round() as i64;
                    let gs: String = grad_stops(f).iter().rev().map(|(c, at)| format!("<a:gs pos=\"{}\">{}</a:gs>", part(1.0 - at), col(c))).collect();
                    let how = if f.shaped { "shape" } else { "rect" };
                    return format!("<a:gradFill rotWithShape=\"{turns}\"><a:gsLst>{gs}</a:gsLst><a:path path=\"{how}\"><a:fillToRect l=\"{}\" t=\"{}\" r=\"{}\" b=\"{}\"/></a:path></a:gradFill>", part(l), part(t), part(1.0 - r), part(1.0 - b));
                }
                // from the middle out: DrawingML's first stop is the middle
                let gs: String = grad_stops(f).iter().rev().map(|(c, at)| format!("<a:gs pos=\"{}\">{}</a:gs>", ((1.0 - at) * 100000.0).round() as i64, col(c))).collect();
                return format!("<a:gradFill rotWithShape=\"{turns}\"><a:gsLst>{gs}</a:gsLst><a:path path=\"circle\"><a:fillToRect l=\"50000\" t=\"50000\" r=\"50000\" b=\"50000\"/></a:path></a:gradFill>");
            }
            // model: 0 degrees runs bottom to top, clockwise; DrawingML: 0 runs left to right
            let ang = (f.angle - 90.0).rem_euclid(360.0);
            // ("scaled": from corner to corner, whatever the shape's proportions)
            return format!("<a:gradFill rotWithShape=\"{turns}\"><a:gsLst>{gs}</a:gsLst><a:lin ang=\"{}\" scaled=\"{}\"/></a:gradFill>", (ang * 60000.0).round() as i64, f.blend.is_some() as u8);
        }
        format!("<a:solidFill>{}</a:solidFill>", col(&f.color))
    }

    /// Text boxes and autoshapes (with or without text).
    fn autoshape(&mut self, s: &Shape, page: u32, out: &mut Vec<String>) {
        let f = Frame::of(s);
        let is_tb = s.shape_type == 202;
        // text keeps clear of the outline: all of it when it's drawn inside the edge, half of it
        // when it's centred on the edge
        let lw = s.line.as_ref().map(|l| if l.inset && inset_shape(s) { l.width } else { l.width / 2.0 }).unwrap_or(0.0);
        let mut fill = s.fill.clone();
        if let (Some(i), None) = (s.image, &fill) {
            fill = Some(Fill { image: Some(i), crop: s.crop, opacity: 1.0, ..Default::default() });
        } else if let (Some(i), Some(fl)) = (s.image, &mut fill) {
            fl.image = Some(i);
            fl.crop = s.crop;
        }
        // text measured on the page (the export that has to look the same) is placed line by
        // line in a frame of its own over the shape: `exact_text`
        let exact = s.text.as_ref().and_then(|t| t.exact.as_ref()).filter(|_| s.text.as_ref().is_some_and(|t| t.rotate == 0.0));
        let own_text = if exact.is_some() { None } else { s.text.as_ref() };
        // (the outline of a filled 3-D shape goes all the way round, as in Publisher; Word leaves
        // the fill out of one that doesn't)
        let mut geom = geometry(s);
        if s.extrude.is_some() && s.fill.is_some() && geom.contains("<a:custGeom>") && !geom.contains("<a:close/>") {
            geom = geom.replace("</a:path>", "<a:close/></a:path>");
        }
        let mut g = String::from("<wps:wsp>");
        g.push_str(if own_text.is_some() { "<wps:cNvSpPr txBox=\"1\"/>" } else { "<wps:cNvSpPr/>" });
        let _ = write!(
            g,
            "<wps:spPr>{}{}{}{}{}{}</wps:spPr>",
            f.xfrm(),
            geom,
            self.fill_xml(fill.as_ref()),
            ln_xml(s.line.as_ref(), inset_shape(s)),
            effects_xml(s),
            solid_xml(s)
        );
        if let Some(t) = own_text {
            let linked = self.chains.get(&t.story).cloned();
            match linked {
                Some((id, frames)) if t.chain > frames[0] => {
                    // a later frame of a chain: Word flows the story on into it
                    let seq = frames.iter().position(|c| *c == t.chain).unwrap_or(1);
                    let (_, body_pr) = self.text_body(t, s, lw, page, true);
                    let _ = write!(g, "<wps:linkedTxbx id=\"{id}\" seq=\"{seq}\"/>{body_pr}");
                }
                Some((id, _)) => {
                    let (content, body_pr) = self.text_body(t, s, lw, page, true);
                    let _ = write!(g, "<wps:txbx id=\"{id}\"><w:txbxContent>{content}</w:txbxContent></wps:txbx>{body_pr}");
                }
                None => {
                    let (content, body_pr) = self.text_body(t, s, lw, page, false);
                    let _ = write!(g, "<wps:txbx><w:txbxContent>{content}</w:txbxContent></wps:txbx>{body_pr}");
                }
            }
        } else {
            g.push_str("<wps:bodyPr/>");
        }
        g.push_str("</wps:wsp>");
        let name = if is_tb { "Text Box" } else { "Shape" };
        // (a text box with nothing drawn - no fill, outline or shadow - is only its text)
        let drawn = fill.is_some() || s.line.is_some() || s.shadow.is_some() || self.link.is_some();
        if exact.is_none() || drawn {
            out.push(self.anchor(&f, &format!("{name} {}", s.seq), NS_WPS, &g));
        }
        if let Some(ex) = exact {
            self.exact_text(s, ex, page, out);
        }
    }

    /// Text as OpenPub laid it out, for the export that has to look the same: every line of
    /// the page becomes a paragraph of one line, in a frame with no outline over the shape.
    ///
    /// Word lays text out itself, and no two layout engines break lines alike - so nothing is
    /// left for it to decide. Each line starts where OpenPub starts it (a left indent), is as
    /// wide as OpenPub made it (its spaces are stretched or squeezed by the difference from
    /// what Word would make of the same words; `segment`), and stands on OpenPub's baseline:
    /// with "exactly" line spacing Word puts the baseline 80% of the way down the line whatever
    /// the font (measured: tools/wordprobe.py), so a line height and a space before each line
    /// put every baseline where it was. The frame is wider than the shape, so that a line that
    /// comes out a hair wider in Word is still one line.
    fn exact_text(&mut self, s: &Shape, ex: &ExactText, page: u32, out: &mut Vec<String>) {
        /// How much wider than the shape the text's frame is.
        const SLACK: f64 = 36.0;
        let f = Frame::of(s);
        let mut cols: std::collections::BTreeMap<u32, Vec<(f64, Vec<&VisPiece>)>> = std::collections::BTreeMap::new();
        for line in &ex.lines {
            let mut pieces: Vec<&VisPiece> = line.pieces.iter().filter(|p| p.x.is_finite() && p.w.is_finite() && p.s < ex.styles.len() && !p.t.is_empty()).collect();
            if !line.y.is_finite() || pieces.is_empty() {
                continue;
            }
            pieces.sort_by(|a, b| a.x.total_cmp(&b.x));
            cols.entry(line.col).or_default().push((line.y, pieces));
        }
        for (_, mut lines) in cols {
            lines.sort_by(|a, b| a.0.total_cmp(&b.0));
            // (two stretches that were given the same baseline are one line)
            let mut merged: Vec<(f64, Vec<&VisPiece>)> = Vec::new();
            for (y, pieces) in lines {
                match merged.last_mut() {
                    Some(last) if y - last.0 < 0.75 => {
                        last.1.extend(pieces);
                        last.1.sort_by(|a, b| a.x.total_cmp(&b.x));
                    }
                    _ => merged.push((y, pieces)),
                }
            }
            let content = self.exact_paras(ex, &merged, 0.0);
            // room below the last line, and to the right (see above); growing the frame moves
            // the centre it is turned about
            let below = (merged.last().map(|l| l.0).unwrap_or(0.0) - f.h).max(0.0) + 24.0;
            let (w2, h2) = (f.w + SLACK, f.h + below);
            let a = f.rotation.to_radians();
            let (cx, cy) = (f.x + f.w / 2.0 + a.cos() * SLACK / 2.0 - a.sin() * below / 2.0, f.y + f.h / 2.0 + a.sin() * SLACK / 2.0 + a.cos() * below / 2.0);
            let f2 = Frame { x: cx - w2 / 2.0, y: cy - h2 / 2.0, w: w2, h: h2, rotation: f.rotation, flip_h: false, flip_v: false };
            let g = format!(
                "<wps:wsp><wps:cNvSpPr txBox=\"1\"/><wps:spPr>{}<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr><wps:txbx><w:txbxContent>{}</w:txbxContent></wps:txbx><wps:bodyPr rot=\"0\" vert=\"horz\" wrap=\"square\" lIns=\"0\" tIns=\"0\" rIns=\"0\" bIns=\"0\" anchor=\"t\" anchorCtr=\"0\"><a:noAutofit/></wps:bodyPr></wps:wsp>",
                f2.xfrm(),
                content
            );
            out.push(self.anchor(&f2, &format!("Text {}", s.seq), NS_WPS, &g));
        }
        // the objects in its lines (a table, a picture, a text box): each where the page has it,
        // as an object of its own
        let link = self.link.take();
        for ob in &ex.objects {
            let Some(inner) = s.text.as_ref().and_then(|t| t.paras.get(ob.p)).and_then(|p| p.runs.get(ob.r)).and_then(|r| r.object.as_deref()) else { continue };
            if ![ob.x, ob.y, ob.w, ob.h].iter().all(|v| v.is_finite()) {
                continue;
            }
            // (its place in the frame, turned with the frame about the frame's centre)
            let a = f.rotation.to_radians();
            let (lx, ly) = (ob.x + inner.w / 2.0 - f.w / 2.0, ob.y + inner.h / 2.0 - f.h / 2.0);
            let (cx, cy) = (f.x + f.w / 2.0 + lx * a.cos() - ly * a.sin(), f.y + f.h / 2.0 + lx * a.sin() + ly * a.cos());
            let mut o = inner.clone();
            let (dx, dy) = (cx - inner.w / 2.0 - inner.x, cy - inner.h / 2.0 - inner.y);
            move_shape(&mut o, dx, dy);
            o.rotation += f.rotation;
            self.shape(&o, page, out);
        }
        self.link = link;
    }

    /// The paragraphs of one column of exactly placed text: `lines` are (baseline below the top
    /// of the frame, the line's pieces from left to right), from the top down.
    ///
    /// `dx` is added to every distance across (a table's cell starts its text to the right of
    /// its corner by the width of its left border).
    fn exact_paras(&mut self, ex: &ExactText, lines: &[(f64, Vec<&VisPiece>)], dx: f64) -> String {
        let n = lines.len();
        if n == 0 {
            return TINY_PARA.to_string();
        }
        // everything in twentieths of a point, so that nothing drifts down the frame
        let tw = |v: f64| (v * 20.0).round() as i64;
        let base: Vec<i64> = lines.iter().map(|l| tw(l.0)).collect();
        // a line's own height, as Publisher spaces lines: that of its tallest text
        let own: Vec<i64> = lines.iter().map(|l| tw(l.1.iter().map(|p| self.m.text_height(&ex.styles[p.s])).fold(0.0, f64::max).max(1.0))).collect();
        let spacing = exact_spacing(&base, &own);
        let mut o = String::new();
        for (i, (_, pieces)) in lines.iter().enumerate() {
            let (before, line_height) = spacing[i];
            // a gap in the line (a tab, a shape the text goes round) starts a new stretch, at a tab stop
            let mut segments: Vec<Vec<&VisPiece>> = Vec::new();
            for p in pieces {
                match segments.last_mut() {
                    Some(seg) if seg.last().is_some_and(|q| p.x - (q.x + q.w) < 0.75) => seg.push(p),
                    _ => segments.push(vec![*p]),
                }
            }
            let first = &ex.styles[pieces[0].s];
            let mut tabs = String::new();
            for seg in segments.iter().skip(1) {
                let _ = write!(tabs, "<w:tab w:val=\"left\" w:pos=\"{}\"/>", tw(seg[0].x + dx).clamp(0, 31680));
            }
            let _ = write!(
                o,
                "<w:p><w:pPr>{}<w:suppressAutoHyphens/><w:spacing w:before=\"{before}\" w:after=\"0\" w:line=\"{}\" w:lineRule=\"exact\"/><w:ind w:left=\"{}\" w:right=\"0\" w:firstLine=\"0\"/><w:jc w:val=\"left\"/>{}</w:pPr>",
                if tabs.is_empty() { String::new() } else { format!("<w:tabs>{tabs}</w:tabs>") },
                line_height,
                tw(pieces[0].x + dx).clamp(-31680, 31680),
                rpr(&Run { text: String::new(), ..first.clone() }, false)
            );
            for (k, seg) in segments.iter().enumerate() {
                if k > 0 {
                    // (the gap itself has no underline, highlight or link: nothing is drawn across it)
                    let plain = Run { underline: false, strike: false, highlight: None, link: None, ..ex.styles[seg[0].s].clone() };
                    let _ = write!(o, "<w:r>{}<w:tab/></w:r>", rpr(&plain, false));
                }
                self.segment(ex, seg, dx, &mut o);
            }
            o.push_str("</w:p>");
        }
        o
    }

    /// The runs of a stretch of a line (its words and spaces, each a piece), every word starting
    /// where it starts in OpenPub. Word's width for a word is worked out from the font's widths
    /// (Word kerns nothing and joins no letters unless asked, so it sets a word a little wider
    /// than OpenPub does); each run of spaces is then made as wide as it takes for the next
    /// word to start in its place - which also spreads a justified line as OpenPub spread it.
    fn segment(&mut self, ex: &ExactText, seg: &[&VisPiece], dx: f64, o: &mut String) {
        let is_space = |p: &VisPiece| !p.t.is_empty() && p.t.chars().all(|c| c == ' ' || c == '\u{a0}');
        // Word's width of a piece, in twentieths of a point
        let natural = |p: &VisPiece, m: &mut Metrics| -> i64 {
            let run = &ex.styles[p.s];
            let scale = if run.scale > 0.0 { run.scale } else { 1.0 };
            let extra = run.kerning + tracked(run);
            let mut w = 0.0;
            for c in p.t.chars().filter(|c| !matches!(c, '\u{ad}' | '\u{200b}' | '\u{2060}' | '\u{feff}' | '\n' | '\r' | '\t')) {
                // capitals: all, or - small capitals - Word draws small letters as capitals four fifths the size
                let upper = c.to_uppercase().next().unwrap_or(c);
                let (shown, k) = match run.caps {
                    2 => (upper, 1.0),
                    1 if c.is_lowercase() => (upper, 0.8),
                    _ => (c, 1.0),
                };
                w += m.char_width(run, shown) * k * scale + extra;
            }
            (w * 20.0).round() as i64
        };
        let tw = |v: f64| (v * 20.0).round() as i64;
        // where Word is along the line, as far as can be told
        let mut at = tw(seg[0].x + dx);
        let mut ruby: Option<(usize, &Run)> = None;
        for (i, p) in seg.iter().enumerate() {
            let run = &ex.styles[p.s];
            let text: String = p.t.chars().filter(|c| !matches!(c, '\u{ad}' | '\u{200b}' | '\u{2060}' | '\u{feff}' | '\n' | '\r' | '\t')).collect();
            if text.is_empty() {
                continue;
            }
            let width = natural(p, &mut self.m);
            let mut piece = String::new();
            let count = text.chars().count() as i64;
            let next = seg.get(i + 1);
            if is_space(p) && next.is_some() && count > 0 {
                // as wide as takes the next word to its place (never less than a third of a
                // space, nor absurdly wide)
                let want = (tw(next.unwrap().x + dx) - at).clamp(width * 35 / 100, width + 20 * 400);
                let add = want - width;
                // shared out whole twentieths at a time: the first spaces of the run get one more
                let (each, more) = (add.div_euclid(count), add.rem_euclid(count));
                if more == 0 || count == 1 {
                    let _ = write!(piece, "<w:r>{}{}</w:r>", rpr_spaced(run, false, each), text_xml(&text, &run.font));
                } else {
                    let cut = text.char_indices().nth(more as usize).map(|(k, _)| k).unwrap_or(text.len());
                    let _ = write!(piece, "<w:r>{}{}</w:r>", rpr_spaced(run, false, each + 1), text_xml(&text[..cut], &run.font));
                    let _ = write!(piece, "<w:r>{}{}</w:r>", rpr_spaced(run, false, each), text_xml(&text[cut..], &run.font));
                }
                at += want;
            } else {
                // a word: as wide as OpenPub drew it. OpenPub kerns its letters and joins some
                // (fi, tt), so its word is a little narrower than Word's: the letters are set
                // that much closer, a twentieth of a point at a time ("Take a" and "makes sense"
                // ran together when the space after had to make up for it). A pair such as "Y,"
                // is kerned by a sixth of its width; a difference of more than a quarter of the
                // word (and of a point and a half) isn't kerning - the widths weren't known: left.
                let shown = tw(p.w);
                let off = (shown - width).abs();
                // (letters that join or change shape: their width isn't the sum of the letters', and
                // Word joins none that are set closer. Word sets them as wide as OpenPub does.)
                let shaped = !crate::model::letters_of(run.letters.as_deref()).is_empty();
                let add = if shown > 0 && count > 0 && !shaped && (off * 4 <= width.max(shown) || off <= 30) { shown - width } else { 0 };
                let (each, more) = (add.div_euclid(count), add.rem_euclid(count));
                if more == 0 || count == 1 {
                    let _ = write!(piece, "<w:r>{}{}</w:r>", rpr_spaced(run, false, each), text_xml(&text, &run.font));
                } else {
                    let cut = text.char_indices().nth(more as usize).map(|(k, _)| k).unwrap_or(text.len());
                    let _ = write!(piece, "<w:r>{}{}</w:r>", rpr_spaced(run, false, each + 1), text_xml(&text[..cut], &run.font));
                    let _ = write!(piece, "<w:r>{}{}</w:r>", rpr_spaced(run, false, each), text_xml(&text[cut..], &run.font));
                }
                at += if shaped && shown > 0 { shown } else { width + add };
            }
            // small text above the words: the pieces under one guide go into one of Word's
            if let Some(g) = &run.guide {
                if ruby.as_ref().map_or(true, |(_, r)| r.guide.as_ref() != Some(g)) {
                    close_ruby(&mut ruby, o);
                    ruby = Some((o.len(), run));
                }
                o.push_str(&piece);
                continue;
            }
            close_ruby(&mut ruby, o);
            // linked words: a hyperlink around the piece
            if let Some(u) = run.link.as_deref().and_then(web_link) {
                o.push_str(&self.hyperlink(u, &piece));
            } else {
                o.push_str(&piece);
            }
        }
        close_ruby(&mut ruby, o);
    }

    /// (The first way of matching a stretch's width, kept for reference: the difference from
    /// Word's width shared out over the whole stretch. Words in the middle of a line were up to
    /// 2 pt out, because the difference - kerning - isn't spread evenly.)
    #[allow(dead_code)]
    fn segment_evenly(&mut self, ex: &ExactText, seg: &[&VisPiece], o: &mut String) {
        struct Tok<'a> {
            run: &'a Run,
            text: String,
            space: bool,
            chars: i64,
        }
        let mut toks: Vec<Tok> = Vec::new();
        let mut word = 0.0_f64; // the width Word would give the stretch
        let mut space_width = 0.0_f64;
        for p in seg {
            let run = &ex.styles[p.s];
            let scale = if run.scale > 0.0 { run.scale } else { 1.0 };
            let extra = run.kerning + tracked(run);
            for c in p.t.chars() {
                if matches!(c, '\u{ad}' | '\u{200b}' | '\u{2060}' | '\u{feff}' | '\n' | '\r' | '\t') {
                    continue;
                }
                let space = c == ' ' || c == '\u{a0}';
                let shown = if run.caps == 2 { c.to_uppercase().next().unwrap_or(c) } else { c };
                let w = self.m.char_width(run, shown) * scale + extra;
                word += w;
                if space {
                    space_width += w;
                }
                match toks.last_mut() {
                    Some(t) if t.space == space && std::ptr::eq(t.run, run) && !space => {
                        t.text.push(c);
                        t.chars += 1;
                    }
                    _ => toks.push(Tok { run, text: c.to_string(), space, chars: 1 }),
                }
            }
        }
        if toks.is_empty() {
            return;
        }
        let shown = (seg[seg.len() - 1].x + seg[seg.len() - 1].w - seg[0].x).max(0.0);
        let mut diff = ((shown - word) * 20.0).round() as i64;
        // (a difference too large to be the spacing of letters means the widths weren't known -
        // a font this computer hasn't got: the words are left as they are)
        if (shown - word).abs() > 0.4 * shown.max(word) + 6.0 {
            diff = 0;
        }
        let spaces: i64 = toks.iter().filter(|t| t.space).map(|t| t.chars).sum();
        let letters: i64 = toks.iter().filter(|t| !t.space).map(|t| t.chars).sum();
        // Wider here than Word would make it: a justified line - its spaces take the extra, as
        // they do on the page. Narrower: OpenPub kerns letters and Word doesn't - every
        // character gives up a little (a space never more than half its width: one space
        // made to take it all all but vanished, "Craft tables" read "Crafttables").
        let (by_spaces, by_letters) = if spaces == 0 {
            (0, diff)
        } else if letters == 0 || diff >= 0 {
            (diff, 0)
        } else {
            let s = (diff * spaces / (spaces + letters)).max(-((space_width * 20.0 * 0.5) as i64));
            (s, diff - s)
        };
        // shared out whole twentieths at a time: the first few get one more than the rest
        let share = |total: i64, count: i64, nth: i64| -> i64 {
            if count == 0 {
                return 0;
            }
            total.div_euclid(count) + i64::from(nth < total.rem_euclid(count))
        };
        let (mut nth_space, mut nth_letter) = (0i64, 0i64);
        let put = |run: &Run, text: &str, add: i64, o: &mut String| {
            let _ = write!(o, "<w:r>{}{}</w:r>", rpr_spaced(run, false, add), text_xml(text, &run.font));
        };
        for t in &toks {
            if t.space {
                put(t.run, &t.text, share(by_spaces, spaces, nth_space), o);
                nth_space += 1;
                continue;
            }
            // (the letters of a word that get one twentieth more come first)
            let first = share(by_letters, letters, nth_letter);
            let more = (by_letters.rem_euclid(letters.max(1)) - nth_letter).clamp(0, t.chars);
            nth_letter += t.chars;
            if more > 0 && more < t.chars {
                let cut = t.text.char_indices().nth(more as usize).map(|(i, _)| i).unwrap_or(t.text.len());
                put(t.run, &t.text[..cut], first, o);
                put(t.run, &t.text[cut..], first - 1, o);
            } else {
                put(t.run, &t.text, first, o);
            }
        }
    }

    /// WordArt: a text box holding the WordArt's text, one size for every line, centred and
    /// stretched to fill the shape the way Word stretches WordArt (a text warp); the shape's
    /// fill and outline become the text's.
    fn wordart(&mut self, s: &Shape, out: &mut Vec<String>) {
        let Some(wa) = &s.wordart else { return };
        let mut f = Frame::of(s);
        let mut lines: Vec<String> = {
            let all: Vec<&str> = wa.text.split('\n').map(|l| l.trim_end_matches('\r')).collect();
            let n = all.len();
            all.into_iter().filter(|l| !l.is_empty() || n == 1).map(str::to_string).collect()
        };
        // upright letters, one below the other: the shape lies on its side with each letter turned
        // back, so here it is stood up, with a line for every letter (0.4.13)
        if wa.vertical {
            let up = Shape { x: s.x + (s.w - s.h) / 2.0, y: s.y + (s.h - s.w) / 2.0, w: s.h, h: s.w, rotation: s.rotation - 90.0, ..s.clone() };
            f = Frame::of(&up);
            let rows: Vec<Vec<char>> = lines.iter().rev().map(|l| l.chars().collect()).collect();
            let tall = rows.iter().map(|r| r.len()).max().unwrap_or(0);
            lines = (0..tall).map(|i| rows.iter().map(|r| r.get(i).copied().unwrap_or(' ').to_string()).collect::<Vec<_>>().join(" ")).filter(|l| !l.trim().is_empty()).collect();
        }
        if lines.iter().all(|l| l.trim().is_empty()) {
            return;
        }
        let n = lines.len().max(1) as f64;
        // a font Word won't have is drawn in Arial (as Publisher does), so the size fits
        let font = if cfg!(windows) && !wa.font.is_empty() && !self.m.installed(&wa.font) { "Arial".to_string() } else { wa.font.clone() };
        let spacing = wa.spacing.filter(|v| v.is_finite() && !wa.vertical).unwrap_or(1.0).clamp(0.1, 10.0); // (upright letters have none)
        let plain = lines.iter().map(|l| self.m.text_width(&font, wa.bold, wa.italic, l)).fold(0.0, f64::max).max(0.1);
        let widest = plain * spacing;
        let longest = lines.iter().map(|l| l.chars().count()).max().unwrap_or(1).max(1) as f64;
        let warp = wordart_warp(s.shape_type).filter(|_| !wa.vertical);
        // the size at which the widest line fills the width; Word stretches the height
        let fit = f.w / widest;
        // without stretching: the size at which Word's lines fill the height
        let by_height = f.h / n / self.m.font(&font, wa.bold, wa.italic).word.max(0.5);
        let (size, prst) = match (wa.stretch, warp) {
            (true, Some(p)) => (fit, Some(p)),
            (true, None) => (fit, Some("textPlain")),
            (false, _) => (by_height.min(fit), None),
        };
        let size = size.clamp(1.0, 1638.0);
        let mut rpr = String::from("<w:rPr>");
        let fe = esc(&font);
        let _ = write!(rpr, "<w:rFonts w:ascii=\"{fe}\" w:hAnsi=\"{fe}\" w:eastAsia=\"{fe}\" w:cs=\"{fe}\"/>");
        if wa.bold {
            rpr.push_str("<w:b/><w:bCs/>");
        }
        if wa.italic {
            rpr.push_str("<w:i/><w:iCs/>");
        }
        // letters can't be filled with a picture: use the picture's average colour
        let mut fill = s.fill.clone();
        if let Some(fl) = fill.as_mut() {
            if let Some(c) = fl.image.and_then(|i| self.image_color(i)) {
                fl.color = c;
                fl.color2 = None;
            }
            fl.image = None;
        }
        let solid = match &fill {
            Some(fl) => hex(&fl.color),
            None if s.line.is_none() => "000000".into(),
            None => "FFFFFF".into(),
        };
        let hp = ((size * 2.0).round() as i64).clamp(2, 3276);
        let _ = write!(rpr, "<w:color w:val=\"{solid}\"/>");
        // (the letters' own widths made more or less: so much more after each, on average)
        let apart = ((spacing - 1.0) * plain / longest * size * 20.0).round() as i64;
        let mut rest = format!("<w:sz w:val=\"{hp}\"/><w:szCs w:val=\"{hp}\"/>");
        rest.push_str(&w14_effects(fill.as_ref(), s.line.as_ref(), s.shadow.as_ref(), s.reflection.as_ref(), s.glow.as_ref()));
        rest.push_str("</w:rPr>");
        // the letters' look, with `more` twips after each and drawn `wide` percent as wide
        let look = |more: i64, wide: i64| {
            let mut x = rpr.clone();
            if more != 0 {
                let _ = write!(x, "<w:spacing w:val=\"{}\"/>", more.clamp(-31680, 31680));
            }
            if wide != 100 {
                let _ = write!(x, "<w:w w:val=\"{}\"/>", wide.clamp(1, 600));
            }
            x + &rest
        };
        // how wide Word makes a line: it adds the same after each letter, drawn wider or not
        let em = hp as f64 / 2.0 * 20.0;
        let gaps = |l: &str| apart as f64 * (l.chars().count() as f64 - 1.0).max(0.0);
        let bare: Vec<f64> = lines.iter().map(|l| self.m.text_width(&font, wa.bold, wa.italic, l) * em).collect();
        let full = lines.iter().zip(&bare).map(|(l, b)| b + gaps(l)).fold(0.0, f64::max);
        let mut content = String::new();
        let jc = match wa.align.as_deref().filter(|_| !wa.vertical) {
            Some("left" | "letters" | "words") => "left",
            Some("right") => "right",
            _ => "center",
        };
        for (l, &bare) in lines.iter().zip(&bare) {
            let _ = write!(content, "<w:p><w:pPr><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/><w:jc w:val=\"{jc}\"/>{}</w:pPr>", look(apart, 100));
            // a shorter line spread out to the longest: what is missing goes after its letters, or
            // its spaces, but not after the last; or its letters are drawn wider (0.4.13)
            let (count, spaces) = (l.chars().count() as i64, l.trim().matches(' ').count() as i64);
            let spare = (full - bare - gaps(l)).max(0.0);
            let mut run = |t: &str, x: String| {
                if !t.is_empty() {
                    let _ = write!(content, "<w:r>{x}{}</w:r>", text_xml(t, &font));
                }
            };
            match wa.align.as_deref().filter(|_| !wa.vertical) {
                Some("letters") if count > 1 => {
                    let last = l.char_indices().next_back().map_or(0, |(i, _)| i);
                    run(&l[..last], look(apart + (spare / (count - 1) as f64).round() as i64, 100));
                    run(&l[last..], look(apart, 100));
                }
                Some("words") if spaces > 0 => {
                    let gap = look(apart + (spare / spaces as f64).round() as i64, 100);
                    for (i, w) in l.trim().split(' ').enumerate() {
                        if i > 0 {
                            run(" ", gap.clone());
                        }
                        run(w, look(apart, 100));
                    }
                }
                Some("stretch") if bare > 0.0 => run(l, look(apart, ((full - gaps(l)) / bare * 100.0).round() as i64)),
                _ => run(l, look(apart, 100)),
            }
            content.push_str("</w:p>");
        }
        let mut body = format!("<wps:bodyPr rot=\"0\" vert=\"horz\" wrap=\"none\" lIns=\"0\" tIns=\"0\" rIns=\"0\" bIns=\"0\" anchor=\"ctr\" anchorCtr=\"0\"");
        match prst {
            Some(p) => {
                let _ = write!(body, " fromWordArt=\"1\"><a:prstTxWarp prst=\"{p}\"><a:avLst/></a:prstTxWarp><a:noAutofit/></wps:bodyPr>");
            }
            None => body.push_str("><a:noAutofit/></wps:bodyPr>"),
        }
        let g = format!(
            "<wps:wsp><wps:cNvSpPr txBox=\"1\"/><wps:spPr>{}<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr><wps:txbx><w:txbxContent>{content}</w:txbxContent></wps:txbx>{body}</wps:wsp>",
            f.xfrm()
        );
        out.push(self.anchor(&f, &format!("WordArt {}", s.seq), NS_WPS, &g));
    }

    /// The average colour ("#rrggbb") of a picture, weighted by its opacity.
    fn image_color(&mut self, i: usize) -> Option<String> {
        if let Some(c) = self.image_colors.get(&i) {
            return c.clone();
        }
        let c = self.images.get(i).and_then(|img| crate::images::rgba(&img.bytes)).and_then(|(px, _, _)| {
            let (mut r, mut g, mut b, mut a) = (0.0, 0.0, 0.0, 0.0);
            // (every few pixels is plenty)
            let step = ((px.len() / 4) / 20000).max(1);
            for p in px.chunks_exact(4).step_by(step) {
                let w = p[3] as f64 / 255.0;
                r += p[0] as f64 * w;
                g += p[1] as f64 * w;
                b += p[2] as f64 * w;
                a += w;
            }
            (a > 0.0).then(|| format!("#{:02x}{:02x}{:02x}", (r / a).round() as u8, (g / a).round() as u8, (b / a).round() as u8))
        });
        self.image_colors.insert(i, c.clone());
        c
    }

    /// The contents and `<wps:bodyPr>` of a text frame. `extra`: how far the outline keeps the
    /// text in from the margins (Word does that itself: half the line width, all of it for an
    /// outline drawn inside the edge - as Publisher does). `linked`: the frame is part of a
    /// chain of linked frames (its text may flow on to the next).
    fn text_body(&mut self, t: &TextBody, s: &Shape, extra: f64, page: u32, linked: bool) -> (String, String) {
        self.no_hyphen = t.no_hyphen;
        let mut ins = t.margins;
        let content = if t.rotate == 0.0 && t.columns <= 1 {
            let area = [ins[0] + extra, ins[1] + extra, ins[2] + extra, ins[3] + extra];
            let (mut paras, hidden) = self.layout_text(t, s.w, s.h, area, linked);
            // Word stands a line's text lower in the line than Publisher does, by an amount
            // that goes with the font (`lower`): the frame's top margin takes that up for the
            // first paragraph, and the space before each later one the change from the one before
            ins[1] = (ins[1] - self.settle(&mut paras, &hidden)).max(0.0);
            self.flow(&paras, page, &hidden)
        } else {
            self.flow(&t.paras, page, &[])
        };
        let anchor = match t.valign.as_str() {
            "middle" => "ctr",
            "bottom" => "b",
            _ => "t",
        };
        // lines at the bottom may be a little lower than in Publisher: don't clip them early
        // (but text flowing on to a linked frame must leave this one where Publisher's does)
        if anchor == "t" && !linked {
            ins[3] = 0.0;
        }
        let vert = if t.rotate == 90.0 {
            "vert"
        } else if t.rotate == 270.0 {
            "vert270"
        } else {
            "horz"
        };
        let mut b = format!(
            "<wps:bodyPr rot=\"0\" vert=\"{vert}\" wrap=\"square\" lIns=\"{}\" tIns=\"{}\" rIns=\"{}\" bIns=\"{}\"",
            emu(ins[0]),
            emu(ins[1]),
            emu(ins[2]),
            emu(ins[3])
        );
        if t.columns > 1 {
            let _ = write!(b, " numCol=\"{}\" spcCol=\"{}\"", t.columns.min(16), emu(t.column_gap));
        }
        let _ = write!(b, " anchor=\"{anchor}\" anchorCtr=\"0\"><a:noAutofit/></wps:bodyPr>");
        (content, b)
    }

    /// Works out roughly where the paragraphs of a text frame fall, to emulate two things Word
    /// doesn't do: paragraphs are pushed below (or squeezed beside) the shapes the text wraps
    /// around, and paragraphs that start below the bottom of the frame are marked hidden (unless
    /// `linked`: then they flow on into the next frame, and are left as they are).
    fn layout_text(&mut self, t: &TextBody, w: f64, h: f64, ins: [f64; 4], linked: bool) -> (Vec<Para>, Vec<bool>) {
        let default_tab = if self.doc.default_tab > 1.0 { self.doc.default_tab } else { 36.0 };
        let (cl, cr) = (ins[0], (w - ins[2]).max(ins[0] + 1.0));
        struct R {
            x0: f64,
            x1: f64,
            y0: f64,
            y1: f64,
        }
        let rects: Vec<R> = t
            .wrap
            .iter()
            .map(|r| R { x0: r[0].max(cl), x1: r[2].min(cr), y0: r[1], y1: r[3] })
            .filter(|r| r.x1 - r.x0 > 0.5 && r.y1 > ins[1] + 2.0 && r.y0 < h)
            .collect();
        let mut paras = t.paras.clone();
        let mut hidden = vec![false; paras.len()];
        let middle = (cl + cr) / 2.0;
        let mut y = ins[1];
        let mut overflow = false;
        for (i, p) in paras.iter_mut().enumerate() {
            if overflow {
                hidden[i] = true;
                continue;
            }
            let obj = p.runs.iter().find_map(|r| r.object.as_deref());
            // Publisher tests a line against shapes by its text height, without the extra line
            // spacing underneath
            let th = match (obj, p.runs.first()) {
                (Some(o), _) => o.h,
                (None, Some(r)) => self.m.text_height(r),
                _ => 12.0,
            };
            // a picture alone on its line goes wherever the line has any room, overlapping the
            // shapes the text keeps clear of
            let lone = obj.map(|o| o.kind == "picture").unwrap_or(false)
                && p.runs.iter().filter(|r| r.object.is_some()).count() == 1
                && p.runs.iter().all(|r| r.object.is_some() || r.text.trim().is_empty());
            let need = match obj {
                _ if lone => 1.0,
                Some(o) => o.w,
                None => 40.0_f64.min(cr - cl),
            };
            let natural = y + p.before;
            let mut start = natural;
            let (mut el, mut er) = (0.0, 0.0);
            if !rects.is_empty() {
                for _ in 0..=rects.len() {
                    let (mut l, mut r) = (cl, cr);
                    let mut next = f64::INFINITY;
                    // (a line that just touches a shape still fits)
                    for b in rects.iter().filter(|b| b.y0 + 1.5 + th.min(40.0) * 0.1 < start + th && b.y1 > start + 0.5) {
                        if (b.x0 + b.x1) / 2.0 < middle {
                            l = l.max(b.x1);
                        } else {
                            r = r.min(b.x0);
                        }
                        next = next.min(b.y1);
                    }
                    if !next.is_finite() {
                        break;
                    }
                    if r - l >= need {
                        el = l - cl;
                        er = if lone { 0.0 } else { cr - r };
                        break;
                    }
                    start = next;
                }
            }
            if i > 0 && start + th.min(40.0) * 0.75 > h {
                if linked {
                    // the rest flows on into the next frame of the chain
                    break;
                }
                // Publisher doesn't show text that doesn't fit its frame
                overflow = true;
                hidden[i] = true;
                continue;
            }
            p.before += start - natural;
            // a shape pushes the text only where it reaches past the paragraph's own indents
            // (and a hanging first line, a bullet, stays clear of it too)
            let (left0, right0) = (p.left, p.right);
            let hang = (-p.first).max(0.0);
            p.left = if el > 0.0 { left0.max(el + hang) } else { left0 };
            p.right = right0.max(er);
            let first_left = p.left;
            let mut ph = self.m.para_height(p, cr - cl, default_tab);
            if obj.is_none() && !rects.is_empty() {
                // shapes beside the later lines of the paragraph
                let (mut l, mut r) = (cl + el, cr - er);
                let lh = p.runs.first().map(|r| self.m.line_height(p, r)).unwrap_or(th);
                let bottom = start + ph - (lh - th).max(0.0) - th.min(40.0) * 0.1;
                for b in rects.iter().filter(|b| b.y0 + 1.5 < bottom && b.y1 > start + th) {
                    if (b.x0 + b.x1) / 2.0 < middle {
                        l = l.max(b.x1);
                    } else {
                        r = r.min(b.x0);
                    }
                }
                if r - l >= need && (l > cl + el || r < cr - er) {
                    p.left = first_left.max(l - cl);
                    p.right = right0.max(cr - r);
                    ph = self.m.para_height(p, cr - cl, default_tab);
                }
            }
            y = start + ph + p.after;
        }
        (paras, hidden)
    }

    fn anchor(&mut self, f: &Frame, name: &str, uri: &str, graphic: &str) -> String {
        let id = self.id();
        let z = self.z;
        self.z += 1;
        let (x, y) = (f.x, f.y);
        format!(
            "<w:drawing><wp:anchor distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\" simplePos=\"0\" relativeHeight=\"{}\" behindDoc=\"0\" locked=\"0\" layoutInCell=\"1\" allowOverlap=\"1\"><wp:simplePos x=\"0\" y=\"0\"/><wp:positionH relativeFrom=\"page\"><wp:posOffset>{}</wp:posOffset></wp:positionH><wp:positionV relativeFrom=\"page\"><wp:posOffset>{}</wp:posOffset></wp:positionV><wp:extent cx=\"{}\" cy=\"{}\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/><wp:wrapNone/><wp:docPr id=\"{}\" name=\"{}\"{}>{}{}</wp:docPr><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri=\"{}\">{}</a:graphicData></a:graphic></wp:anchor></w:drawing>",
            z * 1024,
            emu(x),
            emu(y),
            emu(f.w),
            emu(f.h),
            id,
            esc(name),
            self.descr.take().map(|d| format!(" descr=\"{}\"", esc(&d))).unwrap_or_default(),
            self.link.map(|i| format!("<a:hlinkClick xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\" r:id=\"rIdLink{i}\"/>")).unwrap_or_default(),
            if std::mem::take(&mut self.decorative) { DECORATIVE } else { "" },
            uri,
            graphic
        )
    }

    // ---- text --------------------------------------------------------------------------------

    /// Block-level content (paragraphs and inline tables); always ends with a paragraph.
    /// `hidden[i]` marks paragraphs that are kept as hidden text.
    fn flow(&mut self, paras: &[Para], page: u32, hidden: &[bool]) -> String {
        let mut out = String::new();
        let mut ends_with_table = false;
        let mut lists = ListState::default();
        for (i, p) in paras.iter().enumerate() {
            let hide = hidden.get(i).copied().unwrap_or(false);
            let num = self.list_of(p, &mut lists);
            // space after the last paragraph doesn't count towards the height of the text
            if i + 1 == paras.len() && p.after != 0.0 {
                let last = Para { after: 0.0, ..p.clone() };
                self.para(&last, page, hide, num, &mut out, &mut ends_with_table);
            } else {
                self.para(p, page, hide, num, &mut out, &mut ends_with_table);
            }
        }
        if paras.is_empty() || ends_with_table {
            out.push_str(TINY_PARA);
        }
        out
    }

    /// The Word list (numId) a paragraph's number belongs to. Consecutive numbered paragraphs
    /// with the same format and left indent count up; empty paragraphs between them don't end
    /// the list, other paragraphs do.
    fn list_of(&mut self, p: &Para, st: &mut ListState) -> Option<u32> {
        let Some(b) = &p.bullet else {
            if p.runs.iter().any(|r| !r.text.is_empty() || r.object.is_some()) {
                st.cur = None;
            }
            return None;
        };
        let Some(fmt) = b.number else {
            if p.runs.iter().any(|r| !r.text.is_empty() || r.object.is_some()) {
                st.cur = None;
            }
            return None;
        };
        let first = p.runs.first()?;
        if let Some((f, left, id)) = st.cur {
            if f == fmt && (left - p.left).abs() < 0.01 && b.start.is_none() {
                return Some(id);
            }
        }
        self.lists.push(ListDef {
            fmt,
            sep: b.separator.clone(),
            start: b.start.unwrap_or(1),
            left: p.left,
            first: p.first,
            font: first.font.clone(),
            size: first.size,
            color: first.color.clone(),
            bold: first.bold,
        });
        let id = self.lists.len() as u32;
        st.cur = Some((fmt, p.left, id));
        Some(id)
    }

    /// The numbering part: one single-level list definition per list.
    fn numbering_xml(&self) -> Option<String> {
        if self.lists.is_empty() {
            return None;
        }
        let mut o = format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:numbering xmlns:w=\"{NS_W}\">");
        for (i, l) in self.lists.iter().enumerate() {
            let (kind, text) = num_format(l.fmt, l.sep.as_deref());
            let _ = write!(
                o,
                "<w:abstractNum w:abstractNumId=\"{i}\"><w:multiLevelType w:val=\"singleLevel\"/><w:lvl w:ilvl=\"0\"><w:start w:val=\"{}\"/><w:numFmt w:val=\"{kind}\"/><w:suff w:val=\"{}\"/><w:lvlText w:val=\"{}\"/><w:lvlJc w:val=\"left\"/><w:pPr><w:ind w:left=\"{}\"",
                l.start,
                if l.first < 0.0 { "tab" } else { "nothing" },
                esc(&text),
                tw(l.left)
            );
            if l.first < 0.0 {
                let _ = write!(o, " w:hanging=\"{}\"", tw(-l.first));
            } else if l.first > 0.0 {
                let _ = write!(o, " w:firstLine=\"{}\"", tw(l.first));
            }
            o.push_str("/></w:pPr><w:rPr>");
            if !l.font.is_empty() {
                let f = esc(&l.font);
                let _ = write!(o, "<w:rFonts w:ascii=\"{f}\" w:hAnsi=\"{f}\" w:eastAsia=\"{f}\" w:cs=\"{f}\"/>");
            }
            o.push_str(if l.bold { "<w:b/><w:bCs/>" } else { "<w:b w:val=\"0\"/><w:bCs w:val=\"0\"/>" });
            o.push_str("<w:i w:val=\"0\"/><w:iCs w:val=\"0\"/>");
            if !l.color.is_empty() {
                let _ = write!(o, "<w:color w:val=\"{}\"/>", hex(&l.color));
            }
            if l.size > 0.0 {
                let hp = ((l.size * 2.0).round() as i64).clamp(2, 3276);
                let _ = write!(o, "<w:sz w:val=\"{hp}\"/><w:szCs w:val=\"{hp}\"/>");
            }
            o.push_str("<w:u w:val=\"none\"/><w:vertAlign w:val=\"baseline\"/></w:rPr></w:lvl></w:abstractNum>");
        }
        for i in 0..self.lists.len() {
            let _ = write!(o, "<w:num w:numId=\"{}\"><w:abstractNumId w:val=\"{i}\"/></w:num>", i + 1);
        }
        o.push_str("</w:numbering>");
        Some(o)
    }

    /// Allows for where Word stands text in its lines (`lower`): returns how much to take off
    /// the margin above the first paragraph that shows, and changes the space before each later
    /// one by the difference from the paragraph before it.
    fn settle(&mut self, paras: &mut [Para], hidden: &[bool]) -> f64 {
        let (mut first, mut last): (f64, Option<f64>) = (0.0, None);
        for (j, p) in paras.iter_mut().enumerate() {
            if hidden.get(j).copied().unwrap_or(false) {
                continue;
            }
            let d = self.lower(p);
            match last {
                None => first = d,
                Some(before) => p.before = (p.before + before - d).max(0.0),
            }
            last = Some(d);
        }
        first
    }

    /// How much lower (in points) Word stands the text of a paragraph's lines than Publisher
    /// does. Word puts the baseline the font's leading and ascent below the line's top - less,
    /// in proportion, when lines are set closer than single - and Publisher the ascent and most
    /// of the line gap of the font's own (typographic) measurements: for Arial 12 pt, 1 pt
    /// higher. 0 where it can't be told (a font this computer hasn't got), and for "exactly"
    /// spaced paragraphs, whose text is raised instead (`raise`).
    fn lower(&mut self, p: &Para) -> f64 {
        if p.spacing_exact || p.runs.iter().any(|r| r.object.is_some()) || std::env::var_os("OPENPUB_DOCX_NOLOWER").is_some() {
            return 0.0;
        }
        // the text the line's height comes from: the largest
        let texty = p.runs.iter().filter(|r| (!r.text.is_empty() || r.field.is_some()) && r.size > 0.0).max_by(|a, b| a.size.total_cmp(&b.size));
        let Some(r) = texty.or_else(|| p.runs.last().filter(|r| r.size > 0.0)) else { return 0.0 };
        let Some(base) = self.m.baseline.get(&r.font.to_ascii_lowercase()).copied() else { return 0.0 };
        let multiple = p.spacing.max(0.1) * self.m.line_factor(p);
        let top = self.m.font(&r.font, r.bold, r.italic).top;
        if top <= 0.0 {
            return 0.0;
        }
        ((if multiple < 1.0 { multiple * top } else { top }) - base) * r.size
    }

    /// How far (in half points) a run's text is raised in a paragraph with "exactly" line
    /// spacing, to stand where Publisher has it: Word puts the baseline 0.8 of the line height
    /// below the line's top (tools/wordprobe.py), Publisher the font's ascent and most of its
    /// line gap below it - in the "Naked mole-rat" article Word's lines were 1.7 pt low.
    fn raise(&self, p: &Para, r: &Run) -> i64 {
        if !p.spacing_exact || r.size <= 0.0 || r.script != 0 || std::env::var_os("OPENPUB_DOCX_NORAISE").is_some() {
            return 0;
        }
        match self.m.baseline.get(&r.font.to_ascii_lowercase()) {
            Some(b) => (((0.8 * p.spacing - b * r.size) * 2.0).round() as i64).clamp(-40, 40),
            None => 0,
        }
    }

    fn para(&mut self, p: &Para, page: u32, hide: bool, num: Option<u32>, out: &mut String, ends_with_table: &mut bool) {
        let mark = p.runs.last();
        let mut runs = String::new();
        let mut piece = 0;
        let mut emitted_table = false;
        let k = self.m.line_factor(p);
        let adjusted;
        let p = if k != 1.0 {
            adjusted = Para { spacing: p.spacing * k, ..p.clone() };
            &adjusted
        } else {
            p
        };
        if let (Some(b), Some(first)) = (&p.bullet, p.runs.first()) {
            if !b.text.is_empty() && b.number.is_none() {
                let brun = Run {
                    text: b.text.clone(),
                    font: b.font.clone().unwrap_or_else(|| first.font.clone()),
                    size: b.size.unwrap_or(first.size),
                    color: first.color.clone(),
                    ..Default::default()
                };
                let _ = write!(runs, "<w:r>{}{}", rpr(&brun, hide), text_xml(&brun.text, &brun.font));
                if p.first < 0.0 {
                    runs.push_str("<w:tab/>");
                }
                runs.push_str("</w:r>");
            }
        }
        let mut ruby: Option<(usize, &Run)> = None;
        for r in &p.runs {
            // (small text above words: Word's own, around all the runs under it)
            let under = r.guide.is_some() && r.object.is_none() && r.field.is_none() && !r.text.is_empty();
            if !under || ruby.as_ref().is_some_and(|(_, first)| first.guide != r.guide) {
                close_ruby(&mut ruby, &mut runs);
            }
            if under && ruby.is_none() {
                ruby = Some((runs.len(), r));
            }
            if let Some(o) = &r.object {
                if let (Some(t), "table") = (&o.table, o.kind.as_str()) {
                    if !runs.is_empty() {
                        out.push_str(&para_xml(p, mark, &runs, piece, hide, num, self.no_hyphen));
                        runs.clear();
                    } else if piece == 0 && p.before >= 0.5 {
                        // a table can't have space above it
                        out.push_str(&spacer(p.before));
                    }
                    piece += 1;
                    let indent = if emitted_table { 0.0 } else { p.left + p.first };
                    out.push_str(&self.table(t, page, &p.align, indent));
                    emitted_table = true;
                    *ends_with_table = true;
                } else if o.image.is_some() {
                    let f = Frame { x: 0.0, y: 0.0, ..Frame::of(o) };
                    let g = self.pic(o, &f);
                    let id = self.id();
                    let _ = write!(
                        runs,
                        "<w:r><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"{}\" cy=\"{}\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/><wp:docPr id=\"{}\" name=\"Picture {}\"{}>{}</wp:docPr><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri=\"{}\">{}</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>",
                        emu(f.w),
                        emu(f.h),
                        id,
                        o.seq,
                        o.alt.as_deref().filter(|a| !a.is_empty()).map(|a| format!(" descr=\"{}\"", esc(a))).unwrap_or_default(),
                        if o.alt.as_deref() == Some("") { DECORATIVE } else { "" },
                        NS_PIC,
                        g
                    );
                }
                continue;
            }
            // a date that updates: Word's own field, showing today's meanwhile
            if let Some(pattern) = crate::dates::pattern(r.field.as_deref()) {
                let shown = crate::dates::text(pattern, r.lang, crate::dates::now());
                let _ = write!(
                    runs,
                    "<w:fldSimple w:instr=\" DATE \\@ &quot;{pattern}&quot; \"><w:r>{}{}</w:r></w:fldSimple>",
                    rpr_raised(r, hide, self.raise(p, r)),
                    text_xml(&shown, &r.font)
                );
                continue;
            }
            if r.field.as_deref() == Some("page") {
                let page = crate::dates::page_number(self.doc, page);
                if self.page_field {
                    let _ = write!(runs, "<w:fldSimple w:instr=\" PAGE \"><w:r>{}<w:t>{}</w:t></w:r></w:fldSimple>", rpr_raised(r, hide, self.raise(p, r)), page);
                } else {
                    let _ = write!(runs, "<w:r>{}<w:t>{}</w:t></w:r>", rpr_raised(r, hide, self.raise(p, r)), page);
                }
                continue;
            }
            if r.text.is_empty() {
                continue;
            }
            // linked words: a hyperlink around the run
            if let Some(u) = r.link.as_deref().and_then(web_link).filter(|_| !under) {
                runs.push_str(&self.hyperlink(u, &format!("<w:r>{}{}</w:r>", rpr(r, hide), text_xml(&r.text, &r.font))));
                continue;
            }
            let _ = write!(runs, "<w:r>{}{}</w:r>", rpr_raised(r, hide, self.raise(p, r)), text_xml(&r.text, &r.font));
        }
        close_ruby(&mut ruby, &mut runs);
        if !runs.is_empty() || !emitted_table {
            out.push_str(&para_xml(p, mark, &runs, piece, hide, num, self.no_hyphen));
            *ends_with_table = false;
        } else if p.after >= 0.5 {
            // the paragraph was nothing but the table: keep its space after
            out.push_str(&spacer(p.after));
            *ends_with_table = false;
        }
    }

    // ---- tables ------------------------------------------------------------------------------

    fn table(&mut self, t: &Table, page: u32, align: &str, indent: f64) -> String {
        let (nr, nc) = (t.rows.len(), t.cols.len());
        if nr == 0 || nc == 0 {
            return String::new();
        }
        // which cell covers each grid position
        let mut grid: Vec<Option<usize>> = vec![None; nr * nc];
        let mut order: Vec<usize> = (0..t.cells.len()).collect();
        order.sort_by_key(|&i| (t.cells[i].r0, t.cells[i].c0));
        let mut span: Vec<(usize, usize, usize, usize)> = vec![(0, 0, 0, 0); t.cells.len()];
        // borders on the grid lines: a line is drawn when either neighbour asks for it
        let mut hedge: Vec<Option<&Line>> = vec![None; (nr + 1) * nc];
        let mut vedge: Vec<Option<&Line>> = vec![None; nr * (nc + 1)];
        fn put<'l>(slot: &mut Option<&'l Line>, l: &'l Line) {
            if slot.map(|o| o.width < l.width).unwrap_or(true) {
                *slot = Some(l);
            }
        }
        for &i in &order {
            let c = &t.cells[i];
            let (r0, c0) = (c.r0 as usize, c.c0 as usize);
            if r0 >= nr || c0 >= nc || grid[r0 * nc + c0].is_some() {
                continue;
            }
            let (r1, c1) = ((c.r1 as usize).clamp(r0, nr - 1), (c.c1 as usize).clamp(c0, nc - 1));
            // don't run into cells that were placed already
            let mut c1 = c1;
            for k in c0..=c1 {
                if grid[r0 * nc + k].is_some() {
                    c1 = k - 1;
                    break;
                }
            }
            span[i] = (r0, r1, c0, c1);
            for r in r0..=r1 {
                for k in c0..=c1 {
                    if grid[r * nc + k].is_none() {
                        grid[r * nc + k] = Some(i);
                    }
                }
            }
            for r in r0..=r1 {
                if let Some(l) = &c.borders[0] {
                    put(&mut vedge[r * (nc + 1) + c0], l);
                }
                if let Some(l) = &c.borders[2] {
                    put(&mut vedge[r * (nc + 1) + c1 + 1], l);
                }
            }
            for k in c0..=c1 {
                if let Some(l) = &c.borders[1] {
                    put(&mut hedge[r0 * nc + k], l);
                }
                if let Some(l) = &c.borders[3] {
                    put(&mut hedge[(r1 + 1) * nc + k], l);
                }
            }
        }

        let total: f64 = t.cols.iter().sum();
        let mut o = String::from("<w:tbl><w:tblPr>");
        let _ = write!(o, "<w:tblW w:w=\"{}\" w:type=\"dxa\"/>", tw(total));
        match align {
            "center" => o.push_str("<w:jc w:val=\"center\"/>"),
            "right" => o.push_str("<w:jc w:val=\"right\"/>"),
            _ => {}
        }
        let _ = write!(o, "<w:tblInd w:w=\"{}\" w:type=\"dxa\"/>", if matches!(align, "center" | "right") { 0 } else { tw(indent) });
        o.push_str("<w:tblLayout w:type=\"fixed\"/><w:tblCellMar><w:top w:w=\"0\" w:type=\"dxa\"/><w:left w:w=\"0\" w:type=\"dxa\"/><w:bottom w:w=\"0\" w:type=\"dxa\"/><w:right w:w=\"0\" w:type=\"dxa\"/></w:tblCellMar><w:tblLook w:val=\"0000\"/></w:tblPr><w:tblGrid>");
        for w in &t.cols {
            let _ = write!(o, "<w:gridCol w:w=\"{}\"/>", tw(*w));
        }
        o.push_str("</w:tblGrid>");
        for r in 0..nr {
            // Word's row height doesn't include the cells' top and bottom margins
            let mut vm: f64 = 0.0;
            for k in 0..nc {
                if let Some(i) = grid[r * nc + k] {
                    vm = vm.max(t.cells[i].margins[1] + t.cells[i].margins[3]);
                }
            }
            // (nor the border)
            let bw = (0..nc).filter_map(|k| hedge[(r + 1) * nc + k]).map(|l| l.width).fold(0.0, f64::max);
            // (measured on the page for the export that looks the same: the row is exactly that
            // tall, and its cells place their own text - `exact_text`)
            let laid = t.exact_rows.as_ref().and_then(|rows| rows.get(r)).copied().filter(|h| h.is_finite() && *h > 0.0);
            match laid {
                Some(h) => {
                    // (with "exactly", the height is the distance from one row's top to the next,
                    // borders and all: tools/wordprobe.py --tables)
                    let _ = write!(o, "<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val=\"{}\" w:hRule=\"exact\"/></w:trPr>", tw(h).max(1));
                }
                None => {
                    let _ = write!(o, "<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val=\"{}\" w:hRule=\"atLeast\"/></w:trPr>", tw(t.rows[r] - vm - bw).max(1));
                }
            }
            let mut k = 0;
            while k < nc {
                let owner = grid[r * nc + k];
                let (r0, r1, c0, c1) = match owner {
                    Some(i) => span[i],
                    None => (r, r, k, k),
                };
                // (a cell whose columns were partly taken by another one)
                let c1 = c1.max(k);
                let c0 = c0.max(k).min(c1);
                let width: f64 = t.cols[c0..=c1].iter().sum();
                let _ = write!(o, "<w:tc><w:tcPr><w:tcW w:w=\"{}\" w:type=\"dxa\"/>", tw(width));
                if c1 > c0 {
                    let _ = write!(o, "<w:gridSpan w:val=\"{}\"/>", c1 - c0 + 1);
                }
                if r1 > r0 {
                    o.push_str(if r == r0 { "<w:vMerge w:val=\"restart\"/>" } else { "<w:vMerge/>" });
                }
                let mut b = String::new();
                if r == r0 {
                    border(&mut b, "top", hedge[r * nc + c0]);
                }
                border(&mut b, "left", vedge[r * (nc + 1) + c0]);
                if r == r1 {
                    border(&mut b, "bottom", hedge[(r + 1) * nc + c0]);
                }
                border(&mut b, "right", vedge[r * (nc + 1) + c1 + 1]);
                if let Some(c) = owner.map(|i| &t.cells[i]).filter(|_| r1 == r0) {
                    border(&mut b, if c.diagonal_up { "tr2bl" } else { "tl2br" }, c.diagonal.as_ref());
                }
                if !b.is_empty() {
                    let _ = write!(o, "<w:tcBorders>{b}</w:tcBorders>");
                }
                let cell: Option<&Cell> = owner.map(|i| &t.cells[i]);
                // text measured on the page: placed line by line from the cell's corner, in a
                // cell with no margins that never wraps a line
                let exact = cell.and_then(|c| c.exact.as_ref()).filter(|_| laid.is_some());
                let mut settled: Option<Vec<Para>> = None;
                if let Some(c) = cell {
                    if let Some(f) = &c.fill {
                        if f.opacity > 0.0 && !rich_fill(f) {
                            // Word's shading can't be see-through: the colour it shows over white
                            let _ = write!(o, "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"{}\"/>", over_white(&hex(&f.color), f.opacity));
                        }
                    }
                }
                if exact.is_some() {
                    o.push_str("<w:noWrap/><w:tcMar><w:top w:w=\"0\" w:type=\"dxa\"/><w:left w:w=\"0\" w:type=\"dxa\"/><w:bottom w:w=\"0\" w:type=\"dxa\"/><w:right w:w=\"0\" w:type=\"dxa\"/></w:tcMar>");
                } else if let Some(c) = cell {
                    let mut m = c.margins;
                    // (where Word stands text in its lines: `settle`, as in a text frame)
                    let mut paras = c.paras.clone();
                    // (the first line of words on their side is at the cell's right, or left: 0.4.20)
                    let first = if c.rotate == 90.0 { 2 } else if c.rotate == 270.0 { 0 } else { 1 };
                    m[first] = (m[first] - self.settle(&mut paras, &[])).max(0.0);
                    // (Word gives a whole row the biggest margins at the top and bottom of any of its
                    // cells, and the cells laid out line by line beside this one have none: the words
                    // keep the room themselves)
                    if laid.is_some() && c.rotate != 0.0 {
                        for p in &mut paras {
                            let (start, end) = if c.rotate == 90.0 { (m[1], m[3]) } else { (m[3], m[1]) };
                            // (Word counts its own tab stops from the cell's edge: the words' own are said)
                            if p.runs.iter().any(|r| r.text.contains('\t')) {
                                let step = if self.doc.default_tab > 1.0 { self.doc.default_tab } else { 36.0 };
                                let long = t.exact_rows.as_ref().and_then(|q| q.get(r0..=r1)).map_or(0.0, |q| q.iter().sum::<f64>()) - start - end - p.right;
                                let from = p.tabs.iter().map(|t| t.pos).fold(if p.bullet.is_some() { p.left } else { 0.0 }, f64::max);
                                let own = (1..=50).map(|k| k as f64 * step).filter(|x| *x > from + 0.01 && *x < long);
                                let own: Vec<_> = own.map(|pos| crate::model::Tab { pos, align: "left".into(), ..Default::default() }).collect();
                                p.tabs.extend(own);
                            }
                            p.left += start;
                            p.right += end;
                            p.tabs.iter_mut().for_each(|t| t.pos += start);
                        }
                        m[1] = 0.0;
                        m[3] = 0.0;
                    }
                    settled = Some(paras);
                    let _ = write!(
                        o,
                        "<w:tcMar><w:top w:w=\"{}\" w:type=\"dxa\"/><w:left w:w=\"{}\" w:type=\"dxa\"/><w:bottom w:w=\"{}\" w:type=\"dxa\"/><w:right w:w=\"{}\" w:type=\"dxa\"/></w:tcMar>",
                        tw(m[1]),
                        tw(m[0]),
                        tw(m[3]),
                        tw(m[2])
                    );
                    if c.rotate == 90.0 {
                        o.push_str("<w:textDirection w:val=\"tbRl\"/>");
                    } else if c.rotate == 270.0 {
                        o.push_str("<w:textDirection w:val=\"btLr\"/>");
                    }
                    match c.valign.as_str() {
                        "middle" => o.push_str("<w:vAlign w:val=\"center\"/>"),
                        "bottom" => o.push_str("<w:vAlign w:val=\"bottom\"/>"),
                        _ => {}
                    }
                }
                o.push_str("</w:tcPr>");
                if let (Some(ex), true) = (exact, r == r0) {
                    // Word starts a cell's text to the right of the cell's corner by the width of
                    // its left border, and below it by the width of its top border (measured:
                    // tools/wordprobe.py --tables); the page measured from the corner
                    let left = vedge[r * (nc + 1) + c0].map(|l| l.width).unwrap_or(0.0);
                    let top = hedge[r * nc + c0].map(|l| l.width).unwrap_or(0.0);
                    let mut lines: Vec<(f64, Vec<&VisPiece>)> = Vec::new();
                    for line in &ex.lines {
                        let mut pieces: Vec<&VisPiece> = line.pieces.iter().filter(|p| p.x.is_finite() && p.w.is_finite() && p.s < ex.styles.len() && !p.t.is_empty()).collect();
                        if line.y.is_finite() && !pieces.is_empty() {
                            pieces.sort_by(|a, b| a.x.total_cmp(&b.x));
                            lines.push((line.y - top, pieces));
                        }
                    }
                    lines.sort_by(|a, b| a.0.total_cmp(&b.0));
                    o.push_str(&self.exact_paras(ex, &lines, -left));
                    o.push_str("</w:tc>");
                    k = c1 + 1;
                    continue;
                }
                match cell {
                    Some(c) if r == r0 => {
                        // Publisher doesn't count the extra line spacing under the last line
                        // towards the height of the cell
                        let single = match c.paras.last() {
                            Some(p) if !p.spacing_exact && p.spacing > 1.0 && p.runs.iter().all(|r| r.object.is_none()) => {
                                let default_tab = if self.doc.default_tab > 1.0 { self.doc.default_tab } else { 36.0 };
                                let lh = p.runs.first().map(|r| self.m.line_height(p, r)).unwrap_or(0.0);
                                // (words on their side run the way the cell is tall)
                                let high = |rows: &[f64]| rows.get(r0..=r1).map_or(0.0, |q| q.iter().sum::<f64>()) - c.margins[1] - c.margins[3];
                                let long = if c.rotate == 0.0 { width - c.margins[0] - c.margins[2] } else { high(t.exact_rows.as_deref().unwrap_or(&t.rows)) };
                                let ph = self.m.para_height(p, long.max(1.0), default_tab);
                                lh > 0.0 && ph <= lh * 1.05
                            }
                            _ => false,
                        };
                        let mut paras = settled.take().unwrap_or_else(|| c.paras.clone());
                        if single {
                            if let Some(p) = paras.last_mut() {
                                p.spacing = 1.0;
                            }
                        }
                        let around = std::mem::replace(&mut self.no_hyphen, t.no_hyphen);
                        o.push_str(&self.flow(&paras, page, &[]));
                        self.no_hyphen = around;
                    }
                    _ => o.push_str(TINY_PARA),
                }
                o.push_str("</w:tc>");
                k = c1 + 1;
            }
            o.push_str("</w:tr>");
        }
        o.push_str("</w:tbl>");
        o
    }
}

/// An empty paragraph that takes (almost) no room: Word wants one after a table.
const TINY_PARA: &str = "<w:p><w:pPr><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"20\" w:lineRule=\"exact\"/><w:rPr><w:sz w:val=\"2\"/><w:szCs w:val=\"2\"/></w:rPr></w:pPr></w:p>";

/// A fill that isn't one plain colour.
fn rich_fill(f: &Fill) -> bool {
    f.image.is_some() || f.color2.is_some() || f.pattern.is_some()
}

fn border(o: &mut String, side: &str, l: Option<&Line>) {
    if let Some(l) = l {
        let sz = ((l.width * 8.0).round() as i64).clamp(2, 96);
        let val = match l.dash {
            0 => "single",
            2 | 5 => "dotted",
            _ => "dashed",
        };
        let _ = write!(o, "<w:{side} w:val=\"{val}\" w:sz=\"{sz}\" w:space=\"0\" w:color=\"{}\"/>", hex(&l.color));
    }
}

/// An empty paragraph `height` points high.
fn spacer(height: f64) -> String {
    format!(
        "<w:p><w:pPr><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"{}\" w:lineRule=\"exact\"/><w:rPr><w:sz w:val=\"2\"/><w:szCs w:val=\"2\"/></w:rPr></w:pPr></w:p>",
        tw(height).max(20)
    )
}

/// The space before and the ("exactly") height of each line of a column of text, so that Word
/// puts the lines' baselines at `base` (below the top of the frame; all in twentieths of a
/// point). `own`: each line's own height, as Publisher spaces lines.
///
/// Word puts the baseline 0.8 of the line height below the line's top (tools/wordprobe.py). A
/// line is given a height no greater than its own, nor than the distance to the baseline
/// either side of it; the space before it then makes up the difference, and is never negative.
fn exact_spacing(base: &[i64], own: &[i64]) -> Vec<(i64, i64)> {
    let n = base.len();
    let part = |l: i64| (l as f64 * 0.8).round() as i64;
    let mut height = vec![0i64; n];
    for i in 0..n {
        let above = if i > 0 { base[i] - base[i - 1] } else { (base[0] as f64 / 0.8).floor() as i64 };
        let below = if i + 1 < n { base[i + 1] - base[i] } else { own[i] };
        height[i] = above.min(below).min(own[i]).clamp(20, 31680);
    }
    (0..n)
        .map(|i| {
            let before = if i == 0 { base[0] - part(height[0]) } else { (base[i] - base[i - 1]) - part(height[i]) - (height[i - 1] - part(height[i - 1])) };
            (before.clamp(0, 31680), height[i])
        })
        .collect()
}

/// Whether any text of the document was measured on the page (the export that looks the same).
fn has_exact(doc: &Document) -> bool {
    fn shape(s: &Shape) -> bool {
        s.text.as_ref().is_some_and(|t| t.exact.is_some() || t.paras.iter().any(|p| p.runs.iter().any(|r| r.object.as_deref().is_some_and(shape))))
            || s.table.as_ref().is_some_and(|t| t.exact_rows.is_some() || t.cells.iter().any(|c| c.exact.is_some()))
            || s.children.iter().any(shape)
    }
    doc.pages.iter().any(|p| p.shapes.iter().any(shape))
}

/// Moves a shape, and the shapes grouped in it.
fn move_shape(s: &mut Shape, dx: f64, dy: f64) {
    s.x += dx;
    s.y += dy;
    for c in &mut s.children {
        move_shape(c, dx, dy);
    }
}

/// A see-through picture: how much of it shows, in thousandths of a percent (nothing for a
/// solid one). It comes first among a picture's effects.
fn alpha_xml(transparency: f64) -> String {
    if transparency.is_finite() && transparency > 0.0 {
        format!("<a:alphaModFix amt=\"{}\"/>", ((1.0 - transparency.min(0.95)) * 100_000.0).round() as i64)
    } else {
        String::new()
    }
}

/// A picture's contrast and brightness as Publisher stores them (`Shape::lum_contrast`,
/// `Shape::lum_bright`) in Word's terms, thousandths of a per cent from -100% to 100%: Office's
/// own two scales for the same settings (a watermark is contrast 0.3 and brightness 0.35 in a
/// Publisher file, and -70% and 70% in a Word one).
fn lum_percent(c: f64, b: f64) -> (i32, i32) {
    let c = if c > 0.0 { c } else { 1.0 };
    let contrast = if c <= 1.0 { c - 1.0 } else { 1.0 - 1.0 / c };
    // (to a tenth of a per cent: the file's numbers are 65536ths, 0.35 is stored as 0.350006)
    let k = |v: f64| (v.clamp(-1.0, 1.0) * 1000.0).round() as i32 * 100;
    (k(2.0 * b), k(contrast))
}

/// A link's address if it is a web or e-mail address that can go in a document, or the bookmark of
/// a page (`to_bookmarks`; else None).
fn web_link(u: &str) -> Option<&str> {
    let u = u.trim();
    if let Some(n) = u.strip_prefix(BOOKMARK) {
        return (!n.is_empty() && n.len() < 6 && n.bytes().all(|c| c.is_ascii_digit())).then_some(u);
    }
    let l = u.to_ascii_lowercase();
    ((l.starts_with("https://") || l.starts_with("http://") || l.starts_with("mailto:")) && u.len() <= 2000 && !u.chars().any(|c| c.is_control() || c.is_whitespace())).then_some(u)
}

/// "RRGGBB" from "#rrggbb" (None for anything else).
fn hex6(c: &str) -> Option<String> {
    let h = c.strip_prefix('#')?;
    (h.len() == 6 && h.bytes().all(|b| b.is_ascii_hexdigit())).then(|| h.to_ascii_uppercase())
}

fn rpr(r: &Run, hide: bool) -> String {
    rpr_spaced(r, hide, 0)
}

/// Run properties, with the text raised by `raise` half points (lowered if negative).
fn rpr_raised(r: &Run, hide: bool, raise: i64) -> String {
    let mut o = rpr_spaced(r, hide, 0);
    if raise != 0 {
        let at = o.find("<w14:").unwrap_or(o.len() - "</w:rPr>".len());
        o.insert_str(at, &format!("<w:position w:val=\"{raise}\"/>"));
    }
    o
}

/// Run properties, with `add` twentieths of a point more space after each character than the
/// run asks for itself.
fn rpr_spaced(r: &Run, hide: bool, add: i64) -> String {
    let mut o = String::from("<w:rPr>");
    if !r.font.is_empty() {
        let f = esc(&r.font);
        let _ = write!(o, "<w:rFonts w:ascii=\"{f}\" w:hAnsi=\"{f}\" w:eastAsia=\"{f}\" w:cs=\"{f}\"/>");
    }
    if r.bold {
        o.push_str("<w:b/><w:bCs/>");
    }
    if r.italic {
        o.push_str("<w:i/><w:iCs/>");
    }
    if hide {
        o.push_str("<w:vanish/>");
    }
    if !r.color.is_empty() {
        let _ = write!(o, "<w:color w:val=\"{}\"/>", hex(&r.color));
    }
    if r.size > 0.0 {
        let hp = ((r.size * 2.0).round() as i64).clamp(2, 3276);
        let _ = write!(o, "<w:sz w:val=\"{hp}\"/><w:szCs w:val=\"{hp}\"/>");
    }
    if r.underline {
        // (the kinds of underline carry Word's own names; anything else is a single line)
        let kind = r.underline_style.as_deref().filter(|k| k.len() <= 20 && k.bytes().all(|b| b.is_ascii_alphabetic())).unwrap_or("single");
        let _ = write!(o, "<w:u w:val=\"{kind}\"/>");
    }
    // highlighting: as shading, which takes any colour (Word's own highlight has 16)
    if let Some(h) = r.highlight.as_deref().and_then(hex6) {
        let _ = write!(o, "<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"{h}\"/>");
    }
    if r.strike {
        o.push_str("<w:strike/>");
    }
    match r.effect {
        1 => o.push_str("<w:outline/>"),
        2 => o.push_str("<w:emboss/>"),
        3 => o.push_str("<w:imprint/>"),
        _ => {}
    }
    match r.caps {
        1 => o.push_str("<w:smallCaps/>"),
        2 => o.push_str("<w:caps/>"),
        _ => {}
    }
    // character spacing: Word has a fixed amount per character (twentieths of a point)
    let extra = r.kerning + tracked(r);
    let spacing = if extra.abs() >= 0.05 { (extra * 20.0).round() as i64 } else { 0 } + add;
    if spacing != 0 {
        let _ = write!(o, "<w:spacing w:val=\"{}\"/>", spacing.clamp(-31680, 31680));
    }
    if r.scale > 0.0 && (r.scale - 1.0).abs() > 0.005 {
        let _ = write!(o, "<w:w w:val=\"{}\"/>", ((r.scale * 100.0).round() as i64).clamp(1, 600));
    }
    if r.kern_from > 0.0 {
        let _ = write!(o, "<w:kern w:val=\"{}\"/>", ((r.kern_from * 2.0).round() as i64).clamp(1, 3276));
    }
    match r.script {
        1 => o.push_str("<w:vertAlign w:val=\"superscript\"/>"),
        2 => o.push_str("<w:vertAlign w:val=\"subscript\"/>"),
        _ => {}
    }
    // the language, for Word's spelling and hyphenation (Welsh text isn't hyphenated)
    let lang = match r.lang {
        0x452 => "cy-GB",
        0x809 => "en-GB",
        0x409 => "en-US",
        0x40c => "fr-FR",
        0xc0a | 0x40a => "es-ES",
        0x407 => "de-DE",
        0x415 => "pl-PL",
        0x418 => "ro-RO",
        0x422 => "uk-UA",
        0x816 => "pt-PT",
        0x410 => "it-IT",
        0x83c => "ga-IE",
        _ => "",
    };
    if !lang.is_empty() {
        let _ = write!(o, "<w:lang w:val=\"{lang}\"/>");
    }
    if r.effect == 4 {
        // (OpenPub's soft shadow: 0.055 of the size right and down, blurred by 0.08)
        let _ = write!(
            o,
            "<w14:shadow w14:blurRad=\"{}\" w14:dist=\"{}\" w14:dir=\"2700000\" w14:sx=\"100000\" w14:sy=\"100000\" w14:kx=\"0\" w14:ky=\"0\" w14:algn=\"tl\"><w14:srgbClr w14:val=\"000000\"><w14:alpha w14:val=\"55000\"/></w14:srgbClr></w14:shadow>",
            (r.size.clamp(0.0, 1000.0) * 0.08 * 12700.0).round() as i64,
            (r.size.clamp(0.0, 1000.0) * 0.0778 * 12700.0).round() as i64
        );
    }
    o.push_str(&w14_letters(r));
    o.push_str("</w:rPr>");
    o
}

/// Letter shapes (`Run::letters`) in Word's terms. Word joins nothing unless told to, and has
/// nothing for `swsh` and `salt`.
fn w14_letters(r: &Run) -> String {
    let set = crate::model::letters_of(r.letters.as_deref());
    let mut o = String::new();
    if set.is_empty() {
        return o;
    }
    let has = |k: &str| set.contains(&k);
    let joined = match (!has("-liga"), has("dlig"), has("hlig")) {
        (false, false, false) => "none",
        (false, true, false) => "discretional",
        (false, false, true) => "historical",
        (false, true, true) => "historicalDiscretional",
        (true, false, false) => "standardContextual",
        (true, true, false) => "standardContextualDiscretional",
        (true, false, true) => "standardContextualHistorical",
        (true, true, true) => "all",
    };
    let _ = write!(o, "<w14:ligatures w14:val=\"{joined}\"/>");
    if has("onum") || has("lnum") {
        let _ = write!(o, "<w14:numForm w14:val=\"{}\"/>", if has("onum") { "oldStyle" } else { "lining" });
    }
    if has("pnum") || has("tnum") {
        let _ = write!(o, "<w14:numSpacing w14:val=\"{}\"/>", if has("pnum") { "proportional" } else { "tabular" });
    }
    let sets: Vec<u32> = set.iter().filter_map(|k| k.strip_prefix("ss")).filter_map(|n| n.parse().ok()).collect();
    if !sets.is_empty() {
        o.push_str("<w14:stylisticSets>");
        for n in sets {
            let _ = write!(o, "<w14:styleSet w14:id=\"{n}\"/>");
        }
        o.push_str("</w14:stylisticSets>");
    }
    if !has("-calt") {
        o.push_str("<w14:cntxtAlts/>");
    }
    o
}

/// Puts the runs written since `ruby` was opened under their small text (Word's phonetic guide).
fn close_ruby(ruby: &mut Option<(usize, &Run)>, o: &mut String) {
    let Some((from, first)) = ruby.take() else { return };
    let Some(g) = &first.guide else { return };
    let base = o.split_off(from);
    if base.is_empty() {
        return;
    }
    let align = match g.align {
        1 => "distributeLetter",
        2 => "distributeSpace",
        4 => "left",
        5 => "right",
        _ => "center",
    };
    let half = |v: f64| ((v * 2.0).round() as i64).clamp(2, 3276);
    let small = Run {
        font: if g.font.is_empty() { first.font.clone() } else { g.font.clone() },
        size: g.size,
        color: g.color.clone().unwrap_or_else(|| first.color.clone()),
        lang: first.lang,
        ..Default::default()
    };
    let lang = if first.lang == 0x452 { "cy-GB" } else { "en-GB" };
    let _ = write!(
        o,
        "<w:r><w:ruby><w:rubyPr><w:rubyAlign w:val=\"{align}\"/><w:hps w:val=\"{}\"/><w:hpsRaise w:val=\"{}\"/><w:hpsBaseText w:val=\"{}\"/><w:lid w:val=\"{lang}\"/></w:rubyPr><w:rt><w:r>{}{}</w:r></w:rt><w:rubyBase>{base}</w:rubyBase></w:ruby></w:r>",
        half(g.size),
        half(g.raise + first.size),
        half(first.size),
        rpr(&small, false),
        text_xml(&g.text, &small.font)
    );
}

/// The children of a `<w:r>` for a piece of text: text, tabs, line breaks, symbols.
fn text_xml(text: &str, font: &str) -> String {
    let mut o = String::new();
    let symbol = is_symbol_font(font);
    let mut buf = String::new();
    let flush = |buf: &mut String, o: &mut String| {
        if !buf.is_empty() {
            let _ = write!(o, "<w:t xml:space=\"preserve\">{}</w:t>", esc(buf));
            buf.clear();
        }
    };
    for c in text.chars() {
        match c {
            '\t' => {
                flush(&mut buf, &mut o);
                o.push_str("<w:tab/>");
            }
            '\n' | '\u{b}' => {
                flush(&mut buf, &mut o);
                o.push_str("<w:br/>");
            }
            '\r' => {}
            c if symbol && (0x20..=0xff).contains(&(c as u32)) && c != ' ' => {
                flush(&mut buf, &mut o);
                let _ = write!(o, "<w:sym w:font=\"{}\" w:char=\"{:04X}\"/>", esc(font), 0xf000 + c as u32);
            }
            c => buf.push(c),
        }
    }
    flush(&mut buf, &mut o);
    o
}

/// One `<w:p>`. `piece` counts the parts a paragraph was split into around inline tables.
/// `num`: the Word list the paragraph's number comes from.
/// Word's own style for one of OpenPub's (`Para::style`): its id in styles.xml. The Word
/// styles carry no look of their own (the look is on the text): they make a heading a heading
/// in Word's navigation pane, table of contents and for a screen reader.
/// A style of the user's own (0.3.77) in Word: an id made from its name.
fn own_style_id(name: &str) -> String {
    let h = name.bytes().fold(0x811c_9dc5u32, |h, b| (h ^ b as u32).wrapping_mul(0x0100_0193));
    format!("OpenPub{h:08X}")
}
/// The styles of the user's own as Word style definitions, under their names. (A comma in a
/// name would mean two names to Word.) Like the others they carry no look of their own.
fn own_styles(doc: &Document) -> String {
    doc.styles
        .keys()
        .filter(|n| n.as_str() != "Body" && word_style(n).is_none())
        .map(|n| {
            format!(
                "<w:style w:type=\"paragraph\" w:customStyle=\"1\" w:styleId=\"{}\"><w:name w:val=\"{}\"/><w:basedOn w:val=\"Normal\"/><w:qFormat/></w:style>",
                own_style_id(n),
                esc(&n.replace([',', ';'], " "))
            )
        })
        .collect()
}
fn word_style(name: &str) -> Option<&'static str> {
    Some(match name {
        "Title" => "Title",
        "Heading" => "Heading1",
        "Subheading" => "Heading2",
        "Caption" => "Caption",
        _ => return None,
    })
}

fn para_xml(p: &Para, mark: Option<&Run>, runs: &str, piece: usize, hide: bool, num: Option<u32>, no_hyphen: bool) -> String {
    let mut o = String::from("<w:p><w:pPr>");
    if let Some(name) = p.style.as_deref().filter(|n| *n != "Body" && !n.is_empty()) {
        let id = word_style(name).map(str::to_string).unwrap_or_else(|| own_style_id(name));
        let _ = write!(o, "<w:pStyle w:val=\"{id}\"/>");
    }
    if let (Some(id), 0) = (num, piece) {
        let _ = write!(o, "<w:numPr><w:ilvl w:val=\"0\"/><w:numId w:val=\"{id}\"/></w:numPr>");
    }
    if !p.tabs.is_empty() {
        o.push_str("<w:tabs>");
        let mut tabs: Vec<_> = p.tabs.iter().collect();
        tabs.sort_by(|a, b| a.pos.partial_cmp(&b.pos).unwrap_or(std::cmp::Ordering::Equal));
        for t in tabs {
            let val = match t.align.as_str() {
                "center" => "center",
                "right" => "right",
                "decimal" => "decimal",
                _ => "left",
            };
            let _ = write!(o, "<w:tab w:val=\"{val}\"");
            match t.leader {
                Some('.') => o.push_str(" w:leader=\"dot\""),
                Some('-') => o.push_str(" w:leader=\"hyphen\""),
                Some('_') => o.push_str(" w:leader=\"underscore\""),
                Some('\u{b7}') => o.push_str(" w:leader=\"middleDot\""),
                _ => {}
            }
            let _ = write!(o, " w:pos=\"{}\"/>", tw(t.pos));
        }
        o.push_str("</w:tabs>");
    }
    if no_hyphen {
        o.push_str("<w:suppressAutoHyphens/>");
    }
    let before = if piece == 0 { p.before } else { 0.0 };
    let _ = write!(o, "<w:spacing w:before=\"{}\" w:after=\"{}\"", tw(before).max(0), tw(p.after).max(0));
    if p.spacing_exact {
        let _ = write!(o, " w:line=\"{}\" w:lineRule=\"exact\"/>", tw(p.spacing).max(1));
    } else {
        let _ = write!(o, " w:line=\"{}\" w:lineRule=\"auto\"/>", ((p.spacing * 240.0).round() as i64).max(1));
    }
    let _ = write!(o, "<w:ind w:left=\"{}\" w:right=\"{}\"", tw(p.left), tw(p.right));
    if p.first > 0.0 {
        let _ = write!(o, " w:firstLine=\"{}\"", tw(p.first));
    } else if p.first < 0.0 {
        let _ = write!(o, " w:hanging=\"{}\"", tw(-p.first));
    }
    o.push_str("/>");
    let jc = match p.align.as_str() {
        "center" => "center",
        "right" => "right",
        "justify" => "both",
        _ => "left",
    };
    let _ = write!(o, "<w:jc w:val=\"{jc}\"/>");
    if let Some(m) = mark {
        o.push_str(&rpr(m, hide));
    }
    o.push_str("</w:pPr>");
    o.push_str(runs);
    o.push_str("</w:p>");
    o
}

// ---- drawing ---------------------------------------------------------------------------------

/// Word draws a picture's border outside its frame, Publisher and OpenPub along the edge (or inside
/// it): the frame is made smaller by what would stick out, and the picture cropped by as much, so
/// that both come out where they are on the page (0.4.14).
fn inside_border(s: &Shape) -> Shape {
    let mut s = s.clone();
    let Some(l) = &s.line else { return s };
    let d = if l.inset && inset_shape(&s) { l.width } else { l.width / 2.0 };
    if !(d > 0.0 && s.w > 4.0 * d && s.h > 4.0 * d) {
        return s;
    }
    let c = s.crop.unwrap_or_default();
    let (x, y) = (d / s.w * (1.0 - c[0] - c[2]), d / s.h * (1.0 - c[1] - c[3]));
    s.crop = Some([c[0] + x, c[1] + y, c[2] + x, c[3] + y]);
    s.x += d;
    s.y += d;
    s.w -= 2.0 * d;
    s.h -= 2.0 * d;
    s
}

fn src_rect(crop: Option<&[f64; 4]>) -> String {
    match crop {
        Some(c) if c.iter().any(|v| v.abs() > 1e-6) => {
            let v = |x: f64| (x * 100000.0).round() as i64;
            format!("<a:srcRect l=\"{}\" t=\"{}\" r=\"{}\" b=\"{}\"/>", v(c[0]), v(c[1]), v(c[2]), v(c[3]))
        }
        _ => String::new(),
    }
}

/// Publisher keeps an inset outline inside the edge of closed shapes (rectangles, frames, rounded
/// rectangles, callouts...); lines and connectors have no inside. (Same rule as web/render.js.)
fn inset_shape(s: &Shape) -> bool {
    s.kind != "line" && !matches!(s.shape_type, 20 | 32..=40)
}

/// `<a:srgbClr>` with an opacity.
fn color_xml(c: &str, opacity: f64) -> String {
    if opacity < 1.0 {
        format!("<a:srgbClr val=\"{}\"><a:alpha val=\"{}\"/></a:srgbClr>", hex(c), (opacity.clamp(0.0, 1.0) * 100000.0).round() as i64)
    } else {
        format!("<a:srgbClr val=\"{}\"/>", hex(c))
    }
}

/// Distance and direction (DrawingML units) of a shadow offset.
fn shadow_offset(sh: &Shadow) -> Option<(i64, i64)> {
    let dist = sh.dx.hypot(sh.dy);
    // (none: a soft shadow all round shows, a hard one doesn't)
    if !dist.is_finite() || (dist <= 0.01 && !(sh.blur > 0.0)) {
        return None;
    }
    let dir = sh.dy.atan2(sh.dx).to_degrees().rem_euclid(360.0);
    Some((emu(dist), ((dir * 60000.0).round() as i64).rem_euclid(21_600_000)))
}

/// A shape's shadow, reflection and soft edges, as an effect list for `<*:spPr>`.
fn effects_xml(s: &Shape) -> String {
    let mut o = String::new();
    if let Some((g, rad)) = s.glow.as_ref().and_then(|g| glow_radius(g).map(|r| (g, r))) {
        let _ = write!(o, "<a:glow rad=\"{rad}\"><a:srgbClr val=\"{}\"><a:alpha val=\"{}\"/></a:srgbClr></a:glow>", hex(&g.color), (g.opacity.clamp(0.0, 1.0) * 100_000.0).round() as i64);
    }
    if let Some((sh, (dist, dir))) = s.shadow.as_ref().and_then(|sh| shadow_offset(sh).map(|d| (sh, d))) {
        let _ = write!(o, "<a:outerShdw blurRad=\"{}\" dist=\"{dist}\" dir=\"{dir}\" algn=\"tl\" rotWithShape=\"1\">{}</a:outerShdw>", (sh.blur.clamp(0.0, 200.0) * 12700.0).round() as i64, color_xml(&sh.color, sh.opacity));
    }
    if let Some(r) = &s.reflection {
        let _ = write!(o, "<a:reflection {} algn=\"bl\" rotWithShape=\"0\"/>", reflection_attrs(r, ""));
    }
    if let Some(r) = s.soft_edge.filter(|r| *r > 0.0 && r.is_finite()) {
        let _ = write!(o, "<a:softEdge rad=\"{}\"/>", (r.min(400.0) * 12700.0).round() as i64);
    }
    if o.is_empty() { o } else { format!("<a:effectLst>{o}</a:effectLst>") }
}

/// How far a glow reaches, in EMU, if it is one.
fn glow_radius(g: &Glow) -> Option<i64> {
    (g.size.is_finite() && g.size > 0.0 && g.opacity > 0.0).then(|| (g.size.min(400.0) * 12700.0).round() as i64)
}

/// A bevel (`Shape::bevel`): Word has the same twelve kinds.
fn bevel_xml(s: &Shape) -> String {
    let Some(b) = s.bevel.as_ref().filter(|b| BEVELS.contains(&b.kind.as_str()) && b.w > 0.0 && b.h > 0.0 && b.w.is_finite() && b.h.is_finite()) else { return String::new() };
    let len = |v: f64| (v.min(1000.0) * 12700.0).round() as i64;
    format!("<a:scene3d><a:camera prst=\"orthographicFront\"/><a:lightRig rig=\"threePt\" dir=\"t\"/></a:scene3d><a:sp3d><a:bevelT w=\"{}\" h=\"{}\" prst=\"{}\"/></a:sp3d>", len(b.w), len(b.h), b.kind)
}

/// A 3-D shape (`Shape::extrude`) in Word's own 3-D, which has Publisher's old settings by name.
fn solid_xml(s: &Shape) -> String {
    let Some((ex, v)) = s.extrude.as_ref().and_then(|e| e.view.as_ref().map(|v| (e, v))) else { return bevel_xml(s) };
    let sign = |a: f64| if a > 1e-3 { 1 } else if a < -1e-3 { -1 } else { 0 };
    let turned = v.rot_x.abs() > 0.01 || v.rot_y.abs() > 0.01;
    let place = match (sign(v.oy), sign(v.ox)) {
        (-1, -1) => "TopLeft",
        (-1, 0) => "Top",
        (-1, 1) => "TopRight",
        (0, -1) => "Left",
        (0, 1) => "Right",
        (1, -1) => "BottomLeft",
        (1, 0) => "Bottom",
        (1, 1) => "BottomRight",
        _ => "Front",
    };
    // (Publisher draws a parallel one flat, with only the light on it)
    let camera = if v.parallel { "legacyPerspectiveFront".to_string() } else { format!("legacyPerspective{place}") };
    let turned = turned && !v.parallel;
    let turn = |a: f64| ((a.rem_euclid(360.0) * 60000.0).round() as i64).rem_euclid(21_600_000);
    let rot = if turned { format!("<a:rot lat=\"{}\" lon=\"{}\" rev=\"0\"/>", turn(-v.rot_x), turn(v.rot_y)) } else { String::new() };
    let rig = if v.ambient < 0.105 { "legacyHarsh" } else if v.ambient < 0.245 { "legacyNormal" } else { "legacyFlat" };
    // (Word's names for these lights are a quarter turn on; it has none quite like Publisher's
    // from a corner, so those are the nearest: all measured on what Word draws)
    let dir = match (sign(v.key[1]), sign(v.key[0])) {
        (-1, 0) => "r",
        (1, _) => "l",
        (0, 1) | (-1, -1) => "b",
        _ => "t",
    };
    let material = if v.wire { "legacyWireframe" } else if v.metallic { "legacyMetal" } else { "legacyMatte" };
    let side = ex.color.as_deref().or(s.fill.as_ref().map(|f| f.color2.as_deref().filter(|_| ex.alt).unwrap_or(&f.color)));
    // (a picture's sides are black)
    let side = side.or(s.image.map(|_| "#000000")).or(s.line.as_ref().map(|l| l.color.as_str()));
    let side = side.map(|c| format!("<a:extrusionClr><a:srgbClr val=\"{}\"/></a:extrusionClr>", hex(c))).unwrap_or_default();
    format!(
        "<a:scene3d><a:camera prst=\"{camera}\">{rot}</a:camera><a:lightRig rig=\"{rig}3\" dir=\"{dir}\"/></a:scene3d><a:sp3d extrusionH=\"{}\" prstMaterial=\"{material}\">{side}</a:sp3d>",
        if v.parallel { 0 } else { emu(v.depth.clamp(0.0, 2000.0)) }
    )
}

/// The numbers of a reflection, for DrawingML (`ns` "") and for Word's text effects ("w14:").
fn reflection_attrs(r: &Reflection, ns: &str) -> String {
    let part = |v: f64| (v.clamp(0.0, 1.0) * 100000.0).round() as i64;
    let len = |v: f64, most: f64| (v.clamp(0.0, most) * 12700.0).round() as i64;
    format!(
        "{ns}blurRad=\"{}\" {ns}stA=\"{}\" {ns}stPos=\"0\" {ns}endA=\"300\" {ns}endPos=\"{}\" {ns}dist=\"{}\" {ns}dir=\"5400000\" {ns}fadeDir=\"5400000\" {ns}sx=\"100000\" {ns}sy=\"-100000\" {ns}kx=\"0\" {ns}ky=\"0\"",
        len(r.blur, 100.0), part(r.opacity), part(r.size), len(r.distance, 1000.0)
    )
}

/// Word 2010 text effects for WordArt letters: the shape's shadow, outline and fill.
fn w14_effects(fill: Option<&Fill>, line: Option<&Line>, shadow: Option<&Shadow>, reflection: Option<&Reflection>, glow: Option<&Glow>) -> String {
    let clr = |c: &str, opacity: f64| {
        if opacity < 1.0 {
            format!("<w14:srgbClr w14:val=\"{}\"><w14:alpha w14:val=\"{}\"/></w14:srgbClr>", hex(c), (opacity.clamp(0.0, 1.0) * 100000.0).round() as i64)
        } else {
            format!("<w14:srgbClr w14:val=\"{}\"/>", hex(c))
        }
    };
    let mut o = String::new();
    if let Some((g, rad)) = glow.and_then(|g| glow_radius(g).map(|r| (g, r))) {
        let _ = write!(o, "<w14:glow w14:rad=\"{rad}\">{}</w14:glow>", clr(&g.color, g.opacity));
    }
    if let Some((sh, (dist, dir))) = shadow.and_then(|sh| shadow_offset(sh).map(|d| (sh, d))) {
        let _ = write!(
            o,
            "<w14:shadow w14:blurRad=\"{}\" w14:dist=\"{dist}\" w14:dir=\"{dir}\" w14:sx=\"100000\" w14:sy=\"100000\" w14:kx=\"0\" w14:ky=\"0\" w14:algn=\"tl\">{}</w14:shadow>",
            (sh.blur.clamp(0.0, 200.0) * 12700.0).round() as i64,
            clr(&sh.color, sh.opacity)
        );
    }
    if let Some(r) = reflection {
        let _ = write!(o, "<w14:reflection {} w14:algn=\"bl\"/>", reflection_attrs(r, "w14:"));
    }
    if let Some(l) = line {
        let dash = match l.dash {
            0 => "solid",
            2 | 5 => "sysDot",
            _ => "sysDash",
        };
        let _ = write!(
            o,
            "<w14:textOutline w14:w=\"{}\" w14:cap=\"flat\" w14:cmpd=\"sng\" w14:algn=\"ctr\"><w14:solidFill>{}</w14:solidFill><w14:prstDash w14:val=\"{dash}\"/><w14:round/></w14:textOutline>",
            emu(l.width).max(0),
            clr(&l.color, 1.0)
        );
    }
    match fill {
        Some(f) => match &f.color2 {
            Some(_) if f.image.is_none() => {
                let ang = (f.angle - 90.0).rem_euclid(360.0);
                let gs: String = grad_stops(f).iter().map(|(c, at)| format!("<w14:gs w14:pos=\"{}\">{}</w14:gs>", (at * 100000.0).round() as i64, clr(c, f.opacity))).collect();
                let _ = write!(o, "<w14:textFill><w14:gradFill><w14:gsLst>{gs}</w14:gsLst><w14:lin w14:ang=\"{}\" w14:scaled=\"0\"/></w14:gradFill></w14:textFill>", (ang * 60000.0).round() as i64);
            }
            _ => {
                let _ = write!(o, "<w14:textFill><w14:solidFill>{}</w14:solidFill></w14:textFill>", clr(&f.color, f.opacity));
            }
        },
        None if line.is_some() => o.push_str("<w14:textFill><w14:noFill/></w14:textFill>"),
        None => {}
    }
    o
}

/// Word's text warp for a WordArt shape type (Escher 136-175).
fn wordart_warp(t: u16) -> Option<&'static str> {
    Some(match t {
        136 => "textPlain",
        137 => "textStop",
        138 => "textTriangle",
        139 => "textTriangleInverted",
        140 => "textChevron",
        141 => "textChevronInverted",
        142 => "textRingInside",
        143 => "textRingOutside",
        144 => "textArchUp",
        145 => "textArchDown",
        146 => "textCircle",
        147 => "textButton",
        148 => "textArchUpPour",
        149 => "textArchDownPour",
        150 => "textCirclePour",
        151 => "textButtonPour",
        152 => "textCurveUp",
        153 => "textCurveDown",
        154 => "textCascadeUp",
        155 => "textCascadeDown",
        156 => "textWave1",
        157 => "textWave2",
        158 => "textDoubleWave1",
        159 => "textWave4",
        160 => "textInflate",
        161 => "textDeflate",
        162 => "textInflateBottom",
        163 => "textDeflateBottom",
        164 => "textInflateTop",
        165 => "textDeflateTop",
        166 => "textDeflateInflate",
        167 => "textDeflateInflateDeflate",
        168 => "textFadeRight",
        169 => "textFadeLeft",
        170 => "textFadeUp",
        171 => "textFadeDown",
        172 => "textSlantUp",
        173 => "textSlantDown",
        174 => "textCanUp",
        175 => "textCanDown",
        _ => return None,
    })
}

/// `<a:ln>`. `inset_ok`: the shape is one whose outline Publisher may draw inside its edge.
fn ln_xml(l: Option<&Line>, inset_ok: bool) -> String {
    let Some(l) = l else { return "<a:ln><a:noFill/></a:ln>".into() };
    let mut o = format!("<a:ln w=\"{}\"", emu(l.width).max(0));
    let cmpd = match l.compound {
        1 => "dbl",
        2 => "thickThin",
        3 => "thinThick",
        4 => "tri",
        _ => "",
    };
    if !cmpd.is_empty() {
        let _ = write!(o, " cmpd=\"{cmpd}\"");
    }
    if l.inset && inset_ok {
        o.push_str(" algn=\"in\"");
    }
    if l.round {
        o.push_str(" cap=\"rnd\"");
    }
    let _ = write!(o, "><a:solidFill><a:srgbClr val=\"{}\"/></a:solidFill>", hex(&l.color));
    let dash = match l.dash {
        1 => "sysDash",
        2 => "sysDot",
        3 => "sysDashDot",
        4 => "sysDashDotDot",
        5 => "dot",
        6 => "dash",
        7 => "lgDash",
        8 => "dashDot",
        9 => "lgDashDot",
        10 => "lgDashDotDot",
        _ => "",
    };
    if !dash.is_empty() {
        let _ = write!(o, "<a:prstDash val=\"{dash}\"/>");
    }
    o.push_str("<a:miter lim=\"800000\"/>");
    let arrow = |n: u32| match n {
        2 => "stealth",
        3 => "diamond",
        4 => "oval",
        5 => "arrow",
        _ => "triangle",
    };
    let size = |n: u32| match n {
        0 => "sm",
        2 => "lg",
        _ => "med",
    };
    if l.start_arrow != 0 {
        let _ = write!(o, "<a:headEnd type=\"{}\" w=\"{}\" len=\"{}\"/>", arrow(l.start_arrow), size(l.start_arrow_w), size(l.start_arrow_l));
    }
    if l.end_arrow != 0 {
        let _ = write!(o, "<a:tailEnd type=\"{}\" w=\"{}\" len=\"{}\"/>", arrow(l.end_arrow), size(l.end_arrow_w), size(l.end_arrow_l));
    }
    o.push_str("</a:ln>");
    o
}

/// Outline of an autoshape: a preset where there is a good match, the freeform path when the
/// shape has one, a rectangle otherwise.
fn geometry(s: &Shape) -> String {
    if let Some(p) = &s.path {
        if let Some(g) = cust_geom(p) {
            return g;
        }
    }
    // Escher (VML) adjust values are in a 21600 x 21600 box; DrawingML's are fractions x 100000,
    // many of them of the shorter side
    let adj = |i: usize, d: f64| s.adjust.get(i).copied().flatten().map(|v| v as f64).unwrap_or(d);
    let (w, h) = (s.w.max(0.01), s.h.max(0.01));
    let ss = w.min(h);
    const K: f64 = 100000.0 / 21600.0;
    let gd = |name: &str, v: f64| format!("<a:gd name=\"{name}\" fmla=\"val {}\"/>", v.round() as i64);
    let one = |v: f64| gd("adj", v);
    let two = |a: f64, b: f64| gd("adj1", a) + &gd("adj2", b);
    let three = |a: f64, b: f64, c: f64| gd("adj1", a) + &gd("adj2", b) + &gd("adj3", c);
    // shaft thickness and head length of the block arrows
    let shaft = |v: f64| ((1.0 - 2.0 * v / 21600.0) * 100000.0).clamp(0.0, 100000.0);
    // the point of a speech bubble, relative to the centre
    let tip = |dx: f64, dy: f64| ((adj(0, dx) / 21600.0 - 0.5) * 100000.0, (adj(1, dy) / 21600.0 - 0.5) * 100000.0);
    let (prst, av): (&str, String) = match s.shape_type {
        2 => ("roundRect", one((adj(0, 3600.0) * K).clamp(0.0, 50000.0))),
        3 => ("ellipse", String::new()),
        4 => ("diamond", String::new()),
        5 => ("triangle", one((adj(0, 10800.0) * K).clamp(0.0, 100000.0))),
        6 => ("rtTriangle", String::new()),
        7 => ("parallelogram", one(adj(0, 5400.0) * K * w / ss)),
        8 => {
            // Office's trapezoid is wide at the top (DrawingML's is narrow there)
            let x = (adj(0, 5400.0) / 21600.0 * w).clamp(0.0, w / 2.0);
            return poly(w, h, &[(0.0, 0.0), (w, 0.0), (w - x, h), (x, h)]);
        }
        9 => ("hexagon", gd("adj", adj(0, 5400.0) * K * w / ss) + &gd("vf", 115470.0)),
        10 => ("octagon", one(adj(0, 6326.0) * K)),
        11 => ("plus", one(adj(0, 5400.0) * K)),
        12 => ("star5", String::new()),
        13 | 14 => ("rightArrow", two(shaft(adj(1, 5400.0)), ((21600.0 - adj(0, 16200.0)) * K * w / ss).max(0.0))),
        15 => ("homePlate", one((21600.0 - adj(0, 16200.0)) * K * w / ss)),
        16 => ("cube", one(adj(0, 5400.0) * K)),
        // (a balloon: its point is where a speech bubble's is by default)
        17 => ("wedgeRoundRectCallout", three(-43750.0, 70000.0, 16667.0)),
        19 => {
            // a quarter of an ellipse centred on the bottom left corner, filled like a pie
            let (pw, ph) = (emu(w).max(1), emu(h).max(1));
            return format!(
                "<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l=\"0\" t=\"0\" r=\"r\" b=\"b\"/><a:pathLst><a:path w=\"{pw}\" h=\"{ph}\" stroke=\"0\"><a:moveTo><a:pt x=\"0\" y=\"{ph}\"/></a:moveTo><a:lnTo><a:pt x=\"0\" y=\"0\"/></a:lnTo><a:arcTo wR=\"{pw}\" hR=\"{ph}\" stAng=\"16200000\" swAng=\"5400000\"/><a:close/></a:path><a:path w=\"{pw}\" h=\"{ph}\" fill=\"none\"><a:moveTo><a:pt x=\"0\" y=\"0\"/></a:moveTo><a:arcTo wR=\"{pw}\" hR=\"{ph}\" stAng=\"16200000\" swAng=\"5400000\"/></a:path></a:pathLst></a:custGeom>"
            );
        }
        20 => ("line", String::new()),
        21 => ("plaque", one(adj(0, 3600.0) * K)),
        22 => ("can", one(adj(0, 5400.0) * K * h / ss)),
        23 => ("donut", one(adj(0, 5400.0) * K)),
        32 => ("straightConnector1", String::new()),
        33 => ("bentConnector2", String::new()),
        34 => ("bentConnector3", gd("adj1", adj(0, 10800.0) * K)),
        35 => ("bentConnector4", two(adj(0, 10800.0) * K, adj(1, 10800.0) * K)),
        36 => ("bentConnector5", three(adj(0, 10800.0) * K, adj(1, 10800.0) * K, adj(2, 10800.0) * K)),
        37 => ("curvedConnector2", String::new()),
        38 => ("curvedConnector3", gd("adj1", adj(0, 10800.0) * K)),
        39 => ("curvedConnector4", two(adj(0, 10800.0) * K, adj(1, 10800.0) * K)),
        40 => ("curvedConnector5", three(adj(0, 10800.0) * K, adj(1, 10800.0) * K, adj(2, 10800.0) * K)),
        t @ (41..=52 | 178..=181) => {
            // line callouts: Escher keeps the line's points as (x, y) from the far end,
            // DrawingML as (y, x) from the box
            let (name, defaults): (&str, &[f64]) = match t {
                41 => ("callout1", &[-8280.0, 24300.0, -1800.0, 4050.0]),
                42 => ("callout2", &[-10080.0, 24300.0, -3600.0, 4050.0, -1800.0, 4050.0]),
                43 => ("callout3", &[23400.0, 24400.0, 25200.0, 21600.0, 25200.0, 4050.0, 23400.0, 4050.0]),
                44 => ("accentCallout1", &[-8280.0, 24300.0, -1800.0, 4050.0]),
                45 => ("accentCallout2", &[-10080.0, 24300.0, -3600.0, 4050.0, -1800.0, 4050.0]),
                46 => ("accentCallout3", &[23400.0, 24400.0, 25200.0, 21600.0, 25200.0, 4050.0, 23400.0, 4050.0]),
                47 => ("borderCallout1", &[-8280.0, 24300.0, -1800.0, 4050.0]),
                48 => ("borderCallout2", &[-10080.0, 24300.0, -3600.0, 4050.0, -1800.0, 4050.0]),
                49 => ("borderCallout3", &[23400.0, 24400.0, 25200.0, 21600.0, 25200.0, 4050.0, 23400.0, 4050.0]),
                50 => ("accentBorderCallout1", &[-8280.0, 24300.0, -1800.0, 4050.0]),
                51 => ("accentBorderCallout2", &[-10080.0, 24300.0, -3600.0, 4050.0, -1800.0, 4050.0]),
                52 => ("accentBorderCallout3", &[23400.0, 24400.0, 25200.0, 21600.0, 25200.0, 4050.0, 23400.0, 4050.0]),
                178 => ("callout1", &[-1800.0, 24300.0, -1800.0, 4050.0]),
                179 => ("accentCallout1", &[-1800.0, 24300.0, -1800.0, 4050.0]),
                180 => ("borderCallout1", &[-1800.0, 24300.0, -1800.0, 4050.0]),
                _ => ("accentBorderCallout1", &[-1800.0, 24300.0, -1800.0, 4050.0]),
            };
            let n = defaults.len() / 2;
            let mut av = String::new();
            for k in 0..n {
                let p = n - 1 - k;
                let (x, y) = (adj(2 * p, defaults[2 * p]), adj(2 * p + 1, defaults[2 * p + 1]));
                av.push_str(&gd(&format!("adj{}", 2 * k + 1), y * K));
                av.push_str(&gd(&format!("adj{}", 2 * k + 2), x * K));
            }
            (name, av)
        }
        53 => ("ribbon", two(adj(1, 2700.0) * K, (21600.0 - 2.0 * adj(0, 5400.0)) * K)),
        54 => ("ribbon2", two((21600.0 - adj(1, 18900.0)) * K, (21600.0 - 2.0 * adj(0, 5400.0)) * K)),
        55 => ("chevron", one((21600.0 - adj(0, 16200.0)) * K * w / ss)),
        56 => ("pentagon", String::new()),
        57 => ("noSmoking", one(adj(0, 2700.0) * K)),
        58 => ("star8", one(50000.0 - adj(0, 2538.0) * K)),
        59 => ("star16", one(50000.0 - adj(0, 2700.0) * K)),
        60 => ("star32", one(50000.0 - adj(0, 2700.0) * K)),
        61 => {
            let (a, b) = tip(1350.0, 25920.0);
            ("wedgeRectCallout", two(a, b))
        }
        62 => {
            let (a, b) = tip(1350.0, 25920.0);
            ("wedgeRoundRectCallout", three(a, b, 16667.0))
        }
        63 => {
            let (a, b) = tip(1350.0, 25920.0);
            ("wedgeEllipseCallout", two(a, b))
        }
        64 => ("wave", two(adj(0, 2809.0) * K, (adj(1, 10800.0) - 10800.0) * K)),
        65 => ("foldedCorner", one((21600.0 - adj(0, 18900.0)) * K)),
        66 => ("leftArrow", two(shaft(adj(1, 5400.0)), adj(0, 5400.0) * K * w / ss)),
        67 => ("downArrow", two(shaft(adj(1, 5400.0)), (21600.0 - adj(0, 16200.0)) * K * h / ss)),
        68 => ("upArrow", two(shaft(adj(1, 5400.0)), adj(0, 5400.0) * K * h / ss)),
        69 => ("leftRightArrow", two(shaft(adj(1, 5400.0)), adj(0, 4320.0) * K * w / ss)),
        70 => ("upDownArrow", two(shaft(adj(0, 5400.0)), adj(1, 4320.0) * K * h / ss)),
        71 => ("irregularSeal1", String::new()),
        72 => ("irregularSeal2", String::new()),
        73 => ("lightningBolt", String::new()),
        74 => ("heart", String::new()),
        76 => ("quadArrow", String::new()),
        77 => ("leftArrowCallout", String::new()),
        78 => ("rightArrowCallout", String::new()),
        79 => ("upArrowCallout", String::new()),
        80 => ("downArrowCallout", String::new()),
        81 => ("leftRightArrowCallout", String::new()),
        82 => ("upDownArrowCallout", String::new()),
        83 => ("quadArrowCallout", String::new()),
        84 => ("bevel", one(adj(0, 2700.0) * K)),
        85 => ("leftBracket", one(adj(0, 1800.0) * K * h / ss)),
        86 => ("rightBracket", one(adj(0, 1800.0) * K * h / ss)),
        87 => ("leftBrace", two(adj(0, 1800.0) * K * h / ss, adj(1, 10800.0) * K)),
        88 => ("rightBrace", two(adj(0, 1800.0) * K * h / ss, adj(1, 10800.0) * K)),
        89 => ("leftUpArrow", String::new()),
        90 => ("bentUpArrow", String::new()),
        91 => ("bentArrow", String::new()),
        92 => ("star24", one(50000.0 - adj(0, 2700.0) * K)),
        93 => ("stripedRightArrow", two(shaft(adj(1, 5400.0)), ((21600.0 - adj(0, 16200.0)) * K * w / ss).max(0.0))),
        94 => ("notchedRightArrow", two(shaft(adj(1, 5400.0)), ((21600.0 - adj(0, 16200.0)) * K * w / ss).max(0.0))),
        95 => ("blockArc", String::new()),
        96 => ("smileyFace", one((adj(0, 17520.0) - 16515.0) * 4653.0 / 1005.0)),
        97 => ("verticalScroll", one(adj(0, 2700.0) * K)),
        98 => ("horizontalScroll", one(adj(0, 2700.0) * K)),
        99 | 100 => ("circularArrow", String::new()),
        101 => ("uturnArrow", String::new()),
        102 => ("curvedRightArrow", String::new()),
        103 => ("curvedLeftArrow", String::new()),
        104 => ("curvedUpArrow", String::new()),
        105 => ("curvedDownArrow", String::new()),
        106 => {
            let (a, b) = tip(1350.0, 25920.0);
            ("cloudCallout", two(a, b))
        }
        107 => ("ellipseRibbon", String::new()),
        108 => ("ellipseRibbon2", String::new()),
        109 => ("flowChartProcess", String::new()),
        110 => ("flowChartDecision", String::new()),
        111 => ("flowChartInputOutput", String::new()),
        112 => ("flowChartPredefinedProcess", String::new()),
        113 => ("flowChartInternalStorage", String::new()),
        114 => ("flowChartDocument", String::new()),
        115 => ("flowChartMultidocument", String::new()),
        116 => ("flowChartTerminator", String::new()),
        117 => ("flowChartPreparation", String::new()),
        118 => ("flowChartManualInput", String::new()),
        119 => ("flowChartManualOperation", String::new()),
        120 => ("flowChartConnector", String::new()),
        121 => ("flowChartPunchedCard", String::new()),
        122 => ("flowChartPunchedTape", String::new()),
        123 => ("flowChartSummingJunction", String::new()),
        124 => ("flowChartOr", String::new()),
        125 => ("flowChartCollate", String::new()),
        126 => ("flowChartSort", String::new()),
        127 => ("flowChartExtract", String::new()),
        128 => ("flowChartMerge", String::new()),
        129 => ("flowChartOfflineStorage", String::new()),
        130 => ("flowChartOnlineStorage", String::new()),
        131 => ("flowChartMagneticTape", String::new()),
        132 => ("flowChartMagneticDisk", String::new()),
        133 => ("flowChartMagneticDrum", String::new()),
        134 => ("flowChartDisplay", String::new()),
        135 => ("flowChartDelay", String::new()),
        176 => ("flowChartAlternateProcess", String::new()),
        177 => ("flowChartOffpageConnector", String::new()),
        182 => ("leftRightUpArrow", String::new()),
        183 => ("sun", one(adj(0, 5400.0) * K)),
        184 => ("moon", one(adj(0, 10800.0) * K)),
        185 => ("bracketPair", one(adj(0, 3600.0) * K)),
        186 => ("bracePair", one(adj(0, 1800.0) * K)),
        187 => ("star4", one(50000.0 - adj(0, 8100.0) * K)),
        188 => ("doubleWave", two(adj(0, 1404.0) * K, (adj(1, 10800.0) - 10800.0) * K)),
        189 => ("actionButtonBlank", String::new()),
        190 => ("actionButtonHome", String::new()),
        191 => ("actionButtonHelp", String::new()),
        192 => ("actionButtonInformation", String::new()),
        193 => ("actionButtonForwardNext", String::new()),
        194 => ("actionButtonBackPrevious", String::new()),
        195 => ("actionButtonEnd", String::new()),
        196 => ("actionButtonBeginning", String::new()),
        197 => ("actionButtonReturn", String::new()),
        198 => ("actionButtonDocument", String::new()),
        199 => ("actionButtonSound", String::new()),
        200 => ("actionButtonMovie", String::new()),
        _ => ("rect", String::new()),
    };
    if av.is_empty() {
        format!("<a:prstGeom prst=\"{prst}\"><a:avLst/></a:prstGeom>")
    } else {
        format!("<a:prstGeom prst=\"{prst}\"><a:avLst>{av}</a:avLst></a:prstGeom>")
    }
}

/// A closed polygon (points in points within a `w` x `h` box) as a custom geometry.
fn poly(w: f64, h: f64, pts: &[(f64, f64)]) -> String {
    let mut o = format!(
        "<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l=\"0\" t=\"0\" r=\"r\" b=\"b\"/><a:pathLst><a:path w=\"{}\" h=\"{}\">",
        emu(w).max(1),
        emu(h).max(1)
    );
    for (i, (x, y)) in pts.iter().enumerate() {
        let tag = if i == 0 { "moveTo" } else { "lnTo" };
        let _ = write!(o, "<a:{tag}><a:pt x=\"{}\" y=\"{}\"/></a:{tag}>", emu(*x), emu(*y));
    }
    o.push_str("<a:close/></a:path></a:pathLst></a:custGeom>");
    o
}

/// A gradient's colours and positions (0-1): its own list, or its two colours.
fn grad_stops(f: &Fill) -> Vec<(String, f64)> {
    let stops = if f.stops.len() > 2 { f.stops.clone() } else { vec![(f.color.clone(), 0.0), (f.color2.clone().unwrap_or_else(|| f.color.clone()), 1.0)] };
    if f.blend.as_deref() != Some("soft") {
        return stops;
    }
    // (a soft blend as a run of even ones: 0.4.2)
    let mut out = vec![stops[0].clone()];
    for p in stops.windows(2) {
        for i in 1..6 {
            let t = i as f64 / 6.0;
            if let Some(c) = crate::model::mix_light(&p[0].0, &p[1].0, crate::model::blend_ease(t)) {
                out.push((c, p[0].1 + (p[1].1 - p[0].1) * t));
            }
        }
        out.push(p[1].clone());
    }
    out
}

/// Converts an SVG path (absolute M, L, H, V, C, Q, Z commands) to a DrawingML custom geometry.
fn cust_geom(p: &crate::model::Path) -> Option<String> {
    let geo = &p.geo;
    let (gw, gh) = (geo[2] - geo[0], geo[3] - geo[1]);
    if !(gw > 0.0 && gh > 0.0) {
        return None;
    }
    // path coordinates scaled to a 0..1,000,000 box
    let k = 1_000_000.0 / gw.max(gh);
    let size = format!("w=\"{}\" h=\"{}\"", (gw * k).round() as i64, (gh * k).round() as i64);
    // (each piece by itself: Word leaves what two outlines of one path both cover empty, 0.4.13)
    let pieces: Option<String> = p
        .parts
        .iter()
        .map(|q| {
            let fill = match q.shade {
                _ if !q.fill => " fill=\"none\"",
                s if s <= -0.3 => " fill=\"darken\"",
                s if s < 0.0 => " fill=\"darkenLess\"",
                s if s >= 0.3 => " fill=\"lighten\"",
                s if s > 0.0 => " fill=\"lightenLess\"",
                _ => "",
            };
            let stroke = if q.stroke { "" } else { " stroke=\"0\"" };
            path_xml(&q.d, geo, k).map(|x| format!("<a:path {size}{fill}{stroke}>{x}</a:path>"))
        })
        .collect();
    let paths = match pieces.filter(|x| !x.is_empty()) {
        Some(x) => x,
        None => format!("<a:path {size}>{}</a:path>", path_xml(&p.d, geo, k)?),
    };
    // where the words go: the shape's own place for them
    let (guides, rect) = match p.text {
        Some([l, t, r, b]) if [l, t, r, b].iter().all(|v| v.is_finite()) && r > l && b > t => {
            let gd = |name: &str, of: &str, v: f64, all: f64| format!("<a:gd name=\"{name}\" fmla=\"*/ {of} {} 100000\"/>", (v / all * 100_000.0).round() as i64);
            (gd("tl", "w", l - geo[0], gw) + &gd("tt", "h", t - geo[1], gh) + &gd("tr", "w", r - geo[0], gw) + &gd("tb", "h", b - geo[1], gh), "l=\"tl\" t=\"tt\" r=\"tr\" b=\"tb\"")
        }
        _ => (String::new(), "l=\"0\" t=\"0\" r=\"r\" b=\"b\""),
    };
    let guides = if guides.is_empty() { "<a:gdLst/>".to_string() } else { format!("<a:gdLst>{guides}</a:gdLst>") };
    Some(format!("<a:custGeom><a:avLst/>{guides}<a:ahLst/><a:cxnLst/><a:rect {rect}/><a:pathLst>{paths}</a:pathLst></a:custGeom>"))
}

/// The commands of an SVG path as DrawingML's, `k` times as big, from the top left of `geo`.
fn path_xml(d: &str, geo: &[f64; 4], k: f64) -> Option<String> {
    let px = |x: f64| ((x - geo[0]) * k).round() as i64;
    let py = |y: f64| ((y - geo[1]) * k).round() as i64;
    let pt = |x: f64, y: f64| format!("<a:pt x=\"{}\" y=\"{}\"/>", px(x), py(y));

    // tokenise
    let mut toks: Vec<(char, Vec<f64>)> = Vec::new();
    let mut num = String::new();
    let push_num = |num: &mut String, toks: &mut Vec<(char, Vec<f64>)>| -> Option<()> {
        if !num.is_empty() {
            let v: f64 = num.parse().ok()?;
            toks.last_mut()?.1.push(v);
            num.clear();
        }
        Some(())
    };
    for c in d.chars() {
        match c {
            'M' | 'L' | 'H' | 'V' | 'C' | 'Q' | 'Z' | 'z' => {
                push_num(&mut num, &mut toks)?;
                toks.push((c.to_ascii_uppercase(), Vec::new()));
            }
            '-' if !num.is_empty() && !num.ends_with('e') && !num.ends_with('E') => {
                push_num(&mut num, &mut toks)?;
                num.push(c);
            }
            '0'..='9' | '.' | '-' | '+' | 'e' | 'E' => num.push(c),
            ' ' | ',' | '\n' | '\t' | '\r' => push_num(&mut num, &mut toks)?,
            _ => return None,
        }
    }
    push_num(&mut num, &mut toks)?;

    let mut o = String::new();
    let (mut cx, mut cy) = (0.0, 0.0);
    let mut open = false;
    for (cmd, a) in &toks {
        match cmd {
            'M' | 'L' => {
                if a.len() < 2 || a.len() % 2 != 0 {
                    return None;
                }
                for (i, xy) in a.chunks(2).enumerate() {
                    if *cmd == 'M' && i == 0 {
                        let _ = write!(o, "<a:moveTo>{}</a:moveTo>", pt(xy[0], xy[1]));
                        open = true;
                    } else {
                        if !open {
                            return None;
                        }
                        let _ = write!(o, "<a:lnTo>{}</a:lnTo>", pt(xy[0], xy[1]));
                    }
                    cx = xy[0];
                    cy = xy[1];
                }
            }
            'H' | 'V' => {
                if !open {
                    return None;
                }
                for v in a {
                    if *cmd == 'H' {
                        cx = *v;
                    } else {
                        cy = *v;
                    }
                    let _ = write!(o, "<a:lnTo>{}</a:lnTo>", pt(cx, cy));
                }
            }
            'C' => {
                if !open || a.is_empty() || a.len() % 6 != 0 {
                    return None;
                }
                for v in a.chunks(6) {
                    let _ = write!(o, "<a:cubicBezTo>{}{}{}</a:cubicBezTo>", pt(v[0], v[1]), pt(v[2], v[3]), pt(v[4], v[5]));
                    cx = v[4];
                    cy = v[5];
                }
            }
            'Q' => {
                if !open || a.is_empty() || a.len() % 4 != 0 {
                    return None;
                }
                for v in a.chunks(4) {
                    let _ = write!(o, "<a:quadBezTo>{}{}</a:quadBezTo>", pt(v[0], v[1]), pt(v[2], v[3]));
                    cx = v[2];
                    cy = v[3];
                }
            }
            'Z' => {
                if open {
                    o.push_str("<a:close/>");
                }
            }
            _ => return None,
        }
    }
    (!o.is_empty()).then_some(o)
}

#[cfg(test)]
mod tests {
    use super::{alpha_xml, exact_spacing, export_docx, has_exact, hex6, inside_border, lum_percent, name_merge_fields, no_page_number, over_white, rpr, rpr_raised, rpr_spaced, web_link};
    use crate::model::{AsPicture, Document, ExactText, Image, Line, Page, Para, Run, Shape, TextBody, VisLine, VisPiece};
    use std::io::Read as _;

    fn part(path: &std::path::Path, name: &str) -> Option<String> {
        let mut zip = zip::ZipArchive::new(std::fs::File::open(path).ok()?).ok()?;
        let mut s = String::new();
        zip.by_name(name).ok()?.read_to_string(&mut s).ok()?;
        Some(s)
    }

    #[test]
    fn a_hidden_first_number_goes_from_groups_too() {
        let number = || Run { text: "#".into(), field: Some("page".into()), ..Default::default() };
        let mut inner = text_box("Calibri", "Page ");
        inner.text.as_mut().unwrap().paras[0].runs.push(number());
        let mut group = Shape { kind: "group".into(), children: vec![inner], ..Default::default() };
        no_page_number(&mut group);
        let runs = &group.children[0].text.as_ref().unwrap().paras[0].runs;
        assert!(runs.iter().all(|r| r.field.is_none()));
        assert_eq!(runs.iter().map(|r| r.text.as_str()).collect::<String>(), "Page ");
    }

    fn text_box(font: &str, words: &str) -> Shape {
        let run = Run { text: words.into(), font: font.into(), size: 12.0, color: "#000000".into(), ..Default::default() };
        let para = Para { align: "left".into(), spacing: 1.0, runs: vec![run], ..Default::default() };
        Shape { kind: "text".into(), shape_type: 202, x: 50.0, y: 50.0, w: 200.0, h: 60.0, text: Some(TextBody { margins: [2.88; 4], valign: "top".into(), columns: 1, paras: vec![para], ..Default::default() }), ..Default::default() }
    }

    /// Words on their side in a cell (0.4.20) keep their direction in Word, before the alignment
    /// (the order Word asks for); a cell that isn't turned says nothing about it.
    #[test]
    fn turned_cells_go_to_word() {
        use crate::model::{Cell, Table};
        let dir = std::env::temp_dir().join(format!("opub-side-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let cell = |c: u32, rotate: f64| {
            let paras = text_box("Calibri", "Monday").text.unwrap().paras;
            Cell { c0: c, c1: c, margins: [2.88; 4], valign: "middle".into(), rotate, paras, ..Default::default() }
        };
        let table = Table { cols: vec![40.0; 3], rows: vec![90.0], cells: vec![cell(0, 0.0), cell(1, 90.0), cell(2, 270.0)], ..Default::default() };
        let shape = Shape { kind: "table".into(), x: 50.0, y: 50.0, w: 120.0, h: 90.0, table: Some(table), ..Default::default() };
        let doc = Document { width: 595.0, height: 842.0, pages: vec![Page { shapes: vec![shape], ..Default::default() }], ..Default::default() };
        let path = dir.join("a.docx");
        export_docx(&doc, &path).unwrap();
        let xml = part(&path, "word/document.xml").unwrap();
        let cells: Vec<&str> = xml.split("<w:tc>").skip(1).collect();
        assert_eq!(cells.len(), 3);
        assert!(!cells[0].contains("textDirection"));
        assert!(cells[1].contains("</w:tcMar><w:textDirection w:val=\"tbRl\"/><w:vAlign w:val=\"center\"/>"));
        assert!(cells[2].contains("</w:tcMar><w:textDirection w:val=\"btLr\"/><w:vAlign w:val=\"center\"/>"));
        // looks the same: the margins at the ends of the lines are the words' own, and so are the tab
        // stops, which Word would count from the cell's edge
        let mut doc = doc;
        let table = doc.pages[0].shapes[0].table.as_mut().unwrap();
        table.exact_rows = Some(vec![90.0]);
        table.cells[1].paras[0].runs[0].text = "A\tB".into();
        export_docx(&doc, &path).unwrap();
        let xml = part(&path, "word/document.xml").unwrap();
        let turned = xml.split("<w:tc>").nth(2).unwrap();
        assert!(turned.contains("<w:top w:w=\"0\" w:type=\"dxa\"/>") && turned.contains("<w:bottom w:w=\"0\" w:type=\"dxa\"/>"));
        let stops: Vec<&str> = turned.split("w:pos=\"").skip(1).map(|s| s.split('"').next().unwrap()).collect();
        assert_eq!(stops, ["778", "1498"]); // (36 and 72 pt, and the margin of 2.88)
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// A page's texture, or a picture cut to the page and seen through, goes to Word as it looks.
    #[test]
    fn page_backgrounds_go_to_word() {
        use crate::model::Fill;
        let dir = std::env::temp_dir().join(format!("opub-back-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut png = Vec::new();
        image::DynamicImage::ImageRgb8(image::RgbImage::new(8, 8)).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).unwrap();
        let fill = Fill { color: "#eeeeee".into(), opacity: 1.0, image: Some(0), ..Default::default() };
        for (fill, wanted) in [
            (Fill { tile: Some([96.0, 96.0]), ..fill.clone() }, vec!["<a:tile "]),
            (Fill { opacity: 0.4, crop: Some([0.0, 0.25, 0.0, 0.25]), ..fill }, vec!["<a:alphaModFix amt=\"40000\"", "t=\"25000\"", "b=\"25000\""]),
        ] {
            let page = Page { background_fill: Some(fill), shapes: vec![text_box("Arial", "Hello")], ..Default::default() };
            let doc = Document { width: 595.0, height: 842.0, pages: vec![page], images: vec![Image { mime: "image/png".into(), bytes: png.clone(), orientation: 1 }], ..Default::default() };
            let out = dir.join("back.docx");
            export_docx(&doc, &out).unwrap();
            let xml = part(&out, "word/document.xml").unwrap();
            for w in wanted {
                assert!(xml.contains(w), "{w} not in {}", &xml[..xml.len().min(3000)]);
            }
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_document_to_edit_kerns_and_names_a_stand_in_for_a_missing_font() {
        let dir = std::env::temp_dir().join(format!("opub-docx-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let doc = Document { width: 595.0, height: 842.0, pages: vec![Page { shapes: vec![text_box("Zzyzx Not A Font", "Hello there"), text_box("Arial", "And here")], ..Default::default() }], ..Default::default() };
        assert!(!has_exact(&doc));
        let out = dir.join("edit.docx");
        export_docx(&doc, &out).unwrap();
        assert!(part(&out, "word/styles.xml").unwrap().contains("<w:kern w:val=\"28\"/>"));
        // (which fonts are installed can only be told on Windows)
        if cfg!(windows) {
            let fonts = part(&out, "word/fontTable.xml").expect("a font table");
            assert!(fonts.contains("<w:font w:name=\"Zzyzx Not A Font\"><w:altName w:val=\"Calibri\"/></w:font>"), "{fonts}");
            assert!(!fonts.contains("\"Arial\""), "{fonts}");
            assert!(part(&out, "[Content_Types].xml").unwrap().contains("/word/fontTable.xml"));
            assert!(part(&out, "word/_rels/document.xml.rels").unwrap().contains("fontTable.xml"));
        }
        // the words are still in the font the publication names
        assert!(part(&out, "word/document.xml").unwrap().contains("w:ascii=\"Zzyzx Not A Font\""));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn text_that_is_not_hyphenated_stays_so_in_word() {
        let dir = std::env::temp_dir().join(format!("opub-docx-hyph-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut plain = text_box("Arial", "Never split");
        plain.text.as_mut().unwrap().no_hyphen = true;
        let doc = Document { width: 595.0, height: 842.0, pages: vec![Page { shapes: vec![plain, text_box("Arial", "May be split")], ..Default::default() }], ..Default::default() };
        let out = dir.join("hyph.docx");
        export_docx(&doc, &out).unwrap();
        let xml = part(&out, "word/document.xml").unwrap();
        // (each box is written twice, for new and for old readers; the setting is on the first box only)
        let near = |words: &str| { let at = xml.find(words).unwrap(); let from = xml[..at].rfind("<w:pPr>").unwrap(); xml[from..at].contains("<w:suppressAutoHyphens/>") };
        assert!(near("Never split"));
        assert!(!near("May be split"));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn the_document_that_looks_the_same_places_lines_and_pictures() {
        let dir = std::env::temp_dir().join(format!("opub-docx-same-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // a text box whose two lines were measured, and a shape that comes as a picture of itself
        let mut boxed = text_box("Arial", "One two three");
        let style = Run { font: "Arial".into(), size: 12.0, color: "#000000".into(), ..Default::default() };
        let piece = |t: &str, x: f64, w: f64| VisPiece { s: 0, t: t.into(), x, w };
        boxed.text.as_mut().unwrap().exact = Some(ExactText {
            styles: vec![style],
            lines: vec![
                VisLine { y: 14.0, col: 0, pieces: vec![piece("One", 2.88, 22.0), piece(" ", 24.88, 3.3), piece("two", 28.2, 20.0)] },
                VisLine { y: 27.8, col: 0, pieces: vec![piece("three", 2.88, 28.0)] },
            ],
            objects: Vec::new(),
        });
        let art = Shape { kind: "shape".into(), shape_type: 136, x: 300.0, y: 100.0, w: 100.0, h: 40.0, as_picture: Some(AsPicture { image: 0, x: 290.0, y: 90.0, w: 120.0, h: 60.0, words: "Sports \"day\"".into() }), ..Default::default() };
        let png = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
        let doc = Document { width: 595.0, height: 842.0, images: vec![Image { mime: "image/png".into(), orientation: 1, bytes: png }], pages: vec![Page { shapes: vec![boxed, art], ..Default::default() }], ..Default::default() };
        assert!(has_exact(&doc));
        let out = dir.join("same.docx");
        export_docx(&doc, &out).unwrap();
        // (no kerning: the words were fitted to their widths without it)
        assert!(!part(&out, "word/styles.xml").unwrap().contains("w:kern"));
        let xml = part(&out, "word/document.xml").unwrap();
        // two paragraphs of one line each: the first baseline 14 pt down (a line of 276 twentieths
        // - Arial's - has it 221 down: 59 before), the second 13.8 pt (276) on
        let spacing: Vec<&str> = xml.match_indices("<w:spacing w:before=").filter_map(|(i, _)| xml[i..].split("/>").next()).filter(|s| s.contains("exact") && !s.contains("w:line=\"20\"")).collect();
        assert_eq!(spacing.len(), 2, "{spacing:?}");
        assert!(spacing.iter().all(|s| s.contains("w:lineRule=\"exact\"")));
        assert!(xml.contains("<w:ind w:left=\"58\" w:right=\"0\" w:firstLine=\"0\"/>"), "the lines start 2.88 pt in");
        let words: String = xml.split("<w:t xml:space=\"preserve\">").skip(1).filter_map(|s| s.split("</w:t>").next()).collect();
        assert_eq!(words, "One twothree");
        // the picture: where the page had it, described by the shape's words
        assert!(xml.contains("descr=\"Sports &quot;day&quot;\""), "{}", &xml[xml.len().saturating_sub(1500)..]);
        assert!(xml.contains(&format!("<wp:extent cx=\"{}\" cy=\"{}\"/>", 120 * 12700, 60 * 12700)));
        assert!(!xml.contains("prstTxWarp"));
        std::fs::remove_dir_all(&dir).ok();
    }

    /// 0.4.3: letter shapes are Word's own settings, last in the run's look; words under the same
    /// small text are one phonetic guide of Word's.
    #[test]
    fn every_language_of_the_list_is_told_to_word() {
        // (web/app.js TEXT_LANGS)
        for (n, tag) in [(0x452, "cy-GB"), (0x409, "en-US"), (0x40a, "es-ES"), (0x415, "pl-PL"), (0x418, "ro-RO"), (0x422, "uk-UA"), (0x816, "pt-PT"), (0x410, "it-IT"), (0x83c, "ga-IE")] {
            let r = Run { text: "a".into(), font: "Calibri".into(), size: 11.0, lang: n, ..Default::default() };
            assert!(rpr_raised(&r, false, 4).contains(&format!("<w:lang w:val=\"{tag}\"/>")), "{tag}");
        }
    }

    #[test]
    fn letters_and_small_text() {
        let r = |text: &str, bold: bool| Run { text: text.into(), font: "Calibri".into(), size: 20.0, bold, ..Default::default() };
        let x = rpr_raised(&Run { letters: Some("ss07,onum,-liga,<x>".into()), ..r("a", false) }, false, 4);
        assert!(x.contains("<w:position w:val=\"4\"/><w14:ligatures w14:val=\"none\"/><w14:numForm w14:val=\"oldStyle\"/><w14:stylisticSets><w14:styleSet w14:id=\"7\"/></w14:stylisticSets><w14:cntxtAlts/></w:rPr>"), "{x}");
        assert!(rpr(&Run { letters: Some("dlig,hlig".into()), ..r("a", false) }, false).contains("w14:val=\"all\""));
        assert!(!rpr(&r("a", false), false).contains("w14:"));
        let guide = crate::model::Guide { text: "a <b>".into(), size: 10.0, raise: 1.0, align: 4, ..Default::default() };
        let under = |text: &str, bold: bool| Run { guide: Some(guide.clone()), ..r(text, bold) };
        let para = Para { runs: vec![r("one ", false), under("two", false), under("three", true), r(" four", false)], ..Default::default() };
        let page = Page { shapes: vec![Shape { kind: "text".into(), x: 20.0, y: 20.0, w: 200.0, h: 80.0, text: Some(TextBody { paras: vec![para], ..Default::default() }), ..Default::default() }], ..Default::default() };
        let doc = Document { width: 595.0, height: 842.0, pages: vec![page], ..Default::default() };
        let dir = std::env::temp_dir().join(format!("openpub-letters-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let out = dir.join("l.docx");
        export_docx(&doc, &out).unwrap();
        let xml = part(&out, "word/document.xml").unwrap();
        std::fs::remove_dir_all(&dir).ok();
        assert_eq!(xml.matches("<w:ruby>").count(), 1);
        let ruby = xml.split("<w:ruby>").nth(1).unwrap().split("</w:ruby>").next().unwrap();
        assert!(ruby.contains("<w:rubyAlign w:val=\"left\"/><w:hps w:val=\"20\"/><w:hpsRaise w:val=\"42\"/><w:hpsBaseText w:val=\"40\"/>"), "{ruby}");
        assert!(ruby.contains("a &lt;b&gt;") && ruby.contains("two") && ruby.contains("three") && !ruby.contains("four"));
    }

    /// Where Word puts the baselines of lines given these spaces before and "exactly" heights
    /// (0.8 of the height below each line's top: tools/wordprobe.py).
    fn word_baselines(spacing: &[(i64, i64)]) -> Vec<i64> {
        let mut top = 0;
        spacing
            .iter()
            .map(|(before, height)| {
                top += before;
                let b = top + (*height as f64 * 0.8).round() as i64;
                top += height;
                b
            })
            .collect()
    }

    #[test]
    fn exact_lines_land_on_their_baselines() {
        // (twentieths of a point) an even column of 12 pt text set 14.4 pt apart, from 12 pt down
        let even: Vec<i64> = (0..6).map(|i| 240 + i * 288).collect();
        let s = exact_spacing(&even, &[288; 6]);
        assert_eq!(word_baselines(&s), even);
        assert!(s.iter().skip(1).all(|(before, height)| *before == 0 && *height == 288), "{s:?}");
        // a heading, a gap, small text, lines closer together than their own height, a last line far below
        let mixed = vec![400, 1100, 1340, 1580, 1700, 1820, 4000];
        let own = vec![560, 288, 288, 288, 288, 288, 288];
        let s = exact_spacing(&mixed, &own);
        assert_eq!(word_baselines(&s), mixed);
        assert!(s.iter().all(|(before, height)| *before >= 0 && *height >= 20), "{s:?}");
        // a line whose baseline is nearer the top than a line's height allows: it starts at the top
        let near = vec![100, 400];
        let s = exact_spacing(&near, &[300, 300]);
        assert_eq!(word_baselines(&s), near);
        assert_eq!(s[0].0, 0);
        // one line; and lines out of order don't upset the rest (nothing negative)
        assert_eq!(word_baselines(&exact_spacing(&[500], &[300])), vec![500]);
        assert!(exact_spacing(&[500, 480, 900], &[300; 3]).iter().all(|(b, h)| *b >= 0 && *h >= 20));
    }

    #[test]
    fn extra_space_between_letters() {
        let r = Run { text: "x".into(), font: "Arial".into(), size: 12.0, ..Default::default() };
        assert!(!rpr_spaced(&r, false, 0).contains("w:spacing"));
        assert!(rpr_spaced(&r, false, -3).contains("<w:spacing w:val=\"-3\"/>"));
        // (added to the run's own spacing: 1 pt of kerning is 20 twentieths)
        let k = Run { kerning: 1.0, ..r };
        assert!(rpr_spaced(&k, false, 4).contains("<w:spacing w:val=\"24\"/>"));
    }

    #[test]
    fn see_through_pictures() {
        assert_eq!(alpha_xml(0.0), "");
        assert_eq!(alpha_xml(0.8), "<a:alphaModFix amt=\"20000\"/>");
        assert_eq!(alpha_xml(5.0), "<a:alphaModFix amt=\"5000\"/>");
        assert_eq!(alpha_xml(f64::NAN), "");
    }

    #[test]
    fn hidden_objects_are_not_exported() {
        let dir = std::env::temp_dir().join(format!("opub-hidden-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut away = text_box("Arial", "Not this");
        away.hidden = true;
        let doc = Document { width: 595.0, height: 842.0, pages: vec![Page { shapes: vec![text_box("Arial", "This one"), away], ..Default::default() }], ..Default::default() };
        let out = dir.join("hidden.docx");
        export_docx(&doc, &out).unwrap();
        let xml = part(&out, "word/document.xml").unwrap();
        assert!(xml.contains("This one") && !xml.contains("Not this"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Word draws a picture's border outside its frame: the frame is made smaller to suit.
    #[test]
    fn a_pictures_border_lies_along_its_edge() {
        let line = |width: f64, inset: bool| Some(Line { width, inset, color: "#000000".into(), ..Default::default() });
        let s = Shape { kind: "picture".into(), shape_type: 75, x: 10.0, y: 20.0, w: 100.0, h: 50.0, image: Some(0), line: line(10.0, false), ..Default::default() };
        let near = |a: f64, b: f64| (a - b).abs() < 1e-9;
        let p = inside_border(&s);
        assert!(near(p.x, 15.0) && near(p.y, 25.0) && near(p.w, 90.0) && near(p.h, 40.0));
        let c = p.crop.unwrap();
        assert!(near(c[0], 0.05) && near(c[1], 0.1) && near(c[2], 0.05) && near(c[3], 0.1));
        // a border inside the edge, on a picture that is cropped already
        let p = inside_border(&Shape { line: line(5.0, true), crop: Some([0.5, 0.0, 0.0, 0.0]), ..s.clone() });
        assert!(near(p.x, 15.0) && near(p.w, 90.0) && near(p.crop.unwrap()[0], 0.525) && near(p.crop.unwrap()[2], 0.025));
        // no border, or one as thick as the picture: as it is
        assert!(inside_border(&Shape { line: None, ..s.clone() }).crop.is_none());
        assert!(near(inside_border(&Shape { line: line(40.0, false), ..s }).w, 100.0));
    }

    #[test]
    fn publisher_picture_looks_in_words_terms() {
        // a watermark: Publisher's 0.3 and 0.35 are Word's -70% and 70%
        assert_eq!(lum_percent(0.3, 0.35), (70_000, -70_000));
        // brighter only; more contrast (2.5 is 60%); nothing wild from wild numbers
        assert_eq!(lum_percent(0.0, 0.2), (40_000, 0));
        assert_eq!(lum_percent(2.5, 0.0), (0, 60_000));
        assert_eq!(lum_percent(1e9, -9.0), (-100_000, 100_000));
    }

    #[test]
    fn links_and_highlight() {
        assert_eq!(web_link(" https://example.org/a?b=1 "), Some("https://example.org/a?b=1"));
        assert_eq!(web_link("mailto:someone@example.org"), Some("mailto:someone@example.org"));
        assert_eq!(web_link("javascript:alert(1)"), None);
        assert_eq!(web_link("file:///c:/windows"), None);
        assert_eq!(web_link("https://exa mple.org"), None);
        assert_eq!(hex6("#ffFF00").as_deref(), Some("FFFF00"));
        assert_eq!(hex6("yellow"), None);
        assert_eq!(hex6("#ffff0\""), None);
        let r = Run { text: "x".into(), font: "Arial".into(), size: 12.0, highlight: Some("#ffff00".into()), ..Default::default() };
        assert!(rpr(&r, false).contains("<w:shd w:val=\"clear\" w:color=\"auto\" w:fill=\"FFFF00\"/>"));
        let bad = Run { highlight: Some("\"/><w:evil/>".into()), ..r };
        assert!(!rpr(&bad, false).contains("evil"));
        // kinds of underline (0.3.57) carry Word's names; anything else is a single line
        let wavy = Run { text: "x".into(), underline: true, underline_style: Some("wave".into()), ..Default::default() };
        assert!(rpr(&wavy, false).contains("<w:u w:val=\"wave\"/>"));
        let odd = Run { underline_style: Some("wave\"/><w:evil/>".into()), ..wavy.clone() };
        assert!(rpr(&odd, false).contains("<w:u w:val=\"single\"/>") && !rpr(&odd, false).contains("evil"));
        let off = Run { underline: false, ..wavy };
        assert!(!rpr(&off, false).contains("<w:u "));
    }

    #[test]
    fn an_outline_in_pieces_is_one_path_for_each() {
        use crate::model::{Path, PathPart};
        let piece = |d: &str, fill: bool, stroke: bool, shade: f64| PathPart { d: d.into(), fill, stroke, shade };
        let mut p = Path { d: "M0 0L100 0L100 50ZM0 0L50 50".into(), geo: [0.0, 0.0, 100.0, 50.0], ..Default::default() };
        let whole = super::cust_geom(&p).unwrap();
        assert_eq!(whole.matches("<a:path ").count(), 1);
        assert!(whole.contains("<a:rect l=\"0\" t=\"0\" r=\"r\" b=\"b\"/>"));
        p.parts = vec![piece("M0 0L100 0L100 50Z", true, true, 0.0), piece("M0 0L50 50", false, true, 0.0), piece("M0 0L50 0L50 50Z", true, false, -0.2)];
        p.text = Some([10.0, 0.0, 60.0, 25.0]);
        let x = super::cust_geom(&p).unwrap();
        assert_eq!(x.matches("<a:path ").count(), 3, "{x}");
        assert!(x.contains(" fill=\"none\">") && x.contains(" fill=\"darkenLess\" stroke=\"0\">"), "{x}");
        assert!(x.contains("name=\"tl\" fmla=\"*/ w 10000 100000\"") && x.contains("name=\"tb\" fmla=\"*/ h 50000 100000\""), "{x}");
        // (a piece that can't be read: the whole outline as it was)
        p.parts[1].d = "M0 0A1 1".into();
        assert_eq!(super::cust_geom(&p).unwrap().matches("<a:path ").count(), 1);
    }

    #[test]
    fn wordart_lines_are_spread_out_in_word() {
        use crate::model::WordArt;
        let dir = std::env::temp_dir().join(format!("opub-wa-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let out = dir.join("wa.docx");
        let xml = |wa: WordArt| {
            let s = Shape { kind: "shape".into(), shape_type: 136, x: 50.0, y: 50.0, w: 200.0, h: 80.0, wordart: Some(WordArt { text: "Big Sale\nnow".into(), font: "Arial".into(), stretch: true, ..wa }), ..Default::default() };
            export_docx(&Document { width: 595.0, height: 842.0, pages: vec![Page { shapes: vec![s], ..Default::default() }], ..Default::default() }, &out).unwrap();
            part(&out, "word/document.xml").unwrap()
        };
        let letters = xml(WordArt { align: Some("letters".into()), ..Default::default() });
        assert!(!letters.contains("distribute") && letters.contains(">no</w:t>") && letters.contains(">w</w:t>"), "{letters}");
        let look = |x: &str, words: &str| { let at = x.find(words).unwrap(); let from = x[..at].rfind("<w:rPr>").unwrap(); x[from..at].to_string() };
        assert!(look(&letters, ">no</w:t>").contains("<w:spacing w:val=") && !look(&letters, ">w</w:t>").contains("<w:spacing w:val="));
        assert!(look(&xml(WordArt { align: Some("stretch".into()), ..Default::default() }), ">now</w:t>").contains("<w:w w:val="));
        // (Word adds the space after a letter as it is, however wide the letter is drawn: with looser
        // letters the short line needs wider ones still, 16 parts and 7 gaps against 2 gaps)
        let wide = |spacing: Option<f64>| {
            let x = look(&xml(WordArt { align: Some("stretch".into()), spacing, ..Default::default() }), ">now</w:t>");
            x.split("<w:w w:val=\"").nth(1).unwrap().split('"').next().unwrap().parse::<f64>().unwrap()
        };
        assert!((wide(Some(1.5)) / wide(None) - 21.0 / 16.0).abs() < 0.02, "{} {}", wide(None), wide(Some(1.5)));
        // upright letters have no spacing of their own
        assert!(!xml(WordArt { vertical: true, spacing: Some(1.5), ..Default::default() }).contains("<w:spacing w:val="));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn see_through_fill_over_white() {
        assert_eq!(over_white("FFCCCC", 0.5), "FFE6E6");
        assert_eq!(over_white("000000", 0.25), "BFBFBF");
        assert_eq!(over_white("123456", 1.0), "123456");
    }

    #[test]
    fn merge_fields_show_their_names() {
        let run = |field: &str| Run { text: "#".into(), field: Some(field.into()), ..Default::default() };
        let mut s = Shape::default();
        s.text = Some(TextBody { paras: vec![Para { runs: vec![run("merge:First name"), run("page")], ..Default::default() }], ..Default::default() });
        let mut outer = Shape::default();
        outer.children.push(s);
        name_merge_fields(&mut outer);
        let runs = &outer.children[0].text.as_ref().unwrap().paras[0].runs;
        assert_eq!((runs[0].text.as_str(), runs[0].field.is_none()), ("\u{ab}First name\u{bb}", true));
        assert_eq!(runs[1].field.as_deref(), Some("page"));
    }
}
