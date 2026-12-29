import { describe, expect, it } from "vitest";
import {
    capHunks,
    capLines,
    changesView,
    diffView,
    fileNote,
    folderNote,
    joinPath,
    pathParts,
    readNotice,
    upOf,
} from "./static/filesmodel.js";

const Z = "\0";

describe("changesView", () => {
    it("says the branch and how many files are not committed, and splits each path into its name and folder", () => {
        const view = changesView({
            isrepo: true,
            branch: "main",
            statusz: ` M pkg/remotemode/chat.js${Z}?? notes.md${Z} D old.txt${Z}`,
            numstat: "12\t3\tpkg/remotemode/chat.js\n4\t0\tnotes.md\n0\t9\told.txt\n",
        });
        expect(view.line).toBe("main · 3 files not committed");
        expect(view.rows).toEqual([
            {
                path: "pkg/remotemode/chat.js",
                name: "chat.js",
                where: "pkg/remotemode",
                adds: 12,
                dels: 3,
                counted: true,
                opens: true,
            },
            { path: "notes.md", name: "notes.md", where: "new", adds: 4, dels: 0, counted: true, opens: true },
            { path: "old.txt", name: "old.txt", where: "deleted", adds: 0, dels: 9, counted: true, opens: true },
        ]);
    });

    it("words one file, none, a checkout on no branch and a folder with no repository", () => {
        const one = { isrepo: true, branch: "main", statusz: ` M a.txt${Z}`, numstat: "1\t1\ta.txt\n" };
        expect(changesView(one).line).toBe("main · 1 file not committed");
        expect(changesView({ isrepo: true, branch: "HEAD", statusz: "", numstat: "" })).toEqual({
            line: "no branch · nothing uncommitted",
            rows: [],
        });
        expect(changesView({ isrepo: false })).toEqual({ line: "This folder is not a git repository.", rows: [] });
    });

    it("shows no counts where git gave none, and offers no diff of a nested repository", () => {
        const view = changesView({
            isrepo: true,
            branch: "main",
            statusz: ` M logo.png${Z}?? sub/other/${Z}`,
            numstat: "-\t-\tlogo.png\n",
        });
        expect(view.rows.map((r) => [r.name, r.where, r.counted, r.opens])).toEqual([
            ["logo.png", "binary", false, true],
            ["other/", "sub · new · its own repository", false, false],
        ]);
        const uncounted = changesView({
            isrepo: true,
            branch: "main",
            statusz: ` M a.txt${Z}`,
            numstat: "",
            nocounts: true,
        });
        expect(uncounted.rows[0]).toMatchObject({ where: "", counted: false, opens: true });
    });
});

const PATCH = [
    "diff --git a/a.txt b/a.txt",
    "--- a/a.txt",
    "+++ b/a.txt",
    "@@ -1,2 +1,2 @@",
    " one",
    "-two",
    "+2",
    "@@ -40 +40,2 @@ func x",
    " forty",
    "+more",
    "",
].join("\n");

describe("diffView", () => {
    it("reads the hunks with the line each starts at", () => {
        expect(diffView({ patch: PATCH })).toEqual({
            note: "",
            hunks: [
                {
                    line: 1,
                    rows: [
                        { sign: "", text: "one" },
                        { sign: "-", text: "two" },
                        { sign: "+", text: "2" },
                    ],
                },
                {
                    line: 40,
                    rows: [
                        { sign: "", text: "forty" },
                        { sign: "+", text: "more" },
                    ],
                },
            ],
        });
    });

    it("says why a file has no hunks", () => {
        expect(diffView({ patch: "", toolarge: true }).note).toBe("This diff is too large to show here.");
        expect(diffView({ patch: "diff --git a/x.png b/x.png\nBinary files a/x.png and b/x.png differ\n" }).note).toBe(
            "Binary file."
        );
        expect(diffView({ patch: "" }).note).toBe("No line changes.");
    });

    it("caps the rows drawn across hunks and counts the rest", () => {
        const { hunks } = diffView({ patch: PATCH });
        const cut = capHunks(hunks, 4);
        expect(cut.more).toBe(1);
        expect(cut.shown.map((h) => h.rows.length)).toEqual([3, 1]);
        expect(capHunks(hunks, 3).shown).toHaveLength(1);
        expect(capHunks(hunks, Infinity)).toEqual({ shown: hunks, more: 0 });
    });
});

describe("folders and files", () => {
    it("walks a path", () => {
        expect(pathParts("a/b/c.go")).toEqual({ name: "c.go", folder: "a/b" });
        expect(pathParts("sub/other/")).toEqual({ name: "other/", folder: "sub" });
        expect(upOf("a/b")).toBe("a");
        expect(upOf("a")).toBe("");
        expect(joinPath("", "a")).toBe("a");
        expect(joinPath("a/b", "c")).toBe("a/b/c");
    });

    it("says what a folder's list leaves out", () => {
        expect(folderNote({ folders: ["a"], files: [] })).toBe("");
        expect(folderNote({ folders: [], files: [] })).toBe("Nothing here.");
        expect(folderNote({ folders: ["a"], files: [], ignored: 1 })).toBe("1 entry git ignores is not listed.");
        expect(folderNote({ folders: ["a"], files: [], ignored: 3, truncated: true })).toBe(
            "The list is cut: this folder holds more. 3 entries git ignores are not listed."
        );
        expect(folderNote({ missing: true })).toBe("This folder is no longer there.");
    });

    it("says what stands for a file with no text", () => {
        expect(fileNote({ text: "x", size: 1 })).toBe("");
        expect(fileNote({ text: "", size: 0 })).toBe("This file is empty.");
        expect(fileNote({ binary: true, size: 12 * 1024 })).toBe("Binary file, 12 KB.");
        expect(fileNote({ toolarge: true, size: 1.5 * 1024 * 1024 })).toBe("Too large to show here: 1.5 MB.");
        expect(fileNote({ missing: true })).toBe("This file is no longer there.");
    });

    it("cuts a long text at its lines", () => {
        expect(capLines("a\r\nb\nc\n", 2)).toEqual({ text: "a\nb", more: 1 });
        expect(capLines("a\nb\n", 2)).toEqual({ text: "a\nb", more: 0 });
    });

    it("words a read that did not come", () => {
        expect(readNotice(undefined, null)).toBe("Not loaded: arcterm is not reachable.");
        expect(readNotice(409, { error: "x", reason: "its folder is not known yet" })).toBe(
            "Not loaded: its folder is not known yet."
        );
        expect(readNotice(410, {})).toBe("The agent is gone, so its folder cannot be read.");
        expect(readNotice(500, { error: "read the diff: git failed" })).toBe("Not loaded: read the diff: git failed.");
    });
});
