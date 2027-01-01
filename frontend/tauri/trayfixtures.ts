// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Canned snapshots for tray.html?fixture=<name>: one per board of the menu-bar-popover canvas and of the subpages, for
// the CDP scenarios (scripts/cdp/scenarios.mjs tray-*). Not data anyone sees in the app.

import type { TrayPage, TraySnapshot } from "@/app/cockpit/traytypes";

const GB = 1024 ** 3;
const MB = 1024 ** 2;
const DGB = 1000 ** 3; // a disk counts in decimal GB

export interface TrayFixture {
    snapshot: TraySnapshot | null;
    page?: TrayPage;
    offline?: boolean;
    lastHeard?: number;
}

const MIN = 60_000;
const SINCE = 1_800_000_000_000;

const main: TraySnapshot = {
    platform: "mac",
    machine: {
        memTotal: 8 * GB,
        memAvailable: 1.3 * GB,
        pressure: "high",
        cpuPct: 17,
        swapTotal: 6 * GB,
        swapUsed: 4.6 * GB,
        disks: [{ name: "Macintosh HD", root: "/", total: 245 * DGB, free: 80.1 * DGB, arcBytes: 7.4 * DGB }],
    },
    jobs: [],
    jobsMode: "auto",
    pausedLeftMs: null,
    waits: [],
    waitsMore: 0,
    canWait: 0,
    canWaitKinds: [],
    working: 1,
    usage: {
        pct: 9,
        elapsedPct: 45,
        level: "ok",
        left: "2h 45m",
        weekPct: 31,
        title: "Claude's 5-hour window: resets in 2h45 · week 31%",
    },
    storage: {
        arcBytes: 7.4 * DGB,
        cleanableBytes: 7.2 * DGB,
        storeBytes: 0.6 * GB,
        rows: [
            {
                category: "runworktrees",
                title: "Run worktrees",
                bytes: 4.1 * GB,
                detail: "3 trees from finished runs. Their branches stay.",
                action: "Clean all",
                cleanableBytes: 4.1 * GB,
                go: null,
            },
            {
                category: "sessions",
                title: "Old Claude sessions",
                bytes: 1.3 * GB,
                detail: "Not touched in 30 days. Kept in the trash for 7 days.",
                action: "Move to trash",
                cleanableBytes: 1.3 * GB,
                go: null,
            },
            {
                category: "housekeeping",
                title: "Logs, cache and trash",
                bytes: 0.8 * GB,
                detail: "Rolled logs, the session trash and the interface cache.",
                action: "Clean",
                cleanableBytes: 0.8 * GB,
                go: null,
            },
            {
                category: "buildoutput",
                title: "Build output",
                bytes: 9.6 * GB,
                detail: "node_modules, target, dist in 4 projects. Cleaned per project.",
                action: null,
                cleanableBytes: 0,
                go: "settings",
            },
            {
                category: "canvases",
                title: "Design canvases",
                bytes: 12 * MB,
                detail: "9 canvases. Cleaned one by one in the gallery.",
                action: null,
                cleanableBytes: 0,
                go: "gallery",
            },
        ],
        lastAuto: { bytes: 1.1 * GB, ts: new Date().setHours(9, 12, 0, 0), error: "" },
    },
    consumers: {
        rows: [
            {
                blockId: "b1",
                name: "tray-popover",
                kind: "Claude agent",
                bytes: 3.0 * GB,
                heaviest: { pid: 4101, command: "go test ./pkg/orchestrate", bytes: 2.1 * GB },
            },
            {
                blockId: "b2",
                name: "office-pixel-art",
                kind: "Claude agent",
                bytes: 2.1 * GB,
                heaviest: { pid: 4202, command: "npm run dev", bytes: 1.4 * GB },
            },
            { blockId: "b3", name: "notes-cleanup", kind: "Claude agent", bytes: 0.4 * GB, heaviest: null },
        ],
        ownBytes: 0.6 * GB,
        arcBytes: 6.1 * GB,
        inRamBytes: 1.6 * GB,
        otherBytes: 0.6 * GB,
    },
    heardAt: null,
};

// board CanWait: nothing urgent, so what can wait is one line on its own
const canwait: TraySnapshot = { ...main, canWait: 2, canWaitKinds: ["rule", "council"] };

// a Mac with room, no swap file, no Claude plan reading and no storage scan yet
const quiet: TraySnapshot = {
    ...main,
    machine: { ...main.machine!, pressure: "normal", memAvailable: 4.9 * GB, cpuPct: 6, swapTotal: 0, swapUsed: 0 },
    consumers: null,
    storage: null,
    usage: null,
    working: 0,
};

const ask = (key: string, title: string, tail: string, ageMs: number, options: string[]) => ({
    key,
    since: SINCE,
    kind: "ask",
    ask: true,
    title,
    tail,
    ageMs,
    options,
    act: "Open",
    busy: false,
    sent: null,
    error: "",
});

// board Busy: the RAM about to run out, two questions, a gate, a job running and one queued
const busy: TraySnapshot = {
    ...main,
    machine: { ...main.machine!, pressure: "critical", memAvailable: 0.4 * GB, cpuPct: 64, swapUsed: 6.1 * GB },
    consumers: { ...main.consumers!, inRamBytes: 3.6 * GB },
    usage: { ...main.usage!, pct: 71, elapsedPct: 64, level: "warn", left: "1h 48m" },
    working: 3,
    waits: [
        ask("ask:queue", "Giữ hàng đợi khi RAM căng, hay cho job chạy luôn?", "Job queue", 4 * MIN, [
            "Giữ hàng đợi",
            "Chạy luôn",
        ]),
        ask("ask:final", "Final còn ba scenario chưa chạy được, bỏ cái nào?", "Resource Manager", 9 * MIN, [
            "Giữ cả ba",
            "Bỏ jarvis-pet",
            "Bỏ christmas-theme và consumers-popover",
        ]),
        {
            key: "dag-gate:rm",
            since: SINCE,
            kind: "gate",
            ask: false,
            title: "Build Resource Manager",
            tail: "",
            ageMs: 12 * MIN,
            options: [],
            act: "Approve",
            busy: false,
            sent: null,
            error: "",
        },
    ],
    canWait: 1,
    canWaitKinds: ["rule"],
    jobs: [
        {
            id: "j1",
            name: "task check:ts",
            bytes: 1.6 * GB,
            running: true,
            position: null,
            elapsedMs: 72_000,
            source: "Resource Manager",
            reason: "",
            engine: false,
            canOpen: true,
        },
        {
            id: "j2",
            name: "cargo test",
            bytes: 1.1 * GB,
            running: false,
            position: 1,
            elapsedMs: 40_000,
            source: "Sidecar drag",
            reason: "memory pressure critical",
            engine: false,
            canOpen: true,
        },
    ],
};

// the first question answered here, its words on the row until the agent has taken them; the gate's press was refused
const sent: TraySnapshot = {
    ...busy,
    waits: [
        { ...busy.waits[0], sent: "Giữ hàng đợi" },
        busy.waits[1],
        { ...busy.waits[2], error: "the run is not waiting at this gate" },
    ],
};

const paused: TraySnapshot = {
    ...main,
    machine: { ...main.machine!, cpuPct: 38 },
    pausedLeftMs: 52 * MIN,
    working: 2,
    usage: { ...main.usage!, pct: 91, elapsedPct: 64, level: "hot", left: "1h 48m", weekPct: 52 },
};

const windows: TraySnapshot = {
    ...main,
    platform: "win",
    machine: {
        ...main.machine!,
        pressure: "normal",
        // what a 32 GB PC reports: the widest figures the half-width tile must hold whole
        memTotal: 31.8 * GB,
        memAvailable: 19.2 * GB,
        cpuPct: 22,
        swapTotal: 19 * GB,
        swapUsed: 12.4 * GB,
        // a second drive holding the repos: the worktrees and build output are arcterm's share of D:, not of C:
        disks: [
            { name: "Local Disk (C:)", root: "C:\\", total: 511 * DGB, free: 335 * DGB, arcBytes: 7.4 * DGB },
            { name: "Data (D:)", root: "D:\\", total: 1000 * DGB, free: 447 * DGB, arcBytes: 13 * DGB },
        ],
    },
    consumers: { ...main.consumers!, inRamBytes: 5.1 * GB },
    storage: { ...main.storage!, arcBytes: 20.4 * DGB, cleanableBytes: 7.9 * DGB },
    canWait: 2,
    canWaitKinds: ["done", "due"],
    working: 4,
};

export const TRAY_FIXTURES: Record<string, TrayFixture> = {
    main: { snapshot: main },
    freeup: { snapshot: main, page: "freeup" },
    storage: { snapshot: main, page: "storage" },
    quiet: { snapshot: quiet },
    canwait: { snapshot: canwait },
    busy: { snapshot: busy },
    sent: { snapshot: sent },
    paused: { snapshot: paused },
    // local time, so the offline page's clock reads 14:29 in any zone
    offline: { snapshot: null, offline: true, lastHeard: new Date(2026, 9, 15, 14, 29).getTime() },
    windows: { snapshot: windows },
};
