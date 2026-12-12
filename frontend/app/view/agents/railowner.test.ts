// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { closeFile, openFile, panelFor, selectTab, shownTab, stripKeys, visibleTabs } from "./agentrailtabs";
import { boardOwnerKey, boardRailHas, boardRoot, isBoardOwner } from "./railowner";

const ROOTS = new Map([
    ["arcterm", "D:/work/arcterm"],
    ["thesis/papers", "D:/thesis/papers"],
]);

describe("the owner key", () => {
    it("keys a board's panel apart from every agent id", () => {
        const key = boardOwnerKey("arcterm/b0a5b001");
        expect(key).toBe("board:arcterm/b0a5b001");
        expect(isBoardOwner(key)).toBe(true);
        expect(isBoardOwner("8c2f1e70-tab-id")).toBe(false);
    });
});

describe("boardRoot", () => {
    it("is the root of the board's project", () => {
        expect(boardRoot("arcterm/b0a5b001", ROOTS)).toBe("D:/work/arcterm");
        // a project name may hold a "/": the board id is after the last one
        expect(boardRoot("thesis/papers/b9", ROOTS)).toBe("D:/thesis/papers");
    });

    it("is null for a project no longer registered, or a key that names no board", () => {
        expect(boardRoot("gone/b0a5b001", ROOTS)).toBeNull();
        expect(boardRoot("not-a-board", ROOTS)).toBeNull();
    });
});

describe("a board's panel", () => {
    const has = boardRailHas(true);
    const file = { abs: "D:/work/arcterm/README.md", root: "D:/work/arcterm" };

    it("has the Files tab and the open files, none of an agent's tabs", () => {
        const fresh = panelFor({}, boardOwnerKey("arcterm/b1"), "overview");
        expect(visibleTabs(fresh, has)).toEqual(["tree"]);
        const opened = openFile(fresh, file);
        expect(visibleTabs(opened, has)).toEqual(["tree", "file"]);
        expect(stripKeys(opened, has)).toEqual(["tree", "file:1"]);
    });

    it("starts on Files, and Files is where closing its last file returns", () => {
        const fresh = panelFor({}, boardOwnerKey("arcterm/b1"), "overview");
        expect(shownTab(fresh, has)).toBe("tree");
        expect(shownTab(closeFile(openFile(fresh, file)), has)).toBe("tree");
    });

    it("refuses an agent's tab", () => {
        const onTree = selectTab(panelFor({}, "b", "overview"), "tree", has);
        expect(selectTab(onTree, "overview", has)).toBe(onTree);
        expect(selectTab(onTree, "changes", has)).toBe(onTree);
    });

    it("has no tab at all while its project has no root", () => {
        expect(visibleTabs(panelFor({}, "b", "overview"), boardRailHas(false))).toEqual([]);
    });
});
