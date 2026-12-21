import { describe, expect, it } from "vitest";
import { lineAt, openKey, savedScroll, saveScroll, saveTopLine, startPlace, topFor } from "./filescroll";

describe("file scroll", () => {
    it("gives an open file back where it was left", () => {
        const ref = { abs: "/repo/a.md", root: "/repo" };
        saveScroll(ref, "preview", 840);
        expect(savedScroll(ref, "preview")).toBe(840);
    });

    it("keeps each view's place apart", () => {
        const ref = { abs: "/repo/a.md", root: "/repo" };
        saveScroll(ref, "preview", 840);
        saveScroll(ref, "source", 120);
        expect(savedScroll(ref, "preview")).toBe(840);
        expect(savedScroll(ref, "source")).toBe(120);
        expect(savedScroll(ref, "diff")).toBeUndefined();
    });

    it("starts a fresh open of the same file where its link points, not where the last one was left", () => {
        const first = { abs: "/repo/a.ts", root: "/repo" };
        saveScroll(first, "source", 500);
        expect(savedScroll({ abs: "/repo/a.ts", root: "/repo", line: 12 }, "source")).toBeUndefined();
    });

    it("gives each open its own key, so following the same link again is a new open", () => {
        const first = { abs: "/repo/a.md", root: "/repo", line: 286 };
        const again = { abs: "/repo/a.md", root: "/repo", line: 286 };
        expect(openKey(first)).toBe(openKey(first));
        expect(openKey(again)).not.toBe(openKey(first));
    });
});

describe("the reader's line across views", () => {
    it("opens a view at the line another view was left on", () => {
        const ref = { abs: "/repo/a.md", root: "/repo" };
        saveScroll(ref, "source", 300);
        saveScroll(ref, "diff", 900);
        saveTopLine(ref, "diff", 120);
        expect(startPlace(ref, "source")).toEqual({ kind: "line", line: 120 });
    });

    it("goes back to its own offset when it recorded the newest line itself", () => {
        const ref = { abs: "/repo/a.md", root: "/repo" };
        saveScroll(ref, "diff", 900);
        saveTopLine(ref, "diff", 120);
        expect(startPlace(ref, "diff")).toEqual({ kind: "top", top: 900 });
    });

    it("has no place for a view of a file nothing scrolled yet", () => {
        expect(startPlace({ abs: "/repo/a.md", root: "/repo" }, "source")).toBeUndefined();
    });

    it("reads the line of the last row at or above the top", () => {
        const marks = [
            { top: 16, line: 1 },
            { top: 60, line: 3 },
            { top: 140, line: 8 },
        ];
        expect(lineAt(marks, 0)).toBe(1);
        expect(lineAt(marks, 60)).toBe(3);
        expect(lineAt(marks, 100)).toBe(3);
        expect(lineAt(marks, 500)).toBe(8);
        expect(lineAt([], 40)).toBeUndefined();
    });

    it("scrolls to the row holding a line, or the nearest row above it", () => {
        const marks = [
            { top: 16, line: 1 },
            { top: 60, line: 3 },
            { top: 140, line: 8 },
        ];
        expect(topFor(marks, 3)).toBe(60);
        expect(topFor(marks, 5)).toBe(60);
        expect(topFor(marks, 99)).toBe(140);
        expect(lineAt(marks, topFor(marks, 8))).toBe(8);
        expect(topFor([], 4)).toBe(0);
    });
});
