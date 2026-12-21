// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A modified part's new markdown with its changed words wrapped: <ins> around inserted words, <del> around deleted
// ones (rehype-raw makes them elements and rehype-sanitize's default schema keeps them). Each mark carries
// cite="md-diff" (MARK_CITE), which the default schema also keeps: the CSS tints only those, so the author's own
// ~~strike~~ or <ins> left unchanged in the part is drawn as Preview draws it. Only words and code spans
// are wrapped; markup (a list marker, `**`, `|`, a link's target, an HTML tag) is never inside a mark, and markup
// that changed is written as the new side has it. Null when marks could break the part: a kind with no inline text
// (code, HTML, a rule), a table whose rows changed, too many tokens, or a marked source that no longer parses as one
// part of the same kind. The caller then draws the old part removed and the new one added.

import { mdParts, type MdPart } from "./mdparts";
import { align, interleave } from "./prosediff";

type TokKind = "word" | "code" | "syntax" | "space" | "nl";

interface Tok {
    kind: TokKind;
    text: string;
}

// the cite every mark carries; tailwindsetup.css tints only `del[cite="md-diff"]` and `ins[cite="md-diff"]`
export const MARK_CITE = "md-diff";

const UNMARKABLE = new Set(["code", "html", "thematicBreak", "definition", "frontmatter", "other"]);

// past this many cells (tokens × tokens) the alignment is too big to run on a render
const MAX_CELLS = 1_000_000;

// a line's block markers: quote, heading, list item (with a task box), nested any number deep
const PREFIX = /(?:[ \t]*(?:>[ \t]?|#{1,6}[ \t]+|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+))+/y;
const SPACE = /[ \t]+/y;
const TICKS = /`+/y;
const LINK_DEST = /\]\([^)\n]*\)/y;
const TAG = /<\/?[A-Za-z][A-Za-z0-9-]*(?:\s[^<>\n]*)?\/?>|<[A-Za-z][A-Za-z0-9+.-]*:[^<>\s]*>/y;
const ESCAPE = /\\[^\n]/y;
// a word is letters and digits, with the punctuation between them ("R&D", "1.19.21", "don't"); punctuation at a
// word's edge is a token of its own, one character each, so "ngày," against "ngày" marks only the comma
const WORD = /[\p{L}\p{N}\p{M}]+(?:[^\s`\]<\\*_~[|#>!\p{L}\p{N}\p{M}]+[\p{L}\p{N}\p{M}]+)*/uy;
const PUNCT = /[^\s`\]<\\*_~[|#>!]/uy;

function at(re: RegExp, s: string, i: number): string | null {
    re.lastIndex = i;
    const m = re.exec(s);
    return m == null || m[0] === "" ? null : m[0];
}

// the start of the next run of exactly n backticks from i, -1 for none
function closingTicks(s: string, i: number, n: number): number {
    for (let k = s.indexOf("`", i); k !== -1; ) {
        let e = k;
        while (s[e] === "`") {
            e++;
        }
        if (e - k === n) {
            return k;
        }
        k = s.indexOf("`", e);
    }
    return -1;
}

export function tokens(src: string): Tok[] {
    const out: Tok[] = [];
    let i = 0;
    let lineStart = true;
    const push = (kind: TokKind, text: string) => {
        out.push({ kind, text });
        i += text.length;
    };
    while (i < src.length) {
        let m: string | null;
        if (lineStart) {
            lineStart = false;
            if ((m = at(PREFIX, src, i)) != null) {
                push("syntax", m);
                continue;
            }
        }
        const c = src[i];
        if (c === "\n") {
            push("nl", c);
            lineStart = true;
        } else if ((m = at(SPACE, src, i)) != null) {
            push("space", m);
        } else if (c === "`") {
            const ticks = at(TICKS, src, i)!;
            const close = closingTicks(src, i + ticks.length, ticks.length);
            push(close === -1 ? "syntax" : "code", close === -1 ? ticks : src.slice(i, close + ticks.length));
        } else if ((m = at(LINK_DEST, src, i) ?? at(TAG, src, i)) != null) {
            push("syntax", m);
        } else if ((m = at(ESCAPE, src, i) ?? at(WORD, src, i) ?? at(PUNCT, src, i)) != null) {
            push("word", m);
        } else {
            push("syntax", c);
        }
    }
    return out;
}

export function markWords(before: MdPart, after: MdPart): string | null {
    if (before.kind !== after.kind || UNMARKABLE.has(after.kind)) {
        return null;
    }
    const b = tokens(before.source);
    const a = tokens(after.source);
    if (b.length * a.length > MAX_CELLS) {
        return null;
    }
    const pairs = align(b.length, a.length, (i, j) => (b[i].text === a[j].text ? 1 : null));
    let out = "";
    let open: "ins" | "del" | null = null;
    // spaces inside an open mark, held until a word joins them to it or the mark closes before them
    let held = "";
    const close = () => {
        if (open != null) {
            out += `</${open}>`;
            open = null;
        }
        out += held;
        held = "";
    };
    const put = (op: "ins" | "del", text: string) => {
        if (open === op) {
            out += held;
            held = "";
        } else {
            close();
            out += `<${op} cite="${MARK_CITE}">`;
            open = op;
        }
        out += text;
    };
    for (const slot of interleave(b.length, a.length, pairs)) {
        const op = slot.a === undefined ? "del" : slot.b === undefined ? "ins" : "same";
        const tok = slot.a !== undefined ? a[slot.a] : b[slot.b!];
        if (op === "same") {
            close();
            out += tok.text;
        } else if (tok.kind === "nl") {
            if (after.kind === "table") {
                return null;
            }
            close();
            out += op === "ins" ? "\n" : "";
        } else if (tok.kind === "syntax") {
            close();
            out += op === "ins" ? tok.text : "";
        } else if (tok.kind === "space") {
            if (open === op) {
                held += tok.text;
            } else if (op === "ins") {
                close();
                out += tok.text;
            }
        } else {
            put(op, op === "del" && tok.kind === "word" ? tok.text.replace(/&/g, "&amp;") : tok.text);
        }
    }
    close();
    const back = mdParts(out);
    return back.length === 1 && back[0].kind === after.kind ? out : null;
}
