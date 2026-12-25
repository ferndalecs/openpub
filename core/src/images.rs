//! Pictures added to a document: checks the format and reports the size.

use crate::model::Image;

/// A WebP picture turned as its camera said (a JPEG keeps that mark itself; what this becomes doesn't).
fn upright_webp(bytes: &[u8]) -> image::ImageResult<image::DynamicImage> {
    use image::ImageDecoder;
    let mut decoder = image::ImageReader::with_format(std::io::Cursor::new(bytes), image::ImageFormat::WebP).into_decoder()?;
    let turn = decoder.orientation().unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut img = image::DynamicImage::from_decoder(decoder)?;
    img.apply_orientation(turn);
    Ok(img)
}

/// Turns the bytes of a picture file into an [`Image`] a browser can show (PNG, JPEG or GIF;
/// other formats are converted to PNG), with its size in pixels.
pub fn prepare(bytes: Vec<u8>) -> Result<(Image, u32, u32), String> {
    let format = image::guess_format(&bytes).map_err(|_| "This file isn't a picture format OpenPub can read.".to_string())?;
    use image::GenericImageView;
    let img = if format == image::ImageFormat::WebP { upright_webp(&bytes) } else { image::load_from_memory(&bytes) }.map_err(|e| format!("The picture couldn't be read: {e}"))?;
    let (w, h) = (img.width(), img.height());
    let (mime, bytes) = match format {
        image::ImageFormat::Png => ("image/png", bytes),
        image::ImageFormat::Jpeg => ("image/jpeg", bytes),
        image::ImageFormat::Gif => ("image/gif", bytes),
        // (a photograph from the web, 0.4.10: as a PNG it would be many times the size)
        image::ImageFormat::WebP if img.pixels().all(|(_, _, p)| p.0[3] == 255) => {
            let mut jpg = Vec::new();
            image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpg, 92).encode_image(&img.to_rgb8()).map_err(|e| e.to_string())?;
            ("image/jpeg", jpg)
        }
        _ => {
            let mut png = Vec::new();
            img.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).map_err(|e| e.to_string())?;
            ("image/png", png)
        }
    };
    // a picture added in OpenPub is shown upright, the way the browser turns it
    let (w, h) = if jpeg_orientation(&bytes) >= 5 { (h, w) } else { (w, h) };
    Ok((Image { mime: mime.into(), bytes, orientation: 1 }, w, h))
}

/// The EXIF orientation tag of a JPEG (1 when there is none).
/// A picture of black squares on nothing (see-through) as a PNG: `dark` says, row by row, which of its `side` x `side`
/// squares are black; each square is `scale` pixels, with `margin` empty squares all round.
pub fn squares_png(side: usize, dark: &[bool], scale: u32, margin: u32) -> Option<Vec<u8>> {
    if side == 0 || side > 400 || dark.len() != side * side || scale == 0 || scale > 64 || margin > 16 {
        return None;
    }
    let px = (side as u32 + 2 * margin) * scale;
    let img = image::RgbaImage::from_fn(px, px, |x, y| {
        let (cx, cy) = ((x / scale) as i64 - margin as i64, (y / scale) as i64 - margin as i64);
        let on = cx >= 0 && cy >= 0 && (cx as usize) < side && (cy as usize) < side && dark[cy as usize * side + cx as usize];
        image::Rgba(if on { [0u8, 0, 0, 255] } else { [255u8, 255, 255, 0] })
    });
    let mut png = Vec::new();
    image::DynamicImage::ImageRgba8(img).write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png).ok()?;
    Some(png)
}

pub fn jpeg_orientation(b: &[u8]) -> u8 {
    if b.len() < 4 || b[0] != 0xff || b[1] != 0xd8 {
        return 1;
    }
    let mut o = 2;
    while o + 4 <= b.len() && b[o] == 0xff {
        let marker = b[o + 1];
        let len = u16::from_be_bytes([b[o + 2], b[o + 3]]) as usize;
        if marker == 0xda || len < 2 {
            break; // image data starts: no more metadata
        }
        let seg = &b[o + 4..(o + 2 + len).min(b.len())];
        if marker == 0xe1 && seg.len() > 14 && &seg[..6] == b"Exif\0\0" {
            let t = &seg[6..];
            let le = &t[..2] == b"II";
            let u16_at = |i: usize| t.get(i..i + 2).map(|x| if le { u16::from_le_bytes([x[0], x[1]]) } else { u16::from_be_bytes([x[0], x[1]]) });
            let u32_at = |i: usize| t.get(i..i + 4).map(|x| if le { u32::from_le_bytes([x[0], x[1], x[2], x[3]]) } else { u32::from_be_bytes([x[0], x[1], x[2], x[3]]) });
            let Some(ifd) = u32_at(4).map(|v| v as usize) else { return 1 };
            let n = u16_at(ifd).unwrap_or(0) as usize;
            for i in 0..n.min(200) {
                let e = ifd + 2 + i * 12;
                if u16_at(e) == Some(0x0112) {
                    let v = u16_at(e + 8).unwrap_or(1);
                    return if (1..=8).contains(&v) { v as u8 } else { 1 };
                }
            }
            return 1;
        }
        o += 2 + len;
    }
    1
}

/// A smaller copy of a picture, at most `max` pixels on its longer side, for a PDF or a Word
/// document: a photo shown a few centimetres wide doesn't need its camera's 4000 pixels, and a
/// photo saved as PNG is much smaller as JPEG. Stored as JPEG for photos, PNG for drawings and
/// pictures with see-through parts; the copy has no EXIF: with `turn` its pixels are turned the
/// way the EXIF orientation says (as a browser shows it), without, they stay as stored (as
/// Publisher shows them). None when the picture will do as it is, can't be decoded, or the copy
/// wouldn't be smaller.
pub fn fit(bytes: &[u8], max: u32) -> Option<(&'static str, Vec<u8>)> {
    fit_turned(bytes, max, true)
}

/// [`fit`], choosing whether the EXIF orientation is applied to the pixels.
pub fn fit_turned(bytes: &[u8], max: u32, turn: bool) -> Option<(&'static str, Vec<u8>)> {
    if max < 16 {
        return None;
    }
    let format = image::guess_format(bytes).ok()?;
    let mut img = image::load_from_memory(bytes).ok()?;
    let shrink = img.width().max(img.height()) > max;
    // (a JPEG already the right size: as it is)
    let turned = turn && format == image::ImageFormat::Jpeg && jpeg_orientation(bytes) > 1;
    if !shrink && format == image::ImageFormat::Jpeg && !turned {
        return None;
    }
    if turn && format == image::ImageFormat::Jpeg {
        img = match jpeg_orientation(bytes) {
            2 => img.fliph(),
            3 => img.rotate180(),
            4 => img.flipv(),
            5 => img.rotate90().fliph(),
            6 => img.rotate90(),
            7 => img.rotate270().fliph(),
            8 => img.rotate270(),
            _ => img,
        };
    }
    let small = if shrink { img.resize(max, max, image::imageops::FilterType::CatmullRom) } else { img };
    let see_through = small.color().has_alpha() && small.to_rgba8().pixels().any(|p| p[3] < 255);
    // a photo: from a JPEG, or with many colours (a drawing or a screenshot has few, and stays
    // sharp as PNG)
    let photo = !see_through && (format == image::ImageFormat::Jpeg || {
        let rgb = small.to_rgb8();
        let mut seen = std::collections::HashSet::new();
        let step = ((rgb.width() as usize * rgb.height() as usize) / 20000).max(1);
        for p in rgb.pixels().step_by(step) {
            seen.insert([p[0], p[1], p[2]]);
            if seen.len() > 4000 {
                break;
            }
        }
        seen.len() > 4000
    });
    // the right size already and not a photo: as it is
    if !shrink && !photo {
        return None;
    }
    let mut out = Vec::new();
    let mime = if photo {
        let rgb = small.to_rgb8();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85).encode_image(&rgb).ok()?;
        "image/jpeg"
    } else {
        small.write_to(&mut std::io::Cursor::new(&mut out), image::ImageFormat::Png).ok()?;
        "image/png"
    };
    // (a PDF keeps a JPEG as it is, but stores a PNG's pixels compressed afresh - usually
    // larger than the PNG file: any saving on the file is a bigger one in the PDF)
    // (one that had to be turned is wanted whatever its size: Word wouldn't turn the file itself)
    (turned || out.len() < bytes.len()).then_some((mime, out))
}

/// Whether a picture has many colours, as a photo or a painting has (a drawing or a screenshot has
/// few, and stays sharp as a PNG).
fn many_colours(img: &image::DynamicImage) -> bool {
    let rgb = img.to_rgb8();
    let mut seen = std::collections::HashSet::new();
    let step = ((rgb.width() as usize * rgb.height() as usize) / 20000).max(1);
    for p in rgb.pixels().step_by(step) {
        seen.insert([p[0], p[1], p[2]]);
        if seen.len() > 4000 {
            return true;
        }
    }
    false
}

/// What is wanted of a picture that is to take less room in a publication (0.4.17).
#[derive(Debug, Clone)]
pub struct Wanted {
    /// How many pixels the whole picture needs across and down, as it is shown.
    pub w: f64,
    pub h: f64,
    /// The parts to cut away (left, top, right, bottom: parts of the picture, as it is shown).
    pub cut: [f64; 4],
    /// The quality of a JPEG, 1 to 100.
    pub quality: u8,
}

/// A picture made smaller, and the parts really cut away (to a whole pixel).
#[derive(Debug, Clone)]
pub struct Smaller {
    pub image: Image,
    pub cut: [f64; 4],
}

/// The number of colour channels a JPEG has (4: made for a printing press).
fn jpeg_channels(b: &[u8]) -> Option<u8> {
    let mut o = 2;
    while o + 9 < b.len() {
        if b[o] != 0xff {
            return None;
        }
        let m = b[o + 1];
        if m == 0xff {
            o += 1;
            continue;
        }
        if (0xc0..=0xcf).contains(&m) && ![0xc4, 0xc8, 0xcc].contains(&m) {
            return Some(b[o + 9]);
        }
        if m == 0xda {
            return None;
        }
        o += 2 + if (0xd0..=0xd8).contains(&m) || m == 1 { 0 } else { u16::from_be_bytes([b[o + 2], b[o + 3]]) as usize };
    }
    None
}

/// Whether a PNG says something about itself that a copy would lose, and that shows: that it moves, or
/// a brightness curve of its own.
fn odd_png(b: &[u8]) -> bool {
    let (mut o, mut gamma, mut known, mut says, mut wide) = (8, false, false, false, false);
    // (what red, green, blue and white are, where that is as usual)
    const USUAL: [u32; 8] = [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000];
    while o + 12 <= b.len() {
        let len = u32::from_be_bytes([b[o], b[o + 1], b[o + 2], b[o + 3]]) as usize;
        match &b[o + 4..o + 8] {
            b"acTL" | b"cICP" => return true,
            b"iCCP" | b"sRGB" => known = true,
            b"gAMA" if len == 4 => {
                says = true;
                gamma = u32::from_be_bytes([b[o + 8], b[o + 9], b[o + 10], b[o + 11]]).abs_diff(45455) > 600;
            }
            b"cHRM" if len == 32 && o + 40 <= b.len() => wide = USUAL.iter().zip(b[o + 8..o + 40].chunks(4)).any(|(u, v)| u.abs_diff(u32::from_be_bytes([v[0], v[1], v[2], v[3]])) > 1000),
            b"IDAT" => break,
            _ => {}
        }
        o = match o.checked_add(12 + len) {
            Some(n) => n,
            None => return true,
        };
    }
    (gamma || (says && wide)) && !known
}

/// A copy of a publication's picture that takes less room: no more pixels than it needs, without the
/// parts that cropping hides, a photo as a JPEG. Its colours stay as they are (its colour profile goes
/// with it) and it looks the same way up. None when it is best left alone: it is small enough, it
/// moves, it can't be read, or the copy would hardly be smaller.
pub fn shrink(img: &Image, want: &Wanted) -> Option<Smaller> {
    use image::{ImageDecoder, ImageEncoder};
    let b = &img.bytes;
    let format = image::guess_format(b).ok()?;
    match format {
        image::ImageFormat::Jpeg if jpeg_channels(b).is_some_and(|n| n == 1 || n == 3) => {}
        image::ImageFormat::Png if !odd_png(b) => {}
        image::ImageFormat::Bmp | image::ImageFormat::Tiff => {}
        image::ImageFormat::Gif => {
            use image::AnimationDecoder;
            if image::codecs::gif::GifDecoder::new(std::io::Cursor::new(b)).ok()?.into_frames().take(2).count() != 1 {
                return None;
            }
        }
        _ => return None,
    }
    if !(want.w > 0.0 && want.h > 0.0 && want.w.is_finite() && want.h.is_finite()) {
        return None;
    }
    let mut decoder = image::ImageReader::with_format(std::io::Cursor::new(b), format).into_decoder().ok()?;
    let mut profile = decoder.icc_profile().ok().flatten().filter(|p| p.len() > 128);
    // (one added in OpenPub is shown as its camera said, one from Publisher as it is stored)
    let turn = match format {
        _ if img.orientation > 1 => None,
        image::ImageFormat::Jpeg => image::metadata::Orientation::from_exif(jpeg_orientation(b)),
        image::ImageFormat::Png => decoder.orientation().ok(),
        _ => None,
    };
    let mut pic = image::DynamicImage::from_decoder(decoder).ok()?;
    if let Some(o) = turn {
        pic.apply_orientation(o);
    }
    let (w, h) = (pic.width(), pic.height());
    if w == 0 || h == 0 {
        return None;
    }
    // what is hidden, less any part of a pixel that shows
    let c = want.cut.map(|v| if v.is_finite() { v.clamp(0.0, 1.0) } else { 0.0 });
    let (x0, y0) = (((c[0] * w as f64 + 1e-6).floor() as u32).min(w - 1), ((c[1] * h as f64 + 1e-6).floor() as u32).min(h - 1));
    let (x1, y1) = ((((1.0 - c[2]) * w as f64 - 1e-6).ceil().max(0.0) as u32).clamp(x0 + 1, w), (((1.0 - c[3]) * h as f64 - 1e-6).ceil().max(0.0) as u32).clamp(y0 + 1, h));
    let cropped = (x1 - x0) as f64 * (y1 - y0) as f64 <= 0.98 * w as f64 * h as f64;
    let mut cut = [0.0; 4];
    if cropped {
        pic = pic.crop_imm(x0, y0, x1 - x0, y1 - y0);
        cut = [x0 as f64 / w as f64, y0 as f64 / h as f64, 1.0 - x1 as f64 / w as f64, 1.0 - y1 as f64 / h as f64];
    }
    let k = (want.w / w as f64).max(want.h / h as f64);
    // (nearly the right size already: the same picture made smaller twice stays as it was)
    let scaled = k < 0.87;
    let to = |v: u32| ((v as f64 * k).round() as u32).max(1);
    let gray = !pic.color().has_color();
    let clear = pic.color().has_alpha() && pic.to_rgba8().pixels().any(|p| p[3] < 255);
    let small = if !scaled {
        pic
    } else if clear {
        // (the colour of what can't be seen mustn't run into the edges of what can)
        let mut p = pic.to_rgba32f();
        for q in p.pixels_mut() {
            for i in 0..3 {
                q[i] *= q[3];
            }
        }
        let mut p = image::imageops::resize(&p, to(p.width()), to(p.height()), image::imageops::FilterType::CatmullRom);
        for q in p.pixels_mut() {
            q[3] = q[3].clamp(0.0, 1.0);
            for i in 0..3 {
                q[i] = if q[3] > 0.0 { (q[i] / q[3]).clamp(0.0, 1.0) } else { 0.0 };
            }
        }
        image::DynamicImage::ImageRgba32F(p)
    } else {
        pic.resize_exact(to(pic.width()), to(pic.height()), image::imageops::FilterType::CatmullRom)
    };
    let photo = !clear && (format == image::ImageFormat::Jpeg || many_colours(&small));
    // (a profile is for one kind of picture: grey or coloured)
    profile = profile.filter(|p| &p[16..20] == if gray { b"GRAY" } else { b"RGB " });
    // worth it: it takes clearly less room (one that is only saved afresh loses a little, so it has
    // to take much less; for the hidden parts to go it needn't be much)
    let most = if cropped { b.len() } else if scaled { b.len() / 10 * 9 } else { b.len() / 10 * 6 };
    let jpeg = |quality: u8| -> Option<Vec<u8>> {
        let mut out = Vec::new();
        let mut e = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality);
        if let Some(p) = &profile {
            e.set_icc_profile(p.clone()).ok()?;
        }
        if gray { e.encode_image(&small.to_luma8()) } else { e.encode_image(&small.to_rgb8()) }.ok()?;
        Some(out)
    };
    let (mime, out) = if photo {
        let best = want.quality.clamp(40, 100);
        let mut out = jpeg(best)?;
        // (a photo that was saved with less care would take more room than before)
        if cropped && out.len() >= most && best > 78 {
            out = jpeg(78)?;
        }
        ("image/jpeg", out)
    } else {
        let mut out = Vec::new();
        let mut e = image::codecs::png::PngEncoder::new_with_quality(&mut out, image::codecs::png::CompressionType::Default, image::codecs::png::FilterType::Adaptive);
        if let Some(p) = &profile {
            e.set_icc_profile(p.clone()).ok()?;
        }
        match (clear, gray) {
            (true, true) => small.to_luma_alpha8().write_with_encoder(e),
            (true, false) => small.to_rgba8().write_with_encoder(e),
            (false, true) => small.to_luma8().write_with_encoder(e),
            (false, false) => small.to_rgb8().write_with_encoder(e),
        }
        .ok()?;
        ("image/png", out)
    };
    (out.len() < most).then(|| Smaller { image: Image { mime: mime.into(), bytes: out, orientation: 1 }, cut })
}

/// A picture with see-through parts (a painting cut out from its background, a photo with soft
/// edges) as two files for a PDF: its colours as an opaque JPEG and its see-through parts as a
/// mask (a PNG with only transparency), at most `max` pixels on the longer side. A PDF stores a
/// see-through picture's colours without loss - a watercolour 1600 pixels wide takes 1.4 MB -
/// but keeps a JPEG as it is, and the page puts the mask back on it (CSS mask-image). None when
/// the picture has no see-through parts, is a drawing with few colours (sharper as it is), or
/// the two files wouldn't be clearly smaller than the picture as it would otherwise be sent.
pub fn split_alpha(bytes: &[u8], max: u32) -> Option<(Vec<u8>, Vec<u8>)> {
    let format = image::guess_format(bytes).ok()?;
    if !matches!(format, image::ImageFormat::Png | image::ImageFormat::WebP | image::ImageFormat::Tiff | image::ImageFormat::Gif) || max < 16 {
        return None;
    }
    let img = image::load_from_memory(bytes).ok()?;
    if !img.color().has_alpha() {
        return None;
    }
    let small = if img.width().max(img.height()) > max { img.resize(max, max, image::imageops::FilterType::CatmullRom) } else { img };
    let rgba = small.to_rgba8();
    let (w, h) = rgba.dimensions();
    if !rgba.pixels().any(|p| p[3] < 255) {
        return None;
    }
    // a photo or a painting: many colours in the parts that show
    let mut seen = std::collections::HashSet::new();
    let step = ((w as usize * h as usize) / 20000).max(1);
    for p in rgba.pixels().step_by(step).filter(|p| p[3] > 0) {
        seen.insert([p[0], p[1], p[2]]);
        if seen.len() > 4000 {
            break;
        }
    }
    if seen.len() <= 4000 {
        return None;
    }
    // the hidden pixels take the colours around them: no hard edge for JPEG to blur into the
    // parts that show (the average of each 16-pixel square's showing pixels, or of the whole)
    const CELL: u32 = 16;
    let (cw, ch) = (w.div_ceil(CELL), h.div_ceil(CELL));
    let mut sums = vec![[0f64; 4]; (cw * ch) as usize];
    let mut all = [0f64; 4];
    for (x, y, p) in rgba.enumerate_pixels() {
        let a = p[3] as f64;
        let s = &mut sums[((y / CELL) * cw + x / CELL) as usize];
        for k in 0..3 {
            s[k] += p[k] as f64 * a;
            all[k] += p[k] as f64 * a;
        }
        s[3] += a;
        all[3] += a;
    }
    let avg = |s: &[f64; 4]| [(s[0] / s[3]) as u8, (s[1] / s[3]) as u8, (s[2] / s[3]) as u8];
    let overall = if all[3] > 0.0 { avg(&all) } else { [255, 255, 255] };
    let rgb = image::RgbImage::from_fn(w, h, |x, y| {
        let p = rgba.get_pixel(x, y);
        if p[3] > 0 {
            return image::Rgb([p[0], p[1], p[2]]);
        }
        let s = &sums[((y / CELL) * cw + x / CELL) as usize];
        image::Rgb(if s[3] > 0.0 { avg(s) } else { overall })
    });
    let mut color = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut color, 85).encode_image(&rgb).ok()?;
    let alpha = image::GrayAlphaImage::from_fn(w, h, |x, y| image::LumaA([0, rgba.get_pixel(x, y)[3]]));
    let mut mask = Vec::new();
    image::DynamicImage::ImageLumaA8(alpha).write_to(&mut std::io::Cursor::new(&mut mask), image::ImageFormat::Png).ok()?;
    // compared with what would be sent otherwise (a PDF stores a PNG's pixels about as large as
    // the PNG file)
    let otherwise = fit(bytes, max).map(|(_, b)| b.len()).unwrap_or(bytes.len());
    ((color.len() + mask.len()) * 10 < otherwise * 7).then_some((color, mask))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn noisy(w: u32, h: u32) -> image::RgbImage {
        let mut seed = 5u32;
        image::RgbImage::from_fn(w, h, |x, y| {
            seed = seed.wrapping_mul(1103515245).wrapping_add(12345);
            image::Rgb([(x * 255 / w) as u8, (y * 255 / h) as u8, 90 + (seed >> 27) as u8])
        })
    }
    fn stored(mime: &str, bytes: Vec<u8>, orientation: u8) -> Image {
        Image { mime: mime.into(), bytes, orientation }
    }
    fn jpeg(p: &image::RgbImage, profile: Option<Vec<u8>>) -> Vec<u8> {
        use image::ImageEncoder;
        let mut out = Vec::new();
        let mut e = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 96);
        if let Some(p) = profile {
            e.set_icc_profile(p).unwrap();
        }
        e.encode_image(p).unwrap();
        out
    }

    #[test]
    fn pictures_made_smaller() {
        use image::ImageDecoder;
        let mut profile = vec![7u8; 400];
        profile[16..20].copy_from_slice(b"RGB ");
        let big = stored("image/jpeg", jpeg(&noisy(1200, 800), Some(profile.clone())), 1);
        // to the size it is shown at; its colour profile goes with it
        let want = Wanted { w: 300.0, h: 200.0, cut: [0.0; 4], quality: 88 };
        let s = shrink(&big, &want).unwrap();
        let mut d = image::ImageReader::with_format(std::io::Cursor::new(&s.image.bytes), image::ImageFormat::Jpeg).into_decoder().unwrap();
        assert_eq!((d.dimensions(), d.icc_profile().unwrap()), ((300, 200), Some(profile)));
        // a squashed one keeps enough for the longer way
        let s2 = shrink(&big, &Wanted { h: 400.0, ..want.clone() }).unwrap();
        assert_eq!(image::load_from_memory(&s2.image.bytes).unwrap().width(), 600);
        // once is enough: the second time it is left alone
        assert!(shrink(&s.image, &want).is_none());
        assert!(shrink(&big, &Wanted { w: 1300.0, h: 800.0, quality: 97, ..want.clone() }).is_none());
        // hidden parts go, to a whole pixel, and what is left is what was seen
        let s = shrink(&big, &Wanted { w: 1200.0, h: 800.0, cut: [0.25, 0.1003, 0.5, 0.0], quality: 95 }).unwrap();
        let back = image::load_from_memory(&s.image.bytes).unwrap().to_rgb8();
        assert_eq!((back.width(), back.height()), (300, 720));
        assert!((s.cut[0] - 0.25).abs() < 1e-9 && (s.cut[1] - 0.1).abs() < 1e-9 && (s.cut[2] - 0.5).abs() < 1e-9 && s.cut[3] == 0.0, "{:?}", s.cut);
        let (a, b) = (noisy(1200, 800).get_pixel(300 + 150, 80 + 300).0, back.get_pixel(150, 300).0);
        assert!((0..2).all(|i| (a[i] as i32 - b[i] as i32).abs() < 14), "{a:?} {b:?}");
        // nonsense, and what can't be read
        for bad in [[f64::NAN; 4], [5.0, 5.0, 5.0, 5.0], [-1.0; 4]] {
            let _ = shrink(&big, &Wanted { cut: bad, ..want.clone() });
        }
        assert!(shrink(&big, &Wanted { w: f64::NAN, ..want.clone() }).is_none());
        assert!(shrink(&stored("image/jpeg", big.bytes[..300].to_vec(), 1), &want).is_none());
        assert!(shrink(&stored("image/x-emf", vec![1, 0, 0, 0, 9, 9, 9, 9, 9], 1), &want).is_none());
    }

    #[test]
    fn turned_photos_made_smaller() {
        // EXIF 6 ("turn a quarter right"), 400 x 200 as stored
        let jpg = jpeg(&noisy(400, 200), None);
        let mut exif: Vec<u8> = b"Exif\0\0II*\0\x08\0\0\0\x01\0".to_vec();
        exif.extend_from_slice(&[0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]);
        let mut with = vec![0xff, 0xd8, 0xff, 0xe1];
        with.extend_from_slice(&((exif.len() + 2) as u16).to_be_bytes());
        with.extend_from_slice(&exif);
        with.extend_from_slice(&jpg[2..]);
        let size = |i: &Image| { let p = image::load_from_memory(&i.bytes).unwrap(); (p.width(), p.height(), i.orientation, jpeg_orientation(&i.bytes)) };
        // added in OpenPub: it stands upright, and stays so
        let s = shrink(&stored("image/jpeg", with.clone(), 1), &Wanted { w: 50.0, h: 100.0, cut: [0.0; 4], quality: 88 }).unwrap();
        assert_eq!(size(&s.image), (50, 100, 1, 1));
        // from Publisher: it is shown as stored
        let s = shrink(&stored("image/jpeg", with, 6), &Wanted { w: 100.0, h: 50.0, cut: [0.0; 4], quality: 88 }).unwrap();
        assert_eq!(size(&s.image), (100, 50, 1, 1));
    }

    #[test]
    fn see_through_pictures_made_smaller() {
        // red on nothing, and "nothing" is black: no dark rim round the red
        let p = image::RgbaImage::from_fn(600, 600, |x, y| if (x as i32 - 300).pow(2) + (y as i32 - 300).pow(2) < 62500 { image::Rgba([255, 0, 0, 255]) } else { image::Rgba([0, 0, 0, 0]) });
        let img = stored("image/png", encode(&image::DynamicImage::ImageRgba8(p), image::ImageFormat::Png), 1);
        let s = shrink(&img, &Wanted { w: 90.0, h: 90.0, cut: [0.0; 4], quality: 88 }).unwrap();
        let back = image::load_from_memory(&s.image.bytes).unwrap().to_rgba8();
        assert_eq!((s.image.mime.as_str(), back.width()), ("image/png", 90));
        assert!(back.pixels().filter(|p| p[3] > 20).all(|p| p[0] > 245 && p[1] < 10), "a dark rim");
        assert!(back.get_pixel(0, 0)[3] == 0 && back.get_pixel(45, 45)[3] == 255);
        // a drawing stays a PNG; a photo saved as one becomes a JPEG even at its own size
        let drawing = image::RgbImage::from_fn(900, 600, |x, y| if (x / 30 + y / 30) % 2 == 0 { image::Rgb([255, 255, 255]) } else { image::Rgb([0, 0, 200]) });
        let img = stored("image/png", encode(&image::DynamicImage::ImageRgb8(drawing), image::ImageFormat::Png), 1);
        assert!(shrink(&img, &Wanted { w: 300.0, h: 200.0, cut: [0.0; 4], quality: 88 }).is_none_or(|s| s.image.mime == "image/png"));
        let img = stored("image/png", encode(&image::DynamicImage::ImageRgb8(noisy(900, 600)), image::ImageFormat::Png), 1);
        assert_eq!(shrink(&img, &Wanted { w: 900.0, h: 600.0, cut: [0.0; 4], quality: 88 }).unwrap().image.mime, "image/jpeg");
    }

    #[test]
    fn never_larger_and_never_turned() {
        // a photo saved with little care, a little cropped: not a larger file for it
        let mut small = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut small, 45).encode_image(&noisy(900, 600)).unwrap();
        let img = stored("image/jpeg", small, 1);
        for quality in [80, 88, 92] {
            if let Some(s) = shrink(&img, &Wanted { w: 900.0, h: 600.0, cut: [0.05, 0.0, 0.0, 0.0], quality }) {
                assert!(s.image.bytes.len() < img.bytes.len());
            }
        }
        // a PNG that says it was taken on its side (eXIf 6): it is shown standing, and stays so
        let chunk = |kind: &[u8], data: &[u8]| {
            let mut body = kind.to_vec();
            body.extend_from_slice(data);
            let mut crc = 0xffff_ffffu32;
            for b in &body {
                crc ^= *b as u32;
                for _ in 0..8 {
                    crc = if crc & 1 != 0 { 0xedb8_8320 ^ (crc >> 1) } else { crc >> 1 };
                }
            }
            let mut out = (data.len() as u32).to_be_bytes().to_vec();
            out.extend_from_slice(&body);
            out.extend_from_slice(&(!crc).to_be_bytes());
            out
        };
        let with = |png: &[u8], extra: Vec<u8>| [&png[..33], &extra[..], &png[33..]].concat();
        let png = encode(&image::DynamicImage::ImageRgb8(noisy(400, 200)), image::ImageFormat::Png);
        let mut exif = b"II*\0\x08\0\0\0\x01\0".to_vec();
        exif.extend_from_slice(&[0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]);
        let s = shrink(&stored("image/png", with(&png, chunk(b"eXIf", &exif)), 1), &Wanted { w: 50.0, h: 100.0, cut: [0.0; 4], quality: 88 }).unwrap();
        let p = image::load_from_memory(&s.image.bytes).unwrap();
        assert_eq!((p.width(), p.height()), (50, 100));
        // one with wider colours than usual, told without a profile, is left alone; the usual ones aren't
        let colours = |red: u32| {
            let v: Vec<u8> = [31270u32, 32900, red, 33000, 30000, 60000, 15000, 6000].iter().flat_map(|v| v.to_be_bytes()).collect();
            [chunk(b"gAMA", &45455u32.to_be_bytes()), chunk(b"cHRM", &v)].concat()
        };
        let want = Wanted { w: 50.0, h: 25.0, cut: [0.0; 4], quality: 88 };
        assert!(shrink(&stored("image/png", with(&png, colours(68000)), 1), &want).is_none());
        assert!(shrink(&stored("image/png", with(&png, colours(64000)), 1), &want).is_some());
        // grey and see-through: grey still, with its own profile
        use image::{ImageDecoder, ImageEncoder};
        let mut profile = vec![3u8; 300];
        profile[16..20].copy_from_slice(b"GRAY");
        let mut b = Vec::new();
        let mut e = image::codecs::png::PngEncoder::new(&mut b);
        e.set_icc_profile(profile.clone()).unwrap();
        let grain = noisy(400, 200);
        image::ImageBuffer::from_fn(400, 200, |x, y| image::LumaA([grain.get_pixel(x, y)[2], if x < 200 { 0u8 } else { 255 }])).write_with_encoder(e).unwrap();
        let s = shrink(&stored("image/png", b, 1), &Wanted { w: 100.0, h: 50.0, cut: [0.0; 4], quality: 88 }).unwrap();
        let mut d = image::ImageReader::with_format(std::io::Cursor::new(&s.image.bytes), image::ImageFormat::Png).into_decoder().unwrap();
        assert_eq!((d.color_type(), d.icc_profile().unwrap()), (image::ColorType::La8, Some(profile)));
    }

    #[test]
    fn odd_pictures_left_alone() {
        let want = Wanted { w: 50.0, h: 50.0, cut: [0.0; 4], quality: 88 };
        // a moving GIF
        let mut gif = Vec::new();
        {
            let mut e = image::codecs::gif::GifEncoder::new(&mut gif);
            for v in [0u8, 255] {
                e.encode_frame(image::Frame::new(image::RgbaImage::from_fn(300, 300, |x, y| image::Rgba([v, (x ^ y) as u8, 9, 255])))).unwrap();
            }
        }
        assert!(shrink(&stored("image/gif", gif, 1), &want).is_none());
        // a PNG with a brightness curve of its own
        let png = encode(&image::DynamicImage::ImageRgb8(noisy(300, 300)), image::ImageFormat::Png);
        assert!(shrink(&stored("image/png", png.clone(), 1), &want).is_some());
        let mut odd = png[..33].to_vec();
        odd.extend_from_slice(&[0, 0, 0, 4]);
        odd.extend_from_slice(b"gAMA");
        odd.extend_from_slice(&100000u32.to_be_bytes());
        odd.extend_from_slice(&[0, 0, 0, 0]);
        odd.extend_from_slice(&png[33..]);
        assert!(shrink(&stored("image/png", odd, 1), &want).is_none());
    }

    #[test]
    fn see_through_paintings_split() {
        // a "painting" (noisy colours) on a see-through background with soft edges
        let mut seed = 11u32;
        let painting = image::RgbaImage::from_fn(600, 400, |x, y| {
            seed = seed.wrapping_mul(1103515245).wrapping_add(12345);
            let d = ((x as f64 - 300.0).powi(2) + (y as f64 - 200.0).powi(2)).sqrt();
            let a = (255.0 * (180.0 - d) / 20.0).clamp(0.0, 255.0) as u8;
            image::Rgba([(x % 200) as u8, (y % 200) as u8, (seed >> 25) as u8 + 60, a])
        });
        let png = encode(&image::DynamicImage::ImageRgba8(painting.clone()), image::ImageFormat::Png);
        let (color, mask) = split_alpha(&png, 300).expect("split");
        let c = image::load_from_memory(&color).unwrap();
        let m = image::load_from_memory(&mask).unwrap();
        assert_eq!(image::guess_format(&color).unwrap(), image::ImageFormat::Jpeg);
        assert_eq!((c.width(), c.height(), m.width(), m.height()), (300, 200, 300, 200));
        // the mask keeps the see-through parts: clear in the corner, solid in the middle
        let m = m.to_luma_alpha8();
        assert_eq!(m.get_pixel(0, 0)[1], 0);
        assert_eq!(m.get_pixel(150, 100)[1], 255);
        // the hidden corner took nearby colours, not black
        let c = c.to_rgb8();
        assert!(c.get_pixel(0, 0).0.iter().map(|v| *v as u32).sum::<u32>() > 60, "{:?}", c.get_pixel(0, 0));
        // nothing see-through, a drawing, a JPEG, not a picture: left alone
        let opaque = image::RgbaImage::from_fn(300, 200, |x, y| image::Rgba([(x % 256) as u8, (y % 256) as u8, 7, 255]));
        assert!(split_alpha(&encode(&image::DynamicImage::ImageRgba8(opaque), image::ImageFormat::Png), 300).is_none());
        let drawing = image::RgbaImage::from_fn(300, 200, |x, _| image::Rgba([200, 0, 0, if x < 100 { 0 } else { 255 }]));
        assert!(split_alpha(&encode(&image::DynamicImage::ImageRgba8(drawing), image::ImageFormat::Png), 300).is_none());
        let rgb = image::DynamicImage::ImageRgba8(painting).to_rgb8();
        assert!(split_alpha(&encode(&image::DynamicImage::ImageRgb8(rgb), image::ImageFormat::Jpeg), 300).is_none());
        assert!(split_alpha(b"not a picture", 300).is_none());
    }

    fn encode(img: &image::DynamicImage, f: image::ImageFormat) -> Vec<u8> {
        let mut b = Vec::new();
        img.write_to(&mut std::io::Cursor::new(&mut b), f).unwrap();
        b
    }

    #[test]
    fn pictures_for_a_pdf() {
        // a "photo": noisy colours, 800 x 400, as PNG
        let mut seed = 7u32;
        let photo = image::RgbImage::from_fn(800, 400, |x, y| {
            seed = seed.wrapping_mul(1103515245).wrapping_add(12345);
            image::Rgb([(x % 256) as u8, (y % 256) as u8, (seed >> 24) as u8])
        });
        let png = encode(&image::DynamicImage::ImageRgb8(photo), image::ImageFormat::Png);
        // shrunk to 200 pixels across, as JPEG
        let (mime, small) = fit(&png, 200).unwrap();
        assert_eq!(mime, "image/jpeg");
        let back = image::load_from_memory(&small).unwrap();
        assert_eq!((back.width(), back.height()), (200, 100));
        // the right size already: a photo PNG still becomes JPEG
        assert_eq!(fit(&png, 2000).unwrap().0, "image/jpeg");
        // a drawing (two colours) the right size: left as it is; shrunk: stays PNG
        let drawing = image::RgbImage::from_fn(800, 400, |x, _| if x < 400 { image::Rgb([255, 255, 255]) } else { image::Rgb([0, 0, 200]) });
        let dpng = encode(&image::DynamicImage::ImageRgb8(drawing), image::ImageFormat::Png);
        assert!(fit(&dpng, 2000).is_none());
        if let Some((m, _)) = fit(&dpng, 100) {
            assert_eq!(m, "image/png");
        }
        // see-through parts stay PNG
        let clear = image::RgbaImage::from_fn(800, 400, |x, y| image::Rgba([(x % 256) as u8, (y % 256) as u8, 9, if x < 50 { 0 } else { 255 }]));
        let cpng = encode(&image::DynamicImage::ImageRgba8(clear), image::ImageFormat::Png);
        if let Some((m, _)) = fit(&cpng, 100) {
            assert_eq!(m, "image/png");
        }
        // not a picture
        assert!(fit(b"not a picture at all", 100).is_none());
    }

    #[test]
    fn pixels_each_picture_needs() {
        use crate::model::{Document, Image, Page, Shape};
        let pic = |i: usize, w: f64, h: f64, crop: Option<[f64; 4]>| Shape { kind: "picture".into(), image: Some(i), w, h, crop, ..Default::default() };
        let doc = Document {
            width: 595.0,
            height: 842.0,
            images: vec![Image::default(), Image::default(), Image::default()],
            pages: vec![Page {
                shapes: vec![
                    // 1 inch wide, half of it cropped away: the whole picture is 2 inches
                    pic(0, 72.0, 36.0, Some([0.25, 0.0, 0.25, 0.0])),
                    // shown twice: the larger counts
                    pic(1, 36.0, 36.0, None),
                    pic(1, 144.0, 72.0, None),
                ],
                ..Default::default()
            }],
            ..Default::default()
        };
        // (picture 2 isn't shown: 0)
        assert_eq!(picture_pixels(&doc, 220.0), vec![440, 440, 0]);
    }

    #[test]
    fn webp_pictures_are_read() {
        // a photo becomes a JPEG, one that can be seen through a PNG (Word shows neither as WebP)
        let photo = image::RgbaImage::from_fn(60, 40, |x, y| image::Rgba([x as u8 * 4, y as u8 * 6, 90, 255]));
        let mut faint = photo.clone();
        faint.put_pixel(3, 3, image::Rgba([0, 0, 0, 0]));
        for (picture, mime) in [(photo, "image/jpeg"), (faint, "image/png")] {
            let webp = encode(&image::DynamicImage::ImageRgba8(picture), image::ImageFormat::WebP);
            let (made, w, h) = prepare(webp).unwrap();
            assert_eq!((made.mime.as_str(), w, h), (mime, 60, 40));
            let back = image::load_from_memory(&made.bytes).unwrap().to_rgba8();
            let p = back.get_pixel(30, 20).0;
            assert!((p[0] as i32 - 120).abs() < 12 && (p[1] as i32 - 120).abs() < 12 && p[3] == 255, "{p:?}");
        }
        // half a file is an error, not a crash
        let webp = encode(&image::DynamicImage::ImageRgb8(image::RgbImage::new(20, 20)), image::ImageFormat::WebP);
        assert!(prepare(webp[..webp.len() / 2].to_vec()).is_err());
    }

    /// A phone's portrait photo turned into a WebP with its mark kept: it stands upright.
    #[test]
    fn turned_webp_is_turned() {
        let side = image::RgbImage::from_fn(60, 40, |x, _| if x < 30 { image::Rgb([250, 0, 0]) } else { image::Rgb([0, 0, 250]) });
        let plain = encode(&image::DynamicImage::ImageRgb8(side), image::ImageFormat::WebP);
        // (the simple file made into an extended one: VP8X with its EXIF flag, the picture, EXIF)
        let exif: Vec<u8> = b"II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0\0\0\0\0".to_vec();
        let mut body = b"WEBPVP8X\x0a\0\0\0\x08\0\0\0".to_vec();
        body.extend_from_slice(&[59, 0, 0, 39, 0, 0]);
        body.extend_from_slice(&plain[12..]);
        body.extend_from_slice(b"EXIF");
        body.extend_from_slice(&(exif.len() as u32).to_le_bytes());
        body.extend_from_slice(&exif);
        let mut webp = b"RIFF".to_vec();
        webp.extend_from_slice(&(body.len() as u32).to_le_bytes());
        webp.extend_from_slice(&body);
        let (made, w, h) = prepare(webp).unwrap();
        assert_eq!((w, h), (40, 60));
        let back = image::load_from_memory(&made.bytes).unwrap().to_rgb8();
        // (6: a quarter turn to the right, so what was on the left is at the top)
        assert!(back.get_pixel(20, 8)[0] > 200 && back.get_pixel(20, 52)[2] > 200);
    }

    #[test]
    fn turned_photos_stay_turned() {
        // a 400 x 200 JPEG whose EXIF says "turn a quarter right" (6): a browser shows it 200 x 400
        let mut seed = 3u32;
        let photo = image::RgbImage::from_fn(400, 200, |x, y| {
            seed = seed.wrapping_mul(1103515245).wrapping_add(12345);
            image::Rgb([(x % 256) as u8, (y % 256) as u8, (seed >> 24) as u8])
        });
        let jpg = encode(&image::DynamicImage::ImageRgb8(photo), image::ImageFormat::Jpeg);
        let mut exif: Vec<u8> = b"Exif\0\0II*\0\x08\0\0\0\x01\0".to_vec();
        exif.extend_from_slice(&[0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]);
        let mut with = vec![0xff, 0xd8, 0xff, 0xe1];
        with.extend_from_slice(&((exif.len() + 2) as u16).to_be_bytes());
        with.extend_from_slice(&exif);
        with.extend_from_slice(&jpg[2..]);
        assert_eq!(jpeg_orientation(&with), 6);
        // the copy is turned already (and has no EXIF): taller than wide
        let (_, small) = fit(&with, 100).unwrap();
        let back = image::load_from_memory(&small).unwrap();
        assert_eq!((back.width(), back.height()), (50, 100));
        assert_eq!(jpeg_orientation(&small), 1);
        // one that is small enough already is turned too, and only then made again
        assert_eq!(image::load_from_memory(&fit(&with, 5000).unwrap().1).unwrap().height(), 400);
        assert!(fit_turned(&with, 5000, false).is_none() && fit(&jpg, 5000).is_none());
        // for Word: the pixels as stored (Publisher doesn't turn photos), still without EXIF
        let (_, stored) = fit_turned(&with, 100, false).unwrap();
        let back = image::load_from_memory(&stored).unwrap();
        assert_eq!((back.width(), back.height()), (100, 50));
        assert_eq!(jpeg_orientation(&stored), 1);
    }
}

/// For each picture of a document, the most pixels it needs on its longer side at `dpi`, for the
/// largest size it is shown at (a cropped picture: the size of the whole picture); 0 for a
/// picture not shown as such (picture borders' tiles).
pub fn picture_pixels(doc: &crate::model::Document, dpi: f64) -> Vec<u32> {
    use crate::model::{Para, Shape};
    let mut need = vec![0u32; doc.images.len()];
    fn add(need: &mut [u32], i: Option<usize>, w: f64, h: f64, dpi: f64) {
        if let Some(i) = i {
            if i < need.len() && w > 0.0 && h > 0.0 && w.is_finite() && h.is_finite() {
                let px = (w.max(h) / 72.0 * dpi).ceil().min(20000.0) as u32;
                need[i] = need[i].max(px);
            }
        }
    }
    fn in_text(need: &mut [u32], paras: &[Para], dpi: f64) {
        for p in paras {
            for r in &p.runs {
                if let Some(o) = &r.object {
                    walk(need, std::slice::from_ref(o.as_ref()), dpi);
                }
            }
        }
    }
    fn walk(need: &mut [u32], shapes: &[Shape], dpi: f64) {
        for s in shapes {
            if s.image.is_some() {
                let c = s.crop.unwrap_or([0.0; 4]);
                add(need, s.image, s.w / (1.0 - c[0] - c[2]).max(0.01), s.h / (1.0 - c[1] - c[3]).max(0.01), dpi);
            }
            if let Some(f) = &s.fill {
                add(need, f.image, s.w, s.h, dpi);
            }
            walk(need, &s.children, dpi);
            if let Some(t) = &s.text {
                in_text(need, &t.paras, dpi);
            }
            if let Some(t) = &s.table {
                for c in &t.cells {
                    if let Some(f) = &c.fill {
                        add(need, f.image, s.w, s.h, dpi);
                    }
                    in_text(need, &c.paras, dpi);
                }
            }
        }
    }
    for p in &doc.pages {
        walk(&mut need, &p.shapes, dpi);
        if let Some(f) = &p.background_fill {
            add(&mut need, f.image, doc.width, doc.height, dpi);
        }
    }
    need
}

/// Decodes a picture into RGBA pixels with its width and height.
pub fn rgba(bytes: &[u8]) -> Option<(Vec<u8>, u32, u32)> {
    let img = image::load_from_memory(bytes).ok()?.into_rgba8();
    let (w, h) = (img.width(), img.height());
    Some((img.into_raw(), w, h))
}

/// A picture as Windows' clipboard keeps bitmaps (`CF_DIB`: a header and rows from the bottom up),
/// on white where it is see-through, `w` points wide (0.4.19).
pub fn dib(bytes: &[u8], w: f64) -> Option<Vec<u8>> {
    let (px, wide, high) = rgba(bytes)?;
    if wide == 0 || high == 0 || w.is_nan() || w <= 0.0 {
        return None;
    }
    let row = (wide as usize * 3).div_ceil(4) * 4;
    let per_metre = (wide as f64 / (w / 72.0 * 0.0254)).round().clamp(1.0, 1e6) as i32;
    let mut out = Vec::with_capacity(40 + row * high as usize);
    out.extend(40u32.to_le_bytes());
    out.extend((wide as i32).to_le_bytes());
    out.extend((high as i32).to_le_bytes());
    out.extend(1u16.to_le_bytes());
    out.extend(24u16.to_le_bytes());
    out.extend(0u32.to_le_bytes());
    out.extend(((row * high as usize) as u32).to_le_bytes());
    out.extend(per_metre.to_le_bytes());
    out.extend(per_metre.to_le_bytes());
    out.extend([0u8; 8]);
    for line in px.chunks_exact(wide as usize * 4).rev() {
        let start = out.len();
        for p in line.chunks_exact(4) {
            let a = p[3] as u32;
            let on = |c: u8| ((c as u32 * a + 255 * (255 - a) + 127) / 255) as u8;
            out.extend([on(p[2]), on(p[1]), on(p[0])]);
        }
        out.resize(start + row, 0);
    }
    Some(out)
}

/// A PNG that says how large it is: `w` points wide (0.4.19). One that says so already, or isn't a
/// PNG, comes back as it was.
pub fn png_sized(bytes: Vec<u8>, w: f64) -> Vec<u8> {
    const HEAD: usize = 33; // (the signature and the IHDR chunk)
    if bytes.len() < HEAD + 8 || &bytes[..8] != b"\x89PNG\r\n\x1a\n" || &bytes[12..16] != b"IHDR" || w.is_nan() || w <= 0.0 || bytes[HEAD..].windows(4).take(4096).any(|c| c == b"pHYs") {
        return bytes;
    }
    let wide = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
    let per_metre = (wide as f64 / (w / 72.0 * 0.0254)).round().clamp(1.0, 1e6) as u32;
    let mut chunk = b"pHYs".to_vec();
    chunk.extend(per_metre.to_be_bytes());
    chunk.extend(per_metre.to_be_bytes());
    chunk.push(1);
    let mut sum = flate2::Crc::new();
    sum.update(&chunk);
    let mut out = Vec::with_capacity(bytes.len() + 21);
    out.extend(&bytes[..HEAD]);
    out.extend(9u32.to_be_bytes());
    out.extend(&chunk);
    out.extend(sum.sum().to_be_bytes());
    out.extend(&bytes[HEAD..]);
    out
}

/// A picture's size in points at the dots per inch it says it has (96 when it doesn't say).
pub fn natural_size(b: &[u8]) -> Option<[f64; 2]> {
    let (w, h) = image::ImageReader::new(std::io::Cursor::new(b)).with_guessed_format().ok()?.into_dimensions().ok()?;
    let be = |i: usize, n: usize| b.get(i..i + n).map(|v| v.iter().fold(0u32, |a, x| a << 8 | *x as u32));
    let dpi = if b.starts_with(&[0xff, 0xd8]) && b.get(6..11) == Some(b"JFIF\0") {
        let k = match b.get(13) {
            Some(1) => 1.0,
            Some(2) => 2.54,
            _ => 0.0,
        };
        (be(14, 2)? as f64 * k, be(16, 2)? as f64 * k)
    } else if b.starts_with(b"\x89PNG") {
        // (pixels per metre)
        let at = b.windows(4).take(4096).position(|w| w == b"pHYs");
        match at {
            Some(i) if b.get(i + 12) == Some(&1) => (be(i + 4, 4)? as f64 * 0.0254, be(i + 8, 4)? as f64 * 0.0254),
            _ => (0.0, 0.0),
        }
    } else {
        (0.0, 0.0)
    };
    let of = |px: u32, d: f64| px as f64 * 72.0 / if (10.0..=2400.0).contains(&d) { d } else { 96.0 };
    Some([of(w, dpi.0), of(h, dpi.1)]).filter(|s| s[0] >= 1.0 && s[1] >= 1.0)
}
