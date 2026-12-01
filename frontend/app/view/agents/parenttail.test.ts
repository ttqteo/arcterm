// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { keepParentTail, PARENT_TAIL_KEEP_MS, parentTailAfter, parentTailAsk, type ParentTail } from "./parenttail";

const answer = (over: Partial<CommandGetAgentTranscriptRtnData>): CommandGetAgentTranscriptRtnData => ({
    lines: [],
    start: 0,
    total: 0,
    end: 0,
    ...over,
});

describe("parentTailAsk", () => {
    it("reads the tail when nothing is held", () => {
        expect(parentTailAsk("/t.jsonl", undefined, 2000)).toEqual({
            path: "/t.jsonl",
            maxlines: 2000,
            tasksdir: true,
            brief: true,
        });
    });

    it("reads only what was written after the held window", () => {
        const held: ParentTail = { path: "/t.jsonl", win: { lines: ["a"], start: 0, total: 1, end: 2 } };
        expect(parentTailAsk("/t.jsonl", held, 2000)).toEqual({
            path: "/t.jsonl",
            frombyte: 2,
            tasksdir: true,
            brief: true,
        });
    });

    it("reads the tail again for another path, or a window with no complete line", () => {
        const other: ParentTail = { path: "/old.jsonl", win: { lines: ["a"], start: 0, total: 1, end: 2 } };
        expect(parentTailAsk("/t.jsonl", other, 5).maxlines).toBe(5);
        const empty: ParentTail = { path: "/t.jsonl", win: { lines: [], start: 0, total: 0, end: 0 } };
        expect(parentTailAsk("/t.jsonl", empty, 5).frombyte).toBeUndefined();
    });
});

describe("parentTailAfter", () => {
    it("takes the first read as the window, without a half-written last line", () => {
        const asked = parentTailAsk("/t.jsonl", undefined, 3);
        const win = parentTailAfter(
            undefined,
            asked,
            answer({ lines: ["a", "b", "{"], start: 4, total: 7, end: 9, partial: true }),
            3
        );
        expect(win).toEqual({ lines: ["a", "b"], start: 4, total: 7, end: 9 });
    });

    it("appends what is new and keeps only the last maxLines", () => {
        const held: ParentTail = { path: "/t.jsonl", win: { lines: ["a", "b", "c"], start: 0, total: 3, end: 6 } };
        const asked = parentTailAsk("/t.jsonl", held, 3);
        const win = parentTailAfter(held, asked, answer({ lines: ["d", "e"], end: 10 }), 3);
        expect(win).toEqual({ lines: ["c", "d", "e"], start: 2, total: 5, end: 10 });
    });

    it("keeps the same window when nothing was written", () => {
        const held: ParentTail = { path: "/t.jsonl", win: { lines: ["a"], start: 0, total: 1, end: 2 } };
        const asked = parentTailAsk("/t.jsonl", held, 3);
        expect(parentTailAfter(held, asked, answer({ lines: [], end: 2 }), 3)).toBe(held.win);
    });

    it("asks for the tail again when the file was replaced", () => {
        const held: ParentTail = { path: "/t.jsonl", win: { lines: ["a"], start: 0, total: 1, end: 2 } };
        const asked = parentTailAsk("/t.jsonl", held, 3);
        expect(parentTailAfter(held, asked, answer({ lines: [], end: 0, reset: true }), 3)).toBe("reread");
    });
});

describe("keepParentTail", () => {
    const now = 1_000_000_000;
    it("keeps the window of an agent active within the keep time", () => {
        expect(keepParentTail(now - 1000, now, false)).toBe(true);
    });
    it("drops the window of a quiet agent, or one never active", () => {
        expect(keepParentTail(now - PARENT_TAIL_KEEP_MS - 1, now, false)).toBe(false);
        expect(keepParentTail(undefined, now, false)).toBe(false);
    });
    it("keeps the window while a subagent or background task runs, however quiet", () => {
        expect(keepParentTail(undefined, now, true)).toBe(true);
    });
});
