//! OpenPub's own document format (`.opub`): a zip file with `document.json` (the document
//! model) and the pictures as `images/<n>.<ext>`.

use std::io::{Read, Write};
use std::path::Path;

use openpub_core::export::image_ext;
use openpub_core::model::{Document, OPUB_FORMAT};

/// The lowest format number that holds everything in a document (given as JSON): an OpenPub
/// that knows only an older format warns about a publication with a higher number, so only
/// publications that use something it would lose get the higher number.
fn format_needed(doc: &serde_json::Value) -> u32 {
    // (format 2) highlighting or a link on words: a run with `highlight` or `link`
    fn in_runs(v: &serde_json::Value, run: bool) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(|x| in_runs(x, run)),
            serde_json::Value::Object(o) => {
                let has = |k: &str| o.get(k).is_some_and(|x| !x.is_null());
                (run && (has("highlight") || has("link"))) || o.iter().any(|(k, x)| in_runs(x, k == "runs"))
            }
            _ => false,
        }
    }
    // (format 3) a see-through picture: `transparency` on an object
    fn see_through(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(see_through),
            serde_json::Value::Object(o) => o.get("transparency").and_then(|t| t.as_f64()).is_some_and(|t| t > 0.0) || o.values().any(see_through),
            _ => false,
        }
    }
    // (format 4) a kind of underline: a run with `underline_style`
    fn underlines(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(underlines),
            serde_json::Value::Object(o) => o.get("underline_style").is_some_and(|x| !x.is_null()) || o.values().any(underlines),
            _ => false,
        }
    }
    // (format 5) a picture's look from Publisher: `lum_contrast` or `lum_bright` on an object
    fn lum(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(lum),
            serde_json::Value::Object(o) => ["lum_contrast", "lum_bright"].iter().any(|k| o.get(*k).and_then(|t| t.as_f64()).is_some_and(|t| t != 0.0)) || o.values().any(lum),
            _ => false,
        }
    }
    // (format 6) a stretched or slanted shadow: `matrix` in an object's `shadow`
    fn rich_shadow(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(rich_shadow),
            serde_json::Value::Object(o) => o.get("shadow").and_then(|s| s.get("matrix")).is_some_and(|m| m.is_array()) || o.values().any(rich_shadow),
            _ => false,
        }
    }
    // (format 9) page numbers in another style or from another number; a date that updates
    fn dates(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(dates),
            serde_json::Value::Object(o) => o.get("field").and_then(|f| f.as_str()).is_some_and(|f| f.starts_with("date:")) || o.values().any(dates),
            _ => false,
        }
    }
    // (format 8) a hidden object
    fn hidden(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(hidden),
            serde_json::Value::Object(o) => o.get("hidden").and_then(|h| h.as_bool()) == Some(true) || o.values().any(hidden),
            _ => false,
        }
    }
    // (format 10) a drop cap, a "Continued on page" notice, a shape filled with a texture
    fn drops(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(drops),
            serde_json::Value::Object(o) => ["drop", "continued_on", "continued_from"].iter().any(|k| o.get(*k).is_some_and(|x| x.is_object())) || o.get("tile").is_some_and(|x| x.is_array()) || o.values().any(drops),
            _ => false,
        }
    }
    // (format 11) a picture in shades of one colour; text that isn't hyphenated
    fn recolored(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(recolored),
            serde_json::Value::Object(o) => o.get("recolor").is_some_and(|x| x.is_object()) || o.get("no_hyphen").and_then(|x| x.as_bool()) == Some(true) || o.values().any(recolored),
            _ => false,
        }
    }
    // (format 14) soft edges or a reflection
    fn soft(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(soft),
            serde_json::Value::Object(o) => o.get("soft_edge").is_some_and(|x| x.is_number()) || o.get("reflection").is_some_and(|x| x.is_object()) || o.values().any(soft),
            _ => false,
        }
    }
    // (format 17) a glow or a bevel
    fn lit(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(lit),
            serde_json::Value::Object(o) => ["glow", "bevel"].iter().any(|k| o.get(*k).is_some_and(|x| x.is_object())) || o.values().any(lit),
            _ => false,
        }
    }
    // (format 18) chosen letter shapes, small text above words, a shadow on words
    fn lettering(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(lettering),
            serde_json::Value::Object(o) => o.get("letters").is_some_and(|x| x.is_string()) || o.get("guide").is_some_and(|x| x.is_object()) || o.get("effect").and_then(|x| x.as_u64()) == Some(4) || o.values().any(lettering),
            _ => false,
        }
    }
    // (format 15) a 3-D shape (`fields` is of what is inside `v`; WordArt always had its own)
    fn solid(v: &serde_json::Value, wordart: bool) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(|x| solid(x, false)),
            serde_json::Value::Object(o) => (!wordart && o.get("extrude").is_some_and(|x| x.is_object())) || o.iter().any(|(k, x)| solid(x, k == "wordart")),
            _ => false,
        }
    }
    // (format 16) a table cell with a diagonal, or with a fill that isn't one colour
    fn rich_cells(v: &serde_json::Value, cells: bool) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(|x| rich_cells(x, cells)),
            serde_json::Value::Object(o) => {
                let set = |f: &serde_json::Value, k: &str| f.get(k).is_some_and(|x| !x.is_null());
                (cells && (o.get("diagonal").is_some_and(|x| x.is_object()) || o.get("fill").is_some_and(|f| set(f, "image") || set(f, "color2") || set(f, "pattern"))))
                    || o.iter().any(|(k, x)| rich_cells(x, k == "cells"))
            }
            _ => false,
        }
    }
    // (format 19) a picture cut to the shape it fills: `crop` in a `fill`
    fn cut_fill(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(cut_fill),
            serde_json::Value::Object(o) => o.get("fill").and_then(|f| f.get("crop")).is_some_and(|c| c.is_array()) || o.values().any(cut_fill),
            _ => false,
        }
    }
    // (format 21) WordArt with its letters spaced or its lines lined up, text on one side of a shape
    fn arranged(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(arranged),
            serde_json::Value::Object(o) => {
                o.get("wrap_side").is_some_and(|x| x.is_string())
                    || o.get("wordart").is_some_and(|w| w.get("spacing").is_some_and(|x| x.is_number()) || w.get("align").is_some_and(|x| x.is_string()))
                    || o.values().any(arranged)
            }
            _ => false,
        }
    }
    // (format 20) a page's background with a texture, or a picture seen through or cut to the page
    let textured_page = |d: &serde_json::Value| {
        d.get("pages").and_then(|p| p.as_array()).is_some_and(|p| {
            p.iter().filter_map(|p| p.get("background_fill")).any(|f| {
                let faint = f.get("opacity").and_then(|o| o.as_f64()).is_some_and(|o| o < 1.0);
                f.get("image").is_some_and(|x| x.is_number()) && (faint || ["tile", "crop"].iter().any(|k| f.get(*k).is_some_and(|x| x.is_array())))
            })
        })
    };
    // (format 22) a bullet with a size of its own
    fn sized_bullet(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(sized_bullet),
            serde_json::Value::Object(o) => o.get("bullet").and_then(|b| b.get("size")).is_some_and(|s| s.is_number()) || o.values().any(sized_bullet),
            _ => false,
        }
    }
    // (format 23) words on their side in a table's cell
    fn turned_cells(v: &serde_json::Value, cells: bool) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(|x| turned_cells(x, cells)),
            serde_json::Value::Object(o) => (cells && o.get("rotate").and_then(|r| r.as_f64()).is_some_and(|r| r != 0.0)) || o.iter().any(|(k, x)| turned_cells(x, k == "cells")),
            _ => false,
        }
    }
    // (format 24) a large first letter beside words that are centred or right-aligned
    fn near_letter(v: &serde_json::Value) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(near_letter),
            serde_json::Value::Object(o) => {
                (o.get("drop").and_then(|d| d.get("near")).and_then(|n| n.as_bool()) == Some(true) && matches!(o.get("align").and_then(|a| a.as_str()), Some("center" | "right"))) || o.values().any(near_letter)
            }
            _ => false,
        }
    }
    // (format 25) a blend, picture or pattern that stays upright in a turned or flipped shape
    fn upright_fill(v: &serde_json::Value, turned: bool) -> bool {
        match v {
            serde_json::Value::Array(a) => a.iter().any(|x| upright_fill(x, turned)),
            serde_json::Value::Object(o) => {
                let on = |k: &str| o.get(k).and_then(|x| x.as_bool()) == Some(true);
                let turned = turned || on("flip_h") || on("flip_v") || o.get("rotation").and_then(|r| r.as_f64()).is_some_and(|r| r != 0.0);
                let kept = |f: &serde_json::Value| f.get("upright").and_then(|x| x.as_bool()) == Some(true) && ["color2", "image", "pattern"].iter().any(|k| f.get(*k).is_some_and(|x| !x.is_null()));
                (turned && o.get("fill").is_some_and(kept)) || o.values().any(|x| upright_fill(x, turned))
            }
            _ => false,
        }
    }
    // (format 7) no page number on the first page
    let needed = if upright_fill(doc, false) {
        25
    } else if near_letter(doc) {
        24
    } else if turned_cells(doc, false) {
        23
    } else if sized_bullet(doc) {
        22
    } else if arranged(doc) {
        21
    } else if textured_page(doc) {
        20
    } else if cut_fill(doc) {
        19
    } else if lettering(doc) {
        18
    } else if lit(doc) {
        17
    } else if rich_cells(doc, false) {
        16
    } else if solid(doc, false) {
        15
    } else if soft(doc) {
        14
    } else if doc.get("pages").and_then(|p| p.as_array()).is_some_and(|p| p.iter().any(|p| p.get("section").is_some_and(|s| s.is_object()))) {
        13
    } else if doc.get("scratch").and_then(|s| s.as_array()).is_some_and(|s| !s.is_empty()) {
        12
    } else if recolored(doc) {
        11
    } else if drops(doc) {
        10
    } else if doc.get("number_format").is_some_and(|v| v.is_string()) || doc.get("number_start").and_then(|v| v.as_u64()).unwrap_or(0) > 1 || dates(doc) {
        9
    } else if hidden(doc) {
        8
    } else if doc.get("hide_first_number").and_then(|v| v.as_bool()) == Some(true) {
        7
    } else if rich_shadow(doc) {
        6
    } else if lum(doc) {
        5
    } else if underlines(doc) {
        4
    } else if see_through(doc) {
        3
    } else if in_runs(doc, false) {
        2
    } else {
        1
    };
    needed.min(OPUB_FORMAT)
}

/// Whether two pictures are one and the same, shown the same way.
fn same_picture(a: &openpub_core::model::Image, b: &openpub_core::model::Image) -> bool {
    a.orientation.max(1) == b.orientation.max(1) && a.mime == b.mime && a.bytes == b.bytes
}

/// How many bytes these pictures take in a saved publication.
pub fn room(list: &[&openpub_core::model::Image]) -> u64 {
    let mut seen: std::collections::HashMap<usize, Vec<&openpub_core::model::Image>> = std::collections::HashMap::new();
    let mut sum = 0;
    for img in list {
        let same = seen.entry(img.bytes.len()).or_default();
        if !same.iter().any(|s| same_picture(s, img)) {
            same.push(img);
            sum += img.bytes.len() as u64;
        }
    }
    sum
}

/// The pictures a publication (as JSON) uses, by their numbers among `images`, each once: the JSON
/// is changed to their places in this list. (A picture that was deleted or changed for another stays
/// in memory for Undo, but until 0.4.17 it also stayed in every file saved.)
pub fn used_pictures(doc: &mut serde_json::Value, images: &[openpub_core::model::Image]) -> Vec<usize> {
    let mut kept: Vec<usize> = Vec::new();
    let mut place: std::collections::HashMap<usize, usize> = std::collections::HashMap::new();
    let mut sized: std::collections::HashMap<usize, Vec<usize>> = std::collections::HashMap::new();
    crate::clip::each_image(doc, &mut |i| {
        // (a number there is no picture for stays one)
        let Some(img) = images.get(i) else { return Some(i) };
        Some(*place.entry(i).or_insert_with(|| {
            let same = sized.entry(img.bytes.len()).or_default();
            // (the same picture put in twice)
            if let Some(p) = same.iter().copied().find(|p| same_picture(&images[kept[*p]], img)) {
                return p;
            }
            kept.push(i);
            same.push(kept.len() - 1);
            kept.len() - 1
        }))
    });
    doc["images"] = serde_json::to_value(kept.iter().map(|i| &images[*i]).collect::<Vec<_>>()).unwrap_or_default();
    kept
}

pub fn write(doc: &Document, path: &Path) -> Result<(), String> {
    // write next to the target first so a failure can't destroy an existing file
    let tmp = write_temp(doc, path, &mut std::fs::OpenOptions::new(), None)?;
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(tmp);
        e.to_string()
    })
}

/// Recovery copies need the same format and version markers as ordinary publications.
/// Without them, modern WordArt can be mistaken for the slants in files from 0.3.14.
pub fn write_temp(doc: &Document, path: &Path, options: &mut std::fs::OpenOptions, recovery: Option<&str>) -> Result<std::path::PathBuf, String> {
    let (tmp, file) = openpub_core::export::create_temp(path, options).map_err(|e| e.to_string())?;
    let result = (|| -> Result<(), String> {
        let mut zip = zip::ZipWriter::new(file);
        let deflate = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        let stored = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        zip.start_file("document.json", deflate).map_err(|e| e.to_string())?;
        let mut value = serde_json::to_value(doc).map_err(|e| e.to_string())?;
        let kept = used_pictures(&mut value, &doc.images);
        value["format"] = format_needed(&value).into();
        zip.write_all(value.to_string().as_bytes()).map_err(|e| e.to_string())?;
        // Which OpenPub wrote it (see `read` for files without this).
        zip.start_file(VERSION_FILE, deflate).map_err(|e| e.to_string())?;
        zip.write_all(format!("OpenPub {}\n", env!("CARGO_PKG_VERSION")).as_bytes()).map_err(|e| e.to_string())?;
        if let Some(meta) = recovery {
            zip.start_file("recovery.json", deflate).map_err(|e| e.to_string())?;
            zip.write_all(meta.as_bytes()).map_err(|e| e.to_string())?;
        }
        for (i, img) in kept.iter().map(|i| &doc.images[*i]).enumerate() {
            // pictures are already compressed
            zip.start_file(format!("images/{i}.{}", image_ext(&img.mime)), stored).map_err(|e| e.to_string())?;
            zip.write_all(&img.bytes).map_err(|e| e.to_string())?;
        }
        // on the disk before it takes the place of the old file (a power cut mustn't leave an empty one)
        zip.finish().map_err(|e| e.to_string())?.sync_all().map_err(|e| e.to_string())?;
        Ok(())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    result.map(|()| tmp)
}

const VERSION_FILE: &str = "openpub-version.txt";

/// Limits on what a .opub file may unpack to (a small file can be made to expand enormously).
const MAX_JSON: u64 = 512 * 1024 * 1024;
const MAX_IMAGE: u64 = 256 * 1024 * 1024;
const MAX_IMAGES: usize = 20_000;
/// The picture types OpenPub stores; anything else in a file is treated as plain data.
const IMAGE_TYPES: [&str; 7] = ["image/png", "image/jpeg", "image/gif", "image/bmp", "image/tiff", "image/x-emf", "image/x-wmf"];

/// A .opub file is data someone else may have made: colours must be plain "#rrggbb" values (the
/// page uses them in styles, where anything else could be made to fetch from the network).
fn clean_colours(v: &mut serde_json::Value) {
    match v {
        serde_json::Value::Object(map) => {
            for (key, val) in map.iter_mut() {
                let clean = |s: &mut String| {
                    let ok = s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit());
                    if !ok {
                        *s = "#000000".into();
                    }
                };
                if matches!(key.as_str(), "color" | "color2" | "background" | "back") {
                    if let serde_json::Value::String(s) = val {
                        clean(s);
                    }
                }
                // a gradient's colours: [["#rrggbb", position], ...]
                if key == "stops" {
                    if let serde_json::Value::Array(stops) = val {
                        for stop in stops.iter_mut() {
                            if let Some(serde_json::Value::String(s)) = stop.get_mut(0) {
                                clean(s);
                            }
                        }
                    }
                }
                clean_colours(val);
            }
        }
        serde_json::Value::Array(list) => list.iter_mut().for_each(clean_colours),
        _ => {}
    }
}

pub fn read(path: &Path) -> Result<Document, String> {
    let file = std::fs::File::open(path).map_err(|e| format!("Couldn't open the file: {e}"))?;
    let mut zip = zip::ZipArchive::new(file).map_err(|_| "This isn't an OpenPub document.".to_string())?;
    let mut json = String::new();
    zip.by_name("document.json").map_err(|_| "This isn't an OpenPub document.".to_string())?.take(MAX_JSON + 1).read_to_string(&mut json).map_err(|e| e.to_string())?;
    if json.len() as u64 > MAX_JSON {
        return Err("The document is too large to open.".into());
    }
    let mut value: serde_json::Value = serde_json::from_str(&json).map_err(|e| format!("The document is damaged: {e}"))?;
    drop(json);
    clean_colours(&mut value);
    let mut doc: Document = serde_json::from_value(value).map_err(|e| format!("The document is damaged: {e}"))?;
    let recovery = zip.by_name("recovery.json").is_ok();
    if doc.format > OPUB_FORMAT && !(recovery && doc.newer.is_some()) {
        // saved by a newer OpenPub, in a format this one doesn't know: say which (see `Document::newer`)
        let mut by = String::new();
        if let Ok(f) = zip.by_name(VERSION_FILE) {
            let _ = f.take(100).read_to_string(&mut by);
        }
        let by: String = by.trim().trim_start_matches("OpenPub").trim().chars().filter(|c| c.is_ascii_digit() || *c == '.').take(20).collect();
        doc.newer = Some(by);
    }
    // Recovery copies made before the version marker was added but carrying a format
    // number (introduced in 0.3.47) also use Office's current shape numbers.
    if zip.by_name(VERSION_FILE).is_err() && !(doc.format > 0 && recovery) {
        // OpenPub 0.3.14 and older drew WordArt shapes 168 and 169 slanting (and its WordArt
        // style list saved its "Slant up/down" as them); they are Office's "fade right/left",
        // its slants being 172 and 173. Older files keep the look they were made with.
        fn slants(shapes: &mut [openpub_core::model::Shape]) {
            for s in shapes {
                if s.wordart.is_some() && (s.shape_type == 168 || s.shape_type == 169) {
                    s.shape_type += 4;
                }
                slants(&mut s.children);
            }
        }
        for p in &mut doc.pages {
            slants(&mut p.shapes);
        }
        slants(&mut doc.scratch);
    }
    if doc.pages.is_empty() {
        return Err("The document is damaged: it has no pages.".into());
    }
    if doc.images.len() > MAX_IMAGES {
        return Err("The document is damaged: it lists too many pictures.".into());
    }
    if !(doc.width.is_finite() && doc.height.is_finite() && doc.width >= 1.0 && doc.height >= 1.0 && doc.width <= 20000.0 && doc.height <= 20000.0) {
        return Err("The document is damaged: its page size isn't valid.".into());
    }
    for i in 0..doc.images.len() {
        if !IMAGE_TYPES.contains(&doc.images[i].mime.as_str()) {
            doc.images[i].mime = "application/octet-stream".into();
        }
        let name = format!("images/{i}.{}", image_ext(&doc.images[i].mime));
        let mut bytes = Vec::new();
        if let Ok(f) = zip.by_name(&name) {
            f.take(MAX_IMAGE + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
            if bytes.len() as u64 > MAX_IMAGE {
                return Err("The document is damaged: a picture in it is too large.".into());
            }
        }
        doc.images[i].bytes = bytes;
    }
    Ok(doc)
}

#[cfg(test)]
mod tests {
    use super::*;
    use openpub_core::model::{Page, Shape, WordArt};

    /// What is parked beside the pages is saved, in a format older versions warn about.
    #[test]
    fn keeps_what_is_beside_the_pages() {
        let mut doc = doc_with_wordart(136);
        let path = std::env::temp_dir().join(format!("openpub-test-beside-{}.opub", std::process::id()));
        write(&doc, &path).unwrap();
        assert_eq!(read(&path).unwrap().format, 1);
        doc.scratch.push(Shape { kind: "shape".into(), x: -120.0, w: 80.0, h: 40.0, ..Default::default() });
        write(&doc, &path).unwrap();
        let back = read(&path).unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!((back.format, back.newer.is_none(), back.scratch.len(), back.scratch[0].x, back.pages[0].shapes.len()), (12, true, 1, -120.0, 1));
    }

    /// Sections with page numbers of their own are kept, in a format older versions warn about.
    #[test]
    fn keeps_sections() {
        let mut doc = doc_with_wordart(136);
        doc.pages.push(Page { number: 2, section: Some(openpub_core::model::Section { format: Some("i".into()), start: 4 }), ..Default::default() });
        doc.pages.push(Page { number: 3, section: Some(Default::default()), ..Default::default() });
        let path = std::env::temp_dir().join(format!("openpub-test-sections-{}.opub", std::process::id()));
        write(&doc, &path).unwrap();
        let back = read(&path).unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!((back.format, back.newer.is_none()), (13, true));
        assert_eq!(back.pages.iter().map(|p| p.section.clone()).collect::<Vec<_>>(), doc.pages.iter().map(|p| p.section.clone()).collect::<Vec<_>>());
    }

    fn doc_with_wordart(shape_type: u16) -> Document {
        let wa = Shape { shape_type, wordart: Some(WordArt { text: "Hi".into(), ..Default::default() }), ..Default::default() };
        Document { width: 595.0, height: 842.0, pages: vec![Page { shapes: vec![wa], ..Default::default() }], ..Default::default() }
    }

    #[test]
    fn recovery_keeps_wordart_and_format() {
        use crate::recovery;
        let path = std::env::temp_dir().join(format!("opub-recover-art-{}.opub", std::process::id()));
        let roundtrip = |doc: &Document| {
            let tmp = recovery::write_temp(doc, &recovery::Meta::default(), &path).unwrap();
            recovery::finish(&tmp, &path).unwrap();
            let (back, _) = recovery::read(&path).unwrap();
            std::fs::remove_file(&path).unwrap();
            back
        };
        let mut doc = doc_with_wordart(168);
        doc.scratch.push(doc_with_wordart(169).pages[0].shapes.remove(0));
        let back = roundtrip(&doc);
        assert_eq!(back.pages[0].shapes[0].shape_type, 168);
        assert_eq!(back.scratch[0].shape_type, 169);
        assert_eq!(back.format, 12);
        doc.format = OPUB_FORMAT + 1;
        doc.newer = Some("9.9.9".into());
        assert_eq!(roundtrip(&doc).newer, doc.newer);
    }

    #[test]
    fn saving_leaves_another_writers_temporary_file_alone() {
        let path = std::env::temp_dir().join(format!("opub-save-{}.opub", std::process::id()));
        let other = path.with_extension("opub.tmp");
        std::fs::write(&other, "other work").unwrap();
        write(&doc_with_wordart(168), &path).unwrap();
        let untouched = std::fs::read_to_string(&other).ok();
        std::fs::remove_file(&path).unwrap();
        let _ = std::fs::remove_file(other);
        assert_eq!(untouched.as_deref(), Some("other work"));
    }

    #[test]
    fn old_slants_keep_their_look() {
        let dir = std::env::temp_dir().join(format!("opub-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // a file from 0.3.14 or older: no version file, "slant up" saved as 168
        let old = dir.join("old.opub");
        {
            let mut zip = zip::ZipWriter::new(std::fs::File::create(&old).unwrap());
            zip.start_file("document.json", zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(serde_json::to_string(&doc_with_wordart(168)).unwrap().as_bytes()).unwrap();
            zip.finish().unwrap();
        }
        assert_eq!(read(&old).unwrap().pages[0].shapes[0].shape_type, 172);
        // A recovery copy from 0.4.22 lacks the version file too, but has a format number.
        let copy = dir.join("old.recovery.opub");
        {
            let mut doc = doc_with_wordart(168);
            doc.format = OPUB_FORMAT + 1;
            doc.newer = Some("9.9.9".into());
            let mut zip = zip::ZipWriter::new(std::fs::File::create(&copy).unwrap());
            zip.start_file("document.json", zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(&serde_json::to_vec(&doc).unwrap()).unwrap();
            zip.start_file("recovery.json", zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(b"{}").unwrap();
            zip.finish().unwrap();
        }
        let back = read(&copy).unwrap();
        assert_eq!(back.pages[0].shapes[0].shape_type, 168);
        assert_eq!(back.newer.as_deref(), Some("9.9.9"));
        // written now: 168 is "fade right" and stays so
        let new = dir.join("new.opub");
        write(&doc_with_wordart(168), &new).unwrap();
        assert_eq!(read(&new).unwrap().pages[0].shapes[0].shape_type, 168);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Publications saved by past releases (app/fixtures/<release>.opub, made by tools/fixture.js)
    /// must read exactly as they did: each is compared with a stored copy of the model read from
    /// it (<release>.json). A difference means old files would now open differently. If that is
    /// intended, store new copies with OPENPUB_BLESS=1; a new model field should be left out of
    /// saved files while it has its default value, so that these copies don't change.
    #[test]
    fn publications_from_past_releases_read_the_same() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures");
        let bless = std::env::var("OPENPUB_BLESS").is_ok();
        let mut seen = 0;
        let mut wrong = Vec::new();
        for entry in std::fs::read_dir(&dir).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().is_none_or(|e| e != "opub") {
                continue;
            }
            seen += 1;
            let doc = read(&path).unwrap_or_else(|e| panic!("{} no longer opens: {e}", path.display()));
            assert!(!doc.pages.is_empty() && doc.pages.iter().any(|p| !p.shapes.is_empty()), "{} read empty", path.display());
            assert!(doc.images.iter().all(|i| !i.bytes.is_empty()), "{} lost a picture", path.display());
            let mut value = serde_json::to_value(&doc).unwrap();
            // (the format number is the reader's business: old files have none)
            value.as_object_mut().unwrap().remove("format");
            let now = serde_json::to_string_pretty(&value).unwrap() + "\n";
            let golden = path.with_extension("json");
            if bless {
                std::fs::write(&golden, &now).unwrap();
            } else if std::fs::read_to_string(&golden).map(|g| g.replace("\r\n", "\n")).ok().as_deref() != Some(now.as_str()) {
                wrong.push(path.file_name().unwrap().to_string_lossy().to_string());
            }
        }
        assert!(seen >= 4, "the fixtures are missing from {}", dir.display());
        assert!(wrong.is_empty(), "read differently from their stored copies: {wrong:?}");
    }

    #[test]
    fn descriptions_and_cut_fills_are_kept() {
        use openpub_core::model::Fill;
        let path = std::env::temp_dir().join(format!("opub-alt-{}.opub", std::process::id()));
        let mut doc = doc_with_wordart(136);
        let one = doc.pages[0].shapes[0].clone();
        doc.pages[0].shapes.push(one);
        doc.pages[0].shapes[0].alt = Some("Hills, \u{175} & \"sun\"".into());
        doc.pages[0].shapes[1].alt = Some(String::new()); // only decoration: not the same as no words
        write(&doc, &path).unwrap();
        let back = read(&path).unwrap();
        assert_eq!((back.format, back.newer), (1, None), "older versions draw the same page");
        assert_eq!(back.pages[0].shapes[0].alt.as_deref(), Some("Hills, \u{175} & \"sun\""));
        assert_eq!(back.pages[0].shapes[1].alt.as_deref(), Some(""));
        // a picture cut to the shape it fills: older versions would squash it
        doc.pages[0].shapes[0].fill = Some(Fill { color: "#808080".into(), crop: Some([0.1, 0.0, 0.1, 0.0]), ..Default::default() });
        write(&doc, &path).unwrap();
        let back = read(&path).unwrap();
        assert_eq!(back.format, 19);
        assert_eq!(back.pages[0].shapes[0].fill.as_ref().unwrap().crop, Some([0.1, 0.0, 0.1, 0.0]));
        let _ = std::fs::remove_file(&path);
    }

    /// Letters spaced or lined up in WordArt, and words on one side of a shape (0.4.13): older
    /// versions would leave these out. A picture border's design is only a note, and needs nothing.
    #[test]
    fn a_bullets_own_size_is_format_22() {
        let mut doc = serde_json::to_value(doc_with_wordart(136)).unwrap();
        let before = format_needed(&doc);
        assert!(before < 22);
        let para = |size: serde_json::Value| serde_json::json!({ "align": "left", "bullet": { "text": "\u{2022}", "size": size }, "runs": [] });
        doc["pages"][0]["shapes"][0]["text"] = serde_json::json!({ "paras": [para(serde_json::Value::Null)] });
        assert_eq!(format_needed(&doc), before);
        doc["pages"][0]["shapes"][0]["text"]["paras"][0] = para(serde_json::json!(10.0));
        assert_eq!(format_needed(&doc), 22);
    }

    /// 25 is only for a blend, picture or pattern that stays upright in a shape that is turned or
    /// flipped, itself or with its group.
    #[test]
    fn an_upright_fill_in_a_turned_shape_is_format_25() {
        let doc = |shape: serde_json::Value| serde_json::json!({ "pages": [{ "shapes": [shape] }] });
        let blend = serde_json::json!({ "color": "#ff0000", "color2": "#0000ff", "upright": true });
        let plain = format_needed(&doc(serde_json::json!({ "kind": "shape", "fill": blend })));
        assert!(plain < 25);
        assert_eq!(format_needed(&doc(serde_json::json!({ "kind": "shape", "rotation": 90.0, "fill": blend }))), 25);
        assert_eq!(format_needed(&doc(serde_json::json!({ "kind": "shape", "flip_h": true, "fill": blend }))), 25);
        assert_eq!(format_needed(&doc(serde_json::json!({ "kind": "group", "rotation": 90.0, "children": [{ "kind": "shape", "fill": blend }] }))), 25);
        assert!(format_needed(&doc(serde_json::json!({ "kind": "shape", "rotation": 90.0, "fill": { "color": "#ff0000", "upright": true } }))) < 25);
        assert!(format_needed(&doc(serde_json::json!({ "kind": "shape", "rotation": 90.0, "fill": { "color": "#ff0000", "color2": "#0000ff" } }))) < 25);
    }

    /// 24 is only for a large first letter beside centred or right-aligned words: one beside
    /// ordinary words, or at the edge of the box as in a Publisher file, looks the same in older versions.
    #[test]
    fn a_letter_beside_its_words_is_format_24() {
        let doc = |align: &str, near: bool| {
            let mut drop = serde_json::json!({ "lines": 3, "letters": 1 });
            if near {
                drop["near"] = true.into();
            }
            serde_json::json!({ "pages": [{ "shapes": [{ "kind": "text", "text": { "paras": [{ "align": align, "drop": drop, "runs": [{ "text": "Once" }] }] } }] }] })
        };
        assert_eq!(format_needed(&doc("center", true)), 24);
        assert_eq!(format_needed(&doc("right", true)), 24);
        assert_eq!(format_needed(&doc("left", true)), 10);
        assert_eq!(format_needed(&doc("center", false)), 10);
    }
    /// 23 is only for a table with words on their side in a cell, also inside a group.
    #[test]
    fn turned_words_in_a_cell_are_format_23() {
        let mut doc = serde_json::to_value(doc_with_wordart(136)).unwrap();
        let before = format_needed(&doc);
        let table = |rotate: f64| {
            serde_json::json!({ "kind": "table", "table": { "cols": [50.0], "rows": [50.0], "cells": [{ "r0": 0, "r1": 0, "c0": 0, "c1": 0, "rotate": rotate, "paras": [] }] } })
        };
        doc["pages"][0]["shapes"][0] = table(0.0);
        assert!(format_needed(&doc) <= before);
        for turn in [90.0, 270.0] {
            doc["pages"][0]["shapes"][0] = table(turn);
            assert_eq!(format_needed(&doc), 23);
            doc["pages"][0]["shapes"][0] = serde_json::json!({ "kind": "group", "children": [table(turn)] });
            assert_eq!(format_needed(&doc), 23);
        }
    }

    #[test]
    fn arrangements_are_kept() {
        let path = std::env::temp_dir().join(format!("opub-arr-{}.opub", std::process::id()));
        let was = doc_with_wordart(136);
        let trip = |doc: &Document| {
            write(doc, &path).unwrap();
            read(&path).unwrap()
        };
        let plain = trip(&was).format;
        let mut doc = was.clone();
        doc.pages[0].shapes[0].border_art = Some(openpub_core::model::BorderArt { tiles: vec![0; 8], size: 16.0, design: Some("stars|#1e88e5".into()), ..Default::default() });
        let back = trip(&doc);
        assert_eq!(back.pages[0].shapes[0].border_art.as_ref().unwrap().design.as_deref(), Some("stars|#1e88e5"));
        assert_eq!(back.format, plain);
        let mut doc = was.clone();
        doc.pages[0].shapes[0].wrap_side = Some("right".into());
        let back = trip(&doc);
        assert_eq!((back.format, back.newer, back.pages[0].shapes[0].wrap_side.as_deref()), (21, None, Some("right")));
        let mut doc = was.clone();
        let w = doc.pages[0].shapes[0].wordart.as_mut().unwrap();
        w.spacing = Some(1.5);
        w.align = Some("left".into());
        let back = trip(&doc);
        let w = back.pages[0].shapes[0].wordart.as_ref().unwrap();
        assert_eq!((back.format, w.spacing, w.align.as_deref()), (21, Some(1.5), Some("left")));
        let _ = std::fs::remove_file(&path);
    }

    /// A texture, or a picture cut to the page or seen through, behind a page (0.4.10): older
    /// versions would stretch it over the page, or draw it at full strength.
    #[test]
    fn page_backgrounds_are_kept() {
        use openpub_core::model::Fill;
        let path = std::env::temp_dir().join(format!("opub-back-{}.opub", std::process::id()));
        let plain = Fill { color: "#eeeeee".into(), opacity: 1.0, image: Some(0), ..Default::default() };
        let mut doc = doc_with_wordart(136);
        doc.images.push(openpub_core::model::Image { mime: "image/png".into(), bytes: vec![1, 2, 3], orientation: 1 });
        for (fill, format) in [
            (Fill { tile: Some([96.0, 96.0]), ..plain.clone() }, 20),
            (Fill { crop: Some([0.0, 0.2, 0.0, 0.2]), ..plain.clone() }, 20),
            (Fill { opacity: 0.4, ..plain.clone() }, 20),
        ] {
            doc.pages[0].background_fill = Some(fill.clone());
            write(&doc, &path).unwrap();
            let back = read(&path).unwrap();
            assert_eq!((back.format, back.newer), (format, None));
            let got = back.pages[0].background_fill.clone().unwrap();
            assert_eq!((got.tile, got.crop, got.opacity, got.image), (fill.tile, fill.crop, fill.opacity, Some(0)));
        }
        // (a picture stretched over the page was there before, and needs no newer version)
        doc.pages[0].background_fill = Some(plain);
        write(&doc, &path).unwrap();
        assert!(read(&path).unwrap().format < 20);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn schemes_are_kept() {
        use openpub_core::model::{Fill, FontScheme, Scheme};
        let path = std::env::temp_dir().join(format!("opub-scheme-{}.opub", std::process::id()));
        let mut doc = doc_with_wordart(136);
        doc.scheme = Some(Scheme { name: "Forest".into(), colors: vec!["#2d5a27".into(); 8] });
        doc.font_scheme = Some(FontScheme { name: "Office".into(), heading: "Cambria".into(), body: "Calibri".into() });
        doc.pages[0].shapes[0].fill = Some(Fill { color: "#2d5a27".into(), sc: Some("1,2+153".into()), ..Default::default() });
        doc.pages[0].background_sc = Some("1y840".into());
        write(&doc, &path).unwrap();
        let back = read(&path).unwrap();
        // (an older OpenPub that drops them shows the same page: no newer format, no warning)
        assert_eq!((back.format, back.newer), (1, None));
        assert_eq!((back.scheme, back.font_scheme), (doc.scheme, doc.font_scheme));
        assert_eq!(back.pages[0].shapes[0].fill.as_ref().unwrap().sc.as_deref(), Some("1,2+153"));
        assert_eq!(back.pages[0].background_sc.as_deref(), Some("1y840"));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn newer_format_is_noticed() {
        let dir = std::env::temp_dir().join(format!("opub-newer-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // written now: this version's format number, and nothing to warn about
        let now = dir.join("now.opub");
        write(&doc_with_wordart(136), &now).unwrap();
        let doc = read(&now).unwrap();
        assert_eq!((doc.format, doc.newer), (1, None));
        // a publication that uses something newer gets the number of the format that has it:
        // highlighting on words is format 2 (an older OpenPub warns before saving over it)
        let mut marked = doc_with_wordart(136);
        let run = openpub_core::model::Run { text: "x".into(), highlight: Some("#ffff00".into()), ..Default::default() };
        let para = openpub_core::model::Para { runs: vec![run], ..Default::default() };
        marked.pages[0].shapes[0].text = Some(openpub_core::model::TextBody { paras: vec![para], ..Default::default() });
        let hl = dir.join("marked.opub");
        write(&marked, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.newer.clone()), (2, None));
        assert_eq!(back.pages[0].shapes[0].text.as_ref().unwrap().paras[0].runs[0].highlight.as_deref(), Some("#ffff00"));
        // a see-through picture is format 3
        let mut faded = doc_with_wordart(136);
        faded.pages[0].shapes[0].transparency = 0.8;
        write(&faded, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.newer.clone(), back.pages[0].shapes[0].transparency), (3, None, 0.8));
        // a kind of underline is format 4
        let mut wavy = doc_with_wordart(136);
        let run = openpub_core::model::Run { text: "x".into(), underline: true, underline_style: Some("wave".into()), ..Default::default() };
        let para = openpub_core::model::Para { runs: vec![run], ..Default::default() };
        wavy.pages[0].shapes[0].text = Some(openpub_core::model::TextBody { paras: vec![para], ..Default::default() });
        write(&wavy, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.newer.clone()), (4, None));
        assert_eq!(back.pages[0].shapes[0].text.as_ref().unwrap().paras[0].runs[0].underline_style.as_deref(), Some("wave"));
        // a picture made lighter in Publisher is format 5
        let mut washed = doc_with_wordart(136);
        washed.pages[0].shapes[0].lum_contrast = 0.3;
        washed.pages[0].shapes[0].lum_bright = 0.35;
        write(&washed, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.newer.clone(), back.pages[0].shapes[0].lum_contrast, back.pages[0].shapes[0].lum_bright), (5, None, 0.3, 0.35));
        // a slanted shadow is format 6
        let mut slanted = doc_with_wordart(136);
        slanted.pages[0].shapes[0].shadow = Some(openpub_core::model::Shadow { matrix: Some([1.0, 0.7, 0.0, 0.5]), origin: Some([0.0, 1.0]), ..Default::default() });
        write(&slanted, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.pages[0].shapes[0].shadow.as_ref().unwrap().matrix), (6, Some([1.0, 0.7, 0.0, 0.5])));
        // no page number on the first page is format 7
        let mut cover = doc_with_wordart(136);
        cover.hide_first_number = true;
        write(&cover, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.hide_first_number), (7, true));
        // an empty picture frame needs no number (an older OpenPub shows its fill and line)
        let mut frame = doc_with_wordart(136);
        frame.pages[0].shapes[0].placeholder = true;
        frame.pages[0].shapes[0].role = Some("caption".into());
        write(&frame, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.pages[0].shapes[0].placeholder, back.pages[0].shapes[0].role.as_deref()), (1, true, Some("caption")));
        // a hidden object is format 8; a locked one needs no number (older ones just don't lock it)
        let mut away = doc_with_wordart(136);
        away.pages[0].shapes[0].locked = true;
        write(&away, &hl).unwrap();
        assert_eq!(read(&hl).unwrap().format, 1);
        away.pages[0].shapes[0].hidden = true;
        write(&away, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.pages[0].shapes[0].hidden, back.pages[0].shapes[0].locked), (8, true, true));
        // page numbers from 5, or i, ii, iii, and a date that updates are format 9
        let mut numbered = doc_with_wordart(136);
        numbered.number_start = 5;
        write(&numbered, &hl).unwrap();
        assert_eq!((read(&hl).unwrap().format, read(&hl).unwrap().number_start), (9, 5));
        let mut dated = doc_with_wordart(136);
        let run = openpub_core::model::Run { text: "#".into(), field: Some("date:d MMMM yyyy".into()), ..Default::default() };
        let para = openpub_core::model::Para { runs: vec![run], ..Default::default() };
        dated.pages[0].shapes[0].text = Some(openpub_core::model::TextBody { paras: vec![para], ..Default::default() });
        write(&dated, &hl).unwrap();
        assert_eq!(read(&hl).unwrap().format, 9);
        // (a link on an object is as old as format 1)
        let mut linked = doc_with_wordart(136);
        linked.pages[0].shapes[0].link = Some("https://example.org/".into());
        write(&linked, &hl).unwrap();
        assert_eq!(read(&hl).unwrap().format, 1);
        // a recoloured picture, and text that is never hyphenated, are format 11
        let mut tinted = doc_with_wordart(136);
        tinted.pages[0].shapes[0].recolor = Some(openpub_core::model::Recolor { color: "#336699".into(), ..Default::default() });
        write(&tinted, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.pages[0].shapes[0].recolor.as_ref().unwrap().color.as_str()), (11, "#336699"));
        let mut whole = doc_with_wordart(136);
        whole.pages[0].shapes[0].text = Some(openpub_core::model::TextBody { no_hyphen: true, ..Default::default() });
        write(&whole, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.pages[0].shapes[0].text.as_ref().unwrap().no_hyphen), (11, true));
        // soft edges and reflections are format 14
        let mut soft = doc_with_wordart(146);
        soft.pages[0].shapes[0].soft_edge = Some(5.0);
        write(&soft, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.pages[0].shapes[0].soft_edge), (14, Some(5.0)));
        let mut mirrored = doc_with_wordart(136);
        mirrored.pages[0].shapes[0].reflection = Some(openpub_core::model::Reflection { size: 0.55, ..Default::default() });
        write(&mirrored, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.pages[0].shapes[0].reflection.as_ref().unwrap().size), (14, 0.55));
        // 3-D on a shape is format 15; WordArt's own depth is as old as format 1
        let depth = || Some(openpub_core::model::Extrude { view: Some(openpub_core::model::View3d { depth: 36.0, ..Default::default() }), ..Default::default() });
        let mut block = doc_with_wordart(136);
        block.pages[0].shapes[0].extrude = depth();
        write(&block, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.pages[0].shapes[0].extrude.as_ref().unwrap().view.as_ref().unwrap().depth), (15, 36.0));
        let mut letters = doc_with_wordart(136);
        letters.pages[0].shapes[0].wordart.as_mut().unwrap().extrude = depth();
        write(&letters, &hl).unwrap();
        assert_eq!(read(&hl).unwrap().format, 1);
        // a glow or a bevel is format 17; a gradient's blend is no reason for a warning
        let mut lit = doc_with_wordart(136);
        lit.pages[0].shapes[0].glow = Some(openpub_core::model::Glow { size: 11.0, ..Default::default() });
        write(&lit, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.pages[0].shapes[0].glow.as_ref().unwrap().size), (17, 11.0));
        let mut cut = doc_with_wordart(136);
        cut.pages[0].shapes[0].bevel = Some(openpub_core::model::Bevel { kind: "slope".into(), ..Default::default() });
        write(&cut, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.pages[0].shapes[0].bevel.as_ref().unwrap().kind.as_str()), (17, "slope"));
        let mut blend = doc_with_wordart(136);
        blend.pages[0].shapes[0].fill = Some(openpub_core::model::Fill { color: "#ff0000".into(), color2: Some("#0000ff".into()), blend: Some("soft".into()), ..Default::default() });
        write(&blend, &hl).unwrap();
        let back = read(&hl).unwrap();
        assert_eq!((back.format, back.pages[0].shapes[0].fill.as_ref().unwrap().blend.as_deref()), (1, Some("soft")));
        // letter shapes, small text above words and a soft shadow on them are format 18
        let words = |change: &dyn Fn(&mut openpub_core::model::Run)| {
            let mut d = doc_with_wordart(136);
            let mut r = openpub_core::model::Run { text: "office".into(), size: 12.0, ..Default::default() };
            change(&mut r);
            d.pages[0].shapes[0].text = Some(openpub_core::model::TextBody { paras: vec![openpub_core::model::Para { runs: vec![r], ..Default::default() }], ..Default::default() });
            write(&d, &hl).unwrap();
            let back = read(&hl).unwrap();
            let run = back.pages[0].shapes[0].text.as_ref().unwrap().paras[0].runs[0].clone();
            (back.format, run)
        };
        let (n, r) = words(&|r| r.letters = Some("-liga,ss07".into()));
        assert_eq!((n, r.letters.as_deref()), (18, Some("-liga,ss07")));
        let (n, r) = words(&|r| r.guide = Some(openpub_core::model::Guide { text: "swyddfa".into(), size: 6.0, ..Default::default() }));
        assert_eq!((n, r.guide.unwrap().text.as_str()), (18, "swyddfa"));
        assert_eq!(words(&|r| r.effect = 4).0, 18);
        assert_eq!(words(&|r| r.effect = 1).0, 1);
        // from a later OpenPub with a higher format number and a field this one doesn't know
        let later = dir.join("later.opub");
        {
            let mut value = serde_json::to_value(doc_with_wordart(136)).unwrap();
            value["format"] = (OPUB_FORMAT + 1).into();
            value["something_new"] = "kept by the newer version only".into();
            let mut zip = zip::ZipWriter::new(std::fs::File::create(&later).unwrap());
            zip.start_file("document.json", zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(value.to_string().as_bytes()).unwrap();
            zip.start_file(VERSION_FILE, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(b"OpenPub 9.8.7\n").unwrap();
            zip.finish().unwrap();
        }
        let doc = read(&later).unwrap();
        assert_eq!(doc.newer.as_deref(), Some("9.8.7"));
        assert_eq!(doc.pages[0].shapes.len(), 1);
        // a recovery copy of it (written by this version) still says so
        let copy = dir.join("copy.opub");
        write(&doc, &copy).unwrap();
        assert_eq!(read(&copy).unwrap().newer.as_deref(), Some("9.8.7"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_the_pictures_in_use_are_saved() {
        use openpub_core::model::*;
        let pic = |b: &[u8], orientation| Image { mime: "image/png".into(), bytes: b.to_vec(), orientation };
        // 0 was deleted, 1 and 3 are the same picture, 4 the same bytes but shown another way, 5 is a border's
        let images = vec![pic(b"gone", 1), pic(b"cat", 1), pic(b"dog", 1), pic(b"cat", 1), pic(b"cat", 6), pic(b"tile", 1)];
        let shape = |i| Shape { image: Some(i), ..Default::default() };
        let mut art = shape(4);
        art.children = vec![shape(2), shape(99)];
        let mut doc = Document { width: 100.0, height: 100.0, images, ..Default::default() };
        doc.pages.push(Page { shapes: vec![shape(3), art, shape(1)], background_fill: Some(Fill { image: Some(5), ..Default::default() }), ..Default::default() });
        doc.masters.push(Master { shapes: vec![shape(2)], ..Default::default() });
        let path = std::env::temp_dir().join(format!("openpub-used-{}.opub", std::process::id()));
        write(&doc, &path).unwrap();
        let back = read(&path).unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(back.images.len(), 4);
        let b = |i: Option<usize>| back.images[i.unwrap()].bytes.clone();
        let s = &back.pages[0].shapes;
        assert_eq!((b(s[0].image), b(s[1].image), b(s[2].image)), (b"cat".to_vec(), b"cat".to_vec(), b"cat".to_vec()));
        assert!(s[0].image == s[2].image && s[0].image != s[1].image && back.images[s[1].image.unwrap()].orientation == 6);
        assert_eq!((b(s[1].children[0].image), b(back.masters[0].shapes[0].image)), (b"dog".to_vec(), b"dog".to_vec()));
        assert_eq!(b(back.pages[0].background_fill.as_ref().unwrap().image), b"tile".to_vec());
        // (what is open keeps its numbers, for Undo)
        assert_eq!(doc.images.len(), 6);
        assert_eq!(room(&doc.images.iter().collect::<Vec<_>>()), 4 + 3 + 3 + 3 + 4);
    }
}
