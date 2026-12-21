// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { mdParts } from "./mdparts";

const kinds = (text: string) => mdParts(text).map((p) => `${p.kind}:${p.start}-${p.end}`);

describe("a markdown text as its top-level parts", () => {
    it("gives each block its file lines, and each list item a part of its own", () => {
        const text = "# Title\n\nA paragraph\nthat wraps.\n\n- one\n- two\n  - nested\n\n> quote\n";
        expect(kinds(text)).toEqual([
            "heading:1-1",
            "paragraph:3-4",
            "listItem:6-6",
            "listItem:7-8",
            "blockquote:10-10",
        ]);
    });

    it("keeps a part's source as the file has it, and keys it without trailing spaces", () => {
        const [p] = mdParts("Some text  \nnext line\n");
        expect(p.source).toBe("Some text  \nnext line");
        expect(p.key).toBe("Some text\nnext line");
    });

    it("splits the frontmatter off as one part, with the body's lines counted from the file's top", () => {
        expect(kinds("---\ntitle: x\n---\n# Head\n\nBody.\n")).toEqual([
            "frontmatter:1-3",
            "heading:4-4",
            "paragraph:6-6",
        ]);
    });

    it("names a heading by its text", () => {
        expect(mdParts("## The **plan** for `x`\n")[0].heading).toBe("The plan for x");
    });

    it("reads tables, code, rules and link definitions as their own kinds", () => {
        const text = "| a | b |\n|---|---|\n| 1 | 2 |\n\n~~~js\nx()\n~~~\n\n---\n\n[ref]: https://example.com\n";
        expect(kinds(text)).toEqual(["table:1-3", "code:5-7", "thematicBreak:9-9", "definition:11-11"]);
    });

    it("reads CRLF as LF", () => {
        expect(mdParts("# A\r\n\r\nB\r\n")).toEqual(mdParts("# A\n\nB\n"));
    });

    it("has no parts for an empty text", () => {
        expect(mdParts("")).toEqual([]);
    });
});
