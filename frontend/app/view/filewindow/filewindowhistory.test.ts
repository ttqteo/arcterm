// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    diffSource,
    entryOfTarget,
    follow,
    goBack,
    goForward,
    linkEntry,
    linkView,
    needsGitProbe,
    openedEntry,
    setView,
    shownView,
    splitAbs,
    startHistory,
    windowViews,
} from "./filewindowhistory";

const root = "/repo";
const start = () => startHistory(entryOfTarget({ abs: "/repo/docs/a.md", root, view: "preview" }));

describe("entryOfTarget", () => {
    it("carries the file, root, line, view and base the query named", () => {
        const e = entryOfTarget({
            abs: "/repo/a.md",
            root,
            line: 7,
            view: "diff",
            diff: { rel: "a.md", base: "abc", cwd: root, end: "def" },
        });
        expect(e.ref).toEqual({ abs: "/repo/a.md", root, line: 7 });
        expect(e.view).toBe("diff");
        expect(e.diff).toEqual({ rel: "a.md", base: "abc", cwd: root, end: "def" });
    });

    it("reads a missing root as null and leaves out what the query lacks", () => {
        const e = entryOfTarget({ abs: "/x/a.ts", view: "source" });
        expect(e.ref).toEqual({ abs: "/x/a.ts", root: null });
        expect("line" in e.ref).toBe(false);
        expect("diff" in e).toBe(false);
    });
});

describe("history", () => {
    it("follows a link: the file on show goes to Back and the link's file shows", () => {
        const h = follow(start(), linkEntry("/repo/src/app.ts", root, null));
        expect(h.current.ref.abs).toBe("/repo/src/app.ts");
        expect(h.back.map((e) => e.ref.abs)).toEqual(["/repo/docs/a.md"]);
        expect(h.forward).toEqual([]);
    });

    it("goes back and forward, moving the file on show between the lists", () => {
        const followed = follow(start(), linkEntry("/repo/src/app.ts", root, 12));
        const back = goBack(followed);
        expect(back.current.ref.abs).toBe("/repo/docs/a.md");
        expect(back.back).toEqual([]);
        expect(back.forward.map((e) => e.ref.abs)).toEqual(["/repo/src/app.ts"]);
        const again = goForward(back);
        expect(again.current.ref.abs).toBe("/repo/src/app.ts");
        expect(again.current.ref.line).toBe(12);
        expect(again.forward).toEqual([]);
        expect(again.back.map((e) => e.ref.abs)).toEqual(["/repo/docs/a.md"]);
    });

    it("answers the same history where there is nowhere to go", () => {
        const h = start();
        expect(goBack(h)).toBe(h);
        expect(goForward(h)).toBe(h);
    });

    it("drops the forward list when a link is followed after Back", () => {
        let h = follow(start(), linkEntry("/repo/src/app.ts", root, null));
        h = follow(h, linkEntry("/repo/src/notes.ts", root, null));
        h = goBack(h);
        expect(h.forward.map((e) => e.ref.abs)).toEqual(["/repo/src/notes.ts"]);
        h = follow(h, linkEntry("/repo/pic.png", root, null));
        expect(h.forward).toEqual([]);
        expect(h.back.map((e) => e.ref.abs)).toEqual(["/repo/docs/a.md", "/repo/src/app.ts"]);
        expect(h.current.ref.abs).toBe("/repo/pic.png");
    });

    it("keeps each entry's view through Back and Forward", () => {
        let h = start(); // a.md at Preview
        h = setView(h, "source");
        h = follow(h, linkEntry("/repo/other.md", root, null)); // Preview by the link rule
        h = setView(h, "diff");
        h = goBack(h);
        expect(h.current.view).toBe("source");
        h = goForward(h);
        expect(h.current.view).toBe("diff");
    });

    it("leaves the history as it was when the view picked is the one shown", () => {
        const h = start();
        expect(setView(h, "preview")).toBe(h);
    });

    it("replaces the entry for a link to the file already on show, keeping its base and its Back list", () => {
        const opened = startHistory(
            entryOfTarget({ abs: "/repo/a.md", root, view: "preview", diff: { rel: "a.md", base: "abc", cwd: root } })
        );
        const h = follow(opened, linkEntry("/repo/a.md", root, 30));
        expect(h.back).toEqual([]);
        expect(h.current.ref.line).toBe(30);
        expect(h.current.diff).toEqual({ rel: "a.md", base: "abc", cwd: root });
        expect(h.current.ref).not.toBe(opened.current.ref); // a new open: the Preview centres the line again
    });

    it("reads two spellings of one path as the same file", () => {
        const opened = startHistory(entryOfTarget({ abs: "C:\\repo\\a.md", root: "C:\\repo", view: "preview" }));
        const h = follow(opened, linkEntry("C:/repo/a.md", "C:\\repo", null));
        expect(h.back).toEqual([]);
    });
});

describe("linkView", () => {
    it("opens a markdown or HTML file at Preview", () => {
        expect(linkView("/repo/docs/b.md")).toBe("preview");
        expect(linkView("/repo/page.html")).toBe("preview");
        expect(linkView("C:\\repo\\PAGE.HTM")).toBe("preview");
    });

    it("opens any other file at Source", () => {
        expect(linkView("/repo/src/app.ts")).toBe("source");
        expect(linkView("/repo/blob.bin")).toBe("source");
        expect(linkView("/repo/pic.png")).toBe("source");
    });

    it("builds the link's entry with the given root and line", () => {
        const e = linkEntry("/repo/page.html", root, null);
        expect(e).toEqual({ ref: { abs: "/repo/page.html", root }, view: "preview" });
        expect(linkEntry("/repo/src/app.ts", null, 12)).toEqual({
            ref: { abs: "/repo/src/app.ts", root: null, line: 12 },
            view: "source",
        });
    });
});

describe("splitAbs", () => {
    it("splits a path of either separator into its folder and name", () => {
        expect(splitAbs("/repo/docs/a.md")).toEqual({ dir: "/repo/docs", name: "a.md" });
        expect(splitAbs("C:\\repo\\docs\\a.md")).toEqual({ dir: "C:\\repo\\docs", name: "a.md" });
    });

    it("keeps the separator at a root", () => {
        expect(splitAbs("/a.md")).toEqual({ dir: "/", name: "a.md" });
        expect(splitAbs("C:\\a.md")).toEqual({ dir: "C:\\", name: "a.md" });
    });

    it("has no folder for a bare name", () => {
        expect(splitAbs("a.md")).toEqual({ dir: "", name: "a.md" });
    });
});

describe("diffSource", () => {
    const open = (diff?: { rel: string; base: string; cwd?: string; end?: string }, rootDir: string | null = root) =>
        entryOfTarget({
            abs: "/repo/docs/a.md",
            ...(rootDir != null ? { root: rootDir } : {}),
            view: "diff",
            ...(diff ? { diff } : {}),
        });

    it("takes the opener's base, its range end included, from its cwd", () => {
        expect(diffSource(open({ rel: "docs/a.md", base: "abc", cwd: "/other", end: "def" }), null)).toEqual({
            cwd: "/other",
            rel: "docs/a.md",
            base: "abc",
            end: "def",
        });
    });

    it("reads a base with no cwd against the window's root, as the File tab does", () => {
        expect(diffSource(open({ rel: "docs/a.md", base: "" }), null)).toEqual({
            cwd: root,
            rel: "docs/a.md",
            base: "",
        });
    });

    it("reads the file's own folder against HEAD once it is known to be in a git work tree (decision 4)", () => {
        expect(diffSource(open(), true)).toEqual({ cwd: "/repo/docs", rel: "a.md", base: "" });
        // a base with nowhere to be read from falls to the same path
        expect(diffSource(open({ rel: "docs/a.md", base: "abc" }, null), true)).toEqual({
            cwd: "/repo/docs",
            rel: "a.md",
            base: "",
        });
    });

    it("has none outside a work tree, and none while that is not known", () => {
        expect(diffSource(open(), false)).toBeNull();
        expect(diffSource(open(), null)).toBeNull();
    });

    it("asks git about a file only when the opener gave it no base", () => {
        expect(needsGitProbe(open())).toBe(true);
        expect(needsGitProbe(open({ rel: "docs/a.md", base: "", cwd: root }))).toBe(false);
        expect(needsGitProbe(open({ rel: "docs/a.md", base: "" }, null))).toBe(true);
    });
});

describe("windowViews and shownView", () => {
    it("offers Preview and Source for a markdown or HTML file, and Diff with a base", () => {
        expect(windowViews("/repo/a.md", false)).toEqual(["preview", "source"]);
        expect(windowViews("/repo/a.md", true)).toEqual(["preview", "source", "diff"]);
        expect(windowViews("/repo/page.html", true)).toEqual(["preview", "source", "diff"]);
    });

    it("offers any other file no choice, or Source and Diff with a base", () => {
        expect(windowViews("/repo/a.ts", false)).toEqual([]);
        expect(windowViews("/repo/a.ts", true)).toEqual(["source", "diff"]);
    });

    it("shows the view asked for when the file has it", () => {
        expect(shownView("preview", "/repo/a.md", "no")).toBe("preview");
        expect(shownView("source", "/repo/a.md", "no")).toBe("source");
        expect(shownView("diff", "/repo/a.md", "yes")).toBe("diff");
    });

    it("shows Source for a Preview of a file that does not render", () => {
        expect(shownView("preview", "/repo/a.ts", "no")).toBe("source");
    });

    it("falls back from a Diff the file does not have, to Preview for a markdown file and Source for the rest", () => {
        expect(shownView("diff", "/repo/a.md", "no")).toBe("preview");
        expect(shownView("diff", "/repo/a.ts", "no")).toBe("source");
    });

    it("holds Diff while it is not known whether the file has one", () => {
        expect(shownView("diff", "/repo/a.ts", "pending")).toBe("diff");
    });
});

describe("a ledger in the file window", () => {
    const abs = "/repo/.arc/research.yaml";

    it("opens on Ledger from a link, and on Source from a link to a line", () => {
        expect(linkEntry(abs, root, null).view).toBe("preview");
        expect(linkEntry(abs, root, 4).view).toBe("source");
        expect(linkEntry("/repo/ci/research.yaml", root, null).view).toBe("source");
    });

    it("offers Ledger and Source, and Diff with a base", () => {
        expect(windowViews(abs, false)).toEqual(["preview", "source"]);
        expect(windowViews(abs, true)).toEqual(["preview", "source", "diff"]);
        expect(shownView("preview", abs, "no")).toBe("preview");
        expect(shownView("preview", "/repo/ci/research.yaml", "no")).toBe("source");
    });

    it("opens a paper the ledger names at a line in Source", () => {
        for (const paper of ["/repo/p.md", "/repo/p.html", "/repo/p.tex"]) {
            expect(openedEntry(paper, root, 12).view).toBe("source");
            expect(openedEntry(paper, root, 12).ref.line).toBe(12);
        }
        expect(openedEntry("/repo/p.md", root).view).toBe("preview");
    });
});
