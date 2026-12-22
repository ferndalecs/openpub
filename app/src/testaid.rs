//! Help for the automated tests, in debug builds only: real mouse clicks and key presses in the
//! page (through WebView2's DevTools protocol, so they count as a person's and nobody's mouse
//! is moved), and where the windows are on the screens - the lists Windows draws for a
//! drop-down are windows of their own, which the page can't see.

/// Calls a DevTools protocol method, such as `Input.dispatchMouseEvent`, with JSON parameters.
#[cfg(windows)]
pub fn cdp(webview: &wry::WebView, method: &str, params: &str) {
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows::core::HSTRING;
    use wry::WebViewExtWindows;
    let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, _| Ok(())));
    unsafe {
        let _ = webview.webview().CallDevToolsProtocolMethod(&HSTRING::from(method), &HSTRING::from(params), &handler);
    }
}

/// A picture of the page in the web view - OpenPub's own window and nothing else on the screen -
/// as `out/uipics/<name>.png`, to look at menus and dialogs as they are drawn.
#[cfg(windows)]
pub fn picture(webview: &wry::WebView, name: &str) {
    use base64::Engine;
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows::core::HSTRING;
    use wry::WebViewExtWindows;
    let name: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(60).collect();
    let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |_, json| {
        let v: serde_json::Value = serde_json::from_str(&json.to_string()).unwrap_or_default();
        if let Some(bytes) = v["data"].as_str().and_then(|d| base64::engine::general_purpose::STANDARD.decode(d).ok()) {
            let _ = std::fs::create_dir_all("out/uipics");
            let _ = std::fs::write(format!("out/uipics/{name}.png"), bytes);
        }
        Ok(())
    }));
    unsafe {
        let _ = webview.webview().CallDevToolsProtocolMethod(&HSTRING::from("Page.captureScreenshot"), &HSTRING::from("{\"format\":\"png\"}"), &handler);
    }
}

#[cfg(not(windows))]
pub fn picture(_webview: &wry::WebView, _name: &str) {}

#[cfg(not(windows))]
pub fn cdp(_webview: &wry::WebView, _method: &str, _params: &str) {}

/// The visible top-level windows of this program, and those the web view opens for it (the
/// list of a drop-down, a tip), as JSON:
/// `[{"class", "own" (this program's), "x", "y", "w", "h", "cx", "cy" (where the inside of the
/// window starts), "dpi"}]`, in screen pixels.
#[cfg(windows)]
pub fn windows_json() -> String {
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM, POINT, RECT};
    use windows_sys::Win32::Graphics::Gdi::ClientToScreen;
    use windows_sys::Win32::System::Threading::GetCurrentProcessId;
    use windows_sys::Win32::UI::HiDpi::GetDpiForWindow;
    use windows_sys::Win32::UI::WindowsAndMessaging::{EnumWindows, GA_ROOTOWNER, GetAncestor, GetClassNameW, GetWindowRect, GetWindowThreadProcessId, IsWindowVisible};

    unsafe extern "system" fn each(hwnd: HWND, out: LPARAM) -> BOOL {
        unsafe {
            let list = &mut *(out as *mut Vec<serde_json::Value>);
            if IsWindowVisible(hwnd) == 0 {
                return 1;
            }
            let mut name = [0u16; 128];
            let n = GetClassNameW(hwnd, name.as_mut_ptr(), name.len() as i32).max(0) as usize;
            let class = String::from_utf16_lossy(&name[..n]);
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, &mut pid);
            let own = pid == GetCurrentProcessId();
            // the web view's own lists and tips belong to this program's window; other programs'
            // windows of the same make (a browser, an editor) don't
            let mut root_pid = 0u32;
            GetWindowThreadProcessId(GetAncestor(hwnd, GA_ROOTOWNER), &mut root_pid);
            if !own && !(class.starts_with("Chrome_WidgetWin") && root_pid == GetCurrentProcessId()) {
                return 1;
            }
            let mut r = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            GetWindowRect(hwnd, &mut r);
            let mut p = POINT { x: 0, y: 0 };
            ClientToScreen(hwnd, &mut p);
            list.push(serde_json::json!({ "class": class, "own": own, "x": r.left, "y": r.top, "w": r.right - r.left, "h": r.bottom - r.top, "cx": p.x, "cy": p.y, "dpi": GetDpiForWindow(hwnd) }));
            1
        }
    }
    let mut list: Vec<serde_json::Value> = Vec::new();
    unsafe {
        EnumWindows(Some(each), &mut list as *mut _ as LPARAM);
    }
    serde_json::Value::Array(list).to_string()
}

#[cfg(not(windows))]
pub fn windows_json() -> String {
    "[]".into()
}
