// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What English study mode puts in Chat (docs/superpowers/specs/2026-12-09-english-study-mode-design.md, board
// Chat.dc.html), as pure functions: which note belongs to which item, which message gets the toggle line over it, what
// a note draws, and when Chat should ask wavesrv for a note that has not come. chatstudystore.ts reads the notes and
// makes the keys, chatstudyview.tsx draws what is decided here.
//
// An item is matched to its note by key (studyKey of its text): a message you typed by its own text, a reply by the last
// prose it wrote. A note is kept per (session, key, kind), so two identical messages share one, which is the same
// correction anyway; only the toggle line goes to the first of them.

import type { AgentPart, ChatItem } from "../agents/chatmodel";
import { mistakeLabel, tipById, tipForKind } from "./studytips";

/** Chat waits this long for the mod's answer, from when it first drew the note, before it asks wavesrv for one. */
export const ASK_AFTER_MS = 6_000;

/** A note still pending this long after it was made has outlived any call (the mod's 10 s, then headless claude): it
 *  draws nothing and is not asked for. */
export const PENDING_LIFE_MS = 60_000;

/** A reply with no note is asked for only while the message before it is this recent: history opened long after has none
 *  to make, and a headless claude per old reply would cost more than the line is worth. */
export const OWED_REPLY_MS = 15 * 60_000;

/** The text an item's key is made of. `you`: a message you typed; `reply`: the agent's last prose of its turn. */
export interface StudyTarget {
    itemKey: string;
    role: "you" | "reply";
    text: string;
}

/** A turn with this many tool steps or more is work, not an answer: its reply gets no Listen and no note is asked for
 *  it, unless the reply is long. The mod skips the call by the same rule (claude/arc-mod/hooks/study-core.ts
 *  WORK_TURN_TOOLS); keep the two equal. */
export const WORK_TURN_TOOLS = 5;

/** A work turn's reply longer than this many words is studied all the same: a long report is as hard to read as an
 *  answer. Equal to study-core.ts LONG_REPLY_WORDS. */
export const LONG_REPLY_WORDS = 200;

/** Pure: the tool steps of a turn: every action of its work stretches. */
export function turnToolSteps(parts: readonly AgentPart[]): number {
    return parts.reduce((n, p) => (p.kind === "work" ? n + p.work.actions.length : n), 0);
}

/** Pure: whether a reply is worth studying (its Listen, its note): an answer (fewer than WORK_TURN_TOOLS tool steps in
 *  its turn), or a work turn's reply of more than LONG_REPLY_WORDS words. */
export function replyWorthStudy(toolSteps: number, reply: string): boolean {
    return toolSteps < WORK_TURN_TOOLS || reply.split(/\s+/).filter((w) => w !== "").length > LONG_REPLY_WORDS;
}

/** Pure: the items study can have a note for. A command, arcterm's own switch note and a blank message are not
 *  corrected, a reply that is still being written has no final text to key, and a work turn's short reply is not worth
 *  studying (replyWorthStudy). */
export function studyTargets(items: readonly ChatItem[]): StudyTarget[] {
    const out: StudyTarget[] = [];
    for (const item of items) {
        if (item.kind === "you") {
            if ("command" in item || item.switchNote === true || item.text.trim() === "") {
                continue;
            }
            out.push({ itemKey: item.key, role: "you", text: item.text });
        } else if (item.kind === "agent") {
            const last = item.parts.filter((p) => p.kind === "prose").at(-1);
            if (last == null || last.kind !== "prose" || last.live === true || last.text.trim() === "") {
                continue;
            }
            if (!replyWorthStudy(turnToolSteps(item.parts), last.text)) {
                continue;
            }
            out.push({ itemKey: item.key, role: "reply", text: last.text });
        }
    }
    return out;
}

/** A note this recent is one that arrived while Chat was open, so what it draws opens on the spring; an older one is a
 *  note read back with the session (a remount, a reopened app), which is drawn at once. */
export const FRESH_MS = 15_000;

/** Pure: whether a note made at `ts` is fresh at `now`. */
export function isFresh(ts: number, now: number): boolean {
    return now - ts < FRESH_MS;
}

/** Records which replies' Listen rows arrived while Chat was open, so a reply that just ended opens its row on the spring
 *  however long its turn took (a reply with no note yet has only its message's time, which isFresh would call old).
 *  `seen` keeps each reply's verdict from the first match it was in, so a render run twice reads the same. `first`: this
 *  is the first match with every key made, whose replies are history. After it, only the conversation's last reply can
 *  arrive: an older one showing up later is history read in, not a reply that ended. */
export function markArrivals(
    seen: Map<string, boolean>,
    first: boolean,
    replies: Iterable<string>,
    last: string | undefined
): void {
    for (const key of replies) {
        if (!seen.has(key)) {
            seen.set(key, !first && key === last);
        }
    }
}

/** Pure: the same targets as before, so a render that changed the items for something else (a reply being written draws
 *  every token) keeps the match it made. */
export function sameTargets(a: readonly StudyTarget[], b: readonly StudyTarget[]): boolean {
    return (
        a.length === b.length &&
        a.every((t, i) => t.itemKey === b[i].itemKey && t.role === b[i].role && t.text === b[i].text)
    );
}

/** What Chat is waiting on: a pending note, or the note of a reply that should have one. `since` is when the wait began
 *  (the note's own time, or the message's before a reply), `limit` how long past it a call can still come. */
export interface StudyWant {
    id: string;
    itemKey: string;
    kind: "user" | "reply";
    text: string;
    since: number;
    limit: number;
}

export interface StudyMatch {
    /** the note under each message of yours, by item key (a correction or a Reading card, in any state) */
    you: Map<string, StudyNote>;
    /** the replies to a study message, which draw Listen under them, by item key, with the time their row began: the
     *  reply's note's, else the message's */
    replies: Map<string, number>;
    /** the toggle line over a message, by item key, with the time of the note it rides on */
    marks: Map<string, { label: string; ts: number }>;
    /** the notes Chat may have to ask for */
    wants: StudyWant[];
}

// the message's notes by (kind), newest first: two with the same key and kind are one record on wavesrv, so more than
// one here is a stale copy, but the newest is the one to trust
function newest(a: StudyNote | undefined, b: StudyNote): StudyNote {
    return a == null || b.ts >= a.ts ? b : a;
}

/** Pure: the notes of one session laid over the items. `keyOf` is the key of a text (studyKey, already computed: a text
 *  it cannot name yet matches nothing). `now` only judges how recent a message is, for the replies owed a note. */
export function matchStudy(
    targets: readonly StudyTarget[],
    keyOf: (text: string) => string | undefined,
    notes: readonly StudyNote[]
): StudyMatch {
    const byKey = new Map<string, Map<string, StudyNote>>();
    for (const n of notes) {
        const kinds = byKey.get(n.key) ?? new Map<string, StudyNote>();
        kinds.set(n.kind, newest(kinds.get(n.kind), n));
        byKey.set(n.key, kinds);
    }
    const you = new Map<string, StudyNote>();
    const replies = new Map<string, number>();
    const marks = new Map<string, { label: string; ts: number }>();
    const wants: StudyWant[] = [];
    const marked = new Set<string>();
    // the note of the message of yours just before this item, when it was a study one (it has a user or Reading note,
    // whatever its state): the reply after it is owed a note of its own. Only the conversation's last reply is: an older
    // one with none is not asked for, since each ask can cost a headless claude
    let owner: StudyNote | null = null;
    const lastReply = targets.filter((t) => t.role === "reply").at(-1)?.itemKey;
    for (const t of targets) {
        const key = keyOf(t.text);
        const kinds = key != null ? byKey.get(key) : undefined;
        if (t.role === "you") {
            const mine = kinds?.get("user") ?? kinds?.get("reading");
            if (mine != null) {
                you.set(t.itemKey, mine);
            }
            owner = mine ?? null;
            // the toggle line: a study message carries it on its own note, the first message sent with the toggle off on a
            // note of kind mark; the first message of a key takes it, so a repeat of the text draws none
            if (key != null && kinds != null && !marked.has(key)) {
                const mark = [kinds.get("user"), kinds.get("reading"), kinds.get("mark")]
                    .filter((n): n is StudyNote => n != null && n.mark != null && n.mark !== "")
                    .reduce<StudyNote | undefined>((best, n) => newest(best, n), undefined);
                const label = markLabel(mark?.mark);
                if (mark != null && label != null) {
                    marks.set(t.itemKey, { label, ts: mark.ts });
                    marked.add(key);
                }
            }
            if (key != null && mine?.state === "pending") {
                wants.push({
                    id: `${mine.session}:${key}:user`,
                    itemKey: t.itemKey,
                    kind: "user",
                    text: t.text,
                    since: mine.ts,
                    limit: PENDING_LIFE_MS,
                });
            }
        } else {
            // a reply note is made only for a reply to a study message, so either one says this reply is studied. The
            // note adds the reply's words to the notebook and draws nothing
            const mine = kinds?.get("reply");
            const since = mine?.ts ?? owner?.ts;
            if (since != null) {
                replies.set(t.itemKey, since);
            }
            if (key != null && t.itemKey === lastReply && owner != null && (mine == null || mine.state === "pending")) {
                // pending: the note's own time starts the wait; none made at all: the message's does
                wants.push({
                    id: `${owner.session}:${key}:reply`,
                    itemKey: t.itemKey,
                    kind: "reply",
                    text: t.text,
                    since: mine != null ? mine.ts : owner.ts,
                    limit: mine != null ? PENDING_LIFE_MS : OWED_REPLY_MS,
                });
            }
        }
    }
    return { you, replies, marks, wants };
}

/** Pure: whether Chat should ask wavesrv for this note now. `firstSeen` is when Chat first drew the wait (undefined before
 *  it has): the mod gets ASK_AFTER_MS from then, which is the same for a note made a minute ago and one made now. `stale`:
 *  the wait has outlived any call, so nothing is asked and nothing is drawn. */
export function askDecision(want: StudyWant, firstSeen: number | undefined, now: number): "ask" | "wait" | "stale" {
    if (now - want.since > want.limit) {
        return "stale";
    }
    if (firstSeen == null || now - firstSeen < ASK_AFTER_MS) {
        return "wait";
    }
    return "ask";
}

/** Pure: the next time something changes with no event to say so (an ask comes due, or a wait outlives a call), so Chat
 *  sets one timer for it; null when nothing is waited on. `asked` holds the wants already asked. */
export function wakeAt(
    wants: readonly StudyWant[],
    firstSeen: ReadonlyMap<string, number>,
    now: number,
    asked: ReadonlySet<string> = new Set()
): number | null {
    let next: number | null = null;
    const take = (at: number) => {
        if (at > now && (next == null || at < next)) {
            next = at;
        }
    };
    for (const w of wants) {
        take(w.since + w.limit + 1);
        const seen = firstSeen.get(w.id);
        if (seen != null && !asked.has(w.id)) {
            take(seen + ASK_AFTER_MS);
        }
    }
    return next;
}

/** The tip under one fix (study tips spec, decision 9): the kind's tip from the catalogue, drawn as a whole line (`chip`
 *  false) or as a small `tip` chip beside the kind that unfolds the same line (`chip` true). `kind` is the kind's name for
 *  the screen (mistakeLabel); `summary` is the tip's one Vietnamese sentence; `id` is what `More` opens Tips at. */
export interface FixTip {
    id: string;
    kind: string;
    summary: string;
    chip: boolean;
}

/** One mistake of a Fix row: the wrong span (struck through), the right one, the short reason in Vietnamese (null when the
 *  model gave none) and its tip (null for a kind with none, `other`, and a note made before tips: its wire `tip` is empty). */
export interface BoxFix {
    wrong: string;
    right: string;
    why: string | null;
    tip: FixTip | null;
}

/** A Vietnamese phrase the person put in an English sentence, and the English the correction used for it. */
export interface BoxSay {
    vi: string;
    en: string;
}

/** One row of the correction box. `Fix` holds one entry per mistake; `Say` one per Vietnamese phrase, under Better. */
export type BoxRow =
    | { label: "Better" | "In EN" | "Good" | "Also"; text: string }
    | { label: "Fix"; fixes: BoxFix[] }
    | { label: "Say"; says: BoxSay[] };

/** A run of a sentence, `bold` where it is the subject or the main verb. */
export interface SentencePart {
    text: string;
    bold: boolean;
}

/** The tip on a Reading card (decision 7): the tip's one Vietnamese sentence from the catalogue and, for the long-sentence
 *  tip, the sentence it was found in cut into parts with its subject and verb bold. */
export interface ReadTipDraw {
    id: string;
    summary: string;
    sentence: SentencePart[] | null;
}

export type StudyDraw =
    | { kind: "checking" }
    | { kind: "box"; rows: BoxRow[] }
    | {
          kind: "reading";
          own: string | null;
          words: string[];
          short: string | null;
          vi: string | null;
          tip: ReadTipDraw | null;
      };

const text = (s: string | undefined): string | null => (s != null && s.trim() !== "" ? s : null);

// the tip a fix draws: only a fix wavesrv gave a mode (`full` or `chip`, StudyFix.Tip) and whose kind has a tip. A note made
// before tips has no mode, `other` and a kind of free text have no tip, and a mode this does not know draws nothing
function fixTip(f: StudyFix): FixTip | null {
    if (f.tip !== "full" && f.tip !== "chip") {
        return null;
    }
    const tip = tipForKind(f.kind);
    return tip == null
        ? null
        : { id: tip.id, kind: mistakeLabel(f.kind ?? ""), summary: tip.summary, chip: f.tip === "chip" };
}

function sayRows(note: StudyNote): BoxSay[] {
    return (note.says ?? []).flatMap((s) => {
        const vi = text(s.vi);
        const en = text(s.en);
        return vi != null && en != null ? [{ vi, en }] : [];
    });
}

function boxRows(note: StudyNote): BoxRow[] {
    const rows: BoxRow[] = [];
    const add = (label: "Better" | "In EN" | "Good" | "Also", s: string | undefined) => {
        const t = text(s);
        if (t != null) {
            rows.push({ label, text: t });
        }
    };
    switch (note.verdict) {
        case "fix": {
            add("Better", note.better);
            const says = sayRows(note);
            if (says.length > 0) {
                rows.push({ label: "Say", says });
            }
            const fixes = (note.fixes ?? [])
                .filter((f) => f.wrong.trim() !== "" && f.right.trim() !== "")
                .map((f) => ({ wrong: f.wrong, right: f.right, why: text(f.why), tip: fixTip(f) }));
            if (fixes.length > 0) {
                rows.push({ label: "Fix", fixes });
            }
            add("Also", note.also);
            break;
        }
        case "good":
            add("Good", note.good);
            add("Also", note.also);
            break;
        case "vi":
            add("In EN", note.inen);
            add("Also", note.also);
            break;
    }
    return rows;
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;
const REGEX_CHARS = /[.*+?^${}()|[\]\\]/g;

// the first whole-word, case-insensitive match of `needle` in `hay` at or after `from`, as [start, end); null for none. A
// match inside a longer word (`run` in `prunes`) is not one.
function findPhrase(hay: string, needle: string, from: number): [number, number] | null {
    if (needle === "") {
        return null;
    }
    const re = new RegExp(needle.replace(REGEX_CHARS, "\\$&"), "giu");
    re.lastIndex = from;
    for (let m = re.exec(hay); m != null; m = re.exec(hay)) {
        const start = m.index;
        const end = start + m[0].length;
        const before = start > 0 ? hay[start - 1] : "";
        const after = end < hay.length ? hay[end] : "";
        if (!WORD_CHAR.test(before) && !WORD_CHAR.test(after)) {
            return [start, end];
        }
    }
    return null;
}

/** Pure: a sentence cut into the runs the Reading card draws, its `subject` and main `verb` bold. They are found as the
 *  model copied them, in any case, as whole words; the verb is taken after the subject when it can be. One that is not in
 *  the sentence is left unmarked (the sentence still shows whole), and the parts always join back to the sentence. */
export function markSentence(sentence: string, subject: string, verb: string): SentencePart[] {
    const subj = findPhrase(sentence, subject.trim(), 0);
    let verbAt = findPhrase(sentence, verb.trim(), subj != null ? subj[1] : 0);
    if (verbAt == null && subj != null) {
        // the verb before its subject (a question, an inverted clause): any other place that does not overlap it
        const any = findPhrase(sentence, verb.trim(), 0);
        verbAt = any != null && (any[1] <= subj[0] || any[0] >= subj[1]) ? any : null;
    }
    const spans = [subj, verbAt].filter((s): s is [number, number] => s != null).sort((a, b) => a[0] - b[0]);
    const parts: SentencePart[] = [];
    let at = 0;
    for (const [start, end] of spans) {
        if (start > at) {
            parts.push({ text: sentence.slice(at, start), bold: false });
        }
        parts.push({ text: sentence.slice(start, end), bold: true });
        at = end;
    }
    if (at < sentence.length) {
        parts.push({ text: sentence.slice(at), bold: false });
    }
    return parts;
}

// the tip a Reading note names, from the catalogue: one of the Reading section's, else none (wavesrv stores only the two it
// knows, but a note outlives the catalogue). Only the long-sentence tip draws the sentence
function readTip(tip: StudyReadTip | undefined): ReadTipDraw | null {
    const found = tipById(tip?.id);
    if (found == null || found.section !== "reading") {
        return null;
    }
    const sentence = found.id === "read-long-sentence" ? text(tip?.sentence) : null;
    return {
        id: found.id,
        summary: found.summary,
        sentence: sentence != null ? markSentence(sentence, tip?.subject ?? "", tip?.verb ?? "") : null,
    };
}

/** Pure: what a note draws under its message. Nothing for a note that failed, one with nothing to show, a mark's own
 *  note, a reply's (it only adds the reply's words to the notebook), and a pending note that has outlived any call; the
 *  muted line for one that is still being made. */
export function noteDraw(note: StudyNote | undefined, now: number): StudyDraw | null {
    if (note == null || note.kind === "mark" || note.kind === "reply" || note.state === "failed") {
        return null;
    }
    if (note.state === "pending") {
        return now - note.ts <= PENDING_LIFE_MS ? { kind: "checking" } : null;
    }
    if (note.kind === "user") {
        const rows = boxRows(note);
        return rows.length > 0 ? { kind: "box", rows } : null;
    }
    if (note.kind === "reading") {
        const own = text(note.own) ?? text(note.inen);
        const words = (note.words ?? []).map((w) => w.word.trim()).filter((w) => w !== "");
        const short = text(note.short);
        const vi = text(note.vi);
        const tip = readTip(note.tip);
        return own != null || words.length > 0 || short != null || vi != null || tip != null
            ? { kind: "reading", own, words, short, vi, tip }
            : null;
    }
    return null;
}

/** Pure: the toggle line a note's `mark` stands for: `on:<Level>` is "English only on · <Level>", `off` is "English only
 *  off"; no mark, or one this does not know, draws none. */
export function markLabel(mark: string | undefined): string | null {
    if (mark == null || mark === "") {
        return null;
    }
    if (mark === "off") {
        return "English only off";
    }
    if (mark.startsWith("on:")) {
        const level = mark.slice(3).trim();
        return level === "" ? "English only on" : `English only on · ${level}`;
    }
    return null;
}
