// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: what the Doc review view draws from a prose diff and the review state — which rows the Changes tab shows,
// which sentences carry a comment, what the tray offers and says, the toolbar's meta line, and where a focus item
// or a `#anchor` scrolls. docreviewpane.tsx renders it.

import type { BaselineFrom } from "./docbaseline";
import { cutLabel } from "./docprose";
import type { LastSend } from "./docreviewstore";
import { canRequest, orderComments, type ProseComment } from "./proseanchor";
import type { ChangeStatus, ParagraphChange, SectionChange, SentenceChange } from "./prosediff";

// below this pane width the comment column folds under its paragraph
export const COMMENT_COLUMN_MIN_PANE = 720;

export function isNarrow(paneWidth: number): boolean {
    return paneWidth < COMMENT_COLUMN_MIN_PANE;
}

// How a heading or paragraph shows what was added. Word tints find a sentence added among kept ones; a heading or a
// whole paragraph tinted word by word reads like a page run over with a highlighter (2026-12-21), so it gets one edge
// beside it instead; and in a new file everything is added, so nothing is marked (the outline's +N already says so).
export type AddedMark = "words" | "edge" | "none";

export function addedMark(status: ChangeStatus, newDoc: boolean): AddedMark {
    if (newDoc) {
        return "none";
    }
    return status === "added" ? "edge" : "words";
}

// a file the baseline did not have: every section of it is added
export function isNewDoc(changes: SectionChange[]): boolean {
    return changes.length > 0 && changes.every((s) => s.status === "added");
}

export type ReviewRow =
    | { kind: "section"; key: string; section: SectionChange; stats: string; added: AddedMark }
    | { kind: "unchanged"; key: string; label: string }
    | {
          kind: "paragraph";
          key: string;
          section: SectionChange;
          paragraph: ParagraphChange;
          comments: ProseComment[];
          added: AddedMark;
      };

// A comment anchors to the after-document, so it belongs to a section or paragraph that is still there; a removed
// one keeps its before-document number, which could collide with an after-document one.
const holds = (c: ProseComment, s: SectionChange) => s.status !== "removed" && c.sectionIndex === s.index;
const holdsParagraph = (c: ProseComment, s: SectionChange, p: ParagraphChange) =>
    holds(c, s) && p.status !== "removed" && c.paragraph === p.index;

// Changed sections, each heading and every paragraph of it; a run of unchanged sections folds into one row unless
// wholeFile. A section that holds a comment never folds, so the comment always has its paragraph beside it.
export function reviewRows(changes: SectionChange[], comments: ProseComment[], wholeFile: boolean): ReviewRow[] {
    const ordered = orderComments(comments);
    const newDoc = isNewDoc(changes);
    const rows: ReviewRow[] = [];
    let run: SectionChange[] = [];
    // keyed by its first section's position, so a place kept on the fold finds that section once it unfolds
    const flush = (end: number) => {
        if (run.length > 0) {
            rows.push({ kind: "unchanged", key: `run${end - run.length}`, label: runLabel(run) });
            run = [];
        }
    };
    changes.forEach((section, i) => {
        if (!wholeFile && section.status === "same" && !ordered.some((c) => holds(c, section))) {
            run.push(section);
            return;
        }
        flush(i);
        // keyed by position: a removed section and the after section at its index share an index
        rows.push({
            kind: "section",
            key: `s${i}`,
            section,
            stats: sectionStats(section.counts),
            added: addedMark(section.status, newDoc),
        });
        section.paragraphs.forEach((paragraph, j) => {
            rows.push({
                kind: "paragraph",
                key: `s${i}p${j}`,
                section,
                paragraph,
                comments: ordered.filter((c) => holdsParagraph(c, section, paragraph)),
                added: addedMark(paragraph.status, newDoc),
            });
        });
    });
    flush(changes.length);
    return rows;
}

function countGroups(counts: { insert: number; delete: number; modify: number }): string[] {
    const diff = [counts.insert > 0 ? `+${counts.insert}` : "", counts.delete > 0 ? `−${counts.delete}` : ""]
        .filter(Boolean)
        .join(" ");
    return [diff, counts.modify > 0 ? `${counts.modify} edited` : ""].filter(Boolean);
}

// beside a section's heading: `+2 −1 1 edited`
export function sectionStats(counts: { insert: number; delete: number; modify: number }): string {
    return countGroups(counts).join(" ");
}

// An unnumbered section's label is its title cut short, which would print the same words twice.
export function showsLabel(s: { label: string; title: string }): boolean {
    return s.label !== cutLabel(s.title);
}

// `§2 Background · unchanged` for one section, `1. – 4. · unchanged` for a run
export function runLabel(sections: { label: string; title: string }[]): string {
    if (sections.length === 1) {
        const s = sections[0];
        return `${showsLabel(s) ? `${s.label} ${s.title}` : s.title} · unchanged`;
    }
    return `${sections[0].label} – ${sections[sections.length - 1].label} · unchanged`;
}

// Saved comments are numbered as the answer numbers them (formatRequest sends no drafts), so a chip's number is
// the one the agent reads back; a draft takes the next free number.
export function commentNumbers(comments: ProseComment[]): Map<string, number> {
    const ordered = orderComments(comments);
    const numbers = new Map<string, number>();
    for (const c of [...ordered.filter((c) => !c.draft), ...ordered.filter((c) => c.draft)]) {
        numbers.set(c.id, numbers.size + 1);
    }
    return numbers;
}

export interface SentenceMark {
    draft: boolean; // only drafts cover it: the underline is dashed
    chips: number[]; // comments that end on it
}

// the bar over a selection (docreviewpane.tsx): its height with the gap to the text, and the most it is wide
const SEL_BAR_H = 26;
const SEL_BAR_GAP = 3;
const SEL_BAR_TAIL_GAP = 8;
const SEL_BAR_W = 170;

// Where the bar goes in the scroller's content. Beside the last line when the selection runs to the paragraph's end and
// the rest of that line is free (`tail`, whose `limit` is the paragraph's right edge), since there it covers nothing;
// else just above the selection, or just under it when the pinned section bar would cover it there.
export function selectionBarPlace(
    sel: { top: number; bottom: number; left: number },
    box: { top: number; left: number },
    scroller: { scrollTop: number; clientWidth: number },
    pinned: number,
    tail?: { top: number; bottom: number; right: number; limit: number }
): { top: number; left: number } {
    if (tail != null && tail.right + SEL_BAR_TAIL_GAP + SEL_BAR_W <= tail.limit) {
        return {
            top: (tail.top + tail.bottom - SEL_BAR_H) / 2 - box.top + scroller.scrollTop,
            left: tail.right + SEL_BAR_TAIL_GAP - box.left,
        };
    }
    const above = sel.top - box.top - SEL_BAR_H - SEL_BAR_GAP;
    const top = above >= pinned ? above : sel.bottom - box.top + SEL_BAR_GAP;
    return {
        top: top + scroller.scrollTop,
        left: Math.max(0, Math.min(sel.left - box.left, scroller.clientWidth - SEL_BAR_W)),
    };
}

// keyed by after-sentence index within one paragraph; every covered sentence is underlined, the last one chipped
export function sentenceMarks(comments: ProseComment[], numbers: Map<string, number>): Map<number, SentenceMark> {
    const marks = new Map<number, SentenceMark>();
    for (const c of orderComments(comments)) {
        const [first, last] = c.sentences;
        for (let s = first; s <= last; s++) {
            const m = marks.get(s) ?? { draft: true, chips: [] };
            m.draft = m.draft && c.draft;
            if (s === last) {
                m.chips.push(numbers.get(c.id) ?? 0);
            }
            marks.set(s, m);
        }
    }
    for (const m of marks.values()) {
        m.chips.sort((a, b) => a - b);
    }
    return marks;
}

export interface TrayState {
    accent: "approve" | "request";
    requestEnabled: boolean;
    saved: number;
    drafts: number;
    hint: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// With nothing to send back, Approve is the accent; the first saved comment or a note makes it Request changes.
export function trayState(comments: ProseComment[], generalNote: string, agentName: string): TrayState {
    const saved = comments.filter((c) => !c.draft).length;
    const drafts = comments.length - saved;
    const hasNote = generalNote.trim() !== "";
    const requestEnabled = canRequest(comments, generalNote);
    const draftLine = drafts > 0 ? `${plural(drafts, "comment is", "comments are")} not added yet.` : "";
    let hint: string;
    if (requestEnabled) {
        const what = saved > 0 ? plural(saved, "comment", "comments") + (hasNote ? " and your note" : "") : "your note";
        hint = [`Sends ${what} to ${agentName} as one answer.`, draftLine].filter(Boolean).join(" ");
    } else {
        hint = draftLine || "Comment on a passage to ask for changes.";
    }
    return { accent: requestEnabled ? "request" : "approve", requestEnabled, saved, drafts, hint };
}

// The ask reads as sent from sentIdsAtom, whichever surface answered; lastSend only says what this tray sent.
export function sentLine(lastSend: LastSend | null, sent: boolean, agentName: string): string | null {
    if (!sent) {
        return null;
    }
    let what = "Sent";
    if (lastSend?.kind === "approve") {
        what = "Sent: Approve";
    } else if (lastSend?.kind === "request") {
        what =
            lastSend.comments > 0
                ? `Sent: Request changes, ${plural(lastSend.comments, "comment", "comments")}`
                : "Sent: Request changes";
    }
    return `${what} · back to the terminal when ${agentName} picks it up`;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

// `+2 −1 · 1 edited · against 5eb0de24, session start`
export function metaLine(changes: SectionChange[], from: BaselineFrom, ref: string, reviewedAt?: number): string {
    const total = { insert: 0, delete: 0, modify: 0 };
    for (const s of changes) {
        total.insert += s.counts.insert;
        total.delete += s.counts.delete;
        total.modify += s.counts.modify;
    }
    const groups = countGroups(total);
    let against: string;
    switch (from) {
        case "session":
            against = `against ${ref}, session start`;
            break;
        case "head":
            against = "against HEAD";
            break;
        case "previous": {
            const at = new Date(reviewedAt ?? 0);
            against = `against what you reviewed at ${pad2(at.getHours())}:${pad2(at.getMinutes())}`;
            break;
        }
        default:
            against = "new file";
    }
    return [...(groups.length > 0 ? groups : ["no prose changes"]), against].join(" · ");
}

const SECTION_SIGN = /^(§\d+(?:\.\d+)*)(?=[\s:,;]|$)/;
// a markdown heading's enumerator, as docprose labels it (`5`, `5.`, `5.2`); focusTarget checks it against the
// labels, while a chip only splits off one with a dot, so a leading year or count stays part of the text
const ENUMERATOR = /^(\d+(?:\.\d+)*\.?)(?=[\s:,;]|$)/;
const DOTTED = /^(\d+\.(?:\d+\.?)*)(?=[\s:,;]|$)/;
const PARAGRAPH = /^[\s:,;]*¶\s*(\d+)/;

// A focus item's leading label (`§5.2`, `5.`), which a chip shows apart from its text.
export function leadLabel(text: string): { label: string; rest: string } | null {
    const m = SECTION_SIGN.exec(text) ?? DOTTED.exec(text);
    if (m == null) {
        return null;
    }
    return { label: m[1], rest: text.slice(m[1].length).trim() };
}

// an item's lead, the words before its first `:` or ` — ` (`New in Go: …`)
const LEAD = /^([^:—]+?)\s*(?::|\s—\s)/;
const words = (s: string) => {
    const w = s
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
    return ` ${w} `;
};

// Where a focus item scrolls: a leading `§` label, else a leading enumerator equal to a section's label, else the
// section whose title the text names (the longest, so a short title can't claim a sentence about a longer one), else
// the section whose title holds the item's lead as whole words (the shortest, the closest fit: an agent shortens
// `What is new in Go` to `New in Go: …`). `¶n` after the label names a paragraph. null: the item names no section,
// so it is inert.
export function focusTarget(
    text: string,
    sections: { label: string; title: string }[]
): { sectionIndex: number; paragraph?: number } | null {
    for (const re of [SECTION_SIGN, ENUMERATOR]) {
        const m = re.exec(text);
        const at = m == null ? -1 : sections.findIndex((s) => s.label === m[1]);
        if (at >= 0) {
            const p = PARAGRAPH.exec(text.slice(m[1].length));
            return p != null ? { sectionIndex: at, paragraph: Number(p[1]) } : { sectionIndex: at };
        }
    }
    const lower = text.toLowerCase();
    let best = -1;
    sections.forEach((s, i) => {
        const title = s.title.trim().toLowerCase();
        if (title !== "" && lower.includes(title) && (best < 0 || title.length > sections[best].title.length)) {
            best = i;
        }
    });
    if (best >= 0) {
        return { sectionIndex: best };
    }
    const lead = LEAD.exec(text)?.[1];
    const want = lead != null ? words(lead) : " ";
    if (want.trim() === "") {
        return null;
    }
    sections.forEach((s, i) => {
        if (words(s.title).includes(want) && (best < 0 || s.title.length < sections[best].title.length)) {
            best = i;
        }
    });
    return best >= 0 ? { sectionIndex: best } : null;
}

export interface OutlineEntry {
    sectionIndex: number;
    label: string | null; // shown before the title when the heading carries one (`2.`, `§3`)
    title: string;
    depth: number; // 0–2, under the shallowest heading
}

// The outline beside the ask: every heading, so any part of a long document is one click away. The front matter (the
// text before the first heading) is not a heading, and a document with one heading has nothing to jump between.
export function outlineEntries(sections: { level: number; label: string; title: string }[]): OutlineEntry[] {
    const headed = sections.map((s, i) => ({ s, i })).filter(({ s }) => s.level > 0);
    if (headed.length < 2) {
        return [];
    }
    const top = Math.min(...headed.map(({ s }) => s.level));
    return headed.map(({ s, i }) => ({
        sectionIndex: i,
        label: showsLabel(s) ? s.label : null,
        title: s.title,
        depth: Math.min(s.level - top, 2),
    }));
}

// the outline entry the reader is in: the last whose heading's top has reached `line`; a heading not on the page
// (folded away) is skipped, and null means the reader is still above the first heading
export function currentOutline(entries: OutlineEntry[], topOf: (sectionIndex: number) => number | null, line: number) {
    let at: number | null = null;
    for (let i = 0; i < entries.length; i++) {
        const top = topOf(entries[i].sectionIndex);
        if (top == null) {
            continue;
        }
        if (top > line) {
            break;
        }
        at = i;
    }
    return at;
}

// GitHub's heading slug: lower case, punctuation dropped (letters and marks of any script kept), spaces to hyphens
export function headingId(title: string): string {
    return title
        .normalize("NFC")
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
        .replace(/ /g, "-");
}

// a markdown heading as written: its enumerator is the label, kept apart from the title
export function sectionHeading(s: { label: string; title: string }): string {
    return /^\d/.test(s.label) && showsLabel(s) ? `${s.label} ${s.title}` : s.title;
}

function decode(s: string): string {
    try {
        return decodeURIComponent(s);
    } catch {
        return s;
    }
}

// the section a `#anchor` link names, or null
export function anchorTarget(sections: { label: string; title: string }[], hash: string): number | null {
    const want = decode(hash.replace(/^#/, "")).normalize("NFC").toLowerCase();
    const at = sections.findIndex((s) => headingId(sectionHeading(s)) === want);
    return at >= 0 ? at : null;
}

export interface ImageMark {
    kind: "added" | "removed" | "same";
    src: string;
    alt: string;
}

// A sentence that is only an image draws as a figure: an added one with a `+ image` caption and a diff-added
// frame, a removed one as its `− image` caption alone. An image inside a sentence of text has no caption.
export function imageMark(change: SentenceChange): ImageMark | null {
    const sentence = change.after ?? change.before;
    const words = sentence?.tokens.filter((t) => t.text.trim() !== "" || t.kind === "image") ?? [];
    if (words.length !== 1 || words[0].kind !== "image") {
        return null;
    }
    const kind = change.op === "insert" ? "added" : change.op === "delete" ? "removed" : "same";
    return { kind, src: words[0].href ?? "", alt: words[0].text };
}

// A link or image src as written (relative, maybe percent-encoded, maybe with a #fragment) resolved against the
// file's folder, in the file's own separator style.
export function resolveRelative(file: string, href: string): string {
    const rel = decode(href.replace(/[?#].*$/, ""));
    if (/^(?:[a-zA-Z]:)?[\\/]/.test(rel)) {
        return rel;
    }
    const sep = file.includes("\\") ? "\\" : "/";
    const parts = file.split(/[\\/]/).slice(0, -1);
    for (const seg of rel.split(/[\\/]/)) {
        if (seg === "..") {
            parts.pop();
        } else if (seg !== "." && seg !== "") {
            parts.push(seg);
        }
    }
    return parts.join(sep);
}
