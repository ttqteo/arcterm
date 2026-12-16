// A minimized or hidden window's page is hidden too. WebView2 learns that only from its controller's IsVisible, and wry
// never sets it when the window is minimized or hidden (its parent subclass only skips the resize on SIZE_MINIMIZED), so
// on Windows the page kept rendering as if shown: on 2026-12-01, minimized under 8 working agents, the renderer used 47%
// of a core and the GPU process 16%, more than shown. follow_window tells WebView2 at each change of the window, and the
// page then reads `document.visibilityState === "hidden"`: Chromium stops its frames (requestAnimationFrame, style,
// paint, compositing), and every guard the page already keeps for a hidden page (written for WKWebView, which hides a
// minimized page on its own) holds on Windows too.
//
// A hidden page must keep listening: an agent's question, a run landing, an ask reaching Sidecar, a toast and the tray's
// badge all go through the page's timers (stormbatch's flush, notifysync's coalescing, the Sidecar feed's throttle).
// Chromium slows a hidden page's timers to one wake-up a second, and chained ones to one a minute after five minutes,
// and lowers its renderer's priority. browser_args turns both off for every webview of the app, so only drawing stops.
#[cfg(windows)]
use crate::applog::log_line;

/// The environment variable WebView2 reads its browser arguments from when a webview's environment is created.
pub const ARGS_ENV: &str = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";

/// What keeps a hidden page's timers and renderer at a shown page's pace.
const KEEP_LISTENING: [&str; 2] = ["--disable-background-timer-throttling", "--disable-renderer-backgrounding"];

/// wry's own arguments when it is given none. WebView2 takes the environment's arguments over the ones wry passes, so
/// they are carried here unless the launch disabled features of its own.
const WRY_DEFAULT: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection";

/// The browser arguments for this launch: what it already set (a DevTools port, a person's own switches), wry's
/// default features unless it names its own, and KEEP_LISTENING, each once.
pub fn browser_args(existing: Option<&str>) -> String {
    let mut args: Vec<&str> = existing.unwrap_or("").split_whitespace().collect();
    if !args.iter().any(|a| a.starts_with("--disable-features")) {
        args.insert(0, WRY_DEFAULT);
    }
    for flag in KEEP_LISTENING {
        if !args.contains(&flag) {
            args.push(flag);
        }
    }
    args.join(" ")
}

/// Set by a Final stage (scripts/cdp/final-verify.mjs) for its dev app: the page stays shown whatever its window does, so
/// a screenshot taken while the window is minimized still gets a frame.
pub const KEEP_SHOWN_ENV: &str = "ARC_KEEP_PAGE_SHOWN";

/// Whether the page follows its window, from KEEP_SHOWN_ENV's value.
#[cfg_attr(not(windows), allow(dead_code))]
fn follows_window(keep_shown: Option<&str>) -> bool {
    keep_shown.map_or(true, |v| v.trim().is_empty() || v.trim() == "0")
}

/// Whether the page shows: its window is shown and not minimized.
#[cfg_attr(not(windows), allow(dead_code))]
fn page_shows(window_visible: bool, minimized: bool) -> bool {
    window_visible && !minimized
}

/// The visibility to give the page, None when it already has it.
#[cfg_attr(not(windows), allow(dead_code))]
fn next_visibility(last: Option<bool>, window_visible: bool, minimized: bool) -> Option<bool> {
    let shows = page_shows(window_visible, minimized);
    (last != Some(shows)).then_some(shows)
}

#[cfg(windows)]
mod imp {
    use super::*;
    use std::cell::Cell;
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{IsIconic, IsWindowVisible, WM_NCDESTROY, WM_WINDOWPOSCHANGED};

    // any number of ours; wry's parent subclass uses its own id and proc
    const SUBCLASS_ID: usize = 0x0a7c_5eef;

    struct Follow {
        controller: ICoreWebView2Controller,
        label: String,
        last: Cell<Option<bool>>,
    }

    impl Follow {
        // on the window's own (the main) thread: the subclass and with_webview both run there
        unsafe fn sync(&self, hwnd: HWND) {
            let visible = unsafe { IsWindowVisible(hwnd) }.as_bool();
            let minimized = unsafe { IsIconic(hwnd) }.as_bool();
            let Some(shows) = next_visibility(self.last.get(), visible, minimized) else {
                return;
            };
            match unsafe { self.controller.SetIsVisible(shows) } {
                Ok(()) => {
                    // the first is the window's state at install, not a change
                    if self.last.get().is_some() {
                        log_line(&format!(
                            "[tauri] {} page {}",
                            self.label,
                            if shows { "shown" } else { "hidden (window minimized or hidden)" }
                        ));
                    }
                    self.last.set(Some(shows));
                }
                Err(e) => log_line(&format!("[tauri] {} page visibility not set: {e}", self.label)),
            }
        }
    }

    // WM_WINDOWPOSCHANGED comes after every show, hide, minimize and restore, whichever call made it (ShowWindow,
    // SetWindowPos with SWP_SHOWWINDOW, the taskbar), with the window already in its new state
    unsafe extern "system" fn proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        data: usize,
    ) -> LRESULT {
        match msg {
            WM_WINDOWPOSCHANGED => unsafe { (*(data as *const Follow)).sync(hwnd) },
            WM_NCDESTROY => unsafe {
                let _ = RemoveWindowSubclass(hwnd, Some(proc), SUBCLASS_ID);
                drop(Box::from_raw(data as *mut Follow));
            },
            _ => {}
        }
        unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
    }

    pub fn follow_window(window: &tauri::WebviewWindow) {
        let label = window.label().to_string();
        if !follows_window(std::env::var(KEEP_SHOWN_ENV).ok().as_deref()) {
            log_line(&format!("[tauri] {label} page stays shown when its window is minimized ({KEEP_SHOWN_ENV} is set)"));
            return;
        }
        let hwnd = match window.hwnd() {
            Ok(h) => h,
            Err(e) => {
                log_line(&format!("[tauri] {label} page will not follow its window: {e}"));
                return;
            }
        };
        // a handle is not Send: the closure runs on the main thread and rebuilds it there
        let raw = hwnd.0 as isize;
        let res = window.with_webview(move |wv| unsafe {
            let hwnd = HWND(raw as *mut core::ffi::c_void);
            let follow = Box::new(Follow { controller: wv.controller(), label, last: Cell::new(None) });
            follow.sync(hwnd);
            let label = follow.label.clone();
            let data = Box::into_raw(follow);
            if !SetWindowSubclass(hwnd, Some(proc), SUBCLASS_ID, data as usize).as_bool() {
                drop(Box::from_raw(data));
                log_line(&format!("[tauri] {label} page will not follow its window: SetWindowSubclass failed"));
            }
        });
        if let Err(e) = res {
            log_line(&format!("[tauri] {} page will not follow its window: {e}", window.label()));
        }
    }
}

/// Hides the window's page while the window is minimized or hidden, and shows it again with the window (Windows; WKWebView
/// does this itself on macOS).
#[cfg(windows)]
pub use imp::follow_window;

#[cfg(not(windows))]
pub fn follow_window(_window: &tauri::WebviewWindow) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_launch_with_no_arguments_gets_wry_defaults_and_keeps_listening() {
        assert_eq!(
            browser_args(None),
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
             --disable-background-timer-throttling --disable-renderer-backgrounding"
        );
        assert_eq!(browser_args(Some("  ")), browser_args(None));
    }

    #[test]
    fn a_launch_keeps_its_own_arguments() {
        assert_eq!(
            browser_args(Some("--remote-debugging-port=9222")),
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port=9222 \
             --disable-background-timer-throttling --disable-renderer-backgrounding"
        );
        // a person's own feature list is theirs: wry's is not added beside it
        assert_eq!(
            browser_args(Some("--disable-features=Foo --disable-gpu")),
            "--disable-features=Foo --disable-gpu \
             --disable-background-timer-throttling --disable-renderer-backgrounding"
        );
    }

    #[test]
    fn arguments_already_there_are_not_added_twice() {
        let once = browser_args(Some("--remote-debugging-port=9222"));
        assert_eq!(browser_args(Some(&once)), once);
    }

    #[test]
    fn a_final_stage_keeps_the_page_shown() {
        assert!(follows_window(None));
        assert!(follows_window(Some("")));
        assert!(follows_window(Some("0")));
        assert!(!follows_window(Some("1")));
    }

    #[test]
    fn the_page_shows_only_with_its_window_shown_and_not_minimized() {
        assert!(page_shows(true, false));
        assert!(!page_shows(true, true));
        assert!(!page_shows(false, false));
        assert!(!page_shows(false, true));
    }

    #[test]
    fn the_page_is_told_only_of_a_change() {
        // the first reading is always applied: the webview starts with whatever wry gave it
        assert_eq!(next_visibility(None, true, false), Some(true));
        assert_eq!(next_visibility(None, false, false), Some(false));
        // minimize, then the move and size messages that follow it
        assert_eq!(next_visibility(Some(true), true, true), Some(false));
        assert_eq!(next_visibility(Some(false), true, true), None);
        // hidden to the tray while minimized, then shown again still minimized: hidden all along
        assert_eq!(next_visibility(Some(false), false, true), None);
        assert_eq!(next_visibility(Some(false), true, true), None);
        // restored
        assert_eq!(next_visibility(Some(false), true, false), Some(true));
        assert_eq!(next_visibility(Some(true), true, false), None);
    }
}
