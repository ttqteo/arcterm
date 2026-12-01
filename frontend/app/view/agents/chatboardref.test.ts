import { describe, expect, it } from "vitest";
import type { BoardSplit } from "../boards/boardentries";
import { besideBoard, withBoardRef } from "./chatboardref";

const board: BoardSplit = { project: "thesis", boardId: "4e0f9655" };
const open = new Map([["thesis/4e0f9655", board]]);
// the attachments (boardbubbles.ts): board key -> the agents that are its bubbles
const bubbles = { "thesis/4e0f9655": ["a1", "a3"], "thesis/aaaa1111": ["a4"] };

describe("besideBoard", () => {
    it("gives an agent that is a bubble of an open board that board, whatever its place among the bubbles", () => {
        expect(besideBoard(bubbles, "a1", open)).toEqual(board);
        expect(besideBoard(bubbles, "a3", open)).toEqual(board);
    });

    it("is undefined for an agent on no board, a bubble of a closed board, or a board that is not in the open list", () => {
        expect(besideBoard(bubbles, "a2", open)).toBeUndefined();
        expect(besideBoard({}, "a1", open)).toBeUndefined();
        // a1 is the board's bubble, but the board is closed: it keeps its bubbles and shows no stage
        expect(besideBoard(bubbles, "a1", new Map())).toBeUndefined();
        // a4 is a bubble of another board, which is not open
        expect(besideBoard(bubbles, "a4", open)).toBeUndefined();
    });

    it("follows the agent when it moves to another board", () => {
        const other: BoardSplit = { project: "thesis", boardId: "aaaa1111" };
        const both = new Map<string, BoardSplit>([
            ["thesis/4e0f9655", board],
            ["thesis/aaaa1111", other],
        ]);
        const moved = { "thesis/4e0f9655": ["a3"], "thesis/aaaa1111": ["a4", "a1"] };
        expect(besideBoard(moved, "a1", both)).toEqual(other);
    });
});

describe("withBoardRef", () => {
    it("ends the message with the board's reference", () => {
        expect(withBoardRef("xem thử với board hiện tại", "4e0f9655")).toBe(
            "xem thử với board hiện tại board:4e0f9655"
        );
        expect(withBoardRef("vẽ lại band 3\n", "4e0f9655")).toBe("vẽ lại band 3 board:4e0f9655");
    });

    it("leaves a message that already names the board, by its id or a prefix of it", () => {
        expect(withBoardRef("sửa board:4e0f9655 đi", "4e0f9655")).toBe("sửa board:4e0f9655 đi");
        expect(withBoardRef("sửa board:4e0f đi", "4e0f9655")).toBe("sửa board:4e0f đi");
    });

    it("leaves empty text, a /command, a ! command and a missing board", () => {
        expect(withBoardRef("", "4e0f9655")).toBe("");
        expect(withBoardRef("  ", "4e0f9655")).toBe("  ");
        expect(withBoardRef("/compact", "4e0f9655")).toBe("/compact");
        expect(withBoardRef("! ls", "4e0f9655")).toBe("! ls");
        expect(withBoardRef("hello", undefined)).toBe("hello");
    });

    it("adds it beside another board's reference", () => {
        expect(withBoardRef("so với board:aaaa1111", "4e0f9655")).toBe("so với board:aaaa1111 board:4e0f9655");
    });
});
