import { describe, expect, it } from "vitest";
import { boardFocusTarget, focusedLayout, isBoardFocused, unfocusedLayout, type FocusLayout } from "./boardfocus";

const BOARD = "board:proj\u0000b1";

describe("boardFocusTarget", () => {
    it("is null without a board, or with the board alone", () => {
        expect(boardFocusTarget({ ids: ["a", "b"], focused: "a" })).toBeNull();
        expect(boardFocusTarget({ ids: [BOARD], focused: BOARD })).toBeNull();
        expect(boardFocusTarget({ ids: [], focused: null })).toBeNull();
    });

    it("names the board's cell beside the chat, on either side", () => {
        expect(boardFocusTarget({ ids: ["a", BOARD], focused: "a" })).toEqual({ cell: BOARD });
        expect(boardFocusTarget({ ids: [BOARD, "a"], focused: "a" })).toEqual({ cell: BOARD });
    });

    it("names the board's cell whether it spans the width below or above another cell", () => {
        const below = {
            ids: ["a", BOARD],
            focused: "a",
            places: [
                { row: 1, col: 1, rowSpan: 1, colSpan: 2 },
                { row: 2, col: 1, rowSpan: 1, colSpan: 2 },
            ],
        };
        expect(boardFocusTarget(below)).toEqual({ cell: BOARD });
        const above = { ...below, ids: [BOARD, "a"] };
        expect(boardFocusTarget(above)).toEqual({ cell: BOARD });
    });

    it("names the board's cell in a three-cell grid", () => {
        expect(boardFocusTarget({ ids: ["a", BOARD, "c"], focused: "a" })).toEqual({ cell: BOARD });
        expect(boardFocusTarget({ ids: ["a", "b", BOARD], focused: "a" })).toEqual({ cell: BOARD });
    });

    it("names the first board cell when the grid has two", () => {
        const other = "board:proj\u0000b2";
        expect(boardFocusTarget({ ids: ["a", BOARD, other], focused: "a" })).toEqual({ cell: BOARD });
        expect(boardFocusTarget({ ids: ["a", other, BOARD], focused: "a" })).toEqual({ cell: other });
    });
});

describe("focus and back", () => {
    const before: FocusLayout = { treeFolded: false, railVisible: true, boardMax: false };

    it("folds the tree, hides the rail and expands the board", () => {
        expect(focusedLayout(before)).toEqual({ treeFolded: true, railVisible: false, boardMax: true });
    });

    it("reads as focused while the board is expanded, whatever the tree and the rail do", () => {
        const on = focusedLayout(before);
        expect(isBoardFocused(on)).toBe(true);
        // a file link opens the rail, and the tree can be opened by hand: still the bubble state
        expect(isBoardFocused({ ...on, railVisible: true })).toBe(true);
        expect(isBoardFocused({ ...on, treeFolded: false })).toBe(true);
        expect(isBoardFocused({ treeFolded: false, railVisible: true, boardMax: true })).toBe(true);
        expect(isBoardFocused({ ...on, boardMax: false })).toBe(false);
        expect(isBoardFocused(before)).toBe(false);
    });

    it("puts back what the press found, the Expand off", () => {
        const on = focusedLayout(before);
        expect(unfocusedLayout(on, before)).toEqual(before);
        // a press found the board already expanded: the Expand still goes off
        const found: FocusLayout = { treeFolded: false, railVisible: true, boardMax: true };
        expect(unfocusedLayout(on, found)).toEqual({ treeFolded: false, railVisible: true, boardMax: false });
    });

    it("with nothing kept, turns the Expand off and leaves the tree and the rail as they are", () => {
        expect(unfocusedLayout({ treeFolded: false, railVisible: true, boardMax: true }, null)).toEqual({
            treeFolded: false,
            railVisible: true,
            boardMax: false,
        });
        expect(unfocusedLayout({ treeFolded: true, railVisible: false, boardMax: true }, null)).toEqual({
            treeFolded: true,
            railVisible: false,
            boardMax: false,
        });
    });
});
