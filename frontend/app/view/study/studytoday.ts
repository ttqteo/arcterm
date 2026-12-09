// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The rail's Study tab (board Study.dc.html; docs/superpowers/specs/2026-12-09-english-study-mode-design.md): what its
// Today and Notebook sub-tabs show, as plain functions of what wavesrv sent. Pure: no React, no Wave runtime.

/** The items of a day's practice: the dot on the tab goes when all of them are done. */
export const TODAY_TOTAL = 3;

/** The dot on the Study tab: today's practice is not finished, or the nudge asks for the toggle back. Nothing until the
 *  state has been read, so a tab that loads before wavesrv answers does not flash one. */
export function studyTabDot(state: StudyState | null): boolean {
    return state != null && (state.todaydone < TODAY_TOTAL || state.nudge);
}

const LABEL: Record<string, string> = {
    intro: "Introduce yourself",
    star: "STAR story",
    technical: "Explain a technical topic in 2 minutes",
};
const SHORT: Record<string, string> = {
    intro: "introduction",
    star: "STAR story",
    technical: "technical topic",
};

/** An item's name in the step list. */
export function kindLabel(kind: string): string {
    return LABEL[kind] ?? kind;
}

/** An item's name after `Next:`. */
export function kindShort(kind: string): string {
    return SHORT[kind] ?? kind;
}

/** What Today draws now. `ask`: the question, the box and Check. `result`: the item just checked, its fixes and what
 *  to read aloud, with the item that comes next (null after the last). `done`: all three are checked and the person is
 *  not looking at one. */
export type TodayView =
    | { kind: "none" }
    | { kind: "ask"; index: number }
    | { kind: "result"; index: number; next: number | null }
    | { kind: "done" };

/** `picked` is the item the person just checked: it stays on show with its result until they press Next. A pick that is
 *  not a checked item (a stale one from another day's list, a count that changed) is ignored. */
export function todayView(items: StudyTodayItem[], picked: number | null): TodayView {
    if (items.length === 0) {
        return { kind: "none" };
    }
    const first = items.findIndex((it) => !it.done);
    if (picked != null && items[picked]?.done) {
        return { kind: "result", index: picked, next: first < 0 ? null : first };
    }
    return first < 0 ? { kind: "done" } : { kind: "ask", index: first };
}

export type StepState = "done" | "current" | "todo";
export interface Step {
    kind: string;
    label: string;
    state: StepState;
}

/** The three step rows: a check for the ones done, a ring on the one on show (checked or not: its result is still on
 *  screen), a bare ring for the rest. */
export function steps(items: StudyTodayItem[], view: TodayView): Step[] {
    const on = view.kind === "ask" || view.kind === "result" ? view.index : -1;
    return items.map((it, i) => ({
        kind: it.kind,
        label: kindLabel(it.kind),
        state: i === on ? "current" : it.done ? "done" : "todo",
    }));
}

/** `Next: technical topic`, or null when no item is left (or no result is on show). */
export function nextButtonLabel(items: StudyTodayItem[], view: TodayView): string | null {
    if (view.kind !== "result" || view.next == null) {
        return null;
    }
    const next = items[view.next];
    return next == null ? null : `Next: ${kindShort(next.kind)}`;
}

// the kind that most of the day's fixes carry; the first met wins a tie
function topSlip(items: StudyTodayItem[]): string | null {
    const counts = new Map<string, number>();
    for (const it of items) {
        for (const f of it.fixes ?? []) {
            if (f.kind) {
                counts.set(f.kind, (counts.get(f.kind) ?? 0) + 1);
            }
        }
    }
    let top: string | null = null;
    let best = 0;
    for (const [kind, n] of counts) {
        if (n > best) {
            top = kind;
            best = n;
        }
    }
    return top;
}

/** The line that closes the day, or null while an item is left. wavesrv writes it (StudyToday.summary); a day it left
 *  empty gets the same line from the fixes already in hand. */
export function doneSummary(items: StudyTodayItem[], summary: string | undefined): string | null {
    if (items.length === 0 || items.some((it) => !it.done)) {
        return null;
    }
    if (summary) {
        return summary;
    }
    const slip = topSlip(items);
    return slip == null ? "Done for today." : `Done for today. Most common slip: ${slip}.`;
}

/** Whether Check can be pressed: an answer is typed and no other check is on its way. */
export function canCheck(answer: string, busy: boolean): boolean {
    return !busy && answer.trim() !== "";
}

/** The key a typed answer is kept under while the person looks at another tab: one box per day and item. */
export function draftKey(date: string, index: number): string {
    return `${date}:${index}`;
}

/** The nudge's line. The buttons that follow it are the rail's. */
export function nudgeLine(offDays: number): string {
    return `English only has been off for ${offDays} ${offDays === 1 ? "day" : "days"}.`;
}

// ---- Notebook ----

/** The newest words first, up to `limit`, and how many the list leaves out (the rail shows a window, the Study surface
 *  the whole notebook). */
export function notebookRows(words: StudyWordEntry[], limit: number): { rows: StudyWordEntry[]; more: number } {
    const rows = [...words].sort((a, b) => b.added - a.added).slice(0, limit);
    return { rows, more: words.length - rows.length };
}

/** `adj · không ổn định`: the part of speech and the Vietnamese on one line, either alone when the other is missing. */
export function wordMeta(w: StudyWordEntry): string {
    return [w.pos, w.vi].filter((s): s is string => !!s).join(" · ");
}

/** Whether the person looked the word up themselves (the `you looked up` tag), as against a word the reply brought. */
export function lookedUp(w: StudyWordEntry): boolean {
    return w.source === "lookup" || (w.tags ?? []).includes("looked up");
}

/** The review button's text; `due` is whether there is anything to review (the button is quieter when not). */
export function reviewLabel(due: number): { text: string; due: boolean } {
    return due > 0
        ? { text: `Review ${due} ${due === 1 ? "card" : "cards"}`, due: true }
        : { text: "No cards due", due: false };
}

/** `Mistakes you repeat`: only a pattern met more than once is a repeat, most often first (ties by name), `limit` of them. */
export function repeatedMistakes(mistakes: StudyMistakeCount[], limit: number): StudyMistakeCount[] {
    return mistakes
        .filter((m) => m.total > 1)
        .sort((a, b) => b.total - a.total || a.kind.localeCompare(b.kind))
        .slice(0, limit);
}

/** The first week's Notebook: where words come from. Once English only is on the invitation to turn it on goes. */
export function notebookEmptyLine(englishOnly: boolean): string {
    const where = "Words worth learning from the replies you read land here, each with the sentence it came from.";
    return englishOnly ? where : `${where} Turn on English only in any chat to start.`;
}
