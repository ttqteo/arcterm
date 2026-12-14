// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    FILE_WINDOW_OPEN_CODE_EVENT,
    fileWindowQuery,
    parseFileWindowQuery,
    type FileWindowTarget,
} from "./filewindowquery";

describe("fileWindowQuery and parseFileWindowQuery", () => {
    it("round-trips a target with every field", () => {
        const t: FileWindowTarget = {
            abs: "C:\\work\\arcterm\\docs\\notes.md",
            root: "C:\\work\\arcterm",
            line: 42,
            view: "diff",
            diff: { rel: "docs/notes.md", base: "a1b2c3d4", cwd: "C:\\work\\arcterm", end: "e5f6a7b8" },
        };
        expect(parseFileWindowQuery(fileWindowQuery(t))).toStrictEqual(t);
    });

    it("round-trips a target with only the file and the view", () => {
        const t: FileWindowTarget = { abs: "/home/u/readme.md", view: "preview" };
        const q = fileWindowQuery(t);
        expect(q).toBe("abs=%2Fhome%2Fu%2Freadme.md&view=preview");
        expect(parseFileWindowQuery(q)).toStrictEqual(t);
    });

    it("writes a field only when it is set", () => {
        const q = new URLSearchParams(
            fileWindowQuery({
                abs: "/p/a.go",
                root: null,
                view: "diff",
                diff: { rel: "a.go", base: "" },
            })
        );
        expect([...q.keys()].sort()).toEqual(["abs", "rel", "view"]);
        expect(q.get("rel")).toBe("a.go");
    });

    it("reads a diff with no base as HEAD", () => {
        const t = parseFileWindowQuery("abs=%2Fp%2Fa.go&view=diff&rel=a.go&cwd=%2Fp");
        expect(t).toStrictEqual({ abs: "/p/a.go", view: "diff", diff: { rel: "a.go", base: "", cwd: "/p" } });
    });

    it("keeps a Windows path with spaces and a # whole", () => {
        const t: FileWindowTarget = {
            abs: "C:\\Users\\An Binh\\notes #1\\plan & ideas.md",
            root: "C:\\Users\\An Binh\\notes #1",
            view: "source",
            line: 7,
        };
        const q = fileWindowQuery(t);
        expect(q).not.toContain("#");
        expect(q).not.toContain(" ");
        expect(parseFileWindowQuery(`?${q}`)).toStrictEqual(t);
    });

    it("reads the host's own parameters past the target", () => {
        expect(parseFileWindowQuery("abs=%2Fa.md&view=preview&pinned=1&frame=mac")).toStrictEqual({
            abs: "/a.md",
            view: "preview",
        });
    });

    it("is null without a file", () => {
        expect(parseFileWindowQuery("")).toBeNull();
        expect(parseFileWindowQuery("?view=source&line=3")).toBeNull();
        expect(parseFileWindowQuery("abs=")).toBeNull();
    });

    it("drops a line that is not a positive integer", () => {
        for (const bad of ["0", "-3", "1.5", "abc", "", "1e3", "07x"]) {
            expect(parseFileWindowQuery(`abs=%2Fa&line=${bad}`), `line=${bad}`).toStrictEqual({
                abs: "/a",
                view: "source",
            });
        }
        expect(parseFileWindowQuery("abs=%2Fa&line=12")).toMatchObject({ line: 12 });
    });

    it("reads an unknown or missing view as source", () => {
        expect(parseFileWindowQuery("abs=%2Fa&view=blame")).toMatchObject({ view: "source" });
        expect(parseFileWindowQuery("abs=%2Fa")).toMatchObject({ view: "source" });
        expect(parseFileWindowQuery("abs=%2Fa&view=preview")).toMatchObject({ view: "preview" });
    });

    it("has a diff only when rel is there", () => {
        const t = parseFileWindowQuery("abs=%2Fa&view=diff&base=abc&cwd=%2Fp&end=def");
        expect(t).toStrictEqual({ abs: "/a", view: "diff" });
    });
});

describe("FILE_WINDOW_OPEN_CODE_EVENT", () => {
    it("is the name the page emits and the main window's bridge listens for", () => {
        expect(FILE_WINDOW_OPEN_CODE_EVENT).toBe("filewindow:open-code");
    });
});
