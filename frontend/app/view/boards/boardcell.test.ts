// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { boardCellId, boardCellRef, isBoardCell } from "./boardcell";
import { parseBoardEntries, parseBoardKey } from "./boardentries";

const X = "board:arc/x";

describe("the board cell id", () => {
    it("round trips a board", () => {
        expect(boardCellId({ project: "arc", boardId: "x" })).toBe(X);
        expect(boardCellRef(X)).toEqual({ project: "arc", boardId: "x" });
        expect(isBoardCell(X)).toBe(true);
    });
    it("keeps a project with a slash in it: the id is after the last one", () => {
        const id = boardCellId({ project: "a/b", boardId: "x" });
        expect(boardCellRef(id)).toEqual({ project: "a/b", boardId: "x" });
    });
    it("is undefined for an agent or terminal id, and for a bare prefix", () => {
        expect(boardCellRef("a1")).toBeUndefined();
        expect(isBoardCell("a1")).toBe(false);
        expect(boardCellRef("board:")).toBeUndefined();
    });
    it("reads a cell saved before boards were cells of their own as a board cell of no board", () => {
        expect(isBoardCell("board:a1")).toBe(true);
        expect(boardCellRef("board:a1")).toBeUndefined();
    });
});

describe("the stored list", () => {
    it("keeps each well-formed board once and drops the rest", () => {
        expect(
            parseBoardEntries([
                { project: "arc", boardId: "x" },
                { project: "arc", boardId: "x" },
                { project: "", boardId: "y" },
                { project: "arc", boardId: "a/b" },
                null,
                "x",
            ])
        ).toEqual([{ project: "arc", boardId: "x" }]);
    });
    it("is empty for the old per-agent map and anything else that is no list", () => {
        expect(parseBoardEntries({ a1: { project: "arc", boardId: "x" } })).toEqual([]);
        expect(parseBoardEntries(null)).toEqual([]);
    });
    it("reads no board from a key with no id", () => {
        expect(parseBoardKey("arc/")).toBeUndefined();
        expect(parseBoardKey("x")).toBeUndefined();
    });
});
