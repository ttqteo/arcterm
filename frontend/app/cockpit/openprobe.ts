// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Times a surface switch from the click to the frame after it, step by step, and logs one "[open]" line to
// waveapp.log. On 2026-12-15 a click on Jarvis froze 1.5-4 s five times in one long session (1-2 s of it layout the
// click forced), while the same open with the same data took 0.06-0.3 s on a test app: the [stall] line names only
// React's click listener, so this line says which step took the time and what the session held then.
//
// A switch is timed from its input to: the shell's render with the new surface, the style and then the layout the new
// DOM needs (forced first thing in the commit, so the reads after it find them done), the commit's layout effects, its
// passive effects, and the next frame. Named reads inside the switch (an agent header's fit, the Brief's cursor
// scroll) add their own time while it is open.

// a Jarvis open always logs (fast ones are the baseline); another surface logs from this long
const SLOW_SWITCH_MS = 300;
// a launch writes at most this many lines
const MAX_LINES = 60;

export type OpenProbe = {
    surface: string;
    from: string;
    /** the input's time, or the render's when no input led to the switch */
    input: number;
    render: number;
    styleMs?: number;
    layoutMs?: number;
    committed?: number;
    effects?: number;
    frame?: number;
    /** element count when the switch began */
    domBefore: number;
    /** named reads timed inside the switch, in ms */
    reads: Record<string, number>;
};

const ms = (n: number) => `${Math.round(n)}ms`;

/** Pure: whether a finished switch gets a line. */
export function shouldLogOpen(p: OpenProbe): boolean {
    return p.surface === "jarvis" || (p.frame ?? p.render) - p.input >= SLOW_SWITCH_MS;
}

/** Pure: the [open] line for a finished switch, with `context` (what the page and the surface held) after it. */
export function formatOpenProbe(p: OpenProbe, context: string[]): string {
    const end = p.frame ?? p.effects ?? p.committed ?? p.render;
    const steps = [`input→render ${ms(p.render - p.input)}`];
    if (p.committed != null) {
        const forced: string[] = [];
        if (p.styleMs != null) {
            forced.push(`style ${ms(p.styleMs)}`);
        }
        if (p.layoutMs != null) {
            forced.push(`layout ${ms(p.layoutMs)}`);
        }
        steps.push(`render→commit ${ms(p.committed - p.render)}${forced.length ? ` (${forced.join(", ")})` : ""}`);
    }
    if (p.effects != null && p.committed != null) {
        steps.push(`effects ${ms(p.effects - p.committed)}`);
    }
    if (p.frame != null && p.effects != null) {
        steps.push(`→frame ${ms(p.frame - p.effects)}`);
    }
    const reads = Object.entries(p.reads)
        .filter(([, v]) => v >= 1)
        .map(([k, v]) => `${k} ${ms(v)}`);
    let line = `[open] ${p.surface} from ${p.from}: ${ms(end - p.input)} | ${steps.join(", ")}`;
    if (reads.length > 0) {
        line += ` | reads: ${reads.join(", ")}`;
    }
    if (context.length > 0) {
        line += ` | ${context.join("; ")}`;
    }
    return line;
}

let pending: OpenProbe | null = null;
let lines = 0;
const describers = new Map<string, () => string>();

/** A surface's own words for the line (what it held open), read when its switch finishes. */
export function registerOpenProbeContext(surface: string, describe: () => string) {
    describers.set(surface, describe);
}

function elementCount(): number {
    return document.getElementsByTagName("*").length;
}

/** Starts timing a switch to `surface`, from the input being handled now when there is one. Called by the shell as it
 *  renders the switch. */
export function startOpenProbe(surface: string, from: string) {
    const now = performance.now();
    // the click (or key) whose handler set the surface: React renders a discrete update inside its dispatch
    const ev = (window as unknown as { event?: Event }).event;
    const input = ev != null && ev.timeStamp > 0 && ev.timeStamp <= now ? ev.timeStamp : now;
    pending = { surface, from, input, render: now, domBefore: elementCount(), reads: {} };
}

/** Whether a switch is being timed: a read worth naming checks this before timing itself. */
export function openProbeActive(): boolean {
    return pending != null;
}

/** Adds `ms` under `name` to the switch being timed. */
export function noteOpenRead(name: string, ms: number) {
    if (pending != null) {
        pending.reads[name] = (pending.reads[name] ?? 0) + ms;
    }
}

/** First thing in the switch's commit: forces the style, then the layout, the new DOM needs, timing each. Moved, not
 *  added: the commit's first size read would force both a moment later. */
export function forceOpenLayout() {
    if (pending == null || pending.committed != null) {
        return;
    }
    const root = document.documentElement;
    const t0 = performance.now();
    void getComputedStyle(root).display;
    const t1 = performance.now();
    void root.getBoundingClientRect();
    const t2 = performance.now();
    pending.styleMs = t1 - t0;
    pending.layoutMs = t2 - t1;
}

/** The switch's layout effects are done. */
export function markOpenCommitted() {
    if (pending != null && pending.committed == null) {
        pending.committed = performance.now();
    }
}

/** The switch's passive effects are done: waits for the next frame, then logs the line. */
export function markOpenEffects(log: (line: string) => void) {
    const p = pending;
    if (p == null || p.effects != null) {
        return;
    }
    p.effects = performance.now();
    requestAnimationFrame(() => {
        // after the frame's own style, layout and paint
        setTimeout(() => {
            if (pending === p) {
                pending = null;
            }
            p.frame = performance.now();
            if (!shouldLogOpen(p) || lines >= MAX_LINES) {
                return;
            }
            lines++;
            log(formatOpenProbe(p, pageContext(p)));
            if (lines >= MAX_LINES) {
                log(`[open] ${MAX_LINES} lines logged, no more this launch`);
            }
        }, 0);
    });
}

function pageContext(p: OpenProbe): string[] {
    const dom = elementCount();
    let sheets = 0;
    let rules = 0;
    for (const sheet of Array.from(document.styleSheets)) {
        sheets++;
        try {
            rules += sheet.cssRules.length;
        } catch {
            // a sheet from another origin does not list its rules
        }
    }
    const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
    const page = [
        `dom ${dom} (${dom >= p.domBefore ? "+" : ""}${dom - p.domBefore})`,
        `css ${sheets} sheets ${rules} rules`,
        `canvas ${document.getElementsByTagName("canvas").length}`,
        `iframe ${document.getElementsByTagName("iframe").length}`,
    ];
    if (heap != null) {
        page.push(`heap ${Math.round(heap / 1048576)} MB`);
    }
    const context = [page.join(", ")];
    const describe = describers.get(p.surface);
    if (describe != null) {
        try {
            context.push(describe());
        } catch (e) {
            context.push(`(no context: ${String(e)})`);
        }
    }
    return context;
}
