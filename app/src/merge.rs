//! Mail merge (0.3.80): the finished copies open in a window of their own.
//!
//! The page puts each person's words into copies of the pages (web/merge.js); the result is a
//! publication like any other. As with Publisher's "Merge to New Publication" it opens in a
//! second OpenPub window, untitled, and the one it was made from stays as it is. It gets there
//! as a file in OpenPub's own folder, `%LOCALAPPDATA%\OpenPub\merge`, which the new window
//! deletes as soon as it has read it: it holds the people's names.

use std::path::{Path, PathBuf};

/// Where the copies wait for the new window (test runs: a folder under out/).
pub fn dir(testing: bool) -> Option<PathBuf> {
    let d = if testing { std::env::current_dir().ok()?.join("out").join("merge-test") } else { crate::recent::app_dir()?.join("merge") };
    std::fs::create_dir_all(&d).ok()?;
    Some(d)
}

/// The file for the copies of the publication called `name`, in a folder of its own.
pub fn target(dir: &Path, name: &str) -> Result<PathBuf, String> {
    let stem = crate::templates::file_name_of(name).unwrap_or_else(|| "Publication".into());
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|t| t.as_millis()).unwrap_or(0);
    let own = dir.join(format!("m{}-{stamp}", std::process::id()));
    std::fs::create_dir_all(&own).map_err(|e| e.to_string())?;
    Ok(own.join(format!("{stem} - copies.opub")))
}

/// Whether `p` is such a file: directly in one of the folders `target` makes in `dir`.
pub fn is_copy(dir: &Path, p: &Path) -> bool {
    let (Ok(dir), Ok(p)) = (dir.canonicalize(), p.canonicalize()) else { return false };
    p.extension().is_some_and(|e| e == "opub")
        && p.parent().is_some_and(|own| own.parent() == Some(dir.as_path()) && own.file_name().is_some_and(|n| n.to_string_lossy().starts_with('m')))
}

/// Whether `p` is a file of copies waiting to be read (test runs have a folder of their own).
pub fn waiting(p: &Path) -> bool {
    dir(false).is_some_and(|d| is_copy(&d, p)) || (cfg!(debug_assertions) && dir(true).is_some_and(|d| is_copy(&d, p)))
}

/// Deletes such a file and its folder.
pub fn remove(p: &Path) {
    let _ = std::fs::remove_file(p);
    if let Some(own) = p.parent() {
        let _ = std::fs::remove_dir(own); // (only when it is empty)
    }
}

/// Copies whose window never opened are deleted after an hour (at start-up).
pub fn tidy(dir: &Path) {
    let Ok(list) = std::fs::read_dir(dir) else { return };
    for own in list.flatten().map(|f| f.path()).filter(|p| p.is_dir()) {
        for f in std::fs::read_dir(&own).into_iter().flatten().flatten().map(|f| f.path()) {
            let old = f.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age.as_secs() > 3600);
            if old && is_copy(dir, &f) {
                remove(&f);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_its_own_files() {
        let dir = std::env::temp_dir().join(format!("openpub-merge-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = target(&dir, "Sports: day?").unwrap();
        assert_eq!(f.file_name().unwrap().to_string_lossy(), "Sports day - copies.opub");
        assert!(!is_copy(&dir, &f)); // (not written yet)
        std::fs::write(&f, b"x").unwrap();
        assert!(is_copy(&dir, &f));
        let beside = dir.join("mine.opub");
        std::fs::write(&beside, b"x").unwrap();
        assert!(!is_copy(&dir, &beside));
        tidy(&dir);
        assert!(f.exists()); // (it is new)
        remove(&f);
        assert!(!f.parent().unwrap().exists() && beside.exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
