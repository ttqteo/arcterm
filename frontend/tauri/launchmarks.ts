// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The whole launch as one `launch:` line in waveapp.log: the shell's marks (src-tauri/src/launchmarks.rs, through
// get_init) and the page's, all in epoch ms, each written as ms from when Windows created the process. Where the shell
// could not read that (not Windows) the line counts from its first mark and says so. A bench reads the line's origin
// beside the time it called spawn: a scan of a new exe can land before the process exists.

import type { LongFrame } from "./stallwatch";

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

/**
 * A long animation frame (50 ms or more) the page saw, in epoch ms: how long it ran, how much of it scripts took, how
 * much its style, layout and paint took, and its longest script. A long task covers only script; the frame also counts
 * the rendering after it, which is where a first frame can spend its time with no long task to show for it.
 */
export type LaunchFrame = {
    start: number;
    duration: number;
    script: number;
    layout: number;
    top?: string;
    /** ms of tasks before the rendering began; scripts under 5 ms are in here but not in `script` */
    tasks?: number;
    /** ms of the rendering's callbacks (rAF, ResizeObserver) before its style and layout */
    callbacks?: number;
};

const TOP_INVOKER_CHARS = 48;

/** Pure: the parts of a Long Animation Frames entry the launch keeps; `timeOrigin` turns its times into epoch ms. */
export function launchFrame(f: LongFrame, timeOrigin: number): LaunchFrame {
    const scripts = f.scripts ?? [];
    const end = f.startTime + f.duration;
    const top = scripts.reduce<NonNullable<LongFrame["scripts"]>[number] | undefined>(
        (best, s) => (best == null || s.duration > best.duration ? s : best),
        undefined
    );
    const frame: LaunchFrame = {
        start: timeOrigin + f.startTime,
        duration: f.duration,
        script: scripts.reduce((sum, s) => sum + s.duration, 0),
        layout: f.styleAndLayoutStart ? end - f.styleAndLayoutStart : 0,
        top:
            top == null
                ? undefined
                : `${top.duration.toFixed(0)} ${top.invokerType ?? "?"}:${(top.invoker ?? "?").slice(0, TOP_INVOKER_CHARS)}`,
    };
    if (f.renderStart) {
        frame.tasks = f.renderStart - f.startTime;
        frame.callbacks = f.styleAndLayoutStart ? f.styleAndLayoutStart - f.renderStart : end - f.renderStart;
    }
    return frame;
}

function frameSplit(f: LaunchFrame): string {
    const parts = [`script=${f.script.toFixed(0)}`];
    if (f.tasks != null) parts.push(`tasks=${f.tasks.toFixed(0)}`);
    if (f.callbacks != null) parts.push(`callbacks=${f.callbacks.toFixed(0)}`);
    parts.push(`style+layout=${f.layout.toFixed(0)}`);
    return parts.join(" ") + (f.top ? "; top " + f.top : "");
}

const LONG_FRAMES_SHOWN = 6;

/**
 * Pure: whether one of the frames ran through `at` (epoch ms). The first frame's rAF runs inside that frame, and
 * Chromium hands over its entry some time after the task that follows it: the launch waits for this before it writes
 * the long frames line.
 */
export function framesCover(frames: LaunchFrame[] | null, at: number): boolean {
    return frames?.some((f) => f.start <= at && at <= f.start + f.duration) ?? false;
}

/**
 * Pure: the long animation frames that started before `until`, their count and total, and the longest few in time
 * order as start+duration from the `launch:` line's origin, each with its script and style+layout ms and its longest
 * script. With `raf`, a line none of whose frames ran through it says so: the first frame was short, or its entry did
 * not come in time. Null when the page could not observe long animation frames (WebKit).
 */
export function longFrameLine(
    shell: ShellLaunchMarks | undefined,
    page: [string, number][],
    frames: LaunchFrame[] | null,
    until: number,
    raf?: number
): string | null {
    if (frames == null) {
        return null;
    }
    const o = launchOrigin(shell, sortedMarks(shell, page));
    const origin = o?.[1] ?? 0;
    const before = frames.filter((f) => f.start < until);
    const total = before.reduce((sum, f) => sum + f.duration, 0);
    const shown = [...before]
        .sort((a, b) => b.duration - a.duration)
        .slice(0, LONG_FRAMES_SHOWN)
        .sort((a, b) => a.start - b.start)
        .map((f) => `${(f.start - origin).toFixed(0)}+${f.duration.toFixed(0)} (${frameSplit(f)})`);
    const rest = before.length > shown.length ? ` (+${before.length - shown.length} shorter)` : "";
    const uncovered = raf != null && !framesCover(before, raf) ? "; none ran through raf" : "";
    return `launch long frames: ${before.length}, ${total.toFixed(0)} ms before frame${shown.length ? ": " + shown.join(" ") : ""}${rest}${uncovered}`;
}
