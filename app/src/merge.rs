//! Mail merge (0.3.80): the finished copies open in a window of their own.
//!
//! The page puts each person's words into copies of the pages (web/merge.js); the result is a
//! publication like any other. As with Publisher's "Merge to New Publication" it opens in a
//! second OpenPub window, untitled, and the one it was made from stays as it is. It gets there
//! as a file in OpenPub's own folder, `%LOCALAPPDATA%\OpenPub\merge`, which the new window
//! deletes as soon as it has read it: it holds the people's names.

use openpub_core::model::Image;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// The pictures of a merge (0.4.4) are kept apart from the publication's own and numbered from
/// here, so that saving the publication can never put a class's photos in it.
pub const FIRST_PICTURE: usize = 1_000_000;
/// All of them together, made as small as they are shown.
const MOST_BYTES: usize = 400 * 1024 * 1024;

/// Finds the pictures a list names in `folder` (not in folders inside it). A list may say
/// "Hills.jpg", just "Hills", or where the picture was on another computer: only the name counts,
/// in capitals or not. With no picture of exactly that name, one of another kind will do.
pub fn find_pictures(folder: &Path, names: &[String]) -> Vec<Option<PathBuf>> {
    let (mut whole, mut stems): (HashMap<String, PathBuf>, HashMap<String, PathBuf>) = Default::default();
    let mut files: Vec<PathBuf> = std::fs::read_dir(folder).into_iter().flatten().flatten().map(|f| f.path()).filter(|p| crate::is_picture(p) && p.is_file()).collect();
    files.sort();
    for p in files {
        let low = |s: Option<&std::ffi::OsStr>| s.map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
        stems.entry(low(p.file_stem())).or_insert_with(|| p.clone());
        whole.insert(low(p.file_name()), p);
    }
    names
        .iter()
        .map(|n| {
            let name = n.rsplit(['/', '\\']).next().unwrap_or("").trim().to_lowercase();
            if name.is_empty() {
                return None;
            }
            let stem = Path::new(&name).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
            let kind = crate::is_picture(Path::new(&name));
            whole.get(&name).or_else(|| stems.get(&name)).or_else(|| stems.get(&stem).filter(|_| kind)).cloned()
        })
        .collect()
}

/// Reads those pictures, none bigger than `max` pixels on its longer side, a few at a time.
/// `None`: there is no such picture; `Err`: it can't be read.
#[allow(clippy::type_complexity)]
pub fn read_pictures(files: &[Option<PathBuf>], max: u32, read: &(dyn Fn(&Path) -> Result<(Image, u32, u32), String> + Sync)) -> Vec<Option<Result<(Image, u32, u32), String>>> {
    use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
    let (next, total) = (AtomicUsize::new(0), AtomicUsize::new(0));
    let done = std::sync::Mutex::new((0..files.len()).map(|_| None).collect::<Vec<_>>());
    let workers = std::thread::available_parallelism().map_or(2, |n| n.get()).clamp(1, 4);
    std::thread::scope(|s| {
        for _ in 0..workers {
            s.spawn(|| loop {
                let i = next.fetch_add(1, Relaxed);
                let Some(file) = files.get(i) else { break };
                let Some(p) = file else { continue };
                let got = if total.load(Relaxed) > MOST_BYTES {
                    Err("There are too many pictures for one merge. Use a shorter list.".to_string())
                } else {
                    let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
                    read(p).map_err(|e| if e.contains(&name) { e } else { format!("{name}: {e}") }).map(|(mut img, w, h)| {
                        if let Ok(Some((mime, bytes))) = std::panic::catch_unwind(|| openpub_core::images::fit(&img.bytes, max)) {
                            img = Image { mime: mime.into(), bytes, orientation: 1 };
                        }
                        total.fetch_add(img.bytes.len(), Relaxed);
                        (img, w, h)
                    })
                };
                if let Ok(mut d) = done.lock() {
                    d[i] = Some(got);
                }
            });
        }
    });
    done.into_inner().unwrap_or_default()
}

/// The finished copies with only the pictures they use, numbered from 0: the publication's own
/// (`own`) and the merge's (`merged`, from [`FIRST_PICTURE`]).
pub fn with_pictures(json: &str, own: &[Image], merged: &[Image]) -> Result<(String, Vec<Image>), String> {
    let mut value: serde_json::Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
    let (mut kept, mut map) = (Vec::new(), HashMap::new());
    crate::clip::each_image(&mut value, &mut |old| {
        *map.entry(old).or_insert_with(|| {
            let img = if old >= FIRST_PICTURE { merged.get(old - FIRST_PICTURE) } else { own.get(old) }?;
            kept.push(img.clone());
            Some(kept.len() - 1)
        })
    });
    Ok((value.to_string(), kept))
}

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
    fn finds_pictures_by_name() {
        let dir = std::env::temp_dir().join(format!("openpub-mergepics-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("more")).unwrap();
        for f in ["Hills.JPG", "Siân Jones.png", "both.gif", "both.png", "list.xlsx", "J. Smith.jpg", "more/Deep.jpg"] {
            std::fs::write(dir.join(f), b"x").unwrap();
        }
        let ask = ["hills.jpg", "Hills", r"C:\Users\Someone\Pictures\Hills.jpg", "siân jones", "both.png", "BOTH", "Hills.png", "list.xlsx", "Deep", "", "..", "J. Smith", "x/../Hills.jpg", "J. Jones"];
        let got: Vec<Option<String>> = find_pictures(&dir, &ask.map(String::from)).into_iter().map(|p| p.map(|p| p.file_name().unwrap().to_string_lossy().to_string())).collect();
        let h = Some("Hills.JPG");
        let want = [h, h, h, Some("Siân Jones.png"), Some("both.png"), Some("both.gif"), h, None, None, None, None, Some("J. Smith.jpg"), h, None];
        assert_eq!(got, want.map(|w| w.map(String::from)));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn copies_keep_only_the_pictures_they_use() {
        let img = |b: u8| Image { mime: "image/png".into(), bytes: vec![b], orientation: 1 };
        let json = format!(r#"{{"pages":[{{"shapes":[{{"image":{}}},{{"image":1,"fill":{{"image":{}}}}},{{"image":{}}}]}}]}}"#, FIRST_PICTURE + 1, FIRST_PICTURE + 1, FIRST_PICTURE + 9);
        let (out, kept) = with_pictures(&json, &[img(1), img(2)], &[img(10), img(11)]).unwrap();
        assert_eq!(kept.iter().map(|i| i.bytes[0]).collect::<Vec<_>>(), [11, 2]);
        let out: serde_json::Value = serde_json::from_str(&out).unwrap();
        assert_eq!(out, serde_json::json!({ "pages": [{ "shapes": [{ "image": 0 }, { "image": 1, "fill": { "image": 0 } }, { "image": null }] }] }));
    }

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
