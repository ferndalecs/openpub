//! The person's settings (File > Options), kept for their Windows account in
//! %LOCALAPPDATA%\OpenPub\settings.json. Only what differs from the usual is written, so a later
//! version can have better defaults; a setting this version doesn't know is left as it is.

use serde_json::{Map, Value};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

/// While testing the settings live here: a test neither reads nor changes the person's own.
static TEST: OnceLock<Mutex<Map<String, Value>>> = OnceLock::new();

/// How many files the list of recent publications has room for, unless told otherwise.
const RECENT: usize = 15;

/// Starts test mode. The corrections made while typing are off in it until a test asks for them:
/// tests type words and look for exactly those.
pub fn testing() {
    let off = ["quotes", "dashes", "sentences", "twocaps", "typos", "minibar"];
    let _ = TEST.set(Mutex::new(off.iter().map(|k| (k.to_string(), Value::Bool(false))).collect()));
}

fn file() -> Option<PathBuf> {
    crate::recent::app_dir().map(|d| d.join("settings.json"))
}

/// What a setting may be. Anything else is not stored.
fn valid(key: &str, v: &Value) -> bool {
    let one_of = |list: &[u64]| v.as_u64().is_some_and(|n| list.contains(&n));
    match key {
        "spelltype" | "ignorecaps" | "ignorenumbers" | "repeats" | "quotes" | "dashes" | "sentences" | "twocaps" | "typos" | "hyphenate" | "pastechip" | "minibar" | "remind" | "assocAsked" => v.is_boolean(),
        "start" => matches!(v.as_str(), Some("auto" | "open" | "new")),
        "unit" => matches!(v.as_str(), Some("cm" | "mm" | "in" | "pt")),
        "lang" => v.as_u64().is_some_and(|n| (1..=65535).contains(&n)),
        "recovery" => one_of(&[30, 60, 120, 300, 600]),
        "recent" => one_of(&[0, 5, 10, 15, 25]),
        "folder" => v.as_str().is_some_and(|s| s.len() < 1000),
        _ => false,
    }
}

fn read(file: &Path) -> Map<String, Value> {
    // (a file spoilt by hand, or half written: as if there were none)
    match std::fs::read_to_string(file).ok().and_then(|t| serde_json::from_str(&t).ok()) {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    }
}

fn write(file: &Path, m: &Map<String, Value>) -> Result<(), String> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(m).map_err(|e| e.to_string())?;
    // (written whole, then put in place: another window never reads half of it)
    let tmp = file.with_extension(format!("json.{}.tmp", std::process::id()));
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, file).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        e.to_string()
    })
}

/// Everything stored that is as it should be.
pub fn all() -> Map<String, Value> {
    let mut m = match TEST.get() {
        Some(t) => t.lock().unwrap().clone(),
        None => file().map(|f| read(&f)).unwrap_or_default(),
    };
    m.retain(|k, v| valid(k, v));
    m
}

pub fn json() -> String {
    Value::Object(all()).to_string()
}

fn change(edit: impl Fn(&mut Map<String, Value>)) -> Result<(), String> {
    if let Some(t) = TEST.get() {
        edit(&mut t.lock().unwrap());
        return Ok(());
    }
    let file = file().ok_or("there is no folder for them")?;
    let mut m = read(&file);
    edit(&mut m);
    write(&file, &m)
}

/// Stores a setting; null puts it back to the usual.
pub fn set(key: &str, v: &Value) -> Result<(), String> {
    if v.is_null() {
        return change(|m| { m.remove(key); });
    }
    if !valid(key, v) {
        return Err(format!("\u{201c}{key}\u{201d} can't be that"));
    }
    change(|m| { m.insert(key.into(), v.clone()); })
}

/// Everything back to the usual (but not asking the first-run question again).
pub fn reset() -> Result<(), String> {
    change(|m| m.retain(|k, _| k == "assocAsked"))
}

/// Whether the person has already answered the "open .pub files with OpenPub?" question.
pub fn assoc_asked() -> bool {
    all().get("assocAsked") == Some(&Value::Bool(true))
}

/// How many recent publications to remember.
pub fn recent_max() -> usize {
    all().get("recent").and_then(Value::as_u64).map(|n| n as usize).unwrap_or(RECENT)
}

/// The folder Open and Save start in, if one is chosen and there (a shared drive may be away).
pub fn folder() -> Option<PathBuf> {
    all().get("folder").and_then(Value::as_str).filter(|s| !s.is_empty()).map(PathBuf::from).filter(|p| p.is_dir())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn settings_are_kept_and_checked() {
        let dir = std::env::temp_dir().join(format!("openpub-options-{}", std::process::id()));
        let f = dir.join("settings.json");
        assert!(read(&f).is_empty());
        let mut m = Map::new();
        m.insert("unit".into(), json!("mm"));
        m.insert("fromTheFuture".into(), json!(7));
        write(&f, &m).unwrap();
        assert_eq!(read(&f)["unit"], "mm");
        assert_eq!(read(&f)["fromTheFuture"], 7); // (kept for the version that knows it)
        std::fs::write(&f, "{ \"unit\": ").unwrap();
        assert!(read(&f).is_empty());
        std::fs::write(&f, "[1]").unwrap();
        assert!(read(&f).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_sensible_values() {
        for (k, v) in [("unit", json!("in")), ("quotes", json!(false)), ("recovery", json!(300)), ("recent", json!(0)), ("lang", json!(0x452)), ("start", json!("new")), ("folder", json!("H:\\Work"))] {
            assert!(valid(k, &v), "{k}");
        }
        for (k, v) in [("unit", json!("mile")), ("quotes", json!(1)), ("recovery", json!(1)), ("recent", json!(-5)), ("lang", json!(0)), ("start", json!(null)), ("folder", json!(3)), ("other", json!(true))] {
            assert!(!valid(k, &v), "{k}");
        }
    }
}
