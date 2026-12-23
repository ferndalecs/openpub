//! A survey of a folder of Publisher files, for IT staff deciding what moving off Publisher
//! will take:
//!
//! `openpub.exe --survey <folder or .pub file> [--out <report.csv>]`
//!
//! Every `.pub` file under the folder is opened (never changed) and gets one line in the report:
//! whether it opened, its pages and objects, the fonts it uses that this computer doesn't have,
//! and how many of its objects OpenPub doesn't draw as Publisher does (`Document::losses`). A
//! second file beside the report, `<report>-summary.txt`, gives the totals without any file
//! names, so it can be passed on. Nothing of what the publications say is written anywhere.
//! Exit code: 0 the survey was made, 1 the report couldn't be written, 2 the command was wrong.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::io::Write;
use std::path::{Path, PathBuf};

use openpub_core::model::{Document, Shape};

pub const USAGE: &str = "openpub.exe --survey <folder or .pub file> [--out <report.csv>]";

#[derive(Debug, PartialEq)]
pub struct Options {
    pub source: PathBuf,
    pub out: PathBuf,
}

/// The survey asked for on the command line: None when there's no `--survey`.
pub fn parse(args: &[OsString]) -> Option<Result<Options, String>> {
    if !args.iter().any(|a| a.to_str().is_some_and(|s| s.eq_ignore_ascii_case("--survey"))) {
        return None;
    }
    let mut source = None;
    let mut out = None;
    let mut it = args.iter();
    while let Some(a) = it.next() {
        let key = a.to_str().map(|s| s.to_ascii_lowercase()).unwrap_or_default();
        let mut value = |what: &str| it.next().cloned().ok_or_else(|| format!("{what} needs a value after it"));
        match key.as_str() {
            "--survey" => match value("--survey") {
                Ok(v) => source = Some(PathBuf::from(v)).filter(|p| !p.as_os_str().is_empty()),
                Err(e) => return Some(Err(e)),
            },
            "--out" => match value("--out") {
                Ok(v) => out = Some(PathBuf::from(v)),
                Err(e) => return Some(Err(e)),
            },
            _ => return Some(Err(format!("{} wasn't expected", a.to_string_lossy()))),
        }
    }
    let Some(source) = source else { return Some(Err("--survey needs a folder or a .pub file".into())) };
    if !source.exists() {
        return Some(Err(format!("{} wasn't found", source.display())));
    }
    let mut out = out.unwrap_or_else(|| PathBuf::from("openpub-survey.csv"));
    if out.extension().is_none_or(|e| !e.eq_ignore_ascii_case("csv")) {
        out.as_mut_os_string().push(".csv");
    }
    Some(Ok(Options { source, out }))
}

/// What the report says about one file.
#[derive(Default, Debug)]
pub struct Row {
    pub file: String,
    pub kb: u64,
    pub modified: String,
    pub problem: Option<String>,
    pub seconds: f64,
    pub pages: usize,
    pub text_boxes: usize,
    pub pictures: usize,
    pub tables: usize,
    pub wordart: usize,
    pub missing_fonts: Vec<String>,
    pub losses: BTreeMap<String, u32>,
}

/// The kinds of `Document::losses`, in the order of the report's columns, with their headings.
const LOSSES: [(&str, &str, &str); 11] = [
    ("text", "text not read", "Text boxes whose words couldn't be read"),
    ("place", "objects not placed", "Objects left out: their place on the page couldn't be read"),
    ("picture", "pictures not drawn", "Pictures of a kind OpenPub can't draw"),
    ("wordart_plain", "WordArt drawn straight", "WordArt in a shape OpenPub draws straight"),
    ("wordart_near", "WordArt in a similar shape", "WordArt drawn in a similar shape"),
    ("shape_3d", "3-D shapes", "3-D effects on shapes"),
    ("shadow_kind", "soft or slanted shadows", "Soft or slanted shadows"),
    ("effect", "soft edges or reflections", "Soft edges or reflections"),
    ("recolour", "recoloured pictures", "Pictures recoloured in Publisher (shown in their own colours)"),
    ("object", "objects from other programs", "Objects from other programs (shown as pictures)"),
    ("link", "links to a page or file", "Links to another page or to a file (web and e-mail links are kept)"),
];

fn count(shapes: &[Shape], row: &mut Row) {
    for s in shapes {
        if s.wordart.is_some() {
            row.wordart += 1;
        } else if s.table.is_some() {
            row.tables += 1;
        } else if s.image.is_some() {
            row.pictures += 1;
        } else if s.text.is_some() {
            row.text_boxes += 1;
        }
        count(&s.children, row);
    }
}

/// Days since 1970 as a date (the proleptic Gregorian calendar).
fn date(days: i64) -> String {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (d, m) = (doy - (153 * mp + 2) / 5 + 1, if mp < 10 { mp + 3 } else { mp - 9 });
    format!("{:04}-{m:02}-{d:02}", yoe + era * 400 + i64::from(m <= 2))
}

pub fn describe(doc: &Document, row: &mut Row) {
    row.pages = doc.pages.len();
    // (shapes of a master page are met on each page that uses it: counted once)
    let mut seen = std::collections::HashSet::new();
    for p in &doc.pages {
        let own: Vec<Shape> = p.shapes.iter().filter(|s| !s.from_master || s.seq == 0 || seen.insert(s.seq)).cloned().collect();
        count(&own, row);
    }
    row.missing_fonts = openpub_core::fonts::used(doc).into_iter().filter(|f| openpub_core::fonts::metrics(f).is_none()).collect();
    row.losses = doc.losses.clone();
}

pub fn survey_file(path: &Path, base: &Path) -> Row {
    let mut row = Row { file: path.strip_prefix(base).unwrap_or(path).to_string_lossy().to_string(), ..Default::default() };
    if let Ok(meta) = std::fs::metadata(path) {
        row.kb = meta.len().div_ceil(1024);
        if let Ok(t) = meta.modified().map_err(|_| ()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).map_err(|_| ())) {
            row.modified = date((t.as_secs() / 86_400) as i64);
        }
    }
    let start = std::time::Instant::now();
    match crate::convert::read(path) {
        Ok(doc) => describe(&doc, &mut row),
        Err(e) => row.problem = Some(e),
    }
    row.seconds = start.elapsed().as_secs_f64();
    row
}

fn csv(field: &str) -> String {
    // (a leading = + - @ would be run as a formula by a spreadsheet: file names can start so)
    let guarded = if field.starts_with(['=', '+', '-', '@']) { format!("'{field}") } else { field.to_string() };
    if guarded.contains([',', '"', '\n', '\r']) { format!("\"{}\"", guarded.replace('"', "\"\"")) } else { guarded }
}

pub fn report(rows: &[Row]) -> String {
    let mut out = String::from("\u{feff}file,size (KB),last changed,opened,problem,seconds to open,pages,text boxes,pictures,tables,WordArt,fonts not installed here");
    for (_, heading, _) in LOSSES {
        out += &format!(",{heading}");
    }
    out += "\r\n";
    for r in rows {
        let cells = [
            csv(&r.file),
            r.kb.to_string(),
            r.modified.clone(),
            if r.problem.is_none() { "yes".into() } else { "no".into() },
            csv(r.problem.as_deref().unwrap_or("")),
            format!("{:.1}", r.seconds),
            r.pages.to_string(),
            r.text_boxes.to_string(),
            r.pictures.to_string(),
            r.tables.to_string(),
            r.wordart.to_string(),
            csv(&r.missing_fonts.join("; ")),
        ];
        out += &cells.join(",");
        for (key, _, _) in LOSSES {
            out += &format!(",{}", r.losses.get(key).copied().unwrap_or(0));
        }
        out += "\r\n";
    }
    out
}

/// The totals, with no file names.
pub fn summary(rows: &[Row], unreadable_folders: usize) -> String {
    let opened: Vec<&Row> = rows.iter().filter(|r| r.problem.is_none()).collect();
    let mut out = format!("OpenPub {} survey of Publisher files\r\n\r\n", env!("CARGO_PKG_VERSION"));
    out += &format!("Publisher files found:     {}\r\n", rows.len());
    out += &format!("  opened:                  {}\r\n", opened.len());
    out += &format!("  couldn't be opened:      {}\r\n", rows.len() - opened.len());
    if unreadable_folders > 0 {
        out += &format!("Folders that couldn't be read: {unreadable_folders}\r\n");
    }
    out += &format!("Pages in all:              {}\r\n", opened.iter().map(|r| r.pages).sum::<usize>());
    let slow = opened.iter().filter(|r| r.seconds > 5.0).count();
    out += &format!("Files taking over 5 seconds to open: {slow}\r\n");
    out += "\r\nWhat OpenPub doesn't draw as Publisher does       files   objects\r\n";
    for (key, _, name) in LOSSES {
        let files = opened.iter().filter(|r| r.losses.get(key).is_some_and(|n| *n > 0)).count();
        let objects: u32 = opened.iter().filter_map(|r| r.losses.get(key)).sum();
        out += &format!("  {name:<55}{files:>6}{objects:>10}\r\n");
    }
    let known: Vec<&str> = LOSSES.iter().map(|l| l.0).collect();
    let other: u32 = opened.iter().flat_map(|r| r.losses.iter()).filter(|(k, _)| !known.contains(&k.as_str())).map(|(_, n)| *n).sum();
    if other > 0 {
        out += &format!("  {:<55}{:>6}{other:>10}\r\n", "Other", "");
    }
    let mut fonts: BTreeMap<&str, usize> = BTreeMap::new();
    for r in &opened {
        for f in &r.missing_fonts {
            *fonts.entry(f.as_str()).or_default() += 1;
        }
    }
    let mut fonts: Vec<(&str, usize)> = fonts.into_iter().collect();
    fonts.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.to_lowercase().cmp(&b.0.to_lowercase())));
    let with_missing = opened.iter().filter(|r| !r.missing_fonts.is_empty()).count();
    out += &format!("\r\nFonts not installed on this computer: {} (used by {with_missing} of the files)\r\n", fonts.len());
    out += "Installing the ones at the top of this list fixes the most files.     files\r\n";
    for (f, n) in fonts.iter().take(60) {
        out += &format!("  {f:<64}{n:>6}\r\n");
    }
    if fonts.len() > 60 {
        out += &format!("  ... and {} more\r\n", fonts.len() - 60);
    }
    let mut problems: BTreeMap<&str, usize> = BTreeMap::new();
    for r in rows {
        if let Some(p) = &r.problem {
            *problems.entry(p.as_str()).or_default() += 1;
        }
    }
    if !problems.is_empty() {
        out += "\r\nWhy files couldn't be opened                                            files\r\n";
        for (p, n) in problems {
            out += &format!("  {:<64}{n:>6}\r\n", p.chars().take(62).collect::<String>());
        }
    }
    out
}

pub fn summary_path(report: &Path) -> PathBuf {
    let stem = report.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "openpub-survey".into());
    report.with_file_name(format!("{stem}-summary.txt"))
}

/// The whole survey. Returns the exit code.
pub fn run(o: &Options) -> i32 {
    let mut files = Vec::new();
    let mut unreadable = Vec::new();
    let base = if o.source.is_dir() {
        crate::convert::walk(&o.source, 0, &mut files, &mut unreadable);
        o.source.clone()
    } else {
        files.push(o.source.clone());
        o.source.parent().map(Path::to_path_buf).unwrap_or_default()
    };
    let rows: Vec<Row> = files.iter().map(|f| survey_file(f, &base)).collect();
    let write = |path: &Path, text: &str| -> std::io::Result<()> {
        if let Some(dir) = path.parent().filter(|d| !d.as_os_str().is_empty()) {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::File::create(path)?.write_all(text.as_bytes())
    };
    let done = write(&o.out, &report(&rows)).and_then(|()| write(&summary_path(&o.out), &summary(&rows, unreadable.len())));
    match done {
        Ok(()) => {
            if cfg!(debug_assertions) {
                eprintln!("{} files surveyed: {}", rows.len(), o.out.display());
            }
            0
        }
        Err(e) => {
            crate::convert::bad_command(&format!("the survey report {} couldn't be written: {e}", o.out.display()));
            1
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<OsString> {
        list.iter().map(OsString::from).collect()
    }

    #[test]
    fn command_line() {
        assert!(parse(&args(&["file.pub"])).is_none());
        let here = std::env::temp_dir();
        let o = parse(&args(&["--survey", here.to_str().unwrap()])).unwrap().unwrap();
        assert_eq!(o.out, PathBuf::from("openpub-survey.csv"));
        let o = parse(&args(&["--SURVEY", here.to_str().unwrap(), "--out", "x\\report"])).unwrap().unwrap();
        assert_eq!(o.out, PathBuf::from("x\\report.csv"));
        assert!(parse(&args(&["--survey"])).unwrap().is_err());
        assert!(parse(&args(&["--survey", "no such folder here"])).unwrap().is_err());
        assert!(parse(&args(&["--survey", here.to_str().unwrap(), "--overwrite"])).unwrap().is_err());
    }

    #[test]
    fn dates() {
        assert_eq!(date(0), "1970-01-01");
        assert_eq!(date(19_782), "2024-02-29");
        assert_eq!(date(20_807), "2026-12-20");
    }

    #[test]
    fn a_folder_is_surveyed() {
        let dir = std::env::temp_dir().join(format!("opub-survey-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("Year 7")).unwrap();
        // not publications at all: they get a line saying so, and the survey carries on
        std::fs::write(dir.join("=cmd, it's.pub"), [1u8; 3000]).unwrap();
        std::fs::write(dir.join("Year 7").join("damaged.pub"), b"not a publication").unwrap();
        std::fs::write(dir.join("notes.txt"), b"left alone").unwrap();
        let out = dir.join("report.csv");
        assert_eq!(run(&Options { source: dir.clone(), out: out.clone() }), 0);
        let text = std::fs::read_to_string(&out).unwrap();
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(lines.len(), 3, "{text}");
        assert!(lines[0].starts_with("\u{feff}file,") && lines[0].ends_with("links to a page or file"));
        // (a name that a spreadsheet would take for a formula is guarded, and quoted)
        assert!(lines[1].starts_with("\"'=cmd, it's.pub\",3,"), "{}", lines[1]);
        assert_eq!(csv("say \"hi\""), "\"say \"\"hi\"\"\"");
        assert!(lines[1].contains(",no,"));
        assert!(lines[2].starts_with("Year 7\\damaged.pub,1,"));
        let sum = std::fs::read_to_string(summary_path(&out)).unwrap();
        assert!(sum.contains("Publisher files found:     2") && sum.contains("couldn't be opened:      2"), "{sum}");
        assert!(!sum.contains("damaged.pub") && !sum.contains("Year 7"), "the summary names no files");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn totals() {
        let mut a = Row { file: "a.pub".into(), pages: 2, missing_fonts: vec!["Gecko".into(), "Aharoni".into()], ..Default::default() };
        a.losses.insert("wordart_plain".into(), 3);
        let b = Row { file: "b.pub".into(), pages: 5, missing_fonts: vec!["Aharoni".into()], ..Default::default() };
        let c = Row { file: "c.pub".into(), problem: Some("the file is damaged".into()), ..Default::default() };
        let s = summary(&[a, b, c], 0);
        assert!(s.contains("Pages in all:              7"), "{s}");
        let turned = s.lines().find(|l| l.contains("WordArt in a shape OpenPub draws straight")).unwrap();
        assert!(turned.trim_end().ends_with("1         3"), "{turned}");
        let (aharoni, gecko) = (s.find("  Aharoni").unwrap(), s.find("  Gecko").unwrap());
        assert!(aharoni < gecko, "the font missing from most files comes first");
        assert!(s.contains("the file is damaged"));
    }
}
