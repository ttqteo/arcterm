// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Skim highlights in Chat, the pure half (chatskimstore.ts reads the file and holds the toggle). The skim mod
// (claude/skim-mod) strips the ==…== marks from a Claude reply before Claude Code stores it and keeps the marked
// sentences apart in its plugin store, under the hash of the stored text: `{ highlightMarks: [[hash, [sentence, …]], …] }`.
// Chat reads the transcript, so it never sees a mark; it finds them by the hash of each prose part's text, then puts the
// ==…== back around each sentence so CouncilText draws them as the terminal does. hashText mirrors the mod's
// (claude/skim-mod/hooks/highlight-core.ts hashText): `claude/` is outside the frontend's tsconfig, so it is copied, and
// chatskim.test.ts pins vectors computed with the mod's own function, so a drift fails there.

import { canFold, endsOnQuestion, foldOf, lineCount } from "../../../../claude/skim-mod/hooks/fold-core";
import { askOf } from "../../../../claude/skim-mod/hooks/highlight-core";
import { hasInitiativeBlock } from "./chatinitiative";
import { VISUAL_LANG } from "./chatvisual";

// a fenced block an agent drew a visual in (chatvisual.ts): ```arc-visual at the start of a line
const VISUAL_FENCE = new RegExp(`^\\s*\`\`\`${VISUAL_LANG}\\b`, "m");

// FNV-1a over the stored text, the key the marks are kept under once the reply is stored without them (it lives in
// texthash.ts, shared with chatinitiative.ts, and is re-exported here so this file's importers do not change)
export { hashText } from "./texthash";

// the stored marks of every reply, by hash: each file's `highlightMarks` entries that are a [string, string[]] pair, a
// later file winning a hash two share; a file that is not JSON or not that shape adds nothing
export function marksByHash(files: readonly string[]): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const file of files) {
        let parsed: unknown;
        try {
            parsed = JSON.parse(file);
        } catch {
            continue;
        }
        const rows = (parsed as { highlightMarks?: unknown } | null)?.highlightMarks;
        if (!Array.isArray(rows)) {
            continue;
        }
        for (const row of rows) {
            if (
                Array.isArray(row) &&
                typeof row[0] === "string" &&
                Array.isArray(row[1]) &&
                row[1].every((m) => typeof m === "string")
            ) {
                out.set(row[0], row[1] as string[]);
            }
        }
    }
    return out;
}

// whether two maps hold the same hashes with the same sentence lists, so an unchanged store sets nothing
export function sameMarks(a: ReadonlyMap<string, string[]>, b: ReadonlyMap<string, string[]>): boolean {
    if (a.size !== b.size) {
        return false;
    }
    for (const [hash, marks] of a) {
        const other = b.get(hash);
        if (other == null || other.length !== marks.length || other.some((m, i) => m !== marks[i])) {
            return false;
        }
    }
    return true;
}

type Range = readonly [start: number, end: number];

const FENCE = /^\s*(```|~~~)/;

// a fenced block's span, from its opening line to the end of its closing line (to the end of the text when it never
// closes); the mod toggles on the same lines
function fenceRanges(text: string): Range[] {
    const out: Range[] = [];
    let pos = 0;
    let open = -1;
    for (const line of text.split("\n")) {
        const end = pos + line.length;
        if (FENCE.test(line)) {
            if (open < 0) {
                open = pos;
            } else {
                out.push([open, end]);
                open = -1;
            }
        }
        pos = end + 1;
    }
    if (open >= 0) {
        out.push([open, text.length]);
    }
    return out;
}

// an inline code span, backticks included: a run of n backticks closes on the next run of exactly n, within the
// paragraph and outside a fence; a run that never closes is literal text
function codeRanges(text: string, fences: readonly Range[]): Range[] {
    const out: Range[] = [];
    let i = 0;
    while (i < text.length) {
        const fence = fences.find(([s, e]) => i >= s && i < e);
        if (fence != null) {
            i = fence[1];
            continue;
        }
        if (text[i] !== "`") {
            i++;
            continue;
        }
        let n = 1;
        while (text[i + n] === "`") {
            n++;
        }
        const nextFence = fences.find(([s]) => s > i)?.[0] ?? text.length;
        const blank = text.slice(i).search(/\n[ \t]*\n/);
        const limit = Math.min(nextFence, blank < 0 ? text.length : i + blank);
        let close = -1;
        for (let j = i + n; j < limit; ) {
            if (text[j] !== "`") {
                j++;
                continue;
            }
            let m = 1;
            while (text[j + m] === "`") {
                m++;
            }
            if (m === n) {
                close = j;
                break;
            }
            j += m;
        }
        if (close < 0) {
            i += n;
            continue;
        }
        out.push([i, close + n]);
        i = close + n;
    }
    return out;
}

function inside(ranges: readonly Range[], at: number): boolean {
    return ranges.some(([s, e]) => at >= s && at < e);
}

function overlaps(ranges: readonly Range[], start: number, end: number): boolean {
    return ranges.some(([s, e]) => start < e && end > s);
}

// Puts ==…== around each marked sentence: its first occurrence that lies outside a fenced block, does not begin or end
// inside an inline code span (a sentence may hold a whole span, as the mod's marks do) and is not already inside a ==…==.
// A sentence that is not found is left; no marks leaves the text as it was.
export function withMarks(text: string, marks: readonly string[]): string {
    let out = text;
    for (const raw of marks) {
        const mark = raw.trim();
        if (mark === "") {
            continue;
        }
        const fences = fenceRanges(out);
        const code = codeRanges(out, fences);
        const marked: Range[] = [];
        for (const m of out.matchAll(/==[^=\n]+==/g)) {
            if (!inside(fences, m.index) && !inside(code, m.index)) {
                marked.push([m.index, m.index + m[0].length]);
            }
        }
        const barred = [...fences, ...marked];
        for (let at = out.indexOf(mark); at >= 0; at = out.indexOf(mark, at + 1)) {
            const end = at + mark.length;
            if (!overlaps(barred, at, end) && !inside(code, at) && !inside(code, end - 1)) {
                out = `${out.slice(0, at)}==${mark}==${out.slice(end)}`;
                break;
            }
        }
    }
    return out;
}

// the store's size cap: the file holds at most 500 replies' sentences, far under this; a bigger one is not the skim mod's
const MAX_STORE_BYTES = 2 * 1024 * 1024;

// the skim mod's store files in a listing of ~/.claude/plugins/store, in listed order. The suffix after `skim_` varies
// by install, so they are found by name.
export function skimStoreFiles(entries: readonly { name: string; size: number; isdir?: boolean }[]): string[] {
    return entries
        .filter((e) => e.name.startsWith("skim_") && e.name.endsWith(".json") && !e.isdir && e.size <= MAX_STORE_BYTES)
        .map((e) => e.name);
}

/** The size and modification time (ms) a store file had in the listing it was read under. */
export interface StoreStamp {
    size: number;
    modtime?: number;
}

/** Pure: which of the listed store files to read now: those not read before and those whose size or modtime is not what
 *  it was when they were read, in listed order. The mod writes its store once per reply, while Chat asks each time a
 *  transcript grows (up to once a second); an unchanged file is not read again, and its held text stands. A listing with
 *  no modtime for a file cannot say it is unchanged, so that file is read. `read` is keyed by the same names. */
export function skimFilesToRead(
    listed: readonly ({ name: string } & StoreStamp)[],
    read: ReadonlyMap<string, StoreStamp>
): string[] {
    return listed
        .filter((f) => {
            const was = read.get(f.name);
            return was == null || !f.modtime || f.size !== was.size || f.modtime !== was.modtime;
        })
        .map((f) => f.name);
}

// the toggle's stored value: on unless it says false
export function parseSkimOn(raw: string | null): boolean {
    return raw !== "false";
}

// Settings → Appearance → Chat's fold switch: off unless it says true, so a long reply draws in full with its highlights
export function parseFoldOn(raw: string | null): boolean {
    return raw === "true";
}

/** Pure: a long reply's folded form in Chat, as the skim mod folds it on Claude Code's own screen (its fold-core.ts,
 *  imported, not copied: the cut is the mod's): the verdict and the marked sentences, or the verdict and the lead of
 *  each top reason when nothing is marked, with the marks it kept put back as ==…==. Null when the reply draws in full:
 *  skim is off, it is short, it ends on a question, its last mark is one (a question waiting on you, whose options
 *  are to be read), or it holds an arc-visual block (the visual an agent drew is its point, and a fold keeps prose
 *  only) or an arc-initiative block (a card waiting on you is always in view). `lines` is the full reply's, for the
 *  "Show more · N lines" button. */
export function chatFold(text: string, marks: readonly string[], on: boolean): { short: string; lines: number } | null {
    if (
        !on ||
        askOf(marks) != null ||
        endsOnQuestion(text) ||
        VISUAL_FENCE.test(text) ||
        hasInitiativeBlock(text) ||
        !canFold(text)
    ) {
        return null;
    }
    // null too when the fold would be most of the reply: it saves no reading
    const f = foldOf(text, marks);
    return f === null ? null : { short: withMarks(f.text, f.marks), lines: lineCount(text) };
}
