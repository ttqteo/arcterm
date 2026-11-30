// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The whole launch as one `launch:` line in waveapp.log: the shell's marks (src-tauri/src/launchmarks.rs, through
// get_init) and the page's, all in epoch ms, each written as ms from when Windows created the process. Where the shell
// could not read that (not Windows) the line counts from its first mark and says so. A bench reads the line's origin
// beside the time it called spawn: a scan of a new exe can land before the process exists.

/** The shell's marks as get_init carries them (Rust LaunchMarks, serde camelCase). */
export type ShellLaunchMarks = {
    /** When the OS created the shell's process, epoch ms; 0 when it was not read. */
    created: number;
    marks: [string, number][];
};

/** Now, in epoch ms on the clock the shell's marks use. */
export function pageNow(): number {
    return performance.timeOrigin + performance.now();
}

function sortedMarks(shell: ShellLaunchMarks | undefined, page: [string, number][]): [string, number][] {
    return [...(shell?.marks ?? []), ...page].sort((a, b) => a[1] - b[1]);
}

/** The process's creation when the shell read it, else the first mark; undefined with no marks. */
function launchOrigin(shell: ShellLaunchMarks | undefined, marks: [string, number][]): [string, number] | undefined {
    if ((shell?.created ?? 0) > 0) {
        return ["created", shell.created];
    }
    return marks[0];
}

/** Pure: the `launch:` line. Marks are sorted by time and written as ms from the origin, to a tenth. */
export function launchLine(shell: ShellLaunchMarks | undefined, page: [string, number][]): string {
    const marks = sortedMarks(shell, page);
    const o = launchOrigin(shell, marks);
    if (o == null) {
        return "launch: no marks";
    }
    const [originName, origin] = o;
    const parts = marks.map(([name, at]) => `${name}=${(at - origin).toFixed(1)}`);
    return `launch: ms from ${originName} (${origin.toFixed(1)} epoch ms) ${parts.join(" ")}`;
}

/** A long task the page saw: its start in epoch ms and how long it held the main thread. */
export type LongTask = [start: number, duration: number];

const LONG_TASKS_SHOWN = 8;

/**
 * Pure: where the page's main thread was held before the first frame. The long tasks (50 ms or more) that started
 * before `until`, their count and total, and the longest few as start+duration in ms from the `launch:` line's origin,
 * in time order. Null when the page could not observe long tasks.
 */
export function longTaskLine(
    shell: ShellLaunchMarks | undefined,
    page: [string, number][],
    tasks: LongTask[] | null,
    until: number
): string | null {
    if (tasks == null) {
        return null;
    }
    const o = launchOrigin(shell, sortedMarks(shell, page));
    const origin = o?.[1] ?? 0;
    const before = tasks.filter(([start]) => start < until);
    const total = before.reduce((sum, [, d]) => sum + d, 0);
    const shown = [...before]
        .sort((a, b) => b[1] - a[1])
        .slice(0, LONG_TASKS_SHOWN)
        .sort((a, b) => a[0] - b[0])
        .map(([start, d]) => `${(start - origin).toFixed(0)}+${d.toFixed(0)}`);
    const rest = before.length > shown.length ? ` (+${before.length - shown.length} shorter)` : "";
    return `launch long tasks: ${before.length}, ${total.toFixed(0)} ms before frame${shown.length ? ": " + shown.join(" ") : ""}${rest}`;
}
