// The paths of the files and folders dropped on the page from Explorer. A webview `File` carries no path, and Tauri's own
// drag-drop event (which has them) needs `dragDropEnabled`, which takes HTML5 drag-and-drop away from the whole cockpit.
// WebView2 has a third way: the page posts the dropped `File`s or `FileSystemHandle`s with
// `chrome.webview.postMessageWithAdditionalObjects`, and here they arrive as ICoreWebView2File / ICoreWebView2FileSystemHandle,
// which know their path. The message is the string `{"arcDropPaths":"<id>"}`; the answer is DROP_PATHS_EVENT with that
// id (frontend/app/view/agents/droppaths.ts). It has to be a string: wry's own message handler (Tauri's IPC), added
// before this one, fails on any other message, and WebView2 calls no handler after one that failed. Tauri takes the
// string for a malformed IPC call and logs one console error in the page for it; nothing else happens.
//
// WKWebView has no such route, but AppKit keeps the last drag's items on the drag pasteboard after the drop: on macOS
// the page asks for them (`drag_pasteboard_paths`) while it handles the drop and checks they name the files it got.
// Finder puts file reference URLs there (file:///.file/id=…), which `filePathURL` turns into the path. Reading the drag
// pasteboard asks the person nothing, unlike the general one (clipboard.rs).
#[cfg(windows)]
use crate::applog::log_line;

#[cfg(windows)]
const DROP_PATHS_EVENT: &str = "drop-paths";

#[cfg(windows)]
#[derive(Clone, serde::Serialize)]
struct DropPaths {
    id: String,
    paths: Vec<String>,
    error: Option<String>,
}

// the id of a drop-paths request, from the message's JSON (a string holding the request's own JSON); None for any
// other message
#[cfg(any(windows, test))]
fn drop_request_id(json: &str) -> Option<String> {
    let inner = match serde_json::from_str::<serde_json::Value>(json).ok()? {
        serde_json::Value::String(s) => s,
        _ => return None,
    };
    let v: serde_json::Value = serde_json::from_str(&inner).ok()?;
    let id = v.as_object()?.get("arcDropPaths")?.as_str()?;
    (!id.is_empty()).then(|| id.to_string())
}

// a folder keeps a trailing separator, so the text it is typed into shows it is one
fn dropped_path(path: String, dir: bool) -> String {
    if dir && !path.ends_with(['\\', '/']) {
        path + std::path::MAIN_SEPARATOR_STR
    } else {
        path
    }
}

// The paths of the files and folders on the drag pasteboard (the last drag's, macOS), in their order; empty elsewhere
// and for a drag that held no file (promised files, such as Photos' or Mail's, are not on it as paths).
#[tauri::command]
pub fn drag_pasteboard_paths() -> Vec<String> {
    #[cfg(target_os = "macos")]
    {
        use objc2_app_kit::{NSPasteboard, NSPasteboardNameDrag, NSPasteboardTypeFileURL};
        use objc2_foundation::NSURL;

        let pb = NSPasteboard::pasteboardWithName(unsafe { NSPasteboardNameDrag });
        let Some(items) = pb.pasteboardItems() else {
            return Vec::new();
        };
        let mut out = Vec::new();
        for item in items.iter() {
            let Some(s) = item.stringForType(unsafe { NSPasteboardTypeFileURL }) else {
                continue;
            };
            let Some(url) = NSURL::URLWithString(&s).and_then(|u| u.filePathURL()) else {
                continue;
            };
            if let Some(path) = url.path() {
                out.push(dropped_path(path.to_string(), url.hasDirectoryPath()));
            }
        }
        out
    }
    #[cfg(not(target_os = "macos"))]
    Vec::new()
}

#[cfg(windows)]
pub fn watch(window: &tauri::WebviewWindow) {
    use tauri::Manager;
    let app = window.app_handle().clone();
    let res = window.with_webview(move |wv| unsafe {
        if let Err(e) = install(&wv.controller(), app) {
            log_line(&format!("[tauri] reading dropped files' paths failed: {e}"));
        }
    });
    if let Err(e) = res {
        log_line(&format!("[tauri] reading dropped files' paths failed: {e}"));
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
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2WebMessageReceivedEventArgs2;
    use webview2_com::WebMessageReceivedEventHandler;
    use windows::core::{Interface, PWSTR};

    let handler = WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else {
            return Ok(());
        };
        let mut json = PWSTR::null();
        if args.WebMessageAsJson(&mut json).is_err() {
            return Ok(());
        }
        let Some(id) = drop_request_id(&webview2_com::take_pwstr(json)) else {
            return Ok(());
        };
        let (paths, error) = match args
            .cast::<ICoreWebView2WebMessageReceivedEventArgs2>()
            .and_then(|a| paths_of(&a))
        {
            Ok(paths) => (paths, None),
            Err(e) => {
                log_line(&format!("[tauri] reading dropped files' paths failed: {e}"));
                (Vec::new(), Some(e.to_string()))
            }
        };
        let _ = app.emit(DROP_PATHS_EVENT, DropPaths { id, paths, error });
        Ok(())
    }));
    let mut token = 0i64;
    controller.CoreWebView2()?.add_WebMessageReceived(&handler, &mut token)?;
    Ok(())
}

// the paths of the message's File and FileSystemHandle objects, in their order; an object of another kind is skipped
#[cfg(windows)]
unsafe fn paths_of(
    args: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2WebMessageReceivedEventArgs2,
) -> windows::core::Result<Vec<String>> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2File, ICoreWebView2FileSystemHandle, COREWEBVIEW2_FILE_SYSTEM_HANDLE_KIND,
        COREWEBVIEW2_FILE_SYSTEM_HANDLE_KIND_DIRECTORY,
    };
    use windows::core::{Interface, PWSTR};

    // a getter that hands back no object says S_OK, which windows-rs turns into an error with that code: no
    // collection (the runtime did not pass the page's objects over, as with handles from a drop on some runtimes) is no
    // path, and the page then posts the drop's Files
    let none = |e: &windows::core::Error| e.code().is_ok();
    let objects = match args.AdditionalObjects() {
        Ok(objects) => objects,
        Err(e) if none(&e) => return Ok(Vec::new()),
        Err(e) => return Err(e),
    };
    let mut count = 0u32;
    objects.Count(&mut count)?;
    let mut out = Vec::new();
    for i in 0..count {
        let obj = match objects.GetValueAtIndex(i) {
            Ok(obj) => obj,
            Err(e) if none(&e) => continue,
            Err(e) => return Err(e),
        };
        let mut path = PWSTR::null();
        if let Ok(file) = obj.cast::<ICoreWebView2File>() {
            file.Path(&mut path)?;
            out.push(dropped_path(webview2_com::take_pwstr(path), false));
        } else if let Ok(handle) = obj.cast::<ICoreWebView2FileSystemHandle>() {
            let mut kind = COREWEBVIEW2_FILE_SYSTEM_HANDLE_KIND::default();
            handle.Kind(&mut kind)?;
            handle.Path(&mut path)?;
            let dir = kind == COREWEBVIEW2_FILE_SYSTEM_HANDLE_KIND_DIRECTORY;
            out.push(dropped_path(webview2_com::take_pwstr(path), dir));
        }
    }
    Ok(out.into_iter().filter(|p| !p.is_empty()).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_request_id_only_from_a_drop_paths_message() {
        assert_eq!(drop_request_id(r#""{\"arcDropPaths\":\"abc\"}""#), Some("abc".to_string()));
        // an object message never gets here past wry's handler, and is not the request's shape
        assert_eq!(drop_request_id(r#"{"arcDropPaths":"abc"}"#), None);
        assert_eq!(drop_request_id(r#""{\"cmd\":\"x\"}""#), None);
        assert_eq!(drop_request_id(r#""{\"arcDropPaths\":\"\"}""#), None);
        assert_eq!(drop_request_id(r#""not json""#), None);
        assert_eq!(drop_request_id("not json"), None);
    }

    #[test]
    fn marks_a_folder_with_a_trailing_separator() {
        let sep = std::path::MAIN_SEPARATOR_STR;
        assert_eq!(dropped_path(r"D:\a\b".into(), true), format!(r"D:\a\b{sep}"));
        assert_eq!(dropped_path(r"D:\a\b\".into(), true), r"D:\a\b\");
        assert_eq!(dropped_path("/a/b/".into(), true), "/a/b/");
        assert_eq!(dropped_path(r"D:\a\b.pdf".into(), false), r"D:\a\b.pdf");
    }
}
