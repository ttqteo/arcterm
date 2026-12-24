// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { boardOnScreen, boardViewOf } from "./boardinview";

const board = { project: "p", boardId: "b1" };
const open = new Map([["p/b1", board]]);
const bubbles = { "p/b1": ["a1"] };

describe("boardOnScreen", () => {
    it("is the board in front, for its own bubble only", () => {
        expect(boardOnScreen("a1", "p/b1", bubbles, open)).toBe(board);
        expect(boardOnScreen("a2", "p/b1", bubbles, open)).toBeUndefined();
    });

    it("is none while the board is closed or behind another view", () => {
        expect(boardOnScreen("a1", null, bubbles, open)).toBeUndefined();
        expect(boardOnScreen("a1", "p/b2", bubbles, open)).toBeUndefined();
        expect(boardOnScreen("a1", "p/b1", bubbles, new Map())).toBeUndefined();
    });
});

describe("boardViewOf", () => {
    const drawings = [
        { id: "f1", n: 1, title: "One" },
        { id: "f3", n: 3, title: "Three" },
    ];

    it("names the drawing in view and the selection", () => {
        expect(boardViewOf(board, { drawings, inView: "f3" }, ["s1"])).toEqual({
            project: "p",
            boardid: "b1",
            drawings: 2,
            selected: ["s1"],
            drawingid: "f3",
            drawingn: 3,
            drawingtitle: "Three",
        });
    });

    it("names no drawing with none in view, or before the canvas has loaded", () => {
        expect(boardViewOf(board, { drawings, inView: null }, []).drawingid).toBeUndefined();
        expect(boardViewOf(board, null, [])).toEqual({ project: "p", boardid: "b1", drawings: 0, selected: [] });
    });
});
