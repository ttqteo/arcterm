// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What wavesrv sent the page while the launch waited for its first frame, as one `launch traffic:` line. After the
// first commit the frame came seven 100 ms frames later with no script of 5 ms or more in any of them (2026-12-01):
// Chromium forcing a render past a main thread full of short tasks. This tells whether those tasks are the websocket's
// messages and the service calls' answers, or something else (React's 5 ms render slices).

/** One message or answer the page handled: when it began (epoch ms), what it was, its size and its handler's ms. */
export type TrafficRecord = { at: number; kind: "ws" | "service"; label: string; bytes: number; ms: number };

/** A stretch of the launch to sum over: its name and its start and end in epoch ms. */
export type TrafficPhase = [name: string, start: number, end: number];

const TOP_SHOWN = 4;

/**
 * Pure: a name for a websocket message: an event by its name, a call wavesrv makes into the page by its command, an
 * answer by the command it answers (`commandOf` looks the request up; "?" when it was another route's).
 */
export function wsLabel(msg: any, commandOf: (reqid: string) => string | undefined): string {
    if (msg == null) return "?";
    if (msg.command === "eventrecv") return `ev:${msg.data?.event ?? "?"}`;
    if (msg.command) return `cmd:${msg.command}`;
    if (msg.resid) return `resp:${commandOf(msg.resid) ?? "?"}`;
    return "?";
}

const mb = (bytes: number) => (bytes / (1024 * 1024)).toFixed(2);

function phasePart(records: TrafficRecord[], [name, start, end]: TrafficPhase): string {
    const inPhase = records.filter((r) => r.at >= start && r.at < end);
    const ws = inPhase.filter((r) => r.kind === "ws");
    const svc = inPhase.filter((r) => r.kind === "service");
    const sum = (rs: TrafficRecord[], k: "bytes" | "ms") => rs.reduce((s, r) => s + r[k], 0);
    const byLabel = new Map<string, { n: number; ms: number }>();
    for (const r of inPhase) {
        const e = byLabel.get(r.label) ?? { n: 0, ms: 0 };
        e.n++;
        e.ms += r.ms;
        byLabel.set(r.label, e);
    }
    const top = [...byLabel]
        .sort((a, b) => b[1].ms - a[1].ms || b[1].n - a[1].n)
        .slice(0, TOP_SHOWN)
        .map(([label, e]) => `${label} ${e.n}x ${e.ms.toFixed(0)}ms`);
    return (
        `${name} (${(end - start).toFixed(0)} ms): ws ${ws.length} msgs ${mb(sum(ws, "bytes"))} MB ${sum(ws, "ms").toFixed(0)} ms,` +
        ` service ${svc.length} answers ${sum(svc, "ms").toFixed(0)} ms` +
        (top.length ? ` (top ${top.join(", ")})` : "")
    );
}

/**
 * Pure: the `launch traffic:` line, one part per phase. A handler's ms is its synchronous run: the awaits it resumes
 * run as microtasks after it and are not counted, so a phase's handlers can sum to less than the time it held the page.
 */
export function trafficLine(records: TrafficRecord[], phases: TrafficPhase[]): string {
    return "launch traffic: " + phases.map((p) => phasePart(records, p)).join("; ");
}
