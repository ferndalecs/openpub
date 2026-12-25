//! The list of recently opened files, kept per user in %LOCALAPPDATA%\OpenPub\recent.json
//! (a JSON array of paths, newest first). The ones pinned to the top (0.4.16) are a list of their
//! own beside it, pinned.json, so that an older OpenPub still reads recent.json.

use std::path::{Path, PathBuf};

/// The folders OpenPub can keep its own files in, best first: the person's profile
/// (%LOCALAPPDATA%\OpenPub), then the temporary folder (%TEMP%\OpenPub) for an account whose
/// profile can't be written to (a broken or redirected profile on a school PC).
pub fn app_dirs() -> Vec<PathBuf> {
    let mut out = Vec::new();
    for var in ["LOCALAPPDATA", "TEMP", "TMP"] {
        if let Some(d) = std::env::var_os(var) {
            let p = PathBuf::from(d).join("OpenPub");
            if !out.contains(&p) {
                out.push(p);
            }
        }
    }
    out
}

/// The first of [`app_dirs`] that can really be written to (made if need be), found once.
pub fn app_dir() -> Option<PathBuf> {
    // (OPENPUB_TEST_OWN: a test of the lists kept there, which must not touch the person's)
    if let Some(d) = test_own() {
        return Some(d);
    }
    static DIR: std::sync::OnceLock<Option<PathBuf>> = std::sync::OnceLock::new();
    DIR.get_or_init(|| app_dirs().into_iter().find(|d| writable(d))).clone()
}

pub fn test_own() -> Option<PathBuf> {
    if cfg!(debug_assertions) { std::env::var_os("OPENPUB_TEST_OWN").map(PathBuf::from).filter(|d| d.is_absolute()) } else { None }
}

/// Whether files can be made in `dir` (made if it isn't there).
pub fn writable(dir: &Path) -> bool {
    if std::fs::create_dir_all(dir).is_err() {
        return false;
    }
    let probe = dir.join(format!(".write-test-{}", std::process::id()));
    let ok = std::fs::write(&probe, b"ok").is_ok();
    let _ = std::fs::remove_file(&probe);
    ok
}

/// The most files that can be pinned.
const MOST_PINNED: usize = 20;
const RECENT: &str = "recent.json";
const PINNED: &str = "pinned.json";

fn read(name: &str) -> Vec<PathBuf> {
    let Some(file) = app_dir().map(|d| d.join(name)) else { return Vec::new() };
    let Ok(text) = std::fs::read_to_string(file) else { return Vec::new() };
    serde_json::from_str::<Vec<String>>(&text).unwrap_or_default().into_iter().map(PathBuf::from).collect()
}

pub fn list() -> Vec<PathBuf> {
    read(RECENT)
}

fn write(name: &str, paths: &[PathBuf]) {
    let Some(file) = app_dir().map(|d| d.join(name)) else { return };
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let names: Vec<String> = paths.iter().map(|p| p.to_string_lossy().to_string()).collect();
    if let Ok(text) = serde_json::to_string_pretty(&names) {
        // (written whole, then put in place: another window reading it never sees half a list)
        let tmp = file.with_extension(format!("json.{}.tmp", std::process::id()));
        if std::fs::write(&tmp, text).is_ok() && std::fs::rename(&tmp, &file).is_err() {
            let _ = std::fs::remove_file(&tmp);
        }
    }
}

fn same(a: &Path, b: &Path) -> bool {
    a.to_string_lossy().eq_ignore_ascii_case(&b.to_string_lossy())
}

/// Puts a file at the top of the list.
pub fn add(path: &Path) {
    // a full path, so the entry still works when the program starts somewhere else
    let path = std::path::absolute(path).unwrap_or_else(|_| path.to_path_buf());
    let mut paths = list();
    paths.retain(|p| !same(p, &path));
    paths.insert(0, path);
    paths.truncate(crate::options::recent_max());
    write(RECENT, &paths);
}

pub fn remove(path: &Path) {
    for name in [RECENT, PINNED] {
        let mut paths = read(name);
        let n = paths.len();
        paths.retain(|p| !same(p, path));
        if paths.len() != n {
            write(name, &paths);
        }
    }
}

/// Keeps a file of the list at its top, or no longer (it is then the newest of the others). False:
/// there are too many already.
pub fn pin(path: &Path, on: bool) -> bool {
    let mut pinned = read(PINNED);
    pinned.retain(|p| !same(p, path));
    if on {
        if pinned.len() >= MOST_PINNED {
            return false;
        }
        pinned.push(path.to_path_buf());
    }
    write(PINNED, &pinned);
    if !on {
        add(path);
    }
    true
}

/// The files for the page: the pinned ones first (in the order they were pinned), then the others.
fn shown(pinned: Vec<PathBuf>, recent: Vec<PathBuf>) -> Vec<(PathBuf, bool)> {
    let others: Vec<PathBuf> = recent.into_iter().filter(|p| !pinned.iter().any(|q| same(p, q))).collect();
    pinned.into_iter().map(|p| (p, true)).chain(others.into_iter().map(|p| (p, false))).collect()
}

pub fn contains(path: &Path) -> bool {
    list().iter().chain(&read(PINNED)).any(|p| same(p, path))
}

/// Cuts the list to the length chosen under File > Options.
pub fn trim() {
    let mut paths = list();
    if paths.len() > crate::options::recent_max() {
        paths.truncate(crate::options::recent_max());
        write(RECENT, &paths);
    }
}

/// The list for the page: name, folder and whether the file is still there.
pub fn json() -> String {
    let items: Vec<serde_json::Value> = shown(read(PINNED), list())
        .iter()
        .map(|(p, pinned)| {
            serde_json::json!({
                "path": p.to_string_lossy(),
                "name": p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
                "folder": p.parent().map(|d| d.to_string_lossy().to_string()).unwrap_or_default(),
                "exists": p.is_file(),
                "pinned": pinned,
            })
        })
        .collect();
    serde_json::Value::Array(items).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pinned_files_come_first_and_once() {
        let p = |l: &[&str]| l.iter().map(PathBuf::from).collect::<Vec<_>>();
        let got = shown(p(&[r"C:\a\Timetable.opub"]), p(&[r"C:\a\Poster.opub", r"c:\A\timetable.opub", r"C:\a\Menu.opub"]));
        let names: Vec<(String, bool)> = got.iter().map(|(p, on)| (p.to_string_lossy().to_string(), *on)).collect();
        assert_eq!(names, [(r"C:\a\Timetable.opub".into(), true), (r"C:\a\Poster.opub".into(), false), (r"C:\a\Menu.opub".into(), false)]);
    }
}
