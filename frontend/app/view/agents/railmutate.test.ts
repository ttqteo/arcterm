// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { buildTree, visibleRows } from "@/app/view/code/codetree";
import { describe, expect, it } from "vitest";
import { deleteConfirm, deleteLabel, parentDir, railTargets, renamedRel } from "./railmutate";
import { EMPTY_RAIL_TREE } from "./railtree";

// fully expanded: docs, docs/guide.md, src, src/app, src/app/main.ts, src/util.ts, README.md
const ROWS = visibleRows(
    buildTree(["README.md", "docs/guide.md", "src/app/main.ts", "src/util.ts"], []),
    new Set(["docs", "src", "src/app"])
);

describe("railTargets", () => {
    it("acts on the row alone when it is not selected", () => {
        const s = { ...EMPTY_RAIL_TREE, selected: ["README.md"] };
        expect(railTargets(s, ROWS, "src")).toEqual([{ rel: "src", isDir: true }]);
    });

    it("acts on the whole selection when the row is in it, in row order", () => {
        const s = { ...EMPTY_RAIL_TREE, selected: ["README.md", "docs/guide.md"] };
        expect(railTargets(s, ROWS, "README.md")).toEqual([
            { rel: "docs/guide.md", isDir: false },
            { rel: "README.md", isDir: false },
        ]);
    });

    it("leaves out what a selected folder already holds", () => {
        const s = { ...EMPTY_RAIL_TREE, selected: ["src", "src/app/main.ts", "src/util.ts", "README.md"] };
        expect(railTargets(s, ROWS, "src")).toEqual([
            { rel: "src", isDir: true },
            { rel: "README.md", isDir: false },
        ]);
    });
});

describe("deleteLabel", () => {
    it("counts the items only when there are several", () => {
        expect(deleteLabel(1)).toBe("Delete");
        expect(deleteLabel(3)).toBe("Delete 3 Items");
    });
});

describe("deleteConfirm", () => {
    it("names one file and what git keeps", () => {
        expect(deleteConfirm([{ rel: "src/util.ts", isDir: false }], false)).toEqual({
            title: "Delete file",
            message:
                'Delete "src/util.ts"? What is committed stays in git history; anything not committed cannot be got back.',
        });
    });

    it("says a folder goes with what is inside it", () => {
        const c = deleteConfirm([{ rel: "src", isDir: true }], false);
        expect(c.title).toBe("Delete folder");
        expect(c.message).toMatch(/^Delete "src" and everything inside it\?/);
    });

    it("says nothing comes back outside a git repository", () => {
        expect(deleteConfirm([{ rel: "a.txt", isDir: false }], true).message).toMatch(/cannot be undone\.$/);
    });

    it("lists several items, the first five by name", () => {
        const targets = ["a", "b", "c", "d", "e", "f", "g"].map((n) => ({ rel: n, isDir: n === "a" }));
        const c = deleteConfirm(targets, false);
        expect(c.title).toBe("Delete 7 items");
        expect(c.message).toMatch(/^Delete a\/, b, c, d, e and 2 more\?/);
    });
});

describe("renamedRel / parentDir", () => {
    it("keeps the folder and swaps the name", () => {
        expect(renamedRel("src/app/main.ts", "index.ts")).toBe("src/app/index.ts");
        expect(renamedRel("README.md", "README.txt")).toBe("README.txt");
        expect(parentDir("src/app/main.ts")).toBe("src/app");
        expect(parentDir("README.md")).toBe("");
    });
});
