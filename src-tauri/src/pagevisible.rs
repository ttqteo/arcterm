// A minimized or hidden window's page is hidden too. WebView2 learns that only from its controller's IsVisible, and wry
// never sets it when the window is minimized or hidden (its parent subclass only skips the resize on SIZE_MINIMIZED), so
// on Windows the page kept rendering as if shown: on 2026-12-01, minimized under 8 working agents, the renderer used 47%
// of a core and the GPU process 16%, more than shown. follow_window tells WebView2 at each change of the window, and the
// page then reads `document.visibilityState === "hidden"`: Chromium stops its frames (requestAnimationFrame, style,
// paint, compositing), and every guard the page already keeps for a hidden page (written for WKWebView, which hides a
// minimized page on its own) holds on Windows too.
//
// The page is hidden the same way while nobody can see the screen: the session is locked, or its display is off. Left
// shown there, the page only drew slower: from 2026-12-13 to 12-14 it held ~500 slow frames per 10 minutes and the
// renderer 5.5-10% of a core and the GPU process 2-4% through a dark display (window in focus, no lock screen) and
// through a lock screen, against 2.0-2.8% with no frames held. The session tells each followed window of both, and
// neither covers the other: WTS_SESSION_LOCK / WTS_SESSION_UNLOCK for the lock, which leaves the display on, and
// GUID_SESSION_DISPLAY_STATUS for the display, which the power plan turns off with no lock at all. The session's display
// status, not GUID_CONSOLE_DISPLAY_STATE: Microsoft asks a user-mode app for the session's, and over Remote Desktop the
// console's monitor going dark says nothing of the screen the person is looking at. A dimmed display still shows the
// window, so its page keeps drawing.
//
// A window only covered by other windows keeps its page shown: no signal for it is both cheap and safe. Chromium's own
// occlusion tracking inside WebView2 knows (it slows the page's frames) but WebView2 does not tell the app; DWM's
// cloaking covers only a window on another virtual desktop; and working it out here means hooking every window's moves
// on the desktop and subtracting rectangles, where one wrong answer leaves a blank page on screen.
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

/// Set by a Final stage (scripts/cdp/final-verify.mjs) for its dev app: the page stays shown whatever its window and the
/// session do, so a screenshot taken while the window is minimized still gets a frame.
pub const KEEP_SHOWN_ENV: &str = "ARC_KEEP_PAGE_SHOWN";

/// Whether the page follows its window, from KEEP_SHOWN_ENV's value.
#[cfg_attr(not(windows), allow(dead_code))]
fn follows_window(keep_shown: Option<&str>) -> bool {
    keep_shown.map_or(true, |v| v.trim().is_empty() || v.trim() == "0")
}

/// What decides whether a window's page shows: the window, and the session it is in.
#[cfg_attr(not(windows), allow(dead_code))]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Seen {
    window_visible: bool,
    minimized: bool,
    /// from WTS_SESSION_LOCK to WTS_SESSION_UNLOCK
    locked: bool,
    /// GUID_SESSION_DISPLAY_STATUS says off
    display_off: bool,
}

#[cfg_attr(not(windows), allow(dead_code))]
impl Seen {
    /// Why the page is hidden, None when it shows: it shows only while its window is shown and not minimized, the
    /// session is not locked and its display is not off. The window's own state is named first, as it outlasts the
    /// session's.
    fn hidden_by(self) -> Option<&'static str> {
        if !self.window_visible || self.minimized {
            Some("window minimized or hidden")
        } else if self.locked {
            Some("screen locked")
        } else if self.display_off {
            Some("display off")
        } else {
            None
        }
    }
}

/// The visibility to give the page, None when it already has it.
#[cfg_attr(not(windows), allow(dead_code))]
fn next_visibility(last: Option<bool>, seen: Seen) -> Option<bool> {
    let shows = seen.hidden_by().is_none();
    (last != Some(shows)).then_some(shows)
}

/// Whether a GUID_SESSION_DISPLAY_STATUS value says the display is off: 0 off, 1 on, 2 dimmed. A dimmed display still
/// shows the window.
#[cfg_attr(not(windows), allow(dead_code))]
fn display_off(status: u32) -> bool {
    status == 0
}

#[cfg(windows)]
mod imp {
    use super::*;
    use std::cell::Cell;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Controller, COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC,
    };
    use windows::Win32::Foundation::{HANDLE, HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::Power::{
        RegisterPowerSettingNotification, UnregisterPowerSettingNotification, HPOWERNOTIFY, POWERBROADCAST_SETTING,
    };
    use windows::Win32::System::RemoteDesktop::{
        WTSRegisterSessionNotification, WTSUnRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION,
    };
    use windows::Win32::System::SystemServices::GUID_SESSION_DISPLAY_STATUS;
    use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, IsIconic, IsWindowVisible, DEVICE_NOTIFY_WINDOW_HANDLE, PBT_POWERSETTINGCHANGE, WM_DESTROY,
        WM_NCDESTROY, WM_POWERBROADCAST, WM_WINDOWPOSCHANGED, WM_WTSSESSION_CHANGE, WTS_SESSION_LOCK, WTS_SESSION_UNLOCK,
    };

    // any number of ours; wry's parent subclass uses its own id and proc
    const SUBCLASS_ID: usize = 0x0a7c_5eef;

    struct Follow {
        controller: ICoreWebView2Controller,
        label: String,
        last: Cell<Option<bool>>,
        // a window opens while the person uses the session, so it starts unlocked: one opened behind a lock screen
        // draws until the unlock, as every window did before
        locked: Cell<bool>,
        // the registration answers at once with the display's status
        display_off: Cell<bool>,
        // what to unregister when the window goes
        lock_events: Cell<bool>,
        display_events: Cell<Option<HPOWERNOTIFY>>,
    }

    impl Follow {
        // on the window's own (the main) thread: the subclass and with_webview both run there
        unsafe fn sync(&self, hwnd: HWND) {
            let seen = Seen {
                window_visible: unsafe { IsWindowVisible(hwnd) }.as_bool(),
                minimized: unsafe { IsIconic(hwnd) }.as_bool(),
                locked: self.locked.get(),
                display_off: self.display_off.get(),
            };
            let Some(shows) = next_visibility(self.last.get(), seen) else {
                return;
            };
            if let Err(e) = unsafe { self.controller.SetIsVisible(shows) } {
                log_line(&format!("[tauri] {} page visibility not set: {e}", self.label));
                return;
            }
            let was = self.last.replace(Some(shows));
            // the first is the window's state at install, not a change
            if was.is_none() {
                return;
            }
            let change = seen.hidden_by().map_or("shown".to_string(), |why| format!("hidden ({why})"));
            log_line(&format!("[tauri] {} page {change}", self.label));
            // Hiding the page's window took the keyboard focus off it (Windows hands it to the parent). A window that
            // left the foreground gets it back through its activation, where wry moves it into the page; one that never
            // left (a display that went dark and came back) gets no activation, so the page takes it here, as wry does
            if shows && unsafe { GetForegroundWindow() } == hwnd {
                if let Err(e) = unsafe { self.controller.MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC) } {
                    log_line(&format!("[tauri] {} page shown without the keyboard focus: {e}", self.label));
                }
            }
        }

        // the session's lock and display changes come to the window's proc from here on. Without them the page still
        // follows its window.
        unsafe fn watch_session(&self, hwnd: HWND) {
            match unsafe { WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION) } {
                Ok(()) => self.lock_events.set(true),
                Err(e) => log_line(&format!("[tauri] {} page will not hide while the screen is locked: {e}", self.label)),
            }
            let display = unsafe {
                RegisterPowerSettingNotification(HANDLE(hwnd.0), &GUID_SESSION_DISPLAY_STATUS, DEVICE_NOTIFY_WINDOW_HANDLE)
            };
            match display {
                Ok(h) => self.display_events.set(Some(h)),
                Err(e) => log_line(&format!("[tauri] {} page will not hide while the display is off: {e}", self.label)),
            }
        }

        // before the window is destroyed, as both registrations ask
        unsafe fn unwatch_session(&self, hwnd: HWND) {
            if self.lock_events.replace(false) {
                if let Err(e) = unsafe { WTSUnRegisterSessionNotification(hwnd) } {
                    log_line(&format!("[tauri] {} page's lock notifications not dropped: {e}", self.label));
                }
            }
            if let Some(h) = self.display_events.take() {
                if let Err(e) = unsafe { UnregisterPowerSettingNotification(h) } {
                    log_line(&format!("[tauri] {} page's display notifications not dropped: {e}", self.label));
                }
            }
        }

        unsafe fn session_changed(&self, hwnd: HWND, change: u32) {
            let locked = match change {
                WTS_SESSION_LOCK => true,
                WTS_SESSION_UNLOCK => false,
                // a logon, a remote connect or disconnect: the lock is what it was
                _ => return,
            };
            self.locked.set(locked);
            unsafe { self.sync(hwnd) };
        }

        // the setting is the one PBT_POWERSETTINGCHANGE points at, valid for the message
        unsafe fn power_setting_changed(&self, hwnd: HWND, setting: *const POWERBROADCAST_SETTING) {
            if setting.is_null() {
                return;
            }
            let (guid, len) = unsafe { ((*setting).PowerSetting, (*setting).DataLength) };
            if guid != GUID_SESSION_DISPLAY_STATUS || (len as usize) < std::mem::size_of::<u32>() {
                return;
            }
            // Data is declared one byte long; the DWORD runs past it, inside the setting Windows sent
            let status = unsafe { (std::ptr::addr_of!((*setting).Data) as *const u32).read_unaligned() };
            self.display_off.set(display_off(status));
            unsafe { self.sync(hwnd) };
        }
    }

    // WM_WINDOWPOSCHANGED comes after every show, hide, minimize and restore, whichever call made it (ShowWindow,
    // SetWindowPos with SWP_SHOWWINDOW, the taskbar), with the window already in its new state. A lock or an unlock, and
    // the display going off, on or dim, come as WM_WTSSESSION_CHANGE and WM_POWERBROADCAST, and an unlock or the display
    // coming on shows the page in the same message.
    unsafe extern "system" fn proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        data: usize,
    ) -> LRESULT {
        let follow = data as *const Follow;
        match msg {
            WM_WINDOWPOSCHANGED => unsafe { (*follow).sync(hwnd) },
            WM_WTSSESSION_CHANGE => unsafe { (*follow).session_changed(hwnd, wparam.0 as u32) },
            WM_POWERBROADCAST if wparam.0 as u32 == PBT_POWERSETTINGCHANGE => unsafe {
                (*follow).power_setting_changed(hwnd, lparam.0 as *const POWERBROADCAST_SETTING)
            },
            WM_DESTROY => unsafe { (*follow).unwatch_session(hwnd) },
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
            log_line(&format!(
                "[tauri] {label} page stays shown when its window is minimized, the screen locks or the display goes off \
                 ({KEEP_SHOWN_ENV} is set)"
            ));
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
            let follow = Box::new(Follow {
                controller: wv.controller(),
                label,
                last: Cell::new(None),
                locked: Cell::new(false),
                display_off: Cell::new(false),
                lock_events: Cell::new(false),
                display_events: Cell::new(None),
            });
            follow.sync(hwnd);
            let label = follow.label.clone();
            let data = Box::into_raw(follow);
            if !SetWindowSubclass(hwnd, Some(proc), SUBCLASS_ID, data as usize).as_bool() {
                drop(Box::from_raw(data));
                log_line(&format!("[tauri] {label} page will not follow its window: SetWindowSubclass failed"));
                return;
            }
            // after the subclass, which hears the display's status the registration sends at once
            (*data).watch_session(hwnd);
        });
        if let Err(e) = res {
            log_line(&format!("[tauri] {} page will not follow its window: {e}", window.label()));
        }
    }
}

/// Hides the window's page while the window is minimized or hidden, the session is locked or its display is off, and
/// shows it again when all of them end (Windows; WKWebView does this itself on macOS).
#[cfg(windows)]
pub use imp::follow_window;

#[cfg(not(windows))]
pub fn follow_window(_window: &tauri::WebviewWindow) {}

#[cfg(test)]
mod tests {
    use super::*;

    // a window in use: shown, not minimized, the screen unlocked and the display on
    const IN_USE: Seen = Seen { window_visible: true, minimized: false, locked: false, display_off: false };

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
    fn the_page_shows_only_while_its_window_is_in_use_and_the_screen_can_be_seen() {
        assert_eq!(IN_USE.hidden_by(), None);
        assert_eq!(Seen { minimized: true, ..IN_USE }.hidden_by(), Some("window minimized or hidden"));
        assert_eq!(Seen { window_visible: false, ..IN_USE }.hidden_by(), Some("window minimized or hidden"));
        assert_eq!(Seen { locked: true, ..IN_USE }.hidden_by(), Some("screen locked"));
        assert_eq!(Seen { display_off: true, ..IN_USE }.hidden_by(), Some("display off"));
        // the window's own state is named over the session's, and the lock over the dark display
        let everything = Seen { window_visible: false, minimized: true, locked: true, display_off: true };
        assert_eq!(everything.hidden_by(), Some("window minimized or hidden"));
        assert_eq!(Seen { locked: true, display_off: true, ..IN_USE }.hidden_by(), Some("screen locked"));
    }

    #[test]
    fn the_page_is_told_only_of_a_change() {
        let minimized = Seen { minimized: true, ..IN_USE };
        // the first reading is always applied: the webview starts with whatever wry gave it
        assert_eq!(next_visibility(None, IN_USE), Some(true));
        assert_eq!(next_visibility(None, Seen { window_visible: false, ..IN_USE }), Some(false));
        // minimize, then the move and size messages that follow it
        assert_eq!(next_visibility(Some(true), minimized), Some(false));
        assert_eq!(next_visibility(Some(false), minimized), None);
        // hidden to the tray while minimized, then shown again still minimized: hidden all along
        assert_eq!(next_visibility(Some(false), Seen { window_visible: false, ..minimized }), None);
        assert_eq!(next_visibility(Some(false), minimized), None);
        // restored
        assert_eq!(next_visibility(Some(false), IN_USE), Some(true));
        assert_eq!(next_visibility(Some(true), IN_USE), None);
    }

    #[test]
    fn a_lock_hides_the_page_and_the_unlock_shows_it() {
        let locked = Seen { locked: true, ..IN_USE };
        assert_eq!(next_visibility(Some(true), locked), Some(false));
        // the display goes off behind the lock screen, then on again for the PIN: still hidden
        assert_eq!(next_visibility(Some(false), Seen { display_off: true, ..locked }), None);
        assert_eq!(next_visibility(Some(false), locked), None);
        assert_eq!(next_visibility(Some(false), IN_USE), Some(true));
    }

    #[test]
    fn a_dark_display_hides_the_page_and_its_return_shows_it() {
        let dark = Seen { display_off: true, ..IN_USE };
        assert_eq!(next_visibility(Some(true), dark), Some(false));
        assert_eq!(next_visibility(Some(false), IN_USE), Some(true));
        // a window opened while the display is off starts hidden
        assert_eq!(next_visibility(None, dark), Some(false));
    }

    #[test]
    fn a_window_minimized_behind_the_lock_comes_back_only_when_both_end() {
        let minimized = Seen { minimized: true, ..IN_USE };
        let locked = Seen { locked: true, ..IN_USE };
        // locked while minimized: hidden all along
        assert_eq!(next_visibility(Some(false), Seen { locked: true, ..minimized }), None);
        // unlocked first, then restored
        assert_eq!(next_visibility(Some(false), minimized), None);
        assert_eq!(next_visibility(Some(false), IN_USE), Some(true));
        // restored first (a restore can reach the window behind the lock screen), then unlocked
        assert_eq!(next_visibility(Some(false), locked), None);
        assert_eq!(next_visibility(Some(false), IN_USE), Some(true));
    }

    #[test]
    fn a_dimmed_display_still_shows_the_page() {
        assert!(display_off(0));
        assert!(!display_off(1));
        assert!(!display_off(2));
    }
}
