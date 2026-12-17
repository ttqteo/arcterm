// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { sidebarButtonTitle, TREE_MODES, treeModeLabel } from "./treemodes";

describe("TREE_MODES", () => {
    it("lists By work, No grouping and By project, in that order", () => {
        expect(TREE_MODES.map((m) => m.label)).toEqual(["By work", "No grouping", "By project"]);
    });

    it("gives the Sidebar panel's Group by segments one short word each", () => {
        expect(TREE_MODES.map((m) => m.short)).toEqual(["Work", "None", "Project"]);
    });

    it("keeps the stored ids: the no-grouping mode is still `flat`", () => {
        expect(TREE_MODES.map((m) => m.id)).toEqual(["work", "flat", "project"]);
    });

    it("names a mode by its id", () => {
        expect(treeModeLabel("work")).toBe("By work");
        expect(treeModeLabel("flat")).toBe("No grouping");
        expect(treeModeLabel("project")).toBe("By project");
    });
});

describe("sidebarButtonTitle", () => {
    it("names the mode, which the button's icon alone does not", () => {
        expect(TREE_MODES.map((m) => sidebarButtonTitle(m.id))).toEqual([
            "Sidebar: by work",
            "Sidebar: no grouping",
            "Sidebar: by project",
        ]);
    });
});
