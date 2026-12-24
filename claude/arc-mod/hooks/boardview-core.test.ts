import { describe, expect, it } from "vitest";
import { BoardViewNotes, parseBoardView, wantsBoardView } from "./boardview-core";

const view = (over: object = {}) =>
    JSON.stringify({
        boardid: "3f2a1b9c",
        name: "261224-evopov",
        drawings: 6,
        drawing: { id: "frame003", n: 3, title: "Kết quả" },
        shapes: ["rect0001 K1: Không nhận"],
        ...over,
    });

describe("wantsBoardView", () => {
    const person = { isActive: true, isInteractive: true, isCommand: false, originKind: "composer" };
    it("is for the person's own prompt in a live chat", () => {
        expect(wantsBoardView(person)).toBe(true);
        expect(wantsBoardView({ ...person, isCommand: true })).toBe(false);
        expect(wantsBoardView({ ...person, isInteractive: false })).toBe(false);
        expect(wantsBoardView({ ...person, isActive: false })).toBe(false);
        expect(wantsBoardView({ ...person, originKind: "peer" })).toBe(false);
    });
});

describe("parseBoardView", () => {
    it("is null for no board and for what is no view", () => {
        for (const out of ["", "\n", "{}", "null", "Error: x"]) {
            expect(parseBoardView(out)).toBeNull();
        }
    });
});

describe("BoardViewNotes", () => {
    it("names the board, the drawing, the selection and the text", () => {
        const note = new BoardViewNotes().note(view({ selected: ["rect0001 K1: Không nhận"], more: 4 }));
        expect(note).toContain('"261224-evopov" (board:3f2a1b9c)');
        expect(note).toContain('drawing 3 "Kết quả"');
        expect(note).toContain("Selected on it:\nrect0001 K1");
        expect(note).toContain("… and 4 more");
    });

    it("sends a drawing's text once, again when it changed, and again after a reset", () => {
        const notes = new BoardViewNotes();
        expect(notes.note(view())).toContain("K1: Không nhận");
        expect(notes.note(view())).not.toContain("K1: Không nhận");
        expect(notes.note(view({ shapes: ["rect0001 K1: bỏ"] }))).toContain("K1: bỏ");
        // another drawing between them does not make the first one new
        notes.note(view({ drawing: { id: "frame004", n: 4, title: "x" }, shapes: ["a b"] }));
        expect(notes.note(view({ shapes: ["rect0001 K1: bỏ"] }))).not.toContain("K1: bỏ");
        notes.reset();
        expect(notes.note(view({ shapes: ["rect0001 K1: bỏ"] }))).toContain("K1: bỏ");
    });

    it("says so with no drawing in view", () => {
        expect(new BoardViewNotes().note(view({ drawing: undefined, shapes: [] }))).toContain("No single drawing");
    });
});
