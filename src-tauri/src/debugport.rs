// The packaged app's Chrome DevTools Protocol port, for profiling the renderer under the person's real load. A dev
// build always opens :9222 (main.rs); a packaged build opens one only when `<data_home>/debug-port` holds a port
// number. A file, not an env var: the installer opens arcterm again on its own, and a file is read whichever way
// arcterm was opened. WebView2 only listens on 127.0.0.1, and the port lasts until the file is removed and arcterm is
// opened again. A port in the environment the packaged app was opened with is dropped first (without_port).
use std::path::Path;

/// The file in the data dir that asks for the port.
pub const MARKER_NAME: &str = "debug-port";

const ARG: &str = "--remote-debugging-port";

/// The port a marker file asks for: its first line, a number from 1024 up. Anything else asks for none.
pub fn port_in(contents: &str) -> Option<u16> {
    let port: u16 = contents.lines().next()?.trim().parse().ok()?;
    (port >= 1024).then_some(port)
}

/// The port `<data_home>/debug-port` asks for, None when the file is missing or holds no port.
pub fn marked_port(data_home: &Path) -> Option<u16> {
    port_in(&std::fs::read_to_string(data_home.join(MARKER_NAME)).ok()?)
}

/// WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS with the port added to what the launch already set. None when those
/// arguments name a port already: the launch's own wins.
pub fn browser_args(existing: Option<&str>, port: u16) -> Option<String> {
    let existing = existing.unwrap_or("").trim();
    if existing.contains(ARG) {
        return None;
    }
    let arg = format!("{ARG}={port}");
    Some(if existing.is_empty() { arg } else { format!("{existing} {arg}") })
}

/// The launch's WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS without a `--remote-debugging-port` it carried, or None when it
/// carried none. A packaged arcterm opens its port only from the marker file: a port in its environment came from
/// whoever opened it, most often an arcterm terminal (a dev build sets `--remote-debugging-port=9222` in its own
/// environment, and every shell it starts inherits it), through `task install`, `wsh detach` and the installer's
/// relaunch. On 2026-12-09 an installed 1.17.0 opened CDP on 9222 that way with no marker file.
pub fn without_port(existing: &str) -> Option<String> {
    let args: Vec<&str> = existing.split_whitespace().collect();
    let kept: Vec<&str> = args.iter().copied().filter(|a| !a.starts_with(&format!("{ARG}="))).collect();
    (kept.len() != args.len()).then(|| kept.join(" "))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_marker_names_its_port() {
        assert_eq!(port_in("9222"), Some(9222));
        assert_eq!(port_in(" 9333 \r\nfor the renderer profile"), Some(9333));
    }

    #[test]
    fn a_marker_without_a_usable_port_asks_for_none() {
        assert_eq!(port_in(""), None);
        assert_eq!(port_in("on"), None);
        assert_eq!(port_in("80"), None);
        assert_eq!(port_in("70000"), None);
    }

    #[test]
    fn the_port_joins_the_arguments_already_set() {
        assert_eq!(browser_args(None, 9222).as_deref(), Some("--remote-debugging-port=9222"));
        assert_eq!(
            browser_args(Some("--disable-gpu"), 9222).as_deref(),
            Some("--disable-gpu --remote-debugging-port=9222")
        );
    }

    #[test]
    fn a_port_the_launch_set_itself_wins() {
        assert_eq!(browser_args(Some("--remote-debugging-port=9300"), 9222), None);
    }

    #[test]
    fn an_inherited_port_is_dropped_and_the_other_arguments_stay() {
        assert_eq!(without_port("--remote-debugging-port=9222").as_deref(), Some(""));
        assert_eq!(
            without_port("--disable-gpu --remote-debugging-port=9222 --enable-features=X").as_deref(),
            Some("--disable-gpu --enable-features=X")
        );
    }

    #[test]
    fn arguments_without_a_port_are_left_alone() {
        assert_eq!(without_port(""), None);
        assert_eq!(without_port("--disable-gpu"), None);
        assert_eq!(without_port("--remote-debugging-pipe"), None);
    }

    #[test]
    fn a_missing_marker_asks_for_none() {
        let dir = std::env::temp_dir().join(format!("arc-debugport-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        assert_eq!(marked_port(&dir), None);
        std::fs::write(dir.join(MARKER_NAME), "9222\n").unwrap();
        assert_eq!(marked_port(&dir), Some(9222));
    }
}
