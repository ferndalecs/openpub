//! Recovery copies: while a publication has unsaved changes, a copy of it is written every so
//! often, so the work isn't lost if OpenPub or the computer stops before it is saved.
//!
//! The copy is a hidden OpenPub document next to the publication (`~$<name>.recovery.opub`):
//! on school computers the user's profile may be wiped at log-off, but the folder the work is
//! in usually survives. A new publication that has never been saved, or one in a folder that
//! can't be written to, keeps its copy in `%LOCALAPPDATA%\OpenPub\recovery`.
//!
//! Each copy has a lock file (`<copy>.lock`) that the window writing it holds open: a copy
//! whose lock nobody holds is left over from a window that closed without saving - one that
//! crashed - and is offered back the next time.

use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use openpub_core::model::Document;
use serde::{Deserialize, Serialize};

/// What a recovery copy is a copy of.
#[derive(Serialize, Deserialize, Default, Clone, Debug)]
#[serde(default)]
pub struct Meta {
    /// The publication's name as shown ("Worksheet_8.pub", "Publication1").
    pub name: String,
    /// The file it came from, if any.
    pub original: Option<PathBuf>,
    /// When the copy was written (seconds since 1970).
    pub time: u64,
    /// The file as it was when the work began, or was last saved (nanoseconds since 1970, size):
    /// a file that isn't like that any more was saved by somebody since (0.4.16).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seen: Option<(u64, u64)>,
}

/// When a file was changed, and its size.
pub type Stamp = (std::time::SystemTime, u64);

impl Meta {
    pub fn seen_as(stamp: Option<Stamp>) -> Option<(u64, u64)> {
        stamp.map(|(t, n)| (t.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(0), n))
    }
    /// What the publication's file has to be like for a save to write over it without asking.
    /// `now`: as it is at present, for a copy made before OpenPub kept `seen`.
    pub fn stamp(&self, now: Option<Stamp>) -> Option<Stamp> {
        use std::time::{Duration, UNIX_EPOCH};
        self.original.as_ref()?;
        match self.seen {
            Some((t, n)) => Some((UNIX_EPOCH + Duration::from_nanos(t), n)),
            None => now.map(|s| if s.0 > UNIX_EPOCH + Duration::from_secs(self.time.saturating_add(2)) { (UNIX_EPOCH, 0) } else { s }),
        }
    }
}

/// The recovery copy this window is keeping.
pub struct Active {
    pub file: PathBuf,
    /// Held open while the window lives (see the module comment).
    _lock: File,
}

impl Active {
    pub fn lock_path(&self) -> PathBuf {
        lock_path(&self.file)
    }
}

fn lock_path(file: &Path) -> PathBuf {
    let mut s = file.as_os_str().to_owned();
    s.push(".lock");
    PathBuf::from(s)
}

/// The folder for copies that can't go next to their publication.
pub fn fallback_dir() -> Option<PathBuf> {
    // (the person's profile, or the temporary folder when the profile can't be written to)
    crate::recent::app_dir().map(|d| d.join("recovery"))
}

/// Where the copy of the publication at `original` goes, next to it.
pub fn beside(original: &Path) -> Option<PathBuf> {
    let name = original.file_name()?.to_string_lossy().to_string();
    Some(original.with_file_name(format!("~${name}.recovery.opub")))
}

#[cfg(windows)]
fn hidden(o: &mut OpenOptions) {
    use std::os::windows::fs::OpenOptionsExt;
    o.attributes(0x2); // FILE_ATTRIBUTE_HIDDEN
}
#[cfg(not(windows))]
fn hidden(_o: &mut OpenOptions) {}

/// Holds the lock of a copy (creating it): None if another window holds it, or the folder
/// can't be written to.
fn take_lock(file: &Path) -> Option<File> {
    let mut o = OpenOptions::new();
    o.read(true).write(true).create(true);
    hidden(&mut o);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        o.share_mode(0); // nobody else may open it while it's held
    }
    o.open(lock_path(file)).ok()
}

/// Starts a copy for this window: next to the publication when that folder can be written to,
/// else in the fallback folder.
pub fn start(original: Option<&Path>) -> Option<Active> {
    if let Some(file) = original.and_then(beside) {
        // (a copy already there belongs to another window, or is one the person chose to keep:
        // leave it alone)
        if !file.exists() {
            if let Some(lock) = take_lock(&file) {
                return Some(Active { file, _lock: lock });
            }
        }
    }
    let dir = fallback_dir()?;
    std::fs::create_dir_all(&dir).ok()?;
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let file = dir.join(format!("{}-{stamp}.recovery.opub", std::process::id()));
    let lock = take_lock(&file)?;
    Some(Active { file, _lock: lock })
}

/// Takes over a left-over copy (after recovering it): this window keeps it from now on.
pub fn adopt(file: &Path) -> Option<Active> {
    take_lock(file).map(|lock| Active { file: file.to_path_buf(), _lock: lock })
}

/// Writes a copy to a temporary file next to `file` (the caller then calls `finish`).
pub fn write_temp(doc: &Document, meta: &Meta, file: &Path) -> Result<PathBuf, String> {
    let tmp = {
        let mut s = file.as_os_str().to_owned();
        s.push(".tmp");
        PathBuf::from(s)
    };
    let result = (|| -> Result<(), String> {
        let mut o = OpenOptions::new();
        o.write(true).create(true).truncate(true);
        hidden(&mut o);
        let f = o.open(&tmp).map_err(|e| e.to_string())?;
        let mut zip = zip::ZipWriter::new(f);
        let deflate = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        let stored = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        zip.start_file("document.json", deflate).map_err(|e| e.to_string())?;
        let mut value = serde_json::to_value(doc).map_err(|e| e.to_string())?;
        let kept = crate::opub::used_pictures(&mut value, &doc.images);
        zip.write_all(value.to_string().as_bytes()).map_err(|e| e.to_string())?;
        zip.start_file("recovery.json", deflate).map_err(|e| e.to_string())?;
        zip.write_all(serde_json::to_string(meta).map_err(|e| e.to_string())?.as_bytes()).map_err(|e| e.to_string())?;
        for (i, img) in kept.iter().map(|i| &doc.images[*i]).enumerate() {
            zip.start_file(format!("images/{i}.{}", openpub_core::export::image_ext(&img.mime)), stored).map_err(|e| e.to_string())?;
            zip.write_all(&img.bytes).map_err(|e| e.to_string())?;
        }
        zip.finish().map_err(|e| e.to_string())?.sync_all().map_err(|e| e.to_string())?;
        Ok(())
    })();
    match result {
        Ok(()) => Ok(tmp),
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// Puts a finished temporary copy in place.
pub fn finish(tmp: &Path, file: &Path) -> Result<(), String> {
    std::fs::rename(tmp, file).map_err(|e| {
        let _ = std::fs::remove_file(tmp);
        e.to_string()
    })
}

/// Removes this window's copy (the publication was saved, or closed without wanting it).
pub fn discard(active: Active) {
    let file = active.file.clone();
    let lock = active.lock_path();
    drop(active);
    let _ = std::fs::remove_file(&file);
    let _ = std::fs::remove_file(&lock);
    index_remove(&file);
}

/// Removes a left-over copy the person doesn't want.
pub fn delete(file: &Path) {
    let _ = std::fs::remove_file(file);
    let _ = std::fs::remove_file(lock_path(file));
    index_remove(file);
}

/// Whether `file` is a copy left by a window that has gone (no window holds its lock).
pub fn is_orphan(file: &Path) -> bool {
    file.is_file() && take_lock(file).is_some()
}

/// The publication and what it is a copy of.
pub fn read(file: &Path) -> Result<(Document, Meta), String> {
    let doc = crate::opub::read(file)?;
    Ok((doc, read_meta(file).ok_or("the file is damaged")?))
}

/// Only what it is a copy of: quick, however many pictures are in it.
pub fn read_meta(file: &Path) -> Option<Meta> {
    let mut zip = zip::ZipArchive::new(File::open(file).ok()?).ok()?;
    zip.by_name("document.json").ok()?;
    let mut json = String::new();
    if let Ok(m) = zip.by_name("recovery.json") {
        m.take(1 << 20).read_to_string(&mut json).ok()?;
    }
    Some(serde_json::from_str(&json).unwrap_or_default())
}

// ---- the list of copies written (so left-over ones are found at the next start) ----------------

fn index_file() -> Option<PathBuf> {
    fallback_dir().map(|d| d.join("index.json"))
}
fn index_read() -> Vec<PathBuf> {
    index_file().and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}
fn index_write(list: &[PathBuf]) {
    let Some(f) = index_file() else { return };
    if let Some(d) = f.parent() {
        let _ = std::fs::create_dir_all(d);
    }
    let tmp = f.with_extension("json.tmp");
    if std::fs::write(&tmp, serde_json::to_vec(list).unwrap_or_default()).is_ok() {
        let _ = std::fs::rename(&tmp, &f);
    }
}
pub fn index_add(file: &Path) {
    let mut list = index_read();
    if !list.iter().any(|p| p == file) {
        list.push(file.to_path_buf());
        index_write(&list);
    }
}
fn index_remove(file: &Path) {
    let mut list = index_read();
    let n = list.len();
    list.retain(|p| p != file);
    if list.len() != n {
        index_write(&list);
    }
}

/// Whether `file` is on the list, and left over.
pub fn is_listed(file: &Path) -> bool {
    index_read().iter().any(|p| p == file) && is_orphan(file)
}

/// Left-over copies, newest first, with what they are copies of (copies that no longer exist
/// are dropped from the list; not those in a folder that is away, such as a network drive's).
pub fn orphans() -> Vec<(PathBuf, Meta)> {
    let list = index_read();
    let kept: Vec<PathBuf> = list.iter().filter(|p| p.is_file() || !p.parent().is_some_and(|d| d.is_dir())).cloned().collect();
    if kept.len() != list.len() {
        index_write(&kept);
    }
    let mut out: Vec<(PathBuf, Meta)> = kept.into_iter().filter(|p| is_orphan(p)).filter_map(|p| read_meta(&p).map(|m| (p, m))).collect();
    out.sort_by(|a, b| b.1.time.cmp(&a.1.time));
    out
}

/// The left-over copies for the page (File > Open, 0.4.16): name, when it was kept, and the folder
/// of the publication it is a copy of.
pub fn json() -> String {
    let items: Vec<serde_json::Value> = orphans()
        .iter()
        .map(|(p, m)| {
            serde_json::json!({
                "path": p.to_string_lossy(),
                "name": if m.name.is_empty() { "Publication" } else { &m.name },
                "when": when(m.time),
                "folder": m.original.as_deref().and_then(|o| o.parent()).map(|d| d.to_string_lossy().to_string()),
            })
        })
        .collect();
    serde_json::Value::Array(items).to_string()
}

pub fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// A time (seconds since 1970) in local time: (year, month, day, hour, minute, second).
pub fn local(time: u64) -> Option<(u16, u16, u16, u16, u16, u16)> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::{FILETIME, SYSTEMTIME};
        use windows_sys::Win32::System::Time::{FileTimeToSystemTime, SystemTimeToTzSpecificLocalTime};
        let ft = (time + 11_644_473_600) * 10_000_000;
        let f = FILETIME { dwLowDateTime: ft as u32, dwHighDateTime: (ft >> 32) as u32 };
        let mut utc: SYSTEMTIME = unsafe { std::mem::zeroed() };
        let mut loc: SYSTEMTIME = unsafe { std::mem::zeroed() };
        unsafe {
            if FileTimeToSystemTime(&f, &mut utc) != 0 && SystemTimeToTzSpecificLocalTime(std::ptr::null(), &utc, &mut loc) != 0 {
                return Some((loc.wYear, loc.wMonth, loc.wDay, loc.wHour, loc.wMinute, loc.wSecond));
            }
        }
    }
    let _ = time;
    None
}

/// "14:32 today", "14:32 on 26/11/2026" (local time).
pub fn when(time: u64) -> String {
    match (local(time), local(now())) {
        (Some((y, mo, d, h, mi, _)), Some((ty, tmo, td, ..))) => {
            if (y, mo, d) == (ty, tmo, td) { format!("{h:02}:{mi:02} today") } else { format!("{h:02}:{mi:02} on {d:02}/{mo:02}/{y}") }
        }
        _ => "an earlier time".into(),
    }
}

#[cfg(test)]
mod stamp_tests {
    use super::*;
    use std::time::{Duration, UNIX_EPOCH};

    #[test]
    fn a_file_saved_after_the_copy_is_asked_about() {
        let at = |s: u64| Some((UNIX_EPOCH + Duration::from_secs(s), 10));
        let m = Meta { original: Some("a.opub".into()), time: 1000, ..Default::default() };
        // (a copy from before the file's time was kept with it)
        assert_eq!(m.stamp(at(900)), at(900), "the file is older than the copy: no question");
        assert_ne!(m.stamp(at(2000)), at(2000), "saved since: a question");
        assert_eq!(m.stamp(None), None);
        // the file as it was goes with the copy, also after a second crash
        let m = Meta { seen: Meta::seen_as(at(900)), ..m };
        assert_eq!(m.stamp(at(2000)), at(900));
        let again: Meta = serde_json::from_str(&serde_json::to_string(&m).unwrap()).unwrap();
        assert_eq!(again.stamp(at(2000)), at(900));
        // one that was never saved has no file
        assert_eq!(Meta { original: None, ..m }.stamp(at(5)), None);
    }
}
