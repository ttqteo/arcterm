// A dev app started for a Final or `task verify:ui` (scripts/cdp/final-verify.mjs sets ARC_WINDOW_OFFSCREEN) opens its
// main window beside every screen, not on one. CDP drives and shoots the page wherever the window is, and the
// occlusion flags final-verify gives WebView2 keep it drawing there. On a screen it covered the person's work: on
// 2026-12-16 a Final's window opened blank over the person's arcterm for the 16 s its page took to load, though
// show_behind_foreground had slotted it behind the foreground window.
//
// The window keeps tauri.conf.json's size, so the scenarios see the viewport they always saw. It is left out of the
// taskbar, and winframe neither restores nor keeps its frame: a Final shares the dev app's config dir, and the person's
// own dev window must not reopen off screen.

/// Set by final-verify.mjs for the dev app it starts.
pub const ENV: &str = "ARC_WINDOW_OFFSCREEN";

// between the window's right edge and the leftmost screen, in physical pixels
const GAP: i32 = 200;

/// Whether the main window opens off screen, from ENV's value.
pub fn wanted(value: Option<&str>) -> bool {
    value.is_some_and(|v| !v.trim().is_empty() && v.trim() != "0")
}

/// Whether this is an off-screen verify run.
pub fn active() -> bool {
    wanted(std::env::var(ENV).ok().as_deref())
}

/// The outer origin, in physical pixels, that puts a window of `size` to the left of every screen (each screen as
/// x, y, width, height), at the height of the topmost one. tao drops a start position that is on no screen, so this is
/// set on the built window, before it is shown.
pub fn origin(screens: &[(i32, i32, u32, u32)], size: (u32, u32)) -> (i32, i32) {
    let left = screens.iter().map(|s| s.0).min().unwrap_or(0);
    let top = screens.iter().map(|s| s.1).min().unwrap_or(0);
    (left - size.0 as i32 - GAP, top)
}

/// Moves the main window off screen and out of the taskbar when ENV asks for it; false when it does not, and the
/// window is then the caller's to place.
pub fn place(window: &tauri::WebviewWindow) -> bool {
    if !active() {
        return false;
    }
    let screens: Vec<(i32, i32, u32, u32)> = window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            (
                m.position().x,
                m.position().y,
                m.size().width,
                m.size().height,
            )
        })
        .collect();
    let size = window
        .outer_size()
        .map(|s| (s.width, s.height))
        .unwrap_or((1440, 900));
    let (x, y) = origin(&screens, size);
    if let Err(e) = window.set_position(tauri::PhysicalPosition::new(x, y)) {
        crate::applog::log_line(&format!(
            "[tauri] moving the main window off screen failed: {e}"
        ));
        return false;
    }
    let _ = window.set_skip_taskbar(true);
    crate::applog::log_line(&format!(
        "[tauri] main window opens off screen at {x},{y}, {}x{} ({ENV} is set)",
        size.0, size.1
    ));
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn overlaps(a: (i32, i32, u32, u32), b: (i32, i32, u32, u32)) -> bool {
        a.0 < b.0 + b.2 as i32
            && b.0 < a.0 + a.2 as i32
            && a.1 < b.1 + b.3 as i32
            && b.1 < a.1 + a.3 as i32
    }

    #[test]
    fn wanted_reads_the_env_value() {
        assert!(!wanted(None));
        assert!(!wanted(Some("")));
        assert!(!wanted(Some(" 0 ")));
        assert!(wanted(Some("1")));
    }

    #[test]
    fn the_window_lands_on_no_screen() {
        let size = (1440, 900);
        let layouts: [&[(i32, i32, u32, u32)]; 4] = [
            &[(0, 0, 1920, 1200)],
            // a second screen to the left of the main one, and one above it
            &[(0, 0, 2560, 1440), (-1920, 200, 1920, 1080)],
            &[(0, 0, 1920, 1080), (0, -1440, 2560, 1440)],
            // none answered: still off the usual main screen
            &[],
        ];
        for screens in layouts {
            let (x, y) = origin(screens, size);
            let win = (x, y, size.0, size.1);
            for s in screens {
                assert!(!overlaps(win, *s), "{win:?} overlaps {s:?}");
            }
            assert!(
                !overlaps(win, (0, 0, 1920, 1080)),
                "{win:?} is on the default screen"
            );
        }
    }
}
