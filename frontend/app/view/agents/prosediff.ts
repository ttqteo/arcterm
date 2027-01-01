// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: a prose diff of two reading views (docprose.ts), what the Doc review view's Changes tab draws. Sections pair
// by title, then by order; paragraphs by order, then by overlap; sentences by LCS on their words. A deleted and an
// inserted sentence at the same place that share most of their words are one edited sentence with a word diff, not
// a struck sentence beside a new one. A table is a paragraph whose sentences are its rows, its words diffed in each cell.

import type { ColumnAlign, ProseDoc, ProseParagraph, ProseSection, ProseSentence, ProseToken } from "./docprose";

export type ChangeStatus = "same" | "changed" | "added" | "removed";

export interface WordChange {
    op: "same" | "insert" | "delete";
    token: ProseToken;
    was?: string; // a same word of a link whose target changed: the target it had
}

export interface SentenceChange {
    op: "same" | "insert" | "delete" | "modify";
    before?: ProseSentence;
    after?: ProseSentence;
    afterIndex?: number; // the sentence's index among the paragraph's after sentences (not for delete)
    words?: WordChange[]; // modify only
    undrawn?: true; // a modify whose change none of its words show: a figure's file, a note inside a table's float
    cells?: WordChange[][]; // a table's row, whatever its op: a list for each of the table's columns
}

// a column of a table drawn with both sides' columns: a deleted one keeps its place, struck
export interface ColumnChange {
    op: "same" | "insert" | "delete";
    align: ColumnAlign;
}

// `index` is the 1-based ¶ number in the after-document; a removed paragraph keeps its before-document number
export interface ParagraphChange {
    status: ChangeStatus;
    index: number;
    list?: boolean;
    table?: { columns: ColumnChange[]; head: number }; // the sentences are its rows, the first `head` its header
    sentences: SentenceChange[];
}

export interface SectionChange {
    status: ChangeStatus;
    level: number;
    label: string;
    title: string;
    beforeTitle?: string; // a paired section whose title changed: the title it had before
    index: number; // 0-based position in the after-document (a removed section: in the before-document)
    paragraphs: ParagraphChange[];
    counts: { insert: number; delete: number; modify: number };
}

export const MODIFY_SIMILARITY = 0.6;

export function diffProse(before: ProseDoc, after: ProseDoc): SectionChange[] {
    const b = before.sections;
    const a = after.sections;
    const bags = new Map<ProseSection, Map<string, number>>();
    const bagOf = (s: ProseSection) => {
        if (!bags.has(s)) {
            bags.set(s, wordBag(s.paragraphs.flatMap((p) => p.sentences)));
        }
        return bags.get(s);
    };
    const pairs = pairSections(b, a, (i, j) => dice(bagOf(b[i]), bagOf(a[j])));
    return interleave(b.length, a.length, pairs).map((slot) => {
        if (slot.b === undefined) {
            return sectionChange(a[slot.a], slot.a, "added", addedParagraphs(a[slot.a].paragraphs));
        }
        if (slot.a === undefined) {
            return sectionChange(b[slot.b], slot.b, "removed", removedParagraphs(b[slot.b].paragraphs));
        }
        const was = b[slot.b];
        const now = a[slot.a];
        const paragraphs = diffParagraphs(was.paragraphs, now.paragraphs);
        const same = was.title === now.title && paragraphs.every((p) => p.status === "same");
        const change = sectionChange(now, slot.a, same ? "same" : "changed", paragraphs);
        if (was.title !== now.title) {
            change.beforeTitle = was.title;
        }
        return change;
    });
}

function sectionChange(
    section: ProseSection,
    index: number,
    status: ChangeStatus,
    paragraphs: ParagraphChange[]
): SectionChange {
    const counts = { insert: 0, delete: 0, modify: 0 };
    for (const p of paragraphs) {
        for (const s of p.sentences) {
            if (s.op !== "same") {
                counts[s.op]++;
            }
        }
    }
    return { status, level: section.level, label: section.label, title: section.title, index, paragraphs, counts };
}

// ---------------------------------------------------------------------------------------------------------------
// pairing

export type Pair = [number, number];

// every pair also earns this, so among pairings of equal score the one with more pairs wins: two items with nothing
// in common still pair when they sit at the same place
const ORDER_BONUS = 1e-3;

// a monotone pairing of before items 0..n with after items 0..m that maximizes the summed score; a null score means
// the two can't pair. Ties go to the earlier pair.
export function align(n: number, m: number, score: (i: number, j: number) => number | null): Pair[] {
    const w = m + 1;
    // best[i * w + j]: the best total for before i..n and after j..m; step: 1 pair, 2 skip before, 3 skip after
    const best = new Float64Array((n + 1) * w);
    const step = new Uint8Array((n + 1) * w);
    for (let i = n; i >= 0; i--) {
        for (let j = m; j >= 0; j--) {
            if (i === n || j === m) {
                step[i * w + j] = i === n ? 3 : 2;
                continue;
            }
            const s = score(i, j);
            let top = -1;
            if (s !== null) {
                top = s + ORDER_BONUS + best[(i + 1) * w + j + 1];
                step[i * w + j] = 1;
            }
            if (best[(i + 1) * w + j] > top) {
                top = best[(i + 1) * w + j];
                step[i * w + j] = 2;
            }
            if (best[i * w + j + 1] > top) {
                top = best[i * w + j + 1];
                step[i * w + j] = 3;
            }
            best[i * w + j] = top;
        }
    }
    const pairs: Pair[] = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
        const s = step[i * w + j];
        if (s === 1) {
            pairs.push([i, j]);
            i++;
            j++;
        } else if (s === 2) {
            i++;
        } else {
            j++;
        }
    }
    return pairs;
}

export interface Slot {
    b?: number;
    a?: number;
}

// both sides as one sequence in the after-document's order: each after item with its before partner, and each
// unpaired before item right after the partner of the paired item before it (so deletes come before the inserts
// at the same place). The pairs need not be monotone: a section moved by title keeps its after-document place.
export function interleave(n: number, m: number, pairs: Pair[]): Slot[] {
    const partnerOfBefore = new Map<number, number>();
    const partnerOfAfter = new Map<number, number>();
    for (const [i, j] of pairs) {
        partnerOfBefore.set(i, j);
        partnerOfAfter.set(j, i);
    }
    const unpairedAfter = new Map<number, number[]>(); // after index, -1 for the start → unpaired before items
    let anchor = -1;
    for (let i = 0; i < n; i++) {
        if (partnerOfBefore.has(i)) {
            anchor = partnerOfBefore.get(i);
        } else if (unpairedAfter.has(anchor)) {
            unpairedAfter.get(anchor).push(i);
        } else {
            unpairedAfter.set(anchor, [i]);
        }
    }
    const out: Slot[] = [];
    const flush = (key: number) => {
        for (const i of unpairedAfter.get(key) ?? []) {
            out.push({ b: i });
        }
    };
    flush(-1);
    for (let j = 0; j < m; j++) {
        out.push(partnerOfAfter.has(j) ? { b: partnerOfAfter.get(j), a: j } : { a: j });
        flush(j);
    }
    return out;
}

const normTitle = (title: string) => title.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();

// sections pair by normalized title, wherever they sit (a moved section keeps its partner); a title several
// sections share pairs its occurrences by content. What's left pairs by order: the unpaired sections that follow the
// same title-paired section on both sides.
function pairSections(b: ProseSection[], a: ProseSection[], similar: (i: number, j: number) => number): Pair[] {
    const pairs: Pair[] = [];
    const byTitle = new Map<string, { b: number[]; a: number[] }>();
    const group = (title: string) => {
        const key = normTitle(title);
        if (!byTitle.has(key)) {
            byTitle.set(key, { b: [], a: [] });
        }
        return byTitle.get(key);
    };
    b.forEach((s, i) => group(s.title).b.push(i));
    a.forEach((s, j) => group(s.title).a.push(j));
    for (const g of byTitle.values()) {
        pairs.push(...alignSubsets(g.b, g.a, similar));
    }

    const pairedBefore = new Map(pairs.map(([i, j]) => [i, j]));
    const pairedAfter = new Map(pairs.map(([i, j]) => [j, i]));
    // keyed by the before index of the title-paired section they follow, -1 for none
    const gaps = new Map<number, { b: number[]; a: number[] }>();
    const gap = (key: number) => {
        if (!gaps.has(key)) {
            gaps.set(key, { b: [], a: [] });
        }
        return gaps.get(key);
    };
    let anchor = -1;
    for (let i = 0; i < b.length; i++) {
        if (pairedBefore.has(i)) {
            anchor = i;
        } else {
            gap(anchor).b.push(i);
        }
    }
    anchor = -1;
    for (let j = 0; j < a.length; j++) {
        if (pairedAfter.has(j)) {
            anchor = pairedAfter.get(j);
        } else {
            gap(anchor).a.push(j);
        }
    }
    for (const g of gaps.values()) {
        pairs.push(...alignSubsets(g.b, g.a, similar));
    }
    return pairs;
}

// align over two index lists, returning pairs of the original indices
function alignSubsets(bs: number[], as: number[], score: (i: number, j: number) => number | null): Pair[] {
    if (bs.length === 0 || as.length === 0) {
        return [];
    }
    return align(bs.length, as.length, (x, y) => score(bs[x], as[y])).map(([x, y]) => [bs[x], as[y]]);
}

// ---------------------------------------------------------------------------------------------------------------
// paragraphs

function diffParagraphs(b: ProseParagraph[], a: ProseParagraph[]): ParagraphChange[] {
    const bBags = b.map((p) => wordBag(p.sentences));
    const aBags = a.map((p) => wordBag(p.sentences));
    const pairs = align(b.length, a.length, (i, j) => {
        const overlap = dice(bBags[i], aBags[j]);
        return canPair(b[i], a[j], overlap) ? overlap : null;
    });
    return interleave(b.length, a.length, pairs).map((slot) => {
        if (slot.b === undefined) {
            return addedParagraph(a[slot.a], slot.a);
        }
        if (slot.a === undefined) {
            return removedParagraph(b[slot.b], slot.b);
        }
        const was = b[slot.b];
        const now = a[slot.a];
        const change = was.table != null && now.table != null ? diffTable(was, now) : undefined;
        const sentences = change?.sentences ?? diffSentences(was.sentences, now.sentences);
        const status: ChangeStatus = sentences.every((s) => s.op === "same") ? "same" : "changed";
        const shaped = withShape({ status, index: slot.a + 1, sentences }, now, change?.columns);
        if (shaped.table != null) {
            shaped.table.head = headRows(sentences, now);
        }
        return shaped;
    });
}

// Paragraphs of text pair by place alone, however little they share. A table pairs only with a table, and only with
// one that reads as the same table: two others drawn as one would be a grid of struck cells beside new ones.
function canPair(b: ProseParagraph, a: ProseParagraph, overlap: number): boolean {
    if (b.table == null && a.table == null) {
        return true;
    }
    if (b.table == null || a.table == null) {
        return false;
    }
    return overlap >= MODIFY_SIMILARITY || dice(wordBag([b.sentences[0]]), wordBag([a.sentences[0]])) >= 0.5;
}

function withShape(change: ParagraphChange, p: ProseParagraph, columns?: ColumnChange[]): ParagraphChange {
    if (p.list) {
        change.list = true;
    }
    if (p.table != null) {
        change.table = {
            columns: columns ?? p.table.align.map((align) => ({ op: "same", align })),
            head: p.table.head ?? 1,
        };
    }
    return change;
}

// the drawn rows down to the new table's last header row: a header row it lost is drawn among them
function headRows(rows: SentenceChange[], after: ProseParagraph): number {
    return rows.findIndex((r) => r.afterIndex === (after.table.head ?? 1) - 1) + 1;
}

// the row of a table that is added or removed whole, or kept as it was
function wholeRow(change: SentenceChange): SentenceChange {
    const op = change.op === "modify" ? "same" : change.op;
    const cells = (change.after ?? change.before)?.cells;
    return cells == null ? change : { ...change, cells: cells.map((c) => c.map((token) => ({ op, token }))) };
}

// a table with nothing compared, for a view that only reads it
export function plainTable(p: ProseParagraph): { columns: ColumnChange[]; head: number; rows: SentenceChange[] } {
    return {
        head: p.table?.head ?? 1,
        columns: (p.table?.align ?? []).map((align) => ({ op: "same", align })),
        rows: p.sentences.map((after, k) => wholeRow({ op: "same", after, afterIndex: k })),
    };
}

function addedParagraph(p: ProseParagraph, j: number): ParagraphChange {
    const sentences = p.sentences.map((after, k) => wholeRow({ op: "insert", after, afterIndex: k }));
    return withShape({ status: "added", index: j + 1, sentences }, p);
}

function removedParagraph(p: ProseParagraph, i: number): ParagraphChange {
    const sentences = p.sentences.map((before) => wholeRow({ op: "delete", before }));
    return withShape({ status: "removed", index: i + 1, sentences }, p);
}

const addedParagraphs = (ps: ProseParagraph[]) => ps.map(addedParagraph);
const removedParagraphs = (ps: ProseParagraph[]) => ps.map(removedParagraph);

// ---------------------------------------------------------------------------------------------------------------
// tables

// Columns pair by what they hold, so a renamed header keeps its column and an added one opens a gap; rows pair when
// they are equal, then, between two equal ones, when they start with the same cell or share most of their words. A
// header row is always the other's.
function diffTable(b: ProseParagraph, a: ProseParagraph): { columns: ColumnChange[]; sentences: SentenceChange[] } {
    const bags = (p: ProseParagraph) => p.table.align.map((_, c) => tokenBag(p.sentences.flatMap((r) => r.cells[c])));
    const bBags = bags(b);
    const aBags = bags(a);
    const slots = interleave(
        bBags.length,
        aBags.length,
        align(bBags.length, aBags.length, (i, j) => dice(bBags[i], aBags[j]))
    );
    const columns = slots.map(
        (slot): ColumnChange =>
            slot.a === undefined
                ? { op: "delete", align: b.table.align[slot.b] }
                : { op: slot.b === undefined ? "insert" : "same", align: a.table.align[slot.a] }
    );
    const sameColumns = columns.every((c) => c.op === "same");
    const lead = slots.find((slot) => slot.b !== undefined && slot.a !== undefined);
    const leadKey = (row: ProseSentence, c: number | undefined) =>
        c === undefined ? "" : row.cells[c].map(tokenKey).join("\u0001");

    const bKeys = b.sentences.map(sentenceKey);
    const aKeys = a.sentences.map(sentenceKey);
    const bRows = b.sentences.map((r) => wordBag([r]));
    const aRows = a.sentences.map((r) => wordBag([r]));
    const { pairs } = pairUp(
        b.sentences.length,
        a.sentences.length,
        (i, j) => (i === 0) === (j === 0) && bKeys[i] === aKeys[j],
        (i, j) => {
            if (i === 0 || j === 0) {
                return i === j ? 1 : null;
            }
            const key = leadKey(b.sentences[i], lead?.b);
            const sameLead = key !== "" && key === leadKey(a.sentences[j], lead?.a);
            const overlap = dice(bRows[i], aRows[j]);
            return sameLead || overlap >= MODIFY_SIMILARITY ? overlap + (sameLead ? 1 : 0) : null;
        }
    );
    const draw = (op: WordChange["op"], tokens: ProseToken[] | undefined) =>
        (tokens ?? []).map((token): WordChange => ({ op, token }));
    const sentences = interleave(b.sentences.length, a.sentences.length, pairs).map((slot): SentenceChange => {
        if (slot.b === undefined) {
            const after = a.sentences[slot.a];
            const cells = slots.map((c) => draw("insert", c.a === undefined ? undefined : after.cells[c.a]));
            return { op: "insert", after, afterIndex: slot.a, cells };
        }
        if (slot.a === undefined) {
            const before = b.sentences[slot.b];
            const cells = slots.map((c) => draw("delete", c.b === undefined ? undefined : before.cells[c.b]));
            return { op: "delete", before, cells };
        }
        const before = b.sentences[slot.b];
        const after = a.sentences[slot.a];
        const row = { before, after, afterIndex: slot.a };
        if (sameColumns && bKeys[slot.b] === aKeys[slot.a]) {
            return wholeRow({ op: "same", ...row });
        }
        const pieces = (cells: ProseToken[][], c: number | undefined) =>
            c === undefined ? [] : unitsOf(cells[c].flatMap(edgePieces));
        return {
            op: "modify",
            ...row,
            cells: slots.map((c) => diffWords(pieces(before.cells, c.b), pieces(after.cells, c.a))),
        };
    });
    return { columns, sentences };
}

// ---------------------------------------------------------------------------------------------------------------
// sentences and words

// The equal items of two lists in order, then, in each gap between two of them, the pairs `edit` scores: what was
// edited in place.
function pairUp(
    n: number,
    m: number,
    equal: (i: number, j: number) => boolean,
    edit: (i: number, j: number) => number | null
): { pairs: Pair[]; edited: Set<number> } {
    const same = align(n, m, (i, j) => (equal(i, j) ? 1 : null));
    const edits: Pair[] = [];
    let prev: Pair = [-1, -1];
    for (const next of [...same, [n, m] as Pair]) {
        edits.push(...alignSubsets(range(prev[0] + 1, next[0]), range(prev[1] + 1, next[1]), edit));
        prev = next;
    }
    return { pairs: [...same, ...edits], edited: new Set(edits.map(([i]) => i)) };
}

// Two sentences are equal when they read the same and every word of them has the same style and the same target: an
// edit to one of those alone leaves the text as it was. A table's row is keyed cell by cell, since a word that moved to
// the next cell leaves it too.
function sentenceKey(s: ProseSentence): string {
    if (s.key != null) {
        return [s.text, s.key].join("\u0000");
    }
    const key = (tokens: ProseToken[]) =>
        tokens
            .filter((t) => !isSeparator(t))
            .map((t) => tokenKey(t) + "\u0000" + (t.href ?? ""))
            .join("\u0001");
    return s.cells != null ? s.cells.map(key).join("\u0002") : [s.text, key(s.tokens)].join("\u0002");
}

function diffSentences(b: ProseSentence[], a: ProseSentence[]): SentenceChange[] {
    const bKeys = b.map(sentenceKey);
    const aKeys = a.map(sentenceKey);
    // between two unchanged sentences, deletes and inserts that share enough words pair as edits
    const bUnits = b.map((s) => unitsOf(s.tokens));
    const aUnits = a.map((s) => unitsOf(s.tokens));
    const { pairs, edited } = pairUp(
        b.length,
        a.length,
        (i, j) => bKeys[i] === aKeys[j],
        (i, j) => {
            const sim = similarity(bUnits[i], aUnits[j]);
            return sim >= MODIFY_SIMILARITY ? sim : null;
        }
    );

    return interleave(b.length, a.length, pairs).map((slot): SentenceChange => {
        if (slot.b === undefined) {
            return { op: "insert", after: a[slot.a], afterIndex: slot.a };
        }
        if (slot.a === undefined) {
            return { op: "delete", before: b[slot.b] };
        }
        const pair = { before: b[slot.b], after: a[slot.a], afterIndex: slot.a };
        if (!edited.has(slot.b)) {
            return { op: "same", ...pair };
        }
        const words = diffWords(
            unitsOf(b[slot.b].tokens.flatMap(edgePieces)),
            unitsOf(a[slot.a].tokens.flatMap(edgePieces))
        );
        const modify: SentenceChange = { op: "modify", ...pair, words };
        return words.every((w) => w.op === "same" && w.was == null) ? { ...modify, undrawn: true } : modify;
    });
}

const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, k) => from + k);

// a word and the separators after it: the " " docprose puts after math, an image or a placeholder is no word of
// its own, so it neither counts toward similarity nor diffs apart from the token it follows
interface Unit {
    key: string;
    tokens: ProseToken[];
}

const isSeparator = (t: ProseToken) => t.text.trim() === "";

function tokenKey(t: ProseToken): string {
    const key = t.kind + "\u0000" + t.text.trim();
    return t.kind === "image" ? key + "\u0000" + (t.href ?? "") : key;
}

function unitsOf(tokens: ProseToken[]): Unit[] {
    const units: Unit[] = [];
    let lead: ProseToken[] = [];
    for (const t of tokens) {
        if (!isSeparator(t)) {
            units.push({ key: tokenKey(t), tokens: [...lead, t] });
            lead = [];
        } else if (units.length > 0) {
            units[units.length - 1].tokens.push(t);
        } else {
            lead.push(t);
        }
    }
    return units;
}

// kinds whose words carry the punctuation beside them
const SPLITS = new Set(["text", "em", "strong", "link"]);
const EDGES = /^([^\s\p{L}\p{N}\p{M}]*)([\s\S]*?)([^\s\p{L}\p{N}\p{M}]*)(\s*)$/u;

// a prose word cut from the punctuation at its edges, one character each, the spaces after it on the last piece:
// "ngày," against "ngày" is the same word and a struck comma, not a struck word beside a new one. The pieces read
// as the token did, so the word diff draws the same text.
function edgePieces(t: ProseToken): ProseToken[] {
    const m = SPLITS.has(t.kind) ? EDGES.exec(t.text) : null;
    if (m == null || (m[1] === "" && m[3] === "")) {
        return [t];
    }
    const texts = [...m[1], m[2], ...m[3]].filter((s) => s !== "");
    if (texts.length === 0) {
        return [t];
    }
    texts[texts.length - 1] += m[4];
    return texts.map((text) => ({ ...t, text }));
}

const isLinked = (t: ProseToken) => t.kind !== "image" && t.href != null;
const hrefOf = (u: Unit) => u.tokens.find(isLinked)?.href;

// a link's word pairs with the one of the same target first, when two links read the same
const sameWords = (b: Unit[], a: Unit[]) =>
    align(b.length, a.length, (i, j) => (b[i].key !== a[j].key ? null : hrefOf(b[i]) === hrefOf(a[j]) ? 1 : 1 - 1e-4));

// shared words over all words, both sides: 2·LCS / (|before| + |after|)
function similarity(b: Unit[], a: Unit[]): number {
    const total = b.length + a.length;
    return total === 0 ? 0 : (2 * sameWords(b, a).length) / total;
}

// a same word is drawn from the after sentence, so the non-deleted tokens read exactly as the after sentence
function diffWords(b: Unit[], a: Unit[]): WordChange[] {
    return interleave(b.length, a.length, sameWords(b, a)).flatMap((slot) => {
        if (slot.a === undefined) {
            return b[slot.b].tokens.map((token): WordChange => ({ op: "delete", token }));
        }
        if (slot.b === undefined) {
            return a[slot.a].tokens.map((token): WordChange => ({ op: "insert", token }));
        }
        const was = hrefOf(b[slot.b]);
        const moved = was !== hrefOf(a[slot.a]);
        return a[slot.a].tokens.map(
            (token): WordChange => (moved && isLinked(token) ? { op: "same", token, was } : { op: "same", token })
        );
    });
}

// the words of some sentences as a multiset, for how much two paragraphs or sections overlap
function wordBag(sentences: ProseSentence[]): Map<string, number> {
    return tokenBag(sentences.flatMap((s) => s.tokens));
}

function tokenBag(tokens: ProseToken[]): Map<string, number> {
    const bag = new Map<string, number>();
    for (const t of tokens) {
        if (!isSeparator(t)) {
            const key = tokenKey(t);
            bag.set(key, (bag.get(key) ?? 0) + 1);
        }
    }
    return bag;
}

export function dice(x: Map<string, number>, y: Map<string, number>): number {
    let shared = 0;
    let total = 0;
    for (const [key, n] of x) {
        shared += Math.min(n, y.get(key) ?? 0);
        total += n;
    }
    for (const n of y.values()) {
        total += n;
    }
    return total === 0 ? 0 : (2 * shared) / total;
}
