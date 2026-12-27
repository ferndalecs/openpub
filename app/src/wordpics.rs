//! A Word document whose pages are pictures of the publication's pages (File > Export > Word
//! document, pages as pictures).
//!
//! Word lays text out itself, so a document of real text boxes can never look quite like the
//! page; Google Docs, Word on a phone and Word for the web draw floating text boxes differently
//! again. A picture of each page looks the same everywhere. Each picture sits in a paragraph of
//! its own, in the line of text (the kind of picture every program places the same way), on a
//! page of the publication's size with no margins - a hair smaller than the page, so that the
//! paragraph always fits and no empty pages appear between them. The words of the page are
//! kept as the picture's description, for screen readers and for searching.
//!
//! The pictures arrive from the page one at a time and go straight into the file.

use std::io::Write as _;
use std::path::{Path, PathBuf};

const NS_W: &str = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const NS_R: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS_WP: &str = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
const NS_A: &str = "http://schemas.openxmlformats.org/drawingml/2006/main";
const NS_PIC: &str = "http://schemas.openxmlformats.org/drawingml/2006/picture";

/// The longest side Word allows a page (22 inches), in points.
const WORD_MAX: f64 = 1584.0;
/// The most a page's words are kept as its picture's description.
const MAX_WORDS: usize = 4000;

pub struct WordPics {
    zip: zip::ZipWriter<std::fs::File>,
    tmp: PathBuf,
    target: PathBuf,
    /// The page size in points (made smaller, in proportion, when Word couldn't have a page that big).
    width: f64,
    height: f64,
    /// For each page so far: its picture's file type and its words.
    pages: Vec<(&'static str, String)>,
}

fn esc(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => o.push_str("&amp;"),
            '<' => o.push_str("&lt;"),
            '>' => o.push_str("&gt;"),
            '"' => o.push_str("&quot;"),
            '\n' | '\r' | '\t' => o.push(' '),
            c if c.is_control() || c == '\u{fffe}' || c == '\u{ffff}' => {}
            c => o.push(c),
        }
    }
    o
}

/// "png" or "jpg" for a picture's bytes (nothing else is taken).
pub fn picture_type(data: &[u8]) -> Option<&'static str> {
    if data.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) {
        Some("png")
    } else if data.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("jpg")
    } else {
        None
    }
}

impl WordPics {
    /// Starts the document (in a temporary file next to `target`).
    pub fn begin(target: &Path, width: f64, height: f64) -> Result<WordPics, String> {
        let (width, height) = (width.clamp(36.0, 14400.0), height.clamp(36.0, 14400.0));
        let k = (WORD_MAX / width.max(height)).min(1.0);
        let (tmp, file) = openpub_core::export::create_temp(target, &mut std::fs::OpenOptions::new()).map_err(|e| e.to_string())?;
        Ok(WordPics { zip: zip::ZipWriter::new(file), tmp, target: target.to_path_buf(), width: width * k, height: height * k, pages: Vec::new() })
    }

    /// Adds the next page: its picture (PNG or JPEG) and its words.
    pub fn add(&mut self, data: &[u8], words: &str) -> Result<(), String> {
        let ext = picture_type(data).ok_or("not a picture of a page")?;
        // (pictures are compressed already)
        let stored = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        self.zip.start_file(format!("word/media/page{}.{ext}", self.pages.len() + 1), stored).map_err(|e| e.to_string())?;
        self.zip.write_all(data).map_err(|e| e.to_string())?;
        let words: String = words.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(MAX_WORDS).collect();
        self.pages.push((ext, words));
        Ok(())
    }

    /// Gives up: the temporary file is removed.
    pub fn abandon(self) {
        let tmp = self.tmp.clone();
        drop(self.zip);
        let _ = std::fs::remove_file(tmp);
    }

    /// Writes the rest of the document and puts it in its place.
    pub fn finish(mut self) -> Result<PathBuf, String> {
        let written = (|| -> Result<(), String> {
            let deflate = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
            let emu = |pt: f64| (pt * 12700.0).round() as i64;
            let tw = |pt: f64| (pt * 20.0).round() as i64;
            // a point shorter than the page (and as much narrower as keeps its proportions)
            let h = (self.height - 1.0).max(1.0);
            let w = self.width * h / self.height;
            let n = self.pages.len();
            let mut body = String::new();
            for (i, (_, words)) in self.pages.iter().enumerate() {
                let p = i + 1;
                let descr = if words.is_empty() { format!("Page {p} of {n}") } else { format!("Page {p} of {n}: {}", esc(words)) };
                body.push_str(&format!(
                    "<w:p><w:pPr><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/><w:jc w:val=\"center\"/><w:rPr><w:sz w:val=\"2\"/><w:szCs w:val=\"2\"/></w:rPr></w:pPr><w:r><w:rPr><w:sz w:val=\"2\"/><w:szCs w:val=\"2\"/></w:rPr><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\"><wp:extent cx=\"{cx}\" cy=\"{cy}\"/><wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/><wp:docPr id=\"{p}\" name=\"Page {p}\" descr=\"{descr}\"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a=\"{NS_A}\" noChangeAspect=\"1\"/></wp:cNvGraphicFramePr><a:graphic xmlns:a=\"{NS_A}\"><a:graphicData uri=\"{NS_PIC}\"><pic:pic xmlns:pic=\"{NS_PIC}\"><pic:nvPicPr><pic:cNvPr id=\"{p}\" name=\"page{p}\"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed=\"rIdPage{p}\"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/><a:ext cx=\"{cx}\" cy=\"{cy}\"/></a:xfrm><a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>",
                    cx = emu(w),
                    cy = emu(h),
                ));
            }
            let document = format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:document xmlns:w=\"{NS_W}\" xmlns:r=\"{NS_R}\" xmlns:wp=\"{NS_WP}\"><w:body>{body}<w:sectPr><w:pgSz w:w=\"{}\" w:h=\"{}\"{}/><w:pgMar w:top=\"0\" w:right=\"0\" w:bottom=\"0\" w:left=\"0\" w:header=\"0\" w:footer=\"0\" w:gutter=\"0\"/></w:sectPr></w:body></w:document>",
                tw(self.width),
                tw(self.height),
                if self.width > self.height { " w:orient=\"landscape\"" } else { "" }
            );
            let mut rels = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">");
            for (i, (ext, _)) in self.pages.iter().enumerate() {
                rels.push_str(&format!(
                    "<Relationship Id=\"rIdPage{0}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"media/page{0}.{ext}\"/>",
                    i + 1
                ));
            }
            rels.push_str("<Relationship Id=\"rIdStyles\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>");
            let types = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Default Extension=\"png\" ContentType=\"image/png\"/><Default Extension=\"jpg\" ContentType=\"image/jpeg\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/><Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/></Types>";
            let root = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>";
            let styles = format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<w:styles xmlns:w=\"{NS_W}\"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii=\"Calibri\" w:hAnsi=\"Calibri\"/><w:sz w:val=\"2\"/><w:lang w:val=\"en-GB\"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:before=\"0\" w:after=\"0\" w:line=\"240\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/></w:style></w:styles>"
            );
            for (name, data) in [("[Content_Types].xml", types), ("_rels/.rels", root), ("word/document.xml", document.as_str()), ("word/_rels/document.xml.rels", rels.as_str()), ("word/styles.xml", styles.as_str())] {
                self.zip.start_file(name, deflate).map_err(|e| e.to_string())?;
                self.zip.write_all(data.as_bytes()).map_err(|e| e.to_string())?;
            }
            Ok(())
        })();
        let (tmp, target) = (self.tmp.clone(), self.target.clone());
        let done = written.and_then(|()| self.zip.finish().map_err(|e| e.to_string())).and_then(|f| f.sync_all().map_err(|e| e.to_string()));
        match done.and_then(|()| std::fs::rename(&tmp, &target).map_err(|e| e.to_string())) {
            Ok(()) => Ok(target),
            Err(e) => {
                let _ = std::fs::remove_file(&tmp);
                Err(e)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read as _;

    const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3];
    const JPG: &[u8] = &[0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];

    #[test]
    fn a_document_of_page_pictures() {
        let dir = std::env::temp_dir().join(format!("opub-wordpics-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let target = dir.join("poster.docx");
        // A2 upright (1191 x 1684 pt): taller than Word's largest page, so made smaller in proportion
        let mut w = WordPics::begin(&target, 1190.55, 1683.78).unwrap();
        w.add(PNG, "Sports  day\n\"Friday\" <2pm> & all welcome").unwrap();
        // A second window abandoning an export to the same name must leave ours alone.
        let second = WordPics::begin(&target, 595.0, 842.0).unwrap();
        assert_ne!(second.tmp, w.tmp);
        second.abandon();
        w.add(JPG, "").unwrap();
        assert!(w.add(b"GIF89a....", "x").is_err());
        assert!(!target.exists());
        let out = w.finish().unwrap();
        assert_eq!(out, target);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);

        let mut zip = zip::ZipArchive::new(std::fs::File::open(&target).unwrap()).unwrap();
        let mut names: Vec<String> = zip.file_names().map(|n| n.unwrap().to_string()).collect();
        names.sort();
        assert_eq!(names, ["[Content_Types].xml", "_rels/.rels", "word/_rels/document.xml.rels", "word/document.xml", "word/media/page1.png", "word/media/page2.jpg", "word/styles.xml"]);
        let mut text = |name: &str| {
            let mut s = String::new();
            zip.by_name(name).unwrap().read_to_string(&mut s).unwrap();
            s
        };
        let doc = text("word/document.xml");
        assert_eq!(doc.matches("<w:p>").count(), 2);
        assert!(doc.contains("descr=\"Page 1 of 2: Sports day &quot;Friday&quot; &lt;2pm&gt; &amp; all welcome\""));
        assert!(doc.contains("descr=\"Page 2 of 2\""));
        // the page: 22 inches tall (31680 twentieths of a point), and as wide as keeps A2's proportions
        assert!(doc.contains("<w:pgSz w:w=\"22400\" w:h=\"31680\"/>"), "{}", &doc[doc.len() - 300..]);
        // the picture: a point shorter than the page
        let wide = 1190.55_f64 * (1584.0 / 1683.78);
        assert!(doc.contains(&format!("<wp:extent cx=\"{}\" cy=\"{}\"/>", ((wide * 1583.0 / 1584.0) * 12700.0).round() as i64, 1583 * 12700)), "{}", &doc[..900]);
        let rels = text("word/_rels/document.xml.rels");
        assert!(rels.contains("Target=\"media/page1.png\"") && rels.contains("Target=\"media/page2.jpg\""));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn giving_up_leaves_nothing_behind() {
        let dir = std::env::temp_dir().join(format!("opub-wordpics-x-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let target = dir.join("x.docx");
        let mut w = WordPics::begin(&target, 595.0, 842.0).unwrap();
        w.add(PNG, "words").unwrap();
        w.abandon();
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
        std::fs::remove_dir_all(&dir).ok();
    }
}
