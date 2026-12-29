// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { gapAfterMention, gapBeforeMention, mentionBaseName, mentionLabel, mentionTokens } from "./filementiontokens";

const paths = (text: string, caret?: number) => mentionTokens(text, caret).map((t) => t.path);

describe("mentionTokens", () => {
    it("finds an @path at the start, after a space and after a bracket, with its span", () => {
        const text = "@src/app.ts and (@D:\\x\\y.pdf) then @README.md";
        expect(mentionTokens(text)).toEqual([
            { start: 0, end: 11, path: "src/app.ts" },
            { start: 17, end: 28, path: "D:\\x\\y.pdf" },
            { start: 35, end: 45, path: "README.md" },
        ]);
    });
    it("reads a quoted path with spaces", () => {
        expect(mentionTokens('see @"C:/My Files/a b.md" now')).toEqual([
            { start: 4, end: 25, path: "C:/My Files/a b.md" },
        ]);
    });
    it("drops trailing punctuation from the path", () => {
        expect(paths("look at @src/app.ts, then @a/b.")).toEqual(["src/app.ts", "a/b"]);
    });
    it("skips what is not a path: a handle, an email, a lone @", () => {
        expect(paths("ask @alice, mail me@site.com, or type @ alone")).toEqual([]);
    });
    it("skips the token the caret is still typing, and keeps one the caret has left", () => {
        expect(paths("open @src/ap", 12)).toEqual([]);
        expect(paths("open @src/app.ts ", 17)).toEqual(["src/app.ts"]);
        expect(paths("open @src/app.ts now", 3)).toEqual(["src/app.ts"]);
    });
    it("skips a token the caret stands in the trailing punctuation of, and keeps it once a space follows", () => {
        // `@src/app.` with the extension still to come
        expect(paths("open @src/app.", 14)).toEqual([]);
        expect(paths("open @src/app.ts, now", 17)).toEqual([]);
        expect(paths("open @src/app.ts, now", 18)).toEqual(["src/app.ts"]);
        // without a caret the punctuation is still left out of the path
        expect(paths("open @src/app.")).toEqual(["src/app"]);
    });
});

describe("mentionBaseName", () => {
    it("is the last segment of either separator, a folder's trailing one ignored", () => {
        expect(mentionBaseName("docs/notes/related.tex")).toBe("related.tex");
        expect(mentionBaseName("D:\\a\\b\\x.pdf")).toBe("x.pdf");
        expect(mentionBaseName("src/views/")).toBe("views");
        expect(mentionBaseName("README.md")).toBe("README.md");
    });
});

// A Finder drop of ~/Downloads drew the same `Downloads` pill as the project's own folder of that name (2026-12-15)
describe("mentionLabel", () => {
    const mac = "/Users/me";
    const win = "C:\\Users\\me";
    it("names a file of the agent's own by its name alone", () => {
        expect(mentionLabel("src/app.ts", [], mac)).toEqual({ folder: "", name: "app.ts" });
        expect(mentionLabel("/Users/me/dev/arc/src/app.ts", ["/Users/me/dev/arc"], mac)).toEqual({
            folder: "",
            name: "app.ts",
        });
        expect(mentionLabel("~/dev/arc/src/", ["/Users/me/dev/arc"], mac)).toEqual({ folder: "", name: "src" });
        expect(mentionLabel("c:\\dev\\arc\\a.ts", ["C:\\dev\\arc"], win)).toEqual({ folder: "", name: "a.ts" });
    });
    it("names a path outside them whole, the home folder as ~", () => {
        expect(mentionLabel("/Users/me/Downloads", ["/Users/me/dev/arc"], mac)).toEqual({
            folder: "~/",
            name: "Downloads",
        });
        expect(mentionLabel("/Users/me/Downloads/", [], mac)).toEqual({ folder: "~/", name: "Downloads" });
        expect(mentionLabel("C:\\Users\\me\\Downloads\\x.pdf", [], win)).toEqual({
            folder: "~\\Downloads\\",
            name: "x.pdf",
        });
        expect(mentionLabel("D:\\data\\x.pdf", [], win)).toEqual({ folder: "D:\\data\\", name: "x.pdf" });
        expect(mentionLabel("/tmp/a.log", [], mac)).toEqual({ folder: "/tmp/", name: "a.log" });
    });
    it("names a file URL as the path it stands for", () => {
        expect(mentionLabel("file:///D:/repo/docs/a%20b.html", ["D:\\repo"], win)).toEqual({
            folder: "",
            name: "a b.html",
        });
        expect(mentionLabel("file:///D:/data/x.pdf", ["D:\\repo"], win)).toEqual({ folder: "D:/data/", name: "x.pdf" });
    });
    it("does not take a sibling folder for the project or for home", () => {
        expect(mentionLabel("/Users/me/dev/arc2/a.ts", ["/Users/me/dev/arc"], mac).folder).toBe("~/dev/arc2/");
        expect(mentionLabel("/Users/meg/a.ts", [], mac).folder).toBe("/Users/meg/");
    });
    it("cuts a deep folder to its first and last", () => {
        expect(mentionLabel("/Users/me/Workspaces/free/vc/oki/src/services/foo.ts", [], mac)).toEqual({
            folder: "~/…/services/",
            name: "foo.ts",
        });
        expect(mentionLabel("/a/b/c/d.ts", [], "")).toEqual({ folder: "/…/c/", name: "d.ts" });
    });
    it("names the path whole while home is not known yet", () => {
        expect(mentionLabel("/Users/me/Downloads", [], "")).toEqual({ folder: "/Users/me/", name: "Downloads" });
    });
});

// Text typed against a pill joined its mention (`@a/b.jsonđọc`): the pill turned into a file that does not exist, and
// Claude Code read it so (2026-11-16)
describe("gapAfterMention / gapBeforeMention", () => {
    it("asks for a space when the text after a mention would join its path", () => {
        expect(gapAfterMention("đọc file này đi")).toBe(true);
        expect(gapAfterMention("x")).toBe(true);
        expect(paths("@a/b.json" + "đọc")).toEqual(["a/b.jsonđọc"]);
        expect(paths("@a/b.json " + "đọc")).toEqual(["a/b.json"]);
    });

    it("leaves text after a mention alone when it starts with whitespace or punctuation the mention ends at", () => {
        for (const text of ["", " đọc", "\n", ", then", ". done", ")", "?"]) {
            expect(gapAfterMention(text)).toBe(false);
        }
        expect(paths("@a/b.json, then")).toEqual(["a/b.json"]);
    });

    it("asks for a space when the text before a mention would keep its @ from starting one", () => {
        expect(gapBeforeMention("đọc")).toBe(true);
        expect(paths("đọc@a/b.json")).toEqual([]);
        for (const text of ["", "read ", "(", "a\n"]) {
            expect(gapBeforeMention(text)).toBe(false);
        }
    });
});
