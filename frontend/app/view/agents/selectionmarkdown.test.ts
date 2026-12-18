// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { toMarkdown, type MdEl, type MdTree } from "./selectionmarkdown";

const h = (tag: string, attrs: Record<string, string> = {}, ...children: MdTree[]): MdEl => ({ tag, attrs, children });

describe("toMarkdown", () => {
    it("keeps bold and a list under a paragraph, as a TL;DR reply draws them", () => {
        const tree = [
            h("p", {}, "Fix the pipeline first."),
            "\n",
            h(
                "ul",
                {},
                "\n",
                h("li", {}, h("strong", {}, "NOW: stop data loss."), "\n", h("ul", {}, h("li", {}, "Fix 13 risks."))),
                "\n",
                h("li", {}, h("strong", {}, "Pricing:"), " by EPS, not by token.")
            ),
        ];
        expect(toMarkdown(tree)).toBe(
            "Fix the pipeline first.\n\n- **NOW: stop data loss.**\n  - Fix 13 risks.\n- **Pricing:** by EPS, not by token."
        );
    });

    it("numbers an ordered list from its start", () => {
        expect(toMarkdown([h("ol", { start: "3" }, h("li", {}, "a"), h("li", {}, "b"))])).toBe("3. a\n4. b");
    });

    it("writes items whose list was not selected as one bulleted list", () => {
        expect(toMarkdown([h("li", {}, "one"), "\n", h("li", {}, "two")])).toBe("- one\n- two");
    });

    it("moves the spaces at emphasis ends outside the markers", () => {
        expect(toMarkdown([h("p", {}, "a", h("em", {}, " b "), "c")])).toBe("a *b* c");
    });

    it("writes headings, marks, inline code and links", () => {
        const tree = [
            h("h2", {}, "Plan"),
            h(
                "p",
                {},
                h("mark", {}, "Read this."),
                " Run ",
                h("code", {}, "task dev"),
                " or see ",
                h("a", { href: "https://x.dev" }, "the docs"),
                "."
            ),
        ];
        expect(toMarkdown(tree)).toBe("## Plan\n\n==Read this.== Run `task dev` or see [the docs](https://x.dev).");
    });

    it("writes a link whose text is its url bare", () => {
        expect(toMarkdown([h("p", {}, h("a", { href: "https://x.dev" }, "https://x.dev"))])).toBe("https://x.dev");
    });

    it("pads a code span holding a backtick", () => {
        expect(toMarkdown([h("p", {}, h("code", {}, "a`b"))])).toBe("``a`b``");
    });

    it("puts a code block's lines back in a fence with its language", () => {
        const tree = [
            h(
                "div",
                { "data-md-block": "fence" },
                h(
                    "div",
                    { "data-code-lang": "go" },
                    h("div", {}, h("span", { "data-code-line": "" }, "func main() {")),
                    h("div", {}, h("span", { "data-code-line": "" }, "}"))
                )
            ),
        ];
        expect(toMarkdown(tree)).toBe("```go\nfunc main() {\n}\n```");
    });

    it("writes formulas from their TeX", () => {
        const tree = [
            h("p", {}, "where ", h("span", { role: "math", "aria-label": "\\hat p" }, "p̂"), " is"),
            h("div", { "data-math": "" }, h("span", { role: "math", "aria-label": "\\sum_h w_h" }, "Σ")),
        ];
        expect(toMarkdown(tree)).toBe("where $\\hat p$ is\n\n$$\n\\sum_h w_h\n$$");
    });

    it("writes a table as GFM, escaping pipes", () => {
        const tree = [
            h(
                "table",
                {},
                h("thead", {}, h("tr", {}, h("th", {}, "Name"), h("th", {}, "Note"))),
                h("tbody", {}, h("tr", {}, h("td", {}, "a"), h("td", {}, "x|y")))
            ),
        ];
        expect(toMarkdown(tree)).toBe("| Name | Note |\n| --- | --- |\n| a | x\\|y |");
    });

    it("quotes a blockquote's lines", () => {
        expect(toMarkdown([h("blockquote", {}, h("p", {}, "one"), h("p", {}, "two"))])).toBe("> one\n>\n> two");
    });

    it("keeps the line breaks of text drawn pre-wrap", () => {
        expect(toMarkdown([h("div", { "data-pre": "" }, "line one\nline two\n")])).toBe("line one\nline two");
    });

    it("collapses the whitespace between rendered blocks", () => {
        expect(toMarkdown(["\n", h("p", {}, "a\n  b"), "\n\n", h("p", {}, "c")])).toBe("a b\n\nc");
    });

    it("writes task list boxes", () => {
        const tree = [
            h(
                "ul",
                {},
                h("li", {}, h("input", { type: "checkbox", checked: "" }), " done"),
                h("li", {}, h("input", { type: "checkbox" }), " todo")
            ),
        ];
        expect(toMarkdown(tree)).toBe("- [x] done\n- [ ] todo");
    });
});
