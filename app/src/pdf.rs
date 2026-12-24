//! PDF export: asks WebView2 to print the page (already laid out one publication page per
//! sheet by the page script) into a PDF with the publication's page size.
//!
//! The PDF is "tagged" (0.4.6): it carries the words in order and the descriptions of its
//! pictures, for a screen reader. WebView2's own command can't do that, but the browser's
//! `Page.printToPDF` can; where that fails, the PDF is made in the plain way instead.

use std::path::Path;

#[cfg(windows)]
pub fn print_to_pdf(webview: &wry::WebView, path: &Path, width_pt: f64, height_pt: f64, done: impl FnOnce(bool) + 'static) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2;
    use windows::core::Interface;
    use wry::WebViewExtWindows;

    let view: ICoreWebView2 = webview.webview().cast().map_err(|e| e.message().to_string())?;
    let env = webview.environment();
    let path = path.to_path_buf();
    // (tests: as on a computer whose WebView2 can't do it)
    let method = if cfg!(debug_assertions) && std::env::var_os("OPENPUB_PLAIN_PDF").is_some() { "Page.notThere" } else { "Page.printToPDF" };
    let params = serde_json::json!({
        "paperWidth": width_pt / 72.0, "paperHeight": height_pt / 72.0,
        "marginTop": 0, "marginBottom": 0, "marginLeft": 0, "marginRight": 0,
        "scale": 1, "printBackground": true, "displayHeaderFooter": false,
        "generateTaggedPDF": true, "transferMode": "ReturnAsStream",
    });
    let v = view.clone();
    call(&view, method, &params, move |answer| {
        let stream = answer.and_then(|a| a["stream"].as_str().map(str::to_string));
        match stream {
            Some(s) => match std::fs::File::create(&path) {
                Ok(file) => take(v, s, file, path, Box::new(done)),
                Err(_) => {
                    call(&v, "IO.close", &serde_json::json!({ "handle": s }), |_| {});
                    done(false);
                }
            },
            None => {
                let done = std::rc::Rc::new(std::cell::Cell::new(Some(Box::new(done) as Done)));
                let last = done.clone();
                let tell = move |ok| {
                    if let Some(f) = last.take() {
                        f(ok);
                    }
                };
                if plain(&v, &env, &path, width_pt, height_pt, Box::new(tell)).is_err() {
                    if let Some(f) = done.take() {
                        f(false);
                    }
                }
            }
        }
    });
    Ok(())
}

#[cfg(windows)]
type Done = Box<dyn FnOnce(bool)>;

/// Calls a method of the browser's own interface; `then` has its answer, or None if it failed.
#[cfg(windows)]
fn call(view: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2, method: &str, params: &serde_json::Value, then: impl FnOnce(Option<serde_json::Value>) + 'static) {
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows::core::HSTRING;
    let then = std::rc::Rc::new(std::cell::Cell::new(Some(then)));
    let later = then.clone();
    let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |result, json| {
        if let Some(f) = later.take() {
            f(result.ok().and_then(|_| serde_json::from_str(&json.to_string()).ok()));
        }
        Ok(())
    }));
    let started = unsafe { view.CallDevToolsProtocolMethod(&HSTRING::from(method), &HSTRING::from(params.to_string()), &handler) };
    if started.is_err() {
        if let Some(f) = then.take() {
            f(None);
        }
    }
}

/// Copies the finished PDF from the browser into the file, a piece at a time.
#[cfg(windows)]
fn take(view: webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2, stream: String, mut file: std::fs::File, path: std::path::PathBuf, done: Done) {
    use base64::Engine;
    use std::io::Write;
    let ask = serde_json::json!({ "handle": stream, "size": 1 << 20 });
    let v = view.clone();
    call(&view, "IO.read", &ask, move |answer| {
        let piece = answer.as_ref().and_then(|a| {
            let data = a["data"].as_str()?;
            let bytes = if a["base64Encoded"].as_bool() == Some(true) { base64::engine::general_purpose::STANDARD.decode(data).ok()? } else { data.as_bytes().to_vec() };
            Some((bytes, a["eof"].as_bool() == Some(true)))
        });
        let ok = piece.as_ref().is_some_and(|(b, _)| file.write_all(b).is_ok());
        match piece {
            Some((_, false)) if ok => take(v, stream, file, path, done),
            _ => {
                call(&v, "IO.close", &serde_json::json!({ "handle": stream }), |_| {});
                let ok = ok && file.sync_all().is_ok();
                drop(file);
                if !ok {
                    let _ = std::fs::remove_file(&path); // (half a PDF is no use to anybody)
                }
                done(ok);
            }
        }
    });
}

/// WebView2's own command: the same pages, without anything for a screen reader.
#[cfg(windows)]
fn plain(
    view: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2,
    env: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Environment,
    path: &Path,
    width_pt: f64,
    height_pt: f64,
    done: Done,
) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_7, ICoreWebView2Environment6};
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{HSTRING, Interface};

    let e = |e: windows::core::Error| e.message().to_string();
    unsafe {
        let view: ICoreWebView2_7 = view.cast().map_err(|_| "this version of WebView2 can't write PDFs".to_string())?;
        let env: ICoreWebView2Environment6 = env.cast().map_err(|_| "this version of WebView2 can't write PDFs".to_string())?;
        let settings = env.CreatePrintSettings().map_err(e)?;
        settings.SetPageWidth(width_pt / 72.0).map_err(e)?;
        settings.SetPageHeight(height_pt / 72.0).map_err(e)?;
        settings.SetMarginTop(0.0).map_err(e)?;
        settings.SetMarginBottom(0.0).map_err(e)?;
        settings.SetMarginLeft(0.0).map_err(e)?;
        settings.SetMarginRight(0.0).map_err(e)?;
        settings.SetScaleFactor(1.0).map_err(e)?;
        settings.SetShouldPrintBackgrounds(true).map_err(e)?;
        settings.SetShouldPrintHeaderAndFooter(false).map_err(e)?;
        let handler = PrintToPdfCompletedHandler::create(Box::new(move |result, ok| {
            done(result.is_ok() && ok);
            Ok(())
        }));
        view.PrintToPdf(&HSTRING::from(path.as_os_str()), &settings, &handler).map_err(e)?;
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn print_to_pdf(_webview: &wry::WebView, _path: &Path, _width_pt: f64, _height_pt: f64, _done: impl FnOnce(bool) + 'static) -> Result<(), String> {
    Err("PDF export is only available on Windows".into())
}
