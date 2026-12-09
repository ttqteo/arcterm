use std::ffi::OsString;
use std::path::{Path, PathBuf};

// WAVETERM_APP_PATH: the dir whose `bin/` subdir holds the bundled wavesrv + wsh
// (wavebase.GetWaveAppBinPath = WAVETERM_APP_PATH + "/bin"). Dev keeps the spike's
// source-tree path; packaged uses Tauri's resource dir.
pub fn resolve_app_path(is_dev: bool, manifest_dir: &Path, resource_dir: &Path) -> PathBuf {
    if is_dev {
        manifest_dir.join("..").join("dist")
    } else {
        resource_dir.to_path_buf()
    }
}

// dev and packaged builds share one bundle identifier, so app_local_data_dir() resolves
// to the same %LOCALAPPDATA%/<id> for both. Without separation a running dev instance and
// an installed build fight over the same SQLite store + wave.lock (the dev wavesrv wins the
// lock and the packaged one blocks forever). Suffix the dev base to isolate them — this is
// the waveterm-dev split the Electron build had and the Tauri port dropped.
pub fn data_base_for(base: &Path, is_dev: bool) -> PathBuf {
    if !is_dev {
        return base.to_path_buf();
    }
    let name = base.file_name().and_then(|s| s.to_str()).unwrap_or("app");
    base.with_file_name(format!("{name}-dev"))
}

// a debug build started beside another dev app (the orchestrator's final stage) is pointed at its own store
// through this, since two wavesrv on one data dir fight over its wave.lock. packaged builds ignore it.
pub const DEV_DATA_DIR_ENV: &str = "ARC_DEV_DATA_DIR";

// a debug build with this set leaves the user's global agent hooks alone: install-agent-hooks copies the
// launching wsh to ~/.arc/bin, which every hook runs. wavesrv inherits it and keeps its vault in its own data
// dir, and its agent sync writes no harness (pkg/wavebase NoGlobalInstall).
pub const DEV_NO_GLOBAL_INSTALL_ENV: &str = "ARC_DEV_NO_GLOBAL_INSTALL";

// a debug build sets this on wavesrv so dev-only RPCs (the scenario fixtures) can tell a dev app from a packaged one
// (pkg/wavebase IsDevApp). A packaged build never sets it. Not WAVETERM_DEV, which also switches on the Electron-era
// dev paths in wavesrv.
pub const DEV_APP_ENV: &str = "ARC_DEV_APP";

pub fn dev_data_base(default: PathBuf, is_dev: bool, override_dir: Option<OsString>) -> PathBuf {
    match override_dir {
        Some(dir) if is_dev && !dir.is_empty() => PathBuf::from(dir),
        _ => default,
    }
}

// wavesrv hard-requires both WAVETERM_DATA_HOME and WAVETERM_CONFIG_HOME; split the
// per-user base dir into those two homes.
pub fn data_home_dirs(base: &Path) -> (PathBuf, PathBuf) {
    (base.join("data"), base.join("config"))
}

// The OS a path rule is for. Rules take it as an argument so one test machine covers every OS; `Os::current()` is
// the one the app was compiled for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Os {
    Windows,
    MacOs,
    Other,
}

impl Os {
    pub fn current() -> Os {
        if cfg!(windows) {
            Os::Windows
        } else if cfg!(target_os = "macos") {
            Os::MacOs
        } else {
            Os::Other
        }
    }
}

// The identifier the Windows build had before tauri.windows.conf.json gave it its own. kaeltran16's Arc fork still
// has it, so two apps with one identifier shared %LOCALAPPDATA%\dev.arc.app (one store, one wave.lock, one WebView2
// profile) and the single-instance lock: installing arcterm beside that Arc migrated Arc's store past what Arc reads
// (2026-12). An arcterm install that already keeps its data there goes on using it, so the update loses nothing.
pub const LEGACY_IDENTIFIER: &str = "dev.arc.app";

// "1" makes this launch a guest beside another Arc, "0" makes it the owner, unset lets other_arc_installed decide.
pub const GUEST_ENV: &str = "ARCTERM_GUEST";

// Arc (kaeltran16's fork) is installed for this user: its NSIS installer, per-user like ours, puts it in
// %LOCALAPPDATA%\<productName> with an uninstall.exe beside it.
pub fn other_arc_installed(local_app_data: &Path) -> bool {
    local_app_data.join("Arc").join("uninstall.exe").is_file()
}

// A guest arcterm runs beside another Arc on the same machine and leaves everything that Arc owns alone: dev.arc.app,
// and the global state both apps write (~/.arc/bin/wsh, the harnesses' hooks, skills and steering, the vault), as a
// bench launch does. Its agents run without arcterm's hooks.
pub fn guest_from(env: Option<&str>, other_installed: bool) -> bool {
    match env {
        Some("1") => true,
        Some("0") => false,
        _ => other_installed,
    }
}

// The identifier whose local data dir this install uses: its own, or the legacy one an owner install already keeps
// its data under (`legacy_exists`: data_base_for(<local>/dev.arc.app, is_dev) is there).
pub fn data_dir_identifier<'a>(identifier: &'a str, guest: bool, legacy_exists: bool) -> &'a str {
    if identifier != LEGACY_IDENTIFIER && !guest && legacy_exists {
        LEGACY_IDENTIFIER
    } else {
        identifier
    }
}

// The WEBVIEW2_USER_DATA_FOLDER that opens <local>/<data_id>/EBWebView, Tauri's own profile for that identifier.
// WebView2 adds the EBWebView itself: 1.17.0 (ab5ec737e) passed <data_id>/EBWebView and opened a new, empty profile at
// EBWebView/EBWebView, so every localStorage setting read as unset.
#[cfg_attr(debug_assertions, allow(dead_code))]
pub fn webview_user_data_folder(local_app_data: &Path, data_id: &str) -> PathBuf {
    local_app_data.join(data_id)
}

// Tauri's app_local_data_dir for `identifier`, for code that runs before the app exists (main, before the
// builder): %LOCALAPPDATA%\<identifier> on Windows, ~/Library/Application Support/<identifier> on macOS.
pub fn app_local_data_dir_on(os: Os, identifier: &str, home: Option<&Path>, local_app_data: Option<&Path>) -> Option<PathBuf> {
    match os {
        Os::Windows => local_app_data.map(|d| d.join(identifier)),
        Os::MacOs => home.map(|h| h.join("Library").join("Application Support").join(identifier)),
        Os::Other => None,
    }
}

#[cfg(test)]
pub fn app_local_data_dir_for(identifier: &str, home: Option<&Path>, local_app_data: Option<&Path>) -> Option<PathBuf> {
    app_local_data_dir_on(Os::current(), identifier, home, local_app_data)
}

// Dev-only WebView2 profile dir. app_local_data_dir is %LOCALAPPDATA%/<identifier>; Tauri would
// otherwise default the WebView2 profile to <that>/EBWebView, which a co-installed packaged build
// (same identifier) also uses. WebView2 runs one browser process per profile, so a dev launch
// opening a profile the running packaged app holds destabilizes it — killing the packaged window
// and, via our RunEvent::Exit handler, its wavesrv. Isolate dev onto the same -dev base the data
// store already uses so the two never share a WebView2 browser process.
#[cfg(any(debug_assertions, test))]
pub fn dev_webview_data_dir(app_local_data_dir: &Path) -> PathBuf {
    data_base_for(app_local_data_dir, true).join("EBWebView")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guest_follows_the_env_then_the_other_install() {
        assert!(guest_from(Some("1"), false));
        assert!(!guest_from(Some("0"), true));
        assert!(guest_from(None, true));
        assert!(!guest_from(None, false));
        assert!(guest_from(Some(""), true));
    }

    #[test]
    fn an_owner_keeps_the_legacy_data_dir_and_a_guest_never_takes_it() {
        assert_eq!(data_dir_identifier("dev.arcterm.app", false, true), LEGACY_IDENTIFIER);
        assert_eq!(data_dir_identifier("dev.arcterm.app", true, true), "dev.arcterm.app");
        assert_eq!(data_dir_identifier("dev.arcterm.app", false, false), "dev.arcterm.app");
        assert_eq!(data_dir_identifier(LEGACY_IDENTIFIER, true, true), LEGACY_IDENTIFIER);
    }

    #[test]
    fn the_webview_folder_is_the_app_dir_since_webview2_adds_ebwebview() {
        let local = Path::new("C:/u/AppData/Local");
        assert_eq!(webview_user_data_folder(local, LEGACY_IDENTIFIER), local.join("dev.arc.app"));
        assert!(!webview_user_data_folder(local, LEGACY_IDENTIFIER).ends_with("EBWebView"));
    }

    #[test]
    fn another_arc_is_seen_by_its_uninstaller() {
        let local = std::env::temp_dir().join(format!("arc-paths-other-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&local);
        std::fs::create_dir_all(local.join("Arc")).unwrap();
        assert!(!other_arc_installed(&local));
        std::fs::write(local.join("Arc").join("uninstall.exe"), b"").unwrap();
        assert!(other_arc_installed(&local));
        let _ = std::fs::remove_dir_all(&local);
    }

    #[test]
    fn dev_uses_source_tree_dist() {
        let got = resolve_app_path(true, Path::new("C:/proj/src-tauri"), Path::new("C:/ignored"));
        assert_eq!(got, Path::new("C:/proj/src-tauri").join("..").join("dist"));
    }

    #[test]
    fn packaged_uses_resource_dir() {
        let got = resolve_app_path(false, Path::new("C:/ignored"), Path::new("C:/app/res"));
        assert_eq!(got, PathBuf::from("C:/app/res"));
    }

    #[test]
    fn packaged_data_base_is_unchanged() {
        let base = Path::new("C:/u/AppData/Local/dev.arc.app");
        assert_eq!(data_base_for(base, false), base.to_path_buf());
    }

    #[test]
    fn dev_data_base_is_suffixed_to_isolate_from_packaged() {
        let base = Path::new("C:/u/AppData/Local/dev.arc.app");
        assert_eq!(
            data_base_for(base, true),
            PathBuf::from("C:/u/AppData/Local/dev.arc.app-dev")
        );
    }

    #[test]
    fn dev_data_base_takes_the_override() {
        let got = dev_data_base(
            PathBuf::from("C:/default"),
            true,
            Some(OsString::from("C:/final/arc-data")),
        );
        assert_eq!(got, PathBuf::from("C:/final/arc-data"));
    }

    #[test]
    fn packaged_data_base_ignores_the_override() {
        let got = dev_data_base(
            PathBuf::from("C:/default"),
            false,
            Some(OsString::from("C:/final/arc-data")),
        );
        assert_eq!(got, PathBuf::from("C:/default"));
    }

    #[test]
    fn empty_override_keeps_the_default() {
        let default = PathBuf::from("C:/default");
        assert_eq!(
            dev_data_base(default.clone(), true, Some(OsString::new())),
            default
        );
        assert_eq!(dev_data_base(default.clone(), true, None), default);
    }

    #[test]
    fn dev_webview_profile_is_isolated_under_dev_base() {
        let base = Path::new("C:/u/AppData/Local/dev.arc.app");
        assert_eq!(
            dev_webview_data_dir(base),
            PathBuf::from("C:/u/AppData/Local/dev.arc.app-dev/EBWebView")
        );
    }

    #[test]
    fn app_local_data_dir_matches_tauris() {
        let got = app_local_data_dir_for("dev.arc.app", Some(Path::new("/Users/me")), Some(Path::new("C:/u/AppData/Local")));
        if cfg!(windows) {
            assert_eq!(got, Some(Path::new("C:/u/AppData/Local").join("dev.arc.app")));
        } else if cfg!(target_os = "macos") {
            assert_eq!(got, Some(Path::new("/Users/me").join("Library").join("Application Support").join("dev.arc.app")));
        } else {
            assert_eq!(got, None);
        }
    }

    #[test]
    fn app_local_data_dir_on_each_os() {
        let home = Some(Path::new("/Users/me"));
        let local = Some(Path::new("C:/u/AppData/Local"));
        assert_eq!(
            app_local_data_dir_on(Os::Windows, "dev.arc.app", home, local),
            Some(Path::new("C:/u/AppData/Local").join("dev.arc.app"))
        );
        assert_eq!(
            app_local_data_dir_on(Os::MacOs, "dev.arc.app", home, local),
            Some(Path::new("/Users/me").join("Library").join("Application Support").join("dev.arc.app"))
        );
        assert_eq!(app_local_data_dir_on(Os::Other, "dev.arc.app", home, local), None);
        assert_eq!(app_local_data_dir_on(Os::MacOs, "dev.arc.app", None, local), None);
        assert_eq!(app_local_data_dir_on(Os::Windows, "dev.arc.app", home, None), None);
    }

    #[test]
    fn data_home_splits_into_data_and_config() {
        let base = Path::new("C:/u/AppData/Local/dev.waveterm.tauri");
        let (data, config) = data_home_dirs(base);
        assert_eq!(data, base.join("data"));
        assert_eq!(config, base.join("config"));
    }
}
