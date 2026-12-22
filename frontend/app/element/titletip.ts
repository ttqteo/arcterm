// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The text model of the app's hover tooltip (titletiphost.tsx). Titles across the app end with their
// shortcut in parentheses — `Show the review (${formatChordString("r")})`, "Hide the review (Esc)" — and
// the tooltip shows that shortcut apart from the label, muted. Only a parenthesis that reads as keys is
// split off; "Remove (keeps files)" stays one label.

export interface TipText {
    label: string;
    keys?: string;
}

// a chord as formatChordString draws it (Ctrl+P, Enter, Esc on Windows; ⌘⇧O, ⏎, esc on a Mac) or as titles spell it
// by hand (Ctrl+K, F2)
const NAMED_KEY = /^(esc|escape|enter|return|tab|space|del|delete|backspace|home|end|pgup|pgdn|f\d{1,2})$/i;
const MOD_PLUS = /^(ctrl|cmd|alt|option|shift|meta|win)\+\S+$/i;
const GLYPH_CHORD = /^[\^⌘⌥⇧]\S{0,6}$|^Alt\S{1,3}$/;
const CONNECTOR = /^(and|or|then|twice|,|\/)$/i;

function isKeyToken(t: string): boolean {
    return t.length <= 2 || NAMED_KEY.test(t) || MOD_PLUS.test(t) || GLYPH_CHORD.test(t);
}

export function looksLikeKeys(s: string): boolean {
    const tokens = s.trim().split(/\s+/).filter(Boolean);
    const keys = tokens.filter((t) => !CONNECTOR.test(t));
    return keys.length > 0 && keys.length <= 4 && keys.every(isKeyToken);
}

// the space before the parenthesis is required: a url that ends in one (`…/wiki/House_(TV)`) stays whole
export function splitTitle(title: string): TipText {
    const text = title.trim();
    const m = /^([\s\S]*\S)\s+\(([^()]+)\)$/.exec(text);
    if (m && looksLikeKeys(m[2])) {
        return { label: m[1], keys: m[2].trim() };
    }
    return { label: text };
}

// The shortcut drawn as keycaps: each key in a box, a connector ("and", "twice") between them as plain text.
export function keyTokens(keys: string): { text: string; key: boolean }[] {
    return keys
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((t) => ({ text: t, key: !CONNECTOR.test(t) }));
}

// Color that says something. A `title` stays plain text, since it is what a screen reader reads; an element that wants
// color also carries `data-tip`, the same text with tone marks, which the tip draws in place of the title. Write the
// marks with tipTone and tipDot, never by hand, and the title with tipPlain(rich) so the two never drift:
//   const rich = `${tipDot("warn")} Fix login ${tipTone("warn", "asks you")}`;
//   <span title={tipPlain(rich)} data-tip={rich}>
// A tone names a meaning, matched to the app's own marks: ok and working the status green (a server, a working
// agent), warn the amber of an ask or a meter past 60%, hot the red past 85%, accent, muted.
export type TipTone = "ok" | "warn" | "hot" | "working" | "accent" | "muted";
export type TipSeg = { text: string; tone?: TipTone } | { dot: TipTone };

const TONES = new Set<string>(["ok", "warn", "hot", "working", "accent", "muted"]);
const MARK = /\{(dot|ok|warn|hot|working|accent|muted):([^{}]*)\}/g;

export function tipTone(tone: TipTone, text: string): string {
    return `{${tone}:${text.replace(/[{}]/g, "")}}`;
}

export function tipDot(tone: TipTone): string {
    return `{dot:${tone}}`;
}

export function tipSegments(s: string): TipSeg[] {
    const out: TipSeg[] = [];
    let at = 0;
    for (const m of s.matchAll(MARK)) {
        const [whole, kind, body] = m;
        if (kind === "dot" && !TONES.has(body)) {
            continue;
        }
        if (m.index > at) {
            out.push({ text: s.slice(at, m.index) });
        }
        out.push(kind === "dot" ? { dot: body as TipTone } : { text: body, tone: kind as TipTone });
        at = m.index + whole.length;
    }
    if (at < s.length) {
        out.push({ text: s.slice(at) });
    }
    return out;
}

// the rich text as a plain title: marks unwrapped, a dot dropped with the space after it
export function tipPlain(rich: string): string {
    return tipSegments(rich)
        .map((seg, i, all) => {
            if ("dot" in seg) {
                return "";
            }
            const prev = all[i - 1];
            return prev != null && "dot" in prev ? seg.text.replace(/^ /, "") : seg.text;
        })
        .join("");
}

// A title's layout in the chip. One paragraph is a label, its trailing shortcut split off (splitTitle). A blank line
// makes the first paragraph a heading and the rest its detail, set quieter under a rule:
// `3 servers running in the background\n\n:5180\tvite …`. A detail line holding a tab is a key and a value in two
// columns, the value kept to one line; any other line wraps.
export type TipLine = { kind: "text"; text: string } | { kind: "pair"; key: string; value: string };

export interface TipLayout {
    label: string;
    keys?: string;
    detail: TipLine[];
}

function tipLine(line: string): TipLine {
    const tab = line.indexOf("\t");
    if (tab < 0) {
        return { kind: "text", text: line };
    }
    return { kind: "pair", key: line.slice(0, tab).trim(), value: line.slice(tab + 1).trim() };
}

export function layoutTitle(title: string): TipLayout {
    const text = title.trim();
    const brk = /\n[ \t]*\n/.exec(text);
    if (brk == null) {
        return { ...splitTitle(text), detail: [] };
    }
    const head = splitTitle(text.slice(0, brk.index));
    const detail = text
        .slice(brk.index + brk[0].length)
        .split("\n")
        .map((l) => l.trimEnd())
        .filter((l) => l.trim() !== "")
        .map(tipLine);
    return { ...head, detail };
}

// A modifier pressed alone is not the user moving on: it is the start of a chord, and on macOS the screenshot
// chords (⌘⇧4, ⌘⇧5) deliver their modifiers to the page before the system takes the last key. Dismissing on
// those made a tooltip impossible to capture.
const MODIFIER_KEYS = new Set(["Meta", "Shift", "Control", "Alt", "AltGraph", "CapsLock", "Fn", "FnLock", "OS"]);

export function keyDismissesTip(key: string): boolean {
    return !MODIFIER_KEYS.has(key);
}

// An embedded page (the HTML preview, a PDF) carries a title as its name for a screen reader, not as a hint, and the
// pointer's moves inside it never reach the app: a chip raised for it would hang over the page the whole time the
// pointer is on it, its path repeated over the path bar.
const FRAME_TAGS = new Set(["IFRAME", "FRAME", "EMBED", "OBJECT"]);

export function isFrameTag(tagName: string): boolean {
    return FRAME_TAGS.has(tagName.toUpperCase());
}

const OPPOSITE: Record<string, string> = { top: "bottom", bottom: "top", left: "right", right: "left" };

// The CSS transform-origin a tip grows from: the side facing its anchor, at the placement's alignment, so the
// reveal reads as coming out of the control. Takes the placement floating-ui resolved, which flip() may have
// turned around.
export function tooltipOrigin(placement: string): string {
    const [side, align] = placement.split("-");
    if (side === "top" || side === "bottom") {
        const x = align === "start" ? "left" : align === "end" ? "right" : "center";
        return `${x} ${OPPOSITE[side]}`;
    }
    const y = align === "start" ? "top" : align === "end" ? "bottom" : "center";
    return `${OPPOSITE[side] ?? "left"} ${y}`;
}
