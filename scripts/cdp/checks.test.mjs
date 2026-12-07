import { describe, expect, it } from "vitest";
import { checks, show } from "./checks.mjs";

describe("checks", () => {
    it("names each condition, and the step holds only when every one does", () => {
        const c = checks();
        expect(c.eq("asks", ["A6"], ["A6"])).toBe(true);
        expect(c.has("head", "1 agreed · 3 open", "2 agreed · 3 open")).toBe(false);
        expect(c.is("no code block", true)).toBe(true);
        expect(c.ok).toBe(false);
        expect(c.list).toEqual([
            { name: "asks", ok: true, want: '["A6"]', got: '["A6"]' },
            { name: "head", ok: false, want: 'contains "2 agreed · 3 open"', got: '"1 agreed · 3 open"' },
            { name: "no code block", ok: true },
        ]);
    });

    it("reads a missing value as a failure, and says it was missing", () => {
        const c = checks();
        expect(c.has("head", undefined, "x")).toBe(false);
        expect(c.hasAll("lines", null, ["a"])).toBe(false);
        expect(c.is("count", 3 > 4, undefined)).toBe(false);
        expect(c.list.map((x) => x.got)).toEqual(["undefined", "null", "undefined"]);
    });

    it("checks every part of a list or string", () => {
        const c = checks();
        expect(c.hasAll("open", ["D2", "O5", "new"], ["D2", "new"])).toBe(true);
        expect(c.hasAll("older", "Agreed 1 Open 2", ["Agreed 1", "Ask 4"])).toBe(false);
        expect(c.list[1].want).toBe('contains "Agreed 1", "Ask 4"');
    });

    it("an empty list holds", () => {
        expect(checks().ok).toBe(true);
    });
});

describe("show", () => {
    it("cuts a long value with an ellipsis", () => {
        const s = show("x".repeat(500));
        expect(s.length).toBe(160);
        expect(s.endsWith("…")).toBe(true);
    });

    it("writes what JSON cannot", () => {
        const loop = {};
        loop.self = loop;
        expect(show(loop)).toBe("[object Object]");
        expect(show(undefined)).toBe("undefined");
    });
});
