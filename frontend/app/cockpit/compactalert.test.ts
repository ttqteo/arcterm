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

const remote = (o: Partial<RemoteStatusData> = {}): RemoteStatusData => ({
    on: true,
    tunnel: "up",
    hostname: "arc.example.com",
    subscriptions: 1,
    ...o,
});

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
    remote: remote(),
    serversNoOwner: 0,
    now: NOW,
    ...o,
});

const lowRam = cap({ availablebytes: 0.4 * GIB });
const down = remote({ tunnel: "down", tunnelerror: "connection refused" });
const stuck = queue({ jobs: [running, waiting(LONG_WAIT_MS + 60_000)] });
const codexWeek = [usage("5h", 30, "codex"), usage("wk", 92, "codex")];
const busyCpu = snap({ cpu: 85, busycpu: true });
// paused with a job that queued before the pause and has waited since: both the job and the held warning hold
const pausedStuck = { ...stuck, pauseduntil: NOW + 42 * 60_000 };

describe("compactAlert", () => {
    it("is null while nothing warns", () => {
        expect(compactAlert(calm())).toBeNull();
    });

    it("is null before any reading lands", () => {
        expect(
            compactAlert({ usage: [], cap: null, arc: null, jobs: null, remote: null, serversNoOwner: 0, now: NOW })
        ).toBeNull();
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

    it("warns when the remote tunnel is down, and opens Settings > Remote", () => {
        expect(compactAlert(calm({ remote: down }))).toMatchObject({
            kind: "remote",
            name: null,
            value: "Remote down",
            provider: null,
            tone: "warn",
            open: "remote",
        });
    });

    it("gives no remote warning while remote is off, starting or on", () => {
        expect(compactAlert(calm({ remote: remote({ on: false }) }))).toBeNull();
        expect(compactAlert(calm({ remote: remote({ tunnel: "starting" }) }))).toBeNull();
        expect(compactAlert(calm({ remote: remote({ tunnel: "up" }) }))).toBeNull();
        // not configured yet: the chip is hidden, so there is nothing to be down
        expect(compactAlert(calm({ remote: remote({ on: false, missing: ["team"] }) }))).toBeNull();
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

    it("warns that the queue is held, with what waits, and opens the Jobs popover; never also a job warning", () => {
        const held = queue({ held: true, jobs: [running, waiting(60_000)] });
        expect(compactAlert(calm({ jobs: held }))).toMatchObject({
            kind: "held",
            name: null,
            value: "Jobs held · 1 queued",
            tone: "warn",
            open: "jobs",
        });
        // a held queue keeps its jobs waiting on purpose: a long wait is not a stuck queue
        const heldLong = { ...stuck, held: true };
        expect(compactAlert(calm({ jobs: heldLong }))).toMatchObject({ kind: "held", value: "Jobs held · 1 queued" });
        expect(compactAlert(calm({ jobs: queue({ held: true }) }))?.value).toBe("Jobs held");
    });

    it("warns that the queue is paused, with the time left, and opens the Jobs popover", () => {
        const paused = queue({ pauseduntil: NOW + 42 * 60_000 });
        expect(compactAlert(calm({ jobs: paused }))).toMatchObject({
            kind: "held",
            value: "Jobs paused 42m",
            tone: "warn",
            open: "jobs",
        });
        // a pause that ended is no pause
        expect(compactAlert(calm({ jobs: queue({ pauseduntil: NOW - 1 }) }))).toBeNull();
    });

    it("gives no job warning while a Protect job runs, held or paused or neither", () => {
        const guard: JobQueueJob = { ...running, protected: true };
        const jobs = [guard, ...stuck.jobs.slice(1)];
        expect(compactAlert(calm({ jobs: { ...stuck, jobs } }))).toBeNull();
        expect(compactAlert(calm({ jobs: { ...stuck, jobs, pauseduntil: NOW + 42 * 60_000 } }))).toBeNull();
    });

    it("warns on a non-Claude weekly window above 85%, its name muted before the number, and opens Consumers by tokens", () => {
        expect(compactAlert(calm({ usage: codexWeek }))).toMatchObject({
            kind: "usage",
            name: "wk",
            value: "92%",
            provider: "codex",
            tone: "hot",
            open: "spend",
        });
    });

    it("shows the highest of several non-Claude weekly windows above 85%", () => {
        const several = [usage("wk", 90, "codex"), usage("wk", 97, "pi"), usage("wk", 95, "claude")];
        expect(compactAlert(calm({ usage: several }))).toMatchObject({ name: "wk", value: "97%", provider: "pi" });
    });

    it("gives nothing for a Claude weekly window, which the Chat limit strip warns on", () => {
        expect(compactAlert(calm({ usage: [usage("5h", 30), usage("wk", 92)] }))).toBeNull();
    });

    it("gives nothing for a 5h window, whose meter on the bar turns red by itself", () => {
        expect(compactAlert(calm({ usage: [usage("5h", 95), usage("wk", 40)] }))).toBeNull();
        expect(compactAlert(calm({ usage: [usage("5h", 95, "codex"), usage("wk", 40, "codex")] }))).toBeNull();
    });

    it("gives nothing for amber usage (60–85%)", () => {
        expect(compactAlert(calm({ usage: [usage("5h", 70), usage("wk", 85, "codex")] }))).toBeNull();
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

    it("warns on servers with no owner, singular or plural, and opens the Servers popover", () => {
        expect(compactAlert(calm({ serversNoOwner: 1 }))).toMatchObject({
            kind: "servers",
            name: null,
            value: "1 server no owner",
            tone: "warn",
            open: "servers",
        });
        expect(compactAlert(calm({ serversNoOwner: 2 }))?.value).toBe("2 servers no owner");
        expect(compactAlert(calm({ serversNoOwner: 0 }))).toBeNull();
    });

    it("shows the heaviest: RAM, remote, jobs, plan usage, held, Arc busy, then servers", () => {
        let all = calm({
            cap: lowRam,
            remote: down,
            jobs: pausedStuck,
            usage: codexWeek,
            arc: busyCpu,
            serversNoOwner: 3,
        });
        // each step takes the top warning away and the next one shows
        const steps: [string, Partial<AlertInput>][] = [
            ["ram", { cap: cap() }],
            ["remote", { remote: remote() }],
            ["jobs", { jobs: { ...pausedStuck, jobs: [running] } }],
            ["usage", { usage: [] }],
            ["held", { jobs: null }],
            ["busy", { arc: null }],
            ["servers", { serversNoOwner: 0 }],
        ];
        for (const [kind, removeTop] of steps) {
            expect(compactAlert(all)?.kind).toBe(kind);
            all = { ...all, ...removeTop };
        }
        expect(compactAlert(all)).toBeNull();
    });

    it("lists every warning that holds in its tooltip, one per line, under what a click opens", () => {
        const all = calm({
            cap: lowRam,
            remote: down,
            jobs: pausedStuck,
            usage: [usage("5h", 88, "codex"), usage("wk", 92, "codex")],
            arc: busyCpu,
            serversNoOwner: 2,
        });
        const alert = compactAlert(all)!;
        const lines = tipPlain(alert.tip).split("\n");
        expect(lines[0]).toBe("RAM: click for what uses it");
        expect(lines[1]).toBe("");
        expect(lines.slice(2)).toEqual([
            "RAM\t0.4 GB free of 16 GB",
            "Remote\tTunnel down: connection refused",
            "Jobs\twaiting 6m · 1 queued",
            "wk\t92%",
            "Jobs\tpaused 42m · 1 running",
            "Arc\t85% CPU · 3.2 GB, high CPU",
            "Servers\t2 servers no owner",
        ]);
    });

    it("names what a click opens in the heading, for each kind that opens something other than Consumers", () => {
        const heading = (o: Partial<AlertInput>) => tipPlain(compactAlert(calm(o))!.tip).split("\n")[0];
        expect(heading({ jobs: stuck })).toBe("Jobs: click for the queue");
        expect(heading({ jobs: queue({ held: true }) })).toBe("Jobs: click for the queue");
        expect(heading({ usage: codexWeek })).toBe("Plan use: click for what spends it");
        expect(heading({ serversNoOwner: 1 })).toBe("Servers: click for the list");
        expect(heading({ remote: down })).toBe("Remote: click for Settings");
        expect(heading({ arc: busyCpu })).toBe("RAM: click for what uses it");
    });

    it("lists each non-Claude weekly window above 85% in the tooltip, and no 5h or Claude window", () => {
        const several = [
            usage("5h", 95, "codex"),
            usage("wk", 90, "codex"),
            usage("wk", 97, "pi"),
            usage("wk", 99, "claude"),
        ];
        const lines = tipPlain(compactAlert(calm({ usage: several }))!.tip).split("\n");
        expect(lines.slice(2)).toEqual(["wk\t90%", "wk\t97%"]);
    });

    it("tones each reading in its tooltip line", () => {
        const tip = compactAlert(calm({ cap: lowRam, usage: codexWeek }))!.tip;
        expect(tip).toContain("{warn:0.4 GB free}");
        expect(tip).toContain("{hot:92%}");
    });
});
