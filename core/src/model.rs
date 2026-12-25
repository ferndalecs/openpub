//! The renderable document model. All lengths are in points (1/72 inch), measured from the
//! top-left corner of the page.

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct Document {
    pub width: f64,
    pub height: f64,
    pub pages: Vec<Page>,
    /// The page number in the header or footer isn't shown on the first page (0.3.71).
    #[serde(skip_serializing_if = "is_false")]
    pub hide_first_number: bool,
    /// How page numbers are written (0.3.74): "i", "I", "a" or "A"; none: 1, 2, 3.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub number_format: Option<String>,
    /// The first page's number, where it isn't 1 (0: not set).
    #[serde(skip_serializing_if = "is_zero_u32")]
    pub number_start: u32,
    /// Guides to line things up with (0.3.66): dragged out of the rulers, the same on every
    /// page, never printed. Points from the page's top (`h`) and left (`v`).
    /// (Since 0.3.79 a guide belongs to a page or to a master page - `Page::guides`,
    /// `Master::guides` - and these, from older files, are given to the master pages.)
    #[serde(skip_serializing_if = "Guides::is_empty")]
    pub guides: Guides,
    /// The master pages (0.3.79): their names, their guides, and - only while no page uses it -
    /// what is on one (otherwise the pages hold it: `Shape::from_master`, `Page::master`).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub masters: Vec<Master>,
    /// The margins and column guides (0.3.79; none: Publisher's own, 36 pt all round).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub layout: Option<Layout>,
    /// The publication's text styles where they differ from OpenPub's own (0.3.65): name ->
    /// the look. Kept as the page wrote it (web/app.js STYLES).
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub styles: std::collections::BTreeMap<String, TextStyle>,
    /// The colour scheme (0.3.83): Publisher's, or one chosen in OpenPub.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scheme: Option<Scheme>,
    /// The font scheme chosen in OpenPub (0.3.83).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font_scheme: Option<FontScheme>,
    /// What is parked beside the pages (0.3.92): Publisher's scratch area. One for the whole
    /// publication, seen beside whichever page is being worked on; never printed or exported.
    /// Placed from the corner of the page, as a page's own objects are.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub scratch: Vec<Shape>,
    /// Distance between default tab stops.
    pub default_tab: f64,
    /// Vertical metrics of the fonts used (Publisher spaces lines with them).
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub fonts: std::collections::BTreeMap<String, FontMetrics>,
    /// Pictures, referenced by index from shapes.
    pub images: Vec<Image>,
    pub notes: Vec<String>,
    /// What the Publisher file holds that OpenPub doesn't draw as Publisher does, and on how
    /// many objects: "picture" (a kind of picture it can't draw), "shape_3d",
    /// "shadow_kind" (drawn as a plain offset shadow), "object" (an embedded chart, sheet...: shown as its picture),
    /// "link" (a link to another page or to a file: web and e-mail addresses are kept). Listed
    /// under File > Info, and counted by `--survey`.
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub losses: std::collections::BTreeMap<String, u32>,
    /// The `.opub` format this document was saved in (`OPUB_FORMAT`; 0: saved before 0.3.47,
    /// or not from a `.opub` file).
    #[serde(skip_serializing_if = "is_zero_u32")]
    pub format: u32,
    /// Set when the file was saved by a newer OpenPub in a format this one doesn't know: that
    /// OpenPub's version. Saving here could lose what this version can't read, so Save asks for
    /// a new name. Never written to a saved publication (only to its recovery copy).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub newer: Option<String>,
}

/// A colour scheme (0.3.83): eight colours, in the order Publisher files keep them - the main
/// (text) colour, accents 1 to 4, a link, a link that has been followed, accent 5.
///
/// Every colour in a publication is written out in full, and what follows the scheme says so
/// beside it (`sc`): "3" is the scheme's colour 3; "3+153" (or "3-64") that colour mixed 153/255 with
/// white (64/255 with black); "3y183" that colour made as light as a luminance of 0.183. A shape's
/// fill lists one for each of its colours: `color`, `color2`, `back`, then the `stops`. It only
/// counts while the colour written is what it gives (web/schemes.js), so nothing else has to
/// know about it; an OpenPub that drops it still shows the same page.
#[derive(Serialize, Deserialize, Default, Debug, Clone, PartialEq)]
#[serde(default)]
pub struct Scheme {
    pub name: String,
    pub colors: Vec<String>,
}

/// A font scheme (0.3.83): the fonts of headings and of the rest of the text.
#[derive(Serialize, Deserialize, Default, Debug, Clone, PartialEq)]
#[serde(default)]
pub struct FontScheme {
    pub name: String,
    pub heading: String,
    pub body: String,
}

/// The newest `.opub` format this OpenPub reads and writes. Raise it when a change means an
/// older OpenPub would draw a publication wrongly, or lose part of it when saving: that OpenPub
/// then warns, and saves under a new name. (New fields an older version can simply leave out
/// don't need it.) A publication is written with the lowest number that holds what is in it
/// (app `opub::format_needed`), so only publications that use something new get the warning.
///   1  (0.3.47)
///   2  (0.3.51) highlighting and links on words (`Run::highlight`, `Run::link`)
///   3  (0.3.53) see-through pictures (`Shape::transparency`)
///   4  (0.3.57) kinds of underline (`Run::underline_style`)
///   5  (0.3.60) pictures made lighter, darker or stronger in Publisher (`Shape::lum_contrast`,
///      `Shape::lum_bright`)
///   6  (0.3.63) stretched or slanted shadows (`Shadow::matrix`)
///   7  (0.3.71) no page number on the first page (`Document::hide_first_number`)
///   8  (0.3.72) hidden objects (`Shape::hidden`)
///   9  (0.3.74) page numbers in another style or from another number, dates that update
///  10  (0.3.79) drop caps (`Para::drop`), "Continued on page" notices (`TextBody::continued_on`),
///      shapes filled with a texture (`Fill::tile`)
///  11  (0.3.89) pictures in shades of one colour (`Shape::recolor`), text that isn't hyphenated
///      (`TextBody::no_hyphen`, `Table::no_hyphen`)
///  12  (0.3.92) objects parked beside the pages (`Document::scratch`)
///  13  (0.3.94) sections with page numbers of their own (`Page::section`)
///  14  (0.3.97) soft edges and reflections (`Shape::soft_edge`, `Shape::reflection`)
///  15  (0.3.99) 3-D shapes (`Shape::extrude`)
///  16  (0.4.1) table cells with a diagonal, or filled with a picture, blend or pattern
///  17  (0.4.2) glow and bevelled edges (`Shape::glow`, `Shape::bevel`)
///  18  (0.4.3) letter shapes and small text above words (`Run::letters`, `Run::guide`)
///  19  (0.4.5) a picture cut to the shape it fills (`Fill::crop`)
///  20  (0.4.10) a page's background with a texture, or a picture cut to the page or seen through
///  21  (0.4.13) WordArt with its letters spaced or its lines lined up, text on one side of a shape
///  22  (0.4.15) bullets of a size of their own (`Bullet::size`)
///  23  (0.4.20) words turned on their side in a table cell (`Cell::rotate`)
///  24  (0.4.21) a large first letter beside centred or right-aligned words (`DropCap::near`)
///  25  (0.4.22) blends, pictures and patterns that stay upright in a turned shape (`Fill::upright`)
pub const OPUB_FORMAT: u32 = 25;

/// A web or e-mail address a link may go to: http, https or mailto, with nothing in it that
/// could break out of where it is written. (`None` for anything else.)
pub fn web_address(u: &str) -> Option<&str> {
    let u = u.trim();
    let l = u.to_ascii_lowercase();
    let known = l.starts_with("https://") || l.starts_with("http://") || l.starts_with("mailto:");
    (known && u.len() <= 2000 && !u.chars().any(|c| c.is_control() || c.is_whitespace() || "\"<>^`|\\".contains(c))).then_some(u)
}

/// Where a link inside the publication goes, as a place among its pages: "page:<id>" the page of
/// that number (`Page::id`), "page:first", "page:last", and "page:next" and "page:back" counted from
/// page `from`, the one the link is on. As in Publisher, after the last page comes the first.
/// `ids`: the numbers of the pages. (`None`: no such page, or not a link of this kind.)
pub fn linked_page(link: &str, from: usize, ids: &[u32]) -> Option<usize> {
    let (to, n) = (link.strip_prefix("page:")?, ids.len());
    match to {
        _ if n == 0 => None,
        "first" => Some(0),
        "last" => Some(n - 1),
        "next" => Some((from + 1) % n),
        "back" => Some((from + n - 1) % n),
        id => id.parse::<u32>().ok().filter(|id| *id != 0).and_then(|id| ids.iter().position(|x| *x == id)),
    }
}

#[derive(Serialize, Deserialize, Default, Debug, Clone, PartialEq)]
#[serde(default)]
pub struct Guides {
    pub h: Vec<f64>,
    pub v: Vec<f64>,
}
impl Guides {
    pub fn is_empty(&self) -> bool {
        self.h.is_empty() && self.v.is_empty()
    }
}

/// A master page (`Document::masters`).
#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct Master {
    /// What `Page::master` says.
    pub id: u32,
    pub name: String,
    /// Made by "Different first page" (used again when that is ticked again).
    #[serde(skip_serializing_if = "is_false")]
    pub first: bool,
    #[serde(skip_serializing_if = "Guides::is_empty")]
    pub guides: Guides,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub shapes: Vec<Shape>,
    /// (0.4.16) What pages that are given this master page have behind them, as in `Page` (which
    /// has it too: this is for the pages still to come).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background_sc: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background_fill: Option<Fill>,
    /// (0.4.16) "left" or "right": one of a pair for the left-hand (even) and right-hand (odd)
    /// pages, which stay on their sides when pages are added, moved or deleted.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub side: String,
}

/// Margins, and the columns and rows they are divided into: lines to work to, never printed.
/// Points; the gaps are the whole distance between two columns or rows.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(default)]
pub struct Layout {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
    pub columns: u32,
    pub rows: u32,
    pub column_gap: f64,
    pub row_gap: f64,
}
impl Default for Layout {
    fn default() -> Self {
        // (what Publisher gives a blank publication)
        Layout { left: 36.0, top: 36.0, right: 36.0, bottom: 36.0, columns: 1, rows: 1, column_gap: 5.67, row_gap: 5.67 }
    }
}

/// The look of a text style (`Document::styles`): what is `None` is left as the text has it.
#[derive(Serialize, Deserialize, Default, Debug, Clone, PartialEq)]
#[serde(default)]
pub struct TextStyle {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bold: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub italic: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// The scheme colour it follows (0.3.83, see `Scheme`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sc: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub align: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub after: Option<f64>,
    /// (0.4.15) The rest of a look: a style made before has none of these, and leaves them alone.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub underline: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub underline_style: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub strike: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub caps: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tracking: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub before: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub left: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub right: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spacing: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spacing_exact: Option<bool>,
    /// The bullet or number of its paragraphs; one with neither character nor number: none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bullet: Option<Bullet>,
}

/// A font's ascent, descent and line gap, as fractions of the font size.
#[derive(Serialize, Deserialize, Default, Debug, Clone, PartialEq)]
#[serde(default)]
pub struct FontMetrics {
    pub ascent: f64,
    pub descent: f64,
    pub gap: f64,
    /// How far the font raises superscript and lowers subscript (0.4.2; 0: it doesn't say).
    #[serde(skip_serializing_if = "is_zero")]
    pub sup: f64,
    #[serde(skip_serializing_if = "is_zero")]
    pub sub: f64,
    /// The average width the font gives itself (0.4.2; 0: it doesn't say): letter spacing is a
    /// share of this.
    #[serde(skip_serializing_if = "is_zero")]
    pub avg: f64,
    /// The letter shapes it has to choose from: those of `LETTERS` (0.4.3).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub feat: Vec<String>,
}

#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct Image {
    pub mime: String,
    /// EXIF orientation of a photo that the renderer must undo (1 = none). Browsers turn photos
    /// the way the camera recorded; Publisher shows the stored pixels as they are.
    #[serde(skip_serializing_if = "is_le_one")]
    pub orientation: u8,
    #[serde(skip)]
    pub bytes: Vec<u8>,
}

/// How the pages of a section are numbered (Publisher: Page Number > Format Page Numbers).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Section {
    /// "i", "I", "a" or "A"; none for 1, 2, 3.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub format: Option<String>,
    /// The number of its first page; 0 when it carries on from the page before.
    #[serde(skip_serializing_if = "is_zero_u32")]
    pub start: u32,
}

#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct Page {
    pub name: String,
    pub number: u32,
    /// The page's number in the Publisher file it came from (0: none), which stays with the
    /// page when pages are moved: a link "page:<id>" on words goes to it (0.3.64).
    #[serde(skip_serializing_if = "is_zero_u32")]
    pub id: u32,
    /// The master page it uses (0.3.79): a `Master::id`, or 0 for none ("Ignore master page").
    /// Not there in older files: pages that share master items then share a master.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub master: Option<u32>,
    /// The page starts a section (0.3.94): its numbers from here on are written, and may be
    /// counted, in a way of their own. Never on the first page: `Document::number_format` and
    /// `number_start` are its section's.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub section: Option<Section>,
    /// Guides on this page only.
    #[serde(skip_serializing_if = "Guides::is_empty")]
    pub guides: Guides,
    /// Margins of its own, where its master page's differ from `Document::layout`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub layout: Option<Layout>,
    pub shapes: Vec<Shape>,
    /// Colour behind everything on the page (set in OpenPub).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    /// The scheme colour it follows (0.3.83, see `Scheme`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background_sc: Option<String>,
    /// A gradient or picture behind everything on the page (from a Publisher page background).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background_fill: Option<Fill>,
}

#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct Shape {
    /// Publisher's internal id for the shape (debugging aid).
    pub seq: u32,
    /// "text", "picture", "table", "line", "group", "shape"
    pub kind: String,
    /// Office shape type number (1 rectangle, 3 ellipse, 202 text box, ...).
    pub shape_type: u16,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    #[serde(skip_serializing_if = "is_zero")]
    pub rotation: f64,
    #[serde(skip_serializing_if = "is_false")]
    pub flip_h: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub flip_v: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub from_master: bool,
    /// Hidden in the Objects list (0.3.72): not drawn, printed or exported.
    #[serde(skip_serializing_if = "is_false")]
    pub hidden: bool,
    /// Locked in place (0.3.72): the editor won't move, size, turn or delete it.
    #[serde(skip_serializing_if = "is_false")]
    pub locked: bool,
    /// An empty picture frame (0.3.85; Publisher's "picture placeholder"): the editor offers to
    /// put a picture in it. What prints is its own fill and line, as in Publisher.
    #[serde(skip_serializing_if = "is_false")]
    pub placeholder: bool,
    /// What the object shows, in words, for people who can't see it (0.4.5; Publisher's and Word's
    /// "alternative text"). Empty: it is there for decoration only, and is passed over.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alt: Option<String>,
    /// What this picture says as a QR code (0.4.14), so that it can be changed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub qr: Option<String>,
    /// Mail merge (0.4.4): the column of the list this picture frame takes its picture from.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub merge_picture: Option<String>,
    /// Mail merge (0.4.4): this group is a catalogue's block, repeated for each row of the list
    /// (Publisher's "catalogue merge area").
    #[serde(skip_serializing_if = "is_false")]
    pub merge_area: bool,
    /// "header" or "footer" (0.3.68): the master-page box Insert > Header, Footer and Page
    /// number work on. "caption" (0.3.85): what Picture > Caption put beside a picture, in its group.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    /// Web or e-mail address the object links to (set in OpenPub, or read from the Publisher file),
    /// or a page of the publication (0.3.96, `linked_page`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
    /// Picture adjustments, -100 to 100 (0 = as stored), and black-and-white.
    #[serde(skip_serializing_if = "is_zero")]
    pub brightness: f64,
    #[serde(skip_serializing_if = "is_zero")]
    pub contrast: f64,
    #[serde(skip_serializing_if = "is_false")]
    pub gray: bool,
    /// A picture's contrast and brightness as set in Publisher (0.3.60): every colour value v
    /// (0 to 1) is drawn as `c * v + (1 - c) / 2 + (1 + c) * b`, with c = `lum_contrast` (0: not
    /// set, that is 1) and b = `lum_bright` (-0.5 to 0.5). A watermark ("washout") is c 0.3,
    /// b 0.35. Measured on Publisher's own picture of tools/makeprobe10.ps1's page 4.
    #[serde(skip_serializing_if = "is_zero")]
    pub lum_contrast: f64,
    #[serde(skip_serializing_if = "is_zero")]
    pub lum_bright: f64,
    /// A picture redrawn in shades of one colour (0.3.89; Publisher's Recolor Picture): what is
    /// black in it becomes this colour, what is white stays white.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recolor: Option<Recolor>,
    /// How see-through a picture is: 0 (solid) to 0.95; 0.8 makes a watermark (0.3.53).
    #[serde(skip_serializing_if = "is_zero")]
    pub transparency: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill: Option<Fill>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub line: Option<Line>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<usize>,
    /// A picture of the shape as the page draws it (without its text), with the box the picture
    /// covers: set by the page, for the Word export that looks the same, on shapes Word can't
    /// draw alike (WordArt, pattern fills). Never saved.
    #[serde(skip_serializing)]
    pub as_picture: Option<AsPicture>,
    /// A border made of small pictures (Publisher's BorderArt).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub border_art: Option<BorderArt>,
    /// Fractions cropped off the picture: left, top, right, bottom.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crop: Option<[f64; 4]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<TextBody>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub table: Option<Table>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<Shape>,
    /// Shape adjust handles (Office "adjust values"), when set.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub adjust: Vec<Option<i32>>,
    /// Freeform outline as an SVG path in a `geo` coordinate box.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<Path>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shadow: Option<Shadow>,
    /// Soft edges (0.3.97): how far in, in points, the shape fades out at its edges. Its words
    /// stay sharp, as in Publisher.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub soft_edge: Option<f64>,
    /// The soft edges were chosen in OpenPub (0.4.17): drawn no stronger than leaves its words readable.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub soft_fit: bool,
    /// A reflection under the shape (0.3.97).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reflection: Option<Reflection>,
    /// A glow round the shape (0.4.2).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub glow: Option<Glow>,
    /// Bevelled edges (0.4.2). (Not drawn on a shape that is a solid as well.)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bevel: Option<Bevel>,
    /// 3-D (0.3.99): the shape as the front of a solid. (WordArt has its own: `WordArt::extrude`.)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extrude: Option<Extrude>,
    /// WordArt: text drawn as a shape (fill and outline come from the shape).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wordart: Option<WordArt>,
    /// How text in frames behind this shape flows around it: "square", "tight", "through",
    /// "topbottom" or "none" (None = Publisher's default for the kind of shape).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wrap: Option<String>,
    /// Space kept clear around the shape when text wraps: left, top, right, bottom
    /// (None = 9 pt left and right, 0 above and below - the Office defaults).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wrap_dist: Option<[f64; 4]>,
    /// The side the text goes on (0.4.13; None = both): "left", "right" or "largest" (the wider).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wrap_side: Option<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(default)]
pub struct Shadow {
    pub color: String,
    /// The scheme colour it follows (0.3.83, see `Scheme`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sc: Option<String>,
    pub opacity: f64,
    /// Offset in points (right and down are positive).
    pub dx: f64,
    pub dy: f64,
    /// A shadow that is a stretched or slanted copy of the shape (0.3.63: Publisher's WordArt
    /// styles with a shadow lying on the ground, or a bigger one behind): [x from x, x from y,
    /// y from x, y from y] - a point (x, y) of the shape, measured from `origin`, is drawn at
    /// (m0 x + m1 y, m2 x + m3 y) - and the fixed point, in fractions of the shape's width and
    /// height from its top left.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub matrix: Option<[f64; 4]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origin: Option<[f64; 2]>,
    /// How far the shadow's edge fades, in points (0: a hard edge).
    #[serde(skip_serializing_if = "is_zero")]
    pub blur: f64,
}

/// A shape mirrored below itself, fading out (0.3.97; Publisher's Reflection). Its words aren't
/// mirrored; its shadow is.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(default)]
pub struct Reflection {
    /// How strong it is at the top (0-1), fading evenly to nothing.
    pub opacity: f64,
    /// How much of the shape's height shows (0-1).
    pub size: f64,
    /// The gap between the shape and its reflection, in points.
    #[serde(skip_serializing_if = "is_zero")]
    pub distance: f64,
    /// How blurred it is, in points.
    #[serde(skip_serializing_if = "is_zero")]
    pub blur: f64,
}

/// Light round a shape's edges (0.4.2; Publisher's Glow).
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(default)]
pub struct Glow {
    pub color: String,
    /// The scheme colour it follows (see `Scheme`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sc: Option<String>,
    pub opacity: f64,
    /// How far out it reaches, in points.
    pub size: f64,
}

impl Default for Glow {
    fn default() -> Self {
        Glow { color: "#ffc000".into(), sc: None, opacity: 0.6, size: 8.0 }
    }
}

/// The names of the kinds of bevel, in the order Publisher numbers them (from 1), as DrawingML
/// spells them.
pub const BEVELS: [&str; 12] = ["relaxedInset", "circle", "slope", "cross", "angle", "softRound", "convex", "coolSlant", "divot", "riblet", "hardEdge", "artDeco"];

/// Edges cut at a slant, or rounded, as if the shape stood out of the page (0.4.2).
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(default)]
pub struct Bevel {
    /// One of `BEVELS`.
    pub kind: String,
    /// How far in from the edge it reaches, and how high it stands, in points.
    pub w: f64,
    pub h: f64,
}

impl Default for Bevel {
    fn default() -> Self {
        Bevel { kind: "circle".into(), w: 6.0, h: 6.0 }
    }
}

impl Default for Reflection {
    fn default() -> Self {
        Reflection { opacity: 0.5, size: 0.35, distance: 0.0, blur: 0.0 }
    }
}

impl Default for Shadow {
    fn default() -> Self {
        Shadow { color: "#808080".into(), sc: None, opacity: 1.0, dx: 2.0, dy: 2.0, matrix: None, origin: None, blur: 0.0 }
    }
}

#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct WordArt {
    /// Lines separated by line feeds.
    pub text: String,
    pub font: String,
    #[serde(skip_serializing_if = "is_false")]
    pub bold: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub italic: bool,
    /// Font size in points (WordArt is usually stretched to the shape, so this is a hint).
    pub size: f64,
    /// The text is stretched to fill the shape.
    #[serde(skip_serializing_if = "is_false")]
    pub stretch: bool,
    /// Letters stand on top of one another (each turned a quarter turn against the shape).
    #[serde(skip_serializing_if = "is_false")]
    pub vertical: bool,
    /// How far apart the letters are (0.4.13): a part of the font's own spacing (None = 1).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spacing: Option<f64>,
    /// How the lines share the width of the widest (0.4.13; None = centred): "left", "right",
    /// "letters" or "words" (spread out), "stretch" (the letters made wider).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub align: Option<String>,
    /// 3-D: the letters have depth.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extrude: Option<Extrude>,
}

#[cfg(test)]
mod tests {
    #[test]
    fn links_between_pages() {
        let ids = [266, 0, 296, 299];
        let go = |l: &str, from| super::linked_page(l, from, &ids);
        assert_eq!([go("page:first", 2), go("page:last", 0), go("page:next", 1), go("page:back", 1)], [Some(0), Some(3), Some(2), Some(0)]);
        // round the ends, as in Publisher's own PDFs
        assert_eq!([go("page:next", 3), go("page:back", 0)], [Some(0), Some(3)]);
        assert_eq!([go("page:296", 0), go("page:5", 0), go("page:0", 0), go("page:x", 0), go("https://a.b", 0)], [Some(2), None, None, None, None]);
        assert_eq!(super::linked_page("page:first", 0, &[]), None);
    }
}

/// The depth of 3-D WordArt as drawn on the page: the letters' sides run `dx`, `dy` points
/// (from the front face), in `color` (none: a darker shade of the fill).
#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct Extrude {
    pub dx: f64,
    pub dy: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// The scheme colour it follows (0.3.83, see `Scheme`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sc: Option<String>,
    /// Office's own 3-D settings, for drawing the depth in perspective with its lighting
    /// (none in files saved before 0.3.45: then `dx`, `dy` are drawn flat).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub view: Option<View3d>,
    /// The sides take the second colour of the shape's colour blend, not the first (0.3.99).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub alt: bool,
    /// The sides take a colour that the letters stand out from (0.4.17, 3-D letters chosen in OpenPub).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub set_off: bool,
}

/// Office 3-D (shape properties 0x280-0x2ff): depth, turn, how it is seen and lit. Distances in
/// points, angles in degrees, origin as fractions of the shape from its centre.
#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct View3d {
    pub depth: f64,
    pub rot_x: f64,
    pub rot_y: f64,
    pub parallel: bool,
    pub skew_angle: f64,
    pub skew_amount: f64,
    /// viewpoint from the origin
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub ox: f64,
    pub oy: f64,
    pub ambient: f64,
    /// key and fill lights: x, y, z (direction) and intensity
    pub key: [f64; 4],
    pub fill: [f64; 4],
    pub light_face: bool,
    pub metallic: bool,
    /// only the edges are drawn (0.3.99)
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub wire: bool,
}

fn is_le_one(v: &u8) -> bool {
    *v <= 1
}

fn is_zero(v: &f64) -> bool {
    *v == 0.0
}
fn is_false(v: &bool) -> bool {
    !*v
}

#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct Path {
    pub d: String,
    /// left, top, right, bottom of the coordinate space the path is drawn in
    pub geo: [f64; 4],
    /// The pieces `d` is made of, each filled and outlined in its own way, and where words go in
    /// it (left, top, right, bottom). Only on its way to a Word file: never saved (0.4.13).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub parts: Vec<PathPart>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<[f64; 4]>,
}

/// One piece of an outline (see `Path::parts`). `shade`: how much darker (below 0) or lighter.
#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct PathPart {
    pub d: String,
    pub fill: bool,
    pub stroke: bool,
    pub shade: f64,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(default)]
pub struct Fill {
    pub color: String,
    /// The scheme colour it follows (0.3.83, see `Scheme`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sc: Option<String>,
    pub opacity: f64,
    /// Second colour and angle for gradients.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color2: Option<String>,
    #[serde(skip_serializing_if = "is_zero")]
    pub angle: f64,
    /// Picture used as the fill.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<usize>,
    /// The picture is a texture, repeated from the shape's top left: the size of one tile in
    /// points (None: one picture, stretched over the shape).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tile: Option<[f64; 2]>,
    /// The parts of the picture cut off so that it fills the shape without being squashed: left,
    /// top, right, bottom, as in `Shape::crop` (0.4.5). Not with `tile`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crop: Option<[f64; 4]>,
    /// Behind a page: the part of `crop` that the user had cut off the picture before it was cut to the
    /// page as well, so that a page of another size is cut from that again (0.4.10).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub own: Option<[f64; 4]>,
    /// A two-colour pattern: 8 × 8 dots, row by row from the top, as 16 hex digits; a set bit is
    /// drawn in `color`, a clear one in `back`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pattern: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub back: Option<String>,
    /// A gradient of more than two colours: (colour, position 0-1) from the start; `color` and
    /// `color2` hold the first and last for programs that draw two.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub stops: Vec<(String, f64)>,
    /// The gradient runs out from the middle (`color` at the edges, `color2` in the middle).
    #[serde(skip_serializing_if = "is_false")]
    pub radial: bool,
    /// How the colours run into each other (0.4.2). None: evenly, along a line half the shape
    /// long each way from its middle (OpenPub's own until then). "even": evenly, from corner to
    /// corner. "soft": as Publisher does it, slowly at both ends and mixed as light is.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blend: Option<String>,
    /// With `radial`: the box in the shape (left, top, right, bottom, 0-1) the colours run out
    /// from, in boxes; or, `shaped`, in the shape's own outline.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rect: Option<[f64; 4]>,
    #[serde(skip_serializing_if = "is_false")]
    pub shaped: bool,
    /// The fill stays as it is on the page when its shape is turned or flipped, and lies over the
    /// box round the turned shape, a little past it (0.4.22): what Publisher does. OpenPub's own
    /// fills turn with their shape.
    #[serde(skip_serializing_if = "is_false")]
    pub upright: bool,
}

/// How far a "soft" blend has got (0-1) at `t` of the way: a bell curve's sum, quick in the middle
/// (measured on Publisher's drawing of tools/makeprobe33.vbs).
pub fn blend_ease(t: f64) -> f64 {
    // the error function (Abramowitz and Stegun 7.1.26: right to 0.00000015)
    fn erf(x: f64) -> f64 {
        let k = 1.0 / (1.0 + 0.3275911 * x.abs());
        let y = 1.0 - ((((1.061405429 * k - 1.453152027) * k + 1.421413741) * k - 0.284496736) * k + 0.254829592) * k * (-x * x).exp();
        if x < 0.0 { -y } else { y }
    }
    let phi = |x: f64| 0.5 * (1.0 + erf(x / std::f64::consts::SQRT_2));
    (phi((t - 0.5) / 0.25) - phi(-2.0)) / (phi(2.0) - phi(-2.0))
}

/// Two colours ("#rrggbb") mixed as light is, `k` (0-1) of the second.
pub fn mix_light(a: &str, b: &str, k: f64) -> Option<String> {
    let rgb = |c: &str| -> Option<[f64; 3]> {
        let h = c.strip_prefix('#').filter(|h| h.len() == 6 && h.is_ascii())?;
        let mut o = [0.0; 3];
        for (i, v) in o.iter_mut().enumerate() {
            let s = u8::from_str_radix(&h[i * 2..i * 2 + 2], 16).ok()? as f64 / 255.0;
            *v = if s <= 0.04045 { s / 12.92 } else { ((s + 0.055) / 1.055).powf(2.4) };
        }
        Some(o)
    };
    let (a, b) = (rgb(a)?, rgb(b)?);
    let mut out = String::from("#");
    for i in 0..3 {
        let l = a[i] + (b[i] - a[i]) * k;
        let s = if l <= 0.0031308 { l * 12.92 } else { 1.055 * l.powf(1.0 / 2.4) - 0.055 };
        out.push_str(&format!("{:02x}", (s * 255.0).round().clamp(0.0, 255.0) as u8));
    }
    Some(out)
}

impl Default for Fill {
    fn default() -> Self {
        Fill { color: "#ffffff".into(), sc: None, opacity: 1.0, color2: None, angle: 0.0, image: None, tile: None, crop: None, upright: false, own: None, pattern: None, back: None, stops: Vec::new(), radial: false, blend: None, rect: None, shaped: false }
    }
}

/// The colour a pattern looks like from a distance (for programs that can't draw it).
pub fn pattern_blend(f: &Fill) -> Option<String> {
    let bits = u64::from_str_radix(f.pattern.as_deref()?, 16).ok()?;
    let on = bits.count_ones() as f64 / 64.0;
    let rgb = |c: &str| -> Option<[f64; 3]> {
        let c = c.strip_prefix('#')?;
        if c.len() != 6 {
            return None;
        }
        Some([0, 2, 4].map(|i| u8::from_str_radix(&c[i..i + 2], 16).unwrap_or(0) as f64))
    };
    let (a, b) = (rgb(&f.color)?, rgb(f.back.as_deref().unwrap_or("#ffffff"))?);
    let m = [0, 1, 2].map(|i| (a[i] * on + b[i] * (1.0 - on)).round() as u8);
    Some(format!("#{:02x}{:02x}{:02x}", m[0], m[1], m[2]))
}

/// A picture border: eight pictures (top-left corner, top, top-right corner, right,
/// bottom-right corner, bottom, bottom-left corner, left) drawn `size` points square and
/// repeated along the edges.
#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct BorderArt {
    pub tiles: Vec<usize>,
    pub size: f64,
    /// How long each tile is along its edge, in sizes (0.4.2; empty: they are square).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub long: Vec<f64>,
    /// Which of OpenPub's own designs it is, "stars" or "stars|#1e88e5" (0.4.13), so that it can
    /// be given another colour later. The pictures themselves are in `tiles`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub design: Option<String>,
}

impl BorderArt {
    /// How many tiles fit along an edge `w` long between its corners, and how long each comes out.
    pub fn along(&self, tile: usize, w: f64, size: f64) -> (usize, f64) {
        let long = self.long.get(tile).copied().filter(|v| v.is_finite()).unwrap_or(1.0).clamp(0.1, 20.0);
        let n = (((w - 2.0 * size) / (size * long)).round().max(0.0) as usize).min(400);
        (n, (w - 2.0 * size) / n.max(1) as f64)
    }
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(default)]
pub struct Line {
    pub color: String,
    /// The scheme colour it follows (0.3.83, see `Scheme`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sc: Option<String>,
    pub width: f64,
    /// 0 solid, otherwise an Office dash style number
    #[serde(skip_serializing_if = "is_zero_u32")]
    pub dash: u32,
    #[serde(skip_serializing_if = "is_zero_u32")]
    pub start_arrow: u32,
    #[serde(skip_serializing_if = "is_zero_u32")]
    pub end_arrow: u32,
    /// Arrowhead sizes: 0 narrow/short, 1 medium, 2 wide/long.
    #[serde(skip_serializing_if = "is_one")]
    pub start_arrow_w: u32,
    #[serde(skip_serializing_if = "is_one")]
    pub start_arrow_l: u32,
    #[serde(skip_serializing_if = "is_one")]
    pub end_arrow_w: u32,
    #[serde(skip_serializing_if = "is_one")]
    pub end_arrow_l: u32,
    /// The outline is drawn inside the shape's edge (otherwise centred on it).
    #[serde(skip_serializing_if = "is_false")]
    pub inset: bool,
    /// 0 single, 1 double, 2 thick-thin, 3 thin-thick, 4 triple.
    #[serde(skip_serializing_if = "is_zero_u32")]
    pub compound: u32,
    /// Round line ends (a dotted line's dots are round).
    #[serde(skip_serializing_if = "is_false")]
    pub round: bool,
}

impl Default for Line {
    fn default() -> Self {
        Line { color: "#000000".into(), sc: None, width: 0.75, dash: 0, start_arrow: 0, end_arrow: 0, start_arrow_w: 1, start_arrow_l: 1, end_arrow_w: 1, end_arrow_l: 1, inset: false, compound: 0, round: false }
    }
}

fn is_one(v: &u32) -> bool {
    *v == 1
}

fn is_zero_u32(v: &u32) -> bool {
    *v == 0
}

/// See `Shape::recolor`.
#[derive(Serialize, Deserialize, Default, Debug, Clone, PartialEq)]
#[serde(default)]
pub struct Recolor {
    pub color: String,
    /// The scheme colour it follows, if any (as `Line::sc`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sc: Option<String>,
}

#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct TextBody {
    /// left, top, right, bottom
    pub margins: [f64; 4],
    /// "top", "middle", "bottom"
    pub valign: String,
    pub columns: u32,
    pub column_gap: f64,
    /// Rotation of the text inside its frame in degrees (0, 90, 270).
    #[serde(skip_serializing_if = "is_zero")]
    pub rotate: f64,
    /// How the box and its text keep fitting each other as they change (0.3.80): "grow" (the
    /// box is as tall as its text), "shrink" (text that doesn't fit is made smaller) or "best"
    /// (the text is as large as fits). The box and the sizes are stored as they are now.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fit: Option<String>,
    /// Hyphenation switched off for this text (0.3.89; all the boxes of a linked story have it).
    #[serde(skip_serializing_if = "is_false")]
    pub no_hyphen: bool,
    pub paras: Vec<Para>,
    /// The text as laid out on the page: set by the page for an export that must look the same,
    /// never saved.
    #[serde(skip_serializing)]
    pub exact: Option<ExactText>,
    /// Id of the text story (linked frames share one).
    pub story: u32,
    /// Position of this frame in a chain of linked frames (0 = first). Only the first frame of a
    /// chain holds the story's paragraphs; the text flows on into the others in order.
    #[serde(skip_serializing_if = "is_zero_u32")]
    pub chain: u32,
    /// "(Continued on page 2)" on this frame's last line, and "(Continued from page 1)" on its
    /// first, when the text carries on in another frame (0.3.79). The `page` field in them is
    /// the other frame's page.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub continued_on: Option<Box<Para>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub continued_from: Option<Box<Para>>,
    /// Rectangles (left, top, right, bottom, relative to the frame) of other shapes the text
    /// has to flow around.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub wrap: Vec<[f64; 4]>,
    /// The shapes (by `seq`) Publisher found in this frame's way when the file was saved; only
    /// these (and shapes added in OpenPub) can push its text. None = any shape can.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wrap_with: Option<Vec<u32>>,
    /// The shape (by `seq`) each `wrap` rectangle belongs to.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub wrap_seq: Vec<u32>,
}

/// A picture standing in for a shape: which of the document's pictures, and the box it covers
/// on the page (in points; it may be larger than the shape - a shadow, the depth of 3-D letters).
#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct AsPicture {
    pub image: usize,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    /// What it shows, for a screen reader (a WordArt's words).
    pub words: String,
}

/// The lines of a text frame as OpenPub laid them out on the page, measured by the page for
/// the Word export that has to look the same (`docx.rs` exact text). Never saved.
#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct ExactText {
    /// The looks the pieces are drawn in (a run without its text).
    pub styles: Vec<Run>,
    pub lines: Vec<VisLine>,
    /// Where the objects that sit in the lines (tables, pictures, text boxes) are drawn.
    pub objects: Vec<VisObject>,
}

/// An object that sits in a line of text, as laid out: run `r` of paragraph `p`, and its box
/// in points from the top left of the frame it is in.
#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct VisObject {
    pub p: usize,
    pub r: usize,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// One line of text as laid out.
#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct VisLine {
    /// The baseline, in points below the top of the shape's frame.
    pub y: f64,
    /// Which column of the frame the line is in (the lines of a column follow each other down).
    pub col: u32,
    pub pieces: Vec<VisPiece>,
}

/// A stretch of a line in one look.
#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct VisPiece {
    /// Which of `ExactText::styles`.
    pub s: usize,
    /// The text as drawn (a hyphen included where the line was broken at one).
    pub t: String,
    /// Where it starts, in points from the left of the shape's frame, and how wide it is.
    pub x: f64,
    pub w: f64,
}

#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct Para {
    /// The paragraph's style (0.3.65): one of `Document::styles` by name. The look itself is
    /// on the paragraph's runs as always; the name says which text follows when the style is
    /// changed, and makes headings real headings in a Word document.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
    /// "left", "center", "right", "justify"
    pub align: String,
    pub left: f64,
    pub right: f64,
    pub first: f64,
    pub before: f64,
    pub after: f64,
    /// Line spacing: multiple of single spacing ("sp") unless `spacing_exact`.
    pub spacing: f64,
    #[serde(skip_serializing_if = "is_false")]
    pub spacing_exact: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bullet: Option<Bullet>,
    /// The paragraph's first letters drawn large, over several lines (0.3.79).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drop: Option<DropCap>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub tabs: Vec<Tab>,
    pub runs: Vec<Run>,
}

/// A drop cap: the first `letters` letters, `lines` lines tall, standing `up` lines above the
/// first line of the words. What isn't given is as in the words. (Measured with
/// tools/makeprobe19.vbs and makeprobe20.vbs; drawn in web/render.js `dropCap`.)
#[derive(Serialize, Deserialize, Default, Debug, Clone, PartialEq)]
#[serde(default)]
pub struct DropCap {
    pub lines: u32,
    #[serde(skip_serializing_if = "is_zero_u32")]
    pub up: u32,
    pub letters: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bold: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub italic: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// The scheme colour it follows (0.3.83, see `Scheme`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sc: Option<String>,
    /// Beside its words when they are centred or right-aligned (0.4.21; chosen in OpenPub).
    /// Without it, at the edge of the box, where Publisher has it.
    #[serde(skip_serializing_if = "is_false")]
    pub near: bool,
}

#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct Tab {
    pub pos: f64,
    /// "left", "center", "right", "decimal"
    pub align: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub leader: Option<char>,
}

#[derive(Serialize, Deserialize, Default, Debug, Clone, PartialEq)]
#[serde(default)]
pub struct Bullet {
    /// The bullet character, or empty for numbered lists.
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font: Option<String>,
    /// For numbered lists, the number format (None for bullets):
    /// 0 "1."  1 "1)"  2 "a."  3 "a)"  4 "A."  5 "A)"  6 "i."  7 "I."  8 "(1)"  9 "1"
    /// 13 "1st."  14 "One."  15 "First."
    /// Consecutive numbered paragraphs with the same format count up.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub number: Option<u32>,
    /// First number of a numbered list (default 1).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start: Option<u32>,
    /// Overrides the punctuation of `number`: ".", ")", "()" (around), ":" or "" (none).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub separator: Option<String>,
    /// The size of the bullet character in points, where it isn't that of the words (0.4.15).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<f64>,
}

#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct Run {
    pub text: String,
    pub font: String,
    pub size: f64,
    #[serde(skip_serializing_if = "is_false")]
    pub bold: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub italic: bool,
    #[serde(skip_serializing_if = "is_false")]
    pub underline: bool,
    pub color: String,
    /// The scheme colour it follows (0.3.83, see `Scheme`)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sc: Option<String>,
    /// 1 superscript, 2 subscript
    #[serde(skip_serializing_if = "is_zero_u8")]
    pub script: u8,
    #[serde(skip_serializing_if = "is_false")]
    pub strike: bool,
    /// Text effect: 1 outline (hollow letters), 2 emboss, 3 engrave, 4 a soft shadow (0.4.3:
    /// OpenPub's own; the plain shadow Publisher can give words it never draws itself)
    #[serde(skip_serializing_if = "is_zero_u8")]
    pub effect: u8,
    /// 1 small capitals, 2 all capitals
    #[serde(skip_serializing_if = "is_zero_u8")]
    pub caps: u8,
    /// Character spacing as a factor of each character's width (Publisher's "tracking":
    /// 0.875 = tight, 1.25 = very loose); 0 = normal.
    #[serde(skip_serializing_if = "is_zero")]
    pub tracking: f64,
    /// The smallest size, in points, whose pairs of letters are kerned ("AV" moved together); 0:
    /// 14, as in Publisher (its "Automatic pair kerning", 0.3.89).
    #[serde(skip_serializing_if = "is_zero")]
    pub kern_from: f64,
    /// Extra space after each character, in points (Publisher's "kerning": expand or condense).
    #[serde(skip_serializing_if = "is_zero")]
    pub kerning: f64,
    /// Width of the characters as a factor (Publisher's "scaling": 0.5 = half as wide); 0 = normal.
    #[serde(skip_serializing_if = "is_zero")]
    pub scale: f64,
    /// "page" for a page number, "date:<pattern>" for a date or time that updates (0.3.74, see
    /// dates.rs). The run's text is then "#": one character, as it is for the cursor.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field: Option<String>,
    /// The text's language as a Windows language number (2057 English (UK), 1106 Welsh);
    /// 0 = not stored.
    #[serde(skip_serializing_if = "is_zero_u32")]
    pub lang: u32,
    /// Highlighting behind the text, "#rrggbb" (0.3.51).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub highlight: Option<String>,
    /// A web or e-mail address the text links to (0.3.51) - or, read from a Publisher file,
    /// "page:<id>": another page of the publication (`Page::id`, 0.3.64); since 0.3.96 also the
    /// first, last, next or previous one (`linked_page`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link: Option<String>,
    /// The kind of underline, where it isn't a single line (0.3.57; only used while
    /// `underline` is set). Word's names: "words", "double", "thick", "dotted", "dottedHeavy",
    /// "dash", "dashedHeavy", "dashLong", "dashLongHeavy", "dotDash", "dashDotHeavy",
    /// "dotDotDash", "dashDotDotHeavy", "wave", "wavyHeavy", "wavyDouble".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub underline_style: Option<String>,
    /// Which of the font's letter shapes to use, where not the usual ones: names from `LETTERS`
    /// with commas between them, in that order (0.4.3; read with `letters_of`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub letters: Option<String>,
    /// Small text above the words, such as how to say them (0.4.3: Publisher's phonetic guide).
    /// Runs one after the other with the same guide share it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub guide: Option<Guide>,
    /// A shape (table, picture, ...) that sits in the line like a character.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub object: Option<Box<Shape>>,
    /// Number of the inline object this run stands for (resolved into `object`).
    #[serde(skip)]
    pub inline: Option<u32>,
}

/// The letter shapes a run can ask for (`Run::letters`), by the names fonts have for them, with a
/// minus for what is on unless switched off: joined letters (liga) and shapes that depend on the
/// letters beside them (calt); more joined letters (dlig) and old ones (hlig); numbers all the same
/// height (lnum) or not (onum), each as wide as it needs (pnum) or all the same (tnum);
/// swashes, other shapes, and the font's sets of shapes.
pub const LETTERS: [&str; 30] = [
    "-liga", "dlig", "hlig", "-calt", "lnum", "onum", "pnum", "tnum", "swsh", "salt", "ss01", "ss02", "ss03", "ss04", "ss05", "ss06", "ss07", "ss08", "ss09", "ss10", "ss11", "ss12",
    "ss13", "ss14", "ss15", "ss16", "ss17", "ss18", "ss19", "ss20",
];

/// The names in a run's `letters` that are known ones.
pub fn letters_of(letters: Option<&str>) -> Vec<&'static str> {
    let Some(s) = letters else { return Vec::new() };
    LETTERS.into_iter().filter(|t| s.split(',').any(|x| x == *t)).collect()
}

/// Small text above words (`Run::guide`).
#[derive(Serialize, Deserialize, Default, Debug, Clone, PartialEq)]
#[serde(default)]
pub struct Guide {
    pub text: String,
    pub font: String,
    pub size: f64,
    /// How far above the words, in points: from their baseline plus their size to its baseline.
    #[serde(skip_serializing_if = "is_zero")]
    pub raise: f64,
    /// 0 centred, 1 and 2 letters spread over the words (2: with half a gap at each end), 4 left,
    /// 5 right (Publisher's numbers; its 3 is centred as well)
    #[serde(skip_serializing_if = "is_zero_u8")]
    pub align: u8,
    /// Its colour, where not the words' own
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

fn is_zero_u8(v: &u8) -> bool {
    *v == 0
}

#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct Table {
    pub cols: Vec<f64>,
    pub rows: Vec<f64>,
    pub cells: Vec<Cell>,
    /// Hyphenation switched off for the text in it (0.3.89).
    #[serde(skip_serializing_if = "is_false")]
    pub no_hyphen: bool,
    /// The heights of the rows as laid out on the page (they grow with their text): set by the
    /// page for an export that must look the same, never saved.
    #[serde(skip_serializing)]
    pub exact_rows: Option<Vec<f64>>,
}

#[derive(Serialize, Deserialize, Default, Debug, Clone)]
#[serde(default)]
pub struct Cell {
    /// First/last row and column covered (0-based, inclusive).
    pub r0: u32,
    pub r1: u32,
    pub c0: u32,
    pub c1: u32,
    pub margins: [f64; 4],
    pub valign: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill: Option<Fill>,
    /// left, top, right, bottom
    pub borders: [Option<Line>; 4],
    /// A line across the cell from its top left corner to its bottom right one - or, going up,
    /// from the bottom left to the top right (0.4.1).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diagonal: Option<Line>,
    #[serde(skip_serializing_if = "is_false")]
    pub diagonal_up: bool,
    /// The words turned on their side (0.4.20), as `TextBody::rotate`: 90 (the lines run down the
    /// cell, the first one at its right: Publisher's only turn) or 270 (they run up it).
    /// The margins stay with the cell's sides; `valign` "top" is where the first line is.
    #[serde(skip_serializing_if = "is_zero")]
    pub rotate: f64,
    pub paras: Vec<Para>,
    /// The cell's text as laid out on the page, measured from the cell's top left corner (see
    /// `TextBody::exact`). Never saved.
    #[serde(skip_serializing)]
    pub exact: Option<ExactText>,
}
