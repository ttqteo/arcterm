// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { TREE_MODES, treeModeButtonCopy, treeModeLabel } from "./treemodes";
import type { TreeMode } from "./treeorder";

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

describe("treeModeButtonCopy", () => {
    it("reads By work and By project as their own label, with the grouped icon", () => {
        expect(treeModeButtonCopy("work")).toEqual({ text: "By work", title: "Agent list: By work", grouped: true });
        expect(treeModeButtonCopy("project")).toEqual({
            text: "By project",
            title: "Agent list: By project",
            grouped: true,
        });
    });

    it("draws No grouping with no text and the bare icon, and the tooltip says what it is", () => {
        expect(treeModeButtonCopy("flat")).toEqual({ text: null, title: "Agent list: no grouping", grouped: false });
    });

    it("has a title for every mode, and text for every mode but the one with no grouping", () => {
        for (const { id } of TREE_MODES) {
            const copy = treeModeButtonCopy(id as TreeMode);
            expect(copy.title.startsWith("Agent list: ")).toBe(true);
            expect(copy.text === null).toBe(id === "flat");
            expect(copy.grouped).toBe(id !== "flat");
        }
    });
});
