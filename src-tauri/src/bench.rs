// ARC_BENCH_HOME: a launch bench (scripts/launchbench.mjs) runs a packaged build beside the person's arcterm and times
// how it opens. A packaged build otherwise shares everything with the installed one: the single-instance lock (a second
// copy hands off to the running app and exits), the data dir and wave.lock, the WebView2 folder (a second webview on
// it joins the running browser process, so every sample would be warm), the window and Sidecar frame files, the global
// agent hooks and the webview cache a Settings → Storage clear marked. With this set the launch keeps all of that under
// the given folder and touches nothing of the person's. Unset, nothing changes.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use tauri::{AppHandle, Manager, Runtime};

pub const BENCH_HOME_ENV: &str = "ARC_BENCH_HOME";

static HOME: OnceLock<Option<PathBuf>> = OnceLock::new();

pub fn parse(value: Option<OsString>) -> Option<PathBuf> {
    value.filter(|v| !v.is_empty()).map(PathBuf::from)
}

/// Read once, first thing in main, and dropped from the environment so nothing this app starts carries it into a
/// launch of its own.
pub fn init() {
    HOME.get_or_init(|| {
        let home = parse(std::env::var_os(BENCH_HOME_ENV));
        std::env::remove_var(BENCH_HOME_ENV);
        home
    });
}

pub fn home() -> Option<&'static Path> {
    HOME.get().and_then(|h| h.as_deref())
}

/// The base that holds wavesrv's data and config homes (paths::data_home_dirs) and waveapp.log.
pub fn data_base(home: &Path) -> PathBuf {
    home.join("app")
}

pub fn webview_dir(home: &Path) -> PathBuf {
    home.join("webview")
}

/// Where the window and Sidecar frames are kept: the bench's own folder, else Tauri's app config dir.
pub fn config_dir<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    match home() {
        Some(h) => Some(h.join("appconfig")),
        None => app.path().app_config_dir().ok(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_empty_value_is_no_bench() {
        assert_eq!(parse(None), None);
        assert_eq!(parse(Some(OsString::new())), None);
        assert_eq!(parse(Some(OsString::from("C:/b"))), Some(PathBuf::from("C:/b")));
    }

    #[test]
    fn the_bench_keeps_everything_under_its_home() {
        let h = Path::new("C:/b");
        assert_eq!(data_base(h), Path::new("C:/b/app"));
        assert_eq!(webview_dir(h), Path::new("C:/b/webview"));
    }
}
