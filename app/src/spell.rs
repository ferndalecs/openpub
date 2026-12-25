//! The spelling check (0.3.86: Home > Spelling, F7) asks Windows' own spelling service, the one
//! that underlines words while typing: it works without the internet, in the languages this
//! computer has, and knows the words the person has added to their Windows dictionary.

use serde_json::{Value, json};

/// The language to check `tag` with: itself, or another of the same language ("cy" for "cy-GB").
fn pick<'a>(tag: &str, have: &'a [String]) -> Option<&'a String> {
    let main = |t: &str| t.split('-').next().unwrap_or("").to_lowercase();
    have.iter().find(|h| h.eq_ignore_ascii_case(tag)).or_else(|| have.iter().find(|h| main(h) == main(tag)))
}

/// What a page asks to be checked: (language tag, words). At most 20,000 pieces.
pub fn items(msg: &Value) -> Vec<(String, String)> {
    let one = |v: &Value| Some((v["lang"].as_str()?.to_string(), v["text"].as_str()?.to_string()));
    msg["items"].as_array().map(|a| a.iter().take(20_000).map(|v| one(v).unwrap_or_default()).collect()).unwrap_or_default()
}

#[cfg(windows)]
mod service {
    use super::*;
    use windows::Win32::Globalization::{CORRECTIVE_ACTION_DELETE, CORRECTIVE_ACTION_NONE, CORRECTIVE_ACTION_REPLACE, ISpellChecker, ISpellChecker2, ISpellCheckerFactory, SpellCheckerFactory};
    use windows::Win32::System::Com::{CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, IEnumString};
    use windows::core::{HSTRING, Interface, PWSTR};

    /// Windows' text, copied and given back.
    unsafe fn take(p: PWSTR) -> String {
        if p.is_null() {
            return String::new();
        }
        unsafe {
            let s = p.to_string().unwrap_or_default();
            CoTaskMemFree(Some(p.0 as *const _));
            s
        }
    }
    unsafe fn list(e: IEnumString, most: usize) -> Vec<String> {
        let mut out = Vec::new();
        while out.len() < most {
            let mut one = [PWSTR::null()];
            let mut got = 0u32;
            if unsafe { e.Next(&mut one, Some(&mut got)) }.is_err() || got == 0 {
                break;
            }
            out.push(unsafe { take(one[0]) });
        }
        out
    }

    /// Runs `f` with the service. For a thread of its own.
    fn with<T>(f: impl FnOnce(&ISpellCheckerFactory, &[String]) -> windows::core::Result<T>) -> Result<T, String> {
        unsafe {
            let started = CoInitializeEx(None, COINIT_MULTITHREADED).is_ok();
            let out = (|| {
                let factory: ISpellCheckerFactory = CoCreateInstance(&SpellCheckerFactory, None, CLSCTX_ALL)?;
                let have = list(factory.SupportedLanguages()?, 500);
                f(&factory, &have)
            })();
            if started {
                CoUninitialize();
            }
            out.map_err(|e| format!("Windows' spelling check couldn't be started ({}).", e.message()))
        }
    }

    pub fn check(items: &[(String, String)]) -> Result<Value, String> {
        with(|factory, have| unsafe {
            let mut checkers: std::collections::BTreeMap<String, Option<(String, ISpellChecker)>> = Default::default();
            let mut errors = Vec::new();
            for (i, (tag, text)) in items.iter().enumerate() {
                if text.trim().is_empty() {
                    continue;
                }
                let checker = checkers.entry(tag.clone()).or_insert_with(|| {
                    let l = pick(tag, have)?;
                    Some((l.clone(), factory.CreateSpellChecker(&HSTRING::from(l.as_str())).ok()?))
                });
                let Some((_, checker)) = checker else { continue };
                let found = checker.Check(&HSTRING::from(text.as_str()))?;
                loop {
                    let mut e = None;
                    if found.Next(&mut e).is_err() {
                        break;
                    }
                    let Some(e) = e else { break };
                    let action = e.CorrectiveAction()?;
                    if action == CORRECTIVE_ACTION_NONE {
                        continue;
                    }
                    let mut one = json!({ "i": i, "at": e.StartIndex()?, "len": e.Length()? });
                    if action == CORRECTIVE_ACTION_DELETE {
                        one["twice"] = true.into();
                    } else if action == CORRECTIVE_ACTION_REPLACE {
                        one["put"] = take(e.Replacement()?).into();
                    }
                    errors.push(one);
                    if errors.len() >= 20_000 {
                        break;
                    }
                }
            }
            let used: serde_json::Map<String, Value> = checkers.into_iter().map(|(tag, c)| (tag, c.map(|(l, _)| l).into())).collect();
            Ok(json!({ "errors": errors, "used": used }))
        })
    }

    pub fn suggest(tag: &str, word: &str) -> Result<Vec<String>, String> {
        with(|factory, have| unsafe {
            let Some(l) = pick(tag, have) else { return Ok(Vec::new()) };
            let checker = factory.CreateSpellChecker(&HSTRING::from(l.as_str()))?;
            Ok(list(checker.Suggest(&HSTRING::from(word))?, 8).into_iter().filter(|s| s != word).collect())
        })
    }

    pub fn add(tag: &str, word: &str) -> Result<(), String> {
        with(|factory, have| unsafe {
            let Some(l) = pick(tag, have) else { return Ok(()) };
            factory.CreateSpellChecker(&HSTRING::from(l.as_str()))?.Add(&HSTRING::from(word))
        })
    }

    pub fn remove(tag: &str, word: &str) -> Result<(), String> {
        with(|factory, have| unsafe {
            let Some(l) = pick(tag, have) else { return Ok(()) };
            factory.CreateSpellChecker(&HSTRING::from(l.as_str()))?.cast::<ISpellChecker2>()?.Remove(&HSTRING::from(word))
        })
    }
}

#[cfg(not(windows))]
mod service {
    use super::*;
    const NONE: &str = "The spelling check is only available on Windows.";
    pub fn check(_: &[(String, String)]) -> Result<Value, String> {
        Err(NONE.into())
    }
    pub fn suggest(_: &str, _: &str) -> Result<Vec<String>, String> {
        Err(NONE.into())
    }
    pub fn add(_: &str, _: &str) -> Result<(), String> {
        Err(NONE.into())
    }
    pub fn remove(_: &str, _: &str) -> Result<(), String> {
        Err(NONE.into())
    }
}

/// The answer to a check: { errors: [{ i, at, len, put?, twice? }], used: { tag: language or null } }
/// (positions in UTF-16 units, as in the page), or { error }.
pub fn check(items: &[(String, String)]) -> Value {
    service::check(items).unwrap_or_else(|e| json!({ "error": e }))
}
pub fn suggest(tag: &str, word: &str) -> Value {
    service::suggest(tag, word).unwrap_or_default().into()
}
/// Adds a word to the person's Windows dictionary, or takes one out of it again (0.4.15). A test
/// run changes nothing.
pub fn add(testing: bool, tag: &str, word: &str, remove: bool) -> Result<(), String> {
    if testing || word.is_empty() || word.chars().count() > 100 || word.chars().any(|c| c.is_control()) {
        return Ok(());
    }
    if remove { service::remove(tag, word) } else { service::add(tag, word) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_nearest_language_is_used() {
        let have: Vec<String> = ["en-US", "en-GB", "cy"].map(String::from).to_vec();
        assert_eq!(pick("en-GB", &have).unwrap(), "en-GB");
        assert_eq!(pick("cy-GB", &have).unwrap(), "cy");
        assert_eq!(pick("en-AU", &have).unwrap(), "en-US");
        assert!(pick("fr-FR", &have).is_none() && pick("", &have).is_none());
    }

    #[test]
    #[cfg(windows)]
    fn windows_finds_a_misspelt_word() {
        // (a computer without English for spelling has nothing to say here)
        let a = check(&[("en-GB".into(), "The cat sat. The recieve sat.".into()), ("zz-ZZ".into(), "anything".into())]);
        if a["used"]["en-GB"].is_null() {
            return;
        }
        assert_eq!((a["errors"].as_array().unwrap().len(), a["errors"][0]["at"].as_u64(), a["errors"][0]["len"].as_u64()), (1, Some(17), Some(7)), "{a}");
        assert!(a["used"]["zz-ZZ"].is_null());
        assert!(suggest("en-GB", "recieve").as_array().unwrap().iter().any(|s| s == "receive"));
    }
}
