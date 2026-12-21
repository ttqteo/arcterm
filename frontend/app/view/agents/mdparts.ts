// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A markdown text as its top-level parts, each with the file lines it spans: what the File tab's rendered diff
// (mddiff.ts, filetabmddiff.tsx) aligns and draws one at a time. A list is split into its items, so one added item is
// one added part; nested items stay inside theirs. The frontmatter is split off first, as Preview does, and is one
// part. Parsed by remark-parse + remark-gfm, the parser react-markdown renders with.

import { splitFrontmatter } from "@/app/view/code/codefrontmatter";
import type { Nodes, RootContent } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { bodyOffset } from "./mdcomments";

export type MdPartKind =
    | "frontmatter"
    | "heading"
    | "paragraph"
    | "listItem"
    | "blockquote"
    | "code"
    | "table"
    | "html"
    | "thematicBreak"
    | "definition"
    | "other";

export interface MdPart {
    kind: MdPartKind;
    start: number; // first file line, 1-based
    end: number; // last file line, inclusive
    source: string; // those lines as the file has them
    key: string; // the source without trailing spaces on its lines: what "unchanged" compares
    heading?: string; // a heading's text, for the fold labels
}

const KINDS = new Set<string>([
    "heading",
    "paragraph",
    "blockquote",
    "code",
    "table",
    "html",
    "thematicBreak",
    "definition",
]);

const parser = unified().use(remarkParse).use(remarkGfm);

export function mdParts(text: string): MdPart[] {
    const norm = text.replace(/\r\n?/g, "\n");
    if (norm.trim() === "") {
        return [];
    }
    const lines = norm.split("\n");
    const { body } = splitFrontmatter(norm);
    const offset = bodyOffset(norm, body);
    const parts: MdPart[] = [];
    const part = (kind: MdPartKind, start: number, end: number, heading?: string) => {
        const source = lines.slice(start - 1, end).join("\n");
        const key = source
            .split("\n")
            .map((l) => l.trimEnd())
            .join("\n");
        parts.push(heading == null ? { kind, start, end, source, key } : { kind, start, end, source, key, heading });
    };
    if (offset > 0) {
        part("frontmatter", 1, offset);
    }
    const add = (node: RootContent, kind: MdPartKind) => {
        const pos = node.position;
        if (pos == null) {
            return;
        }
        const heading = node.type === "heading" ? textOf(node).trim() : undefined;
        part(kind, pos.start.line + offset, pos.end.line + offset, heading);
    };
    for (const node of parser.parse(body).children) {
        if (node.type === "list") {
            node.children.forEach((item) => add(item, "listItem"));
        } else {
            add(node, KINDS.has(node.type) ? (node.type as MdPartKind) : "other");
        }
    }
    return parts;
}

function textOf(node: Nodes): string {
    if ("value" in node && typeof node.value === "string") {
        return node.value;
    }
    return "children" in node ? node.children.map((c) => textOf(c as Nodes)).join("") : "";
}
