// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study surface (boards Dashboard.dc.html and Words.dc.html; docs/superpowers/specs/2026-12-09-english-study-mode-design.md)
// as plain functions of what wavesrv sent: which words a filter and a search keep, how a card is scheduled and worded,
// the Overview's sentences and the two charts' scales. Pure: no React, no Wave runtime.
//
// The review rule is pkg/study/srs.go's, restated here only to label what each grade would do; wavesrv decides what a
// grade does, and the card shows the entry it answers with.

import { STUDY_LEVELS } from "./studystore";
import { tipsOfSection, type Tip } from "./studytips";

const MINUTE = 60_000;
const DAY = 86_400_000;

// ---- words ----

export type WordStage = "new" | "learning" | "known";

/** Where a word stands: Known at strength 3, New while it was never reviewed, Learning in between (a word an Again sent
 *  back to strength 0 included). pkg/study/srs.go Stage. */
export function stageOf(w: StudyWordEntry): WordStage {
    if (w.strength >= 3) {
        return "known";
    }
    return w.reps === 0 ? "new" : "learning";
}

/** Whether the word's review time has come. A new word is due from the moment it is added, unless it is waiting (a New
 *  word today's list did not pick: wavesrv's `waiting`, which has a time in the past and no turn yet): this is wavesrv's
 *  own count (StudyState.due), so the tab's `N due`, the rail's button and the queue agree. */
export function isDue(w: StudyWordEntry, now: number): boolean {
    return w.waiting !== true && w.due <= now;
}

export type WordFilter = "all" | "due" | "new" | "learning" | "known";

export const WORD_FILTERS: readonly { key: WordFilter; label: string }[] = [
    { key: "all", label: "All" },
    { key: "due", label: "Due" },
    { key: "new", label: "New" },
    { key: "learning", label: "Learning" },
    { key: "known", label: "Known" },
];

// lower case with the marks off, so Vietnamese typed without them still finds the word ("bao truoc" for "báo trước")
function fold(s: string): string {
    return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
}

/** The search box: every word of the query appears in the word, its meaning (English or Vietnamese) or its sentence. */
export function matchesQuery(w: StudyWordEntry, query: string): boolean {
    const terms = fold(query).split(/\s+/).filter(Boolean);
    if (terms.length === 0) {
        return true;
    }
    const hay = fold(`${w.word} ${w.def ?? ""} ${w.syn ?? ""} ${w.vi ?? ""} ${w.sentence ?? ""}`);
    return terms.every((t) => hay.includes(t));
}

// ---- English first (spec 2026-12-10-study-five-features-design.md, decision 1) ----

/** What a row says about a word's meaning, in the order it is read. */
export interface MeaningLines {
    /** The line first: the English definition, or, for a word with no definition yet, its Vietnamese as before. */
    main: string;
    /** Whether `main` is the English definition (false: it is the Vietnamese, or empty). */
    english: boolean;
    /** `≈ synonym`, drawn quieter beside the definition; "" when the word has none (or has no definition yet). */
    close: string;
    /** The Vietnamese, small under the definition; "" when the word has no definition yet (it is `main` then). */
    small: string;
}

/** The meaning lines of the Words list and of Today's daily words: the definition and its close word first, the Vietnamese
 *  small under them. A word with no `def` yet (an old notebook word the backfill has not reached, or a fill that failed)
 *  shows its Vietnamese as the main line, as the list always did. */
export function meaningLines(w: { def?: string; syn?: string; vi?: string }): MeaningLines {
    const def = (w.def ?? "").trim();
    const syn = (w.syn ?? "").trim();
    const vi = (w.vi ?? "").trim();
    if (def === "") {
        return { main: vi, english: false, close: "", small: "" };
    }
    return { main: def, english: true, close: syn === "" ? "" : `≈ ${syn}`, small: vi };
}

/** What the review card says about the meaning. */
export interface CardMeaning {
    /** The hint before the answer: the definition, or the Vietnamese when the word has no definition yet; "" with neither. */
    hint: string;
    /** Whether `hint` is the Vietnamese (a word with no definition yet): it is in front of the person already. */
    hintIsVi: boolean;
    /** The Vietnamese the answer keeps back until the person taps it or presses V; "" when there is none to keep back (the
     *  word has none, or it is the hint already). */
    vi: string;
    /** The close word, drawn with the answer; "" when none. */
    syn: string;
}

export function cardMeaning(w: Pick<StudyWordEntry, "def" | "syn" | "vi">): CardMeaning {
    const def = (w.def ?? "").trim();
    const vi = (w.vi ?? "").trim();
    if (def === "") {
        return { hint: vi, hintIsVi: vi !== "", vi: "", syn: "" };
    }
    return { hint: def, hintIsVi: false, vi, syn: (w.syn ?? "").trim() };
}

/** Whether `word`'s Vietnamese is out on the card. The atom (studyViShownAtom) holds the word whose Vietnamese the person
 *  opened, so a card that comes up next starts hidden whatever the one before did. */
export function viShown(shownWord: string | null, word: string): boolean {
    return shownWord != null && shownWord.toLowerCase() === word.toLowerCase();
}

function matchesFilter(w: StudyWordEntry, filter: WordFilter, now: number): boolean {
    switch (filter) {
        case "all":
            return true;
        case "due":
            return isDue(w, now);
        default:
            return stageOf(w) === filter;
    }
}

/** The list the Words tab draws: the filter and the search applied, the words due first (the oldest due first), then
 *  the rest in the order they come up. The given array is not changed. */
export function filterWords(words: StudyWordEntry[], filter: WordFilter, query: string, now: number): StudyWordEntry[] {
    const rows = words.filter((w) => matchesFilter(w, filter, now) && matchesQuery(w, query));
    return rows.sort((a, b) => {
        const da = isDue(a, now);
        const db = isDue(b, now);
        if (da !== db) {
            return da ? -1 : 1;
        }
        // a waiting word has no time it comes back at, only a due time in the past: it goes after every word that has one
        const wa = a.waiting === true;
        const wb = b.waiting === true;
        if (wa !== wb) {
            return wa ? 1 : -1;
        }
        return a.due - b.due || a.word.localeCompare(b.word);
    });
}

/** The four dots of the strength bar: none for a new word, all four once known, and one more than the strength between
 *  (a word an Again sent back keeps one, so a reviewed word never reads as new). */
export function strengthDots(w: StudyWordEntry): number {
    switch (stageOf(w)) {
        case "new":
            return 0;
        case "known":
            return 4;
        default:
            return Math.min(3, Math.max(0, w.strength) + 1);
    }
}

// whole calendar days from `now`'s day to `at`'s day, in local time (a span of 24 hours is not a day across a clock change)
function calendarDays(at: number, now: number): number {
    const a = new Date(at);
    const n = new Date(now);
    return Math.round(
        (Date.UTC(a.getFullYear(), a.getMonth(), a.getDate()) - Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())) /
            DAY
    );
}

/** When a word that is not due yet comes back, by its time alone (a new or a known word included): `in 5 min`, `later
 *  today`, `tomorrow`, `in 4 days`. */
export function comesBack(w: StudyWordEntry, now: number): string {
    const ahead = w.due - now;
    if (ahead < 60 * MINUTE) {
        return `in ${Math.max(1, Math.ceil(ahead / MINUTE))} min`;
    }
    const days = calendarDays(w.due, now);
    if (days <= 0) {
        return "later today";
    }
    return days === 1 ? "tomorrow" : `in ${days} days`;
}

/** The `Next review` cell: `waits for a day's list` for a waiting word, New, Due now, Known, or when the word comes back.
 *  `due` is true for the one that asks for the accent. */
export function nextReviewLabel(w: StudyWordEntry, now: number): { text: string; due: boolean } {
    if (w.waiting === true) {
        return { text: "waits for a day's list", due: false };
    }
    const stage = stageOf(w);
    if (stage === "new") {
        return { text: "New", due: false };
    }
    if (isDue(w, now)) {
        return { text: "Due now", due: true };
    }
    if (stage === "known") {
        return { text: "Known", due: false };
    }
    return { text: comesBack(w, now), due: false };
}

// ---- grades ----

export type Grade = "again" | "hard" | "good" | "easy";

const GRADE_DEFS: readonly { grade: Grade; digit: 1 | 2 | 3 | 4; label: string }[] = [
    { grade: "again", digit: 1, label: "Again" },
    { grade: "hard", digit: 2, label: "Hard" },
    { grade: "good", digit: 3, label: "Good" },
    { grade: "easy", digit: 4, label: "Easy" },
];

/** The days until the word comes back after `grade`: pkg/study/srs.go, restated to label the buttons. Again is 0 (a few
 *  minutes later, which the card calls today). */
export function nextIntervalDays(w: StudyWordEntry, grade: Grade): number {
    switch (grade) {
        case "again":
            return 0;
        case "hard":
            return Math.max(1, w.interval * 1.2);
        case "good":
            return w.interval > 0 ? w.interval * 2.5 : 4;
        case "easy":
            return w.interval > 0 ? w.interval * 4 : 10;
    }
}

/** `today`, `1 day`, `4 days`, `3 months`: whole days, and months from two on. */
export function intervalLabel(days: number): string {
    if (days <= 0) {
        return "today";
    }
    const whole = Math.max(1, Math.round(days));
    if (whole < 60) {
        return whole === 1 ? "1 day" : `${whole} days`;
    }
    return `${Math.round(whole / 30)} months`;
}

export interface GradeChoice {
    grade: Grade;
    digit: 1 | 2 | 3 | 4;
    label: string;
    interval: string;
}

/** The four buttons under the answer, each with when the word would come back. */
export function gradeChoices(w: StudyWordEntry): GradeChoice[] {
    return GRADE_DEFS.map((g) => ({ ...g, interval: intervalLabel(nextIntervalDays(w, g.grade)) }));
}

// ---- the review queue ----

/** The cards to go through. Plain: the words due, those already reviewed first (the oldest due first), then the new ones
 *  (the first added first); a waiting word is not due, so it is not here. With `only` (the recap's ten): exactly those
 *  words, in that order, due or not, minus the ones already graded this round (`done`) and any the notebook no longer
 *  holds. `holding` is the word whose use-it step is open (it was just graded Good or Easy): it stays the card on top
 *  whatever its new due time or the done set say, and comes once. `first` is the day's words (Learn them): with no named
 *  round, those of them that are in the plain queue and still New come first, in that order, and the rest follow in the
 *  plain order; the queue holds the same cards, only in another order. */
export function reviewQueue(
    words: StudyWordEntry[],
    now: number,
    only: readonly string[] | null = null,
    done: ReadonlySet<string> = new Set(),
    holding: string | null = null,
    first: readonly string[] | null = null
): StudyWordEntry[] {
    const plain = plainQueue(words, now, only, done);
    const rest = only == null && first != null ? dailyFirst(plain, first) : plain;
    if (holding == null) {
        return rest;
    }
    const key = holding.toLowerCase();
    const held = words.find((w) => w.word.toLowerCase() === key);
    return held == null ? rest : [held, ...rest.filter((w) => w.word.toLowerCase() !== key)];
}

// The listed words that are in `queue` and still New, in the list's order and without case, then the rest of the queue as
// it was. A word graded once is not New: it comes back by its due time like any card (decision 19), whatever the list says.
function dailyFirst(queue: StudyWordEntry[], first: readonly string[]): StudyWordEntry[] {
    const fresh = new Map(queue.filter((w) => stageOf(w) === "new").map((w) => [w.word.toLowerCase(), w]));
    const head: StudyWordEntry[] = [];
    for (const name of first) {
        const key = name.toLowerCase();
        const w = fresh.get(key);
        if (w != null) {
            fresh.delete(key);
            head.push(w);
        }
    }
    if (head.length === 0) {
        return queue;
    }
    const lifted = new Set(head);
    return [...head, ...queue.filter((w) => !lifted.has(w))];
}

function plainQueue(
    words: StudyWordEntry[],
    now: number,
    only: readonly string[] | null,
    done: ReadonlySet<string>
): StudyWordEntry[] {
    if (only != null) {
        const byName = new Map(words.map((w) => [w.word.toLowerCase(), w]));
        const seen = new Set<string>();
        const out: StudyWordEntry[] = [];
        for (const name of only) {
            const key = name.toLowerCase();
            const w = byName.get(key);
            if (w == null || seen.has(key) || done.has(w.word)) {
                continue;
            }
            seen.add(key);
            out.push(w);
        }
        return out;
    }
    const due = words.filter((w) => isDue(w, now));
    const seen = due.filter((w) => stageOf(w) !== "new").sort((a, b) => a.due - b.due || a.word.localeCompare(b.word));
    const fresh = due
        .filter((w) => stageOf(w) === "new")
        .sort((a, b) => a.added - b.added || a.word.localeCompare(b.word));
    return [...seen, ...fresh];
}

/** The word that comes up next once the queue is empty (the done state says when), or null when nothing waits. A waiting
 *  word has no time to come back at, so it is never the one named. */
export function soonestDue(words: StudyWordEntry[], now: number): StudyWordEntry | null {
    let best: StudyWordEntry | null = null;
    for (const w of words) {
        if (w.waiting !== true && !isDue(w, now) && (best == null || w.due < best.due)) {
            best = w;
        }
    }
    return best;
}

// ---- a word in its sentence ----

const isLetter = (ch: string | undefined): boolean => ch != null && /[\p{L}\p{N}]/u.test(ch);

/** The sentence split around the first whole-word match of `word`, whatever its case: the list bolds the hit, the card
 *  blanks it. Null with no sentence, no word, or no match (an inflected form is not a match). */
export function boldWord(
    sentence: string | undefined,
    word: string
): { before: string; hit: string; after: string } | null {
    if (!sentence || !word) {
        return null;
    }
    const hay = sentence.toLowerCase();
    const needle = word.toLowerCase();
    for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
        const end = at + needle.length;
        if (!isLetter(sentence[at - 1]) && !isLetter(sentence[end])) {
            return { before: sentence.slice(0, at), hit: sentence.slice(at, end), after: sentence.slice(end) };
        }
    }
    return null;
}

/** What the card asks: the sentence with a gap where the word was, or, when the sentence does not hold the word, its
 *  meaning alone. */
export type CardFront = { kind: "gap"; before: string; after: string } | { kind: "meaning" };

export function cardFront(w: StudyWordEntry): CardFront {
    const split = boldWord(w.sentence, w.word);
    return split == null ? { kind: "meaning" } : { kind: "gap", before: split.before, after: split.after };
}

/** The Words tip the review card shows once its answer shows (study-tips decision 22): one of the Words section's tips,
 *  picked by the card's word, so one card always shows the same tip and the deck shows them all. */
export function cardTip(word: string): Tip {
    const tips = tipsOfSection("words");
    let h = 0;
    for (const ch of word.toLowerCase()) {
        h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    }
    return tips[h % tips.length];
}

// ---- overview text ----

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** `2026-12-01` as `1 Dec`; "" for anything else. */
export function monthDay(date: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
    if (m == null) {
        return "";
    }
    const month = MONTHS[Number(m[2]) - 1];
    return month == null ? "" : `${Number(m[3])} ${month}`;
}

/** `1 Dec – 7 Dec`, or "" when the recap carries no dates. */
export function weekRange(recap: Pick<StudyRecap, "from" | "to">): string {
    const from = monthDay(recap.from);
    const to = monthDay(recap.to);
    return from !== "" && to !== "" ? `${from} – ${to}` : "";
}

/** The line under the title: the toggle for every agent, and the level with the day it began. */
export function headerLine(state: StudyState | null): string {
    if (state == null) {
        return "";
    }
    const toggle = state.englishonly ? "English only is on for all agents" : "English only is off";
    if (!state.level) {
        return toggle;
    }
    const since = state.levelsince > 0 ? new Date(state.levelsince) : null;
    const day = since == null ? "" : ` since ${since.getDate()} ${MONTHS[since.getMonth()]}`;
    return `${toggle} · level ${state.level}${day}`;
}

/** The line under the title on the Words tab: how many words, and how many are due. */
export function wordsLine(state: StudyState | null): string {
    if (state == null) {
        return "";
    }
    const words = `${state.words} ${state.words === 1 ? "word" : "words"}`;
    const due = state.due > 0 ? `${state.due} due today` : "none due today";
    return `${words} · ${due} · next review in each row`;
}

/** `Easy → Medium`, or `Stayed Medium`. */
export function recapMove(recap: Pick<StudyRecap, "oldlevel" | "newlevel">): string {
    return recap.oldlevel === recap.newlevel ? `Stayed ${recap.newlevel}` : `${recap.oldlevel} → ${recap.newlevel}`;
}

/** What the recap card offers. `keep` is the level a `Keep …` button would put back (null when the level did not move,
 *  or the person has since set one of their own: `note` then says so). `Change level` is always there. */
export function recapActions(
    recap: Pick<StudyRecap, "oldlevel" | "newlevel">,
    current: string | null
): { keep: string | null; note: string | null } {
    if (current != null && current !== recap.newlevel) {
        return { keep: null, note: `You set the level to ${current}.` };
    }
    return { keep: recap.oldlevel !== recap.newlevel ? recap.oldlevel : null, note: null };
}

function rate(v: number): string {
    return v >= 10 ? String(Math.round(v)) : v.toFixed(1);
}

export interface Tile {
    key: "english" | "mistakes" | "practice" | "reads";
    label: string;
    value: string;
    sub: string;
}

/** The four tiles of the board, as the numbers wavesrv sent them. `readdays` is optional on the wire: an overview from
 *  a wavesrv that does not send it reads as no slow reads. */
export function overviewTiles(ov: StudyOverview): Tile[] {
    return [
        {
            key: "english",
            label: "Your messages in English",
            value: `${ov.englishpct}%`,
            sub: `this week · ${ov.englishpctlast}% last week`,
        },
        {
            key: "mistakes",
            label: "Mistakes per message",
            value: rate(ov.mistakespermsg),
            sub: `this week · ${rate(ov.mistakespermsglast)} last week`,
        },
        { key: "practice", label: "Daily practice", value: `${ov.practicedays} of 7`, sub: "days this week" },
        { key: "reads", label: "Slow reads", value: `${ov.readdays ?? 0} of 7`, sub: "days this week" },
    ];
}

/** Nothing studied yet: no week, no recap, no mistake, no reply, no word, no slow read. The Overview then says where the
 *  numbers come from instead of drawing zeros. */
export function isEmptyOverview(ov: StudyOverview): boolean {
    return (
        ov.recap == null &&
        ov.weeks.length === 0 &&
        ov.mistakes.length === 0 &&
        ov.recaps.length === 0 &&
        ov.replies === 0 &&
        ov.englishpct === 0 &&
        ov.mistakespermsg === 0 &&
        ov.practicedays === 0 &&
        (ov.readdays ?? 0) === 0 &&
        ov.learned === 0 &&
        ov.due === 0
    );
}

/** The range buttons: weeks to ask for (0 is all). */
export const OVERVIEW_RANGES: readonly { weeks: number; label: string; column: string }[] = [
    { weeks: 4, label: "4 weeks", column: "4 weeks" },
    { weeks: 12, label: "12 weeks", column: "12 weeks" },
    { weeks: 0, label: "All", column: "All time" },
];

/** The mistakes table's rows: the most repeated first (ties by name), `limit` of them. */
export function mistakeRows(mistakes: StudyMistakeCount[], limit: number): StudyMistakeCount[] {
    return [...mistakes].sort((a, b) => b.total - a.total || a.kind.localeCompare(b.kind)).slice(0, limit);
}

// ---- chart scales ----

export interface ChartBox {
    width: number;
    height: number;
    left: number;
    right: number;
    top: number;
    bottom: number;
}

export interface ChartPoint {
    x: number;
    y: number;
}

const r2 = (v: number): number => Math.round(v * 100) / 100;

// x of the nth of `count` weeks: spread across the plot, and a lone week at its right edge, where the line ends
function weekX(box: ChartBox, i: number, count: number): number {
    const right = box.width - box.right;
    return count <= 1 ? right : r2(box.left + (i * (right - box.left)) / (count - 1));
}

function path(points: ChartPoint[]): string {
    return points.map((p) => `${p.x},${p.y}`).join(" ");
}

/** 1, 2 or 5 times a power of ten that holds `v`, at least 1: the top of the mistakes axis. */
export function niceMax(v: number): number {
    if (!(v > 1)) {
        return 1;
    }
    const pow = 10 ** Math.floor(Math.log10(v));
    for (const m of [1, 2, 5, 10]) {
        if (m * pow >= v) {
            return m * pow;
        }
    }
    return 10 * pow;
}

/** An axis tick: one decimal under ten, whole numbers from ten. */
export function tickLabel(v: number): string {
    if (v === 0) {
        return "0";
    }
    return v >= 10 ? String(Math.round(v)) : v.toFixed(1);
}

/** `2026-W49` as `W49`. */
export function weekLabel(week: string): string {
    const m = /W(\d+)$/.exec(week);
    return m == null ? week : `W${Number(m[1])}`;
}

export interface LineSeries {
    points: ChartPoint[];
    path: string;
    /** y of the zero line and of the top tick */
    floor: number;
    top: number;
}

/** The line of values against 0..`max`: zero on the plot's floor, `max` on its top, a value past it held at the top. */
export function lineSeries(values: number[], box: ChartBox, max: number): LineSeries {
    const floor = box.height - box.bottom;
    const span = floor - box.top;
    const points = values.map((v, i) => ({
        x: weekX(box, i, values.length),
        y: r2(floor - (Math.min(Math.max(v, 0), max) / max) * span),
    }));
    return { points, path: path(points), floor, top: box.top };
}

/** The x axis names the first, middle and last week, each once. */
export function chartTicks(weeks: string[], box: ChartBox): { x: number; label: string }[] {
    const n = weeks.length;
    if (n === 0) {
        return [];
    }
    const at = new Set([0, Math.round((n - 1) / 2), n - 1]);
    return [...at].sort((a, b) => a - b).map((i) => ({ x: weekX(box, i, n), label: weekLabel(weeks[i]) }));
}

/** The four rows of the level chart, the top level on top, each with its y. */
export function chartLevelRows(box: ChartBox): { level: string; y: number }[] {
    const floor = box.height - box.bottom;
    const step = (floor - box.top) / (STUDY_LEVELS.length - 1);
    return [...STUDY_LEVELS].reverse().map((level, i) => ({ level, y: r2(box.top + i * step) }));
}

function levelY(level: string, box: ChartBox): number | null {
    const row = chartLevelRows(box).find((r) => r.level === level);
    return row == null ? null : row.y;
}

/** The level as a step line: flat through the weeks a level held, a rise or fall at the week it changed. A week with no
 *  known level is passed over. `points` holds one per drawn week (the last is the line's end). */
export function levelSeries(levels: string[], box: ChartBox): LineSeries {
    const points: ChartPoint[] = [];
    const verts: ChartPoint[] = [];
    levels.forEach((level, i) => {
        const y = levelY(level, box);
        if (y == null) {
            return;
        }
        const p = { x: weekX(box, i, levels.length), y };
        const prev = points.at(-1);
        if (prev != null && prev.y !== y) {
            verts.push({ x: p.x, y: prev.y });
        }
        verts.push(p);
        points.push(p);
    });
    // the verts of a week that held its level add nothing: only the first, the changes and the last shape the line
    const keep = verts.filter((p, i) => {
        if (i === 0 || i === verts.length - 1) {
            return true;
        }
        const a = verts[i - 1];
        const b = verts[i + 1];
        return !(a.y === p.y && b.y === p.y);
    });
    return { points, path: path(keep), floor: box.height - box.bottom, top: box.top };
}
