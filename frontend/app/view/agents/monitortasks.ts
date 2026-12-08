// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure helpers over a BackgroundTask (transcriptprojection.ts): its kind (a Monitor watches, a background shell
// runs), the words a tree row and a peek show for it, and the tail of its output. No React and no Wave runtime
// imports, so the shapes are unit-testable on their own. A task that is not running reads as how it ended, never
// as a watch or a time left; a Monitor that has reported nothing reads as quiet, not as missing.

import { formatAgeShort, formatAgo } from "./agentsviewmodel";
import { monitorExpiresAt, type BackgroundTask, type BackgroundTaskStatus } from "./transcriptprojection";

export { monitorExpiresAt };

export type BackgroundTaskKind = "monitor" | "shell";

// a running Monitor is "watching"; every other state is the task's own status
export type BackgroundTaskState = "watching" | BackgroundTaskStatus;

// the peek's output read keeps this much of a task's output, which is also what its footer says it shows
export const OUTPUT_MAX_CHARS = 64 * 1024;

export function backgroundTaskKind(t: Pick<BackgroundTask, "monitor">): BackgroundTaskKind {
    return t.monitor ? "monitor" : "shell";
}

export function backgroundTaskState(t: Pick<BackgroundTask, "monitor" | "status">): BackgroundTaskState {
    return t.status === "running" && t.monitor ? "watching" : t.status;
}

export function backgroundTasksNoun(tasks: Pick<BackgroundTask, "monitor">[]): "shell tasks" | "monitors" | "tasks" {
    const monitors = tasks.filter((t) => t.monitor).length;
    if (monitors === 0) {
        return "shell tasks";
    }
    return monitors === tasks.length ? "monitors" : "tasks";
}

// a `wsh` command that only blocks until a council or another agent finishes, then prints its answer: `council wait`,
// `agents wait`, `agents send … --wait`. Its path may be quoted (`'C:/…/wsh.exe' council wait`)
const WSH_WAIT =
    /(?:^|[\s'"/\\;&|(])wsh(?:\.exe)?['"]?\s+(?:(?:council|agents)\s+wait\b|agents\s+send\b[^\n;&|]*\s--wait\b)/;

/** Pure: a background shell that only waits on a council or another agent, which the cockpit already shows on its
 *  own (the council card, the agent's row), so the tree and the chat box's background line leave it out. It still
 *  counts as the agent's background work everywhere else (its glyph, Close, the details rail). */
export function isWaitShell(t: Pick<BackgroundTask, "monitor" | "command">): boolean {
    return !t.monitor && t.command != null && WSH_WAIT.test(t.command);
}

/** Pure: "3 tasks", "2 monitors", "1 shell task" — a list named by the kinds in it. */
export function backgroundTasksLabel(tasks: Pick<BackgroundTask, "monitor">[]): string {
    const n = tasks.length;
    const noun = backgroundTasksNoun(tasks);
    if (n !== 1) {
        return `${n} ${noun}`;
    }
    return noun === "monitors" ? "1 monitor" : "1 shell task";
}

/** Local wall-clock HH:MM:SS, 24-hour whatever the locale. */
export function clockTime(ms: number): string {
    return new Date(ms).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
    });
}

/** Pure: "N events · 3m ago", or null when the Monitor has reported nothing. */
export function monitorEventsSummary(t: Pick<BackgroundTask, "events">, now: number): string | null {
    const events = t.events ?? [];
    if (events.length === 0) {
        return null;
    }
    const lastTs = events[events.length - 1].ts;
    const count = events.length === 1 ? "1 event" : `${events.length} events`;
    return `${count} · ${formatAgo(lastTs != null ? now - lastTs : undefined)}`;
}

/** Pure: a Monitor row's second line: how it is going while it runs, how it ended after. */
export function monitorSubline(t: BackgroundTask, now: number): string {
    if (t.status !== "running") {
        return `${t.status} · ${monitorEventsSummary(t, now) ?? "no events"}`;
    }
    const body =
        monitorEventsSummary(t, now) ??
        `no events yet · ${formatAgeShort(t.startMs != null ? now - t.startMs : undefined)}`;
    return t.persistent ? `persistent · ${body}` : body;
}

/** Pure: a task row's second line, either kind: "running · 5m" for a shell, the Monitor's own line for a Monitor, and
 *  "completed · 4m" (how long it ran, when known) for a shell that ended. */
export function backgroundTaskSubline(t: BackgroundTask, now: number): string {
    if (t.monitor) {
        return monitorSubline(t, now);
    }
    if (t.status === "running") {
        return `running · ${formatAgeShort(t.startMs != null ? Math.max(0, now - t.startMs) : undefined)}`;
    }
    return t.startMs != null && t.endMs != null
        ? `${t.status} · ${formatAgeShort(Math.max(0, t.endMs - t.startMs))}`
        : t.status;
}

/** Pure: "18m left" for a running Monitor, null when it is persistent, has ended, or its start or timeout is unknown. */
export function monitorTimeLeft(t: BackgroundTask, now: number): string | null {
    const expires = t.status === "running" ? monitorExpiresAt(t) : null;
    if (expires == null) {
        return null;
    }
    const left = expires - now;
    return left < 60_000 ? "<1m left" : `${Math.ceil(left / 60_000)}m left`;
}

/** Pure: the footer of a Monitor peek's Events tab. While it runs: what it has reported (or since when it has
 *  watched) and when it expires; once it has ended: what it reported and when it ended. */
export function monitorEventsFooter(t: BackgroundTask, now: number): { left: string; right: string | null } {
    const summary = monitorEventsSummary(t, now);
    if (t.status !== "running") {
        return { left: summary ?? "no events", right: t.endMs != null ? `ended ${clockTime(t.endMs)}` : "ended" };
    }
    const left = summary ?? (t.startMs != null ? `watching since ${clockTime(t.startMs)}` : "watching");
    const timeLeft = monitorTimeLeft(t, now)?.replace(/ left$/, "");
    return { left, right: t.persistent ? "persistent" : timeLeft != null ? `expires in ${timeLeft}` : null };
}

/** The output lines trimmed so their joined text is at most the last maxChars characters; a line
 *  the cut lands inside is dropped rather than shown as a fragment. */
export function outputTail(lines: string[], maxChars = OUTPUT_MAX_CHARS): string[] {
    const text = lines.join("\n");
    if (text.length <= maxChars) {
        return lines;
    }
    const cutAt = text.length - maxChars;
    let tail = text.slice(cutAt);
    const newline = tail.indexOf("\n");
    // a single line longer than the cap keeps its tail; showing nothing would read as no output
    if (text[cutAt - 1] !== "\n" && newline >= 0) {
        tail = tail.slice(newline + 1);
    }
    return tail.split("\n");
}

/** How many lines of an output file the panel's terminal starts from before it follows the rest. */
export const FOLLOW_TAIL_LINES = 500;

/** The command line a terminal in the panel runs to show an output file and follow it as it grows (the peek's Open
 *  in panel). It is typed at the shell's first prompt, and the shell can be bash, PowerShell or cmd on Windows, so
 *  there it hands the read to powershell, whose double-quoted argument each of those passes on whole; on a Mac `tail`
 *  in any shell. Each quotes the path for its own single quotes. */
export function followOutputCommand(path: string, windows: boolean): string {
    if (windows) {
        const p = path.replace(/'/g, "''");
        return `powershell -NoProfile -Command "Get-Content -LiteralPath '${p}' -Tail ${FOLLOW_TAIL_LINES} -Wait -Encoding UTF8"`;
    }
    const p = path.replace(/'/g, `'\\''`);
    return `tail -n ${FOLLOW_TAIL_LINES} -F '${p}'`;
}

/** The peek's size until it is dragged: its width, and the most its body grows to before it scrolls. */
export const PEEK_DEFAULT_WIDTH_PX = 560;
export const PEEK_DEFAULT_BODY_PX = 360;
/** The least a drag leaves it. */
export const PEEK_MIN_WIDTH_PX = 360;
export const PEEK_MIN_BODY_PX = 96;

/** The peek's width and its body's height; a null body fits its lines up to PEEK_DEFAULT_BODY_PX, a dragged one is
 *  that tall. */
export type PeekSize = { width: number; body: number | null };

export const PEEK_DEFAULT_SIZE: PeekSize = { width: PEEK_DEFAULT_WIDTH_PX, body: null };

function clampPx(px: number, min: number, max: number): number {
    return Math.round(Math.min(Math.max(px, min), Math.max(min, max)));
}

/** Pure: `size` held inside the room the window leaves (`maxWidth`, `maxBody`) and over the least a drag leaves. */
export function clampPeekSize(size: PeekSize, maxWidth: number, maxBody: number): PeekSize {
    return {
        width: clampPx(size.width, PEEK_MIN_WIDTH_PX, maxWidth),
        body: size.body == null ? null : clampPx(size.body, PEEK_MIN_BODY_PX, maxBody),
    };
}

/** Pure: the size the peek keeps between opens, read back from storage; anything unreadable is the default. */
export function parsePeekSize(raw: string | null): PeekSize {
    try {
        const v = raw == null ? null : JSON.parse(raw);
        const width = typeof v?.width === "number" && v.width > 0 ? v.width : PEEK_DEFAULT_WIDTH_PX;
        const body = typeof v?.body === "number" && v.body > 0 ? v.body : null;
        return { width, body };
    } catch {
        return PEEK_DEFAULT_SIZE;
    }
}

/** Pure: the task a peek names, by its agent and task id; undefined when the peek is closed or the agent no longer
 *  holds the task. An ended task is still found, so its peek can say how it ended. */
export function peekedTask(
    byAgentId: Readonly<Record<string, BackgroundTask[]>>,
    peek: { agentId: string; taskId: string } | null
): BackgroundTask | undefined {
    return peek == null ? undefined : byAgentId[peek.agentId]?.find((t) => t.taskId === peek.taskId);
}
