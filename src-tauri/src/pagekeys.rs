// The page's keys the cockpit cannot hear itself: the reload keys, and the Ctrl and Alt chords (CHORD_KEY_EVENT).
// The reload keys: Ctrl+R, Ctrl+Shift+R and F5. WebView2 takes them as browser keys and reloads the whole
// cockpit, even from inside a pinned app's page, whose keys never reach the cockpit's keybindings (it is a cross-origin
// frame). Here they lose that browser action but still reach the page, so a terminal keeps Ctrl+R as the shell's reverse
// search; the frontend hears RELOAD_KEY_EVENT and reloads the app's page when its frame holds the focus (appstore.ts
// setupPageReloadKey). The frame's own location.reload() runs here too, as the cockpit cannot reach into it, and so do
// the header's Back, Forward and Open in the browser. The mouse's Back and Forward buttons are turned off in every page
// (MOUSE_HISTORY_SCRIPT). An agent's page frame is reached the same way, and its address is read here too
// (app_frame_address).
use crate::applog::log_line;

#[cfg(windows)]
const RELOAD_KEY_EVENT: &str = "page-reload-key";

#[cfg(any(windows, test))]
const VK_F5: u32 = 0x74;
#[cfg(any(windows, test))]
const VK_R: u32 = 0x52;

// Ctrl+R with or without Shift, and F5 with or without Ctrl (a browser's hard reload); never with Alt
#[cfg(any(windows, test))]
fn is_reload_key(vk: u32, ctrl: bool, alt: bool) -> bool {
    !alt && ((vk == VK_R && ctrl) || vk == VK_F5)
}

// A Ctrl or Alt chord pressed while the webview has the focus, sent to the frontend: inside a pinned app's page the
// cockpit's keybindings never hear it, so appstore.ts setupPageChordKeys runs it as the cockpit's own when an app's
// frame holds the focus. The page still gets the key. A reload key is RELOAD_KEY_EVENT's, never one of these.
#[cfg(windows)]
const CHORD_KEY_EVENT: &str = "page-chord-key";

#[cfg(windows)]
#[derive(Clone, serde::Serialize)]
struct ChordKey {
    vk: u32,
    ctrl: bool,
    shift: bool,
    alt: bool,
}

// a key pressed with Ctrl or Alt held, not a modifier itself (Shift, Ctrl, Alt, either Windows key, or a left/right one)
#[cfg(any(windows, test))]
fn is_chord_key(vk: u32, ctrl: bool, alt: bool) -> bool {
    (ctrl || alt) && !matches!(vk, 0x10..=0x12 | 0x5B | 0x5C | 0xA0..=0xA5)
}

#[cfg(windows)]
thread_local! {
    // the main document's frames, which app_frame_action looks up by name; pruned of the destroyed ones as frames come.
    // WebView2 raises FrameCreated on the main thread, and with_webview runs there too.
    static FRAMES: std::cell::RefCell<Vec<webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Frame>> =
        const { std::cell::RefCell::new(Vec::new()) };
}

#[cfg(windows)]
pub fn watch(window: &tauri::WebviewWindow) {
    use tauri::Manager;
    let app = window.app_handle().clone();
    let res = window.with_webview(move |wv| unsafe {
        if let Err(e) = install(&wv.controller(), app) {
            log_line(&format!("[tauri] watching the page's reload keys failed: {e}"));
        }
    });
    if let Err(e) = res {
        log_line(&format!("[tauri] watching the page's reload keys failed: {e}"));
    }
}

#[cfg(not(windows))]
pub fn watch(_window: &tauri::WebviewWindow) {}

#[cfg(windows)]
unsafe fn install(
    controller: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller,
    app: tauri::AppHandle,
) -> windows::core::Result<()> {
    use tauri::Emitter;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2AcceleratorKeyPressedEventArgs2, ICoreWebView2_4, COREWEBVIEW2_KEY_EVENT_KIND,
        COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN, COREWEBVIEW2_PHYSICAL_KEY_STATUS,
    };
    use webview2_com::{AcceleratorKeyPressedEventHandler, FrameCreatedEventHandler};
    use windows::core::Interface;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetKeyState, VK_CONTROL, VK_MENU, VK_SHIFT};

    let mut token = 0i64;
    let keys = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else {
            return Ok(());
        };
        let mut kind = COREWEBVIEW2_KEY_EVENT_KIND::default();
        args.KeyEventKind(&mut kind)?;
        if kind != COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN {
            return Ok(());
        }
        let mut vk = 0u32;
        args.VirtualKey(&mut vk)?;
        let ctrl = GetKeyState(VK_CONTROL as i32) < 0;
        let alt = GetKeyState(VK_MENU as i32) < 0;
        if !is_reload_key(vk, ctrl, alt) {
            if is_chord_key(vk, ctrl, alt) {
                let shift = GetKeyState(VK_SHIFT as i32) < 0;
                let _ = app.emit(CHORD_KEY_EVENT, ChordKey { vk, ctrl, shift, alt });
            }
            return Ok(());
        }
        // the key still goes to the page; only the browser's reload is taken away, on every repeat too
        args.cast::<ICoreWebView2AcceleratorKeyPressedEventArgs2>()?
            .SetIsBrowserAcceleratorKeyEnabled(false)?;
        let mut status = COREWEBVIEW2_PHYSICAL_KEY_STATUS::default();
        args.PhysicalKeyStatus(&mut status)?;
        if !status.WasKeyDown.as_bool() {
            let _ = app.emit(RELOAD_KEY_EVENT, ());
        }
        Ok(())
    }));
    controller.add_AcceleratorKeyPressed(&keys, &mut token)?;

    let core = controller.CoreWebView2()?.cast::<ICoreWebView2_4>()?;
    let frames = FrameCreatedEventHandler::create(Box::new(|_, args| {
        let Some(args) = args else {
            return Ok(());
        };
        let frame = args.Frame()?;
        FRAMES.with(|all| {
            let mut all = all.borrow_mut();
            all.retain(|f| !destroyed(f));
            all.push(frame);
        });
        Ok(())
    }));
    core.add_FrameCreated(&frames, &mut token)?;

    let added = webview2_com::AddScriptToExecuteOnDocumentCreatedCompletedHandler::create(Box::new(|res, _| {
        if let Err(e) = res {
            log_line(&format!("[tauri] watching the mouse's Back and Forward in app pages failed: {e}"));
        }
        Ok(())
    }));
    core.AddScriptToExecuteOnDocumentCreated(&windows::core::HSTRING::from(MOUSE_HISTORY_SCRIPT), &added)?;
    Ok(())
}

// The mouse's Back and Forward buttons do nothing anywhere in the window. Left to the browser they step the window's one
// history, whichever frame moved last: another app's page out of sight, or one whose app has since stopped, which then
// shows an error. Walking only the pressed frame's pages cannot be done either: its earlier pages lie behind every later
// step of the other frames, which go back with it. The header's Back and Forward stay the way to walk an app's page. A
// cross-origin frame's mouse events never reach the cockpit, so this runs in every document (WebView2 runs a
// document-created script in child frames too); the cockpit's own document, loaded before this is added, drops them in
// appstore.ts setupMouseHistoryButtons.
#[cfg(any(windows, test))]
const MOUSE_HISTORY_SCRIPT: &str = r#"addEventListener("mouseup", (e) => {
    if (e.button === 3 || e.button === 4) e.preventDefault();
}, true);"#;

#[cfg(windows)]
unsafe fn destroyed(frame: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Frame) -> bool {
    let mut out = windows::core::BOOL::default();
    frame.IsDestroyed(&mut out).is_err() || out.as_bool()
}

#[cfg(windows)]
unsafe fn frame_name(frame: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Frame) -> Option<String> {
    let mut name = windows::core::PWSTR::null();
    frame.Name(&mut name).ok()?;
    Some(webview2_com::take_pwstr(name))
}

// What the header's Reload, Back, Forward and Open in the browser run inside the app's frame. Back and Forward walk the
// frame's own entries (the Navigation API): the window's history.back() steps whichever frame moved last, a hidden one as
// readily as the app. They say whether there was one to go to, as the API lists only the entries of the page's own origin,
// so none that a link to another port left behind. Open asks for the page the frame is on as a new window, which main.rs's on_new_window hands to the
// default browser: only the frame knows where it is.
#[cfg(any(windows, test))]
fn frame_script(action: &str) -> Option<&'static str> {
    match action {
        "reload" => Some("location.reload()"),
        "back" => Some(
            "(() => { if (!window.navigation) { history.back(); return true; } if (!navigation.canGoBack) return false; navigation.back(); return true; })()",
        ),
        "forward" => Some(
            "(() => { if (!window.navigation) { history.forward(); return true; } if (!navigation.canGoForward) return false; navigation.forward(); return true; })()",
        ),
        "open" => Some("void window.open(location.href)"),
        _ => None,
    }
}

// the actions whose script answers, and is waited for
#[cfg(any(windows, test))]
fn steps(action: &str) -> bool {
    matches!(action, "back" | "forward")
}

// a step's result as JSON: false when the frame had no page of its own to go to
#[cfg(any(windows, test))]
fn did_step(result: &str) -> bool {
    result != "false"
}

// All app_frame_address ever runs: the caller names a frame and gives no script.
#[cfg(any(windows, test))]
const ADDRESS_SCRIPT: &str = "location.href";

// an agent's page frame is arc-page-<agentId>, a pinned app's arc-app-<tabId>; no other frame has its address read
fn check_frame_name(name: &str) -> Result<(), String> {
    if name.starts_with("arc-page-") || name.starts_with("arc-app-") {
        Ok(())
    } else {
        Err(format!("not a page or app frame: {name:?}"))
    }
}

// a script's result comes as JSON; "null" is what a script that threw gives
#[cfg(any(windows, test))]
fn decode_address(result: &str) -> Result<String, String> {
    serde_json::from_str(result).map_err(|e| format!("reading the frame's address gave {result}: {e}"))
}

// The address the frame named `name` is on (location.href): only the frame knows it, as the page is cross-origin. None
// when no live frame has that name.
#[cfg(windows)]
#[tauri::command]
pub async fn app_frame_address(window: tauri::WebviewWindow, name: String) -> Result<Option<String>, String> {
    check_frame_name(&name)?;
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<Option<String>, String>>();
    window
        .with_webview(move |_| unsafe { read_address(&name, tx) })
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|_| "reading the frame's address was dropped".to_string())?
}

#[cfg(windows)]
unsafe fn read_address(name: &str, tx: tokio::sync::oneshot::Sender<Result<Option<String>, String>>) {
    use webview2_com::ExecuteScriptCompletedHandler;

    let Some(frame) = find_frame(name) else {
        let _ = tx.send(Ok(None));
        return;
    };
    // one sender for the two ways this ends: the script's result, or its failing to start
    let tx = std::rc::Rc::new(std::cell::Cell::new(Some(tx)));
    let finished = tx.clone();
    let done = ExecuteScriptCompletedHandler::create(Box::new(move |res, result| {
        if let Some(tx) = finished.take() {
            let address = res.map_err(|e| e.to_string()).and_then(|()| decode_address(&result));
            let _ = tx.send(address.map(Some));
        }
        Ok(())
    }));
    if let Err(e) = execute(&frame, ADDRESS_SCRIPT, &done) {
        if let Some(tx) = tx.take() {
            let _ = tx.send(Err(e));
        }
    }
}

#[cfg(not(windows))]
#[tauri::command]
pub async fn app_frame_address(_window: tauri::WebviewWindow, name: String) -> Result<Option<String>, String> {
    check_frame_name(&name)?;
    Ok(None)
}

// Runs `action` (reload, back, forward, open) in the app frame named `name`, where it is. None when no live frame has that
// name; false when Back or Forward found no page of the frame's own to go to.
#[cfg(windows)]
#[tauri::command]
pub async fn app_frame_action(
    window: tauri::WebviewWindow,
    name: String,
    action: String,
) -> Result<Option<bool>, String> {
    let script = frame_script(&action).ok_or_else(|| format!("no app frame action {action}"))?;
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<Option<bool>, String>>();
    window
        .with_webview(move |_| unsafe { run_in_frame(&name, script, steps(&action), tx) })
        .map_err(|e| e.to_string())?;
    rx.await.map_err(|_| "the frame action was dropped".to_string())?
}

#[cfg(not(windows))]
#[tauri::command]
pub async fn app_frame_action(
    _window: tauri::WebviewWindow,
    _name: String,
    _action: String,
) -> Result<Option<bool>, String> {
    Ok(None)
}

#[cfg(windows)]
unsafe fn find_frame(name: &str) -> Option<webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Frame> {
    FRAMES.with(|all| {
        all.borrow()
            .iter()
            .find(|f| !destroyed(f) && frame_name(f).as_deref() == Some(name))
            .cloned()
    })
}

#[cfg(windows)]
unsafe fn execute(
    frame: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Frame,
    script: &str,
    done: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2ExecuteScriptCompletedHandler,
) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Frame2;
    use windows::core::{Interface, HSTRING};

    frame
        .cast::<ICoreWebView2Frame2>()
        .and_then(|f| f.ExecuteScript(&HSTRING::from(script), done))
        .map_err(|e| e.to_string())
}

#[cfg(windows)]
unsafe fn run_in_frame(
    name: &str,
    script: &str,
    answers: bool,
    tx: tokio::sync::oneshot::Sender<Result<Option<bool>, String>>,
) {
    use webview2_com::ExecuteScriptCompletedHandler;

    let Some(frame) = find_frame(name) else {
        let _ = tx.send(Ok(None));
        return;
    };
    // one sender for the ways this ends: the script's answer, its start when it has none, or its failing to start
    let tx = std::rc::Rc::new(std::cell::Cell::new(Some(tx)));
    let finished = tx.clone();
    let done = ExecuteScriptCompletedHandler::create(Box::new(move |res, result| {
        if let Err(e) = &res {
            log_line(&format!("[tauri] running an action in an app's page failed: {e}"));
        }
        if let Some(tx) = finished.take() {
            let _ = tx.send(res.map(|()| Some(did_step(&result))).map_err(|e| e.to_string()));
        }
        Ok(())
    }));
    let started = execute(&frame, script, &done);
    if !answers || started.is_err() {
        if let Some(tx) = tx.take() {
            let _ = tx.send(started.map(|()| Some(true)));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        check_frame_name, decode_address, did_step, frame_script, is_chord_key, is_reload_key, steps,
        ADDRESS_SCRIPT, MOUSE_HISTORY_SCRIPT,
    };

    #[test]
    fn the_address_is_read_with_the_fixed_script() {
        assert_eq!(ADDRESS_SCRIPT, "location.href");
    }

    #[test]
    fn only_a_page_or_an_apps_frame_has_its_address_read() {
        assert_eq!(check_frame_name("arc-page-a1"), Ok(()));
        assert_eq!(check_frame_name("arc-app-t1"), Ok(()));
        assert!(check_frame_name("preview").is_err());
        assert!(check_frame_name("").is_err());
        assert!(check_frame_name("x-arc-page-a1").is_err());
    }

    #[test]
    fn a_script_result_decodes_to_the_address() {
        assert_eq!(
            decode_address(r#""http://localhost:5173/a?q=%22""#),
            Ok("http://localhost:5173/a?q=%22".to_string())
        );
        // what WebView2 gives for a script that threw
        assert!(decode_address("null").is_err());
    }

    #[test]
    fn chord_keys_are_ctrl_or_alt_with_a_key_never_a_modifier_alone() {
        assert!(is_chord_key(0x4B, true, false)); // Ctrl+K
        assert!(is_chord_key(0x09, true, false)); // Ctrl+Tab
        assert!(is_chord_key(0x31, false, true)); // Alt+1
        assert!(!is_chord_key(0x4B, false, false)); // a plain k
        assert!(!is_chord_key(0x11, true, false)); // Ctrl itself
        assert!(!is_chord_key(0xA2, true, false)); // left Ctrl
        assert!(!is_chord_key(0x12, false, true)); // Alt itself
        assert!(!is_chord_key(0x10, true, false)); // Shift with Ctrl held
    }

    #[test]
    fn reload_keys_are_ctrl_r_and_f5_never_with_alt() {
        assert!(is_reload_key(0x52, true, false)); // Ctrl+R, Ctrl+Shift+R
        assert!(is_reload_key(0x74, false, false)); // F5
        assert!(is_reload_key(0x74, true, false)); // Ctrl+F5
        assert!(!is_reload_key(0x52, false, false)); // a plain r
        assert!(!is_reload_key(0x52, true, true)); // Ctrl+Alt+R
        assert!(!is_reload_key(0x74, false, true));
        assert!(!is_reload_key(0x41, true, false)); // Ctrl+A
    }

    #[test]
    fn frame_actions_are_reload_back_forward_and_open_only() {
        assert_eq!(frame_script("reload"), Some("location.reload()"));
        assert!(frame_script("back").unwrap().contains("navigation.back()"));
        assert!(frame_script("forward").unwrap().contains("navigation.forward()"));
        assert_eq!(frame_script("open"), Some("void window.open(location.href)"));
        assert_eq!(frame_script("eval"), None);
    }

    #[test]
    fn back_and_forward_say_whether_the_frame_had_a_page_to_go_to() {
        for (action, can) in [("back", "canGoBack"), ("forward", "canGoForward")] {
            assert!(steps(action));
            assert!(frame_script(action).unwrap().contains(&format!("if (!navigation.{can}) return false;")));
        }
        assert!(!steps("reload"));
        assert!(!steps("open"));
        assert!(!did_step("false"));
        assert!(did_step("true"));
    }

    #[test]
    fn the_mouse_buttons_only_cancel_the_browsers_step() {
        assert!(MOUSE_HISTORY_SCRIPT.contains("e.preventDefault()"));
        assert!(!MOUSE_HISTORY_SCRIPT.contains("back()"));
    }
}
