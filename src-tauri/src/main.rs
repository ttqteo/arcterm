#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod applog;
mod bench;
mod canvas;
mod clipboard;
mod debugport;
mod estart;
mod filewindow;
mod foreground;
mod framestorage;
mod init;
#[cfg(windows)]
mod keptapps;
mod launchmarks;
mod macwindow;
mod offscreen;
mod commands;
mod notify;
mod droppaths;
mod pagekeys;
mod pagevisible;
mod paths;
mod portcheck;
mod shellenv;
mod sidecar;
mod tray;
mod trayicon;
mod webcache;
mod winframe;

use init::InitState;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::Manager;
use uuid::Uuid;

// Holds the spawned wavesrv so we can kill it on app exit. Without this the backend orphans when
// the window closes (Windows doesn't kill a child on parent exit) and the stale wavesrv keeps
// holding wave.lock + its own exe open — blocking the next launch and even reinstalls.
struct WavesrvChild(Mutex<Option<Child>>);

// Windows Job Object handle, held for the app's lifetime. RunEvent::Exit (below) reaps wavesrv on a
// graceful quit, but a Ctrl+C in a `task dev` terminal kills wave-tauri via the OS default handler
// *before* Tauri's event loop can emit RunEvent::Exit, so that path can't run. wavesrv is spawned
// CREATE_NO_WINDOW (see spawn_wavesrv), so it isn't in the console's Ctrl+C group and never gets the
// signal itself either — it orphans. Putting wavesrv in a KILL_ON_JOB_CLOSE job closes that gap: the
// job dies with its last handle, so when wave-tauri exits by ANY means the OS closes this handle and
// the kernel terminates every process in the job. We never close it ourselves — the OS does at
// process teardown, which is exactly when we want it to fire.
#[cfg(windows)]
struct JobHandle(#[allow(dead_code)] isize);
#[cfg(windows)]
unsafe impl Send for JobHandle {}
#[cfg(windows)]
unsafe impl Sync for JobHandle {}

// The Taskfile names the Go binaries after the platform they run on: wavesrv.<arch><ext> and
// wsh-<version>-<goos>.<arch><ext>, with amd64 spelled x64. The host runs the pair built for itself.
const BIN_ARCH: &str = if cfg!(target_arch = "aarch64") { "arm64" } else { "x64" };
const BIN_OS: &str = if cfg!(windows) {
    "windows"
} else if cfg!(target_os = "macos") {
    "darwin"
} else {
    "linux"
};

fn wavesrv_name() -> String {
    format!("wavesrv.{BIN_ARCH}{}", std::env::consts::EXE_SUFFIX)
}

fn wsh_suffix() -> String {
    format!("{BIN_OS}.{BIN_ARCH}{}", std::env::consts::EXE_SUFFIX)
}

// The frontend names platforms as Node's process.platform does (isMacOS / isWindows in platformutil.ts).
const FE_PLATFORM: &str = if cfg!(windows) { "win32" } else { BIN_OS };

// This launch runs as a guest beside another Arc (paths::guest_from), decided once in main before anything reads it.
static GUEST: std::sync::OnceLock<bool> = std::sync::OnceLock::new();

fn is_guest() -> bool {
    GUEST.get().copied().unwrap_or(false)
}

fn host_name() -> String {
    if cfg!(windows) {
        return std::env::var("COMPUTERNAME").unwrap_or_default();
    }
    Command::new("hostname")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default()
}

// Returns Err (not a panic) so a missing/corrupted backend aborts setup visibly via Tauri's
// startup error path instead of an opaque crash; packaged runs at least exit non-zero.
fn spawn_wavesrv(
    auth_key: String,
    app_path: PathBuf,
    data_base: PathBuf,
    child_path: Option<&str>,
    state: tauri::State<InitState>,
) -> Result<Child, String> {
    // Packaged: app_path = resource_dir(); dev: app_path = src-tauri/../dist (paths::resolve_app_path).
    // wavesrv + wsh both live under {app_path}/bin; wavesrv discovers wsh via WAVETERM_APP_PATH.
    let exe = app_path.join("bin").join(wavesrv_name());
    let (data_home, config_home) = paths::data_home_dirs(&data_base);
    let _ = std::fs::create_dir_all(&data_home);
    let _ = std::fs::create_dir_all(&config_home);
    let mut cmd = Command::new(&exe);
    if let Some(path) = child_path {
        cmd.env("PATH", path);
    }
    // the app's own WebView2 profile is not its terminals': a dev app or `task install` started from one would take it
    cmd.env_remove("WEBVIEW2_USER_DATA_FOLDER");
    // nor are its webview's arguments (pagevisible::browser_args): a WebView2 app or a dev arcterm started from a terminal
    // would take them over its own
    cmd.env_remove(pagevisible::ARGS_ENV);
    cmd.env("WAVETERM_AUTH_KEY", &auth_key)
        .env("WAVETERM_APP_PATH", &app_path)
        .env("WAVETERM_DATA_HOME", &data_home)
        .env("WAVETERM_CONFIG_HOME", &config_home)
        // wavesrv shuts down when its stdin hits EOF (stdinReadWatch), so give it a pipe we own
        // instead of inheriting ours: an inherited stdin is whatever launched `task dev` (NUL from
        // a script or agent shell reads EOF at once). The pipe lives in WavesrvChild for the app's
        // lifetime and closes with this process.
        .stdin(Stdio::piped())
        // wavesrv logs to stderr (which we parse); discard stdout so an unread pipe can't
        // fill and deadlock it.
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    // a dev app tells wavesrv so, for the RPCs that only a dev app accepts (the scenario fixtures); never a packaged build
    if cfg!(debug_assertions) {
        cmd.env(paths::DEV_APP_ENV, "1");
    }
    // a bench launch's wavesrv leaves the person's global state alone too: the ~/.arc/bin/wsh copy, the harnesses'
    // steering and skills, the vault (pkg/wavebase NoGlobalInstall)
    // and so does a guest's, beside another Arc that owns them
    if bench::home().is_some() || is_guest() {
        cmd.env(paths::DEV_NO_GLOBAL_INSTALL_ENV, "1");
    }
    // wavesrv is a console-subsystem exe. A GUI (no-console) parent spawning it without this
    // flag makes Windows pop a separate console window for it — and closing that window sends
    // CTRL_CLOSE_EVENT, killing wavesrv and the whole backend. Run it with no console.
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    // wavesrv's own start, a scan of a new wavesrv exe included, is the gap from this mark to wavesrv.ready
    launchmarks::mark("wavesrv.spawn");
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("failed to spawn wavesrv at {:?}: {}", exe, e))?;

    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "wavesrv stderr pipe missing".to_string())?;
    let state_data = state.0.clone();
    let ready = state.1.clone();
    std::thread::spawn(move || {
        let reader = BufReader::new(stderr);
        // wavesrv's last few lines, kept until it reports its ports: why it stopped, if it stops first
        let mut last_lines: std::collections::VecDeque<String> = std::collections::VecDeque::new();
        let mut reported = false;
        for line in reader.lines().flatten() {
            if !reported {
                if last_lines.len() == 5 {
                    last_lines.pop_front();
                }
                last_lines.push_back(line.clone());
            }
            if let Some(info) = estart::parse_estart(&line) {
                launchmarks::mark("wavesrv.ready");
                reported = true;
                last_lines.clear();
                let mut d = state_data.lock().unwrap();
                d.ws_endpoint = info.ws;
                d.web_endpoint = info.web;
                d.version = info.version;
                d.build_time = info.buildtime;
                // not {:?} of InitData: it carries the auth key, and this line is persisted
                applog::log_line(&format!(
                    "[tauri] wavesrv ready: ws={} web={} version={} build={}",
                    d.ws_endpoint, d.web_endpoint, d.version, d.build_time
                ));
                drop(d); // release before waking get_init so it doesn't re-block on the lock
                ready.notify_all();
            } else {
                // wavesrv prefixes its own lines with "[wavesrv] " (log.SetPrefix)
                applog::log_line(&line);
            }
        }
        // eof on stderr means wavesrv exited; without this line a backend crash leaves no trace
        applog::log_line("[tauri] wavesrv stderr closed");
        // gone before its ports: wake get_init now with the reason, instead of a 15 s wait and a "timed out"
        if !reported {
            let why = init::startup_failure(&Vec::from(last_lines));
            applog::log_line(&format!("[tauri] {}", why));
            state_data.lock().unwrap().startup_error = why;
            ready.notify_all();
        }
        tray::wavesrv_gone();
    });

    Ok(child)
}

// The backend's start, on its own thread while setup builds the window: the login-shell PATH (a Mac's probe can take
// seconds, which must not hold the window back), the agent-hooks install, then wavesrv. A spawn that fails reaches the
// page through get_init's startup_error ("backend unavailable") instead of aborting setup.
fn start_backend(
    handle: &tauri::AppHandle,
    auth_key: String,
    app_path: PathBuf,
    data_base: PathBuf,
    path_probe: shellenv::PathProbe,
    is_dev: bool,
) {
    let child_path = path_probe.finish();
    if cfg!(target_os = "macos") {
        applog::log_line(&match &child_path {
            Some(p) => format!("[tauri] PATH from the login shell: {p}"),
            None => "[tauri] login-shell PATH unavailable; children inherit ours".to_string(),
        });
    }
    if bench::home().is_some() {
        applog::log_line("[tauri] a bench launch; skipping the agent-hooks install");
    } else if is_guest() {
        applog::log_line("[tauri] a guest beside another Arc; skipping the agent-hooks install and every global write");
    } else if is_dev && std::env::var_os(paths::DEV_NO_GLOBAL_INSTALL_ENV).is_some() {
        applog::log_line("[tauri] ARC_DEV_NO_GLOBAL_INSTALL is set; skipping the agent-hooks install");
    } else {
        install_agent_hooks(&app_path, child_path.as_deref());
    }
    let state = handle.state::<InitState>();
    let child = match spawn_wavesrv(auth_key, app_path, data_base, child_path.as_deref(), state.clone()) {
        Ok(child) => child,
        Err(e) => {
            applog::log_line(&format!("[tauri] {}", e));
            state.0.lock().unwrap().startup_error = e;
            state.1.notify_all();
            return;
        }
    };
    // Safety net for the Ctrl+C path RunEvent::Exit can't catch: bind wavesrv's lifetime to
    // ours via a kill-on-close job. Held in state so the handle (and thus the job) survives.
    #[cfg(windows)]
    if let Some(job) = assign_kill_on_close_job(&child) {
        // but not while it holds a Docker Desktop an agent started: that must outlive the app
        keptapps::watch(job.0);
        handle.manage(job);
    }
    handle.state::<WavesrvChild>().0.lock().unwrap().replace(child);
}

// Put a freshly-spawned child in a KILL_ON_JOB_CLOSE job so it dies with wave-tauri no matter how
// wave-tauri exits (graceful quit, crash, or a hard Ctrl+C that skips RunEvent::Exit). Returns the
// job handle for the caller to keep alive; None if any step fails (non-fatal — RunEvent::Exit still
// covers the graceful path). BREAKAWAY_OK lets a process started with CREATE_BREAKAWAY_FROM_JOB
// (`wsh detach`) outlive the app; every other descendant still dies with it.
#[cfg(windows)]
fn assign_kill_on_close_job(child: &Child) -> Option<JobHandle> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_BREAKAWAY_OK, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    unsafe {
        let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if job.is_null() {
            return None;
        }
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
        info.BasicLimitInformation.LimitFlags =
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK;
        let size = std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32;
        if SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const _,
            size,
        ) == 0
        {
            CloseHandle(job);
            return None;
        }
        if AssignProcessToJobObject(job, child.as_raw_handle() as HANDLE) == 0 {
            CloseHandle(job);
            return None;
        }
        Some(JobHandle(job as isize))
    }
}

// Tauri builds the window icon from only the first frame of icon.ico, as a flat bitmap that Windows
// then rescales for every size it draws, so the taskbar showed the pixel-art mark smeared. Load the
// icons from the exe's own multi-frame icon resource instead (tauri-build embeds icon.ico as resource
// 32512), the way native apps do: a resource-backed icon lets Windows draw the frame made for each size.
#[cfg(windows)]
fn use_resource_window_icons(hwnd: isize) {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        LoadImageW, SendMessageW, ICON_BIG, ICON_SMALL, IMAGE_ICON, LR_DEFAULTCOLOR, SM_CXICON,
        SM_CXSMICON, WM_SETICON,
    };
    const ICON_RESOURCE_ID: usize = 32512;

    unsafe {
        let hwnd = hwnd as HWND;
        let module = GetModuleHandleW(std::ptr::null());
        let dpi = GetDpiForWindow(hwnd);
        for (which, metric) in [(ICON_BIG, SM_CXICON), (ICON_SMALL, SM_CXSMICON)] {
            let size = GetSystemMetricsForDpi(metric, dpi);
            let name = ICON_RESOURCE_ID as *const u16;
            let icon = LoadImageW(module, name, IMAGE_ICON, size, size, LR_DEFAULTCOLOR);
            if !icon.is_null() {
                SendMessageW(hwnd, WM_SETICON, which as usize, icon as isize);
            }
        }
    }
}

// Sidecar's window takes its own icon, not the exe's: arcterm's mark with a small screen badge, which the exe
// carries as bytes (sidecar::SIDECAR_ICO) rather than as a resource, since the resource is the exe's own icon. Same
// as above: the frame made for each size Windows draws (the small icon in the title bar, the big one on the taskbar),
// at the DPI of the window. CreateIconFromResourceEx takes a PNG frame as it is. Windows never frees an icon given with
// WM_SETICON, so the two handles go to sidecar::keep_window_icons, which destroys them when Sidecar's window is.
#[cfg(windows)]
fn use_sidecar_icons(hwnd: isize) {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::HiDpi::{GetDpiForWindow, GetSystemMetricsForDpi};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SendMessageW, ICON_BIG, ICON_SMALL, SM_CXICON, SM_CXSMICON, WM_SETICON,
    };

    unsafe {
        let hwnd = hwnd as HWND;
        let dpi = GetDpiForWindow(hwnd);
        let mut made = Vec::new();
        for (which, metric) in [(ICON_BIG, SM_CXICON), (ICON_SMALL, SM_CXSMICON)] {
            // the window draws the icon for as long as it lives, so nothing frees it here
            match sidecar::make_icon(GetSystemMetricsForDpi(metric, dpi)) {
                Ok(icon) => {
                    SendMessageW(hwnd, WM_SETICON, which as usize, icon as isize);
                    made.push(icon);
                }
                Err(why) => applog::log_line(&format!("[sidecar] {why}")),
            }
        }
        sidecar::keep_window_icons(hwnd as isize, made);
    }
}

// The NSIS installer stamps the bundle identifier as the AppUserModelID of the Start Menu shortcut,
// but Tauri never gives the process one, so the taskbar saw two apps in one exe: launched from that
// shortcut the window was `dev.arc.app`, launched from a pin made without it (a reinstall unpins and
// the user re-pins) it was the bare exe path, and the running window got its own button beside the
// pin. Claiming the identifier for the window makes every launch path one taskbar app; the taskbar
// moves a button that is already up when the id arrives. It goes on the window, not the process
// (SetCurrentProcessExplicitAppUserModelID): Task Manager groups a process that claims a registered
// app id by that id alone, so wavesrv, the agents and the WebView2 processes, which carry none, stood
// apart from arcterm as their own rows. The main window's call is packaged only: dev shares the identifier and must
// stay separate (a dev main window keeps no id; the dev Sidecar window takes its own, below).
//
// Sidecar's window is its own taskbar button: sidecar.rs gives it its own id (`sidecar::sidecar_app_id`) with
// `prevent_pinning`, which sets PKEY_AppUserModel_PreventPinning in the same store before the commit: no shortcut
// launches Sidecar, so a pin of its button would relaunch arcterm, not Sidecar.
//
// Returns the line to log on failure, as applog is not open yet when the main window is built.
//
// The string must be COM memory (CoTaskMemAlloc, as InitPropVariantFromString makes it), cleared with
// PropVariantClear after SetValue. Pointing pwszVal at a Rust Vec corrupted the heap (0xc0000374) and
// every packaged launch died before applog opened, so the log showed nothing (build cdfa1afd4, 2026-11-09).
// The main window's call is compiled out of a dev build, so only a packaged build exercises it: launch one after
// changing this.
#[cfg(windows)]
fn set_window_app_user_model_id(window: &tauri::WebviewWindow, id: &str, prevent_pinning: bool) -> Option<String> {
    use windows::core::PWSTR;
    use windows::Win32::Foundation::VARIANT_TRUE;
    use windows::Win32::Storage::EnhancedStorage::{PKEY_AppUserModel_ID, PKEY_AppUserModel_PreventPinning};
    use windows::Win32::System::Com::CoTaskMemAlloc;
    use windows::Win32::System::Com::StructuredStorage::{PropVariantClear, PROPVARIANT};
    use windows::Win32::System::Variant::{VT_BOOL, VT_LPWSTR};
    use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, SHGetPropertyStoreForWindow};

    let hwnd = match window.hwnd() {
        Ok(h) => h,
        Err(e) => return Some(format!("[tauri] no window handle for the app id {}: {}", id, e)),
    };
    let wide: Vec<u16> = id.encode_utf16().chain(std::iter::once(0)).collect();
    let set = unsafe {
        let buf = CoTaskMemAlloc(wide.len() * std::mem::size_of::<u16>()) as *mut u16;
        if buf.is_null() {
            return Some(format!("[tauri] no memory for the window's app id {}", id));
        }
        std::ptr::copy_nonoverlapping(wide.as_ptr(), buf, wide.len());
        let mut value = PROPVARIANT::default();
        let inner = &mut *value.Anonymous.Anonymous;
        inner.vt = VT_LPWSTR;
        inner.Anonymous.pwszVal = PWSTR(buf);
        let set = SHGetPropertyStoreForWindow::<IPropertyStore>(hwnd).and_then(|store| {
            store.SetValue(&PKEY_AppUserModel_ID, &value)?;
            if prevent_pinning {
                // a plain VT_BOOL holds no memory of its own: nothing to free
                let mut yes = PROPVARIANT::default();
                let inner = &mut *yes.Anonymous.Anonymous;
                inner.vt = VT_BOOL;
                inner.Anonymous.boolVal = VARIANT_TRUE;
                store.SetValue(&PKEY_AppUserModel_PreventPinning, &yes)?;
            }
            store.Commit()
        });
        // the store keeps its own copy; this frees ours
        let _ = PropVariantClear(&mut value);
        set
    };
    set.err().map(|e| format!("[tauri] setting the window's app id {} failed: {}", id, e))
}

// The bundle ships wsh version-named (e.g. wsh-0.14.5-windows.x64.exe), not a plain
// wsh.exe — find it by pattern in {app_path}/bin. The NSIS installer never removes the
// wsh of an earlier version, so bin/ collects one per release: take this build's own,
// else the highest version. Taking the first match picked wsh-0.15.21 over 1.0.3 (bin/
// lists alphabetically), which installed the 0.15.21 Claude mod on every launch.
fn find_wsh_binary(bin_dir: &std::path::Path) -> Option<PathBuf> {
    find_wsh_binary_for(bin_dir, env!("CARGO_PKG_VERSION"))
}

fn find_wsh_binary_for(bin_dir: &std::path::Path, version: &str) -> Option<PathBuf> {
    let suffix = format!("-{}", wsh_suffix());
    let entries = std::fs::read_dir(bin_dir).ok()?;
    let mut best: Option<(Vec<u64>, PathBuf)> = None;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        let Some(ver) = name.strip_prefix("wsh-").and_then(|n| n.strip_suffix(&suffix)) else {
            continue;
        };
        if ver == version {
            return Some(entry.path());
        }
        let key: Vec<u64> = ver.split('.').map(|p| p.parse().unwrap_or(0)).collect();
        if best.as_ref().map_or(true, |(k, _)| key > *k) {
            best = Some((key, entry.path()));
        }
    }
    best.map(|(_, p)| p)
}

// Idempotently provision arcterm's Claude Code hooks into the user's ~/.claude/settings.json.
// Runs every launch; wsh does the idempotent merge. A failure only means degraded cockpit
// display, so it is logged to waveapp.log, never raised.
fn install_agent_hooks(app_path: &std::path::Path, child_path: Option<&str>) {
    let bin = app_path.join("bin");
    let Some(wsh) = find_wsh_binary(&bin) else {
        applog::log_line(&format!("[tauri] wsh not found under {:?}; skipping hook install", bin));
        return;
    };
    let mut cmd = Command::new(&wsh);
    if let Some(path) = child_path {
        cmd.env("PATH", path);
    }
    // stderr is captured by output(): it says why an install failed (a settings.json that does not parse)
    cmd.arg("install-agent-hooks")
        .stdin(Stdio::null())
        .stdout(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    applog::log_line(&format!("[tauri] triggered agent-hooks install via {:?}", wsh));
    // wsh runs on its own thread so the launch never waits on it
    std::thread::spawn(move || match cmd.output() {
        Ok(out) => {
            if let Some(line) = hook_install_failure(out.status, &out.stderr) {
                applog::log_line(&line);
            }
        }
        Err(e) => applog::log_line(&format!("[tauri] agent-hooks install spawn failed: {}", e)),
    });
}

// the waveapp.log line for a finished hook install; None when it succeeded
fn hook_install_failure(status: std::process::ExitStatus, stderr: &[u8]) -> Option<String> {
    if status.success() {
        return None;
    }
    Some(format!(
        "[tauri] agent-hooks install failed ({}): {}",
        status,
        String::from_utf8_lossy(stderr).trim()
    ))
}

// Clears the webview cache when Settings → Storage asked for it (webcache.rs). Runs before the builder, since the
// window exists by the time setup runs. Returns the line to log once applog is open.
fn clear_webview_cache_at_launch(identifier: &str) -> Option<String> {
    let targets = launch_targets(identifier)?;
    match webcache::clear_if_marked(&targets.data_home, &targets.cache_dirs) {
        Ok(true) => Some("[tauri] cleared the webview cache, as Settings → Storage asked".to_string()),
        Ok(false) => None,
        Err(e) => Some(format!("[tauri] clearing the webview cache failed: {}", e)),
    }
}

// The data dir and cache dirs of this launch, known before the Tauri builder exists (webcache.rs).
fn launch_targets(identifier: &str) -> Option<webcache::LaunchTargets> {
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from);
    let local = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
    webcache::launch_targets(
        paths::Os::current(),
        identifier,
        home.as_deref(),
        local.as_deref(),
        cfg!(debug_assertions),
        std::env::var_os(paths::DEV_DATA_DIR_ENV),
    )
}

// Opens the packaged app's CDP port when the data dir's debug-port file asks for one (debugport.rs). Before the
// builder: WebView2 reads the arguments when the first webview is created. Returns the line to log.
#[cfg(all(windows, not(debug_assertions)))]
fn open_debug_port_at_launch(identifier: &str) -> Option<String> {
    const ARGS_ENV: &str = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";
    let port = debugport::marked_port(&launch_targets(identifier)?.data_home)?;
    let args = debugport::browser_args(std::env::var(ARGS_ENV).ok().as_deref(), port)?;
    std::env::set_var(ARGS_ENV, args);
    Some(format!(
        "[tauri] the data dir's {} file is set: the webview answers the DevTools protocol on 127.0.0.1:{}",
        debugport::MARKER_NAME,
        port
    ))
}

// Drops a `--remote-debugging-port` the packaged app inherited from whoever opened it (debugport::without_port), so
// the port opens only from the marker file. Every launch, a bench one too. Returns the line to log.
#[cfg(all(windows, not(debug_assertions)))]
fn drop_inherited_debug_port() -> Option<String> {
    const ARGS_ENV: &str = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS";
    let existing = std::env::var(ARGS_ENV).ok()?;
    let kept = debugport::without_port(&existing)?;
    if kept.is_empty() {
        std::env::remove_var(ARGS_ENV);
    } else {
        std::env::set_var(ARGS_ENV, &kept);
    }
    Some(format!(
        "[tauri] dropped an inherited DevTools port from {ARGS_ENV} ({existing}): only the data dir's {} file opens one",
        debugport::MARKER_NAME
    ))
}

// WKWebView underlines every word its English checker does not know, so every Vietnamese word typed in the app. Turning
// that off in a box (spellcheck=false) also turns off macOS Text Replacement there (System Settings → Keyboard → Text
// Replacements, such as sv → sinh viên), which WebKit runs only where spellcheck is on. So on a Mac the webview's own
// check-spelling-while-typing is off instead, set before the first webview reads it: Chat's message box keeps spellcheck
// on, draws no underlines, and its text replacements fire (chateditor.tsx).
#[cfg(target_os = "macos")]
fn no_spelling_underlines() {
    use objc2_foundation::{ns_string, NSUserDefaults};
    NSUserDefaults::standardUserDefaults().setBool_forKey(false, ns_string!("WebContinuousSpellCheckingEnabled"));
}

fn main() {
    launchmarks::mark("main");
    bench::init();
    applog::install_panic_hook();
    macwindow::log_objc_exceptions();
    macwindow::catch_event_exceptions();
    #[cfg(target_os = "macos")]
    no_spelling_underlines();
    let scrubbed_env = shellenv::scrub_inherited_agent_env();
    let path_probe = shellenv::PathProbe::start();
    #[allow(unused_mut)]
    let mut context = tauri::generate_context!();
    // Windows only: the identifier there is arcterm's own (tauri.windows.conf.json), and a guest is decided from
    // %LOCALAPPDATA%. data_id names the local data dir every path below is built from: the legacy dev.arc.app for an
    // install that already keeps its data there, else the identifier.
    let local_app_data = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
    let guest = cfg!(windows)
        && bench::home().is_none()
        && paths::guest_from(
            std::env::var(paths::GUEST_ENV).ok().as_deref(),
            local_app_data.as_deref().is_some_and(paths::other_arc_installed),
        );
    let _ = GUEST.set(guest);
    let identifier = context.config().identifier.clone();
    let data_id = match &local_app_data {
        Some(local) if cfg!(windows) => {
            let legacy = paths::data_base_for(&local.join(paths::LEGACY_IDENTIFIER), cfg!(debug_assertions));
            paths::data_dir_identifier(&identifier, guest, legacy.is_dir()).to_string()
        }
        _ => identifier.clone(),
    };
    // a bench launch leaves the person's webview cache alone, whatever Settings → Storage marked
    let cache_note = if bench::home().is_some() {
        None
    } else {
        clear_webview_cache_at_launch(&data_id)
    };
    // the WebView2 profile (localStorage: drafts, layouts, prefs) stays beside the data it was kept with; Tauri's
    // default is <LOCALAPPDATA>/<identifier>/EBWebView. The dev block below sets its own.
    // An inherited folder is never this app's: it is whoever opened it, such as `task install` run in one of arcterm's
    // own terminals, which carried 1.17.0's wrong EBWebView/EBWebView into the reopened app.
    #[cfg(not(debug_assertions))]
    let inherited_webview_note = std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").map(|v| {
        std::env::remove_var("WEBVIEW2_USER_DATA_FOLDER");
        format!("[tauri] dropped an inherited WEBVIEW2_USER_DATA_FOLDER ({}): the app picks its own profile", v.to_string_lossy())
    });
    #[cfg(not(debug_assertions))]
    if data_id != identifier && bench::home().is_none() {
        if let Some(local) = &local_app_data {
            std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", paths::webview_user_data_folder(local, &data_id));
        }
    }
    // before the dev block below, which then keeps it: WebView2 reads it when the first webview is created
    if let Some(home) = bench::home() {
        std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", bench::webview_dir(home));
    }
    #[cfg(all(windows, not(debug_assertions)))]
    let inherited_port_note = drop_inherited_debug_port();
    // a bench launch opens no port: it runs beside the person's arcterm, which may hold it
    #[cfg(all(windows, not(debug_assertions)))]
    let debug_port_note = if bench::home().is_some() {
        None
    } else {
        open_debug_port_at_launch(&data_id)
    };
    // WebView2 reads these env vars before the webview is created, so they must be set here in
    // main (before the Tauri builder), not in the setup hook. Dev-only: compiled out of packaged.
    #[cfg(debug_assertions)]
    {
        // a dev launch (and every rebuild-restart) must not steal focus from the editor or
        // terminal. the window opens restored too: tao maximizes with SW_MAXIMIZE, which always
        // activates the window and would override focus=false. it starts hidden so setup can show
        // it behind the foreground window (show_behind_foreground).
        if let Some(w) = context.config_mut().app.windows.iter_mut().find(|w| w.label == MAIN_WINDOW_LABEL) {
            w.focus = false;
            w.maximized = false;
            // only Windows shows it again (show_behind_foreground); elsewhere it would never appear
            if cfg!(windows) {
                w.visible = false;
            }
        }
        // expose WebView2's Chrome DevTools Protocol on :9222 for visual verification.
        if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
            std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "--remote-debugging-port=9222");
        }
        // Isolate dev's WebView2 profile from a co-installed packaged build (same identifier =>
        // same default EBWebView profile). Sharing it lets a dev launch kill the running packaged
        // app's window+wavesrv. See paths::dev_webview_data_dir.
        if std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_none() {
            if let Some(local) = std::env::var_os("LOCALAPPDATA") {
                let app_local_data = PathBuf::from(local).join(&data_id);
                std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", paths::dev_webview_data_dir(&app_local_data));
            }
        }
    }
    // after the dev block, which sets its port only when nothing is set: a hidden page keeps its timers' pace
    // (pagevisible.rs). Every webview of the app reads the same, as WebView2 asks of webviews sharing a profile.
    #[cfg(windows)]
    std::env::set_var(
        pagevisible::ARGS_ENV,
        pagevisible::browser_args(std::env::var(pagevisible::ARGS_ENV).ok().as_deref()),
    );
    let auth_key = Uuid::new_v4().to_string();
    let builder = tauri::Builder::default();
    // First, so a second arcterm exits before it builds a window, opens Sidecar or spawns a wavesrv. Opening arcterm
    // again while it runs closed to the tray (the Start menu, a shortcut: its window has no taskbar button then) started
    // a second app whose wavesrv could not take wave.lock and exited, leaving a "did not report its ports" window, a
    // second Sidecar and a second tray icon (2026-11-18). Packaged only: a dev build shares the identifier, and a dev app
    // runs beside the installed one (and a worktree's beside that).
    // A bench launch (bench.rs) skips it, or it would hand off to the person's arcterm and exit.
    #[cfg(all(windows, not(debug_assertions)))]
    let builder = if bench::home().is_none() {
        builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main_window_again(app)))
    } else {
        builder
    };
    let builder = builder
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init());
    builder
        .manage(InitState::default())
        .manage(WavesrvChild(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            init::get_init,
            init::fe_log,
            commands::set_window_init_status,
            commands::open_external,
            commands::reveal_path,
            commands::open_path,
            canvas::capture_webview,
            clipboard::clipboard_text,
            droppaths::drag_pasteboard_paths,
            pagekeys::app_frame_action,
            pagekeys::app_frame_address,
            portcheck::port_answers,
            notify::notify_os,
            macwindow::set_folded_chrome,
            macwindow::redirect_minimize,
            winframe::hold_window_frame,
            winframe::cloak_window,
            foreground::app_foreground,
            foreground::raise_topmost,
            tray::set_tray_status,
            tray::tray_popover_size,
            sidecar::open_sidecar,
            sidecar::sidecar_form,
            sidecar::sidecar_pids,
            sidecar::sidecar_corner,
            filewindow::open_file_window,
            filewindow::file_window_pin,
            filewindow::file_window_pids
        ])
        .on_window_event(|window, event| {
            // the main window destroyed closes Sidecar; Sidecar destroyed tells the main window
            sidecar::on_window_event(window, event);
            // the main window destroyed closes every file window; each one destroyed becomes the record of where to open
            filewindow::on_window_event(window, event);
            // the close button only hides the window while the menu bar / tray icon shows, so the agents and the
            // icon's memory reading keep running; Quit (⌘Q, the popover's, the Dock's) still quits
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == MAIN_WINDOW_LABEL && tray::keeps_app_open(window.app_handle()) {
                    api.prevent_close();
                    applog::log_line("[tauri] the window is closed to the menu bar icon; arcterm keeps running");
                    let _ = window.hide();
                }
            }
        })
        .setup(move |app| {
            launchmarks::mark("setup");
            let is_dev = cfg!(debug_assertions);
            let manifest_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
            // resource_dir() only matters when packaged; avoid calling it in dev.
            let resource_dir = if is_dev { PathBuf::new() } else { app.path().resource_dir()? };
            let app_path = paths::resolve_app_path(is_dev, manifest_dir, &resource_dir);
            let data_base = match bench::home() {
                Some(home) => bench::data_base(home),
                None => paths::dev_data_base(
                    paths::data_base_for(&app.path().app_local_data_dir()?.with_file_name(&data_id), is_dev),
                    is_dev,
                    std::env::var_os(paths::DEV_DATA_DIR_ENV),
                ),
            };
            applog::init(&paths::data_home_dirs(&data_base).0);
            // wavesrv starts beside the window, not after it: building the webview takes about half a second and
            // the page then waits on wavesrv's ports, which nothing in wavesrv's own start needs the window for
            // (a launch on 2026-11-30: window at 584 ms, wavesrv spawned at 614 and ready at 1751, the page at 1345)
            {
                let handle = app.handle().clone();
                let auth_key = auth_key.clone();
                std::thread::spawn(move || start_backend(&handle, auth_key, app_path, data_base, path_probe, is_dev));
            }
            // The window is tauri.conf.json's, built here ("create": false) to hear a page's new windows: a link with
            // target=_blank or a window.open, from a pinned app's page or the cockpit, goes to the default browser.
            // Nothing else opens a second webview, so none is ever created for it. pagelinks.js sends a clicked outside
            // link in an agent's page there too; it is this window's alone.
            if let Some(conf) = app.config().app.windows.iter().find(|w| w.label == MAIN_WINDOW_LABEL) {
                tauri::WebviewWindowBuilder::from_config(app.handle(), conf)?
                    .initialization_script_for_all_frames(include_str!("pagelinks.js"))
                    .on_new_window(|url, _| {
                        commands::open_external(url.to_string());
                        tauri::webview::NewWindowResponse::Deny
                    })
                    .build()?;
                launchmarks::mark("window");
            }
            #[cfg(windows)]
            if let Some(hwnd) = app.get_webview_window("main").and_then(|w| w.hwnd().ok()) {
                use_resource_window_icons(hwnd.0 as isize);
            }
            #[cfg(all(windows, not(debug_assertions)))]
            let app_id_note = app
                .get_webview_window(MAIN_WINDOW_LABEL)
                .and_then(|w| set_window_app_user_model_id(&w, &app.config().identifier, false));
            macwindow::free_close_window_key();
            macwindow::watch_arrivals(app.handle());
            if let Some(w) = app.get_webview_window("main") {
                macwindow::show_in_mission_control(&w);
                framestorage::keep_frame_storage(&w);
                if !offscreen::place(&w) {
                    winframe::restore_and_track(&w);
                }
                pagekeys::watch(&w);
                droppaths::watch(&w);
                pagevisible::follow_window(&w);
                #[cfg(windows)]
                foreground::watch_taskbar(&w);
            }
            // seed the static identity fields before wavesrv parsing fills in the endpoints.
            {
                let state = app.state::<InitState>();
                let mut d = state.0.lock().unwrap();
                d.auth_key = auth_key.clone();
                d.app_version = app.package_info().version.to_string();
                d.platform = FE_PLATFORM.to_string();
                d.is_dev = cfg!(debug_assertions);
                d.user_name = std::env::var("USERNAME").or_else(|_| std::env::var("USER")).unwrap_or_default();
                d.host_name = host_name();
            }
            if let Some(home) = bench::home() {
                applog::log_line(&format!(
                    "[tauri] {} is set: a bench launch under {:?}, no single-instance lock, no global hooks",
                    bench::BENCH_HOME_ENV,
                    home
                ));
            }
            if let Some(note) = &cache_note {
                applog::log_line(note);
            }
            #[cfg(all(windows, not(debug_assertions)))]
            if let Some(note) = &app_id_note {
                applog::log_line(note);
            }
            #[cfg(all(windows, not(debug_assertions)))]
            if let Some(note) = &inherited_port_note {
                applog::log_line(note);
            }
            #[cfg(not(debug_assertions))]
            if let Some(note) = &inherited_webview_note {
                applog::log_line(note);
            }
            #[cfg(all(windows, not(debug_assertions)))]
            if let Some(note) = &debug_port_note {
                applog::log_line(note);
            }
            if !scrubbed_env.is_empty() {
                applog::log_line(&format!(
                    "[tauri] opened from an agent's shell; dropped {} so agents keep their transcripts and colors",
                    scrubbed_env.join(" ")
                ));
            }
            // tell a dev window from the installed app in the taskbar and Alt+Tab; the packaged title stays
            // tauri.conf.json's "arcterm"
            #[cfg(debug_assertions)]
            if let Some(w) = app.get_webview_window("main") {
                if let Err(e) = w.set_title("arcterm (dev)") {
                    applog::log_line(&format!("[tauri] setting the dev window title failed: {}", e));
                }
            }
            #[cfg(all(debug_assertions, windows))]
            if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                show_behind_foreground(&win);
            }
            // Linux gets no tray: the commands stay registered, and with no icon they do nothing
            #[cfg(any(target_os = "macos", windows))]
            if let Err(e) = tray::setup(app.handle()) {
                applog::log_line(&format!("[tauri] the tray icon failed: {e}"));
            }
            // Sidecar opens as last time when it was open at the last quit, once the main window is up and placed
            sidecar::reopen_at_launch(app.handle());
            Ok(())
        })
        .build(context)
        .expect("error while building tauri application")
        .run(|app_handle, event| {
            // The windows are still there when a quit is requested, and gone by Exit: Sidecar is read once more now
            if let tauri::RunEvent::ExitRequested { .. } = event {
                EXIT_REQUESTED.store(true, std::sync::atomic::Ordering::Relaxed);
                sidecar::on_exit_requested(app_handle);
            }
            // Kill wavesrv when the app exits so it doesn't orphan and hold wave.lock + its exe.
            if let tauri::RunEvent::Exit = event {
                tray::before_exit(app_handle);
                winframe::save(app_handle);
                sidecar::save(app_handle);
                if let Some(mut child) = app_handle.state::<WavesrvChild>().0.lock().unwrap().take() {
                    // A job holding a kept app no longer kills on close, so let wavesrv shut down on its own (its
                    // stdin closing): its shutdown reaps its blocks' trees, all but the kept app, which a kill skips.
                    #[cfg(windows)]
                    if keptapps::HOST_JOB_KEEPING.load(std::sync::atomic::Ordering::Relaxed) {
                        drop(child.stdin.take());
                        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
                        while std::time::Instant::now() < deadline && matches!(child.try_wait(), Ok(None)) {
                            std::thread::sleep(std::time::Duration::from_millis(50));
                        }
                    }
                    let _ = child.kill();
                }
                // An Exit with no ExitRequested before it is tao's WM_ENDSESSION: the installer's Restart Manager (or a
                // sign-out) ending us. tao 0.35 marks its loop destroyed and returns, but the process lives on and the
                // next window message panics "cannot move state from Destroyed" (every `task install` from 2026-11-13).
                // tao 0.37 exits the process there; until the bump reaches it, exit here once the cleanup is done.
                #[cfg(windows)]
                if !EXIT_REQUESTED.load(std::sync::atomic::Ordering::Relaxed) {
                    applog::log_line("[tauri] Windows ended the session (an installer or a sign-out); exiting");
                    app_handle.cleanup_before_exit();
                    std::process::exit(0);
                }
            }
            // A click on the Dock icon: the frontend brings a window folded into Sprout back (floatstore.ts), since
            // Sprout may be on another Space. macOS still does its own part (un-minimizing a minimized window).
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                use tauri::Emitter;
                let _ = app_handle.emit("app-reopen", ());
                // and shows a window closed to the menu bar icon, which macOS leaves hidden
                if let Some(win) = app_handle.get_webview_window(MAIN_WINDOW_LABEL) {
                    let hidden = !win.is_visible().unwrap_or(true) && !win.is_minimized().unwrap_or(true);
                    if hidden {
                        let _ = win.show();
                        let _ = win.set_focus();
                    }
                }
            }
        });
}

const MAIN_WINDOW_LABEL: &str = "main";

// arcterm was opened again while it runs: bring its window back (closed to the tray, minimized or behind others), as a
// click on the tray icon would, and grow a window folded into Sprout back (floatstore.ts hears "app-reopen"). The second
// instance handed us the right to take the foreground before it exited (the plugin's AllowSetForegroundWindow).
#[cfg(all(windows, not(debug_assertions)))]
fn show_main_window_again(app: &tauri::AppHandle) {
    use tauri::Emitter;
    applog::log_line("[tauri] arcterm was opened again: showing this window instead of starting a second arcterm");
    if let Some(win) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
    let _ = app.emit("app-reopen", ());
}

// Set by RunEvent::ExitRequested, which every quit arcterm asks for (app.exit, the last window closed, a restart)
// raises before RunEvent::Exit; read there to tell those from Windows ending the session.
static EXIT_REQUESTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

// a window shown without activation still opens at the top of the z-order and covers the editor,
// so the dev window is slotted directly behind whatever is in front before it is shown.
#[cfg(all(debug_assertions, windows))]
fn show_behind_foreground(win: &tauri::WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, SetWindowPos, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    };
    match win.hwnd() {
        Ok(hwnd) => {
            let fg = unsafe { GetForegroundWindow() };
            if !fg.is_invalid() {
                let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE;
                if let Err(e) = unsafe { SetWindowPos(hwnd, Some(fg), 0, 0, 0, 0, flags) } {
                    applog::log_line(&format!("[tauri] placing the dev window behind the foreground failed: {}", e));
                }
            }
        }
        Err(e) => applog::log_line(&format!("[tauri] dev window hwnd unavailable: {}", e)),
    }
    if let Err(e) = win.show() {
        applog::log_line(&format!("[tauri] showing the dev window failed: {}", e));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn a_failed_hook_install_is_logged_with_its_stderr() {
        #[cfg(unix)]
        use std::os::unix::process::ExitStatusExt;
        #[cfg(windows)]
        use std::os::windows::process::ExitStatusExt;
        use std::process::ExitStatus;
        // a unix wait status carries the exit code in its high byte; a Windows one is the code itself
        let code = |n: i32| ExitStatus::from_raw(if cfg!(windows) { n } else { n << 8 } as _);
        let ok = code(0);
        let failed = code(1);
        assert_eq!(hook_install_failure(ok, b"anything"), None);
        let line = hook_install_failure(failed, b"parsing settings.json: invalid character\r\n").unwrap();
        assert!(line.starts_with("[tauri] agent-hooks install failed ("), "{line}");
        assert!(line.contains(&failed.to_string()), "{line}");
        assert!(line.ends_with("parsing settings.json: invalid character"), "{line}");
    }

    #[test]
    fn finds_versioned_wsh_binary() {
        let dir = std::env::temp_dir().join(format!("arc-wsh-test-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        let wsh = format!("wsh-0.14.5-{}", wsh_suffix());
        fs::write(dir.join(wavesrv_name()), b"x").unwrap();
        fs::write(dir.join(&wsh), b"x").unwrap();
        // a wsh built for another platform must not match
        fs::write(dir.join("wsh-0.14.5-linux.mips64"), b"x").unwrap();

        let got = find_wsh_binary(&dir).expect("should find wsh");
        assert_eq!(got.file_name().unwrap().to_string_lossy(), wsh);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn picks_this_versions_wsh_over_older_ones() {
        let dir = std::env::temp_dir().join(format!("arc-wsh-multi-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        for v in ["0.15.21", "1.0.2", "1.0.3", "1.0.10"] {
            fs::write(dir.join(format!("wsh-{v}-{}", wsh_suffix())), b"x").unwrap();
        }
        let name = |p: PathBuf| p.file_name().unwrap().to_string_lossy().into_owned();

        // this build's own version wins, even when a higher one sits beside it
        let got = find_wsh_binary_for(&dir, "1.0.3").expect("should find wsh");
        assert_eq!(name(got), format!("wsh-1.0.3-{}", wsh_suffix()));
        // no exact match: the highest version, compared numerically (1.0.10 > 1.0.3 > 0.15.21)
        let got = find_wsh_binary_for(&dir, "9.9.9").expect("should find wsh");
        assert_eq!(name(got), format!("wsh-1.0.10-{}", wsh_suffix()));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn returns_none_when_no_wsh() {
        let dir = std::env::temp_dir().join(format!("arc-wsh-none-{}", std::process::id()));
        let _ = fs::create_dir_all(&dir);
        fs::write(dir.join(wavesrv_name()), b"x").unwrap();
        assert!(find_wsh_binary(&dir).is_none());
        let _ = fs::remove_dir_all(&dir);
    }

    // Proves the KILL_ON_JOB_CLOSE mechanism: once the last job handle closes, every process in the
    // job is terminated. Closing the handle here stands in for wave-tauri exiting (Ctrl+C, crash, or
    // quit) — the OS closes it identically in all three cases.
    #[cfg(windows)]
    #[test]
    fn job_kills_child_when_last_handle_closes() {
        use std::time::{Duration, Instant};
        use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};

        // long-lived child so it can't self-exit inside the test window
        let mut child = Command::new("cmd")
            .args(["/c", "ping", "-n", "30", "127.0.0.1"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .expect("spawn test child");

        let job = assign_kill_on_close_job(&child).expect("assign child to job");
        assert!(
            child.try_wait().unwrap().is_none(),
            "child died before the handle was closed"
        );

        unsafe { CloseHandle(job.0 as HANDLE) };

        let deadline = Instant::now() + Duration::from_secs(5);
        let mut exited = false;
        while Instant::now() < deadline {
            if child.try_wait().unwrap().is_some() {
                exited = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        let _ = child.kill(); // reap if the assertion is about to fail
        assert!(exited, "job did not kill child after its last handle closed");
    }
}
