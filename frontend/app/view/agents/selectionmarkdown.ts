// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Copy as markdown from Chat's selection menu (chatquotemenu.tsx): the selected part of a rendered reply written back as
// markdown, its bold, lists, headings, links, code blocks, formulas, tables and ==marks== kept, where Copy gives the
// plain text. Two steps: treeOf reads the selection's cloned DOM into a small tree (what a copy should never carry left
// out: buttons, icons, line numbers, a link's copy button, anything select-none), and toMarkdown writes that tree. The
// tree is plain data, so toMarkdown is tested without a DOM.

export type MdTree = string | MdEl;

export interface MdEl {
    tag: string;
    attrs: Record<string, string>;
    children: MdTree[];
}

// the attributes the writer reads; every other one is dropped
const KEPT_ATTRS = [
    "href",
    "src",
    "alt",
    "start",
    "type",
    "checked",
    "role",
    "aria-label",
    "data-math",
    "data-md-block",
    "data-code-line",
    "data-code-lang",
];

const SKIPPED_TAGS = new Set(["button", "svg", "script", "style", "textarea", "select", "template", "noscript"]);

function skipped(el: Element): boolean {
    const tag = el.tagName.toLowerCase();
    if (SKIPPED_TAGS.has(tag)) {
        return true;
    }
    if (tag === "input") {
        return el.getAttribute("type") !== "checkbox";
    }
    // a link's hover copy button, a code block's line numbers and head: drawn to be clicked, never to be copied
    const cls = el.getAttribute("class") ?? "";
    return /(^|\s)select-none(\s|$)/.test(cls) || el.hasAttribute("data-md-link-copy");
}

/** The selection's cloned contents (Range.cloneContents) as a tree for toMarkdown. */
export function treeOf(node: Node): MdTree[] {
    const out: MdTree[] = [];
    node.childNodes.forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
            out.push(child.textContent ?? "");
            return;
        }
        if (child.nodeType !== Node.ELEMENT_NODE) {
            return;
        }
        const el = child as Element;
        if (skipped(el)) {
            return;
        }
        const attrs: Record<string, string> = {};
        for (const name of KEPT_ATTRS) {
            const v = el.getAttribute(name);
            if (v != null) {
                attrs[name] = v;
            }
        }
        if (el instanceof HTMLInputElement && el.checked) {
            attrs.checked = "";
        }
        // text whose line breaks are its own (your message in Chat is plain text drawn pre-wrap)
        if (/(^|\s)whitespace-pre/.test(el.getAttribute("class") ?? "")) {
            attrs["data-pre"] = "";
        }
        const lang = /\blanguage-([\w+-]+)/.exec(el.getAttribute("class") ?? "")?.[1];
        if (lang != null) {
            attrs["data-lang"] = lang;
        }
        out.push({ tag: el.tagName.toLowerCase(), attrs, children: treeOf(el) });
    });
    return out;
}

const BLOCK_TAGS = new Set([
    "address",
    "article",
    "aside",
    "blockquote",
    "dd",
    "details",
    "div",
    "dl",
    "dt",
    "figcaption",
    "figure",
    "footer",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hr",
    "li",
    "main",
    "nav",
    "ol",
    "p",
    "pre",
    "section",
    "summary",
    "table",
    "tbody",
    "thead",
    "tfoot",
    "tr",
    "ul",
]);

const isEl = (n: MdTree): n is MdEl => typeof n !== "string";

const isBlock = (n: MdTree): boolean => isEl(n) && BLOCK_TAGS.has(n.tag);

function textOf(nodes: MdTree[]): string {
    return nodes.map((n) => (isEl(n) ? textOf(n.children) : n)).join("");
}

function find(nodes: MdTree[], ok: (el: MdEl) => boolean): MdEl | null {
    for (const n of nodes) {
        if (!isEl(n)) {
            continue;
        }
        if (ok(n)) {
            return n;
        }
        const inner = find(n.children, ok);
        if (inner != null) {
            return inner;
        }
    }
    return null;
}

function findAll(nodes: MdTree[], ok: (el: MdEl) => boolean, out: MdEl[] = []): MdEl[] {
    for (const n of nodes) {
        if (isEl(n)) {
            if (ok(n)) {
                out.push(n);
            } else {
                findAll(n.children, ok, out);
            }
        }
    }
    return out;
}

// a code span's backticks: one more than the longest run inside, padded where the code starts or ends with one
function codeSpan(code: string): string {
    const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((r) => r.length));
    const tick = "`".repeat(longest + 1);
    const pad = code.startsWith("`") || code.endsWith("`") ? " " : "";
    return tick + pad + code + pad + tick;
}

function fence(code: string, lang: string): string {
    const longest = Math.max(0, ...(code.match(/^`{3,}/gm) ?? []).map((r) => r.length));
    const tick = "`".repeat(Math.max(3, longest + 1));
    return `${tick}${lang}\n${code}\n${tick}`;
}

// emphasis around words: the spaces at its ends go outside the markers, which markdown would not read as emphasis
function wrap(inner: string, mark: string): string {
    const core = inner.trim();
    if (core === "") {
        return inner;
    }
    const lead = inner.slice(0, inner.length - inner.trimStart().length);
    const trail = inner.slice(inner.trimEnd().length);
    return lead + mark + core + mark + trail;
}

function inline(nodes: MdTree[], pre: boolean): string {
    return nodes.map((n) => inlineOne(n, pre)).join("");
}

function inlineOne(n: MdTree, pre: boolean): string {
    if (!isEl(n)) {
        return pre ? n : n.replace(/\s+/g, " ");
    }
    const inner = () => inline(n.children, pre || "data-pre" in n.attrs);
    if (n.attrs.role === "math") {
        return `$${n.attrs["aria-label"] ?? textOf(n.children)}$`;
    }
    switch (n.tag) {
        case "strong":
        case "b":
            return wrap(inner(), "**");
        case "em":
        case "i":
            return wrap(inner(), "*");
        case "del":
        case "s":
            return wrap(inner(), "~~");
        case "mark":
            return wrap(inner(), "==");
        case "code":
            return codeSpan(textOf(n.children));
        case "br":
            return "\n";
        case "input":
            return n.attrs.type === "checkbox" ? ("checked" in n.attrs ? "[x]" : "[ ]") : "";
        case "img": {
            const src = n.attrs.src ?? "";
            return src === "" ? (n.attrs.alt ?? "") : `![${n.attrs.alt ?? ""}](${src})`;
        }
        case "a": {
            const text = inner();
            const href = n.attrs.href ?? "";
            if (href === "" || href.startsWith("#") || text.trim() === href) {
                return text;
            }
            return text.trim() === "" ? `<${href}>` : wrapLink(text, href);
        }
        default:
            return inner();
    }
}

function wrapLink(text: string, href: string): string {
    const core = text.trim();
    const lead = text.slice(0, text.length - text.trimStart().length);
    const trail = text.slice(text.trimEnd().length);
    return `${lead}[${core}](${href})${trail}`;
}

// a paragraph's words: the spaces a line break left at line ends gone, and the paragraph's own ends trimmed
function paragraph(text: string, pre: boolean): string {
    if (pre) {
        return text.replace(/^\n+|\s+$/g, "");
    }
    return text.replace(/ *\n */g, "\n").trim();
}

function blocks(nodes: MdTree[], pre: boolean): string[] {
    const out: string[] = [];
    let run: MdTree[] = [];
    const flush = () => {
        const p = paragraph(inline(run, pre), pre);
        if (p !== "") {
            out.push(p);
        }
        run = [];
    };
    for (const n of nodes) {
        if (isBlock(n) || (isEl(n) && (n.attrs["data-math"] != null || n.attrs["data-md-block"] != null))) {
            flush();
            out.push(...block(n as MdEl, pre));
        } else {
            run.push(n);
        }
    }
    flush();
    return out;
}

function block(el: MdEl, pre: boolean): string[] {
    const ownPre = pre || "data-pre" in el.attrs;
    // a formula on its own line ($$…$$), its TeX from the KaTeX span's label
    if (el.attrs["data-math"] != null) {
        const tex = find(el.children, (c) => c.attrs.role === "math")?.attrs["aria-label"];
        return tex != null ? [`$$\n${tex.trim()}\n$$`] : blocks(el.children, ownPre);
    }
    // a fenced block drawn by codeblock.tsx: its lines, without their numbers, back in a fence
    if (el.attrs["data-md-block"] === "fence") {
        const lines = findAll(el.children, (c) => c.attrs["data-code-line"] != null);
        if (lines.length > 0) {
            const lang = find([el], (c) => c.attrs["data-code-lang"] != null)?.attrs["data-code-lang"] ?? "";
            const code = lines.map((l) => textOf(l.children).replace(/\s+$/, "")).join("\n");
            return [fence(code, lang)];
        }
        return blocks(el.children, ownPre);
    }
    const heading = /^h([1-6])$/.exec(el.tag);
    if (heading != null) {
        const text = paragraph(inline(el.children, false), false).replace(/\n/g, " ");
        return text === "" ? [] : ["#".repeat(Number(heading[1])) + " " + text];
    }
    switch (el.tag) {
        case "pre": {
            const lang = find(el.children, (c) => c.attrs["data-lang"] != null)?.attrs["data-lang"] ?? "";
            return [fence(textOf(el.children).replace(/\n$/, ""), lang)];
        }
        case "hr":
            return ["---"];
        case "ul":
        case "ol":
            return [list(el)];
        // an item whose list was not selected with it: a bullet
        case "li":
            return [item(el, "-")];
        case "blockquote": {
            const inner = blocks(el.children, ownPre).join("\n\n");
            return inner === "" ? [] : [inner.replace(/^/gm, "> ").replace(/^> $/gm, ">")];
        }
        case "table":
            return [table(el)];
        default:
            return blocks(el.children, ownPre);
    }
}

function item(li: MdEl, marker: string): string {
    const parts = blocks(li.children, false);
    const indent = " ".repeat(marker.length + 1);
    const body = parts.join("\n").replace(/\n/g, "\n" + indent);
    return (marker + " " + body).trimEnd();
}

function list(el: MdEl): string {
    const ordered = el.tag === "ol";
    const start = Number.parseInt(el.attrs.start ?? "1", 10);
    let i = Number.isFinite(start) ? start : 1;
    const items: string[] = [];
    for (const c of el.children) {
        if (isEl(c) && c.tag === "li") {
            items.push(item(c, ordered ? `${i}.` : "-"));
            i++;
        } else if (isEl(c)) {
            items.push(...blocks([c], false));
        }
    }
    return items.join("\n");
}

function table(el: MdEl): string {
    const rows = findAll(el.children, (c) => c.tag === "tr").map((tr) =>
        tr.children
            .filter((c): c is MdEl => isEl(c) && (c.tag === "td" || c.tag === "th"))
            .map((cell) => paragraph(inline(cell.children, false), false).replace(/\n/g, " ").replace(/\|/g, "\\|"))
    );
    if (rows.length === 0) {
        return "";
    }
    const width = Math.max(...rows.map((r) => r.length));
    const line = (cells: string[]) => "| " + Array.from({ length: width }, (_, k) => cells[k] ?? "").join(" | ") + " |";
    return [line(rows[0]), line(Array(width).fill("---")), ...rows.slice(1).map(line)].join("\n");
}

/** The tree as markdown: blocks a blank line apart, a list's items a line apart. */
export function toMarkdown(nodes: MdTree[]): string {
    // a selection inside one list clones its items without the list: they are one list again, a line apart
    const items = nodes.filter((n) => isEl(n) || n.trim() !== "");
    const onlyItems = items.length > 0 && items.every((n) => isEl(n) && n.tag === "li");
    return blocks(onlyItems ? [{ tag: "ul", attrs: {}, children: items }] : nodes, false)
        .filter((b) => b !== "")
        .join("\n\n");
}
