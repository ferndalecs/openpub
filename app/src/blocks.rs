//! Page parts of one's own (0.3.84), like Publisher's "Save as Building Block": objects saved
//! under a name, to be put on any page of any publication from Insert > Page parts.
//!
//! A part is a small publication of one page holding the objects and their pictures (made by
//! clip.rs, as for copying between windows), one `.opub` file for each, called what the part is called:
//!   * the person's own:  %APPDATA%\OpenPub\Page parts   (the part of a profile that follows
//!     somebody from one school PC to another), or OpenPub's own folder where that can't be written;
//!   * the school's:      "Page parts" in the template folder (templates.rs). Everybody can use
//!     them; whoever may write there (staff) can add and delete them.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use openpub_core::model::{Document, Image};
use serde_json::{json, Value};

/// The most parts of one folder that are shown, and the biggest file that is read.
const MAX_PARTS: usize = 100;
const MAX_FILE: u64 = 40 * 1024 * 1024;
const FOLDER: &str = "Page parts";

#[derive(Debug, Clone, PartialEq)]
pub struct Part {
    pub id: String,
    pub name: String,
    pub school: bool,
    file: PathBuf,
}

/// The folders a person's own parts may be in, best first (test runs have one of their own).
fn own_folders(testing: bool) -> Vec<PathBuf> {
    if testing {
        return std::env::current_dir().map(|d| vec![d.join("out").join("parts-test")]).unwrap_or_default();
    }
    let mut out: Vec<PathBuf> = std::env::var_os("APPDATA").map(|d| PathBuf::from(d).join("OpenPub").join(FOLDER)).into_iter().collect();
    out.extend(crate::recent::app_dir().map(|d| d.join(FOLDER)));
    out
}

fn school_folder() -> Option<PathBuf> {
    crate::templates::folder().map(|d| d.join(FOLDER))
}

/// Whether this person may add to the school's parts.
fn school_writable() -> bool {
    // (asked of the template folder, so that looking makes no folder)
    crate::templates::folder().is_some_and(|d| {
        let parts = d.join(FOLDER);
        crate::recent::writable(if parts.is_dir() { &parts } else { &d })
    })
}

/// The parts in a folder, by name. The id is the file's name in hex: a part is only ever found
/// by looking it up in this list, so an id can't lead outside the folder.
fn list_in(dir: &Path, school: bool) -> Vec<Part> {
    let mut out: Vec<Part> = std::fs::read_dir(dir)
        .map(|d| {
            d.flatten()
                .map(|e| e.path())
                .filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("opub")) && p.metadata().is_ok_and(|m| m.is_file() && m.len() <= MAX_FILE))
                .filter_map(|file| {
                    let whole = file.file_name()?.to_str()?;
                    let hex: String = whole.bytes().map(|b| format!("{b:02x}")).collect();
                    Some(Part { id: format!("{}-{hex}", if school { "s" } else { "u" }), name: crate::templates::name(&file), school, file })
                })
                .collect()
        })
        .unwrap_or_default();
    out.sort_by_key(|p| p.name.to_lowercase());
    out.truncate(MAX_PARTS);
    out
}

/// The person's parts, then the school's.
pub fn list(testing: bool) -> Vec<Part> {
    let mut out: Vec<Part> = Vec::new();
    for d in own_folders(testing) {
        for p in list_in(&d, false) {
            if !out.iter().any(|q| q.id == p.id) {
                out.push(p);
            }
        }
    }
    out.extend(school_folder().map(|d| list_in(&d, true)).unwrap_or_default());
    out
}

fn find(testing: bool, id: &str) -> Option<Part> {
    list(testing).into_iter().find(|p| p.id == id)
}

/// Says when a file has changed.
fn stamp(file: &Path) -> Option<u64> {
    use std::hash::{Hash, Hasher};
    let m = file.metadata().ok()?;
    let mut h = std::collections::hash_map::DefaultHasher::new();
    (m.modified().ok()?, m.len()).hash(&mut h);
    Some(h.finish() >> 12)
}

type Read = HashMap<PathBuf, (u64, Arc<Document>)>;
fn cache() -> &'static Mutex<Read> {
    static CACHE: OnceLock<Mutex<Read>> = OnceLock::new();
    CACHE.get_or_init(Default::default)
}

/// A part's file, read once for as long as it stays the same.
fn open(part: &Part) -> Option<(u64, Arc<Document>)> {
    let now = stamp(&part.file)?;
    if let Some(hit) = cache().lock().unwrap().get(&part.file).filter(|(s, _)| *s == now) {
        return Some(hit.clone());
    }
    let doc = std::panic::catch_unwind(|| crate::opub::read(&part.file)).ok()?.ok()?;
    if doc.pages.first().is_none_or(|p| p.shapes.is_empty()) {
        return None;
    }
    let kept = (now, Arc::new(doc));
    cache().lock().unwrap().insert(part.file.clone(), kept.clone());
    Some(kept)
}

/// For the page: { parts: [{ id, name, school, stamp, shapes, fonts }], school: may add to the
/// school's }. A file that can't be read is left out.
pub fn json(testing: bool) -> Value {
    let parts: Vec<Value> = list(testing)
        .iter()
        .filter_map(|p| {
            let (stamp, doc) = open(p)?;
            Some(json!({ "id": p.id, "name": p.name, "school": p.school, "stamp": stamp.to_string(), "shapes": crate::clip::shapes_json(&doc, 0), "fonts": crate::clip::fonts_json(&doc) }))
        })
        .collect();
    json!({ "parts": parts, "school": school_writable() })
}

/// Picture `n` of a part ("<id>/<n>"), for its small picture in the menu. (Only parts that have
/// been listed: nothing is read from a disk or the network here.)
pub fn image(path: &str) -> Option<Image> {
    let (id, n) = path.split_once('/')?;
    let n: usize = n.parse().ok()?;
    let c = cache().lock().unwrap();
    let hex: String = id.get(2..)?.into();
    let school = id.starts_with("s-");
    let at = school_folder();
    c.iter()
        .find(|(f, _)| {
            let same = f.file_name().and_then(|x| x.to_str()).is_some_and(|x| x.bytes().map(|b| format!("{b:02x}")).collect::<String>() == hex);
            same && (f.parent() == at.as_deref()) == school
        })
        .and_then(|(_, (_, d))| d.images.get(n).cloned())
}

/// A part's objects and pictures, to put on a page.
pub fn take(testing: bool, id: &str) -> Result<Document, String> {
    let part = find(testing, id).ok_or("This page part isn't there any more.")?;
    let (_, doc) = open(&part).ok_or("This page part can't be read.")?;
    Ok((*doc).clone())
}

/// Saves a part under a name (over one of the same name). Returns the name it got.
pub fn save(testing: bool, name: &str, school: bool, doc: &Document) -> Result<String, String> {
    let clean = crate::templates::file_name_of(name).ok_or("That can't be the name of a page part.")?;
    if doc.pages.first().is_none_or(|p| p.shapes.is_empty()) {
        return Err("There is nothing to save.".into());
    }
    let dir = if school { school_folder() } else { own_folders(testing).into_iter().find(|d| crate::recent::writable(d)) };
    let dir = dir.ok_or("There is no folder to save page parts in.")?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("The part couldn't be saved: {e}"))?;
    let target = dir.join(format!("{clean}.opub"));
    if !target.exists() && list_in(&dir, school).len() >= MAX_PARTS {
        return Err(format!("There are {MAX_PARTS} page parts already: delete one first."));
    }
    crate::opub::write(doc, &target).map_err(|e| format!("The part couldn't be saved: {e}"))?;
    if target.metadata().is_ok_and(|m| m.len() > MAX_FILE) {
        let _ = std::fs::remove_file(&target);
        return Err("The pictures in this part are too large. Save it with smaller ones.".into());
    }
    Ok(clean)
}

pub fn delete(testing: bool, id: &str) -> Result<String, String> {
    let part = find(testing, id).ok_or("This page part isn't there any more.")?;
    std::fs::remove_file(&part.file).map_err(|e| format!("The part couldn't be deleted: {e}"))?;
    cache().lock().unwrap().remove(&part.file);
    Ok(part.name)
}

/// Gives a part another name. Returns the old name, the new one and the new id.
pub fn rename(testing: bool, id: &str, name: &str) -> Result<(String, String, String), String> {
    let all = list(testing);
    let part = all.iter().find(|p| p.id == id).ok_or("This page part isn't there any more.")?;
    let clean = crate::templates::file_name_of(name).ok_or("That can't be the name of a page part.")?;
    let file = rename_in(part, &clean, &all)?;
    // (its id is its file's name)
    let id = list(testing).into_iter().find(|p| p.file == file).map(|p| p.id).unwrap_or_default();
    Ok((part.name.clone(), clean, id))
}
fn rename_in(part: &Part, clean: &str, all: &[Part]) -> Result<PathBuf, String> {
    let lower = clean.to_lowercase();
    let target = part.file.with_file_name(format!("{clean}.opub"));
    // (Windows renames over a file of that name without a word. A change of capitals only is the same file)
    let itself = part.name.to_lowercase() == lower;
    if all.iter().any(|p| p.id != part.id && p.school == part.school && p.name.to_lowercase() == lower) || (!itself && target.exists()) {
        return Err(format!("There is already a page part called \"{clean}\"."));
    }
    std::fs::rename(&part.file, &target).map_err(|e| format!("The part couldn't be renamed: {e}"))?;
    cache().lock().unwrap().remove(&part.file);
    Ok(target)
}

#[cfg(test)]
mod tests {
    use super::*;
    use openpub_core::model::{Page, Shape};

    #[test]
    fn parts_are_kept_as_files_in_one_folder() {
        let dir = std::env::temp_dir().join(format!("opub-parts-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("Old")).unwrap();
        let shape = Shape { kind: "shape".into(), w: 10.0, h: 10.0, ..Default::default() };
        let doc = Document { width: 595.0, height: 842.0, pages: vec![Page { shapes: vec![shape], ..Default::default() }], ..Default::default() };
        crate::opub::write(&doc, &dir.join("School address.opub")).unwrap();
        crate::opub::write(&doc, &dir.join("Old").join("Hidden.opub")).unwrap();
        std::fs::write(dir.join("broken.opub"), b"not a publication").unwrap();
        std::fs::write(dir.join("notes.txt"), b"x").unwrap();
        let list = list_in(&dir, true);
        assert_eq!(list.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["broken", "School address"]);
        assert!(list.iter().all(|p| p.school && p.id.starts_with("s-") && p.id[2..].bytes().all(|b| b.is_ascii_hexdigit())));
        assert!(open(&list[0]).is_none(), "a damaged part is left out");
        let (a, first) = open(&list[1]).unwrap();
        assert_eq!(first.pages[0].shapes.len(), 1);
        assert!(Arc::ptr_eq(&first, &open(&list[1]).unwrap().1), "read once");
        // another part saved over it is noticed
        let mut two = doc.clone();
        two.pages[0].shapes.push(Shape { kind: "shape".into(), w: 5.0, h: 5.0, ..Default::default() });
        crate::opub::write(&two, &list[1].file).unwrap();
        let (b, again) = open(&list[1]).unwrap();
        assert!(a != b && again.pages[0].shapes.len() == 2);
        // renamed: the same part under another name, never over one that is there
        assert!(rename_in(&list[1], "Broken", &list).is_err());
        assert!(rename_in(&list[1], "BROKEN", &[]).is_err(), "nor one that came since the list was made");
        assert!(dir.join("broken.opub").metadata().unwrap().len() == 17 && list[1].file.exists());
        let file = rename_in(&list[1], "school ADDRESS", &list).unwrap();
        let list = list_in(&dir, true);
        assert_eq!(list.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["broken", "school ADDRESS"], "capitals only");
        assert_eq!(list[1].file, file);
        rename_in(&list[1], "Swyddfa'r ysgol", &list).unwrap();
        let list = list_in(&dir, true);
        assert_eq!(list.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["broken", "Swyddfa'r ysgol"]);
        assert_eq!(open(&list[1]).unwrap().1.pages[0].shapes.len(), 2);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
