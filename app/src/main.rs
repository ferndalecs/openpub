//! OpenPub: a viewer and editor for Microsoft Publisher files.
//!
//! The window is a WebView2 page (see `web/`); this program serves that page, the opened
//! document (as JSON) and its pictures through the `openpub://` scheme, and does the file work
//! (open, save, export) the page asks for.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod assoc;
mod blocks;
mod clip;
mod convert;
mod merge;
mod opub;
mod options;
mod pdf;
mod recent;
mod recovery;
mod spell;
mod survey;
mod templates;
mod testaid;
mod wordpics;

use std::borrow::Cow;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use openpub_core::model::{Document, Image};
use tao::dpi::{LogicalSize, PhysicalPosition};
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy};
use tao::window::{Icon, WindowBuilder};
use wry::http::{Request, Response, header::CACHE_CONTROL, header::CONTENT_TYPE};
use wry::{DragDropEvent, WebViewBuilder, WebViewBuilderExtWindows};

const APP_HTML: &str = include_str!("../../web/app.html");
const APP_CSS: &str = include_str!("../../web/app.css");
const APP_JS: &str = include_str!("../../web/app.js");
const PASTE_JS: &str = include_str!("../../web/paste.js");
const DESIGNS_JS: &str = include_str!("../../web/designs.js");
const PARTS_JS: &str = include_str!("../../web/parts.js");
const CAPTIONS_JS: &str = include_str!("../../web/captions.js");
const LOOKS_JS: &str = include_str!("../../web/looks.js");
const PDFTAGS_JS: &str = include_str!("../../web/pdftags.js");
const SCHEMES_JS: &str = include_str!("../../web/schemes.js");
const MERGE_JS: &str = include_str!("../../web/merge.js");
const WORDFILE_JS: &str = include_str!("../../web/wordfile.js");
const EXCELFILE_JS: &str = include_str!("../../web/excelfile.js");
const KEYTIPS_JS: &str = include_str!("../../web/keytips.js");
const SPELLING_JS: &str = include_str!("../../web/spelling.js");
const CALENDAR_JS: &str = include_str!("../../web/calendar.js");
const TEXTCASE_JS: &str = include_str!("../../web/textcase.js");
const OPTIONS_JS: &str = include_str!("../../web/options.js");
/// The licences of OpenPub and of everything built into it (made by tools/licences.py), shown
/// under File > Options: they ask to be passed on with the program.
const LICENCES: &str = include_str!("../../THIRD-PARTY-LICENSES.txt");
const ICON_PNG: &[u8] = include_bytes!("../assets/openpub.png");

#[derive(Default)]
struct State {
    /// The open document as JSON (with its file name added).
    json: Option<String>,
    images: Vec<Image>,
    /// The pictures a mail merge list names (merge.rs), and the folder they came from. They are
    /// never part of the publication.
    merge_images: Vec<Image>,
    merge_folder: Option<PathBuf>,
    /// Smaller copies of pictures made for a PDF: (picture, size asked for, its length) -> copy.
    /// (None: the picture itself will do.)
    scaled: std::collections::HashMap<(usize, u32, usize), Option<(&'static str, Vec<u8>)>>,
    /// See-through pictures sent to a PDF as a JPEG and a mask (images::split_alpha), keyed the
    /// same way. (None: sent as one picture.)
    split: std::collections::HashMap<(usize, u32, usize), Option<(Vec<u8>, Vec<u8>)>>,
    /// The file the document came from.
    path: Option<PathBuf>,
    /// That file's last-modified time and size when this window opened or saved it: a different
    /// one at the next save means someone else saved it in between (a shared classroom folder).
    stamp: Option<(std::time::SystemTime, u64)>,
    /// Unsaved changes (reported by the page).
    dirty: bool,
    /// A test script is driving the program (no questions, nothing remembered).
    testing: bool,
    /// While testing: the answer to "lose the unsaved changes?" (instead of asking).
    test_answer: bool,
    /// While testing: ask in the page all the same (a test presses the buttons).
    test_ask: bool,
    /// Pictures of every page are being saved (File > Export): where, and how far it has got.
    pages_out: Option<PagesOut>,
    /// What was asked for while there were unsaved changes: it waits for the answer to
    /// "Save the changes first?" (Save / Don't save / Cancel, asked in the page).
    pending: Option<Pending>,
    /// Another question the page is asking (0.4.11), and the number its answer comes back with.
    question: Option<(u64, Question, String)>,
    /// The page is there to ask it; and it is waiting for Windows' print window.
    asks: bool,
    printing: bool,
    questions: u64,
    /// When the page was asked what to do with the changes before closing, until it says that the
    /// question is there: a page that hangs must not keep the window open.
    close_asked: Option<std::time::Instant>,
    /// The publication's name as shown ("Worksheet_8.pub", "Publication1").
    name: String,
    /// The recovery copy kept while there are unsaved changes (see recovery.rs).
    recovery: Option<recovery::Active>,
    /// Counts the times the copy was let go: a copy still being written for an older one is thrown away.
    recovery_gen: u64,
    autosave_busy: bool,
    /// Another copy came due while one was being written. Ask for the latest edits when it finishes.
    autosave_again: bool,
    /// While testing: recovery copies are written only when a test asks for them.
    autosave_test: bool,
    /// Recovery copies written (for tests).
    autosaves: u32,
    /// The last file or folder exported, for the Open and Show in folder buttons (0.4.16).
    exported: Option<PathBuf>,
    /// Smaller copies of pictures being made or waiting (see `UserEvent::Shrink`): for whom, and the copies.
    shrinking: String,
    shrunk: Vec<(usize, Option<openpub_core::images::Smaller>)>,
    /// The pictures the publication uses, as the page said then.
    shrink_used: Vec<usize>,
    /// While testing: what would have been started (other windows, exported files).
    started: Vec<String>,
}

/// Lets the current recovery copy go (the publication was saved, or closed on purpose).
fn drop_recovery(state: &Mutex<State>) {
    let mut st = state.lock().unwrap();
    st.recovery_gen += 1;
    st.autosave_again = false;
    if let Some(a) = st.recovery.take() {
        recovery::discard(a);
    }
}

/// Opens a recovery copy as the current publication, marked unsaved; this window keeps the copy
/// from now on. Returns the name shown.
fn recover(state: &Mutex<State>, file: &Path) -> Result<String, String> {
    let (doc, meta) = recovery::read(file)?;
    let name = if meta.name.is_empty() { "Recovered publication".to_string() } else { meta.name.clone() };
    let (json, images) = page_json(doc, &name, meta.original.as_deref(), true)?;
    drop_recovery(state);
    let mut st = state.lock().unwrap();
    st.json = Some(json);
    st.images = images;
    st.shrinking.clear();
    st.shrunk.clear();
    st.scaled.clear();
    st.split.clear();
    // (the changes are to the file as it was then: if it has been saved since, a save asks)
    st.stamp = meta.stamp(meta.original.as_deref().and_then(file_stamp));
    st.path = meta.original.clone();
    st.name = name.clone();
    st.dirty = true;
    st.recovery = recovery::adopt(file);
    Ok(name)
}

/// What to do once a save has finished.
#[derive(Clone, Copy, PartialEq)]
enum Then {
    Nothing,
    /// Carry on with what was waiting for the save (see `Pending`).
    Go,
}

/// Where the pictures of every page are going (File > Export): a folder of picture files, or a
/// Word document whose pages are the pictures.
struct PagesOut {
    sink: PagesSink,
    total: u32,
    done: u32,
}

enum PagesSink {
    /// `base`: the publication's name, for the files' names.
    Folder { dir: PathBuf, base: String, jpg: bool },
    Word(Box<wordpics::WordPics>),
}

/// A folder to make for the pictures of a publication's pages: "<name> pictures" in `parent`,
/// with a number after it if that is taken, so that nothing already there is written over.
fn pictures_folder(parent: &Path, name: &str) -> PathBuf {
    let first = parent.join(format!("{name} pictures"));
    if !first.exists() {
        return first;
    }
    (2..1000).map(|n| parent.join(format!("{name} pictures ({n})"))).find(|p| !p.exists()).unwrap_or(first)
}

/// The file for one page's picture: "<name> - page 07.png" (as many digits as the last page has, two at least).
fn page_picture_name(base: &str, n: u32, total: u32, jpg: bool) -> String {
    let width = total.to_string().len().max(2);
    format!("{base} - page {n:0width$}.{}", if jpg { "jpg" } else { "png" })
}

/// Something the page asks the person for the program (0.4.11; they were Windows' own boxes before).
enum Question {
    /// Changes left over from a window that closed unexpectedly: open them, or delete the copy?
    Recover(PathBuf),
    /// Someone else has saved the file since: keep both, or replace theirs?
    Clash { doc: String, then: Then, target: PathBuf },
    /// Open this address in the browser?
    Link(String),
}

/// Something that replaces the publication in the window, or closes it.
enum Pending {
    Close,
    Choose,
    Open(PathBuf),
    New { width: f64, height: f64, template: Option<String> },
    /// Work that wasn't saved, chosen from the list on File > Open.
    Unsaved(PathBuf),
}

/// "595.3,841.9,flyer": the page size of a new publication, and one of the page's own design names.
fn new_from(s: &str) -> Option<(f64, f64, Option<String>)> {
    let mut parts = s.split(',');
    let (w, h) = (parts.next()?.parse::<f64>().ok()?, parts.next()?.parse::<f64>().ok()?);
    (w.is_finite() && h.is_finite()).then(|| (w, h, parts.next().and_then(design_name)))
}
fn design_name(t: &str) -> Option<String> {
    (!t.is_empty() && t.len() <= 32 && t.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')).then(|| t.to_string())
}

/// Opens a file that was exported with the program Windows has for it, or shows it in its folder.
fn show_file(path: &Path, in_folder: bool) -> std::io::Result<()> {
    let mut cmd = std::process::Command::new("explorer.exe");
    #[cfg(windows)]
    {
        // (always in quotation marks: Explorer reads a comma outside them as the end of the name)
        use std::os::windows::process::CommandExt;
        cmd.raw_arg(format!("{}\"{}\"", if in_folder { "/select," } else { "" }, path.display()));
    }
    #[cfg(not(windows))]
    cmd.arg(if in_folder { path.parent().unwrap_or(path) } else { path });
    cmd.spawn().map(|_| ())
}

enum UserEvent {
    /// The copies a mail merge made: a publication to open in a window of its own.
    Merged(String),
    /// Ask for a file and open it (`window`: in a window of its own, 0.4.16).
    Choose { asked: bool, window: bool },
    /// Another OpenPub window, for this file or with this new publication ("--new=...").
    Window(std::ffi::OsString),
    /// Work that wasn't saved, from the list on File > Open: open it, or delete the copy.
    Unsaved { file: PathBuf, asked: bool },
    DeleteUnsaved(PathBuf),
    /// A row of the page's list that is out of date.
    UnsavedGone,
    /// Open the last file exported, or show it in its folder.
    ShowExported { folder: bool },
    /// Save a copy into the template folder: the school's, or the person's own; delete one's own.
    SaveTemplate { name: String, school: bool, replace: bool, doc: String },
    DeleteTemplate(PathBuf),
    /// Keep a recent file at the top of its list, or no longer.
    Pin { path: PathBuf, on: bool },
    /// The answer to "Save the changes first?": carry on with what was waiting, or drop it.
    Go(bool),
    /// Open a file; `asked`: the person has already agreed to lose unsaved changes.
    Open { path: PathBuf, asked: bool },
    /// Start a blank publication with this page size (points), perhaps from one of the designs.
    New { width: f64, height: f64, template: Option<String>, asked: bool },
    Loaded { path: PathBuf, result: Result<(String, Vec<Image>), String> },
    /// `to`: the file, once the person has said what to do about someone else's changes to it
    /// (true: keep both).
    Save { doc: String, ask: bool, then: Then, forced: Option<PathBuf>, to: Option<(PathBuf, bool)> },
    /// The window is to close.
    Close,
    /// The answer to a `Question`: "yes", "no" or "cancel".
    Answer { id: u64, value: String },
    /// `extra`: pictures the page made for this export only (PNG), which shapes' `as_picture`
    /// name by their place in the list.
    ExportDocx { doc: String, forced: Option<PathBuf>, extra: Vec<Vec<u8>> },
    ExportPdf { width: f64, height: f64, forced: Option<PathBuf> },
    Quit,
    /// A test asks for something only the program can do (debug builds; see testaid.rs).
    TestAid(serde_json::Value),
    PdfDone { target: PathBuf, result: Result<(), String> },
    /// Convert a folder of Publisher files in another OpenPub (File > Open > Convert a folder).
    /// (`forced`: a test's folder and output folder, instead of asking.)
    ConvertFolder { to: convert::Format, forced: Option<(PathBuf, Option<PathBuf>)> },
    /// That conversion has finished: its log, and its exit code.
    ConvertFinished { log: Option<PathBuf>, code: i32 },
    /// Converting to PDF: the file `n` of the list has taken too long.
    ConvertTimeout(usize),
    /// Converting to PDF: the page couldn't make the PDF of the file it was given.
    ConvertError(String),
    /// (true: several may be chosen, 0.4.10)
    AddPicture(bool),
    /// A picture the person chose has been read (or couldn't be).
    PictureReady(Result<(Image, u32, u32), String>),
    /// The page sent the publication for a recovery copy.
    Autosave { doc: String },
    /// A recovery copy has been written to a temporary file (or couldn't be).
    Autosaved { generation: u64, file: PathBuf, result: Result<PathBuf, String> },
    /// The page has loaded: offer any work left over from a window that closed unexpectedly.
    Ready,
    Associate,
    /// File > Options: one setting changed ({key, value}), or all of them back to the usual.
    Option(serde_json::Value),
    /// File > Options: choose the folder Open and Save start in.
    OptionFolder,
    /// Open a web or e-mail address in the person's browser, after asking.
    OpenLink(String),
    /// Save a picture of a page (PNG or JPEG data from the page) where the person chooses.
    SavePng { data: Vec<u8>, name: String, forced: Option<PathBuf> },
    /// Pictures of every page are wanted: ask for a folder and make one inside it for them - or,
    /// with `word` (the page's size in points), ask for a Word document to put them in.
    PagesStart { name: String, total: u32, jpg: bool, forced: Option<PathBuf>, word: Option<(f64, f64)> },
    /// The picture of page `n` (PNG or JPEG data from the page) and the page's words.
    SavePage { n: u32, data: Vec<u8>, words: String },
    /// The page has given up making the pictures.
    PagesStop,
    /// Files are being dragged over the window: 0 none, 1 to open, 2 pictures to add.
    Drag(u8),
    /// Picture files to add (dropped on the window), at a point of the window (physical pixels).
    AddPictures { paths: Vec<PathBuf>, at: Option<(f64, f64)> },
    /// A picture pasted in the page (the bytes of the file).
    PastePicture(Vec<u8>),
    /// Pictures read for adding (and the ones that couldn't be).
    PicturesReady { items: Vec<(Image, u32, u32)>, errors: Vec<String>, at: Option<(f64, f64)> },
    /// Pictures the page made itself (the tiles of a picture border): stored, then their numbers
    /// handed back with `token`.
    AddImages { token: String, list: Vec<Vec<u8>> },
    /// Make the pictures of the open publication smaller (0.4.17): `jobs`, which and how; `used`, all
    /// that it uses. The copies wait until the page asks for them.
    Shrink { token: String, jobs: Vec<(usize, openpub_core::images::Wanted)>, used: Vec<usize> },
    /// So many of them are done, of so many.
    ShrinkAt { token: String, done: usize, all: usize },
    /// They have been made (none: that one stays as it is).
    Shrunk { token: String, made: Vec<(usize, Option<openpub_core::images::Smaller>)> },
    /// The page takes them, or doesn't want them.
    UseShrunk { token: String, wanted: bool },
    /// Objects were copied in the page (`doc`: a publication of one page holding them): they
    /// are also kept for other OpenPub windows (see clip.rs).
    ClipCopy { id: String, doc: String },
    /// The page has put that copy on the clipboard: note the clipboard's state next to it
    /// (`seq`, tests only: a state to note instead of the real one).
    ClipMark { id: String, seq: Option<u32> },
    /// The page has drawn the objects copied last, for other programs (0.4.19).
    ClipPicture { id: String, picture: clip::Picture },
    /// The page is about to paste: is the clipboard a copy of objects from an OpenPub window?
    /// `have`: the copy the page has itself; `mark`: the id the paste brought with it, if any.
    ClipPaste { token: u64, have: String, mark: String },
    /// A copy from another window has been read (or couldn't be).
    ClipRead { token: u64, id: String, result: Result<Box<Document>, String> },
    /// (0.3.84) Page parts of one's own (blocks.rs): list them; save the objects in `doc` as one;
    /// delete one; put one on the page (answered as a paste from another window is).
    PartsList,
    PartSave { name: String, school: bool, doc: String },
    PartDelete(String),
    PartRename { id: String, name: String },
    PartTake { token: u64, id: String },
    /// The parts, for the page, after one of those: { parts, school, done, error }.
    Parts(serde_json::Value),
    /// (0.3.86) The spelling check: what to check, suggestions for a word, a word for the
    /// person's dictionary; and the answer for the page.
    Spell(serde_json::Value),
    /// (0.4.4) The pictures a mail merge list names, from a folder the user picks (`again`: from
    /// the one picked before), at most `max` pixels big; and what was found.
    MergePictures { names: Vec<String>, max: u32, again: bool, folder: Option<PathBuf> },
    MergeRead { folder: PathBuf, list: Vec<Option<Result<(Image, u32, u32), String>>> },
    Spelled(serde_json::Value),
}

/// Picture files OpenPub can add.
/// The kinds of picture file OpenPub adds (0.4.10: WebP, as many pictures on web pages are).
const PICTURES: &[&str] = &["png", "jpg", "jpeg", "jfif", "gif", "bmp", "tif", "tiff", "webp"];
fn is_picture(p: &Path) -> bool {
    let e = p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    PICTURES.contains(&e.as_str())
}
/// Files dropped on the window: pictures to add when they are all pictures, else a file to open.
fn dropped(paths: &[PathBuf]) -> u8 {
    if !paths.is_empty() && paths.iter().all(|p| is_picture(p)) { 2 } else { 1 }
}

/// Reads picture bytes for adding (pasted pictures), guarded like files.
fn prepare_picture(bytes: Vec<u8>, what: &str) -> Result<(Image, u32, u32), String> {
    let (img, w, h) = std::panic::catch_unwind(|| openpub_core::images::prepare(bytes)).unwrap_or_else(|_| Err(format!("{what} is damaged or isn't a picture OpenPub can read.")))?;
    if w == 0 || h == 0 || w > 30000 || h > 30000 {
        return Err(format!("{what} is too large to add ({w} × {h} pixels)."));
    }
    Ok((img, w, h))
}

/// What the page may load: only its own files and the open document's pictures. Nothing from the
/// network, no scripts but the program's own, no frames, plug-ins or form posts - so even a
/// document crafted to smuggle something into the page has nowhere to send or fetch anything.
const CONTENT_POLICY: &str = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'";

fn respond(mime: &str, body: Cow<'static, [u8]>, cache: bool) -> Response<Cow<'static, [u8]>> {
    // (a type that can't go in a header - from a damaged file - is sent as plain data)
    let mime = if mime.bytes().all(|b| b.is_ascii_graphic() || b == b' ') && !mime.is_empty() { mime } else { "application/octet-stream" };
    Response::builder()
        .header(CONTENT_TYPE, mime)
        .header(CACHE_CONTROL, if cache { "max-age=31536000, immutable" } else { "no-store" })
        .header("Content-Security-Policy", CONTENT_POLICY)
        .header("X-Content-Type-Options", "nosniff")
        .body(body)
        .unwrap_or_else(|_| Response::new(Cow::Borrowed(&b""[..])))
}

/// The page is only ever the program's own (served as openpub://localhost, which WebView2 shows
/// as http://openpub.localhost).
fn own_page(url: &str) -> bool {
    let u = url.to_ascii_lowercase();
    ["openpub://localhost/", "http://openpub.localhost/", "https://openpub.localhost/"].iter().any(|p| u.starts_with(p)) || u == "about:blank"
}

fn serve(state: &Mutex<State>, request: Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let path = request.uri().path().trim_start_matches('/');
    let js = "text/javascript; charset=utf-8";
    match path {
        "" | "index.html" | "app.html" => respond("text/html; charset=utf-8", APP_HTML.as_bytes().into(), false),
        "app.css" => respond("text/css; charset=utf-8", APP_CSS.as_bytes().into(), false),
        "app.js" => respond(js, APP_JS.as_bytes().into(), false),
        "paste.js" => respond(js, PASTE_JS.as_bytes().into(), false),
        "designs.js" => respond(js, DESIGNS_JS.as_bytes().into(), false),
        "parts.js" => respond(js, PARTS_JS.as_bytes().into(), false),
        "captions.js" => respond(js, CAPTIONS_JS.as_bytes().into(), false),
        "looks.js" => respond(js, LOOKS_JS.as_bytes().into(), false),
        "pdftags.js" => respond(js, PDFTAGS_JS.as_bytes().into(), false),
        "schemes.js" => respond(js, SCHEMES_JS.as_bytes().into(), false),
        "merge.js" => respond(js, MERGE_JS.as_bytes().into(), false),
        "wordfile.js" => respond(js, WORDFILE_JS.as_bytes().into(), false),
        "excelfile.js" => respond(js, EXCELFILE_JS.as_bytes().into(), false),
        "keytips.js" => respond(js, KEYTIPS_JS.as_bytes().into(), false),
        "spelling.js" => respond(js, SPELLING_JS.as_bytes().into(), false),
        "calendar.js" => respond(js, CALENDAR_JS.as_bytes().into(), false),
        "textcase.js" => respond(js, TEXTCASE_JS.as_bytes().into(), false),
        "options.js" => respond(js, OPTIONS_JS.as_bytes().into(), false),
        "render.js" => respond(js, openpub_core::export::RENDER_JS.as_bytes().into(), false),
        "hyphen.js" => respond(js, openpub_core::export::HYPHEN_JS.as_bytes().into(), false),
        // what the start screen should offer
        "start.json" => {
            let ask = !state.lock().unwrap().testing && !options::assoc_asked() && !assoc::pub_is_ours();
            respond("application/json; charset=utf-8", format!("{{\"askAssoc\":{ask}}}").into_bytes().into(), false)
        }
        "options.json" => respond("application/json; charset=utf-8", options::json().into_bytes().into(), false),
        "about.json" => respond("application/json; charset=utf-8", format!("{{\"version\":\"{}\"}}", env!("CARGO_PKG_VERSION")).into_bytes().into(), false),
        "licences.txt" => respond("text/plain; charset=utf-8", LICENCES.as_bytes().into(), false),
        "templatefolder.json" => respond("application/json; charset=utf-8", templates::folder_json().into_bytes().into(), false),
        "templates.json" => respond("application/json; charset=utf-8", templates::json().into_bytes().into(), false),
        "owntemplates.json" => {
            let testing = state.lock().unwrap().testing;
            respond("application/json; charset=utf-8", templates::own_json(testing).into_bytes().into(), false)
        }
        // (a test run is shown nobody's unsaved work, but for a test with a folder of its own)
        "unsaved.json" => {
            let list = if state.lock().unwrap().testing && recent::test_own().is_none() { "[]".to_string() } else { recovery::json() };
            respond("application/json; charset=utf-8", list.into_bytes().into(), false)
        }
        "recent.json" => respond("application/json; charset=utf-8", recent::json().into_bytes().into(), false),
        // the fonts installed on this computer, for the font list
        // (how tall the lines of a font are, for one the publication hasn't used yet: its name in hex)
        p if p.starts_with("fontinfo/") => {
            let name: Option<Vec<u8>> = p[9..].as_bytes().chunks(2).take(200).map(|c| std::str::from_utf8(c).ok().and_then(|c| u8::from_str_radix(c, 16).ok())).collect();
            let m = name.and_then(|n| String::from_utf8(n).ok()).and_then(|n| openpub_core::fonts::metrics(&n));
            respond("application/json; charset=utf-8", serde_json::to_string(&m).unwrap_or_else(|_| "null".into()).into_bytes().into(), false)
        }
        "fonts.json" => respond("application/json; charset=utf-8", serde_json::to_string(openpub_core::fonts::families()).unwrap_or_else(|_| "[]".into()).into_bytes().into(), false),
        "windows.json" if cfg!(debug_assertions) => respond("application/json; charset=utf-8", testaid::windows_json().into_bytes().into(), false),
        "state.json" if cfg!(debug_assertions) => {
            let st = state.lock().unwrap();
            let rec = st.recovery.as_ref().map(|a| a.file.to_string_lossy().to_string());
            let body = serde_json::json!({ "dirty": st.dirty, "recovery": rec, "autosaves": st.autosaves, "path": st.path, "exported": st.exported, "started": st.started });
            respond("application/json; charset=utf-8", body.to_string().into_bytes().into(), false)
        }
        "doc.json" => {
            let st = state.lock().unwrap();
            let body = st.json.clone().unwrap_or_else(|| "{}".into());
            respond("application/json; charset=utf-8", body.into_bytes().into(), false)
        }
        // a picture in one of the person's own page parts (blocks.rs): "partimg/<id>/<number>"
        p if p.starts_with("partimg/") => match blocks::image(&p[8..]) {
            Some(img) => respond(&img.mime, img.bytes.into(), true),
            None => Response::builder().status(404).body(Cow::Borrowed(&b""[..])).unwrap(),
        },
        // which pictures go to a PDF as a JPEG and a mask: "?q=picture:size,..." -> [picture, ...]
        "split.json" => {
            let mut st = state.lock().unwrap();
            let q = query_value(request.uri().query(), "q").unwrap_or_default();
            let mut out = Vec::new();
            for item in q.split(',').take(5000) {
                let Some((i, m)) = item.split_once(':') else { continue };
                let (Ok(i), Ok(m)) = (i.parse::<usize>(), m.parse::<u32>()) else { continue };
                if i < st.images.len() && (16..=20000).contains(&m) && split_of(&mut st, i, m).is_some() {
                    out.push(i);
                }
            }
            respond("application/json; charset=utf-8", serde_json::to_string(&out).unwrap_or_else(|_| "[]".into()).into_bytes().into(), false)
        }
        p if p.starts_with("img/") => {
            let mut st = state.lock().unwrap();
            if let Some(img) = p[4..].parse::<usize>().ok().and_then(|i| i.checked_sub(merge::FIRST_PICTURE)).and_then(|i| st.merge_images.get(i)) {
                return respond(&img.mime, img.bytes.clone().into(), true);
            }
            let Some(i) = p[4..].parse::<usize>().ok().filter(|i| *i < st.images.len()) else {
                return Response::builder().status(404).body(Cow::Borrowed(&b""[..])).unwrap();
            };
            // "?max=N": a copy no bigger than N pixels on its longer side (for a PDF)
            let max = query_value(request.uri().query(), "max").and_then(|v| v.parse::<u32>().ok()).filter(|m| (16..=20000).contains(m));
            // "&part=color" / "&part=mask": the two halves of a see-through picture (split.json)
            let part = query_value(request.uri().query(), "part");
            if let (Some(max), Some(part)) = (max, part.as_deref()) {
                if let Some((color, mask)) = split_of(&mut st, i, max) {
                    return match part {
                        "color" => respond("image/jpeg", color.clone().into(), true),
                        _ => respond("image/png", mask.clone().into(), true),
                    };
                }
            }
            if let Some(max) = max {
                let key = (i, max, st.images[i].bytes.len());
                if !st.scaled.contains_key(&key) {
                    let copy = openpub_core::images::fit(&st.images[i].bytes, max);
                    st.scaled.insert(key, copy);
                }
                if let Some(Some((mime, bytes))) = st.scaled.get(&key) {
                    return respond(mime, bytes.clone().into(), true);
                }
            }
            let img = &st.images[i];
            respond(&img.mime, img.bytes.clone().into(), true)
        }
        _ => Response::builder().status(404).body(Cow::Borrowed(&b""[..])).unwrap(),
    }
}

/// A value from a URL's query ("max" in "v=3&max=400").
fn query_value(query: Option<&str>, key: &str) -> Option<String> {
    query?.split('&').find_map(|kv| kv.split_once('=').filter(|(k, _)| *k == key).map(|(_, v)| v.to_string()))
}

/// Picture `i` as a JPEG and a mask at `max` pixels, made once (None: not split).
fn split_of(st: &mut State, i: usize, max: u32) -> Option<&(Vec<u8>, Vec<u8>)> {
    let key = (i, max, st.images[i].bytes.len());
    if !st.split.contains_key(&key) {
        let made = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| openpub_core::images::split_alpha(&st.images[i].bytes, max))).ok().flatten();
        st.split.insert(key, made);
    }
    st.split.get(&key).and_then(|v| v.as_ref())
}

fn file_name(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
}

/// A file's last-modified time and size (None if it isn't there).
fn file_stamp(path: &Path) -> Option<(std::time::SystemTime, u64)> {
    let m = std::fs::metadata(path).ok()?;
    Some((m.modified().ok()?, m.len()))
}

/// "Poster (2).opub", "Poster (3).opub"... the first name not taken in the same folder.
fn copy_name(path: &Path) -> Option<PathBuf> {
    let stem = path.file_stem()?.to_string_lossy().to_string();
    let ext = path.extension().map(|e| e.to_string_lossy().to_string()).unwrap_or_else(|| "opub".into());
    (2..1000).map(|n| path.with_file_name(format!("{stem} ({n}).{ext}"))).find(|p| !p.exists())
}

fn is_opub(path: &Path) -> bool {
    path.extension().map(|e| e.eq_ignore_ascii_case("opub")).unwrap_or(false)
}

/// Reads a `.pub` or `.opub` file: the document as JSON for the page, and its pictures.
fn load(path: &Path) -> Result<(String, Vec<Image>), String> {
    let kind = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if ["docx", "docm", "dotx", "doc", "rtf", "odt", "txt"].contains(&kind.as_str()) {
        return Err("This isn't a publication. To use the text of a Word document, open or start a publication and choose Insert > Word file.".into());
    }
    let doc = if is_opub(path) { opub::read(path)? } else { openpub_core::pubfile::load(path)? };
    // (one of the school's templates is an untitled copy: its name, and no path; so are the
    // copies made by a mail merge)
    if templates::contains(path) || merge::waiting(path) {
        let (json, images) = page_json(doc, &templates::name(path), None, false)?;
        // (the copies are in no file of the person's yet: they count as not saved)
        return Ok((if merge::waiting(path) { json.replacen('{', "{\"copies\":true,", 1) } else { json }, images));
    }
    page_json(doc, &file_name(path), Some(path), false)
}

/// A document as JSON for the page (`recovered`: from a recovery copy, so unsaved), and its pictures.
fn page_json(mut doc: Document, name: &str, path: Option<&Path>, recovered: bool) -> Result<(String, Vec<Image>), String> {
    let images = std::mem::take(&mut doc.images);
    let mut value = serde_json::to_value(&doc).map_err(|e| e.to_string())?;
    // the page only needs to know how many pictures there are
    value["images"] = serde_json::Value::Array(images.iter().map(|i| serde_json::json!({ "mime": i.mime, "orientation": i.orientation })).collect());
    value["name"] = name.into();
    if let Some(p) = path {
        value["path"] = p.to_string_lossy().to_string().into();
    }
    if recovered {
        value["recovered"] = true.into();
    }
    Ok((value.to_string(), images))
}

/// A blank one-page publication, as JSON for the page.
fn blank(width: f64, height: f64, name: &str, template: Option<&str>) -> String {
    let mut doc = Document { width, height, default_tab: 36.0, ..Default::default() };
    doc.pages.push(openpub_core::model::Page { name: String::new(), number: 1, shapes: Vec::new(), ..Default::default() });
    // line spacing needs the metrics of the fonts people are likely to pick
    for font in ["Calibri", "Arial", "Times New Roman", "Cambria", "Georgia", "Verdana", "Tahoma", "Segoe UI", "Comic Sans MS", "Century Gothic", "Arial Black"] {
        if let Some(m) = openpub_core::fonts::metrics(font) {
            doc.fonts.insert(font.to_string(), m);
        }
    }
    let mut value = serde_json::to_value(&doc).unwrap_or_default();
    value["name"] = name.into();
    if let Some(t) = template {
        value["template"] = t.into();
    }
    value.to_string()
}

/// The document the page sent, with the pictures put back.
fn document_from(json: &str, images: &[Image]) -> Result<Document, String> {
    let bad = |e| format!("The document couldn't be read back: {e}");
    let mut value: serde_json::Value = serde_json::from_str(json).map_err(bad)?;
    // (what the page knows of the pictures isn't needed, and it may not know of all of them)
    if let Some(o) = value.as_object_mut() {
        o.remove("images");
    }
    let mut doc: Document = serde_json::from_value(value).map_err(bad)?;
    doc.images = images.to_vec();
    Ok(doc)
}

fn js_string(s: &str) -> String {
    serde_json::to_string(s).unwrap()
}

/// A conversion to PDF under way in a hidden window (see convert.rs).
struct PdfJob {
    items: Vec<convert::Item>,
    /// How many of `items` have been started.
    next: usize,
    /// The file being converted.
    current: Option<convert::Item>,
    log: convert::Log,
}

/// How long one publication may take to become a PDF before it's given up on.
const PDF_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(300);

/// Starts on the next file of a PDF conversion, or ends the program when all are done.
fn next_pdf(job: &mut PdfJob, proxy: &EventLoopProxy<UserEvent>) {
    let Some(item) = job.items.get(job.next).cloned() else {
        std::process::exit(job.log.finish());
    };
    job.next += 1;
    job.current = Some(item.clone());
    let n = job.next;
    let watch = proxy.clone();
    std::thread::spawn(move || {
        std::thread::sleep(PDF_TIMEOUT);
        let _ = watch.send_event(UserEvent::ConvertTimeout(n));
    });
    let _ = proxy.send_event(UserEvent::Open { path: item.src, asked: true });
}

fn main() -> wry::Result<()> {
    let mut initial: Option<PathBuf> = None;
    let mut test_script: Option<String> = None;
    let mut fresh: Option<(f64, f64, Option<String>)> = None;
    let args: Vec<std::ffi::OsString> = std::env::args_os().skip(1).collect();
    // a survey of a folder of Publisher files (no window)
    match survey::parse(&args) {
        None => {}
        Some(Err(e)) => std::process::exit(convert::bad_command(&format!("{e}\n  Use: {}", survey::USAGE))),
        Some(Ok(o)) => std::process::exit(survey::run(&o)),
    }
    // converting many files at once (no window, or a hidden one for PDFs)
    let mut job: Option<PdfJob> = match convert::parse(&args) {
        None => None,
        Some(Err(e)) => std::process::exit(convert::bad_command(&e)),
        Some(Ok(o)) => {
            let plan = convert::plan(&o).unwrap_or_else(|e| std::process::exit(convert::bad_command(&e)));
            if o.to != convert::Format::Pdf || plan.items.is_empty() {
                std::process::exit(convert::run_windowless(&o, &plan));
            }
            let mut log = convert::Log::open(&plan.base);
            log.start(&o, &plan);
            Some(PdfJob { items: plan.items, next: 0, current: None, log })
        }
    };
    let converting = job.is_some();
    for arg in if converting { Vec::new() } else { args } {
        match arg.to_str() {
            Some("--register") => {
                std::process::exit(if assoc::register().is_ok() { 0 } else { 1 });
            }
            Some("--unregister") => {
                std::process::exit(if assoc::unregister().is_ok() { 0 } else { 1 });
            }
            // development aid: run a script in the page once the document has loaded
            Some(a) if cfg!(debug_assertions) && a.starts_with("--eval=") => test_script = std::fs::read_to_string(&a[7..]).ok(),
            // (a new publication in a window of its own: File > New with "In a new window")
            Some(a) if a.starts_with("--new=") => fresh = new_from(&a[6..]),
            _ => initial = Some(PathBuf::from(arg)),
        }
    }
    let state = Arc::new(Mutex::new(State::default()));
    let testing = test_script.is_some();
    // (OPENPUB_TEST_KEEP: a test of the settings file itself, run with a LOCALAPPDATA of its own)
    if testing && std::env::var_os("OPENPUB_TEST_KEEP").is_none() {
        options::testing();
    }
    {
        let mut st = state.lock().unwrap();
        st.testing = testing;
        st.test_answer = true;
        // (OPENPUB_TEST_ASK: questions are asked in the page from the start, tools/rectest.ps1)
        st.test_ask = testing && std::env::var_os("OPENPUB_TEST_ASK").is_some();
        // (objects copied for other windows more than a day ago are thrown away)
        if let Some(d) = clip::dir(testing) {
            clip::tidy(&d);
        }
        if let Some(d) = merge::dir(testing) {
            merge::tidy(&d);
        }
    }
    // Once the program's page has loaded, the window never navigates again: no reloading (F5, the
    // context menu's Refresh), which would throw away unsaved changes.
    let page_ready = Arc::new(AtomicBool::new(false));
    let mut untitled = 0;

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    let icon = openpub_core::images::rgba(ICON_PNG).and_then(|(rgba, w, h)| Icon::from_rgba(rgba, w, h).ok());
    let mut builder = WindowBuilder::new().with_title("OpenPub").with_window_icon(icon).with_inner_size(LogicalSize::new(1360.0, 900.0));
    // development aid: a test run can put its window somewhere out of the way (another monitor)
    // without taking the keyboard from whoever is working: OPENPUB_TEST_POS=x,y (screen pixels)
    let quiet = testing && cfg!(debug_assertions) && std::env::var("OPENPUB_TEST_POS").is_ok();
    if quiet {
        let pos: Vec<i32> = std::env::var("OPENPUB_TEST_POS").unwrap_or_default().split(',').filter_map(|v| v.trim().parse().ok()).collect();
        if let [x, y] = pos[..] {
            builder = builder.with_position(PhysicalPosition::new(x, y));
        }
        builder = builder.with_focused(false);
        // and can be made the size of a small school screen: OPENPUB_TEST_SIZE=1024,740
        let size: Vec<f64> = std::env::var("OPENPUB_TEST_SIZE").unwrap_or_default().split(',').filter_map(|v| v.trim().parse().ok()).collect();
        if let [w, h] = size[..] {
            builder = builder.with_inner_size(LogicalSize::new(w, h));
        }
    }
    // (a conversion to PDF draws its pages in a window nobody sees)
    if converting {
        builder = builder.with_visible(false).with_focused(false);
    }
    let quiet = quiet || converting;
    let window = builder.build(&event_loop).expect("window");

    // WebView2 keeps its working files (cache, settings) in a folder: by default next to the
    // program, which ordinary users can't write to once it is installed in Program Files. Use the
    // person's own profile - or, where that can't be written to (a broken or redirected profile
    // on a school PC), the temporary folder: without a folder it can write to, the window can't
    // start at all.
    let mut data_dirs: Vec<PathBuf> = recent::app_dirs().into_iter().map(|d| d.join("WebView2")).filter(|d| recent::writable(d)).collect();
    if data_dirs.is_empty() {
        data_dirs = recent::app_dirs().into_iter().map(|d| d.join("WebView2")).collect();
    }
    let mut contexts: Vec<wry::WebContext> = data_dirs.into_iter().map(|d| wry::WebContext::new(Some(d))).collect();
    let mut attempt = 0;
    let webview = loop {
        let built = make_webview(&window, contexts.get_mut(attempt), &state, &proxy, &page_ready, quiet);
        match built {
            Ok(w) => break Ok(w),
            // (the next folder, if there is one)
            Err(_) if attempt + 1 < contexts.len() => attempt += 1,
            Err(e) => break Err(e),
        }
    };
    let webview = match webview {
        Ok(w) => w,
        Err(e) => {
            // most likely the Microsoft Edge WebView2 Runtime is missing or damaged: say so, rather
            // than closing without a word (a test run only reports it; a conversion logs it)
            if let Some(j) = &mut job {
                j.log.line(&format!("  NOT CONVERTED    (any of the {} files): OpenPub couldn't start the Microsoft Edge WebView2 Runtime it draws pages with ({e})", j.items.len()));
                j.log.failed += j.items.len();
                std::process::exit(j.log.finish());
            }
            if !testing {
                rfd::MessageDialog::new()
                    .set_title("OpenPub")
                    .set_level(rfd::MessageLevel::Error)
                    .set_description(format!("OpenPub couldn't start its window. It needs the Microsoft Edge WebView2 Runtime, which may be missing or out of date on this computer - ask your IT support to install or repair it.

({e})"))
                    .show();
            }
            return Err(e);
        }
    };
    // (the working folder in use must live as long as the window)
    let _web_context = contexts;

    let initial_path = initial.clone();
    if let Some(p) = initial {
        let _ = proxy.send_event(UserEvent::Open { path: p, asked: false });
    } else if let Some((width, height, template)) = fresh.clone() {
        let _ = proxy.send_event(UserEvent::New { width, height, template, asked: false });
    }

    let note = |webview: &wry::WebView, msg: &str| {
        let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.note({})", js_string(msg)));
    };
    // (0.4.16) said when a file has been exported, with buttons to open it and to see where it is
    let exported = |state: &Mutex<State>, webview: &wry::WebView, path: &Path, msg: &str| {
        state.lock().unwrap().exported = Some(path.to_path_buf());
        let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.exported({}, {})", js_string(msg), path.is_dir()));
    };
    let error = |webview: &wry::WebView, msg: &str| {
        let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.error({})", js_string(msg)));
    };
    // Unsaved changes, and something is about to replace the publication: the page asks "Save
    // the changes first?" with Save, Don't save and Cancel, and what was asked for waits for the
    // answer (false: not now).
    let discard_ok = |state: &Mutex<State>, webview: &wry::WebView, pending: Pending| -> bool {
        {
            let mut st = state.lock().unwrap();
            if !st.dirty {
                return true;
            }
            if st.testing && !st.test_ask {
                return st.test_answer;
            }
            st.pending = Some(pending);
        }
        let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.askUnsaved()");
        false
    };

    // A question the page asks in OpenPub's own box: { title, text, yes, no, cancel }. The answer
    // comes back as `UserEvent::Answer`.
    let ask = |state: &Mutex<State>, webview: &wry::WebView, question: Question, words: serde_json::Value| {
        let script = {
            let mut st = state.lock().unwrap();
            st.questions += 1;
            let script = format!("window.OpenPubApp && OpenPubApp.question({}, {words})", st.questions);
            st.question = Some((st.questions, question, script.clone()));
            if !st.asks {
                return; // (the page is still loading: `Ready` asks)
            }
            script
        };
        let _ = webview.evaluate_script(&script);
    };
    // "Recover the changes?"; a test that doesn't ask in the page has its answer ready
    let ask_recover = move |state: &Mutex<State>, webview: &wry::WebView, file: &Path, name: &str, time: u64| -> Option<bool> {
        {
            let st = state.lock().unwrap();
            if st.testing && !st.test_ask {
                return Some(st.test_answer);
            }
        }
        ask(state, webview, Question::Recover(file.to_path_buf()), serde_json::json!({
            "title": format!("Recover the changes to \u{201c}{name}\u{201d}?"),
            "text": format!("OpenPub closed before they were saved. A copy of them was kept at {}.", recovery::when(time)),
            "yes": "Recover", "yesHint": "Open the changes now", "no": "Delete the copy", "noHint": "The changes are lost", "cancel": "Decide later", "cancelHint": "The copy is kept, and OpenPub asks again (Esc)",
        }));
        None
    };
    let settle_recover = move |state: &Mutex<State>, window: &tao::window::Window, webview: &wry::WebView, file: &Path, yes: bool| {
        if !yes {
            // (another window may have opened it meanwhile)
            if recovery::is_orphan(file) {
                recovery::delete(file);
            }
            let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.unsavedList()");
            return;
        }
        match recover(state, file) {
            Ok(name) => {
                window.set_title(&format!("{name} \u{2013} OpenPub"));
                let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.reload()");
            }
            Err(e) => error(webview, &format!("The copy couldn't be recovered: {e}")),
        }
    };
    let initial_given = initial_path.is_some() || fresh.is_some();

    let mut opened_before = false;
    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::LoopDestroyed => drop_recovery(&state),
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                let _ = proxy.send_event(UserEvent::Close);
            }
            Event::UserEvent(UserEvent::Close) => {
                // (the page can't ask while Windows' print window is up)
                if state.lock().map(|st| st.dirty && st.printing).unwrap_or(false) {
                    rfd::MessageDialog::new()
                        .set_parent(&window)
                        .set_title("OpenPub")
                        .set_level(rfd::MessageLevel::Info)
                        .set_description("Close the print window first, then close OpenPub.")
                        .show();
                    return;
                }
                let hung = {
                    let mut st = state.lock().unwrap();
                    if !st.dirty || (st.testing && !st.test_ask) {
                        *control_flow = ControlFlow::Exit;
                        return;
                    }
                    st.pending = Some(Pending::Close);
                    let since = *st.close_asked.get_or_insert_with(std::time::Instant::now);
                    since.elapsed() > std::time::Duration::from_secs(3)
                };
                // the page asks, as for New and Open
                if !hung {
                    let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.askUnsaved(true)");
                    return;
                }
                // it was asked before and never showed the question: Windows asks instead
                let answer = rfd::MessageDialog::new()
                    .set_parent(&window)
                    .set_title("OpenPub")
                    .set_level(rfd::MessageLevel::Warning)
                    .set_description("OpenPub isn't answering, and there are changes that haven't been saved.\n\nClose it anyway? OpenPub offers the changes it kept a copy of when it is next opened.")
                    .set_buttons(rfd::MessageButtons::OkCancel)
                    .show();
                if answer == rfd::MessageDialogResult::Ok {
                    // (the recovery copy is left where it is)
                    std::process::exit(0);
                }
            }
            Event::UserEvent(UserEvent::Answer { id, value }) => {
                let question = {
                    let mut st = state.lock().unwrap();
                    if st.question.as_ref().is_none_or(|q| q.0 != id) {
                        return;
                    }
                    st.question.take()
                };
                let (yes, no) = (value == "yes", value == "no");
                match question {
                    Some((_, Question::Recover(f), _)) if yes || no => settle_recover(&state, &window, &webview, &f, yes),
                    Some((_, Question::Clash { doc, then, target }, _)) if yes || no => {
                        let _ = proxy.send_event(UserEvent::Save { doc, ask: false, then, forced: None, to: Some((target, yes)) });
                    }
                    Some((_, Question::Link(url), _)) if yes => {
                        if let Err(e) = std::process::Command::new("rundll32.exe").arg("url.dll,FileProtocolHandler").arg(&url).spawn() {
                            error(&webview, &format!("Couldn't open the link: {e}"));
                        }
                    }
                    _ => {}
                }
            }
            Event::UserEvent(UserEvent::Go(go)) => {
                let waiting = state.lock().unwrap().pending.take();
                if let (true, Some(p)) = (go, waiting) {
                    let _ = proxy.send_event(match p {
                        Pending::Close => {
                            *control_flow = ControlFlow::Exit;
                            return;
                        }
                        Pending::Choose => UserEvent::Choose { asked: true, window: false },
                        Pending::Open(path) => UserEvent::Open { path, asked: true },
                        Pending::New { width, height, template } => UserEvent::New { width, height, template, asked: true },
                        Pending::Unsaved(file) => UserEvent::Unsaved { file, asked: true },
                    });
                }
            }
            Event::UserEvent(UserEvent::Window(arg)) => {
                if testing {
                    state.lock().unwrap().started.push(arg.to_string_lossy().to_string());
                } else if let Err(e) = std::env::current_exe().and_then(|exe| std::process::Command::new(exe).arg(&arg).spawn()) {
                    return error(&webview, &format!("The new window couldn't be opened: {e}"));
                }
                let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.windowOpened()");
            }
            Event::UserEvent(UserEvent::Unsaved { file, asked }) => {
                if !asked && !discard_ok(&state, &webview, Pending::Unsaved(file.clone())) {
                    return;
                }
                // (it may have been opened in another window since the list was made)
                if recovery::is_orphan(&file) {
                    settle_recover(&state, &window, &webview, &file, true);
                } else {
                    let _ = proxy.send_event(UserEvent::UnsavedGone);
                }
            }
            Event::UserEvent(UserEvent::UnsavedGone) => {
                error(&webview, "That copy isn't there any more, or is open in another window.");
                let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.unsavedList()");
            }
            Event::UserEvent(UserEvent::DeleteUnsaved(file)) => {
                if recovery::is_orphan(&file) {
                    recovery::delete(&file);
                }
                let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.unsavedList()");
            }
            Event::UserEvent(UserEvent::ShowExported { folder }) => {
                let Some(path) = state.lock().unwrap().exported.clone() else { return };
                if !path.exists() {
                    return error(&webview, &format!("{} isn't there any more.", file_name(&path)));
                }
                if testing {
                    state.lock().unwrap().started.push(format!("{} {}", if folder { "show" } else { "open" }, file_name(&path)));
                } else if let Err(e) = show_file(&path, folder) {
                    error(&webview, &format!("Couldn't open {}: {e}", file_name(&path)));
                }
            }
            Event::UserEvent(UserEvent::SaveTemplate { name, school, replace, doc }) => {
                let target = if school { templates::target(&name) } else { templates::own_target(testing, &name) };
                // (the page looks at the name as typed: as a file's name it may be another's)
                if let Some(t) = target.as_deref().filter(|t| !replace && t.exists()) {
                    let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.templateSaved({}, {school}, '', true)", js_string(&templates::name(t))));
                    return;
                }
                let result = target.ok_or_else(|| "it needs a name Windows allows, and a folder that can be written to".to_string()).and_then(|t| {
                    let st = state.lock().unwrap();
                    document_from(&doc, &st.images).and_then(|mut d| {
                        d.newer = None;
                        opub::write(&d, &t).map(|_| templates::name(&t))
                    })
                });
                let _ = webview.evaluate_script(&match result {
                    Ok(name) => format!("window.OpenPubApp && OpenPubApp.templateSaved({}, {school})", js_string(&name)),
                    Err(e) => format!("window.OpenPubApp && OpenPubApp.templateSaved('', {school}, {})", js_string(&e)),
                });
            }
            Event::UserEvent(UserEvent::DeleteTemplate(path)) => {
                if templates::is_own(testing, &path) {
                    if let Err(e) = std::fs::remove_file(&path) {
                        error(&webview, &format!("The template couldn't be deleted: {e}"));
                    }
                }
                let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.templatesChanged()");
            }
            Event::UserEvent(UserEvent::Pin { path, on }) => {
                if testing && recent::test_own().is_none() {
                    return;
                }
                if !recent::pin(&path, on) {
                    error(&webview, "There are 20 pinned files already. Unpin one first.");
                }
                let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.recentChanged()");
            }
            // (a test run never opens a file window on somebody's screen)
            Event::UserEvent(UserEvent::Choose { .. }) if testing => println!("[runner] a file window would open here"),
            Event::UserEvent(UserEvent::Choose { asked, window: apart }) => {
                if !apart && !asked && !discard_ok(&state, &webview, Pending::Choose) {
                    return;
                }
                let mut dlg = rfd::FileDialog::new();
                // (the folder from File > Options the first time; after that Windows goes back to
                // the one used last)
                if let (false, Some(d)) = (std::mem::replace(&mut opened_before, true), options::folder()) {
                    dlg = dlg.set_directory(d);
                }
                let picked = dlg
                    .set_title("Open")
                    .add_filter("Publications", &["pub", "opub"])
                    .add_filter("Publisher files", &["pub"])
                    .add_filter("OpenPub documents", &["opub"])
                    .add_filter("All files", &["*"])
                    .set_parent(&window)
                    .pick_file();
                if let Some(p) = picked {
                    if apart {
                        let _ = proxy.send_event(UserEvent::Window(p.into_os_string()));
                        return;
                    }
                    // (the unsaved changes are only gone once the new file has loaded)
                    let _ = proxy.send_event(UserEvent::Open { path: p, asked: true });
                }
            }
            Event::UserEvent(UserEvent::Open { path, asked }) => {
                if !asked && !discard_ok(&state, &webview, Pending::Open(path.clone())) {
                    return;
                }
                window.set_title(&format!("Opening {}… – OpenPub", file_name(&path)));
                let proxy = proxy.clone();
                std::thread::spawn(move || {
                    // a file damaged in a way the reader doesn't expect must not take the program down
                    let result = std::panic::catch_unwind(|| load(&path)).unwrap_or_else(|_| Err("the file is damaged or isn't a publication OpenPub can read".into()));
                    let _ = proxy.send_event(UserEvent::Loaded { path, result });
                });
            }
            // converting to PDF: the file is shown in the hidden window, then printed to PDF
            Event::UserEvent(UserEvent::Loaded { path, result }) if job.is_some() => {
                let Some(j) = &mut job else { return };
                let Some(item) = j.current.clone().filter(|it| it.src == path) else { return };
                match result {
                    Ok((json, images)) => {
                        {
                            let mut st = state.lock().unwrap();
                            st.name = file_name(&path);
                            st.json = Some(json);
                            st.images = images;
                            st.shrinking.clear();
                            st.shrunk.clear();
                            st.scaled.clear();
                            st.split.clear();
                            st.path = Some(path.clone());
                            st.stamp = None;
                            st.dirty = false;
                        }
                        let _ = webview.evaluate_script("OpenPubApp.reload().then(() => OpenPubApp.convertPdf())");
                    }
                    Err(e) => {
                        j.log.done(&item, &Err(e));
                        j.current = None;
                        next_pdf(j, &proxy);
                    }
                }
            }
            Event::UserEvent(UserEvent::ConvertTimeout(n)) => {
                let Some(j) = &mut job else { return };
                if j.next != n {
                    return;
                }
                let Some(item) = j.current.take() else { return };
                j.log.done(&item, &Err(format!("making the PDF took more than {} minutes, so it was given up on", PDF_TIMEOUT.as_secs() / 60)));
                let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.printDone('')");
                next_pdf(j, &proxy);
            }
            Event::UserEvent(UserEvent::ConvertError(e)) => {
                let Some(j) = &mut job else { return };
                let Some(item) = j.current.take() else { return };
                j.log.done(&item, &Err(e));
                let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.printDone('')");
                next_pdf(j, &proxy);
            }
            Event::UserEvent(UserEvent::Loaded { path, result }) => match result {
                Ok((json, images)) => {
                    // (the copies a mail merge made are read once and open untitled, like a template)
                    let copies = merge::waiting(&path);
                    let template = copies || templates::contains(&path);
                    drop_recovery(&state);
                    {
                        let mut st = state.lock().unwrap();
                        st.name = file_name(&path);
                        st.json = Some(json);
                        st.images = images;
                        st.shrinking.clear();
                        st.shrunk.clear();
                        st.scaled.clear();
                        st.split.clear();
                        st.stamp = file_stamp(&path);
                        st.path = Some(path.clone());
                        st.dirty = false;
                        // one of the school's templates opens as an untitled copy: Save asks for
                        // a name and a place, and the template is never saved over
                        if template {
                            st.name = templates::name(&path);
                            st.path = None;
                            st.stamp = None;
                        }
                    }
                    window.set_title(&format!("{} – OpenPub", if template { templates::name(&path) } else { file_name(&path) }));
                    if (!testing || recent::test_own().is_some()) && !template {
                        recent::add(&path);
                    }
                    if copies {
                        merge::remove(&path);
                    }
                    let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.reload()");
                    // changes to this publication left over from a window that closed unexpectedly
                    let left = recovery::beside(&path).filter(|f| recovery::is_orphan(f)).or_else(|| recovery::orphans().into_iter().find(|(_, m)| m.original.as_deref() == Some(path.as_path())).map(|(f, _)| f));
                    if let Some(f) = left {
                        let time = recovery::read_meta(&f).map(|m| m.time).unwrap_or(0);
                        if let Some(yes) = ask_recover(&state, &webview, &f, &file_name(&path), time) {
                            settle_recover(&state, &window, &webview, &f, yes);
                        }
                    }
                    if let Some(js) = test_script.take() {
                        // test scripts write their results to out/ under the current directory
                        let out = std::env::current_dir().map(|d| d.join("out").to_string_lossy().replace('\\', "/") + "/").unwrap_or_else(|_| "out/".into());
                        let _ = webview.evaluate_script(&format!("window.OPENPUB_OUT = {};", js_string(&out)));
                        // (a clipboard of its own: only then may a test press Ctrl+C, tools/givetest.ps1)
                        if !clip::at_the_screen() {
                            let _ = webview.evaluate_script("window.OPENPUB_CLIP = true;");
                        }
                        // (tools/screentest.js: the places on the screens to move the window to)
                        let _ = webview.evaluate_script(&format!("window.OPENPUB_SCREENS = {};", js_string(&std::env::var("OPENPUB_TEST_SCREENS").unwrap_or_default())));
                        let _ = webview.evaluate_script(&format!("setTimeout(async () => {{ try {{ {js} }} catch (e) {{ window.ipc.postMessage(JSON.stringify({{cmd:'log', text:'ERROR ' + e + ' ' + (e.stack || '')}})) }} }}, 1500)"));
                    }
                }
                Err(e) => {
                    // (what is still open keeps its name on the window, saved yet or not)
                    let title = {
                        let st = state.lock().unwrap();
                        match st.path.as_deref() {
                            Some(p) => format!("{} – OpenPub", file_name(p)),
                            None if st.json.is_some() && !st.name.is_empty() => format!("{} – OpenPub", st.name),
                            None => "OpenPub".into(),
                        }
                    };
                    window.set_title(&title);
                    // (a recent file that can't be seen stays on the list: its drive may only be away for
                    // now, and the list has a button that takes a file off, 0.4.16)
                    let e = if !path.is_file() && recent::contains(&path) { "it isn't there now. If it is on a network drive or a memory stick, connect that and try again".to_string() } else { e };
                    error(&webview, &format!("Couldn't open {}: {e}", path.display()));
                }
            },
            Event::UserEvent(UserEvent::Merged(json)) => {
                let made = (|| {
                    let (name, json, images) = {
                        let st = state.lock().unwrap();
                        let (json, images) = merge::with_pictures(&json, &st.images, &st.merge_images)?;
                        (st.name.clone(), json, images)
                    };
                    let doc = document_from(&json, &images)?;
                    let dir = merge::dir(testing).ok_or("no folder for the copies")?;
                    let path = merge::target(&dir, &name)?;
                    opub::write(&doc, &path).inspect_err(|_| merge::remove(&path))?;
                    if testing {
                        return Ok(path); // (the test opens it itself: no second window)
                    }
                    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
                    match std::process::Command::new(exe).arg(&path).spawn() {
                        Ok(_) => Ok(path),
                        Err(e) => {
                            merge::remove(&path);
                            Err(e.to_string())
                        }
                    }
                })();
                match made {
                    Ok(path) => {
                        let shown = if testing { path.to_string_lossy().to_string() } else { String::new() };
                        let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.merged({})", js_string(&shown)));
                    }
                    Err(e) => error(&webview, &format!("The copies couldn't be made: {e}")),
                }
            }
            Event::UserEvent(UserEvent::MergePictures { names, max, again, folder }) => {
                let known = folder.or_else(|| state.lock().unwrap().merge_folder.clone().filter(|_| again));
                let picked = match known {
                    Some(f) => Some(f),
                    // (a test run never opens a file window on somebody's screen)
                    None if testing => {
                        println!("[runner] a folder window would open here");
                        None
                    }
                    None => rfd::FileDialog::new().set_title("The folder with the pictures").set_parent(&window).pick_folder(),
                };
                let Some(folder) = picked else {
                    let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.mergePictures(null)");
                    return;
                };
                let proxy = proxy.clone();
                std::thread::spawn(move || {
                    let files = merge::find_pictures(&folder, &names);
                    let list = merge::read_pictures(&files, max, &read_picture);
                    let _ = proxy.send_event(UserEvent::MergeRead { folder, list });
                });
            }
            Event::UserEvent(UserEvent::MergeRead { folder, list }) => {
                let mut images = Vec::new();
                let found: Vec<serde_json::Value> = list
                    .into_iter()
                    .map(|p| match p {
                        None => serde_json::Value::Null,
                        Some(Err(e)) => e.into(),
                        Some(Ok((img, w, h))) => {
                            images.push(img);
                            serde_json::json!([merge::FIRST_PICTURE + images.len() - 1, w, h])
                        }
                    })
                    .collect();
                let answer = serde_json::json!({ "folder": file_name(&folder), "list": found });
                {
                    let mut st = state.lock().unwrap();
                    st.merge_images = images;
                    st.merge_folder = Some(folder);
                }
                let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.mergePictures({answer})"));
            }
            Event::UserEvent(UserEvent::New { width, height, template, asked }) => {
                if !asked && !discard_ok(&state, &webview, Pending::New { width, height, template: template.clone() }) {
                    return;
                }
                untitled += 1;
                let name = format!("Publication{untitled}");
                drop_recovery(&state);
                {
                    let mut st = state.lock().unwrap();
                    st.name = name.clone();
                    st.json = Some(blank(width.clamp(28.0, 14400.0), height.clamp(28.0, 14400.0), &name, template.as_deref()));
                    st.images = Vec::new();
                    st.shrinking.clear();
                    st.shrunk.clear();
                    st.scaled.clear();
                    st.split.clear();
                    st.path = None;
                    st.stamp = None;
                    st.dirty = false;
                }
                window.set_title(&format!("{name} – OpenPub"));
                let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.reload()");
            }
            Event::UserEvent(UserEvent::Save { doc, ask: ask_name, then, forced, to }) => {
                let current = state.lock().unwrap().path.clone();
                // A publication saved by a newer OpenPub may hold things this one can't read:
                // saving over it would lose them, so Save asks for a name, offering a new one.
                #[derive(serde::Deserialize)]
                struct Newer {
                    #[serde(default)]
                    newer: Option<String>,
                }
                let newer = serde_json::from_str::<Newer>(&doc).ok().and_then(|n| n.newer).is_some();
                let target = match &current {
                    _ if forced.is_some() => forced.clone(),
                    _ if to.is_some() => to.as_ref().map(|(p, _)| p.clone()),
                    Some(p) if is_opub(p) && !ask_name && !newer => Some(p.clone()),
                    _ => {
                        let mut dlg = rfd::FileDialog::new().set_title("Save as an OpenPub document").add_filter("OpenPub documents", &["opub"]).set_parent(&window);
                        if let Some(p) = &current {
                            if let Some(dir) = p.parent() {
                                dlg = dlg.set_directory(dir);
                            }
                            let named = if newer && is_opub(p) { copy_name(p).unwrap_or_else(|| p.clone()) } else { p.clone() };
                            dlg = dlg.set_file_name(format!("{}.opub", named.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "Publication".into())));
                        } else {
                            dlg = dlg.set_file_name(format!("{}.opub", unsaved_name(&state)));
                            if let Some(dir) = options::folder() {
                                dlg = dlg.set_directory(dir);
                            }
                        }
                        dlg.save_file().map(|p| if is_opub(&p) { p } else { with_ext(p, "opub") })
                    }
                };
                let Some(mut target) = target else { return };
                // Someone else (another pupil, another window) saved this file after this window
                // opened or saved it: saving now would throw their changes away without a word.
                let mut kept_both = false;
                let (stamp, answer_for_tests) = {
                    let st = state.lock().unwrap();
                    (st.stamp, st.test_answer)
                };
                let same_file = current.as_deref().is_some_and(|c| c == target.as_path());
                let changed = same_file && stamp.is_some() && file_stamp(&target).is_some_and(|now| Some(now) != stamp);
                let both = match &to {
                    Some((_, both)) => *both,
                    None if !changed => false,
                    None if testing && !state.lock().unwrap().test_ask => answer_for_tests,
                    None => {
                        let words = serde_json::json!({
                            "title": "Someone else has saved this publication",
                            "text": format!("\u{201c}{}\u{201d} has been saved by someone else, or in another OpenPub window, since you opened it. Keep both, and yours is saved as \u{201c}{}\u{201d}. Replace theirs, and their changes are lost.", file_name(&target), copy_name(&target).map(|p| file_name(&p)).unwrap_or_default()),
                            "yes": "Keep both", "yesHint": "Save yours under another name", "no": "Replace theirs", "noHint": "Their changes are lost", "cancel": "Cancel", "cancelHint": "Don't save now (Esc)",
                        });
                        return ask(&state, &webview, Question::Clash { doc, then, target }, words);
                    }
                };
                if both {
                    match copy_name(&target) {
                        Some(c) => {
                            target = c;
                            kept_both = true;
                        }
                        None => return error(&webview, "Couldn't save: use File > Save As to save under another name."),
                    }
                }
                let keep = forced.is_none() && !testing;
                let result = {
                    let st = state.lock().unwrap();
                    document_from(&doc, &st.images).and_then(|mut d| {
                        d.newer = None;
                        opub::write(&d, &target)
                    })
                };
                match result {
                    Ok(()) => {
                        drop_recovery(&state);
                        {
                            let mut st = state.lock().unwrap();
                            st.path = Some(target.clone());
                            st.stamp = file_stamp(&target);
                            st.name = file_name(&target);
                            st.dirty = false;
                        }
                        window.set_title(&format!("{} – OpenPub", file_name(&target)));
                        if keep {
                            recent::add(&target);
                        }
                        let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.saved({}, {}, {})", js_string(&file_name(&target)), js_string(&target.to_string_lossy()), std::fs::metadata(&target).map(|m| m.len()).unwrap_or(0)));
                        if kept_both {
                            note(&webview, &format!("Saved your version as {} - the other one is kept as it was.", file_name(&target)));
                        }
                        if then == Then::Go {
                            let _ = proxy.send_event(UserEvent::Go(true));
                        }
                    }
                    Err(e) => error(&webview, &format!("Couldn't save: {e}")),
                }
            }
            Event::UserEvent(UserEvent::Quit) => *control_flow = ControlFlow::Exit,
            Event::UserEvent(UserEvent::TestAid(msg)) => match msg["cmd"].as_str() {
                // the window put somewhere on the screens (screen pixels), as if dragged there
                Some("moveWindow") => {
                    if let (Some(x), Some(y)) = (msg["x"].as_i64(), msg["y"].as_i64()) {
                        window.set_outer_position(PhysicalPosition::new(x as i32, y as i32));
                    }
                }
                Some("maximize") => window.set_maximized(msg["on"].as_bool().unwrap_or(true)),
                // a real click or key press in the page
                Some("uiPicture") => testaid::picture(&webview, msg["name"].as_str().unwrap_or("window")),
                Some("cdp") => testaid::cdp(&webview, msg["method"].as_str().unwrap_or(""), &msg["params"].to_string()),
                _ => {}
            },
            Event::UserEvent(UserEvent::Autosave { doc }) => {
                let job = {
                    let mut st = state.lock().unwrap();
                    if !st.dirty || (st.testing && !st.autosave_test) || st.json.is_none() {
                        return;
                    }
                    if st.autosave_busy {
                        st.autosave_again = true;
                        return;
                    }
                    if st.recovery.is_none() {
                        st.recovery = recovery::start(st.path.as_deref());
                    }
                    let Some(file) = st.recovery.as_ref().map(|a| a.file.clone()) else {
                        drop(st);
                        let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.autosaveDone(false, false)");
                        return;
                    };
                    st.autosave_busy = true;
                    let meta = recovery::Meta { name: st.name.clone(), original: st.path.clone(), time: recovery::now(), seen: recovery::Meta::seen_as(st.stamp) };
                    (st.images.clone(), meta, file, st.recovery_gen)
                };
                let (images, meta, file, generation) = job;
                let proxy = proxy.clone();
                std::thread::spawn(move || {
                    let result = std::panic::catch_unwind(|| document_from(&doc, &images).and_then(|d| recovery::write_temp(&d, &meta, &file))).unwrap_or_else(|_| Err("couldn't write the copy".into()));
                    let _ = proxy.send_event(UserEvent::Autosaved { generation, file, result });
                });
            }
            Event::UserEvent(UserEvent::Autosaved { generation, file, result }) => {
                let mut st = state.lock().unwrap();
                st.autosave_busy = false;
                let again = std::mem::take(&mut st.autosave_again) && st.dirty;
                // The old publication may have been saved or replaced. Only a waiting request
                // for the current publication should be acted on in that case.
                let current = generation == st.recovery_gen && st.recovery.as_ref().is_some_and(|a| a.file == file);
                let ok = if current {
                    let written = result.and_then(|tmp| recovery::finish(&tmp, &file)).is_ok();
                    if written {
                        recovery::index_add(&file);
                        st.autosaves += 1;
                    }
                    written
                } else {
                    if let Ok(tmp) = result {
                        let _ = std::fs::remove_file(tmp);
                    }
                    true
                };
                drop(st);
                if current || again {
                    let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.autosaveDone({ok}, {again})"));
                }
            }
            Event::UserEvent(UserEvent::Ready) => {
                if let Some(j) = &mut job {
                    if j.next == 0 {
                        next_pdf(j, &proxy);
                    }
                    return;
                }
                // a question that came before the page was there (a file opened by a double-click
                // that has a recovery copy)
                let waiting = {
                    let mut st = state.lock().unwrap();
                    let first = !std::mem::replace(&mut st.asks, true);
                    st.question.as_ref().filter(|_| first).map(|q| q.2.clone())
                };
                if let Some(script) = waiting {
                    let _ = webview.evaluate_script(&script);
                    return;
                }
                // work left over from a window that closed unexpectedly (when no file was named:
                // a named file's own copy is offered when it opens)
                if initial_given || state.lock().unwrap().testing {
                    return;
                }
                if let Some((f, meta)) = recovery::orphans().into_iter().next() {
                    if let Some(yes) = ask_recover(&state, &webview, &f, &meta.name, meta.time) {
                        settle_recover(&state, &window, &webview, &f, yes);
                    }
                }
            }
            Event::UserEvent(UserEvent::ExportDocx { doc, forced, extra }) => {
                let Some(target) = forced.or_else(|| export_target(&state, &window, "Export as a Word document", "Word documents", "docx")) else { return };
                let result = {
                    let st = state.lock().unwrap();
                    document_from(&doc, &st.images).and_then(|mut d| {
                        // the pictures made for this export follow the publication's own, in
                        // this copy only; the shapes that use them name them by their place
                        let base = d.images.len();
                        let count = extra.len();
                        d.images.extend(extra.into_iter().map(|bytes| Image { mime: "image/png".into(), orientation: 1, bytes }));
                        for p in &mut d.pages {
                            for s in &mut p.shapes {
                                stand_ins(s, base, count);
                            }
                        }
                        openpub_core::docx::export_docx(&d, &target)
                    })
                };
                match result {
                    Ok(()) => exported(&state, &webview, &target, &format!("Exported {}", file_name(&target))),
                    Err(e) => error(&webview, &format!("Couldn't export: {e}")),
                }
            }
            Event::UserEvent(UserEvent::ExportPdf { width, height, forced }) => {
                // (converting: the PDF goes where the conversion says, never where the page says)
                let target = match &job {
                    Some(j) => j.current.as_ref().map(|it| it.dest.clone()),
                    None => forced.or_else(|| export_target(&state, &window, "Export as PDF", "PDF files", "pdf")),
                };
                let Some(target) = target else {
                    let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.printDone('')");
                    return;
                };
                if job.is_some() {
                    if let Err(e) = convert::make_folder(&target) {
                        let _ = proxy.send_event(UserEvent::PdfDone { target, result: Err(e) });
                        return;
                    }
                }
                let done = proxy.clone();
                let out = target.clone();
                if let Err(e) = pdf::print_to_pdf(&webview, &target, width, height, move |ok| {
                    let _ = done.send_event(UserEvent::PdfDone { target: out, result: if ok { Ok(()) } else { Err("the PDF couldn't be written".into()) } });
                }) {
                    let _ = proxy.send_event(UserEvent::PdfDone { target, result: Err(e) });
                }
            }
            Event::UserEvent(UserEvent::PdfDone { target, result }) => {
                if let Some(j) = &mut job {
                    // (a PDF finished after its file was given up on is ignored)
                    let Some(item) = j.current.take_if(|it| it.dest == target) else { return };
                    j.log.done(&item, &result);
                    let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.printDone('')");
                    next_pdf(j, &proxy);
                    return;
                }
                let done = result.is_ok();
                let msg = match result {
                    Ok(()) => format!("Exported {}", file_name(&target)),
                    Err(e) => format!("Couldn't export: {e}"),
                };
                let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.printDone({})", js_string(&msg)));
                if done {
                    exported(&state, &webview, &target, &msg);
                }
            }
            Event::UserEvent(UserEvent::ConvertFolder { to, forced }) => {
                let picked = forced.or_else(|| {
                    rfd::FileDialog::new()
                        .set_title(format!("Choose a folder of Publisher files to convert to {}", to.name()))
                        .set_parent(&window)
                        .pick_folder()
                        .map(|f| (f, None))
                });
                let Some((source, mut out)) = picked else { return };
                // a folder that can't be written to (a read-only share): the files go somewhere else
                if out.is_none() && !recent::writable(&source) {
                    let Some(o) = rfd::FileDialog::new().set_title("That folder can't be changed - choose where to put the converted files").set_parent(&window).pick_folder() else { return };
                    out = Some(o);
                }
                let opts = convert::Options { source: source.clone(), to, out: out.clone(), overwrite: false };
                let plan = match convert::plan(&opts) {
                    Ok(p) => p,
                    Err(e) => return error(&webview, &format!("Couldn't convert: {e}")),
                };
                if plan.items.is_empty() {
                    let msg = if plan.existing.is_empty() {
                        format!("There are no Publisher (.pub) files in {} or the folders inside it.", source.display())
                    } else {
                        format!("Every Publisher file in {} has already been converted to {} (the .{} files are there). Nothing was changed.", source.display(), to.name(), to.ext())
                    };
                    return note(&webview, &msg);
                }
                let Ok(exe) = std::env::current_exe() else { return error(&webview, "Couldn't start the conversion.") };
                let mut cmd = std::process::Command::new(exe);
                cmd.arg("--convert").arg(&source).arg("--to").arg(to.ext());
                if let Some(o) = &out {
                    cmd.arg("--out").arg(o);
                }
                #[cfg(windows)]
                {
                    // (no console window, even for a development build)
                    use std::os::windows::process::CommandExt;
                    cmd.creation_flags(0x0800_0000);
                }
                let log = convert::log_path(&plan.base);
                match cmd.spawn() {
                    Ok(mut child) => {
                        let n = plan.items.len();
                        let where_to = match &out {
                            Some(o) => format!("in {}", o.display()),
                            None => "next to the Publisher files".into(),
                        };
                        note(&webview, &format!("Converting {} to {}. You can carry on working: the new files are saved {where_to}.", if n == 1 { "1 Publisher file".to_string() } else { format!("{n} Publisher files") }, to.name()));
                        let proxy = proxy.clone();
                        std::thread::spawn(move || {
                            let code = child.wait().ok().and_then(|s| s.code()).unwrap_or(1);
                            let _ = proxy.send_event(UserEvent::ConvertFinished { log, code });
                        });
                    }
                    Err(e) => error(&webview, &format!("Couldn't start the conversion: {e}")),
                }
            }
            Event::UserEvent(UserEvent::ConvertFinished { log, code }) => {
                let summary = log.as_deref().and_then(convert::last_summary).unwrap_or_else(|| if code == 0 { "The conversion has finished.".into() } else { "The conversion has finished, but not every file could be converted.".into() });
                let list = log.as_deref().map(|l| format!(" The list of what was done is in {}.", l.display())).unwrap_or_default();
                // (left up for longer: it may come while the person is busy with something else)
                let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.note({}, 30000)", js_string(&format!("{summary}.{list}"))));
                if testing {
                    println!("[convert] finished {code}: {summary}");
                }
            }
            // (a test run never opens a file window on somebody's screen)
            Event::UserEvent(UserEvent::AddPicture(_)) if testing => println!("[runner] a file window would open here"),
            Event::UserEvent(UserEvent::AddPicture(many)) => {
                let dlg = rfd::FileDialog::new().set_title(if many { "Add pictures (hold Ctrl to choose several)" } else { "Add a picture" }).add_filter("Pictures", PICTURES).set_parent(&window);
                let mut picked = if many { dlg.pick_files().unwrap_or_default() } else { dlg.pick_file().into_iter().collect() };
                if picked.len() > 1 {
                    let _ = proxy.send_event(UserEvent::AddPictures { paths: picked, at: None });
                    return;
                }
                let Some(p) = picked.pop() else { return };
                let proxy = proxy.clone();
                std::thread::spawn(move || {
                    let _ = proxy.send_event(UserEvent::PictureReady(read_picture(&p)));
                });
            }
            Event::UserEvent(UserEvent::PictureReady(result)) => {
                match result {
                    Ok((img, w, h)) => {
                        let index = {
                            let mut st = state.lock().unwrap();
                            st.images.push(img);
                            st.images.len() - 1
                        };
                        let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.pictureAdded({index}, {w}, {h})"));
                    }
                    Err(e) => error(&webview, &e),
                }
            }
            Event::UserEvent(UserEvent::Option(msg)) => {
                let result = if msg["reset"] == true { options::reset() } else { options::set(msg["key"].as_str().unwrap_or(""), &msg["value"]) };
                if let Err(e) = result {
                    error(&webview, &format!("That setting couldn't be kept: {e}"));
                }
                if !testing {
                    recent::trim();
                }
                let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.options({})", options::json()));
            }
            Event::UserEvent(UserEvent::OptionFolder) => {
                if testing {
                    return;
                }
                let mut dlg = rfd::FileDialog::new().set_title("The folder to open and save in").set_parent(&window);
                if let Some(d) = options::folder() {
                    dlg = dlg.set_directory(d);
                }
                if let Some(d) = dlg.pick_folder() {
                    let _ = proxy.send_event(UserEvent::Option(serde_json::json!({ "key": "folder", "value": d.to_string_lossy() })));
                }
            }
            Event::UserEvent(UserEvent::Associate) => match assoc::register() {
                Ok(()) => {
                    assoc::open_default_apps();
                    note(&webview, "OpenPub is now registered for .pub files. If another program still opens them, choose OpenPub for .pub in the Windows Default apps page that just opened.");
                }
                Err(e) => error(&webview, &format!("Couldn't register OpenPub for .pub files: {e}")),
            },
            Event::UserEvent(UserEvent::OpenLink(url)) => match safe_link(&url) {
                Ok(url) => {
                    let words = serde_json::json!({ "title": "Open this link?", "text": format!("{url}\n\nIt opens in your web browser or mail program."), "yes": "Open", "yesHint": "Open the link", "cancel": "Cancel", "cancelHint": "Stay here (Esc)" });
                    ask(&state, &webview, Question::Link(url), words);
                }
                Err(e) => error(&webview, &e),
            },
            Event::UserEvent(UserEvent::SavePng { data, name, forced }) => {
                let (kind, ext) = if wordpics::picture_type(&data) == Some("jpg") { ("JPG pictures", "jpg") } else { ("PNG pictures", "png") };
                let target = forced.or_else(|| {
                    let mut dlg = rfd::FileDialog::new().set_title("Save page as a picture").add_filter(kind, &[ext]).set_parent(&window).set_file_name(format!("{name}.{ext}"));
                    if let Some(dir) = own_folder(&state) {
                        dlg = dlg.set_directory(dir);
                    }
                    dlg.save_file().map(|p| if p.extension().is_some_and(|e| e.eq_ignore_ascii_case(ext) || (ext == "jpg" && e.eq_ignore_ascii_case("jpeg"))) { p } else { with_ext(p, ext) })
                });
                let Some(target) = target else { return };
                match std::fs::write(&target, &data) {
                    Ok(()) => exported(&state, &webview, &target, &format!("Saved {}", file_name(&target))),
                    Err(e) => error(&webview, &format!("Couldn't save the picture: {e}")),
                }
            }
            Event::UserEvent(UserEvent::PagesStart { name, total, jpg, forced, word }) => {
                let go = |webview: &wry::WebView, ok: bool| {
                    let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.pagesGo({ok})"));
                };
                if let Some((width, height)) = word {
                    // a Word document whose pages are the pictures
                    let target = forced.or_else(|| {
                        let mut dlg = rfd::FileDialog::new().set_title("Export as a Word document (pages as pictures)").add_filter("Word documents", &["docx"]).set_parent(&window).set_file_name(format!("{name} (pictures).docx"));
                        if let Some(dir) = own_folder(&state) {
                            dlg = dlg.set_directory(dir);
                        }
                        dlg.save_file().map(|p| if p.extension().map(|e| e.eq_ignore_ascii_case("docx")).unwrap_or(false) { p } else { with_ext(p, "docx") })
                    });
                    let Some(target) = target else { return go(&webview, false) };
                    match wordpics::WordPics::begin(&target, width, height) {
                        Ok(w) => {
                            let old = state.lock().unwrap().pages_out.replace(PagesOut { sink: PagesSink::Word(Box::new(w)), total, done: 0 });
                            if let Some(PagesOut { sink: PagesSink::Word(w), .. }) = old {
                                w.abandon();
                            }
                            go(&webview, true);
                        }
                        Err(e) => {
                            error(&webview, &format!("Couldn't export: {e}"));
                            go(&webview, false);
                        }
                    }
                    return;
                }
                let parent = forced.or_else(|| {
                    let mut dlg = rfd::FileDialog::new().set_title("Choose where to put the folder of pictures").set_parent(&window);
                    if let Some(dir) = own_folder(&state) {
                        dlg = dlg.set_directory(dir);
                    }
                    dlg.pick_folder()
                });
                let Some(parent) = parent else { return go(&webview, false) };
                let dir = pictures_folder(&parent, &name);
                if let Err(e) = std::fs::create_dir_all(&dir) {
                    error(&webview, &format!("Couldn't save the picture: {e}"));
                    return go(&webview, false);
                }
                state.lock().unwrap().pages_out = Some(PagesOut { sink: PagesSink::Folder { dir, base: name, jpg }, total, done: 0 });
                go(&webview, true);
            }
            Event::UserEvent(UserEvent::SavePage { n, data, words }) => {
                // (the job is taken out while this page is dealt with, and put back if there is more to come)
                let Some(mut out) = state.lock().unwrap().pages_out.take() else { return };
                let stop = |webview: &wry::WebView, out: PagesOut| {
                    if let PagesSink::Word(w) = out.sink {
                        w.abandon();
                    }
                    let _ = webview.evaluate_script("window.OpenPubApp && OpenPubApp.pagesGo(false)");
                };
                // the pages come one after another, each a picture of the kind that was asked for
                let kind = wordpics::picture_type(&data);
                let right_kind = match &out.sink {
                    PagesSink::Folder { jpg, .. } => kind == Some(if *jpg { "jpg" } else { "png" }),
                    PagesSink::Word(_) => kind.is_some(),
                };
                if n != out.done + 1 || n > out.total || !right_kind {
                    return stop(&webview, out);
                }
                let written = match &mut out.sink {
                    PagesSink::Folder { dir, base, jpg } => std::fs::write(dir.join(page_picture_name(base, n, out.total, *jpg)), &data).map_err(|e| format!("Couldn't save the picture: {e}")),
                    PagesSink::Word(w) => w.add(&data, &words).map_err(|e| format!("Couldn't export: {e}")),
                };
                if let Err(e) = written {
                    error(&webview, &e);
                    return stop(&webview, out);
                }
                out.done = n;
                if n < out.total {
                    state.lock().unwrap().pages_out = Some(out);
                    return;
                }
                match out.sink {
                    PagesSink::Folder { dir, .. } => {
                        let said = format!(
                            "Saved {} picture{} in the folder \u{201c}{}\u{201d} (in {}).",
                            out.total,
                            if out.total == 1 { "" } else { "s" },
                            file_name(&dir),
                            dir.parent().map(|p| p.display().to_string()).unwrap_or_default()
                        );
                        exported(&state, &webview, &dir, &said);
                    }
                    PagesSink::Word(w) => match w.finish() {
                        Ok(target) => exported(&state, &webview, &target, &format!("Exported {}", file_name(&target))),
                        Err(e) => error(&webview, &format!("Couldn't export: {e}")),
                    },
                }
            }
            Event::UserEvent(UserEvent::PagesStop) => {
                if let Some(PagesOut { sink: PagesSink::Word(w), .. }) = state.lock().unwrap().pages_out.take() {
                    w.abandon();
                }
            }
            Event::UserEvent(UserEvent::Drag(kind)) => {
                let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.drag({kind})"));
            }
            Event::UserEvent(UserEvent::AddPictures { paths, at }) => {
                if state.lock().unwrap().json.is_none() {
                    note(&webview, "Open a publication or start a new one first, then drop the pictures on a page.");
                    return;
                }
                let proxy = proxy.clone();
                std::thread::spawn(move || {
                    let (mut items, mut errors) = (Vec::new(), Vec::new());
                    for p in paths.iter().take(20) {
                        match read_picture(p) {
                            Ok(x) => items.push(x),
                            Err(e) => errors.push(e),
                        }
                    }
                    if paths.len() > 20 {
                        errors.push(format!("Only 20 pictures can be added at once ({} were chosen).", paths.len()));
                    }
                    let _ = proxy.send_event(UserEvent::PicturesReady { items, errors, at });
                });
            }
            Event::UserEvent(UserEvent::AddImages { token, list }) => {
                let mut st = state.lock().unwrap();
                if st.json.is_none() {
                    return;
                }
                let mut out = Vec::new();
                for bytes in list {
                    match prepare_picture(bytes, "A border or texture") {
                        Ok((img, _, _)) => {
                            st.images.push(img);
                            out.push(st.images.len() - 1);
                        }
                        Err(_) => out.push(usize::MAX),
                    }
                }
                drop(st);
                let list: Vec<serde_json::Value> = out.iter().map(|i| if *i == usize::MAX { serde_json::Value::Null } else { (*i).into() }).collect();
                let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.imagesAdded({}, {})", js_string(&token), serde_json::Value::Array(list)));
            }
            Event::UserEvent(UserEvent::Shrink { token, jobs, used }) => {
                let list = {
                    let mut st = state.lock().unwrap();
                    st.shrinking = token.clone();
                    st.shrunk = Vec::new();
                    let used: std::collections::BTreeSet<usize> = used.into_iter().filter(|i| *i < st.images.len()).collect();
                    st.shrink_used = used.iter().copied().collect();
                    jobs.into_iter().filter(|(i, _)| used.contains(i) && st.images[*i].bytes.len() > 30_000).collect::<Vec<_>>()
                };
                let (proxy, state) = (proxy.clone(), state.clone());
                std::thread::spawn(move || {
                    // (a few at a time: a photo from a phone takes 50 MB or more while it is worked on)
                    let next = std::sync::atomic::AtomicUsize::new(0);
                    let made = Mutex::new(Vec::new());
                    let hands = std::thread::available_parallelism().map(|n| n.get() / 2).unwrap_or(1).clamp(1, 4).min(list.len().max(1));
                    std::thread::scope(|s| {
                        for _ in 0..hands {
                            s.spawn(|| loop {
                                let Some((i, want)) = list.get(next.fetch_add(1, Ordering::SeqCst)) else { return };
                                let img = {
                                    let st = state.lock().unwrap();
                                    // (no longer wanted: something else was chosen, or another file opened)
                                    if st.shrinking != token {
                                        return;
                                    }
                                    st.images.get(*i).cloned()
                                };
                                let small = img.and_then(|img| std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| openpub_core::images::shrink(&img, want))).ok().flatten());
                                let done = {
                                    let mut made = made.lock().unwrap();
                                    made.push((*i, small));
                                    made.len()
                                };
                                let _ = proxy.send_event(UserEvent::ShrinkAt { token: token.clone(), done, all: list.len() });
                            });
                        }
                    });
                    let made = made.into_inner().unwrap_or_default();
                    let _ = proxy.send_event(UserEvent::Shrunk { token, made });
                });
            }
            Event::UserEvent(UserEvent::ShrinkAt { token, done, all }) => {
                if state.lock().unwrap().shrinking == token {
                    let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.shrinkAt({}, {done}, {all})", js_string(&token)));
                }
            }
            Event::UserEvent(UserEvent::Shrunk { token, made }) => {
                let mut st = state.lock().unwrap();
                if st.shrinking != token {
                    return;
                }
                // (as they are saved: the same picture put in twice takes room once)
                let copies: std::collections::HashMap<usize, &Image> = made.iter().filter_map(|(i, s)| Some((*i, &s.as_ref()?.image))).collect();
                let count = copies.len();
                let old: Vec<&Image> = st.shrink_used.iter().filter_map(|i| st.images.get(*i)).collect();
                let new: Vec<&Image> = st.shrink_used.iter().filter_map(|i| copies.get(i).copied().or_else(|| st.images.get(*i))).collect();
                let (now, then) = (opub::room(&old), opub::room(&new));
                st.shrunk = made;
                drop(st);
                let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.shrunk({}, {now}, {then}, {count})", js_string(&token)));
            }
            Event::UserEvent(UserEvent::UseShrunk { token, wanted }) => {
                let mut st = state.lock().unwrap();
                if st.shrinking != token {
                    return;
                }
                st.shrinking = String::new();
                let made = std::mem::take(&mut st.shrunk);
                if !wanted {
                    return;
                }
                let mut list = Vec::new();
                for (i, s) in made {
                    if let Some(s) = s {
                        let mime = s.image.mime.clone();
                        st.images.push(s.image);
                        list.push(serde_json::json!([i, st.images.len() - 1, mime, s.cut]));
                    }
                }
                drop(st);
                let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.smaller({}, {})", js_string(&token), serde_json::Value::Array(list)));
            }
            Event::UserEvent(UserEvent::ClipCopy { id, doc }) => {
                let testing = state.lock().unwrap().testing;
                let Some(dir) = clip::dir(testing) else { return };
                // (which copy is the current one is noted at once; its file follows)
                clip::set_current(&dir, &id, 0);
                let state = state.clone();
                std::thread::spawn(move || {
                    // only the pictures the copied objects use are taken (and only those are held while the lock is)
                    let packed = clip::pack(&doc, &|i| state.lock().unwrap().images.get(i).cloned());
                    if let Ok(d) = packed {
                        let _ = clip::write(&dir, &id, &d);
                    }
                });
            }
            Event::UserEvent(UserEvent::ClipMark { id, seq }) => {
                let testing = state.lock().unwrap().testing;
                if let Some(dir) = clip::dir(testing) {
                    if clip::current(&dir).is_some_and(|m| m.id == id) {
                        clip::set_current(&dir, &id, seq.filter(|_| testing).unwrap_or_else(clip::clipboard_seq));
                    }
                }
            }
            Event::UserEvent(UserEvent::ClipPicture { id, picture }) => {
                let testing = state.lock().unwrap().testing;
                let Some(dir) = clip::dir(testing) else { return };
                std::thread::spawn(move || {
                    let ours = || clip::current(&dir).filter(|m| m.id == id);
                    let Some(list) = ours().and_then(|_| clip::formats(picture)) else { return };
                    // (a test must not touch what the person at the computer has copied: it gets files)
                    if testing && clip::at_the_screen() {
                        for (name, bytes) in &list {
                            let _ = std::fs::write(dir.join(match *name { "PNG" => "given.png", "8" => "given.dib", _ => "given.html" }), bytes);
                        }
                        return;
                    }
                    let Some(meta) = ours() else { return };
                    if let Some(seq) = clip::give(meta.seq, &list) {
                        // (still this copy's: OpenPub's own paste goes by the number)
                        if ours().is_some() {
                            clip::set_current(&dir, &id, seq);
                        }
                    }
                });
            }
            Event::UserEvent(UserEvent::ClipPaste { token, have, mark }) => {
                let none = |webview: &wry::WebView| {
                    let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.clipAnswer({token}, null)"));
                };
                let (testing, open) = {
                    let st = state.lock().unwrap();
                    (st.testing, st.json.is_some())
                };
                let Some(dir) = clip::dir(testing).filter(|_| open) else { return none(&webview) };
                let Some(meta) = clip::current(&dir) else { return none(&webview) };
                // the clipboard still holds that copy: nothing has been copied anywhere since
                // (or the paste itself carried the copy's id)
                let still = (meta.seq != 0 && meta.seq == clip::clipboard_seq()) || (!mark.is_empty() && mark == meta.id);
                if !still {
                    return none(&webview);
                }
                if have == meta.id {
                    // (this window's own copy: the page has it)
                    let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.clipAnswer({token}, {{\"local\":true}})"));
                    return;
                }
                let proxy = proxy.clone();
                std::thread::spawn(move || {
                    let result = std::panic::catch_unwind(|| clip::read(&dir, &meta.id)).unwrap_or_else(|_| Err("the copy is damaged".into())).map(Box::new);
                    let _ = proxy.send_event(UserEvent::ClipRead { token, id: meta.id, result });
                });
            }
            Event::UserEvent(UserEvent::ClipRead { token, id, result }) => {
                let answer = match result {
                    Ok(mut d) => {
                        let mut st = state.lock().unwrap();
                        if st.json.is_none() {
                            serde_json::Value::Null
                        } else {
                            // the copy's pictures join this publication's, after the ones it has
                            let offset = st.images.len();
                            let shapes = clip::shapes_json(&d, offset);
                            let infos: Vec<serde_json::Value> = d.images.iter().map(|i| serde_json::json!({ "mime": i.mime, "orientation": i.orientation })).collect();
                            st.images.append(&mut d.images);
                            serde_json::json!({ "id": id, "shapes": shapes, "offset": offset, "images": infos, "fonts": clip::fonts_json(&d), "width": d.width, "height": d.height })
                        }
                    }
                    Err(_) => serde_json::Value::Null,
                };
                let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.clipAnswer({token}, {answer})"));
            }
            Event::UserEvent(UserEvent::PartsList) => {
                let (testing, proxy) = (state.lock().unwrap().testing, proxy.clone());
                std::thread::spawn(move || proxy.send_event(UserEvent::Parts(blocks::json(testing))).ok());
            }
            Event::UserEvent(UserEvent::PartSave { name, school, doc }) => {
                let (state, proxy) = (state.clone(), proxy.clone());
                std::thread::spawn(move || {
                    let testing = state.lock().unwrap().testing;
                    let saved = clip::pack(&doc, &|i| state.lock().unwrap().images.get(i).cloned()).and_then(|d| blocks::save(testing, &name, school, &d));
                    let mut answer = blocks::json(testing);
                    match saved {
                        Ok(name) => answer["saved"] = name.into(),
                        Err(e) => answer["error"] = e.into(),
                    }
                    let _ = proxy.send_event(UserEvent::Parts(answer));
                });
            }
            Event::UserEvent(UserEvent::PartDelete(id)) => {
                let (testing, proxy) = (state.lock().unwrap().testing, proxy.clone());
                std::thread::spawn(move || {
                    let gone = blocks::delete(testing, &id);
                    let mut answer = blocks::json(testing);
                    match gone {
                        Ok(name) => answer["deleted"] = name.into(),
                        Err(e) => answer["error"] = e.into(),
                    }
                    let _ = proxy.send_event(UserEvent::Parts(answer));
                });
            }
            Event::UserEvent(UserEvent::PartRename { id, name }) => {
                let (testing, proxy) = (state.lock().unwrap().testing, proxy.clone());
                std::thread::spawn(move || {
                    let done = blocks::rename(testing, &id, &name);
                    let mut answer = blocks::json(testing);
                    match done {
                        Ok((from, to, id)) => answer["renamed"] = serde_json::json!({ "from": from, "to": to, "id": id }),
                        Err(e) => answer["error"] = e.into(),
                    }
                    let _ = proxy.send_event(UserEvent::Parts(answer));
                });
            }
            Event::UserEvent(UserEvent::PartTake { token, id }) => {
                let (testing, proxy) = (state.lock().unwrap().testing, proxy.clone());
                std::thread::spawn(move || {
                    let result = blocks::take(testing, &id).map(Box::new);
                    let _ = proxy.send_event(UserEvent::ClipRead { token, id, result });
                });
            }
            Event::UserEvent(UserEvent::Spell(msg)) => {
                let (testing, proxy) = (state.lock().unwrap().testing, proxy.clone());
                std::thread::spawn(move || {
                    let (lang, word) = (msg["lang"].as_str().unwrap_or(""), msg["word"].as_str().unwrap_or(""));
                    let mut answer = match msg["cmd"].as_str() {
                        Some("spell") => spell::check(&spell::items(&msg)),
                        Some("spellSuggest") => serde_json::json!({ "suggest": spell::suggest(lang, word) }),
                        cmd => {
                            let remove = cmd == Some("spellRemove");
                            let what = if remove { "removed" } else { "added" };
                            match spell::add(testing, lang, word, remove) {
                                Ok(()) => serde_json::json!({ what: word }),
                                Err(e) => serde_json::json!({ what: word, "error": e }),
                            }
                        }
                    };
                    answer["token"] = msg["token"].clone();
                    let _ = proxy.send_event(UserEvent::Spelled(answer));
                });
            }
            Event::UserEvent(UserEvent::Spelled(answer)) => {
                let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.spellAnswer({answer})"));
            }
            Event::UserEvent(UserEvent::Parts(answer)) => {
                let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.ownParts({answer})"));
            }
            Event::UserEvent(UserEvent::PastePicture(bytes)) => {
                if state.lock().unwrap().json.is_none() {
                    return;
                }
                let proxy = proxy.clone();
                std::thread::spawn(move || {
                    let (items, errors) = match prepare_picture(bytes, "The pasted picture") {
                        Ok(x) => (vec![x], Vec::new()),
                        Err(e) => (Vec::new(), vec![e]),
                    };
                    let _ = proxy.send_event(UserEvent::PicturesReady { items, errors, at: None });
                });
            }
            Event::UserEvent(UserEvent::PicturesReady { items, errors, at }) => {
                if !errors.is_empty() {
                    error(&webview, &errors.join("\n"));
                }
                if items.is_empty() {
                    return;
                }
                let list: Vec<serde_json::Value> = {
                    let mut st = state.lock().unwrap();
                    if st.json.is_none() {
                        return;
                    }
                    items
                        .into_iter()
                        .map(|(img, w, h)| {
                            let mime = img.mime.clone();
                            st.images.push(img);
                            serde_json::json!({ "index": st.images.len() - 1, "w": w, "h": h, "mime": mime })
                        })
                        .collect()
                };
                let at = at.map(|(x, y)| serde_json::json!([x, y])).unwrap_or(serde_json::Value::Null);
                let _ = webview.evaluate_script(&format!("window.OpenPubApp && OpenPubApp.picturesAdded({}, {at})", serde_json::Value::Array(list)));
            }
            _ => {}
        }
    });
}

/// The program's page in the window, its working files in `context`'s folder (or WebView2's own
/// choice without one).
fn make_webview(
    window: &tao::window::Window,
    context: Option<&mut wry::WebContext>,
    state: &Arc<Mutex<State>>,
    proxy: &tao::event_loop::EventLoopProxy<UserEvent>,
    page_ready: &Arc<AtomicBool>,
    quiet: bool,
) -> wry::Result<wry::WebView> {
    let serve_state = state.clone();
    let ipc_state = state.clone();
    let ipc_proxy = proxy.clone();
    let drop_proxy = proxy.clone();
    let nav_ready = page_ready.clone();
    let ipc_ready = page_ready.clone();
    let builder = match context {
        Some(c) => WebViewBuilder::new_with_web_context(c),
        None => WebViewBuilder::new(),
    };
    builder
        // the window never leaves the program's own page, opens no other windows, downloads nothing
        .with_navigation_handler(move |url| own_page(&url) && !nav_ready.load(Ordering::SeqCst))
        // browser keys (F5 reload, Ctrl+F browser find, Ctrl+P browser print...) are the program's own
        .with_browser_accelerator_keys(false)
        // (the Paste button reads the clipboard; Ctrl+V needs no leave for it)
        .with_clipboard(true)
        .with_focused(!quiet)
        .with_new_window_req_handler(|_url, _features| wry::NewWindowResponse::Deny)
        .with_download_started_handler(|_url, _path| false)
        .with_custom_protocol("openpub".into(), move |_id, request| serve(&serve_state, request))
        .with_ipc_handler(move |req: Request<String>| on_message(req.body(), &ipc_state, &ipc_proxy, &ipc_ready))
        .with_drag_drop_handler(move |e| {
            match e {
                DragDropEvent::Enter { paths, .. } => {
                    let _ = drop_proxy.send_event(UserEvent::Drag(dropped(&paths)));
                }
                DragDropEvent::Leave => {
                    let _ = drop_proxy.send_event(UserEvent::Drag(0));
                }
                DragDropEvent::Drop { paths, position } => {
                    let _ = drop_proxy.send_event(UserEvent::Drag(0));
                    // pictures are added where they're dropped; a publication is opened
                    if dropped(&paths) == 2 {
                        let _ = drop_proxy.send_event(UserEvent::AddPictures { paths, at: Some((position.0 as f64, position.1 as f64)) });
                    } else if let Some(p) = paths.iter().find(|p| !is_picture(p)).or(paths.first()) {
                        let _ = drop_proxy.send_event(UserEvent::Open { path: p.clone(), asked: false });
                    }
                }
                _ => {}
            }
            true
        })
        .with_devtools(cfg!(debug_assertions))
        .with_url("openpub://localhost/index.html")
        .build(window)
}

/// A link OpenPub will hand to Windows: web and e-mail addresses only (other kinds can start
/// programs), with nothing that could be read as more than an address.
fn safe_link(url: &str) -> Result<String, String> {
    let u = url.trim();
    let lower = u.to_ascii_lowercase();
    let kind_ok = (lower.starts_with("https://") || lower.starts_with("http://")) && u.len() > 10 || lower.starts_with("mailto:") && u.len() > 9;
    if !kind_ok {
        return Err("Only web addresses (http or https) and e-mail addresses (mailto:) can be opened.".into());
    }
    if u.len() > 2000 || u.chars().any(|c| c.is_control() || c.is_whitespace() || matches!(c, '"' | '<' | '>' | '^' | '`' | '|')) {
        return Err("That address has characters that aren't allowed in a link.".into());
    }
    Ok(u.to_string())
}

/// Points a shape's stand-in picture (and those of the shapes in it) at its place among the
/// document's pictures: the page numbers them from 0, and they follow `base` pictures. One that
/// names a picture that didn't come is dropped (the shape is exported as itself).
fn stand_ins(s: &mut openpub_core::model::Shape, base: usize, count: usize) {
    if let Some(ap) = s.as_picture.as_mut() {
        if ap.image < count {
            ap.image += base;
        } else {
            s.as_picture = None;
        }
    }
    for c in &mut s.children {
        stand_ins(c, base, count);
    }
}

/// The folder of the open publication, or for one not saved yet the one from File > Options.
fn own_folder(state: &Mutex<State>) -> Option<PathBuf> {
    let path = state.lock().unwrap().path.clone();
    path.as_deref().and_then(|p| p.parent()).map(Path::to_path_buf).or_else(options::folder)
}

/// The name offered for a publication that has no file yet: the one its window shows, such as the
/// ready-made design it was started from.
fn unsaved_name(state: &Mutex<State>) -> String {
    let name = state.lock().unwrap().name.clone();
    templates::file_name_of(&name).unwrap_or_else(|| "Publication".into())
}

/// Asks where to export to, suggesting the document's name with the new extension.
fn export_target(state: &Mutex<State>, window: &tao::window::Window, title: &str, kind: &str, ext: &str) -> Option<PathBuf> {
    let current = state.lock().unwrap().path.clone();
    let mut dlg = rfd::FileDialog::new().set_title(title).add_filter(kind, &[ext]).set_parent(window);
    if let Some(dir) = own_folder(state) {
        dlg = dlg.set_directory(dir);
    }
    let name = match &current {
        Some(p) => p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "Publication".into()),
        None => unsaved_name(state),
    };
    dlg = dlg.set_file_name(format!("{name}.{ext}"));
    dlg.save_file().map(|p| if p.extension().map(|e| e.eq_ignore_ascii_case(ext)).unwrap_or(false) { p } else { with_ext(p, ext) })
}

/// Reads a picture file the person chose: not too large, and a damaged one can't take the
/// program down.
fn read_picture(p: &Path) -> Result<(Image, u32, u32), String> {
    const MAX_FILE: u64 = 50 * 1024 * 1024;
    let size = std::fs::metadata(p).map_err(|e| format!("Couldn't read {}: {e}", file_name(p)))?.len();
    if size > MAX_FILE {
        return Err(format!("{} is too large to add (the limit is 50 MB).", file_name(p)));
    }
    let bytes = std::fs::read(p).map_err(|e| format!("Couldn't read {}: {e}", file_name(p)))?;
    let (img, w, h) = std::panic::catch_unwind(|| openpub_core::images::prepare(bytes)).unwrap_or_else(|_| Err(format!("{} is damaged or isn't a picture OpenPub can read.", file_name(p))))?;
    if w == 0 || h == 0 || w > 30000 || h > 30000 {
        return Err(format!("{} is too large to add ({w} × {h} pixels).", file_name(p)));
    }
    Ok((img, w, h))
}

/// The path with `.ext` added (not replacing what follows a dot in the name: "Report v1.2").
fn with_ext(p: PathBuf, ext: &str) -> PathBuf {
    let mut s = p.into_os_string();
    s.push(".");
    s.push(ext);
    PathBuf::from(s)
}

/// A message from the page.
fn on_message(body: &str, state: &Mutex<State>, proxy: &EventLoopProxy<UserEvent>, page_ready: &AtomicBool) {
    let Ok(msg) = serde_json::from_str::<serde_json::Value>(body) else { return };
    let doc = || msg["doc"].as_str().unwrap_or("{}").to_string();
    let forced = || if cfg!(debug_assertions) { msg["path"].as_str().map(PathBuf::from) } else { None };
    // (File > Open and New: "In a new window")
    let apart = msg["window"] == true;
    let event = match msg["cmd"].as_str() {
        Some("open") => UserEvent::Choose { asked: false, window: apart },
        // the answer to "Save the changes first?" (Save sends "save" with then: "go")
        Some("go") => UserEvent::Go(true),
        Some("stay") => UserEvent::Go(false),
        Some("answer") => UserEvent::Answer { id: msg["id"].as_u64().unwrap_or(0), value: msg["value"].as_str().unwrap_or("").to_string() },
        // (the page shows the question about closing)
        Some("closeAsked") => {
            state.lock().unwrap().close_asked = None;
            return;
        }
        Some("printing") => {
            let mut st = state.lock().unwrap();
            st.printing = msg["on"].as_bool().unwrap_or(false);
            st.close_asked = None;
            return;
        }
        Some("closeWindow") if cfg!(debug_assertions) => UserEvent::Close,
        // only files from the recent list: the page can't name arbitrary paths
        Some("openRecent") => match msg["path"].as_str().map(PathBuf::from) {
            Some(p) if recent::contains(&p) && apart => UserEvent::Window(p.into_os_string()),
            Some(p) if recent::contains(&p) => UserEvent::Open { path: p, asked: false },
            _ => return,
        },
        // only the school's templates and the person's own: the page can't name arbitrary paths
        Some("openTemplate") => match msg["path"].as_str().map(PathBuf::from) {
            Some(p) if templates::contains(&p) && apart => UserEvent::Window(p.into_os_string()),
            Some(p) if templates::contains(&p) => UserEvent::Open { path: p, asked: false },
            _ => return,
        },
        Some("forgetRecent") => {
            if let Some(p) = msg["path"].as_str() {
                recent::remove(Path::new(p));
            }
            return;
        }
        Some("pinRecent") => match msg["path"].as_str().map(PathBuf::from) {
            Some(path) if recent::contains(&path) => UserEvent::Pin { path, on: msg["on"] == true },
            _ => return,
        },
        // (0.4.16) work that wasn't saved: only what the list on File > Open has
        Some(cmd @ ("openUnsaved" | "deleteUnsaved")) => {
            let Some(file) = msg["path"].as_str().map(PathBuf::from) else { return };
            if state.lock().unwrap().testing && recent::test_own().is_none() {
                return;
            }
            if !recovery::is_listed(&file) {
                UserEvent::UnsavedGone
            } else if cmd == "openUnsaved" { UserEvent::Unsaved { file, asked: false } } else { UserEvent::DeleteUnsaved(file) }
        }
        Some("openExported") => UserEvent::ShowExported { folder: false },
        Some("showExported") => UserEvent::ShowExported { folder: true },
        Some("new") => {
            let (width, height) = (msg["width"].as_f64().unwrap_or(595.276), msg["height"].as_f64().unwrap_or(841.89));
            // one of the page's own design names
            let template = msg["template"].as_str().and_then(design_name);
            if apart {
                UserEvent::Window(format!("--new={width},{height}{}", template.map(|t| format!(",{t}")).unwrap_or_default()).into())
            } else {
                UserEvent::New { width, height, template, asked: false }
            }
        }
        Some("ready") => {
            page_ready.store(true, Ordering::SeqCst);
            UserEvent::Ready
        }
        Some("autosave") => UserEvent::Autosave { doc: doc() },
        // smaller copies of the publication's pictures: [[which, pixels across, down, [cut away]], ...]
        Some("shrink") => {
            let jobs = msg["jobs"].as_array().map(|a| {
                a.iter().take(20_000).filter_map(|j| {
                    let n = |k: usize| j[k].as_f64().filter(|v| v.is_finite());
                    let cut = |k: usize| j[3][k].as_f64().unwrap_or(0.0);
                    Some((j[0].as_u64()? as usize, openpub_core::images::Wanted { w: n(1)?, h: n(2)?, cut: [cut(0), cut(1), cut(2), cut(3)], quality: msg["quality"].as_u64().unwrap_or(88).min(100) as u8 }))
                }).collect()
            }).unwrap_or_default();
            let used = msg["used"].as_array().map(|a| a.iter().filter_map(|v| v.as_u64()).map(|v| v as usize).collect()).unwrap_or_default();
            UserEvent::Shrink { token: msg["token"].as_str().unwrap_or("").to_string(), jobs, used }
        }
        Some("useShrunk") => UserEvent::UseShrunk { token: msg["token"].as_str().unwrap_or("").to_string(), wanted: msg["wanted"] == true },
        Some("addImages") => {
            use base64::Engine;
            let token: String = msg["token"].as_str().unwrap_or("").chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(40).collect();
            // small PNG pictures (at most 16, 1 MB each), or one picture, a photo too, as large as one that
            // is pasted (0.4.10: a photo turned to go behind the page)
            let alone = msg["list"].as_array().is_some_and(|a| a.len() == 1);
            let most = if alone { 70 * 1024 * 1024 } else { 1_400_000 };
            let list: Vec<Vec<u8>> = msg["list"]
                .as_array()
                .map(|a| a.iter().take(16).filter_map(|v| v.as_str()).filter(|s| s.len() < most).filter_map(|s| base64::engine::general_purpose::STANDARD.decode(s).ok()).filter(|b| b.starts_with(&[0x89, b'P', b'N', b'G']) || (alone && b.starts_with(&[0xff, 0xd8, 0xff]))).collect())
                .unwrap_or_default();
            if list.is_empty() {
                return;
            }
            UserEvent::AddImages { token, list }
        }
        Some("pastePicture") => {
            use base64::Engine;
            let data = msg["data"].as_str().unwrap_or("");
            // (50 MB of picture at most)
            if data.len() > 70 * 1024 * 1024 {
                let _ = proxy.send_event(UserEvent::PicturesReady { items: Vec::new(), errors: vec!["The pasted picture is too large to add (the limit is 50 MB).".into()], at: None });
                return;
            }
            let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(data) else { return };
            UserEvent::PastePicture(bytes)
        }
        // test aid: picture files added as if dropped at a point of the window
        Some("addPictureFiles") if cfg!(debug_assertions) => {
            let paths: Vec<PathBuf> = msg["paths"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(PathBuf::from)).collect()).unwrap_or_default();
            let at = match (msg["x"].as_f64(), msg["y"].as_f64()) {
                (Some(x), Some(y)) => Some((x, y)),
                _ => None,
            };
            UserEvent::AddPictures { paths, at }
        }
        Some("autosaveTest") if cfg!(debug_assertions) => {
            state.lock().unwrap().autosave_test = true;
            return;
        }
        // test aid: as if someone else had just saved the open file (a later modified time)
        Some("otherSaveTest") if cfg!(debug_assertions) => {
            if let Some(p) = state.lock().unwrap().path.clone() {
                if let Ok(f) = std::fs::File::options().write(true).open(&p) {
                    let _ = f.set_modified(std::time::SystemTime::now() + std::time::Duration::from_secs(5));
                }
            }
            return;
        }
        // objects copied in the page, for other OpenPub windows (clip.rs)
        Some("clipCopy") => match (msg["id"].as_str().filter(|i| clip::good_id(i)), msg["doc"].as_str()) {
            (Some(id), Some(doc)) => UserEvent::ClipCopy { id: id.to_string(), doc: doc.to_string() },
            _ => return,
        },
        Some("clipMark") => match msg["id"].as_str().filter(|i| clip::good_id(i)) {
            Some(id) => UserEvent::ClipMark { id: id.to_string(), seq: if cfg!(debug_assertions) { msg["seq"].as_u64().map(|s| s as u32) } else { None } },
            None => return,
        },
        Some("clipPicture") => {
            use base64::Engine;
            let bytes = |k: &str| msg[k].as_str().filter(|s| !s.is_empty()).and_then(|s| base64::engine::general_purpose::STANDARD.decode(s).ok());
            match (msg["id"].as_str().filter(|i| clip::good_id(i)), bytes("png")) {
                (Some(id), Some(png)) => UserEvent::ClipPicture {
                    id: id.to_string(),
                    picture: clip::Picture { png, jpg: bytes("jpg"), w: msg["w"].as_f64().unwrap_or(0.0), h: msg["h"].as_f64().unwrap_or(0.0), alt: msg["alt"].as_str().unwrap_or("").to_string() },
                },
                _ => return,
            }
        }
        // (0.3.84) page parts of one's own (blocks.rs)
        Some("parts") => UserEvent::PartsList,
        Some("spell" | "spellSuggest" | "spellAdd" | "spellRemove") => UserEvent::Spell(msg.clone()),
        Some("partSave") => match (msg["name"].as_str(), msg["doc"].as_str()) {
            (Some(name), Some(doc)) => UserEvent::PartSave { name: name.to_string(), school: msg["school"].as_bool().unwrap_or(false), doc: doc.to_string() },
            _ => return,
        },
        Some("partDelete") => UserEvent::PartDelete(msg["id"].as_str().unwrap_or("").to_string()),
        Some("partRename") => UserEvent::PartRename { id: msg["id"].as_str().unwrap_or("").to_string(), name: msg["name"].as_str().unwrap_or("").to_string() },
        Some("partTake") => UserEvent::PartTake { token: msg["token"].as_u64().unwrap_or(0), id: msg["id"].as_str().unwrap_or("").to_string() },
        Some("clipPaste") => UserEvent::ClipPaste {
            token: msg["token"].as_u64().unwrap_or(0),
            have: msg["have"].as_str().filter(|i| clip::good_id(i)).unwrap_or("").to_string(),
            mark: msg["mark"].as_str().filter(|i| clip::good_id(i)).unwrap_or("").to_string(),
        },
        // test aids: answer "lose the changes?", open any file, report the program's state
        Some("testAnswer") if cfg!(debug_assertions) => {
            state.lock().unwrap().test_answer = msg["value"].as_bool().unwrap_or(true);
            return;
        }
        Some("testAsk") if cfg!(debug_assertions) => {
            state.lock().unwrap().test_ask = msg["value"].as_bool().unwrap_or(true);
            return;
        }
        Some("openPath") if cfg!(debug_assertions) => match msg["path"].as_str() {
            Some(p) => UserEvent::Open { path: PathBuf::from(p), asked: false },
            None => return,
        },
        Some("save") => UserEvent::Save { doc: doc(), ask: false, then: if msg["then"] == "go" { Then::Go } else { Then::Nothing }, forced: forced(), to: None },
        Some("saveAs") => UserEvent::Save { doc: doc(), ask: true, then: Then::Nothing, forced: forced(), to: None },
        // (0.3.70) a copy saved into the school's template folder, or the person's own, under a
        // name: a file there and nowhere else
        Some("saveTemplate") => UserEvent::SaveTemplate { name: msg["name"].as_str().unwrap_or("").to_string(), school: msg["school"] == true, replace: msg["replace"] == true, doc: doc() },
        Some("deleteTemplate") => UserEvent::DeleteTemplate(PathBuf::from(msg["path"].as_str().unwrap_or(""))),
        // (0.3.80) the copies made by a mail merge
        Some("merged") => UserEvent::Merged(doc()),
        // the pictures a mail merge list names (a test says which folder; nobody else can)
        Some("mergePictures") => {
            let names: Vec<String> = msg["names"].as_array().map(|a| a.iter().take(2000).filter_map(|v| v.as_str()).map(|s| s.chars().take(300).collect()).collect()).unwrap_or_default();
            let folder = msg["folder"].as_str().filter(|_| cfg!(debug_assertions)).map(PathBuf::from);
            UserEvent::MergePictures { names, max: msg["max"].as_u64().unwrap_or(1600).clamp(200, 4000) as u32, again: msg["again"] == true, folder }
        }
        // (0.3.70) a QR code for some words (a web address, mostly), added as a picture
        Some("addQr") => {
            let text = msg["text"].as_str().unwrap_or("").trim();
            if text.is_empty() || text.encode_utf16().count() > 600 {
                return;
            }
            let Ok(code) = qrcode::QrCode::with_error_correction_level(text.as_bytes(), qrcode::EcLevel::M) else { return };
            let dark: Vec<bool> = code.to_colors().into_iter().map(|c| c == qrcode::Color::Dark).collect();
            let Some(png) = openpub_core::images::squares_png(code.width(), &dark, 8, 4) else { return };
            UserEvent::PastePicture(png)
        }
        Some("docx") => {
            use base64::Engine;
            // (pictures of shapes Word can't draw alike: PNGs only, and not without end)
            let extra: Vec<Vec<u8>> = msg["extra"]
                .as_array()
                .map(|list| list.iter().take(400).filter_map(|v| v.as_str()).filter_map(|s| base64::engine::general_purpose::STANDARD.decode(s).ok()).filter(|d| d.starts_with(&[0x89, b'P', b'N', b'G']) && d.len() <= 40 * 1024 * 1024).collect())
                .unwrap_or_default();
            UserEvent::ExportDocx { doc: doc(), forced: forced(), extra }
        }
        Some("pdf") => UserEvent::ExportPdf { width: msg["width"].as_f64().unwrap_or(595.0), height: msg["height"].as_f64().unwrap_or(842.0), forced: forced() },
        Some("log") if cfg!(debug_assertions) => {
            println!("[page] {}", msg["text"].as_str().unwrap_or(""));
            return;
        }
        Some("quit") if cfg!(debug_assertions) => UserEvent::Quit,
        Some("moveWindow") | Some("maximize") | Some("cdp") | Some("uiPicture") if cfg!(debug_assertions) => UserEvent::TestAid(msg.clone()),
        // the folder is always chosen in the program's own window (a test names it instead)
        Some("convertFolder") => {
            let Some(to) = msg["to"].as_str().and_then(convert::Format::parse) else { return };
            let forced = if cfg!(debug_assertions) { msg["path"].as_str().map(|p| (PathBuf::from(p), msg["out"].as_str().map(PathBuf::from))) } else { None };
            UserEvent::ConvertFolder { to, forced }
        }
        Some("convertError") => UserEvent::ConvertError(msg["text"].as_str().unwrap_or("the publication couldn't be shown").chars().take(300).collect()),
        Some("addPicture") => UserEvent::AddPicture(msg["many"].as_bool() == Some(true)),
        Some("associate") => UserEvent::Associate,
        Some("option") => UserEvent::Option(msg.clone()),
        Some("optionFolder") => UserEvent::OptionFolder,
        // the answer to the first-run question
        Some("assocAnswer") => {
            let _ = options::set("assocAsked", &serde_json::Value::Bool(true));
            if msg["yes"] == true { UserEvent::Associate } else { return }
        }
        Some("openLink") => UserEvent::OpenLink(msg["url"].as_str().unwrap_or("").to_string()),
        Some("savePng") => {
            use base64::Engine;
            let Ok(data) = base64::engine::general_purpose::STANDARD.decode(msg["data"].as_str().unwrap_or("")) else { return };
            // a PNG or a JPEG and nothing else
            if !matches!(wordpics::picture_type(&data), Some("png" | "jpg")) {
                return;
            }
            let name: String = msg["name"].as_str().unwrap_or("Page").chars().filter(|c| !matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|')).collect();
            UserEvent::SavePng { data, name, forced: forced() }
        }
        // pictures of every page (File > Export)
        Some("pagesStart") => {
            let name: String = msg["name"].as_str().unwrap_or("Publication").chars().filter(|c| !matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control()).take(120).collect();
            let name = name.trim().trim_end_matches('.').to_string();
            let total = msg["total"].as_u64().unwrap_or(0);
            if !(1..=5000).contains(&total) {
                return;
            }
            // (for a Word document of the pictures: the size of the publication's pages)
            let word = match (msg["word"].as_bool(), msg["width"].as_f64(), msg["height"].as_f64()) {
                (Some(true), Some(w), Some(h)) if w.is_finite() && h.is_finite() && w > 0.0 && h > 0.0 => Some((w, h)),
                (Some(true), _, _) => return,
                _ => None,
            };
            UserEvent::PagesStart { name: if name.is_empty() { "Publication".into() } else { name }, total: total as u32, jpg: msg["kind"] == "jpg", forced: forced(), word }
        }
        Some("savePage") => {
            use base64::Engine;
            let Ok(data) = base64::engine::general_purpose::STANDARD.decode(msg["data"].as_str().unwrap_or("")) else { return };
            let words: String = msg["words"].as_str().unwrap_or("").chars().take(20000).collect();
            UserEvent::SavePage { n: msg["n"].as_u64().unwrap_or(0) as u32, data, words }
        }
        Some("pagesStop") => UserEvent::PagesStop,
        Some("dirty") => {
            state.lock().unwrap().dirty = msg["value"].as_bool().unwrap_or(false);
            return;
        }
        _ => return,
    };
    let _ = proxy.send_event(event);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Two functions of one name in the page's program: the second would silently take the place of
    /// the first (0.4.13: the letter shapes of Home > Text effects stopped working).
    #[test]
    fn no_function_of_the_page_is_there_twice() {
        for (file, text) in [("app.js", include_str!("../../web/app.js")), ("render.js", include_str!("../../web/render.js"))] {
            let mut seen = std::collections::HashSet::new();
            for line in text.lines() {
                let Some(rest) = line.strip_prefix("  function ").or_else(|| line.strip_prefix("  async function ")) else { continue };
                let name = rest.split('(').next().unwrap_or("").trim();
                assert!(seen.insert(name), "{file} has two functions called {name}");
            }
            assert!(seen.len() > 50);
        }
    }

    #[test]
    fn pictures_of_pages_get_a_folder_and_names_of_their_own() {
        let dir = std::env::temp_dir().join(format!("opub-pages-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let a = pictures_folder(&dir, "Poster");
        assert_eq!(a, dir.join("Poster pictures"));
        std::fs::create_dir_all(&a).unwrap();
        let b = pictures_folder(&dir, "Poster");
        assert_eq!(b, dir.join("Poster pictures (2)"));
        std::fs::create_dir_all(&b).unwrap();
        assert_eq!(pictures_folder(&dir, "Poster"), dir.join("Poster pictures (3)"));
        std::fs::remove_dir_all(&dir).ok();
        assert_eq!(page_picture_name("Poster", 7, 12, false), "Poster - page 07.png");
        assert_eq!(page_picture_name("Poster", 7, 120, true), "Poster - page 007.jpg");
        assert_eq!(page_picture_name("Poster", 1, 1, false), "Poster - page 01.png");
    }

    #[test]
    fn a_new_publication_for_another_window() {
        assert_eq!(new_from("595.276,841.89"), Some((595.276, 841.89, None)));
        assert_eq!(new_from("841.89,595.276,sports-day"), Some((841.89, 595.276, Some("sports-day".into()))));
        assert_eq!(new_from("100,200,../x"), Some((100.0, 200.0, None)), "only the page's own names");
        for bad in ["", "595", "a,b", "NaN,3", "3,inf"] {
            assert_eq!(new_from(bad), None, "{bad}");
        }
    }

    #[test]
    fn extension_added_not_replaced() {
        assert_eq!(with_ext(PathBuf::from(r"C:\x\Report v1.2"), "pdf"), PathBuf::from(r"C:\x\Report v1.2.pdf"));
        assert_eq!(with_ext(PathBuf::from("Newsletter"), "opub"), PathBuf::from("Newsletter.opub"));
    }

    #[test]
    fn opub_without_pages_is_refused() {
        let dir = std::env::temp_dir().join(format!("openpub-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("empty.opub");
        let doc = Document { width: 595.0, height: 842.0, ..Default::default() };
        opub::write(&doc, &path).unwrap();
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1, "the temporary file is gone");
        let err = opub::read(&path).unwrap_err();
        assert!(err.contains("no pages"), "{err}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn pictures_the_page_does_not_know_of() {
        // (a picture that came by the file window left a gap in the page's list: nothing could be saved)
        let images = vec![Image { mime: "image/png".into(), bytes: vec![1, 2], orientation: 6 }; 2];
        let doc = document_from(r#"{"width":100,"height":100,"pages":[{"shapes":[{"kind":"picture","image":1}]}],"images":[null,{"mime":"image/jpeg"}]}"#, &images).unwrap();
        assert_eq!((doc.images.len(), doc.images[1].orientation, doc.pages[0].shapes[0].image), (2, 6, Some(1)));
        assert!(document_from("{", &images).is_err());
    }
}
