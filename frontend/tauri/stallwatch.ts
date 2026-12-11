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
// renderer's memory on the same beat.

// a frame at least this long is a stall worth a line; a launch writes at most MAX_LINES of them
const LONG_FRAME_MS = 1000;
const MAX_LINES = 12;
const TOP_SCRIPTS = 3;

// a frame at least this long counts toward the window's [lag] line; the line comes every LAG_WINDOW_MIN minutes
const LAG_FRAME_MS = 200;
const LAG_WINDOW_MIN = 10;
// a window keeps at most this many frames (a frozen machine would otherwise pile them up)
const LAG_MAX_FRAMES = 2000;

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
 *  while the window had focus, and the slow frames while it did not. */
export type LagCounts = { busy: { count: number; ms: number }; away: { count: number; ms: number } };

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
 *  slow frames are those while the window had focus, the lag a person feels: a window behind others still makes
 *  frames, each held ~400 ms (98% of a day's slow-frame time on 2026-12-11), and those are counted apart. */
export function formatLagWindow(
    frames: LongFrame[],
    minutes: number,
    heapMB: number | undefined,
    counts?: LagCounts
): string {
    const head = counts == null ? `[lag] last ${minutes}m:` : `[lag] last ${minutes}m, in focus:`;
    const tail =
        counts == null
            ? ""
            : `; long frames (>=50ms) ${counts.busy.count}, ${secs(counts.busy.ms)} s` +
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
    const newCounts = (): LagCounts => ({ busy: { count: 0, ms: 0 }, away: { count: 0, ms: 0 } });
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
    const obs = new PO((list: { getEntries(): LongFrame[] }) => {
        for (const f of list.getEntries()) {
            if (focusedAt(focusChanges, f.startTime)) {
                counts.busy.count++;
                counts.busy.ms += f.duration;
                if (f.duration >= LAG_FRAME_MS && windowFrames.length < LAG_MAX_FRAMES) {
                    windowFrames.push(f);
                }
            } else if (f.duration >= LAG_FRAME_MS) {
                counts.away.count++;
                counts.away.ms += f.duration;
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
