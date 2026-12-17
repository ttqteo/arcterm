// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The pure half of the brainstorm cards in Chat (docs/superpowers/specs/2026-11-11-chat-redesign-design.md, section 6,
// and 2026-11-12-chat-brainstorm-review-design.md): which transcript message is the answer to which question (or the
// line of which step), and which card the brainstorm has to draw now (`brainstormCard`). The send record lives in
// chatbrainstormstore.ts, the cards in chatbrainstormcard.tsx and its siblings, and the conversation draws them all
// (chatconversation.tsx).

import {
    approveBlocker,
    changedSentences,
    checkCalls,
    checkReview,
    decisionParts,
    judgeWait,
    judgeWork,
    kickoffHandedOff,
    kickoffReady,
    kickoffRows,
    optionLetter,
    partAnswer,
    partGist,
    partTitle,
    partView,
    plural,
    queuedForBrainstorm,
    reviewHead,
    unseenSince,
    withStartingRun,
    type AnswerOption,
    type BrainstormAction,
    type BrainstormFile,
    type BrainstormQuestion,
    type BuilderCheckView,
    type ChangedSentence,
    type PartAnswer,
    type QueueAfterRuns,
    type QueuedForBrainstorm,
    type SeenMark,
    type SentKind,
    type StartingRunMark,
} from "./brainstormmodel";
import type { RunInfo } from "./runlineage";
import { runStage, type RunStageView } from "./runstage";
import type { SavedMark } from "./saveddesign";

/** What a line Arc sent to the agent's brainstorm was, so the conversation can draw the message that carries it: an
 *  `answer` to a talk question or a `builder-answer` to the builder's become ✓ rows, `design` (check), `builder`
 *  (approved or keep talking) and `run` are the steps' rows, and an `action` (confirm, edit, keep, guess…) is hidden. A
 *  `verdict` is the Fix or Skip line of a reviewer's verdict card (chatverdict.ts): hidden, its card folds in place. */
export type RecordKind = "answer" | "builder-answer" | "design" | "builder" | "run" | "action" | "verdict";

export type BuilderOutcome = "approved" | "keep-talking";

/** A line Arc sent to an agent's brainstorm, kept so the transcript's user message that carries it can be drawn as the
 *  question's (or the step's) ✓ row, or hidden. `seen` is how many of the agent's user messages already held exactly
 *  `text` when it was sent (the rule chatpending.ts's PendingMessage.seen uses): the transcript projection keeps no
 *  timestamp on a user entry, so the line is the (`seen` + 1)-th message with that text, never an earlier one. `part`
 *  is the title the card's header shows, not the part's id. `kind` is what the line was (a record without one is an
 *  answer: the store held only answers once). A record other than an answer or a builder answer stores `n` 0 and `part`
 *  "", and carries the counts its ✓ row shows, captured when it was sent. */
export interface SentAnswer {
    topic: string;
    n: number;
    part: string;
    text: string;
    sentAt: number;
    seen: number;
    kind?: RecordKind;
    /** design: the decisions the design held when it was confirmed */
    decisions?: number;
    /** builder: the questions the builder left for the user */
    questions?: number;
    /** builder: the decisions the agent made itself */
    calls?: number;
    outcome?: BuilderOutcome;
    /** run: the run the brainstorm started */
    runId?: string;
    /** answer: the words were typed (Chat's message box, the Brainstorm tab's words field) rather than picked from an
     *  option, so the ✓ row says "You replied". Unset for a click and for every record stored before this existed. */
    typed?: true;
    /** verdict: the key of the verdict card the line came from (`verdict:<entry index>`) */
    verdictKey?: string;
    /** verdict: what was sent, Fix or Skip */
    verdictOutcome?: "fix" | "skip";
    /** verdict: how many findings were ticked when Fix was sent */
    fixed?: number;
}

export function recordKind(r: Pick<SentAnswer, "kind">): RecordKind {
    return r.kind ?? "answer";
}

const BUILDER_ANSWER_PREFIX = "brainstorm: builder answer:";

/** The answer a builder-answer record's line carries: a record's text is the whole line Arc sent (pairing matches the
 *  transcript), so the ✓ row strips its prefix. A text without the prefix comes back trimmed as it is. */
export function builderAnswerText(line: string): string {
    const text = line.trim();
    return text.startsWith(BUILDER_ANSWER_PREFIX) ? text.slice(BUILDER_ANSWER_PREFIX.length).trim() : text;
}

// every line Arc sends leaves a record (an action too, to be hidden), so the cap is well past the answers a brainstorm needs
export const MAX_ANSWERS_PER_AGENT = 200;
export const MAX_ANSWER_AGENTS = 40;

/** The agent's records with `record` last (newest last), at most MAX_ANSWERS_PER_AGENT: the oldest are dropped. */
export function addAnswer(list: readonly SentAnswer[], record: SentAnswer): SentAnswer[] {
    return [...list, record].slice(-MAX_ANSWERS_PER_AGENT);
}

/** agent id -> its records, oldest first */
export type SentByAgent = Record<string, SentAnswer[]>;

/** Keeps the agents whose newest record is newest: a closed agent's id would otherwise stay in storage for good. */
export function pruneAnswerAgents(map: SentByAgent, max = MAX_ANSWER_AGENTS): SentByAgent {
    const ids = Object.keys(map);
    if (ids.length <= max) {
        return map;
    }
    const newest = (id: string) => map[id][map[id].length - 1]?.sentAt ?? 0;
    const keep = ids.sort((a, b) => newest(b) - newest(a)).slice(0, max);
    return Object.fromEntries(keep.map((id) => [id, map[id]]));
}

function isSentAnswer(v: unknown): v is SentAnswer {
    if (v == null || typeof v !== "object") {
        return false;
    }
    const r = v as Record<string, unknown>;
    return (
        typeof r.topic === "string" &&
        typeof r.n === "number" &&
        Number.isFinite(r.n) &&
        typeof r.part === "string" &&
        typeof r.text === "string" &&
        r.text !== "" &&
        typeof r.sentAt === "number" &&
        Number.isFinite(r.sentAt) &&
        typeof r.seen === "number" &&
        Number.isInteger(r.seen) &&
        r.seen >= 0
    );
}

const RECORD_KINDS: ReadonlySet<string> = new Set<RecordKind>([
    "answer",
    "builder-answer",
    "design",
    "builder",
    "run",
    "action",
    "verdict",
]);

function wholeCount(v: unknown): number | undefined {
    return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : undefined;
}

/** The record as stored: the six fields every record has, and `kind` and the step fields when they are well-typed. A
 *  field that is not (a hand-edited value, a kind a newer version wrote) is dropped and the record kept: without a kind
 *  it reads as an answer, as every record did before kinds. */
function readRecord(r: SentAnswer): SentAnswer {
    const out: SentAnswer = { topic: r.topic, n: r.n, part: r.part, text: r.text, sentAt: r.sentAt, seen: r.seen };
    const raw = r as unknown as Record<string, unknown>;
    if (typeof raw.kind === "string" && RECORD_KINDS.has(raw.kind)) {
        out.kind = raw.kind as RecordKind;
    }
    for (const key of ["decisions", "questions", "calls", "fixed"] as const) {
        const count = wholeCount(raw[key]);
        if (count !== undefined) {
            out[key] = count;
        }
    }
    if (raw.outcome === "approved" || raw.outcome === "keep-talking") {
        out.outcome = raw.outcome;
    }
    if (typeof raw.runId === "string" && raw.runId !== "") {
        out.runId = raw.runId;
    }
    if (typeof raw.verdictKey === "string" && raw.verdictKey !== "") {
        out.verdictKey = raw.verdictKey;
    }
    if (raw.verdictOutcome === "fix" || raw.verdictOutcome === "skip") {
        out.verdictOutcome = raw.verdictOutcome;
    }
    if (raw.typed === true) {
        out.typed = true;
    }
    return out;
}

/** The stored map, with whatever a hand-edited or older value could hold dropped: the six record fields, and the kind,
 *  counts and `typed` flag of a record when they are well-typed. */
export function parseSentStore(raw: string | null | undefined): SentByAgent {
    if (!raw) {
        return {};
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return {};
    }
    if (parsed == null || typeof parsed !== "object" || Array.isArray(parsed)) {
        return {};
    }
    const out: SentByAgent = {};
    for (const [id, list] of Object.entries(parsed as Record<string, unknown>)) {
        // assigning out["__proto__"] would swap the map's prototype instead of adding an agent
        if (id === "__proto__" || !Array.isArray(list)) {
            continue;
        }
        const records = list.filter(isSentAnswer).map(readRecord);
        if (records.length > 0) {
            out[id] = records.slice(-MAX_ANSWERS_PER_AGENT);
        }
    }
    return pruneAnswerAgents(out);
}

/** What a paired message draws: the record's kind and the fields its row shows. */
export interface PairedAnswer extends Pick<
    SentAnswer,
    | "n"
    | "part"
    | "text"
    | "decisions"
    | "questions"
    | "calls"
    | "outcome"
    | "runId"
    | "typed"
    | "verdictKey"
    | "verdictOutcome"
    | "fixed"
> {
    kind: RecordKind;
}

// the fields a record carries, with a field it does not carry left off rather than set to undefined
function pairedOf(r: SentAnswer): PairedAnswer {
    const p: PairedAnswer = { n: r.n, part: r.part, text: r.text, kind: recordKind(r) };
    if (r.decisions !== undefined) {
        p.decisions = r.decisions;
    }
    if (r.questions !== undefined) {
        p.questions = r.questions;
    }
    if (r.calls !== undefined) {
        p.calls = r.calls;
    }
    if (r.outcome !== undefined) {
        p.outcome = r.outcome;
    }
    if (r.runId !== undefined) {
        p.runId = r.runId;
    }
    if (r.typed !== undefined) {
        p.typed = r.typed;
    }
    if (r.verdictKey !== undefined) {
        p.verdictKey = r.verdictKey;
    }
    if (r.verdictOutcome !== undefined) {
        p.verdictOutcome = r.verdictOutcome;
    }
    if (r.fixed !== undefined) {
        p.fixed = r.fixed;
    }
    return p;
}

/** The user messages that are lines Arc sent (answers to a brainstorm question, and the step lines), by message key. A
 *  record of `topic` takes the (`seen` + 1)-th message whose text equals its own (edge whitespace aside), so a message
 *  that matches an option label by chance before the send is never taken. Records go oldest first, and a message an
 *  earlier record took is skipped: two answers with the same text sent before the first reached the transcript (both
 *  `seen` 0) take one message each.
 *  `userMessages` are the agent's user messages in transcript order. */
export function pairAnswers(
    records: readonly SentAnswer[],
    userMessages: readonly { key: string; text: string }[],
    topic: string
): Map<string, PairedAnswer> {
    const paired = new Map<string, PairedAnswer>();
    const mine = records.filter((r) => r.topic === topic).sort((a, b) => a.sentAt - b.sentAt);
    for (const r of mine) {
        const want = r.text.trim();
        let skip = r.seen;
        for (const m of userMessages) {
            if (m.text.trim() !== want) {
                continue;
            }
            if (skip > 0) {
                skip--;
                continue;
            }
            if (paired.has(m.key)) {
                continue;
            }
            paired.set(m.key, pairedOf(r));
            break;
        }
    }
    return paired;
}

/** What the card draws for a question the brainstorm asks now. `waiting` is the user's turn; `weighing` is the judge at
 *  work on an approach question (no options yet); `static` is an agent that has exited (the card stays, without the
 *  amber dot, and still opens in Brainstorm). */
export interface QuestionCard {
    kind: "question";
    /** `working`: the question is answered (or the agent is writing with it still open) and the agent is on the next
     *  step; the card stays in its place, options off, until the next card takes it */
    state: "waiting" | "weighing" | "working" | "static";
    /** the line sent as its answer while it is `working`, as sent (attachments and all); null when none was sent here */
    sent: string | null;
    n: number;
    /** the part's title as the file defines it (its id when the file defines none); empty when the question names none */
    part: string;
    question: string;
    why: string | null;
    options: AnswerOption[];
    /** the index of the option the agent (or the judge, on a weighed question) recommends */
    pick: number | null;
    pickLabel: "Agent's pick" | "Judge's pick";
    read: string | null;
    multi: boolean;
    /** neither options nor a judge at work: the answer is typed in the box */
    openText: boolean;
    /** how many approaches the judge is weighing, while it weighs */
    weighing: number | null;
    /** how many boards the asked part has (the footer's Compare link) */
    boards: number;
    /** the asked part's boards, by file name, once the brainstorm names its canvas: a row of chips over the options when
     *  they do not map one to one (`optionBoards` null) */
    boardNames: string[];
    /** the asked part's boards when each one shows an option (as many boards as options, two or more: board i shows
     *  option i, railBoardHeads' rule): each option row then opens its own board over Chat. null otherwise. */
    optionBoards: string[] | null;
    /** some option carries pros and cons, which also stay there */
    reasons: boolean;
    /** the decisions that are yours so far, in the design's order: the card's `Decided N ›` fold */
    decided: Gist[];
}

/** One decision as a line of a fold: its title and the one line the design reads it as (`partGist`). */
export type Gist = { id: string; title: string; gist: string };

/** One decision that needs the user, as the Confirm card (and the check's review) draws a row: a guess, or a decision the
 *  agent changed since the user confirmed it. A changed one carries what changed, as the Brainstorm tab's review draws
 *  it: `diff`, the sentences that left (`removed`) and came in (`added`) between what the user confirmed and `body`, the
 *  cause `why`, and `said`, the answer the part came from. A guess has an empty `diff`. `isNew` is a decision the user
 *  has not seen yet. */
export type DecisionRowModel = {
    id: string;
    title: string;
    gist: string;
    view: "guess" | "changed";
    body: string;
    said?: PartAnswer;
    diff: ChangedSentence[];
    why?: string;
    isNew: boolean;
};

/** The design awaits review: the line and the one action `reviewHead` offers, a row per decision that needs the user,
 *  and the ones already yours (folded into `N yours ›`). `working` is the agent writing up a click (its buttons off). */
export type ConfirmCard = {
    kind: "confirm";
    state: "waiting" | "working" | "static";
    line: string;
    action: "confirm-all" | "check" | null;
    guesses: number;
    rows: DecisionRowModel[];
    yours: Gist[];
};

/** The builder question the card asks now: the first one the builder left unanswered, `n` of `total`. */
export type BuilderQuestionCard = {
    n: number;
    total: number;
    part: string;
    question: string;
    why: string | null;
    options: AnswerOption[];
    pick: number | null;
};

/** The builder check: a builder reading, the agent taking its questions in, a failed check, a question for the user, or
 *  the review once nothing is open (`rows` still need the user; `approveBlocker` says why Approve is off). A kickoff
 *  has no builder check: its card is the review with `kickoff` set, whose button hands the initiative off. */
export type CheckCard = {
    kind: "check";
    state: "waiting" | "working" | "static";
    stage: "reading" | "taking-in" | "failed" | "asking" | "review";
    pending: Extract<BuilderCheckView, { kind: "pending" }> | null;
    reason: string | null;
    question: BuilderQuestionCard | null;
    calls: string[];
    spec: string[];
    rows: DecisionRowModel[];
    /** the changed decisions still waiting on Keep or Put mine back: from two, the card offers Keep all, as the tab's
     *  review does, so a check that rewrote many decisions is not one agent turn each */
    keepAll: number;
    approveBlocker: string | null;
    /** set while the run queue holds the run Approve started (the blocker says Queued, Queued after …, or why it is
     *  blocked): not the user's turn, so the line stays plain */
    queued?: true;
    /** a kickoff's card only: the four rows Hand off gives the initiative, as the tab's approve bar lists them */
    kickoff?: { label: string; text: string }[];
};

/** A run the brainstorm started; the run itself is read from the run store when the card draws. */
export type RunCard = { kind: "run"; state: "waiting" | "static"; runId: string };

/** The design is kept for later in an initiative's chunk (Save for later): one row, in the place the Approve card had,
 *  that names the initiative (`oref`, `title`) and the chunk (`label`) and opens it. The agent was told to stop, so it
 *  waits on nobody; once the file is written again the card is back. */
export type SavedCard = { kind: "saved"; state: "waiting" | "static"; oref: string; title: string; label: string };

export type ChatCard = QuestionCard | ConfirmCard | CheckCard | RunCard | SavedCard;

/** What a run card (and its ✓ row) says of the run: its name, which kind of run it is (the card's head: an orchestrator
 *  run on the fast track says so), its stage (null while Arc does not know the run), and whether it is over: landed,
 *  complete or cancelled. */
export type RunCardView = {
    name: string;
    kind: "Orchestrator run" | "Orchestrator run · fast track" | "Quick run";
    stage: RunStageView | null;
    done: boolean;
};

const RUN_DONE_STAGES: ReadonlySet<string> = new Set(["landed", "complete", "cancelled"]);

export function runCardView(info: RunInfo | undefined): RunCardView {
    if (info == null) {
        return { name: "", kind: "Orchestrator run", stage: null, done: false };
    }
    const stage = runStage(info);
    return {
        name: info.title,
        // the dag's stored flag, never its task count: the engine sets it once, at submit
        kind:
            info.mode === "quick"
                ? "Quick run"
                : info.dag?.fasttrack
                  ? "Orchestrator run · fast track"
                  : "Orchestrator run",
        stage,
        done: RUN_DONE_STAGES.has(stage.key),
    };
}

/** The decisions that are yours, in the design's order (notes left out), each as its one line. */
export function yoursGists(file: BrainstormFile): Gist[] {
    return decisionParts(file)
        .filter((p) => p.state === "yours")
        .map((p) => ({ id: p.id, title: p.title, gist: partGist(file, p) }));
}

/** An answer of `topic` was already sent to the talk question `q`, and the file has not been written since. Only an
 *  `answer` record counts: a builder answer numbers the builder's questions from 1 again, and a step or an action line
 *  stores n 0. A file written after the record (`modifiedMs` later than its `sentAt`) that still asks `q` is the agent
 *  asking it again (a question typed back is no answer), so that record no longer hides it. With no file time to compare
 *  (`modifiedMs` null) a record hides the card for as long as the file asks `q`. */
function answeredBy(
    records: readonly SentAnswer[],
    topic: string,
    q: BrainstormQuestion,
    modifiedMs: number | null
): SentAnswer | null {
    let newest: SentAnswer | null = null;
    for (const r of records) {
        if (
            r.topic === topic &&
            recordKind(r) === "answer" &&
            r.n === q.n &&
            (modifiedMs == null || modifiedMs <= r.sentAt) &&
            (newest == null || r.sentAt >= newest.sentAt)
        ) {
            newest = r;
        }
    }
    return newest;
}

/** The card for the question `q` of `file`, whatever else the file is doing: the caller decides whether it shows. */
export function questionCard(file: BrainstormFile, q: BrainstormQuestion, exited: boolean): QuestionCard {
    const judging = judgeWait(file, false);
    const options = q.options ?? [];
    const weighing = judging ? (q.approaches?.length ?? 0) : null;
    const pick = options.findIndex((o) => o.pick === true);
    const part = q.part !== "" ? partTitle(file, q.part) : "";
    const asked = file.parts.find((p) => p.id === q.part);
    const boardNames = file.canvas != null ? (asked?.boards ?? []) : [];
    return {
        kind: "question",
        state: exited ? "static" : judging ? "weighing" : "waiting",
        sent: null,
        n: q.n,
        part,
        question: q.text,
        why: q.why ?? null,
        options,
        pick: pick >= 0 ? pick : null,
        pickLabel: judgeWork(q)?.judged ? "Judge's pick" : "Agent's pick",
        read: q.read ?? null,
        multi: q.multi === true,
        openText: options.length === 0 && !judging,
        weighing,
        boards: boardNames.length,
        boardNames,
        optionBoards: boardNames.length >= 2 && boardNames.length === options.length ? boardNames : null,
        reasons: options.some((o) => o.pros != null || o.cons != null),
        decided: yoursGists(file),
    };
}

/** What `brainstormCard` reads: the brainstorm as Arc shows it (`shownBrainstormFile`), the agent's send records, whether
 *  its process exited, the topic the records are matched against, the builder check as the pane reads it
 *  (`builderCheckView`), the kind of the line Arc sent that the agent has not taken yet (`BrainstormState.sent?.kind`),
 *  what the user has seen of the brainstorm, the run Approve is starting, when the brainstorm file was last written
 *  (`BrainstormState.modifiedMs`, null while Arc has no time for it), and the run queue as this brainstorm's Approve
 *  reads it (`queue`: absent, the queue holds nothing for it). */
export type CardInput = {
    file: BrainstormFile | null;
    records: readonly SentAnswer[];
    exited: boolean;
    topic: string;
    check: BuilderCheckView;
    sent: SentKind | null;
    seen: SeenMark | null;
    starting: StartingRunMark | null;
    modifiedMs: number | null;
    queue?: QueueInput;
    /** where the design is kept for later (`BrainstormState.saved`): with the shown file's own `saved` mark, the card is
     *  the saved row. Absent: the design is not saved. */
    saved?: SavedMark | null;
};

/** The run queue, for the card to find the entry its brainstorm's Approve queued: wavesrv's list, the run each started
 *  entry became, the brainstorm's own path, and what the entries' After ids look like now. */
export type QueueInput = {
    entries: readonly RunQueueEntry[];
    started: Readonly<Record<string, string>>;
    path: string;
    afterRuns?: QueueAfterRuns;
};

function queuedOf(input: CardInput): QueuedForBrainstorm | null {
    const q = input.queue;
    return q != null ? queuedForBrainstorm(q.entries, q.started, q.path, input.starting, q.afterRuns) : null;
}

// the text shownFile (brainstormmodel.ts) writes into the file while a `check` line is pending
const CHECK_READING_TEXT = "A builder is reading the design.";

function seenIds(f: BrainstormFile, seen: SeenMark | null): ReadonlySet<string> {
    return new Set(unseenSince(f, seen).parts);
}

// the builder questions are asked one at a time, in order: the first the builder left for the user without an answer
function openBuilderIndex(f: BrainstormFile): number {
    return f.check?.yours.findIndex((y) => y.a == null) ?? -1;
}

function builderQuestionCard(f: BrainstormFile): BuilderQuestionCard | null {
    const index = openBuilderIndex(f);
    if (f.check == null || index < 0) {
        return null;
    }
    const y = f.check.yours[index];
    const options = y.options ?? [];
    const pick = options.findIndex((o) => o.pick === true);
    return {
        n: index + 1,
        total: f.check.yours.length,
        part: y.part ? partTitle(f, y.part) : "",
        question: y.q,
        why: y.why ?? null,
        options,
        pick: pick >= 0 ? pick : null,
    };
}

function confirmCard(input: CardInput, f: BrainstormFile): ConfirmCard | null {
    // the agent still asking, or past the review into the builder check, is another card
    if (!f.done || f.question != null || f.check != null) {
        return null;
    }
    const head = reviewHead(f, input.check);
    const unseen = seenIds(f, input.seen);
    const rows: DecisionRowModel[] = [];
    for (const p of decisionParts(f)) {
        const view = partView(f, p);
        if (view === "guess" || view === "changed") {
            const said = partAnswer(f, p);
            rows.push({
                id: p.id,
                title: p.title,
                gist: partGist(f, p),
                view,
                body: p.body,
                ...(said != null ? { said } : {}),
                diff: view === "changed" ? changedSentences(p.was ?? "", p.body) : [],
                ...(p.why != null ? { why: p.why } : {}),
                isNew: unseen.has(p.id),
            });
        }
    }
    if (head.action == null && rows.length === 0) {
        return null;
    }
    // a click is being written up (a `check` line is the check card's): the card stays, its buttons off, instead of
    // vanishing until the agent writes the file again
    const writing = f.working != null && !input.exited;
    return {
        kind: "confirm",
        state: input.exited ? "static" : writing ? "working" : "waiting",
        line: writing ? f.working! : head.line,
        action: head.action,
        guesses: head.guesses,
        rows,
        yours: yoursGists(f),
    };
}

function checkCard(input: CardInput, f: BrainstormFile): CheckCard | null {
    const { check, sent } = input;
    let stage: CheckCard["stage"];
    let pending: CheckCard["pending"] = null;
    let reason: string | null = null;
    if (check.kind === "pending") {
        stage = check.stage;
        pending = check;
    } else if (check.kind === "failed" && f.check == null) {
        stage = "failed";
        reason = check.reason;
    } else if (sent === "check" && check.kind === "none") {
        // the line is sent and Arc has no record of the builder yet
        stage = "reading";
        pending = { kind: "pending", stage: "reading", text: CHECK_READING_TEXT };
    } else if (f.check != null) {
        stage = openBuilderIndex(f) >= 0 ? "asking" : "review";
    } else if (kickoffReady(f)) {
        // a kickoff skips the builder check: its review is Hand off, with the record it hands over
        stage = "review";
    } else {
        return null;
    }
    const unseen = seenIds(f, input.seen);
    const queued = queuedOf(input);
    const rows: DecisionRowModel[] = [];
    let keepAll = 0;
    if (f.check != null) {
        const review = checkReview(f);
        keepAll = review.pending;
        for (const r of [...review.changed, ...review.fresh]) {
            if (r.action === "keep-restore" || r.action === "confirm") {
                const changed = r.action === "keep-restore";
                rows.push({
                    id: r.id,
                    title: r.title,
                    gist: r.gist,
                    view: changed ? "changed" : "guess",
                    body: r.body,
                    ...(r.said != null ? { said: r.said } : {}),
                    diff: changed ? changedSentences(r.was ?? "", r.body) : [],
                    ...(r.cause !== "" ? { why: r.cause } : {}),
                    isNew: unseen.has(r.id),
                });
            }
        }
    }
    // a run under way from Approve (the launcher's start, or a queued entry that has started) is the card at work, not
    // the card waiting on the user
    const starting = f.starting === true || queued?.state === "started";
    const working = stage === "reading" || stage === "taking-in" || f.working != null || starting;
    return {
        kind: "check",
        state: input.exited ? "static" : working ? "working" : "waiting",
        stage,
        pending,
        reason,
        question: builderQuestionCard(f),
        calls: checkCalls(f).map((c) => c.text),
        spec: f.check?.answered ?? [],
        rows,
        keepAll,
        approveBlocker: approveBlocker(f, input.starting, queued),
        ...(queued != null && f.run == null ? { queued: true as const } : {}),
        ...(f.check == null && f.kickoff != null && kickoffReady(f) ? { kickoff: kickoffRows(f.kickoff) } : {}),
    };
}

/** The card the conversation ends with, or null. One card shows at a time, in this order: the run the brainstorm
 *  started; the talk question while it waits on the user; the builder check (pending, failed, its line just sent, or
 *  the file holding a check); Confirm the design (the agent is done, no check yet, and a decision to confirm or the
 *  check to start); and last the talk question again as `working` once it is answered (an `answer` record of `topic`, and
 *  the file not written since: `modifiedMs`) or the agent is writing with it still in the file, so the card holds its
 *  place until the next one takes it rather than leaving and coming back. A brainstorm with no question and nothing to
 *  confirm has none. An agent that exited turns every card static. Pass the file as Arc shows it
 *  (`shownBrainstormFile`). */
export function brainstormCard(input: CardInput): ChatCard | null {
    if (input.file == null) {
        return null;
    }
    const f = withStartingRun(input.file, input.starting);
    if (f.run != null) {
        return { kind: "run", state: input.exited ? "static" : "waiting", runId: f.run };
    }
    // a kickoff handed off is done with: its Hand off is spent, and its parts, guesses still, are nothing to confirm
    if (kickoffHandedOff(f)) {
        return null;
    }
    // a design kept for later is one row in the place the Approve card had, over a line still pending (the agent's turn
    // on the `saved` line): shownBrainstormFile marks the file once the chunk is read, and `saved` names it
    if (f.saved === true && input.saved != null) {
        return {
            kind: "saved",
            state: input.exited ? "static" : "waiting",
            oref: input.saved.oref,
            title: input.saved.title,
            label: input.saved.label,
        };
    }
    const q = f.question;
    const answer = q != null ? answeredBy(input.records, input.topic, q, input.modifiedMs) : null;
    const writing = f.working != null && !judgeWait(f, false);
    if (q != null && answer == null && !writing) {
        return questionCard(f, q, input.exited);
    }
    const next = checkCard(input, f) ?? confirmCard(input, f);
    if (next != null || q == null) {
        return next;
    }
    const card = questionCard(f, q, input.exited);
    return { ...card, state: input.exited ? "static" : "working", sent: answer?.text ?? null };
}

/** The one line Chat draws in place of `card` while the rail shows the agent's Brainstorm tab, or null where the card stays
 *  (docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md P7, decision 5). The line names the step and
 *  points to the tab: a question that waits, that the judge weighs, or that the agent is writing up, while the
 *  brainstorm is in the talk phase (`talk`, talkInRail). A talk question asked during the builder check is the center's,
 *  so it stays a card. A static card (the agent exited), the Confirm the design card, the check card and the run card
 *  are never a line: the Confirm card stays in Chat beside the tab's Review the design (changed 2026-12-15, decision 6). */
export function railPointerLine(card: ChatCard, talk: boolean): string | null {
    switch (card.kind) {
        case "question":
            return talk && card.state !== "static" ? `Question ${card.n} is open in the Brainstorm tab` : null;
        case "confirm":
        case "check":
        case "run":
        case "saved":
            return null;
    }
}

/** What the conversation shows at its end, given the card the brainstorm makes now (`next`) and the one it showed last
 *  (`shown`): `next` whenever there is one. With none, a question card shown last stays, as `working`, while the agent
 *  is at work (`agentWorking`): the agent wiping the question as it writes the next one must not take the card away
 *  for the moment between the two. An idle or exited agent with no card has none; so does a brainstorm that is gone
 *  (`fileGone`). */
export function holdCard(
    shown: ChatCard | null,
    next: ChatCard | null,
    agentWorking: boolean,
    fileGone: boolean
): ChatCard | null {
    if (next != null || fileGone || !agentWorking || shown?.kind !== "question") {
        return next;
    }
    return shown.state === "working" ? shown : { ...shown, state: "working" };
}

// the newest record of the design or builder step of `topic`: what the last `check` led to
function newestStep(records: readonly SentAnswer[], topic: string): SentAnswer | null {
    let newest: SentAnswer | null = null;
    for (const r of records) {
        const kind = recordKind(r);
        const step = kind === "design" || kind === "builder";
        if (r.topic === topic && step && (newest == null || r.sentAt >= newest.sentAt)) {
            newest = r;
        }
    }
    return newest;
}

/** The record to keep for the line `line` that Arc is sending as `action`, or null when the line is nothing the
 *  conversation folds or hides. `file` is the brainstorm as Arc shows it, `records` the agent's records so far, `seen`
 *  how many of the agent's user messages already held exactly `line` (the count is taken before the send).
 *
 *  - an answer is kept only with a talk question open, against its number and part, as it always was: typed with none
 *    open it is the user's own words (pushback, a question back) and stays a bubble. It carries no kind, and `typed`
 *    when the action says the words were typed (the Brainstorm tab's words field), which makes its ✓ row "You replied";
 *  - a builder answer is kept against the open builder question (none open: no record, the line stays a bubble);
 *  - `check` is the design step, with the decisions it held; one sent while the newest step of the topic is already the
 *    design (a retry after a failed check) is an action, so it draws no second row;
 *  - `approved` and `keep-talking` are the builder step, with the questions the builder left for the user and the calls
 *    the agent made, and what the person did; on a kickoff, which has no builder step, they are actions;
 *  - `run` is the run Arc told the agent about (wavesrv's own `run` line, for an entry that was queued, is paired with
 *    the record runqueuestore.ts writes when the entry starts);
 *  - every other line is an action, hidden, `queued` (the run waits in the queue) and `saved` (the design is kept for
 *    later: the card's own row says so) among them. */
export function sendRecord(
    action: BrainstormAction,
    file: BrainstormFile | null,
    records: readonly SentAnswer[],
    topic: string,
    line: string,
    seen: number,
    now: number
): SentAnswer | null {
    const base = { topic, n: 0, part: "", text: line, sentAt: now, seen };
    switch (action.kind) {
        case "answer": {
            const q = file?.question;
            if (file == null || q == null) {
                return null;
            }
            return {
                ...base,
                n: q.n,
                part: partTitle(file, q.part),
                ...(action.typed === true ? { typed: true } : {}),
            };
        }
        case "builder-answer": {
            const open = file != null ? builderQuestionCard(file) : null;
            return open == null ? null : { ...base, n: open.n, part: open.part, kind: "builder-answer" };
        }
        case "check": {
            const retry = newestStep(records, topic);
            if (retry != null && recordKind(retry) === "design") {
                return { ...base, kind: "action" };
            }
            return { ...base, kind: "design", decisions: file != null ? decisionParts(file).length : 0 };
        }
        case "approved":
        case "keep-talking":
            // a kickoff has no builder step: a row saying "Builder check" would name what never ran
            if (file?.kickoff != null) {
                return { ...base, kind: "action" };
            }
            return {
                ...base,
                kind: "builder",
                questions: file?.check?.yours.length ?? 0,
                calls: file?.check?.calls.length ?? 0,
                outcome: action.kind,
            };
        case "run":
            return { ...base, kind: "run", runId: action.runId };
        case "queued":
        case "saved":
        case "close":
        case "guess":
        case "skip":
        case "confirm":
        case "confirm-all":
        case "edit":
        case "keep":
        case "restore":
        case "keep-all":
        case "builder-decide":
            return { ...base, kind: "action" };
    }
}

/** The brainstorm topic whose sent lines the conversation pairs with their messages: the attached brainstorm's, else,
 *  once it was closed, the newest topic a record names (a verdict's excepted), so its answers keep drawing as ✓ rows and
 *  its action lines as nothing instead of turning back into raw `brainstorm: …` bubbles. */
export function answersTopic(attached: string, records: readonly SentAnswer[], verdictTopic: string): string {
    if (attached !== "") {
        return attached;
    }
    for (let i = records.length - 1; i >= 0; i--) {
        if (records[i].topic !== verdictTopic) {
            return records[i].topic;
        }
    }
    return "";
}

/** "Question 2 · Motion", or "Question 2" when the question names no part: the card's header and the ✓ row's start. */
export function questionHead(n: number, part: string): string {
    return part !== "" ? `Question ${n} · ${part}` : `Question ${n}`;
}

/** "Builder question 2 · Motion", or "Builder question 2" when the question names no part: the builder question card's
 *  header and its ✓ row's start. */
export function builderQuestionHead(n: number, part: string): string {
    return part !== "" ? `Builder question ${n} · ${part}` : `Builder question ${n}`;
}

/** The ✓ row of a confirmed design: "Design confirmed · 9 decisions". */
export function designDoneLine(decisions: number): string {
    return `Design confirmed · ${plural(decisions, "decision", "decisions")}`;
}

/** The ✓ row of a finished builder check: "Builder check · 2 questions, 3 calls", with " · kept talking" when the
 *  person went back to talking instead of approving. */
export function builderDoneLine(questions: number, calls: number, outcome?: BuilderOutcome): string {
    const counts = `${plural(questions, "question", "questions")}, ${plural(calls, "call", "calls")}`;
    return `Builder check · ${counts}${outcome === "keep-talking" ? " · kept talking" : ""}`;
}

/** The ✓ row of a run that is over: "Run · <name> · <stage label>", leaving out a part the view does not have. */
export function runDoneLine(v: RunCardView): string {
    return ["Run", v.name, v.stage?.label ?? ""].filter((s) => s !== "").join(" · ");
}

/** The line the card shows while the judge weighs a question. */
export function weighingLine(approaches: number): string {
    return `The judge is weighing ${plural(approaches, "approach", "approaches")}.`;
}

/** A board's chip label on the question card: its file name without the `.dc.html` / `.html` ending. */
export function boardChipLabel(name: string): string {
    return name.replace(/(\.dc)?\.html?$/i, "");
}

export const BOARD_PEEK_W = 320;
export const BOARD_PEEK_MAX_H = 240;

/** The hover peek of a Board chip: the board at `BOARD_PEEK_W` px wide in its own aspect, its height capped at
 *  `BOARD_PEEK_MAX_H` (a tall board shows its top); `scale` shrinks the board's page from its own `w` to that width. A
 *  board with no size falls back to 16:10. */
export function boardPeekBox(w: number, h: number): { width: number; height: number; scale: number } {
    const [bw, bh] = w > 0 && h > 0 ? [w, h] : [1440, 900];
    const scale = BOARD_PEEK_W / bw;
    return { width: BOARD_PEEK_W, height: Math.min(BOARD_PEEK_MAX_H, Math.round(bh * scale)), scale };
}

/** "Compare 2 boards in Brainstorm": the card's footer link, which opens the Brainstorm tab. */
export function compareLine(boards: number): string {
    return `Compare ${plural(boards, "board", "boards")} in Brainstorm`;
}

/** The message box's placeholder while the question waits. A question with options says they can be picked above
 *  (`A–C`); one with none, or one the judge is still weighing, is answered in words only. */
export function questionPlaceholder(q: QuestionCard): string {
    const own = `Answer question ${q.n} in your own words`;
    if (q.options.length === 0) {
        return own;
    }
    const last = optionLetter(q.options.length - 1);
    return q.options.length === 1 ? `${own}, or pick A above` : `${own}, or pick A–${last} above`;
}
