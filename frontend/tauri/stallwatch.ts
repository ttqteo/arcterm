// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Logs each long animation frame (Chromium's Long Animation Frames API) to waveapp.log, so a main-thread stall shows
// what ran in it. Every packaged launch from 2026-11-20 to 11-23 went 12 to 43 s silent right after "cockpit rendered";
// the WebView read nothing meanwhile, and wavesrv's writes to it timed out and dropped the link. The packaged build has
// no CDP to profile it, so its frames say it here. WebKit has no such entries: there it logs nothing.
//
// Every LAG_WINDOW_MIN it also logs one "[lag]" line summing the frames of LAG_FRAME_MS or more in that window: the
// lag a person feels is mostly frames well under a second, which the [stall] lines leave out, and the census logs the
// renderer's memory on the same beat. Only frames while the app is in use count as felt: in focus, with a key, a
// press, a wheel or the pointer moving in the last IDLE_MS. A locked or dark screen leaves the window in focus and
// held ~450 ms a frame, 300-500 such frames per 10 min (every idle gap on 2026-12-12), so those are counted apart.

// a frame at least this long is a stall worth a line; a launch writes at most MAX_LINES of them
const LONG_FRAME_MS = 1000;
const MAX_LINES = 12;
const TOP_SCRIPTS = 3;

// a frame at least this long counts toward the window's [lag] line; the line comes every LAG_WINDOW_MIN minutes
const LAG_FRAME_MS = 200;
const LAG_WINDOW_MIN = 10;
// a window keeps at most this many frames (a frozen machine would otherwise pile them up)
const LAG_MAX_FRAMES = 2000;
// no input for this long and the person is taken to be away: reading a reply mostly stays under it, a locked screen or
// a dark display (15 min idle on AC) goes past it. A long watch with no input counts as away too, the price of it
export const IDLE_MS = 2 * 60_000;
// input times are noted at most once a second, and kept while a frame delivered late may still need them
const INPUT_NOTE_MS = 1000;
const INPUT_KEEP_MS = IDLE_MS + 60_000;
const INPUT_EVENTS = ["pointerdown", "keydown", "wheel"] as const;

type ScriptTiming = {
    invoker?: string;
    invokerType?: string;
    sourceURL?: string;
    sourceFunctionName?: string;
    sourceCharPosition?: number;
    duration: number;
    forcedStyleAndLayoutDuration?: number;
};

export type LongFrame = {
    startTime: number;
    duration: number;
    blockingDuration?: number;
    renderStart?: number;
    styleAndLayoutStart?: number;
    scripts?: ScriptTiming[];
};

function baseName(url: string | undefined): string {
    if (!url) {
        return "?";
    }
    const path = url.split(/[?#]/)[0];
    return path.slice(path.lastIndexOf("/") + 1) || path;
}

/** Pure: one waveapp.log line for a long frame: when it started (ms after the page loaded), how long it ran, how much
 *  of it scripts took and how much style and layout, then its longest scripts with where they came from. */
export function formatLongFrame(f: LongFrame): string {
    const scripts = [...(f.scripts ?? [])].sort((a, b) => b.duration - a.duration);
    const scriptMs = scripts.reduce((s, x) => s + x.duration, 0);
    const end = f.startTime + f.duration;
    const layoutMs = f.styleAndLayoutStart ? end - f.styleAndLayoutStart : 0;
    const forcedMs = scripts.reduce((s, x) => s + (x.forcedStyleAndLayoutDuration ?? 0), 0);
    const parts = [
        `[stall] frame at ${Math.round(f.startTime)}ms ran ${Math.round(f.duration)}ms`,
        `script=${Math.round(scriptMs)}ms forced-layout=${Math.round(forcedMs)}ms style+layout=${Math.round(layoutMs)}ms`,
    ];
    for (const s of scripts.slice(0, TOP_SCRIPTS)) {
        const fn = s.sourceFunctionName || "(anonymous)";
        parts.push(
            `| ${Math.round(s.duration)}ms ${s.invokerType ?? "?"}:${s.invoker ?? "?"} ${baseName(s.sourceURL)}:${s.sourceCharPosition ?? "?"} ${fn}`
        );
    }
    if (scripts.length > TOP_SCRIPTS) {
        parts.push(`| +${scripts.length - TOP_SCRIPTS} more`);
    }
    return parts.join(" ");
}

const secs = (ms: number) => (ms / 1000).toFixed(2);

/** Frames of a window counted apart from its slow ones: every long frame (the API reports those of 50 ms or more)
 *  while the app was in use, the slow frames while it was in focus with no input for IDLE_MS (`idle`), and the slow
 *  frames while it was out of focus (`away`). */
export type LagCounts = {
    busy: { count: number; ms: number };
    idle: { count: number; ms: number };
    away: { count: number; ms: number };
};

/** Pure: whether the person was using the app at `t`: an input at or before it, less than `idleMs` before. `inputs`
 *  are input times, oldest first; none at or before `t` reads as idle. */
export function inUseAt(inputs: readonly number[], t: number, idleMs: number): boolean {
    for (let i = inputs.length - 1; i >= 0; i--) {
        if (inputs[i] <= t) {
            return t - inputs[i] < idleMs;
        }
    }
    return false;
}

/** Pure: the input times after one more input at `now`: noted when `noteMs` has passed since the last one, and trimmed
 *  to those within `keepMs`, the newest always kept. Returns `inputs` itself when nothing changed. */
export function noteInput(inputs: readonly number[], now: number, noteMs: number, keepMs: number): readonly number[] {
    const last = inputs[inputs.length - 1];
    if (last != null && now - last < noteMs) {
        return inputs;
    }
    const next = [...inputs, now];
    let drop = 0;
    while (drop < next.length - 1 && next[drop] < now - keepMs) {
        drop++;
    }
    return drop > 0 ? next.slice(drop) : next;
}

/** Pure: whether the window had focus at `t`, by the focus changes noted so far (oldest first). */
export function focusedAt(changes: readonly { t: number; focused: boolean }[], t: number): boolean {
    let focused = changes[0]?.focused ?? true;
    for (const c of changes) {
        if (c.t > t) {
            break;
        }
        focused = c.focused;
    }
    return focused;
}

/** Pure: the [lag] line for one window's slow frames: how many, their time in all and how it split (scripts, the
 *  layout they forced, the frame's own style and layout, and the rest: paint, garbage collection, work outside JS),
 *  the JS heap when known, then the scripts that took longest, summed by where they came from. With `counts`, the
 *  slow frames are those while the app was in use, the lag a person feels: a window behind others still makes
 *  frames, each held ~400 ms (98% of a day's slow-frame time on 2026-12-11), and so does one in focus on a locked or
 *  dark screen; both are counted apart. */
export function formatLagWindow(
    frames: LongFrame[],
    minutes: number,
    heapMB: number | undefined,
    counts?: LagCounts
): string {
    const head = counts == null ? `[lag] last ${minutes}m:` : `[lag] last ${minutes}m, in use:`;
    const tail =
        counts == null
            ? ""
            : `; long frames (>=50ms) ${counts.busy.count}, ${secs(counts.busy.ms)} s` +
              `; idle (no input ${IDLE_MS / 60_000}m+) ${counts.idle.count} slow frames, ${(counts.idle.ms / 1000).toFixed(1)} s` +
              `; out of focus ${counts.away.count} slow frames, ${(counts.away.ms / 1000).toFixed(1)} s`;
    if (frames.length === 0) {
        return `${head} no slow frames (>=${LAG_FRAME_MS}ms)${tail}`;
    }
    let total = 0;
    let worst = 0;
    let scriptMs = 0;
    let forcedMs = 0;
    let layoutMs = 0;
    const by = new Map<string, number>();
    for (const f of frames) {
        total += f.duration;
        worst = Math.max(worst, f.duration);
        if (f.styleAndLayoutStart) {
            layoutMs += Math.max(0, f.startTime + f.duration - f.styleAndLayoutStart);
        }
        for (const x of f.scripts ?? []) {
            scriptMs += x.duration;
            forcedMs += x.forcedStyleAndLayoutDuration ?? 0;
            const k = `${x.invokerType ?? "?"}:${x.invoker ?? "?"} ${baseName(x.sourceURL)}:${x.sourceCharPosition ?? "?"} ${x.sourceFunctionName || "(anonymous)"}`;
            by.set(k, (by.get(k) ?? 0) + x.duration);
        }
    }
    const other = Math.max(0, total - scriptMs - layoutMs);
    let line =
        `${head} ${frames.length} slow frames (>=${LAG_FRAME_MS}ms), ${(total / 1000).toFixed(1)} s in all, worst ${Math.round(worst)}ms;` +
        ` script ${secs(scriptMs)} s (forced layout ${secs(forcedMs)} s), style+layout ${secs(layoutMs)} s, other ${secs(other)} s` +
        tail;
    if (heapMB != null) {
        line += `; js heap ${Math.round(heapMB)} MB`;
    }
    const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, TOP_SCRIPTS);
    for (const [k, ms] of top) {
        line += ` | ${secs(ms)} s ${k}`;
    }
    return line;
}

/** Watches for long frames from now on, writing each to `log`, up to MAX_LINES a launch, and a [lag] line every
 *  LAG_WINDOW_MIN minutes. */
export function installStallWatch(log: (msg: string) => void): void {
    const PO = (globalThis as any).PerformanceObserver;
    if (!PO || !(PO.supportedEntryTypes ?? []).includes("long-animation-frame")) {
        return;
    }
    let lines = 0;
    let windowFrames: LongFrame[] = [];
    const newCounts = (): LagCounts => ({
        busy: { count: 0, ms: 0 },
        idle: { count: 0, ms: 0 },
        away: { count: 0, ms: 0 },
    });
    let counts = newCounts();
    // the window's focus changes, by time, so a frame counts as one the person felt or not; kept short
    const focusChanges: { t: number; focused: boolean }[] = [{ t: performance.now(), focused: document.hasFocus() }];
    const noteFocus = () => {
        focusChanges.push({ t: performance.now(), focused: document.hasFocus() });
        if (focusChanges.length > 200) {
            focusChanges.splice(0, focusChanges.length - 100);
        }
    };
    window.addEventListener("focus", noteFocus);
    window.addEventListener("blur", noteFocus);
    // the person's input, by time, so a frame made while they were away counts apart; the launch counts as input
    let inputs: readonly number[] = [performance.now()];
    const onInput = () => {
        inputs = noteInput(inputs, performance.now(), INPUT_NOTE_MS, INPUT_KEEP_MS);
    };
    for (const type of INPUT_EVENTS) {
        window.addEventListener(type, onInput, { capture: true, passive: true });
    }
    // a move counts only when the pointer is somewhere new: one the page makes up when the content scrolls under a
    // still pointer (a Chat following a streaming agent) is no one there
    let pointerAt = "";
    const onMove = (e: PointerEvent) => {
        const at = `${e.screenX},${e.screenY}`;
        if (at !== pointerAt) {
            pointerAt = at;
            onInput();
        }
    };
    window.addEventListener("pointermove", onMove, { capture: true, passive: true });
    const obs = new PO((list: { getEntries(): LongFrame[] }) => {
        for (const f of list.getEntries()) {
            const slow = f.duration >= LAG_FRAME_MS;
            if (!focusedAt(focusChanges, f.startTime)) {
                if (slow) {
                    counts.away.count++;
                    counts.away.ms += f.duration;
                }
            } else if (!inUseAt(inputs, f.startTime + f.duration, IDLE_MS)) {
                if (slow) {
                    counts.idle.count++;
                    counts.idle.ms += f.duration;
                }
            } else {
                counts.busy.count++;
                counts.busy.ms += f.duration;
                if (slow && windowFrames.length < LAG_MAX_FRAMES) {
                    windowFrames.push(f);
                }
            }
            if (f.duration < LONG_FRAME_MS || lines >= MAX_LINES) {
                continue;
            }
            log(formatLongFrame(f));
            if (++lines >= MAX_LINES) {
                log(`[stall] ${MAX_LINES} long frames logged, no more this launch`);
            }
        }
    });
    setInterval(() => {
        const heap = (performance as any).memory?.usedJSHeapSize;
        log(formatLagWindow(windowFrames, LAG_WINDOW_MIN, heap == null ? undefined : heap / 1048576, counts));
        windowFrames = [];
        counts = newCounts();
    }, LAG_WINDOW_MIN * 60_000);
    try {
        obs.observe({ type: "long-animation-frame", buffered: true });
    } catch {
        // not supported after all
    }
}
