// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    noteDayLabel,
    noteKey,
    noteMarkdown,
    noteText,
    parseNoteText,
    pressArm,
    selectionAfterDelete,
} from "./palette-notes";

const note = (over: Partial<UserNote> = {}): UserNote => ({ id: "2026-10-08-a", title: "A", day: "2026-10-08", ...over });

describe("noteDayLabel", () => {
    it("names today and yesterday, across a month boundary too", () => {
        expect(noteDayLabel("2026-10-08", "2026-10-08")).toBe("today");
        expect(noteDayLabel("2026-09-30", "2026-10-01")).toBe("yesterday");
    });
    it("returns an older day as is", () => {
        expect(noteDayLabel("2026-10-05", "2026-10-08")).toBe("2026-10-05");
    });
});

describe("noteMarkdown", () => {
    it("reads as the file does", () => {
        expect(noteMarkdown(note({ body: "hello\nworld" }))).toBe("# A\n\nhello\nworld\n");
    });
    it("is the heading alone for an empty or missing body", () => {
        expect(noteMarkdown(note({ body: "" }))).toBe("# A\n");
        expect(noteMarkdown(note())).toBe("# A\n");
    });
    it("leaves no blank line beyond the single newline", () => {
        expect(noteMarkdown(note({ body: "x\n\n" }))).toBe("# A\n\nx\n");
    });
});

describe("parseNoteText", () => {
    it("takes the first line as the title and the rest as the body", () => {
        expect(parseNoteText("Ship it\n\n- one\n- two\n")).toEqual({ title: "Ship it", body: "- one\n- two" });
        expect(parseNoteText("only a title")).toEqual({ title: "only a title", body: "" });
    });
    it("skips blank lines above the title and drops a heading's #s", () => {
        expect(parseNoteText("\n  \n## Plan\nbody")).toEqual({ title: "Plan", body: "body" });
        expect(parseNoteText("#tag")).toEqual({ title: "#tag", body: "" });
    });
    it("is null for a blank box", () => {
        expect(parseNoteText("")).toBeNull();
        expect(parseNoteText(" \n\t\n")).toBeNull();
    });
    it("cuts a first line past the title limit and keeps it whole in the body", () => {
        const line = "é".repeat(150); // 300 bytes
        const r = parseNoteText(`${line}\nmore`)!;
        expect(new TextEncoder().encode(r.title).length).toBeLessThanOrEqual(200);
        expect(r.title.endsWith("…")).toBe(true);
        expect(r.body).toBe(`${line}\nmore`);
    });
    it("reads back what noteText writes", () => {
        const n = note({ title: "Call back", body: "about the port\n\nand the key" });
        expect(parseNoteText(noteText(n))).toEqual({ title: "Call back", body: "about the port\n\nand the key" });
        expect(noteText(note())).toBe("A");
    });
});

describe("pressArm", () => {
    const k = noteKey("a");
    it("arms on the first press and fires on the second", () => {
        const first = pressArm(null, "del", k);
        expect(first).toEqual({ armed: { key: "del", target: k }, fire: false });
        expect(pressArm(first.armed, "del", k)).toEqual({ armed: null, fire: true });
    });
    it("del on another note re-arms on that one", () => {
        const r = pressArm({ key: "del", target: k }, "del", noteKey("b"));
        expect(r).toEqual({ armed: { key: "del", target: noteKey("b") }, fire: false });
    });
});

describe("selectionAfterDelete", () => {
    it("keeps the middle, moves up from the last, and rests at 0 for the only note", () => {
        expect(selectionAfterDelete(1, 3)).toBe(1);
        expect(selectionAfterDelete(2, 3)).toBe(1);
        expect(selectionAfterDelete(0, 1)).toBe(0);
    });
});
