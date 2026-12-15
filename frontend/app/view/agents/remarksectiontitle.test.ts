// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { Root, RootContent } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { describe, expect, it } from "vitest";
import remarkSectionTitle from "./remarksectiontitle";

// a block's words, a hard break as a newline
function plain(node: RootContent): string {
    if (node.type === "break") {
        return "\n";
    }
    if ("value" in node) {
        return node.value;
    }
    return "children" in node ? (node.children as RootContent[]).map(plain).join("") : "";
}

// the text of each top-level block the plugin marks as a section title
function titles(md: string): string[] {
    const processor = unified().use(remarkParse).use(remarkGfm).use(remarkSectionTitle);
    const tree = processor.runSync(processor.parse(md)) as Root;
    return tree.children
        .filter((n) => (n.data as { hProperties?: Record<string, unknown> })?.hProperties?.["data-md-section"] != null)
        .map(plain);
}

describe("remarkSectionTitle", () => {
    it("marks a heading # to ####, not ##### or ######", () => {
        expect(
            titles("Intro.\n\n# One\n\nText.\n\n## Two\n\n### Three\n\n#### Four\n\n##### Five\n\n###### Six")
        ).toEqual(["One", "Two", "Three", "Four"]);
    });

    it("marks a line that is only bold text", () => {
        expect(titles("Merged it.\n\n**Checks**\n\n- passes")).toEqual(["Checks"]);
    });

    it("marks a bold line with a colon inside or outside the bold", () => {
        expect(titles("Merged it.\n\n**Done:**\n\nText.\n\n**Next**:\n\nText.")).toEqual(["Done:", "Next:"]);
    });

    it("marks a bold line that holds code", () => {
        expect(titles("Merged it.\n\n**Commits on `main`, all local:**\n\n- c3ed235")).toEqual([
            "Commits on main, all local:",
        ]);
    });

    it("marks a paragraph whose first line is only bold, the text under it after a line break", () => {
        expect(titles("Merged it.\n\n**Next step**\nRun the scenario.")).toEqual(["Next step\nRun the scenario."]);
        // a hard break (two trailing spaces) the same
        expect(titles("Merged it.\n\n**Next step**  \nRun the scenario.")).toEqual(["Next step\nRun the scenario."]);
        expect(titles("Merged it.\n\n**Next step:**\nRun the scenario.")).toEqual(["Next step:\nRun the scenario."]);
    });

    it("leaves bold words and plain words on one line alone", () => {
        expect(titles("Merged it.\n\n**Done:** all checks pass.")).toEqual([]);
        expect(titles("Merged it.\n\n**Done**: all checks pass.")).toEqual([]);
        expect(titles("Merged it.\n\nThe **review** stays open.")).toEqual([]);
        expect(titles("Merged it.\n\n**A** and **B**")).toEqual([]);
        expect(titles("Merged it.\n\n**Done** `abc123`\nText.")).toEqual([]);
    });

    it("leaves bold inside a list item or a quote alone", () => {
        expect(titles("Merged it.\n\n- **Checks**\n- passes")).toEqual([]);
        expect(titles("Merged it.\n\n> **Checks**")).toEqual([]);
    });

    it("leaves the first block of a reply alone, title or not", () => {
        expect(titles("**Checks**\n\n- passes\n\n**Next**\n\nText.")).toEqual(["Next"]);
        expect(titles("# Summary\n\nText.")).toEqual([]);
    });
});
