//! Objects copied in one OpenPub window, for pasting into another.
//!
//! A window's page keeps what was copied in its own memory, which is enough for pasting in the
//! same window. Other windows are other programs running, and the pictures of a publication
//! live in its program, not in its page - so a copy is also written, with its pictures, as a
//! small publication in OpenPub's own folder (`%LOCALAPPDATA%\OpenPub\clipboard`), and read
//! from there, through the same reader as any publication, by the window that pastes.
//!
//! Whether the copy is still what Ctrl+V should paste is told from Windows' clipboard: its
//! "sequence number" goes up every time anything is copied anywhere. It is noted next to the
//! copy just after the page has put the copied words on the clipboard; while the number is
//! still the same, the clipboard still holds that copy. (The page also marks the clipboard
//! with the copy's id, which settles it when a paste brings the mark with it.)
//!
//! Other programs can't use OpenPub's objects. Words and tables the page puts on the clipboard
//! itself, as HTML; anything else goes as a picture, which takes a moment to draw: `give` adds it
//! to what is on the clipboard when it is ready, as long as that is still the same copy (0.4.19).

use std::path::{Path, PathBuf};

use openpub_core::model::{Document, Image};
use serde_json::Value;

/// The most pictures one copy may carry.
const MAX_IMAGES: usize = 400;

/// Which copy is waiting in the folder: its id, and the clipboard's sequence number when it was
/// made (0: not noted yet).
#[derive(Debug, Clone, PartialEq)]
pub struct Meta {
    pub id: String,
    pub seq: u32,
}

/// Where copies are kept: OpenPub's own folder for this user - or, for test runs, a folder of
/// their own (so that a test never touches what the person at the computer has copied).
pub fn dir(testing: bool) -> Option<PathBuf> {
    let d = if testing {
        // (OPENPUB_TEST_CLIP: suites that run side by side have a folder each)
        let own = std::env::var("OPENPUB_TEST_CLIP").ok().filter(|n| good_id(n)).unwrap_or_default();
        std::env::current_dir().ok()?.join("out").join("clipboard-test").join(own)
    } else {
        crate::recent::app_dir()?.join("clipboard")
    };
    std::fs::create_dir_all(&d).ok()?;
    Some(d)
}

/// An id the page made up for a copy: short, letters, digits and hyphens only (it becomes part
/// of a file name).
pub fn good_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 48 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn meta_file(dir: &Path) -> PathBuf {
    dir.join("copy.txt")
}

fn clip_file(dir: &Path, id: &str) -> PathBuf {
    dir.join(format!("copy-{id}.opub"))
}

/// Notes which copy is the current one (before its file is written: a paste that comes at once
/// waits for the file).
pub fn set_current(dir: &Path, id: &str, seq: u32) {
    if good_id(id) {
        let _ = std::fs::write(meta_file(dir), format!("{id}\n{seq}\n"));
    }
}

pub fn current(dir: &Path) -> Option<Meta> {
    let text = std::fs::read_to_string(meta_file(dir)).ok()?;
    let mut lines = text.lines();
    let id = lines.next()?.trim().to_string();
    let seq = lines.next()?.trim().parse().ok()?;
    good_id(&id).then_some(Meta { id, seq })
}

/// Windows' count of changes to the clipboard (0 if it can't be told).
pub fn clipboard_seq() -> u32 {
    #[cfg(windows)]
    {
        // SAFETY: takes no arguments and only reads a counter.
        unsafe { windows_sys::Win32::System::DataExchange::GetClipboardSequenceNumber() }
    }
    #[cfg(not(windows))]
    {
        0
    }
}

/// A picture of copied objects, for other programs: `w` by `h` points, with what it shows in words.
pub struct Picture {
    pub png: Vec<u8>,
    /// The same as a JPEG, when that is much smaller.
    pub jpg: Option<Vec<u8>>,
    pub w: f64,
    pub h: f64,
    pub alt: String,
}

/// HTML as Windows' clipboard keeps it ("HTML Format"): a header says at which byte what begins.
fn html_format(fragment: &str) -> Vec<u8> {
    let (before, after) = ("<html><body>\r\n<!--StartFragment-->", "<!--EndFragment-->\r\n</body></html>");
    let head = |a: usize, b: usize, c: usize, d: usize| format!("Version:0.9\r\nStartHTML:{a:010}\r\nEndHTML:{b:010}\r\nStartFragment:{c:010}\r\nEndFragment:{d:010}\r\n");
    let html = head(0, 0, 0, 0).len();
    let start = html + before.len();
    let end = start + fragment.len();
    let mut out = head(html, end + after.len(), start, end).into_bytes();
    for part in [before, fragment, after, "\0"] {
        out.extend(part.as_bytes());
    }
    out
}

/// What goes on the clipboard for a picture: the names of the formats and their bytes. Word and
/// PowerPoint take the HTML (PowerPoint takes a bare picture only when there are no words with
/// it), painting programs the PNG or the bitmap ("8" is `CF_DIB`).
pub fn formats(p: Picture) -> Option<Vec<(&'static str, Vec<u8>)>> {
    use base64::Engine;
    if !(p.w > 0.0 && p.h > 0.0 && p.w < 1e5 && p.h < 1e5) {
        return None;
    }
    let dib = openpub_core::images::dib(&p.png, p.w)?;
    let png = openpub_core::images::png_sized(p.png, p.w);
    let (mime, data) = match &p.jpg {
        Some(j) => ("image/jpeg", j),
        None => ("image/png", &png),
    };
    let alt: String = p.alt.chars().filter(|c| !c.is_control()).collect::<String>().replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;");
    // (PowerPoint reads only whole numbers of screen dots)
    let dots = |v: f64| (v * 96.0 / 72.0).round().max(1.0) as u32;
    let html = format!("<img width=\"{}\" height=\"{}\" alt=\"{alt}\" src=\"data:{mime};base64,{}\">", dots(p.w), dots(p.h), base64::engine::general_purpose::STANDARD.encode(data));
    Some(vec![("HTML Format", html_format(&html)), ("PNG", png), ("8", dib)])
}

/// Whether this program runs where the person works - and not in a window station of its own, which
/// has a clipboard of its own (tools/clipstation.ps1). A test run may use only the latter.
pub fn at_the_screen() -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::StationsAndDesktops::{GetProcessWindowStation, GetUserObjectInformationW, UOI_NAME};
        let mut name = [0u16; 128];
        let mut need = 0u32;
        // SAFETY: the buffer is as large as is said, and outlives the call.
        let ok = unsafe { GetUserObjectInformationW(GetProcessWindowStation() as _, UOI_NAME, name.as_mut_ptr().cast(), std::mem::size_of_val(&name) as u32, &mut need) };
        ok == 0 || String::from_utf16_lossy(&name).trim_end_matches('\0').eq_ignore_ascii_case("WinSta0")
    }
    #[cfg(not(windows))]
    {
        true
    }
}

/// Adds formats to what the clipboard holds, if its sequence number is still `seq` (nothing has
/// been copied since). Returns the number it has then.
#[cfg(windows)]
pub fn give(seq: u32, list: &[(&'static str, Vec<u8>)]) -> Option<u32> {
    use windows_sys::Win32::Foundation::GlobalFree;
    use windows_sys::Win32::System::DataExchange::{CloseClipboard, OpenClipboard, RegisterClipboardFormatW, SetClipboardData};
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
    if seq == 0 || clipboard_seq() != seq {
        return None;
    }
    // (another program may be looking at it: it is asked for again for a second)
    // SAFETY: no window is named, and it is closed below on every way out.
    let open = (0..40).any(|i| {
        if i > 0 {
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
        unsafe { OpenClipboard(std::ptr::null_mut()) != 0 }
    });
    if !open {
        return None;
    }
    let mut given = false;
    if clipboard_seq() == seq {
        for (name, bytes) in list {
            let format = name.parse::<u32>().unwrap_or_else(|_| {
                let wide: Vec<u16> = name.encode_utf16().chain([0]).collect();
                // SAFETY: a string that ends with a 0.
                unsafe { RegisterClipboardFormatW(wide.as_ptr()) }
            });
            if format == 0 || bytes.is_empty() {
                continue;
            }
            // SAFETY: the block is as large as what is copied into it; Windows owns it once it has
            // been taken, and otherwise it is freed here.
            unsafe {
                let block = GlobalAlloc(GMEM_MOVEABLE, bytes.len());
                if block.is_null() {
                    continue;
                }
                let to = GlobalLock(block);
                if to.is_null() {
                    GlobalFree(block);
                    continue;
                }
                std::ptr::copy_nonoverlapping(bytes.as_ptr(), to.cast::<u8>(), bytes.len());
                GlobalUnlock(block);
                if SetClipboardData(format, block as _).is_null() {
                    GlobalFree(block);
                } else {
                    given = true;
                }
            }
        }
    }
    // SAFETY: it was opened above.
    unsafe { CloseClipboard() };
    // (read now, not before: the number goes up once more as it closes, for the formats Windows
    // makes itself from the bitmap)
    given.then(clipboard_seq)
}

#[cfg(not(windows))]
pub fn give(_seq: u32, _list: &[(&'static str, Vec<u8>)]) -> Option<u32> {
    None
}

/// Calls `f` for every number in `v` that says which picture is meant (`image` of a shape or a
/// fill, `tiles` of a picture border), with a place to put another number - or none.
pub fn each_image(v: &mut Value, f: &mut dyn FnMut(usize) -> Option<usize>) {
    match v {
        Value::Array(a) => a.iter_mut().for_each(|x| each_image(x, f)),
        Value::Object(o) => {
            for (k, x) in o.iter_mut() {
                if k == "image" {
                    if let Some(i) = x.as_u64() {
                        *x = f(i as usize).map(Value::from).unwrap_or(Value::Null);
                        continue;
                    }
                }
                if k == "tiles" {
                    if let Value::Array(tiles) = x {
                        // (a border with a picture missing can't be drawn: it loses them all)
                        let new: Vec<Option<usize>> = tiles.iter().map(|t| t.as_u64().and_then(|i| f(i as usize))).collect();
                        *x = if new.iter().all(Option::is_some) { Value::Array(new.into_iter().flatten().map(Value::from).collect()) } else { Value::Array(Vec::new()) };
                        continue;
                    }
                }
                each_image(x, f);
            }
        }
        _ => {}
    }
}

/// The copied objects (the page's JSON: a publication of one page) with just the pictures they
/// use, numbered from 0. `images` gives the pictures of the publication they were copied from.
pub fn pack(doc_json: &str, images: &dyn Fn(usize) -> Option<Image>) -> Result<Document, String> {
    let mut value: Value = serde_json::from_str(doc_json).map_err(|e| format!("the copy couldn't be read: {e}"))?;
    let mut kept: Vec<Image> = Vec::new();
    let mut map: std::collections::HashMap<usize, Option<usize>> = std::collections::HashMap::new();
    each_image(&mut value, &mut |old| {
        *map.entry(old).or_insert_with(|| {
            if kept.len() >= MAX_IMAGES {
                return None;
            }
            images(old).map(|img| {
                kept.push(img);
                kept.len() - 1
            })
        })
    });
    let mut doc: Document = serde_json::from_value(value).map_err(|e| format!("the copy couldn't be read: {e}"))?;
    doc.pages.truncate(1);
    doc.images = kept;
    Ok(doc)
}

/// Writes a copy to the folder, and clears out older ones.
pub fn write(dir: &Path, id: &str, doc: &Document) -> Result<(), String> {
    if !good_id(id) {
        return Err("not a copy's id".into());
    }
    let target = clip_file(dir, id);
    crate::opub::write(doc, &target)?;
    if let Ok(list) = std::fs::read_dir(dir) {
        for f in list.flatten() {
            let p = f.path();
            let name = f.file_name().to_string_lossy().to_string();
            if p != target && name.starts_with("copy-") && (name.ends_with(".opub") || name.ends_with(".tmp")) {
                let _ = std::fs::remove_file(p);
            }
        }
    }
    Ok(())
}

/// Reads the copy with this id (waiting a little for a copy still being written). The objects
/// come back as the shapes of the one page, with their pictures in `images`.
pub fn read(dir: &Path, id: &str) -> Result<Document, String> {
    if !good_id(id) {
        return Err("not a copy's id".into());
    }
    let file = clip_file(dir, id);
    for _ in 0..40 {
        if file.is_file() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    let mut doc = crate::opub::read(&file)?;
    doc.pages.truncate(1);
    if doc.pages.is_empty() || doc.images.len() > MAX_IMAGES {
        return Err("the copy is damaged".into());
    }
    Ok(doc)
}

/// The copied objects as JSON for a page whose publication already has `offset` pictures: the
/// copy's pictures follow them, so every picture number moves up by `offset`.
pub fn shapes_json(doc: &Document, offset: usize) -> Value {
    let mut shapes = serde_json::to_value(doc.pages.first().map(|p| p.shapes.clone()).unwrap_or_default()).unwrap_or(Value::Array(Vec::new()));
    let n = doc.images.len();
    each_image(&mut shapes, &mut |i| (i < n).then_some(i + offset));
    shapes
}

/// How tall the lines of the copy's fonts are, for a publication that hasn't met them.
pub fn fonts_json(doc: &Document) -> Value {
    let fonts: serde_json::Map<String, Value> =
        openpub_core::fonts::used(doc).into_iter().filter_map(|f| openpub_core::fonts::metrics(&f).and_then(|m| serde_json::to_value(m).ok()).map(|m| (f, m))).collect();
    Value::Object(fonts)
}

/// Copies left in the folder for more than a day are thrown away (at start-up).
pub fn tidy(dir: &Path) {
    let old = |p: &Path| p.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age.as_secs() > 24 * 3600);
    if let Ok(list) = std::fs::read_dir(dir) {
        for f in list.flatten() {
            let p = f.path();
            if f.file_name().to_string_lossy().starts_with("copy") && old(&p) {
                let _ = std::fs::remove_file(p);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use openpub_core::model::{Fill, Page, Shape};

    fn picture(n: u8) -> Image {
        // (the smallest PNG there is, with a byte on the end to tell them apart)
        let mut bytes = vec![
            0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, b'I', b'H', b'D', b'R', 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0x0d, b'I', b'D', b'A', b'T',
            0x78, 0x9c, 0x63, 0xf8, 0xcf, 0xc0, 0xf0, 0x1f, 0, 5, 0, 1, 0xff, 0x89, 0x99, 0x3d, 0x1d, 0, 0, 0, 0, b'I', b'E', b'N', b'D', 0xae, 0x42, 0x60, 0x82,
        ];
        bytes.push(n);
        Image { mime: "image/png".into(), orientation: 1, bytes }
    }

    #[test]
    fn ids() {
        assert!(good_id("m5x2k1-9fj3k2a1"));
        assert!(!good_id(""));
        assert!(!good_id("..\\..\\evil"));
        assert!(!good_id("a/b"));
        assert!(!good_id(&"a".repeat(49)));
    }

    #[test]
    fn a_picture_for_other_programs() {
        let png = openpub_core::images::squares_png(2, &[true, false, false, true], 10, 0).unwrap();
        let list = formats(Picture { png: png.clone(), jpg: None, w: 72.0, h: 72.0, alt: "A \"red\" <b> caf\u{e9}".into() }).unwrap();
        let html = String::from_utf8(list[0].1.clone()).unwrap();
        let at = |k: &str| html.split(k).nth(1).unwrap()[..10].parse::<usize>().unwrap();
        // (the offsets are bytes)
        let bytes = &list[0].1;
        let part = std::str::from_utf8(&bytes[at("StartFragment:")..at("EndFragment:")]).unwrap();
        assert!(part.starts_with("<img width=\"96\" height=\"96\" alt=\"A &quot;red&quot; &lt;b&gt; caf\u{e9}\" src=\"data:image/png;base64,") && part.ends_with("\">"), "{part}");
        assert!(bytes[at("StartHTML:")..].starts_with(b"<html>") && bytes[..at("EndHTML:")].ends_with(b"</html>"));
        // the PNG says how large it is, and is still the same picture
        assert_eq!(list[1].0, "PNG");
        assert!(list[1].1.windows(4).any(|w| w == b"pHYs"));
        assert_eq!(openpub_core::images::rgba(&list[1].1).unwrap(), openpub_core::images::rgba(&png).unwrap());
        // the bitmap: 20 dots in an inch are 787 to the metre
        let dib = &list[2].1;
        assert_eq!((i32::from_le_bytes(dib[4..8].try_into().unwrap()), i32::from_le_bytes(dib[24..28].try_into().unwrap()), dib.len()), (20, 787, 40 + 60 * 20));
        assert!(formats(Picture { png, jpg: None, w: 0.0, h: 72.0, alt: String::new() }).is_none());
        assert!(formats(Picture { png: b"no picture".to_vec(), jpg: None, w: 72.0, h: 72.0, alt: String::new() }).is_none());
    }

    #[test]
    fn a_copy_takes_only_its_pictures_and_gives_them_back_renumbered() {
        let dir = std::env::temp_dir().join(format!("opub-clip-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // a publication with five pictures; the copy uses numbers 3 and 1 (one of them twice),
        // and names one that doesn't exist
        let all: Vec<Image> = (0..5).map(picture).collect();
        let shapes = vec![
            Shape { kind: "picture".into(), image: Some(3), w: 10.0, h: 10.0, ..Default::default() },
            Shape { kind: "shape".into(), fill: Some(Fill { image: Some(1), ..Default::default() }), w: 10.0, h: 10.0, ..Default::default() },
            Shape { kind: "picture".into(), image: Some(3), w: 5.0, h: 5.0, ..Default::default() },
            Shape { kind: "picture".into(), image: Some(77), w: 5.0, h: 5.0, ..Default::default() },
        ];
        let page = Document { width: 595.0, height: 842.0, pages: vec![Page { shapes, ..Default::default() }], ..Default::default() };
        let json = serde_json::to_string(&page).unwrap();
        let packed = pack(&json, &|i| all.get(i).cloned()).unwrap();
        assert_eq!(packed.images.len(), 2);
        assert_eq!(packed.images[0].bytes.last(), Some(&3));
        assert_eq!(packed.images[1].bytes.last(), Some(&1));
        let s = &packed.pages[0].shapes;
        assert_eq!((s[0].image, s[1].fill.as_ref().unwrap().image, s[2].image, s[3].image), (Some(0), Some(1), Some(0), None));

        set_current(&dir, "abc-1", 0);
        write(&dir, "abc-1", &packed).unwrap();
        assert_eq!(current(&dir), Some(Meta { id: "abc-1".into(), seq: 0 }));
        set_current(&dir, "abc-1", 42);
        assert_eq!(current(&dir).unwrap().seq, 42);
        let back = read(&dir, "abc-1").unwrap();
        assert_eq!(back.images.len(), 2);
        assert_eq!(back.images[0].bytes, packed.images[0].bytes);
        // pasted into a publication that has ten pictures already
        let v = shapes_json(&back, 10);
        assert_eq!((v[0]["image"].as_u64(), v[1]["fill"]["image"].as_u64(), v[2]["image"].as_u64()), (Some(10), Some(11), Some(10)));
        assert!(v[3].get("image").map_or(true, Value::is_null));

        // a newer copy clears the older one away
        write(&dir, "abc-2", &packed).unwrap();
        assert!(!clip_file(&dir, "abc-1").exists() && clip_file(&dir, "abc-2").exists());
        assert!(read(&dir, "..\\abc-2").is_err());
        std::fs::remove_dir_all(&dir).ok();
    }
}
