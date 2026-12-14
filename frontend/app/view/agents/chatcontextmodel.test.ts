// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, test } from "vitest";
import { contextPopover, readOnOpen, type ContextPopoverInput } from "./chatcontextmodel";

const base: ContextPopoverInput = {
    runtime: "claude",
    cwd: "C:/code/arcterm",
    pct: 20,
    max: 1_000_000,
    asleep: false,
    dozing: false,
};
const of = (over: Partial<ContextPopoverInput> = {}) => contextPopover({ ...base, ...over });

describe("contextPopover: which view", () => {
    test("a Claude agent with a folder and a window is readable, its live tokens the percent of the window", () => {
        const p = of();
        expect(p.view).toBe("breakdown");
        expect(p.liveTokens).toBe(200_000);
    });

    test("live tokens are rounded: 19.57% of 1M is 195.7k", () => {
        expect(of({ pct: 19.57 }).liveTokens).toBe(195_700);
        expect(of({ pct: 33.333, max: 200_000 }).liveTokens).toBe(66_666);
    });

    test("an agent that names no runtime is Claude", () => {
        expect(of({ runtime: undefined }).view).toBe("breakdown");
        expect(of({ runtime: "" }).view).toBe("breakdown");
    });

    test("a runtime with no /context (pi) is unreadable, so no read can start for its folder", () => {
        for (const runtime of ["pi", "codex"]) {
            const p = of({ runtime });
            expect(p.view).toBe("unreadable");
            expect(readOnOpen(p.view, "idle")).toBe(false);
        }
    });

    test("a Claude agent with no folder is unreadable", () => {
        for (const cwd of [null, undefined, "", "  "]) {
            expect(of({ cwd }).view).toBe("unreadable");
        }
    });

    test("a Claude agent with no window is unreadable, with no live tokens and no figure", () => {
        for (const max of [undefined, 0, -1]) {
            const p = of({ max });
            expect(p.view).toBe("unreadable");
            expect(p.liveTokens).toBeNull();
            expect(p.head).toEqual({ pct: "20%", tail: "used", figure: null });
        }
    });
});

describe("contextPopover: the head", () => {
    test("awake: '20%' used, and the tokens of the window, worded as the rail words them (fmtTok)", () => {
        expect(of().head).toEqual({ pct: "20%", tail: "used", figure: "200k of 1M" });
        expect(of({ pct: 19.57 }).head).toEqual({ pct: "20%", tail: "used", figure: "196k of 1M" });
        expect(of({ pct: 4.2 }).head).toEqual({ pct: "4%", tail: "used", figure: "42k of 1M" });
    });

    test("asleep: '20%' at last turn, with no figure", () => {
        expect(of({ asleep: true }).head).toEqual({ pct: "20%", tail: "at last turn", figure: null });
    });

    test("dozing still reads as awake", () => {
        expect(of({ dozing: true }).head.tail).toBe("used");
    });
});

describe("contextPopover: Compact", () => {
    test("shows for an awake agent, the unreadable ones too", () => {
        expect(of().compact).toBe(true);
        expect(of({ max: undefined }).compact).toBe(true);
        expect(of({ cwd: null }).compact).toBe(true);
    });

    test("asleep: no Compact", () => {
        expect(of({ asleep: true }).compact).toBe(false);
    });

    test("falling asleep: no Compact", () => {
        expect(of({ dozing: true }).compact).toBe(false);
    });
});

describe("contextPopover: the asleep look", () => {
    test("only a sleeping agent's figures are dimmed, and its cache line is left out", () => {
        expect(of({ asleep: true }).dim).toBe(true);
        expect(of({ asleep: true }).cacheLine).toBe(false);
        expect(of({ dozing: true }).dim).toBe(false);
        expect(of({ dozing: true }).cacheLine).toBe(true);
        expect(of().dim).toBe(false);
        expect(of().cacheLine).toBe(true);
    });

    test("the cache line belongs to the breakdown view alone", () => {
        expect(of({ max: undefined }).cacheLine).toBe(false);
        expect(of({ cwd: null }).cacheLine).toBe(false);
    });
});

describe("readOnOpen", () => {
    test("a readable folder that has not been read is read on open", () => {
        expect(readOnOpen("breakdown", "idle")).toBe(true);
    });

    test("a failed read stays until Try again; a ready or running one is left alone", () => {
        expect(readOnOpen("breakdown", "failed")).toBe(false);
        expect(readOnOpen("breakdown", "ready")).toBe(false);
        expect(readOnOpen("breakdown", "reading")).toBe(false);
    });

    test("an unreadable view never starts a read", () => {
        expect(readOnOpen("unreadable", "idle")).toBe(false);
    });
});
