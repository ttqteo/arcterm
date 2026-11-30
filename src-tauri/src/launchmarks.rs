// When each step of a launch happened, in epoch ms, so the shell's marks and the page's (performance.timeOrigin +
// now()) share one clock. get_init hands them to the page, which logs the whole launch as one `launch:` line
// (frontend/tauri/launchmarks.ts). The origin is when Windows created this process, read back with GetProcessTimes:
// anything a virus scanner does while the process starts happens after it, where a mark at main would miss it.
// A scan of the exe can still come before it (the kernel opens the file and maps its image first), so a bench that
// spawns the app also notes the time it called spawn.

use serde::Serialize;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Default, Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchMarks {
    // when the OS created this process, epoch ms; 0 where it is not read (not Windows), and the page then counts from
    // the first mark
    pub created: f64,
    // (name, epoch ms), in the order they were marked
    pub marks: Vec<(String, f64)>,
}

static MARKS: Mutex<Vec<(String, f64)>> = Mutex::new(Vec::new());

pub fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

pub fn mark(name: &str) {
    if let Ok(mut marks) = MARKS.lock() {
        marks.push((name.to_string(), now_ms()));
    }
}

pub fn snapshot() -> LaunchMarks {
    LaunchMarks {
        created: process_created_ms().unwrap_or(0.0),
        marks: MARKS.lock().map(|m| m.clone()).unwrap_or_default(),
    }
}

// a FILETIME counts 100 ns ticks from 1601-01-01; this is 1970-01-01 in those ticks
const FILETIME_UNIX_EPOCH: u64 = 116_444_736_000_000_000;

pub fn filetime_to_epoch_ms(ticks: u64) -> Option<f64> {
    ticks
        .checked_sub(FILETIME_UNIX_EPOCH)
        .map(|t| t as f64 / 10_000.0)
}

#[cfg(windows)]
fn process_created_ms() -> Option<f64> {
    use windows_sys::Win32::Foundation::FILETIME;
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, GetProcessTimes};
    let zero = FILETIME {
        dwLowDateTime: 0,
        dwHighDateTime: 0,
    };
    let (mut created, mut exited, mut kernel, mut user) = (zero, zero, zero, zero);
    // SAFETY: GetCurrentProcess returns a pseudo-handle that needs no closing; the four out pointers are live locals
    let ok = unsafe {
        GetProcessTimes(
            GetCurrentProcess(),
            &mut created,
            &mut exited,
            &mut kernel,
            &mut user,
        )
    };
    if ok == 0 {
        return None;
    }
    filetime_to_epoch_ms(((created.dwHighDateTime as u64) << 32) | created.dwLowDateTime as u64)
}

#[cfg(not(windows))]
fn process_created_ms() -> Option<f64> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filetime_converts_to_epoch_ms() {
        assert_eq!(filetime_to_epoch_ms(FILETIME_UNIX_EPOCH), Some(0.0));
        // 2026-11-30T00:00:00Z is 1_795_996_800 s after the epoch
        assert_eq!(
            filetime_to_epoch_ms(FILETIME_UNIX_EPOCH + 1_795_996_800 * 10_000_000 + 5_000),
            Some(1_795_996_800_000.5)
        );
        assert_eq!(filetime_to_epoch_ms(1), None);
    }

    #[cfg(windows)]
    #[test]
    fn this_process_was_created_before_now() {
        let created = process_created_ms().expect("GetProcessTimes reads our own process");
        let now = now_ms();
        assert!(
            created <= now && now - created < 24.0 * 3600.0 * 1000.0,
            "created {created}, now {now}"
        );
    }

    #[test]
    fn marks_come_back_in_order() {
        mark("a");
        mark("b");
        let names: Vec<String> = snapshot().marks.into_iter().map(|(n, _)| n).collect();
        let a = names.iter().position(|n| n == "a").unwrap();
        assert_eq!(names[a + 1], "b");
    }
}
