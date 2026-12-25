//! The school's template folder (0.3.67): a folder of publications, set by IT, that File > New
//! lists under "From your school". Opening one gives an untitled copy, so the template itself
//! is never saved over.
//!
//! Where the folder is, the first that is set:
//!   1. policy:   HKLM\Software\Policies\OpenPub  TemplateFolder   (Group Policy, Intune)
//!   2. install:  HKLM\Software\OpenPub           TemplateFolder   (msiexec ... TEMPLATEFOLDER="...")
//! The value may use environment variables (%USERPROFILE%, %LOGONSERVER%...). Only files
//! directly in the folder are listed (.opub and .pub), at most 200, by name.
//!
//! (0.4.16) Everybody can keep templates of their own too: %APPDATA%\OpenPub\Templates (the part
//! of a profile that follows somebody from one school PC to another), beside their page parts.

use std::path::{Path, PathBuf};

/// `%NAME%` in `s` replaced with the environment variable's value (left as it is if not set).
fn expand(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(a) = rest.find('%') {
        out.push_str(&rest[..a]);
        let after = &rest[a + 1..];
        match after.find('%') {
            Some(b) if b > 0 => {
                match std::env::var(&after[..b]) {
                    Ok(v) => out.push_str(&v),
                    Err(_) => out.push_str(&rest[a..a + b + 2]),
                }
                rest = &after[b + 1..];
            }
            _ => {
                out.push('%');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

#[cfg(windows)]
fn from_registry() -> Option<String> {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    [r"Software\Policies\OpenPub", r"Software\OpenPub"]
        .iter()
        .filter_map(|key| hklm.open_subkey(key).ok().and_then(|k| k.get_value::<String, _>("TemplateFolder").ok()))
        .map(|v| v.trim().to_string())
        .find(|v| !v.is_empty())
}
#[cfg(not(windows))]
fn from_registry() -> Option<String> {
    None
}

/// The folder, if one is set and is there. (A debug build takes OPENPUB_TEMPLATES instead, for the tests.)
pub fn folder() -> Option<PathBuf> {
    let set = if cfg!(debug_assertions) { std::env::var("OPENPUB_TEMPLATES").ok().filter(|v| !v.is_empty()).or_else(from_registry) } else { from_registry() };
    let dir = PathBuf::from(expand(&set?));
    (dir.is_absolute() && dir.is_dir()).then_some(dir)
}

const FOLDER: &str = "Templates";
/// The folders a person's own templates may be in, best first (test runs have one of their own).
fn own_folders(testing: bool) -> Vec<PathBuf> {
    if testing {
        return std::env::current_dir().map(|d| vec![d.join("out").join("templates-test")]).unwrap_or_default();
    }
    let mut out: Vec<PathBuf> = std::env::var_os("APPDATA").map(|d| PathBuf::from(d).join("OpenPub").join(FOLDER)).into_iter().collect();
    out.extend(crate::recent::app_dir().map(|d| d.join(FOLDER)));
    out
}

/// The person's own templates, for the page.
pub fn own_json(testing: bool) -> String {
    let mut files: Vec<PathBuf> = own_folders(testing).iter().flat_map(|d| list_in(d)).collect();
    files.sort_by_key(|p| name(p).to_lowercase());
    files_json(&files)
}

/// Whether `p` is one of the person's own templates.
pub fn is_own(testing: bool, p: &Path) -> bool {
    own_folders(testing).iter().any(|d| contains_in(d, p))
}

/// Where a template of the person's own called `name` is saved. `None`: the name has nothing in it
/// that a file name can keep, or there is nowhere to save it.
pub fn own_target(testing: bool, name: &str) -> Option<PathBuf> {
    let clean = file_name_of(name)?;
    let dir = own_folders(testing).into_iter().find(|d| crate::recent::writable(d))?;
    Some(dir.join(format!("{clean}.opub")))
}

fn is_publication(p: &Path) -> bool {
    p.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("opub") || e.eq_ignore_ascii_case("pub"))
}

/// The publications in `dir`, by name.
fn list_in(dir: &Path) -> Vec<PathBuf> {
    let mut files: Vec<PathBuf> = std::fs::read_dir(dir)
        .map(|d| d.filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.is_file() && is_publication(p)).collect())
        .unwrap_or_default();
    files.sort_by_key(|p| p.file_name().map(|n| n.to_string_lossy().to_lowercase()));
    files.truncate(200);
    files
}

/// For the page: [{ path, name }], names without their ending.
pub fn json() -> String {
    files_json(&folder().map(|d| list_in(&d)).unwrap_or_default())
}
fn files_json(files: &[PathBuf]) -> String {
    serde_json::Value::Array(files.iter().map(|p| serde_json::json!({ "path": p.to_string_lossy(), "name": name(p) })).collect()).to_string()
}

/// For the page: where the folder is, and whether this user may save into it (staff).
pub fn folder_json() -> String {
    match folder() {
        Some(d) => serde_json::json!({ "folder": d.to_string_lossy(), "writable": crate::recent::writable(&d) }).to_string(),
        None => "{}".into(),
    }
}

/// Where a template called `name` is saved: in the folder, as an .opub file. `None` if no
/// folder is set or the name has nothing in it that a file name can keep.
pub fn target(name: &str) -> Option<PathBuf> {
    let clean = file_name_of(name)?;
    Some(folder()?.join(format!("{clean}.opub")))
}
/// `name` as a file name: without what Windows doesn't allow, any ending, or a name it reserves.
pub fn file_name_of(name: &str) -> Option<String> {
    let stem = name.trim().trim_end_matches(".opub").trim_end_matches(".pub");
    let clean: String = stem.chars().filter(|c| !matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control()).take(80).collect();
    let clean = clean.trim().trim_matches('.').trim().to_string();
    let reserved = ["con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "lpt1", "lpt2", "lpt3"];
    (!clean.is_empty() && !reserved.contains(&clean.to_lowercase().as_str())).then_some(clean)
}

/// A template's name: its file name without the ending.
pub fn name(p: &Path) -> String {
    p.file_stem().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "Publication".into())
}

/// Whether `p` is a template: a publication directly in the school's folder or the person's own.
pub fn contains(p: &Path) -> bool {
    folder().is_some_and(|d| contains_in(&d, p)) || is_own(false, p) || (cfg!(debug_assertions) && is_own(true, p))
}
fn contains_in(dir: &Path, p: &Path) -> bool {
    let same = |a: &Path, b: &Path| match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    };
    is_publication(p) && p.is_file() && p.parent().is_some_and(|parent| same(parent, dir))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn folder_of_templates() {
        let dir = std::env::temp_dir().join(format!("opub-templates-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("Old")).unwrap();
        for f in ["Newsletter.opub", "certificate.PUB", "notes.txt", "Old/Last year.opub"] {
            std::fs::write(dir.join(f), b"x").unwrap();
        }
        let names: Vec<String> = list_in(&dir).iter().map(|p| name(p)).collect();
        assert_eq!(names, ["certificate", "Newsletter"], "publications only, by name, not from folders inside");
        assert!(contains_in(&dir, &dir.join("Newsletter.opub")));
        assert!(contains_in(&dir, &dir.join("Old").join("..").join("certificate.PUB")));
        assert!(!contains_in(&dir, &dir.join("Old").join("Last year.opub")), "not from a folder inside");
        assert!(!contains_in(&dir, &dir.join("notes.txt")) && !contains_in(&dir, &dir.join("missing.opub")));
        assert!(!contains_in(&dir, &std::env::temp_dir().join("elsewhere.opub")));
        let _ = std::fs::remove_dir_all(&dir);
        // names for "Save as a school template"
        assert_eq!(file_name_of("  Year 7: newsletter?.opub ").as_deref(), Some("Year 7 newsletter"));
        assert_eq!(file_name_of(r"..\..\Windows\win").as_deref(), Some("Windowswin"));
        assert_eq!(file_name_of("<>|"), None);
        assert_eq!(file_name_of("CON"), None);
        assert_eq!(file_name_of(&"x".repeat(300)).map(|n| n.len()), Some(80));
        // environment variables in the setting
        let temp = std::env::var("TEMP").unwrap();
        assert_eq!(expand(r"%TEMP%\Templates"), format!(r"{temp}\Templates"));
        assert_eq!(expand(r"\\server\share\100% done\%NOT_SET_ANYWHERE%"), r"\\server\share\100% done\%NOT_SET_ANYWHERE%");
        assert_eq!(expand("50%"), "50%");
    }
}
