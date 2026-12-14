//! File windows (spec 2026-12-14-file-window-design.md): any number of windows, each reading one file (Preview, Source or
//! Diff) beside the person's work, on a second screen or over another app. Their page (filewindow.html) boots no cockpit;
//! this file is only the windows, modeled on sidecar.rs: `open_file_window` builds one hidden on `filewindow.html?<query>`
//! (the query is the file and the view, built by the page that opens it), places it, then shows and focuses it.
//!
//! Each window is labelled `file-window-<n>`, `n` counting up for as long as arcterm runs. A window opens where the
//! newest open one is, 24 logical px down and right of it and pinned as it is, so it does not hide the first; with none
//! open, where the last file window closed (its frame and pin, kept in file-window-frame.json in the app config dir) when
//! that frame is still on a screen; else 880x1000 logical px, cut to 90% of the screen, centred on the main window's. The
//! page learns it opened pinned from `pinned=1` in its query, and `file_window_pin` is the pin, so Rust knows each
//! window's for the record.
//!
//! File windows are not saved: they close with the main window (as Sidecar does) and a restart opens none. Only the
//! record of the last one closed outlives them.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard};

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, Window, WindowEvent,
};

use crate::applog::log_line;
use crate::winframe::{self, Frame, Seen};

const LABEL_PREFIX: &str = "file-window-";
// the page the window is built on, and its path in a frame's url (a dev build's localhost:5174 and a packaged
// tauri.localhost alike), which file_window_pids looks for
const PAGE: &str = "filewindow.html";
const PAGE_PATH: &str = "/filewindow.html";

// until the page sets its own (<file name> · arcterm); the dev app shares the packaged app's taskbar and Alt+Tab, so its
// title tells the two apart
const TITLE: &str = if cfg!(debug_assertions) {
    "arcterm file (dev)"
} else {
    "arcterm file"
};

// logical px: the smallest the person can drag it to, and the size a first open takes on a screen that fits it
const MIN_SIZE: (f64, f64) = (360.0, 300.0);
const FIRST_SIZE: (f64, f64) = (880.0, 1000.0);
// a first open never takes more than this much of the screen it is centred on
const FIRST_SHARE: f64 = 0.9;
// logical px: how far down and right of the newest open window a new one opens
const OFFSET: f64 = 24.0;

// the dev app shares the packaged app's identifier, and so its config dir: a record of its own keeps a quit dev window
// from moving the installed arcterm's (winframe.rs and sidecar.rs do the same)
const FILE: &str = if cfg!(debug_assertions) {
    "file-window-frame-dev.json"
} else {
    "file-window-frame.json"
};

// a screen's work area (x, y, width, height) in physical pixels, the taskbar and the menu bar left out
type Screen = (i32, i32, u32, u32);

// two quick opens must not both read "the newest open window" before either has registered its own
static OPENING: Mutex<()> = Mutex::new(());
static LABELS: Labels = Labels::new();
static STATE: Mutex<State> = Mutex::new(State::new());

/// The labels of the windows, counting up from 1 and never handing one out twice.
pub struct Labels {
    next: AtomicU32,
}

impl Labels {
    pub const fn new() -> Self {
        Labels {
            next: AtomicU32::new(1),
        }
    }

    pub fn next(&self) -> String {
        format!("{LABEL_PREFIX}{}", self.next.fetch_add(1, Ordering::SeqCst))
    }
}

/// Whether a window's label is a file window's: `file-window-` and a number.
pub fn is_file_window(label: &str) -> bool {
    label
        .strip_prefix(LABEL_PREFIX)
        .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
}

/// The page's url: the query the opener built, then `pinned=1` when the window opens pinned and `frame=mac` on macOS
/// (the page leaves the traffic lights their room and draws no window buttons of its own).
pub fn page_url(query: &str, pinned: bool, mac: bool) -> String {
    let query = query.trim_start_matches('?');
    let mut parts: Vec<&str> = Vec::new();
    if !query.is_empty() {
        parts.push(query);
    }
    if pinned {
        parts.push("pinned=1");
    }
    if mac {
        parts.push("frame=mac");
    }
    if parts.is_empty() {
        PAGE.to_string()
    } else {
        format!("{PAGE}?{}", parts.join("&"))
    }
}

/// The newest open file window, as a new one takes its place from it: its frame (physical px), its pin, and the scale
/// of the screen it is on.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Open {
    pub frame: Frame,
    pub pinned: bool,
    pub scale: f64,
}

/// Where a window goes, and whether it opens pinned.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Placed {
    pub frame: Frame,
    pub pinned: bool,
}

fn good_scale(scale: f64) -> f64 {
    if scale.is_finite() && scale > 0.0 {
        scale
    } else {
        1.0
    }
}

/// `frame` moved OFFSET logical px (times `scale`, the scale of the screen it is on) down and right. A maximized newest
/// window gives the frame under it, and the new one is not maximized: an offset of a full-screen window is no place.
pub fn offset_frame(frame: Frame, scale: f64) -> Frame {
    let d = (OFFSET * good_scale(scale)).round() as i32;
    Frame {
        x: frame.x.saturating_add(d),
        y: frame.y.saturating_add(d),
        maximized: false,
        ..frame
    }
}

/// The frame a first open takes on a screen, in physical pixels: FIRST_SIZE (logical, so `scale` converts it) cut to 90%
/// of the screen's work area where it does not fit, and centred on it.
pub fn first_frame(screen: Screen, scale: f64) -> Frame {
    let scale = good_scale(scale);
    let (sx, sy, sw, sh) = screen;
    let w = (FIRST_SIZE.0 * scale).min(sw as f64 * FIRST_SHARE).round() as u32;
    let h = (FIRST_SIZE.1 * scale).min(sh as f64 * FIRST_SHARE).round() as u32;
    Frame {
        x: sx + (sw.saturating_sub(w) / 2) as i32,
        y: sy + (sh.saturating_sub(h) / 2) as i32,
        width: w,
        height: h,
        maximized: false,
    }
}

/// Where a new window goes (the spec's "Keep on top"): beside the newest open one, pinned as it is; else back where the
/// last one closed, with its pin, when that frame overlaps a screen there now; else the first-open frame on the main
/// window's screen (`scales` run with `screens`), not pinned. None when no screen is known and nothing is open: the
/// window takes the system's place.
pub fn place_for(
    newest: Option<Open>,
    record: Option<Record>,
    main_centre: Option<(i32, i32)>,
    screens: &[Screen],
    scales: &[f64],
) -> Option<Placed> {
    if let Some(open) = newest {
        return Some(Placed {
            frame: offset_frame(open.frame, open.scale),
            pinned: open.pinned,
        });
    }
    if let Some(record) = record {
        if winframe::on_screen(&record.frame(), screens) {
            return Some(Placed {
                frame: record.frame(),
                pinned: record.pinned,
            });
        }
    }
    let index = crate::sidecar::main_screen(main_centre, screens)?;
    let scale = scales.get(index).copied().unwrap_or(1.0);
    Some(Placed {
        frame: first_frame(screens[index], scale),
        pinned: false,
    })
}

/// What is kept of the last file window closed (file-window-frame.json): its frame, as the person's last move or resize
/// left it (a maximized window's is the frame under it, with the flag), and its pin. Flat, so `maximized` and `pinned`
/// may be left out of a file and read as false.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Record {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    #[serde(default)]
    maximized: bool,
    #[serde(default)]
    pub pinned: bool,
}

impl Record {
    pub fn new(frame: Frame, pinned: bool) -> Self {
        Record {
            x: frame.x,
            y: frame.y,
            width: frame.width,
            height: frame.height,
            maximized: frame.maximized,
            pinned,
        }
    }

    pub fn frame(&self) -> Frame {
        Frame {
            x: self.x,
            y: self.y,
            width: self.width,
            height: self.height,
            maximized: self.maximized,
        }
    }
}

/// A record from a file's text; None when it is not one, or has no size to show.
fn parse(text: &str) -> Option<Record> {
    serde_json::from_str::<Record>(text)
        .ok()
        .filter(|r| r.width > 0 && r.height > 0)
}

struct Entry {
    label: String,
    // None until the window has been placed or has moved or resized once
    frame: Option<Frame>,
    pinned: bool,
}

/// The open file windows, oldest first, each with the frame its last move or resize left and its pin; and the record the
/// last one closed became.
struct State {
    open: Vec<Entry>,
    last: Option<Record>,
}

impl State {
    const fn new() -> Self {
        State {
            open: Vec::new(),
            last: None,
        }
    }

    fn entry(&mut self, label: &str) -> Option<&mut Entry> {
        self.open.iter_mut().find(|e| e.label == label)
    }

    fn add(&mut self, label: &str, pinned: bool) {
        self.open.push(Entry {
            label: label.to_string(),
            frame: None,
            pinned,
        });
    }

    // a window whose build failed
    fn forget(&mut self, label: &str) {
        self.open.retain(|e| e.label != label);
    }

    fn placed(&mut self, label: &str, frame: Frame) {
        if let Some(e) = self.entry(label) {
            e.frame = Some(frame);
        }
    }

    fn seen(&mut self, label: &str, seen: Seen) {
        if let Some(e) = self.entry(label) {
            e.frame = winframe::next_frame(e.frame, seen);
        }
    }

    fn pin(&mut self, label: &str, pinned: bool) {
        if let Some(e) = self.entry(label) {
            e.pinned = pinned;
        }
    }

    /// The newest open window that has a frame: its label, frame and pin.
    fn newest(&self) -> Option<(String, Frame, bool)> {
        self.open
            .iter()
            .rev()
            .find_map(|e| e.frame.map(|f| (e.label.clone(), f, e.pinned)))
    }

    /// The window is gone: what it kept becomes the record, which is returned to be written. None for a window nobody
    /// added, or one that never had a frame; the record stays as it was.
    fn close(&mut self, label: &str) -> Option<Record> {
        let at = self.open.iter().position(|e| e.label == label)?;
        let gone = self.open.remove(at);
        let record = Record::new(gone.frame?, gone.pinned);
        self.last = Some(record);
        Some(record)
    }
}

// a poisoned lock still holds the windows kept: the events must not stop recording them
fn state() -> MutexGuard<'static, State> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

fn note(what: &str, result: tauri::Result<()>) {
    if let Err(e) = result {
        log_line(&format!("[filewindow] {what} failed: {e}"));
    }
}

// read the window as it is now and keep it. The state is locked only after the window is read: reading it from another
// thread than the main one waits on the main thread, which may be waiting on the lock in an event of its own.
fn sample(app: &AppHandle, label: &str) {
    let Some(win) = app.get_webview_window(label) else {
        return;
    };
    let Some(seen) = winframe::seen(&win) else {
        return;
    };
    state().seen(label, seen);
}

fn read(app: &AppHandle) -> Option<Record> {
    let path = crate::bench::config_dir(app)?.join(FILE);
    match std::fs::read_to_string(&path) {
        Ok(text) => {
            let record = parse(&text);
            if record.is_none() {
                log_line(&format!("[filewindow] {FILE} is not a record; ignoring it"));
            }
            record
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => {
            log_line(&format!("[filewindow] reading {FILE} failed: {e}"));
            None
        }
    }
}

fn write(app: &AppHandle, record: &Record) {
    let Some(dir) = crate::bench::config_dir(app) else {
        return;
    };
    let written = std::fs::create_dir_all(&dir).and_then(|_| {
        std::fs::write(
            dir.join(FILE),
            serde_json::to_string(record).unwrap_or_default(),
        )
    });
    if let Err(e) = written {
        log_line(&format!("[filewindow] saving {FILE} failed: {e}"));
    }
}

// the record of the last window closed: in memory this launch, else the file
fn last_closed(app: &AppHandle) -> Option<Record> {
    let kept = state().last;
    kept.or_else(|| read(app))
}

fn newest_open(app: &AppHandle) -> Option<Open> {
    let (label, frame, pinned) = state().newest()?;
    let scale = app
        .get_webview_window(&label)
        .and_then(|w| w.scale_factor().ok())
        .unwrap_or(1.0);
    Some(Open {
        frame,
        pinned,
        scale,
    })
}

/// The window draws its own title bar, as Sidecar's does. On Windows and Linux it has no frame at all and the page draws
/// the window buttons too. On macOS it keeps the native frame with the title bar laid over the page: a frameless window
/// there has square corners, no shadow and no traffic lights. The page learns which from `frame=mac` in its query.
/// A link with target=_blank or a window.open goes to the default browser, as the main window's do.
fn builder<'a>(
    app: &'a AppHandle,
    label: &str,
    url: &str,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App(url.into()))
        .title(TITLE)
        .inner_size(FIRST_SIZE.0, FIRST_SIZE.1)
        .min_inner_size(MIN_SIZE.0, MIN_SIZE.1)
        .resizable(true)
        .on_new_window(|url, _| {
            crate::commands::open_external(url.to_string());
            tauri::webview::NewWindowResponse::Deny
        });
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        // Sidecar's and the main window's place for them: the title bars are 38 px tall on a Mac
        .traffic_light_position(tauri::LogicalPosition::new(16.0, 21.0));
    #[cfg(not(target_os = "macos"))]
    let builder = builder.decorations(false);
    builder
}

// The window at its frame. The position goes first, so the window takes the scale of the screen it lands on before its
// physical size is set (screens of different scale make a logical position ambiguous).
fn put(win: &WebviewWindow, frame: Frame) {
    note(
        "setting the position",
        win.set_position(PhysicalPosition::new(frame.x, frame.y)),
    );
    note(
        "setting the size",
        win.set_size(PhysicalSize::new(frame.width, frame.height)),
    );
    if frame.maximized {
        note("maximizing", win.maximize());
    }
}

fn open_window(app: &AppHandle, query: &str) -> Result<String, String> {
    let _one_at_a_time = OPENING.lock().unwrap_or_else(|e| e.into_inner());
    let label = LABELS.next();
    let newest = newest_open(app);
    let record = if newest.is_none() {
        last_closed(app)
    } else {
        None
    };
    let (screens, scales) = crate::sidecar::screens_of(app).unwrap_or_else(|e| {
        log_line(&format!(
            "[filewindow] reading the screens failed: {e}; opening at the system's place"
        ));
        (Vec::new(), Vec::new())
    });
    let placed = place_for(
        newest,
        record,
        crate::sidecar::main_centre(app),
        &screens,
        &scales,
    );
    let pinned = placed.is_some_and(|p| p.pinned);
    let url = page_url(query, pinned, cfg!(target_os = "macos"));
    // registered before it is built, so the moves and resizes its placing raises are kept
    state().add(&label, pinned);
    let win = match builder(app, &label, &url).visible(false).build() {
        Ok(win) => win,
        Err(e) => {
            state().forget(&label);
            let msg = format!("opening a file window failed: {e}");
            log_line(&format!("[filewindow] {msg}"));
            return Err(msg);
        }
    };
    // minimized or hidden, its page says so (document.hidden), and its change polling stops until it shows
    crate::pagevisible::follow_window(&win);
    match placed {
        Some(placed) => {
            put(&win, placed.frame);
            state().placed(&label, placed.frame);
            log_line(&format!(
                "[filewindow] {label}: {}x{} at {},{}{}",
                placed.frame.width,
                placed.frame.height,
                placed.frame.x,
                placed.frame.y,
                if pinned { ", pinned" } else { "" }
            ));
        }
        None => log_line(&format!(
            "[filewindow] {label}: no screen is known; opening at the system's place"
        )),
    }
    if pinned {
        note("pinning", win.set_always_on_top(true));
    }
    if let Err(e) = win.show() {
        // a window nobody can see would stay open, and take the newest's place for the next one
        let _ = win.destroy();
        let msg = format!("showing a file window failed: {e}");
        log_line(&format!("[filewindow] {msg}"));
        return Err(msg);
    }
    // read once placed: a window set to the frame it already had raises no move or resize
    sample(app, &label);
    note("focusing", win.set_focus());
    Ok(label)
}

/// Open a file window on `filewindow.html?<query>` and answer its label. A new window each time, so several can be open.
// async: Tauri builds a window from a synchronous command on the main thread, which deadlocks on Windows
#[tauri::command]
pub async fn open_file_window(app: AppHandle, query: String) -> Result<String, String> {
    open_window(&app, &query)
}

/// Keep the calling file window on top of other windows, or not; kept with the window for the record. A host command
/// rather than a window call, so the capability grants no `set-always-on-top`.
#[tauri::command]
pub fn file_window_pin(window: WebviewWindow, pinned: bool) -> Result<(), String> {
    let label = window.label().to_string();
    if !is_file_window(&label) {
        return Err(format!("{label} is not a file window"));
    }
    window.set_always_on_top(pinned).map_err(|e| {
        let msg = format!("pinning {label} failed: {e}");
        log_line(&format!("[filewindow] {msg}"));
        msg
    })?;
    state().pin(&label, pinned);
    Ok(())
}

/// The pids of the processes that draw a file window's page, for the scenario's RAM step: on Windows the WebView2
/// renderers running a frame of filewindow.html, on macOS the WebContent process of each file window's WKWebView. Empty
/// with no file window open, and where the platform lists none (sidecar.rs `sidecar_pids` says when).
#[tauri::command]
pub async fn file_window_pids(app: AppHandle) -> Result<Vec<u32>, String> {
    let mut pids = Vec::new();
    for (label, win) in app.webview_windows() {
        if is_file_window(&label) {
            pids.extend(crate::sidecar::renderer_pids(&win, PAGE_PATH).await?);
        }
    }
    // Windows lists the renderers of every window to each one asked
    pids.sort_unstable();
    pids.dedup();
    Ok(pids)
}

/// The window events file windows care about, from main.rs's one handler. The main window destroyed (not hidden to the
/// tray icon: that is a CloseRequested the host turns into a hide) closes every file window, as it closes Sidecar. A file
/// window's moves and resizes keep its frame, and when it is destroyed, by the person or by the main window, what it kept
/// becomes the record.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let label = window.label();
    if label == crate::MAIN_WINDOW_LABEL {
        if matches!(event, WindowEvent::Destroyed) {
            close_with_main(window.app_handle());
        }
        return;
    }
    if !is_file_window(label) {
        return;
    }
    match event {
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => sample(window.app_handle(), label),
        WindowEvent::Destroyed => {
            let record = state().close(label);
            if let Some(record) = record {
                write(window.app_handle(), &record);
            }
        }
        _ => {}
    }
}

// destroy(), not close(): the person's own close is a CloseRequested, and this is not that. Queued to run after the main
// window's event is through: a window torn down from another window's event tears down what is dispatching.
fn close_with_main(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        for (label, win) in handle.webview_windows() {
            if is_file_window(&label) {
                log_line(&format!(
                    "[filewindow] the main window is gone: closing {label}"
                ));
                let _ = win.destroy();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    // physical work areas: a 2940x1912 laptop panel, a 1366x728 small one, and a 4K screen to the laptop's right
    const LAPTOP: Screen = (0, 0, 2940, 1912);
    const SMALL: Screen = (0, 0, 1366, 728);
    const FOUR_K: Screen = (2940, 0, 3840, 2160);

    fn frame(x: i32, y: i32, width: u32, height: u32) -> Frame {
        Frame {
            x,
            y,
            width,
            height,
            maximized: false,
        }
    }

    fn seen(x: i32, y: i32, width: u32, height: u32) -> Seen {
        Seen {
            x,
            y,
            width,
            height,
            maximized: false,
            minimized: false,
            fullscreen: false,
        }
    }

    fn open(frame: Frame, pinned: bool, scale: f64) -> Open {
        Open {
            frame,
            pinned,
            scale,
        }
    }

    // the dev app shares the packaged app's identifier, so the same config dir: it keeps a record of its own
    #[test]
    fn a_dev_build_keeps_its_own_record_file() {
        assert_eq!(FILE, "file-window-frame-dev.json");
    }

    #[test]
    fn labels_count_up_and_are_not_reused() {
        let labels = Labels::new();
        assert_eq!(labels.next(), "file-window-1");
        assert_eq!(labels.next(), "file-window-2");
        assert_eq!(labels.next(), "file-window-3");
        // a counter of its own starts again; the app's is one static that only counts up
        assert_eq!(Labels::new().next(), "file-window-1");
    }

    #[test]
    fn only_file_window_labels_are_file_windows() {
        assert!(is_file_window("file-window-1"));
        assert!(is_file_window("file-window-12"));
        assert!(!is_file_window("main"));
        assert!(!is_file_window("sidecar"));
        assert!(!is_file_window("tray-1"));
        assert!(!is_file_window("file-window"));
    }

    #[test]
    fn the_page_url_carries_the_query_the_pin_and_the_mac_frame() {
        assert_eq!(
            page_url("path=a.md&view=source&line=3", false, false),
            "filewindow.html?path=a.md&view=source&line=3"
        );
        assert_eq!(
            page_url("path=a.md", true, false),
            "filewindow.html?path=a.md&pinned=1"
        );
        assert_eq!(
            page_url("path=a.md", false, true),
            "filewindow.html?path=a.md&frame=mac"
        );
        assert_eq!(
            page_url("path=a.md", true, true),
            "filewindow.html?path=a.md&pinned=1&frame=mac"
        );
    }

    #[test]
    fn the_page_url_without_a_query_has_no_stray_ampersand() {
        assert_eq!(page_url("", false, false), "filewindow.html");
        assert_eq!(page_url("", true, false), "filewindow.html?pinned=1");
        assert_eq!(
            page_url("", true, true),
            "filewindow.html?pinned=1&frame=mac"
        );
        // a query given with its question mark does not get a second one
        assert_eq!(
            page_url("?path=a.md", true, false),
            "filewindow.html?path=a.md&pinned=1"
        );
    }

    #[test]
    fn a_second_window_opens_24_logical_px_down_and_right_of_the_newest() {
        let newest = open(frame(100, 80, 880, 1000), false, 1.0);
        let placed = place_for(Some(newest), None, None, &[LAPTOP], &[1.0]).unwrap();
        assert_eq!(placed.frame, frame(124, 104, 880, 1000));
        assert!(!placed.pinned);
    }

    #[test]
    fn the_offset_is_24_logical_px_times_the_screens_scale() {
        let newest = open(frame(100, 80, 1320, 1500), false, 1.5);
        let placed = place_for(Some(newest), None, None, &[LAPTOP], &[1.5]).unwrap();
        // 24 x 1.5
        assert_eq!(placed.frame, frame(136, 116, 1320, 1500));
        let at_two = open(frame(100, 80, 1760, 2000), false, 2.0);
        let placed = place_for(Some(at_two), None, None, &[LAPTOP], &[2.0]).unwrap();
        assert_eq!(placed.frame, frame(148, 128, 1760, 2000));
    }

    #[test]
    fn a_scale_that_is_not_a_number_counts_as_one() {
        for bad in [0.0, -1.0, f64::NAN, f64::INFINITY] {
            let newest = open(frame(10, 10, 880, 1000), false, bad);
            let placed = place_for(Some(newest), None, None, &[LAPTOP], &[1.0]).unwrap();
            assert_eq!(placed.frame, frame(34, 34, 880, 1000), "scale {bad}");
        }
    }

    #[test]
    fn a_second_window_is_pinned_as_the_newest_is() {
        let pinned = open(frame(100, 80, 880, 1000), true, 1.0);
        assert!(
            place_for(Some(pinned), None, None, &[LAPTOP], &[1.0])
                .unwrap()
                .pinned
        );
        let loose = open(frame(100, 80, 880, 1000), false, 1.0);
        assert!(
            !place_for(Some(loose), None, None, &[LAPTOP], &[1.0])
                .unwrap()
                .pinned
        );
    }

    #[test]
    fn a_window_open_beats_the_record() {
        let newest = open(frame(500, 300, 900, 700), false, 1.0);
        let record = Record::new(frame(40, 40, 800, 600), true);
        let placed = place_for(Some(newest), Some(record), None, &[LAPTOP], &[1.0]).unwrap();
        assert_eq!(placed.frame, frame(524, 324, 900, 700));
        assert!(!placed.pinned);
    }

    #[test]
    fn a_maximized_newest_window_gives_its_frame_under_it_not_a_maximized_one() {
        let under = Frame {
            maximized: true,
            ..frame(100, 80, 880, 1000)
        };
        let placed =
            place_for(Some(open(under, false, 1.0)), None, None, &[LAPTOP], &[1.0]).unwrap();
        assert_eq!(placed.frame, frame(124, 104, 880, 1000));
    }

    #[test]
    fn with_none_open_the_record_is_used_when_its_frame_is_on_a_screen() {
        let record = Record::new(frame(300, 200, 700, 900), true);
        let placed = place_for(None, Some(record), None, &[LAPTOP], &[1.0]).unwrap();
        assert_eq!(placed.frame, frame(300, 200, 700, 900));
        assert!(placed.pinned);
        // a record kept maximized opens maximized
        let max = Record::new(
            Frame {
                maximized: true,
                ..frame(300, 200, 700, 900)
            },
            false,
        );
        let placed = place_for(None, Some(max), None, &[LAPTOP], &[1.0]).unwrap();
        assert!(placed.frame.maximized);
        assert!(!placed.pinned);
    }

    #[test]
    fn the_record_is_not_used_when_its_screen_is_gone() {
        // kept on a 4K screen to the right of the laptop, which is unplugged now
        let record = Record::new(frame(3200, 100, 880, 1000), true);
        let placed = place_for(None, Some(record), None, &[LAPTOP], &[1.0]).unwrap();
        assert_eq!(placed.frame, first_frame(LAPTOP, 1.0));
        assert!(!placed.pinned, "the pin of a record not used is not kept");
        // plugged back in, it is used
        let placed = place_for(None, Some(record), None, &[LAPTOP, FOUR_K], &[1.0, 1.0]).unwrap();
        assert_eq!(placed.frame, frame(3200, 100, 880, 1000));
        assert!(placed.pinned);
    }

    #[test]
    fn with_no_record_the_first_frame_is_centred_on_the_main_windows_screen() {
        // the main window's centre is on the 4K screen
        let placed = place_for(
            None,
            None,
            Some((4000, 500)),
            &[LAPTOP, FOUR_K],
            &[1.0, 2.0],
        )
        .unwrap();
        assert_eq!(placed.frame, first_frame(FOUR_K, 2.0));
        assert!(!placed.pinned);
        // and with the centre on the laptop, on the laptop
        let placed = place_for(
            None,
            None,
            Some((1000, 500)),
            &[LAPTOP, FOUR_K],
            &[1.0, 2.0],
        )
        .unwrap();
        assert_eq!(placed.frame, first_frame(LAPTOP, 1.0));
    }

    #[test]
    fn no_screens_known_leaves_the_place_to_the_system() {
        assert_eq!(place_for(None, None, None, &[], &[]), None);
        let record = Record::new(frame(10, 10, 880, 1000), false);
        assert_eq!(place_for(None, Some(record), None, &[], &[]), None);
    }

    #[test]
    fn the_first_frame_is_880_by_1000_logical_and_centred() {
        assert_eq!(first_frame(LAPTOP, 1.0), frame(1030, 456, 880, 1000));
        // a work area that does not start at the origin
        assert_eq!(
            first_frame((2940, 40, 3840, 2120), 1.0),
            frame(2940 + 1480, 40 + 560, 880, 1000)
        );
    }

    #[test]
    fn the_first_frame_is_cut_to_90_percent_of_a_small_screen() {
        // 880 fits the width; 1000 does not fit 728: 90% of it is 655
        let f = first_frame(SMALL, 1.0);
        assert_eq!((f.width, f.height), (880, 655));
        assert_eq!((f.x, f.y), ((1366 - 880) / 2, (728 - 655) / 2));
        // at scale 2 the logical size is 1760 x 2000, cut by height on the laptop
        let f = first_frame(LAPTOP, 2.0);
        assert_eq!((f.width, f.height), (1760, 1721));
        // a screen narrower than 880 is cut by width too
        let narrow = first_frame((0, 0, 800, 1200), 1.0);
        assert_eq!((narrow.width, narrow.height), (720, 1000));
        assert!(!f.maximized);
    }

    #[test]
    fn a_record_round_trips_through_its_json() {
        let record = Record::new(
            Frame {
                x: -1920,
                y: 40,
                width: 880,
                height: 1000,
                maximized: true,
            },
            true,
        );
        let text = serde_json::to_string(&record).unwrap();
        assert_eq!(parse(&text), Some(record));
        assert_eq!(parse(&text).unwrap().frame(), record.frame());
    }

    #[test]
    fn a_missing_field_in_the_record_reads_as_its_default() {
        let record = parse(r#"{"x":10,"y":20,"width":880,"height":1000}"#).unwrap();
        assert_eq!(record.frame(), frame(10, 20, 880, 1000));
        assert!(!record.pinned);
        let pinned = parse(r#"{"x":10,"y":20,"width":880,"height":1000,"pinned":true}"#).unwrap();
        assert!(pinned.pinned);
        assert!(!pinned.frame().maximized);
        // a field a later build adds does not spoil an older one's read
        assert!(parse(r#"{"x":10,"y":20,"width":880,"height":1000,"later":1}"#).is_some());
    }

    #[test]
    fn a_file_that_is_not_a_record_reads_as_none() {
        for text in [
            "",
            "not json",
            "[]",
            "{}",
            "null",
            "42",
            r#"{"x":"a","y":1,"width":2,"height":3}"#,
            // no size at all, or none to see
            r#"{"x":1,"y":2}"#,
            r#"{"x":1,"y":2,"width":0,"height":1000}"#,
            r#"{"x":1,"y":2,"width":880,"height":0}"#,
        ] {
            assert_eq!(parse(text), None, "{text:?}");
        }
    }

    #[test]
    fn the_newest_open_window_is_the_last_one_opened() {
        let mut s = State::new();
        s.add("file-window-1", false);
        s.add("file-window-2", true);
        s.seen("file-window-1", seen(10, 10, 880, 1000));
        s.seen("file-window-2", seen(34, 34, 880, 1000));
        let (label, f, pinned) = s.newest().unwrap();
        assert_eq!(label, "file-window-2");
        assert_eq!(f, frame(34, 34, 880, 1000));
        assert!(pinned);
        // the newest closed, the one before it is the newest
        s.close("file-window-2");
        let (label, f, pinned) = s.newest().unwrap();
        assert_eq!(label, "file-window-1");
        assert_eq!(f, frame(10, 10, 880, 1000));
        assert!(!pinned);
    }

    #[test]
    fn a_window_with_no_frame_yet_is_not_the_one_to_offset_from() {
        let mut s = State::new();
        s.add("file-window-1", false);
        s.seen("file-window-1", seen(10, 10, 880, 1000));
        s.add("file-window-2", false);
        let (label, _, _) = s.newest().unwrap();
        assert_eq!(label, "file-window-1");
        assert!(State::new().newest().is_none());
    }

    #[test]
    fn a_closed_window_becomes_the_record_with_its_last_frame_and_pin() {
        let mut s = State::new();
        s.add("file-window-1", false);
        s.seen("file-window-1", seen(10, 10, 880, 1000));
        s.seen("file-window-1", seen(200, 120, 700, 900));
        s.pin("file-window-1", true);
        let record = s.close("file-window-1").unwrap();
        assert_eq!(record, Record::new(frame(200, 120, 700, 900), true));
        assert_eq!(s.last, Some(record));
        assert!(s.newest().is_none());
        // unpinned again before it closes
        s.add("file-window-2", true);
        s.seen("file-window-2", seen(5, 5, 640, 480));
        s.pin("file-window-2", false);
        assert_eq!(
            s.close("file-window-2"),
            Some(Record::new(frame(5, 5, 640, 480), false))
        );
    }

    #[test]
    fn a_minimized_window_closed_keeps_the_frame_before_it() {
        let mut s = State::new();
        s.add("file-window-1", false);
        s.seen("file-window-1", seen(200, 120, 700, 900));
        s.seen(
            "file-window-1",
            Seen {
                minimized: true,
                ..seen(-32000, -32000, 160, 28)
            },
        );
        let record = s.close("file-window-1").unwrap();
        assert_eq!(record.frame(), frame(200, 120, 700, 900));
    }

    #[test]
    fn a_window_that_never_had_a_frame_leaves_the_record_as_it_was() {
        let mut s = State::new();
        s.add("file-window-1", false);
        s.seen("file-window-1", seen(10, 10, 880, 1000));
        let first = s.close("file-window-1");
        s.add("file-window-2", true);
        assert_eq!(s.close("file-window-2"), None);
        assert_eq!(s.last, first);
    }

    #[test]
    fn a_label_nobody_added_is_ignored() {
        let mut s = State::new();
        s.add("file-window-1", false);
        s.seen("file-window-9", seen(1, 1, 100, 100));
        s.pin("file-window-9", true);
        assert_eq!(s.close("file-window-9"), None);
        assert!(s.newest().is_none());
        assert_eq!(s.last, None);
    }

    #[test]
    fn a_window_that_failed_to_build_is_forgotten() {
        let mut s = State::new();
        s.add("file-window-1", false);
        s.forget("file-window-1");
        assert_eq!(s.close("file-window-1"), None);
        assert_eq!(s.last, None);
    }
}
