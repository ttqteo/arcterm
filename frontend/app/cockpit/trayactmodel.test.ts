// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { trayActPlan, type TrayActContext } from "./trayactmodel";
import type { TrayAct } from "./traytypes";

const NOW = 1_800_000_000_000;

const open = { id: "p1", verb: "open", label: "Open", target: { kind: "oref", ref: "agent:a1" } };

function ctx(over: Partial<TrayActContext> = {}): TrayActContext {
    return {
        peekRows: [
            {
                key: "ask:1",
                kind: "ask",
                source: "x",
                detail: "q",
                waitingsince: 0,
                primary: open,
                links: [],
                answers: [],
                form: null,
            },
            {
                key: "gate:1",
                kind: "dag-gate",
                source: "run",
                detail: null,
                waitingsince: 0,
                primary: { id: "g", verb: "approve-task", label: "Approve" },
                links: [open],
                answers: [],
                form: null,
            },
        ] as any,
        agents: [{ id: "a1", name: "alpha", blockId: "b1", state: "working" }] as any,
        jobQueue: {
            slots: 1,
            mode: "auto",
            jobs: [
                { id: "j1", name: "task check:ts", bytes: 1, queuedts: NOW, blockid: "b1" },
                { id: "j2", name: "no owner", bytes: 1, queuedts: NOW },
            ],
        } as any,
        storage: {
            scannedts: NOW,
            categories: [
                {
                    category: "sessions",
                    bytes: 3,
                    items: [
                        { id: "s1", cleanable: true },
                        { id: "s2", cleanable: true, guarded: true },
                        { id: "s3", cleanable: false },
                    ],
                },
                { category: "runworktrees", bytes: 2, items: [{ id: "w1", cleanable: true }] },
            ],
        } as any,
        now: NOW,
        ...over,
    };
}

const plan = (act: TrayAct, over?: Partial<TrayActContext>) => trayActPlan(act, ctx(over));

describe("trayActPlan", () => {
    it("lands settings and surfaces after raising the window", () => {
        expect(plan({ kind: "open-tray-settings" })).toEqual({
            raise: true,
            step: { kind: "settings", section: "general" },
        });
        expect(plan({ kind: "open-storage-settings" })).toEqual({
            raise: true,
            step: { kind: "settings", section: "storage" },
        });
        expect(plan({ kind: "open-more" })).toEqual({ raise: true, step: { kind: "surface", surface: "jarvis" } });
        expect(plan({ kind: "open-gallery" })).toEqual({ raise: true, step: { kind: "gallery" } });
        expect(plan({ kind: "open-arcterm" })).toEqual({ raise: true, step: { kind: "nothing" } });
    });
    it("opens a wait through its own open escort, or only raises when it has none", () => {
        expect(plan({ kind: "open-wait", key: "ask:1" })).toEqual({ raise: true, step: { kind: "act", act: open } });
        expect(plan({ kind: "open-wait", key: "gate:1" })).toEqual({ raise: true, step: { kind: "act", act: open } });
        expect(plan({ kind: "open-wait", key: "gone" })).toEqual({ raise: true, step: { kind: "nothing" } });
    });
    it("answers a question and presses a row's button in place, without raising the window", () => {
        const answer = { id: "ask:2:answer:2", verb: "answer", label: "A menu", agentId: "a1", option: 1 };
        const approve = { id: "g", verb: "approve-task", label: "Approve" };
        const peekRows = [
            { key: "ask:2", waitingsince: 7, primary: open, links: [], answers: [{ ...answer, option: 0 }, answer] },
            { key: "gate:2", waitingsince: 8, primary: approve, links: [open], answers: [] },
        ] as any;
        expect(plan({ kind: "answer", key: "ask:2", since: 7, option: 1 }, { peekRows })).toEqual({
            raise: false,
            step: { kind: "settle", key: "ask:2", since: 7, label: "A menu", act: answer },
        });
        expect(plan({ kind: "act-wait", key: "gate:2", since: 8 }, { peekRows })).toEqual({
            raise: false,
            step: { kind: "settle", key: "gate:2", since: 8, label: null, act: approve },
        });
    });
    it("does nothing for a press meant for a question that has gone or changed", () => {
        const peekRows = [
            { key: "ask:2", waitingsince: 9, primary: open, links: [], answers: [{ label: "A" }] },
        ] as any;
        const nothing = { raise: false, step: { kind: "nothing" } };
        expect(plan({ kind: "answer", key: "ask:2", since: 7, option: 0 }, { peekRows })).toEqual(nothing);
        expect(plan({ kind: "answer", key: "ask:2", since: 9, option: 4 }, { peekRows })).toEqual(nothing);
        expect(plan({ kind: "act-wait", key: "gone", since: 9 }, { peekRows })).toEqual(nothing);
    });
    it("raises the window for a button that opens something or asks first", () => {
        const pressed = (primary: object) =>
            plan(
                { kind: "act-wait", key: "k", since: 1 },
                { peekRows: [{ key: "k", waitingsince: 1, primary, links: [], answers: [] }] as any }
            );
        const landAnyway = { id: "l", verb: "land", label: "Land anyway", force: true };
        expect(pressed(open)).toEqual({ raise: true, step: { kind: "act", act: open } });
        expect(pressed(landAnyway)).toEqual({ raise: true, step: { kind: "act", act: landAnyway } });
        expect(pressed({ ...landAnyway, label: "Land again", force: undefined })?.raise).toBe(false);
    });
    it("opens a job's target and an agent by block id", () => {
        expect(plan({ kind: "open-job", id: "j1" })).toEqual({
            raise: true,
            step: { kind: "target", target: { kind: "agent", tabId: "a1" } },
        });
        expect(plan({ kind: "open-job", id: "j2" })).toEqual({ raise: true, step: { kind: "nothing" } });
        expect(plan({ kind: "open-agent", blockId: "b1" })).toEqual({
            raise: true,
            step: {
                kind: "act",
                act: { id: "tray:a1", verb: "open", label: "Open", target: { kind: "oref", ref: "agent:a1" } },
            },
        });
        expect(plan({ kind: "open-agent", blockId: "gone" })).toEqual({ raise: true, step: { kind: "nothing" } });
    });
    it("runs the queue's controls without raising the window", () => {
        expect(plan({ kind: "run-now", id: "j1" })).toEqual({ raise: false, step: { kind: "run-now", id: "j1" } });
        expect(plan({ kind: "skip", id: "j1" })).toEqual({ raise: false, step: { kind: "skip", id: "j1" } });
        expect(plan({ kind: "slots", value: "2" })).toEqual({
            raise: false,
            step: { kind: "config", patch: { "jobs:mode": "slots", "jobs:slots": 2 } },
        });
        expect(plan({ kind: "pause", ms: 3_600_000 })).toEqual({
            raise: false,
            step: { kind: "config", patch: { "jobs:pauseuntil": NOW + 3_600_000 } },
        });
        expect(plan({ kind: "pause", ms: null })).toEqual({
            raise: false,
            step: { kind: "config", patch: { "jobs:pauseuntil": 0 } },
        });
    });
    it("stops a process by its block and pid", () => {
        expect(plan({ kind: "stop", blockId: "b1", pid: 4202 })).toEqual({
            raise: false,
            step: { kind: "stop", blockid: "b1", pid: 4202 },
        });
    });
    it("cleans a category's cleanable, unguarded items, and gives sessions their age", () => {
        expect(plan({ kind: "clean", category: "sessions" })).toEqual({
            raise: false,
            step: { kind: "clean", category: "sessions", itemids: ["s1"], olderthandays: 30 },
        });
        expect(plan({ kind: "clean", category: "runworktrees" })).toEqual({
            raise: false,
            step: { kind: "clean", category: "runworktrees", itemids: ["w1"], olderthandays: undefined },
        });
        expect(plan({ kind: "clean", category: "runworktrees" }, { storage: null })).toMatchObject({
            step: { itemids: [] },
        });
    });
    it("keeps the popover's own state moves local", () => {
        expect(plan({ kind: "hello" })).toEqual({ raise: false, step: { kind: "hello" } });
        expect(plan({ kind: "page", page: "freeup" })).toEqual({
            raise: false,
            step: { kind: "page", page: "freeup" },
        });
    });
    it("leaves what only the host can do to the host", () => {
        for (const kind of ["close", "restart", "quit", "showlog", "open-monitor", "shown"] as const) {
            expect(plan({ kind })).toBeNull();
        }
    });
});
