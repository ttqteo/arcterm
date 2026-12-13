// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The rail's Study tab (board Study.dc.html; docs/superpowers/specs/2026-12-09-english-study-mode-design.md): what its
// Today and Notebook sub-tabs show, as plain functions of what wavesrv sent. Pure: no React, no Wave runtime.

import { gotLine, readHeader, readMinutes } from "./studyread";
import { mistakeLabel } from "./studytips";
import { meaningLines } from "./studywords";

/** The items of a day's practice: the dot on the tab goes when all of them are done. */
export const TODAY_TOTAL = 3;

/** The dot on the Study tab (spec 2026-12-09-study-tips-design.md, decision 20): today's practice is not finished, or
 *  words of the day are left, or the nudge asks for the toggle back, or this month's test is waiting (`testdue`; spec
 *  2026-12-10-study-five-features-design.md), or today's slow read waits (`readdue`; spec
 *  2026-12-13-study-listen-slow-read-design.md). Nothing until the state has been read, so a tab that loads before
 *  wavesrv answers does not flash one. */
export function studyTabDot(state: StudyState | null): boolean {
    return (
        state != null &&
        (state.todaydone < TODAY_TOTAL ||
            dailyWords(state.daily).some((w) => !w.done) ||
            state.nudge ||
            state.testdue === true ||
            state.readdue === true)
    );
}

// ---- Slow read ----

/** What the Slow read card on Today draws (spec 2026-12-13-study-listen-slow-read-design.md, decision 2). `hidden`: the
 *  read has not been got yet, so the card does not flash a line. `none`: the day has no text (the muted line). `ready`: a
 *  text waits, with its head and the header's title. `done`: its summary is checked, with the result's first line. */
export type ReadCard =
    | { kind: "hidden" }
    | { kind: "none" }
    | { kind: "ready"; head: string; title: string }
    | { kind: "done"; line: string };

/** The card for the day's read as wavesrv sent it; `today` is the day the cockpit is on (the header says "from yesterday"
 *  against it). A checked read is done whatever else it holds; a read with no blocks has nothing to read. */
export function readCard(r: StudyRead | null, today: string): ReadCard {
    if (r == null) {
        return { kind: "hidden" };
    }
    if (r.done === true) {
        const got = gotLine(r.got ?? "");
        return { kind: "done", line: got === "" ? "✓ Slow read done" : `✓ Slow read done · ${got}` };
    }
    if ((r.blocks ?? []).length === 0) {
        return { kind: "none" };
    }
    return {
        kind: "ready",
        head: `Slow read · about ${readMinutes(r.words ?? 0)} min`,
        title: readHeader(r, today).title,
    };
}

// ---- Words of the day ----

export interface DailyRow {
    word: string;
    /** The English definition; "" while the notebook entry has none yet. */
    def: string;
    /** The Vietnamese meaning; "" when the entry has none. */
    vi: string;
    done: boolean;
}

/** The day's list as the rail draws it: each word with its meaning and whether it has been graded. Every field of the
 *  wire entry is optional, so an entry with no word is dropped. */
export function dailyWords(daily: StudyDailyWord[] | undefined): DailyRow[] {
    return (daily ?? [])
        .filter((w): w is StudyDailyWord & { word: string } => !!w.word)
        .map((w) => ({ word: w.word, def: w.def ?? "", vi: w.vi ?? "", done: w.done === true }));
}

/** A daily word's meaning as Today draws it (spec 2026-12-10-study-five-features-design.md, decision 1): the definition
 *  after the word, the Vietnamese small under it; a word with no definition yet keeps its Vietnamese after the word. */
export function dailyMeaning(row: Pick<DailyRow, "def" | "vi">): { main: string; small: string } {
    const { main, small } = meaningLines(row);
    return { main, small };
}

/** `Words of the day 3/10`: the words graded over the words in the list. */
export function dailyHeading(rows: DailyRow[]): string {
    return `Words of the day ${rows.filter((w) => w.done).length}/${rows.length}`;
}

// ---- English hours ----
//
// The setting study:hours (decision 14) is one string: `<day>-<day> HH:MM-HH:MM` or `off`; empty is the default. wavesrv
// reads one it cannot parse as the default too (pkg/study/schedule.go, ParseHours), so these read it the same way. Times
// are minutes after midnight.

export const DEFAULT_HOURS = "mon-fri 09:00-18:00";

const DAY_IDS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/** The day ranges the editor offers. */
export const HOURS_DAYS: readonly { id: string; label: string }[] = [
    { id: "mon-fri", label: "Mon–Fri" },
    { id: "mon-sat", label: "Mon–Sat" },
    { id: "mon-sun", label: "Every day" },
];

export interface HoursParts {
    off: boolean;
    /** `mon-fri`: the first and the last working day. */
    days: string;
    from: number;
    to: number;
}

const HOURS_RE = /^([a-z]{3})-([a-z]{3}) (\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/;

function clockMinutes(hh: string, mm: string, isEnd: boolean): number | null {
    const h = Number(hh);
    const m = Number(mm);
    if (m > 59 || h > 24 || (h === 24 && (m !== 0 || !isEnd))) {
        return null;
    }
    return h * 60 + m;
}

/** The setting as the editor's parts. Empty, missing or unreadable is the default hours; `off` keeps the default's days
 *  and times so that switching Off away has hours to show. */
export function parseHours(hours: string | undefined): HoursParts {
    const dflt: HoursParts = { off: false, days: "mon-fri", from: 9 * 60, to: 18 * 60 };
    const s = (hours ?? "").trim().toLowerCase().replace(/\s+/g, " ");
    if (s === "off") {
        return { ...dflt, off: true };
    }
    const m = HOURS_RE.exec(s);
    if (m == null || !DAY_IDS.includes(m[1]) || !DAY_IDS.includes(m[2])) {
        return dflt;
    }
    const from = clockMinutes(m[3], m[4], false);
    const to = clockMinutes(m[5], m[6], true);
    if (from == null || to == null || to <= from) {
        return dflt;
    }
    return { off: false, days: `${m[1]}-${m[2]}`, from, to };
}

function pad(n: number): string {
    return String(n).padStart(2, "0");
}

/** The setting for the editor's choices: `mon-sat 08:30-17:30`, or `off`. */
export function hoursValue(days: string, from: number, to: number, off: boolean): string {
    if (off) {
        return "off";
    }
    return `${days} ${pad(Math.floor(from / 60))}:${pad(from % 60)}-${pad(Math.floor(to / 60))}:${pad(to % 60)}`;
}

/** Whether the editor's choices can be saved: Off, or hours that end after they start (wavesrv would read anything else as
 *  the default, not as what was meant). */
export function hoursValid(from: number, to: number, off: boolean): boolean {
    return off || to > from;
}

/** A time as the row and the editor show it: `8:30`, `18:00`, `24:00`. */
export function timeLabel(minutes: number): string {
    return `${Math.floor(minutes / 60)}:${pad(minutes % 60)}`;
}

function daysLabel(days: string): string {
    const known = HOURS_DAYS.find((d) => d.id === days);
    if (known != null) {
        return known.label;
    }
    return days
        .split("-")
        .map((d) => d.charAt(0).toUpperCase() + d.slice(1))
        .join("–");
}

/** The hours as the row words them, `Mon–Fri 9:00–18:00` or `Off`. */
export function hoursLabel(hours: string | undefined): string {
    const p = parseHours(hours);
    return p.off ? "Off" : `${daysLabel(p.days)} ${timeLabel(p.from)}–${timeLabel(p.to)}`;
}

/** The day ranges in the editor: the three it offers, and the setting's own when it was set by hand to another. */
export function dayOptions(current: string): { id: string; label: string }[] {
    return HOURS_DAYS.some((d) => d.id === current)
        ? [...HOURS_DAYS]
        : [...HOURS_DAYS, { id: current, label: daysLabel(current) }];
}

/** The times the editor offers, in half hours: a start from 0:00 to 23:30, an end from 0:30 to 24:00. A time that is not
 *  on a half hour (a setting set by hand) stays in the list, in its place. */
export function timeOptions(kind: "from" | "to", current: number): number[] {
    const first = kind === "from" ? 0 : 30;
    const list: number[] = [];
    for (let m = first; m < first + 48 * 30; m += 30) {
        list.push(m);
    }
    if (!list.includes(current)) {
        list.push(current);
        list.sort((a, b) => a - b);
    }
    return list;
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

/** The line that closes the day, or null while an item is left. wavesrv writes it (StudyToday.summary, with the kind's label);
 *  a day it left empty gets the same line from the fixes already in hand, the kind named by its label (`article` reads
 *  `Articles (a/the)`; text that is not a kind id reads as written). */
export function doneSummary(items: StudyTodayItem[], summary: string | undefined): string | null {
    if (items.length === 0 || items.some((it) => !it.done)) {
        return null;
    }
    if (summary) {
        return summary;
    }
    const slip = topSlip(items);
    return slip == null ? "Done for today." : `Done for today. Most common slip: ${mistakeLabel(slip)}.`;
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
