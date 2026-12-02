// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Tokenizers for transcript code. highlightCode colours a fenced block by its language through
// highlight.js (lowlight, the grammars Markdown's rehype-highlight already bundles); highlightLine is
// the language-agnostic lexical pass (keywords/strings/numbers/comments, a name before `(` as a call)
// for a block with no known language and for single lines (a diff row, a step's output). Tokens are
// Tailwind text-colour utilities (design-system tokens), never a raw hex.

import { common, createLowlight } from "lowlight";

export interface CodeToken {
    t: string;
    cls: string;
}

const KEYWORDS = new Set([
    "const", "let", "var", "function", "return", "new", "import", "from", "export", "default",
    "if", "else", "for", "while", "await", "async", "class", "extends", "true", "false", "null",
    "undefined", "this", "void", "type", "interface",
]);

// group order matters: comment | string | number | ident | whitespace | punctuation. Identifiers are
// Unicode letters (so "Kiểm" stays one word, not "Ki" + punct "ể" + "m"); punctuation is any other single
// non-space char, so a char no earlier group takes (the "0" of "0x1F") still renders.
const TOKEN_RE =
    /(\/\/[^\n]*)|('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`)|(\b\d+(?:\.\d+)?\b)|([\p{L}_$][\p{L}\p{M}\p{N}_$]*)|(\s+)|(\S)/gu;

// Fence languages that are prose, not code: an untagged fence (a pasted prompt, a file tree) and the
// text/markdown tags render in one colour, as GitHub does, instead of painting its numbers and quotes.
const PLAIN_LANGS = new Set(["", "text", "txt", "plain", "plaintext", "md", "markdown"]);

export function isPlainLang(lang: string | undefined): boolean {
    return PLAIN_LANGS.has((lang ?? "").toLowerCase());
}

export function highlightLine(line: string): CodeToken[] {
    const toks = lexPlain(line, true);
    markCalls(toks);
    if (toks.length === 0) toks.push({ t: " ", cls: IDENT });
    return toks;
}

const IDENT = "text-syntax-ident";
const FUNCTION = "text-syntax-function";
const WORD_RE = /^[\p{L}_$][\p{L}\p{M}\p{N}_$]*$/u;

// The lexical pass over text with no grammar behind it: `keywords` false for the gaps between highlight.js's
// spans, where the grammar has already said what is a keyword and a word like `type` is a plain name.
function lexPlain(text: string, keywords: boolean): CodeToken[] {
    const toks: CodeToken[] = [];
    let m: RegExpExecArray | null;
    TOKEN_RE.lastIndex = 0;
    while ((m = TOKEN_RE.exec(text))) {
        let cls = IDENT;
        if (m[1]) cls = "text-syntax-comment";
        else if (m[2]) cls = "text-syntax-string";
        else if (m[3]) cls = "text-syntax-number";
        else if (m[4]) cls = keywords && KEYWORDS.has(m[4]) ? "text-syntax-keyword" : IDENT;
        else if (m[6]) cls = "text-syntax-punct";
        toks.push({ t: m[0], cls });
    }
    return toks;
}

// a plain name right before `(` is a call (`scan_agent_context(cid)`): the function colour, as an editor draws it
function markCalls(toks: CodeToken[]): void {
    for (let i = 0; i < toks.length; i++) {
        if (toks[i].cls !== IDENT || !WORD_RE.test(toks[i].t)) continue;
        let j = i + 1;
        while (j < toks.length && toks[j].t.trim() === "") j++;
        if (j < toks.length && toks[j].t.startsWith("(")) toks[i] = { t: toks[i].t, cls: FUNCTION };
    }
}

// highlight.js scope (its first class, `hljs-` dropped) -> syntax token. A scope not listed takes its parent's colour,
// and plain text inside it goes through the lexical pass.
const SCOPE_CLASS: Record<string, string> = {
    keyword: "text-syntax-keyword",
    "selector-tag": "text-syntax-keyword",
    tag: "text-syntax-punct",
    name: "text-syntax-keyword",
    attr: "text-syntax-keyword",
    built_in: FUNCTION,
    title: FUNCTION,
    section: FUNCTION,
    meta: FUNCTION,
    type: "text-syntax-type",
    class: "text-syntax-type",
    attribute: "text-syntax-type",
    "selector-class": "text-syntax-type",
    "selector-id": "text-syntax-type",
    literal: "text-syntax-number",
    number: "text-syntax-number",
    symbol: "text-syntax-number",
    bullet: "text-syntax-number",
    string: "text-syntax-string",
    regexp: "text-syntax-string",
    char: "text-syntax-string",
    addition: "text-diff-added",
    deletion: "text-diff-removed",
    comment: "text-syntax-comment",
    quote: "text-syntax-comment",
    doctag: "text-syntax-keyword",
    operator: "text-syntax-punct",
    punctuation: "text-syntax-punct",
};

interface HastLike {
    type: string;
    value?: string;
    children?: HastLike[];
    properties?: { className?: unknown };
}

let lowlightInstance: ReturnType<typeof createLowlight> | null = null;
function lowlight(): ReturnType<typeof createLowlight> {
    lowlightInstance ??= createLowlight(common);
    return lowlightInstance;
}

// a whole block past this many characters keeps the line-by-line pass: highlight.js on a pasted log is not worth it
const MAX_GRAMMAR_CHARS = 200_000;

// A fenced block's lines in colour, by the fence's language when highlight.js knows it (Python's `def`, a docstring
// across lines, a `#` comment), else line by line with the lexical pass. One token list per line of `code`.
export function highlightCode(code: string, lang: string | undefined): CodeToken[][] {
    const name = (lang ?? "").toLowerCase();
    const lines = code.split("\n");
    if (name === "" || code.length > MAX_GRAMMAR_CHARS || !lowlight().registered(name)) {
        return lines.map(highlightLine);
    }
    let tree: HastLike;
    try {
        tree = lowlight().highlight(name, code) as HastLike;
    } catch {
        return lines.map(highlightLine);
    }
    const flat: CodeToken[] = [];
    const walk = (node: HastLike, inherited: string | null): void => {
        if (node.type === "text") {
            if (inherited != null) flat.push({ t: node.value ?? "", cls: inherited });
            else flat.push(...lexPlain(node.value ?? "", false));
            return;
        }
        let cls = inherited;
        const names = node.properties?.className;
        if (Array.isArray(names) && typeof names[0] === "string") {
            cls = SCOPE_CLASS[names[0].replace(/^hljs-/, "")] ?? cls;
        }
        for (const child of node.children ?? []) walk(child, cls);
    };
    walk(tree, null);
    // split the stream at its newlines, a token that spans lines (a docstring) cut into one piece per line
    const out: CodeToken[][] = [[]];
    for (const tk of flat) {
        const parts = tk.t.split("\n");
        parts.forEach((p, k) => {
            if (k > 0) out.push([]);
            if (p !== "") out[out.length - 1].push({ t: p, cls: tk.cls });
        });
    }
    for (const line of out) {
        markCalls(line);
        if (line.length === 0) line.push({ t: " ", cls: IDENT });
    }
    return out;
}
