// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { tipPlain } from "@/app/element/titletip";
import { describe, expect, it } from "vitest";
import { compactAlert, type AlertInput, type UsageReading } from "./compactalert";
import { LONG_WAIT_MS, RECENT_BYPASS_MS } from "./jobqueue";

const GIB = 2 ** 30;
const NOW = 10_000_000;

const cap = (o: Partial<CommandGetWorkerCapacityRtnData> = {}): CommandGetWorkerCapacityRtnData => ({
    totalbytes: 16 * GIB,
    availablebytes: 6 * GIB,
    perworkerbytes: 1.5 * GIB,
    heavybytes: 2 * GIB,
    measured: true,
    liveworkers: 2,
    reservebytes: 0,
    moreworkers: 3,
    cpupct: 30,
    ...o,
});

const snap = (o: Partial<ResMonSnapshotData> = {}): ResMonSnapshotData => ({
    supported: true,
    ready: true,
    ts: NOW,
    cpu: 42,
    mem: 3.2 * GIB,
    totalmem: 16 * GIB,
    busycpu: false,
    busymem: false,
    groups: [],
    ...o,
});

const queue = (o: Partial<JobQueueData> = {}): JobQueueData => ({ slots: 1, mode: "auto", jobs: [], ...o });
const waiting = (ms: number): JobQueueJob => ({ id: "w", name: "task check:ts", bytes: GIB, queuedts: NOW - ms });
const running: JobQueueJob = { id: "r", name: "go build", bytes: GIB, queuedts: NOW - 60_000, running: true };

const usage = (short: string, pct: number, provider = "claude"): UsageReading => ({
    provider,
    short,
    pct,
    tip: `${short}\t{${pct > 85 ? "hot" : pct > 60 ? "warn" : "ok"}:${pct}%}`,
});

const calm = (o: Partial<AlertInput> = {}): AlertInput => ({
    usage: [usage("5h", 20), usage("wk", 40)],
    cap: cap(),
    arc: snap(),
    jobs: queue({ jobs: [running] }),
    now: NOW,
    ...o,
});

const lowRam = cap({ availablebytes: 0.4 * GIB });
const stuck = queue({ jobs: [running, waiting(LONG_WAIT_MS + 60_000)] });
const hotWeek = [usage("5h", 30), usage("wk", 92)];
const busyCpu = snap({ cpu: 85, busycpu: true });

describe("compactAlert", () => {
    it("is null while nothing is at the red level", () => {
        expect(compactAlert(calm())).toBeNull();
    });

    it("is null before any reading lands", () => {
        expect(compactAlert({ usage: [], cap: null, arc: null, jobs: null, now: NOW })).toBeNull();
    });

    it("warns on free RAM below 512 MB, in the RAM chip's tone, and opens Consumers ranked by RAM", () => {
        expect(compactAlert(calm({ cap: lowRam }))).toMatchObject({
            kind: "ram",
            name: null,
            value: "0.4 GB free",
            tone: "warn",
            open: "ram",
        });
    });

    it("warns on a job that waited too long, and opens the Jobs popover", () => {
        expect(compactAlert(calm({ jobs: stuck }))).toMatchObject({
            kind: "jobs",
            value: "Jobs waiting 6m",
            tone: "warn",
            open: "jobs",
        });
    });

    it("warns when only bypasses ran", () => {
        const jobs = queue({ bypassed: 2, lastbypass: { name: "task build", ts: NOW - 60_000 } });
        expect(compactAlert(calm({ jobs }))).toMatchObject({
            kind: "jobs",
            value: "2 jobs ran unqueued",
            open: "jobs",
        });
        const old = queue({ bypassed: 2, lastbypass: { name: "x", ts: NOW - RECENT_BYPASS_MS - 1 } });
        expect(compactAlert(calm({ jobs: old }))).toBeNull();
    });

    it("gives no job warning while the queue is held or a Protect job runs", () => {
        expect(compactAlert(calm({ jobs: { ...stuck, held: true } }))).toBeNull();
        const guard: JobQueueJob = { ...running, protected: true };
        expect(compactAlert(calm({ jobs: { ...stuck, jobs: [guard, ...stuck.jobs.slice(1)] } }))).toBeNull();
    });

    it("warns on plan usage above 85%, its name muted before the number in red, and opens Consumers by tokens", () => {
        expect(compactAlert(calm({ usage: hotWeek }))).toMatchObject({
            kind: "usage",
            name: "wk",
            value: "92%",
            provider: "claude",
            tone: "hot",
            open: "tokens",
        });
    });

    it("shows the highest window above 85% when several are", () => {
        const usage2 = [usage("5h", 88), usage("wk", 95, "codex"), usage("5h", 90, "codex")];
        expect(compactAlert(calm({ usage: usage2 }))).toMatchObject({ name: "wk", value: "95%", provider: "codex" });
    });

    it("gives nothing for amber usage (60–85%)", () => {
        expect(compactAlert(calm({ usage: [usage("5h", 70), usage("wk", 85)] }))).toBeNull();
    });

    it("gives nothing for the machine's high CPU alone", () => {
        expect(compactAlert(calm({ cap: cap({ cpupct: 99 }) }))).toBeNull();
    });

    it("warns while the Resource Manager reads Arc busy, from its CPU or its memory, and opens Consumers by RAM", () => {
        expect(compactAlert(calm({ arc: busyCpu }))).toMatchObject({
            kind: "busy",
            value: "Arc 85% CPU",
            tone: "warn",
            open: "ram",
        });
        expect(compactAlert(calm({ arc: snap({ mem: 12.1 * GIB, busymem: true }) }))).toMatchObject({
            kind: "busy",
            value: "Arc 12.1 GB",
        });
    });

    it("reads no Arc busy before the Resource Manager is ready, or where it is not supported", () => {
        expect(compactAlert(calm({ arc: snap({ busycpu: true, ready: false }) }))).toBeNull();
        expect(compactAlert(calm({ arc: snap({ busymem: true, supported: false }) }))).toBeNull();
    });

    it("shows the heaviest: low RAM, then the job queue, then plan usage, then Arc busy", () => {
        const all = calm({ cap: lowRam, jobs: stuck, usage: hotWeek, arc: busyCpu });
        expect(compactAlert(all)?.kind).toBe("ram");
        expect(compactAlert({ ...all, cap: cap() })?.kind).toBe("jobs");
        expect(compactAlert({ ...all, cap: cap(), jobs: null })?.kind).toBe("usage");
        expect(compactAlert({ ...all, cap: cap(), jobs: null, usage: [] })?.kind).toBe("busy");
    });

    it("lists every warning that holds in its tooltip, one per line, under what a click opens", () => {
        const usage2 = [usage("5h", 88), usage("wk", 92)];
        const alert = compactAlert(calm({ cap: lowRam, jobs: stuck, usage: usage2, arc: busyCpu }));
        const lines = tipPlain(alert!.tip).split("\n");
        expect(lines[0]).toBe("RAM: click for what uses it");
        expect(lines[1]).toBe("");
        expect(lines.slice(2)).toEqual([
            "RAM\t0.4 GB free of 16 GB",
            "Jobs\twaiting 6m · 1 queued",
            "5h\t88%",
            "wk\t92%",
            "Arc\t85% CPU · 3.2 GB, high CPU",
        ]);
        expect(tipPlain(compactAlert(calm({ jobs: stuck }))!.tip).split("\n")[0]).toBe("Jobs: click for the queue");
        expect(tipPlain(compactAlert(calm({ usage: usage2 }))!.tip).split("\n")[0]).toBe(
            "Tokens: click for use by agent"
        );
    });

    it("tones each reading in its tooltip line", () => {
        const tip = compactAlert(calm({ cap: lowRam, usage: hotWeek }))!.tip;
        expect(tip).toContain("{warn:0.4 GB free}");
        expect(tip).toContain("{hot:92%}");
    });
});
