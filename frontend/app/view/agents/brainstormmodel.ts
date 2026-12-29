// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: everything the brainstorm pane, tree, popup, roster and approve flow derive from the agent's
// brainstorm.json. The agent writes the file; Arc only reads it and types one line back.

import type { NewRunPrefill } from "@/app/view/jarvis/newrun";
import { sameRepoPath } from "@/util/paths";
import type { AgentVM } from "./agentsviewmodel";
import { canvasDir, canvasProjectDir, join, type CanvasBoard } from "./canvasmodel";
import { shownLetter, type ProtoReport } from "./protomodel";
import type { RunShape } from "./runconfig";
import { entryAfter, isBlockedEntry } from "./runqueuemodel";

export const BRAINSTORM_POLL_MS = 3000;
export const BUILDER_PART = "builder";

const FILE_VERSION = 1;
const RUN_ID_CHARS = 8;
const PART_STATES = ["yours", "guess", "asked", "open"] as const;

export type PartState = (typeof PART_STATES)[number];
// a note is background the decisions stand on (recon, research, a trade-off write-up): nothing to confirm, so every
// count, gate and confirm leaves it out, whatever state it carries
export type BrainstormPart = {
    id: string;
    title: string;
    state: PartState;
    kind?: "note";
    from?: string;
    gist?: string;
    body: string;
    boards?: string[];
    // throwaway live pages, as paths under the canvas folder
    spikes?: string[];
    was?: string;
    why?: string;
};
// an answer the agent offers; pick marks the one it recommends, pros and cons are its reasons for and against
export type AnswerOption = { label: string; detail: string; pick?: boolean; pros?: string[]; cons?: string[] };
// what the agent lists for the judge on an approach question: facts only, no odds or pick
export type Approach = { name: string; description: string; facts: string[] };
// Arc's account of the judge's work: what it added and dropped, or why it failed and left the agent's options standing
export type JudgeRecord =
    | { kind: "weighed"; added: string[]; dropped: { name: string; reason: string }[] }
    | { kind: "failed"; reason: string };
// read is the one-line comparison of the options: the judge's on a weighed question, else the agent's. multi says
// the user may take more than one option together. slot is the id of the variant slot (data-dc-slot) of the part's one
// prototype board that the options are the variants of: option i is the slot's letter i. Left out when the options are
// a board each
export type BrainstormQuestion = {
    n: number;
    text: string;
    part: string;
    why?: string;
    read?: string;
    slot?: string;
    options?: AnswerOption[];
    multi?: true;
    approaches?: Approach[];
    judge?: JudgeRecord;
};
// picked is the option's index, or their indexes when the user took several, absent when the answer was typed in the
// user's own words. A superseded question was dropped after pushback, unanswered: part is the part it was asked for,
// which stays open
export type HistoryEntry = {
    kind: "question" | "recon";
    n?: number;
    q: string;
    // why the question was asked, kept so the rail can show it again
    why?: string;
    a: string;
    into: string[];
    options?: AnswerOption[];
    picked?: number | number[];
    part?: string;
    superseded?: true;
    judge?: JudgeRecord;
};
// a question the builder check left for the user. into is every decision its answer changed; label is the rail's
// short line for it, the full q when absent
export type BuilderQuestion = {
    q: string;
    label?: string;
    why?: string;
    a?: string;
    // "agent" when the user left the question to the agent (Let the agent decide): `a` is the agent's decision, and the
    // entry stays in the queue, so the count and the rail keep it
    by?: "agent";
    into?: string[];
    part?: string;
    options?: AnswerOption[];
};
export type BuilderCall = { text: string; part?: string };
export type BuilderCheck = { yours: BuilderQuestion[]; calls: BuilderCall[]; answered: string[]; touched?: string[] };
// an autonomous initiative's kickoff, written by its conductor: the record Hand off gives the initiative. landing is
// null until the landing question is answered
export type KickoffLanding = "branch" | "main";
export type Kickoff = {
    effort: string;
    done: string;
    notdoing: string;
    failedif: string;
    landing: KickoffLanding | null;
};
export type BrainstormFile = {
    v: 1;
    title: string;
    spec: string;
    canvas?: string;
    question: BrainstormQuestion | null;
    working: string | null;
    parts: BrainstormPart[];
    history: HistoryEntry[];
    done: boolean;
    check: BuilderCheck | null;
    run: string | null;
    // Arc's own, never in the file: the launcher is starting a run from this design and CreateRun has not returned its
    // id yet (withStartingRun), so the design waits on the start, not on the user
    starting?: true;
    // Arc's own, never in the file: the run queue holds a run approved from this design (withStartingRun), so the
    // design waits on the queue, not on the user; the agent records nothing until the run starts
    queued?: true;
    // Arc's own, never in the file: the kickoff's initiative is handed off (its conductor's handoffts). The conductor
    // writes nothing back after `brainstorm: approved`, so without it the file stays a done kickoff and Hand off stays
    // lit, refused by wavesrv as already handed off
    handedOff?: true;
    // Arc's own, never in the file: an open later chunk keeps this design (Save for later), saved after the file's last
    // write (saveddesign.ts savedForBrainstorm). The agent was told to stop, so the design waits on nobody; the file
    // writing again drops the mark and the card comes back
    saved?: true;
    // the agent's read of the build's size, written with the spec: "quick" when one worker builds it in one sitting
    runShape?: RunShape;
    compacted?: number;
    // present on an initiative's kickoff: the pane then offers Hand off in place of the builder check and the run
    kickoff?: Kickoff;
};
export type ParseResult = { ok: true; file: BrainstormFile } | { ok: false; error: string };

type Rec = Record<string, unknown>;

function isRecord(v: unknown): v is Rec {
    return v != null && typeof v === "object" && !Array.isArray(v);
}

function str(v: unknown): string | undefined {
    return typeof v === "string" ? v : undefined;
}

// a string with something in it: the agent writes "" where it means unset
function filled(v: unknown): string | undefined {
    const s = str(v);
    return s != null && s.trim() !== "" ? s : undefined;
}

function strings(v: unknown): string[] {
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : [];
}

function lines(v: unknown): string[] {
    return strings(v).filter((s) => s.trim() !== "");
}

// a path under the canvas folder, with / between its segments; anything that could leave the folder is dropped
function spikePaths(v: unknown): string[] {
    return strings(v)
        .map((s) =>
            s
                .trim()
                .replace(/\\/g, "/")
                .replace(/^(\.\/)+/, "")
        )
        .filter((s) => s !== "" && !s.startsWith("/") && !/^[a-z]:/i.test(s) && !s.split("/").includes(".."));
}

class FieldError extends Error {}

function parsePart(raw: unknown, i: number): BrainstormPart {
    if (!isRecord(raw) || typeof raw.id !== "string" || raw.id === "") {
        throw new FieldError(`parts[${i}] has no id`);
    }
    const id = raw.id;
    const note = raw.kind === "note";
    const known = PART_STATES.includes(raw.state as PartState);
    if (!note && !known) {
        throw new FieldError(`part "${id}" has an unknown state "${String(raw.state)}"`);
    }
    const boards = strings(raw.boards);
    const spikes = spikePaths(raw.spikes);
    return {
        id,
        title: str(raw.title) ?? id,
        state: known ? (raw.state as PartState) : "yours",
        ...(note ? { kind: "note" as const } : {}),
        body: str(raw.body) ?? "",
        ...(str(raw.from) != null ? { from: str(raw.from) } : {}),
        ...(str(raw.gist) ? { gist: str(raw.gist) } : {}),
        ...(boards.length > 0 ? { boards } : {}),
        ...(spikes.length > 0 ? { spikes } : {}),
        ...(str(raw.was) != null ? { was: str(raw.was) } : {}),
        ...(str(raw.why) != null ? { why: str(raw.why) } : {}),
    };
}

// an option with no label is dropped, not an error: the question still reads with the rest and the answer box
function parseOptions(raw: unknown): AnswerOption[] {
    return (Array.isArray(raw) ? raw : [])
        .filter((o): o is Rec => isRecord(o) && typeof o.label === "string" && o.label.trim() !== "")
        .map((o) => {
            const pros = lines(o.pros);
            const cons = lines(o.cons);
            return {
                label: o.label as string,
                detail: str(o.detail) ?? "",
                ...(o.pick === true ? { pick: true } : {}),
                ...(pros.length > 0 ? { pros } : {}),
                ...(cons.length > 0 ? { cons } : {}),
            };
        });
}

// an approach with no name is dropped, as the server leaves it out of the five it counts
function parseApproaches(raw: unknown): Approach[] {
    return (Array.isArray(raw) ? raw : [])
        .filter((a): a is Rec => isRecord(a) && typeof a.name === "string" && a.name.trim() !== "")
        .map((a) => ({ name: a.name as string, description: str(a.description) ?? "", facts: lines(a.facts) }));
}

// a judge of any other shape is no record, so the question draws as the agent wrote it. dropped may be absent: a
// judge that dropped nothing can leave it out
function parseJudge(raw: unknown): JudgeRecord | null {
    if (!isRecord(raw)) {
        return null;
    }
    if (typeof raw.failed === "string" && raw.failed.trim() !== "") {
        return { kind: "failed", reason: raw.failed };
    }
    if (!Array.isArray(raw.added) || (raw.dropped != null && !Array.isArray(raw.dropped))) {
        return null;
    }
    const dropped = (Array.isArray(raw.dropped) ? raw.dropped : [])
        .filter((d): d is Rec => isRecord(d) && typeof d.name === "string" && d.name.trim() !== "")
        .map((d) => ({ name: d.name as string, reason: str(d.reason) ?? "" }));
    return { kind: "weighed", added: lines(raw.added), dropped };
}

function parseQuestion(raw: unknown): BrainstormQuestion | null {
    if (raw == null) {
        return null;
    }
    if (!isRecord(raw) || typeof raw.n !== "number" || typeof raw.text !== "string") {
        throw new FieldError("question needs a numeric n and a text");
    }
    const options = parseOptions(raw.options);
    const approaches = parseApproaches(raw.approaches);
    const judge = parseJudge(raw.judge);
    return {
        n: raw.n,
        text: raw.text,
        part: str(raw.part) ?? "",
        ...(str(raw.why) ? { why: str(raw.why) } : {}),
        ...(str(raw.read) ? { read: str(raw.read) } : {}),
        // a slot id is matched against the board's own ids as written, so it is kept as is; an empty one names nothing
        ...(str(raw.slot) ? { slot: str(raw.slot) } : {}),
        ...(options.length > 0 ? { options } : {}),
        ...(raw.multi === true ? { multi: true as const } : {}),
        ...(approaches.length > 0 ? { approaches } : {}),
        ...(judge != null ? { judge } : {}),
    };
}

// an index past the options it names reads as an answer in the user's own words; a list keeps the indexes that name
// one, once each, and one left reads as a single pick
function parsePicked(raw: unknown, n: number): number | number[] | undefined {
    const ok = (i: unknown): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < n;
    if (!Array.isArray(raw)) {
        return ok(raw) ? raw : undefined;
    }
    const list = [...new Set(raw.filter(ok))];
    return list.length === 0 ? undefined : list.length === 1 ? list[0] : list;
}

// the indexes of the options the user picked, none for an answer in their own words
export function pickedIndexes(h: Pick<HistoryEntry, "picked">): number[] {
    return h.picked == null ? [] : Array.isArray(h.picked) ? h.picked : [h.picked];
}

function parseHistory(raw: unknown): HistoryEntry[] {
    if (!Array.isArray(raw)) {
        return [];
    }
    return raw.filter(isRecord).map((h) => {
        const options = parseOptions(h.options);
        const picked = parsePicked(h.picked, options.length);
        const recon = h.kind === "recon";
        const judge = parseJudge(h.judge);
        return {
            kind: recon ? "recon" : "question",
            ...(typeof h.n === "number" ? { n: h.n } : {}),
            q: str(h.q) ?? "",
            ...(str(h.why) ? { why: str(h.why) } : {}),
            a: str(h.a) ?? "",
            into: strings(h.into),
            ...(options.length > 0 ? { options } : {}),
            ...(picked != null ? { picked } : {}),
            ...(str(h.part) ? { part: str(h.part) } : {}),
            ...(!recon && h.superseded === true ? { superseded: true as const } : {}),
            ...(judge != null ? { judge } : {}),
        };
    });
}

function parseCheck(raw: unknown): BuilderCheck | null {
    if (raw == null) {
        return null;
    }
    if (!isRecord(raw)) {
        throw new FieldError("check must be an object");
    }
    const yours = (Array.isArray(raw.yours) ? raw.yours : []).filter(isRecord).map((y): BuilderQuestion => {
        // a file written before into became a list names its one part as a string
        const into = lines(typeof y.into === "string" ? [y.into] : y.into);
        const options = parseOptions(y.options);
        return {
            // an agent that wrote the question as a call's `text` still gets it shown, not an empty title
            q: str(y.q) || str(y.text) || "",
            ...(str(y.label) ? { label: str(y.label) } : {}),
            ...(str(y.why) != null ? { why: str(y.why) } : {}),
            ...(str(y.a) != null ? { a: str(y.a) } : {}),
            ...(y.by === "agent" ? { by: "agent" as const } : {}),
            ...(into.length > 0 ? { into } : {}),
            ...(str(y.part) ? { part: str(y.part) } : {}),
            ...(options.length > 0 ? { options } : {}),
        };
    });
    const calls: BuilderCall[] = [];
    for (const c of Array.isArray(raw.calls) ? raw.calls : []) {
        if (typeof c === "string") {
            calls.push({ text: c });
        } else if (isRecord(c) && typeof c.text === "string") {
            calls.push({ text: c.text, ...(str(c.part) != null ? { part: str(c.part) } : {}) });
        }
    }
    return {
        yours,
        calls,
        answered: strings(raw.answered),
        ...(Array.isArray(raw.touched) ? { touched: strings(raw.touched) } : {}),
    };
}

const LANDINGS: readonly KickoffLanding[] = ["branch", "main"];

// without an effort there is no initiative to hand off to; any landing but the two reads as not yet answered. Go's
// brainstormcheck.ApproveBlocker refuses the same files (pkg/brainstormcheck/approve.go parseApproveKickoff)
function parseKickoff(raw: unknown): Kickoff | undefined {
    if (raw == null) {
        return undefined;
    }
    if (!isRecord(raw)) {
        throw new FieldError("kickoff must be an object");
    }
    const effort = filled(raw.effort);
    if (effort == null) {
        throw new FieldError("kickoff has no effort");
    }
    return {
        effort,
        done: str(raw.done) ?? "",
        notdoing: str(raw.notdoing) ?? "",
        failedif: str(raw.failedif) ?? "",
        landing: LANDINGS.includes(raw.landing as KickoffLanding) ? (raw.landing as KickoffLanding) : null,
    };
}

function buildFile(j: Rec): BrainstormFile {
    if (j.v !== FILE_VERSION) {
        throw new FieldError(
            `unsupported brainstorm.json version ${String(j.v)}; this Arc reads version ${FILE_VERSION}`
        );
    }
    if (typeof j.title !== "string") {
        throw new FieldError("brainstorm.json has no title");
    }
    if (!Array.isArray(j.parts)) {
        throw new FieldError("brainstorm.json has no parts array");
    }
    const parts = j.parts.map(parsePart);
    const seen = new Set<string>();
    for (const p of parts) {
        if (seen.has(p.id)) {
            throw new FieldError(`duplicate part id "${p.id}"`);
        }
        seen.add(p.id);
    }
    const file: BrainstormFile = {
        v: FILE_VERSION,
        title: j.title,
        spec: str(j.spec) ?? "",
        ...(str(j.canvas) ? { canvas: str(j.canvas) } : {}),
        question: parseQuestion(j.question),
        working: str(j.working) ?? null,
        parts,
        history: parseHistory(j.history),
        done: j.done === true,
        check: parseCheck(j.check),
        run: str(j.run) ?? null,
        ...(j.runShape === "quick" || j.runShape === "orchestrator" ? { runShape: j.runShape } : {}),
        ...(typeof j.compacted === "number" ? { compacted: j.compacted } : {}),
    };
    // read last, as Go's parse does, so a file with two defects names the same one on both sides
    const kickoff = parseKickoff(j.kickoff);
    return kickoff != null ? { ...file, kickoff } : file;
}

export function parseBrainstorm(text: string): ParseResult {
    let json: unknown;
    try {
        json = JSON.parse(text);
    } catch (e) {
        return { ok: false, error: `brainstorm.json is not valid JSON: ${(e as Error).message}` };
    }
    if (!isRecord(json)) {
        return { ok: false, error: "brainstorm.json is not a JSON object" };
    }
    try {
        return { ok: true, file: buildFile(json) };
    } catch (e) {
        if (e instanceof FieldError) {
            return { ok: false, error: e.message };
        }
        throw e;
    }
}

export function brainstormsDir(cwd: string): string {
    return join(cwd, ".superpowers", "brainstorm");
}

export function brainstormFilePath(cwd: string, topic: string): string {
    return join(brainstormsDir(cwd), topic, "brainstorm.json");
}

const BRAINSTORM_PATH = /^(.+?)[\\/]\.superpowers[\\/]brainstorm[\\/]([^\\/]+)[\\/]brainstorm\.json$/i;

export function parseBrainstormPath(path: string): { cwd: string; topic: string } | null {
    const m = BRAINSTORM_PATH.exec(path);
    return m ? { cwd: m[1], topic: m[2] } : null;
}

export function isNote(p: BrainstormPart): boolean {
    return p.kind === "note";
}

export function brainstormCounts(f: BrainstormFile): { yours: number; guesses: number; open: number } {
    const n = (...states: PartState[]) => decisionParts(f).filter((p) => states.includes(p.state)).length;
    return { yours: n("yours"), guesses: n("guess"), open: n("asked", "open") };
}

// a question still open (one about no part can come after done) waits for its answer first. A kickoff is never checked:
// the builder check judges a design a run builds, not an initiative's intent
export function canCheck(f: BrainstormFile): boolean {
    const parts = decisionParts(f);
    return (
        f.kickoff == null && f.done && f.question == null && parts.length > 0 && parts.every((p) => p.state === "yours")
    );
}

// a done kickoff goes straight to its approve bar, whose Hand off stands in for the builder check and the run; one
// handed off has nothing left to hand off
export function kickoffReady(f: BrainstormFile): boolean {
    return f.kickoff != null && f.done && f.question == null && f.run == null && f.handedOff !== true;
}

// a kickoff its initiative has taken: the conductor drives from the record, and the file waits on no one
export function kickoffHandedOff(f: BrainstormFile): boolean {
    return f.kickoff != null && f.handedOff === true;
}

const LANDING_ROW: Record<KickoffLanding, string> = {
    branch: "The initiative branch, merged once at the end.",
    main: "Main, each chunk as it lands.",
};
const LANDING_LINE: Record<KickoffLanding, string> = {
    branch: "lands on the initiative branch",
    main: "lands on main",
};
const NO_LANDING = "not chosen yet";

// the four lines over the kickoff's approve bar
export function kickoffRows(k: Kickoff): { label: string; text: string }[] {
    return [
        { label: "Done when", text: k.done },
        { label: "Not doing", text: k.notdoing },
        { label: "Failed if", text: k.failedif },
        { label: "Lands on", text: k.landing != null ? LANDING_ROW[k.landing] : capitalize(NO_LANDING) },
    ];
}

// the approve bar's line: the project, who takes it over, and where the work lands
export function kickoffLine(project: string, landing: KickoffLanding | null): string {
    return `${project} · conductor · ${landing != null ? LANDING_LINE[landing] : `landing ${NO_LANDING}`}`;
}

// what Hand off gives the initiative; Hand off is off while the landing is null (approveBlocker), so "" is never sent
export function handoffData(k: Kickoff): CommandEffortHandoffData {
    return {
        effortoid: k.effort,
        done: k.done,
        notdoing: k.notdoing,
        failedif: k.failedif,
        landing: k.landing ?? "",
    };
}

// a line Arc sent, which the agent has not answered yet: modifiedMs is the file's when it was sent. An answer closes
// the question, a check hands the design to a builder (its send time outlives the line, sentCheckAt), any other line
// is a change
// a `saved` line is the agent told to stop: it takes nothing in, so it never reads as the agent writing (shownFile)
export type SentKind = "answer" | "check" | "line" | "saved";
export type SentLine = { at: number; modifiedMs: number | null; kind: SentKind };

export function sentKind(a: BrainstormAction): SentKind {
    return a.kind === "answer" || a.kind === "check" || a.kind === "saved" ? a.kind : "line";
}

const PENDING_ANSWER = "Writing up your answer.";
const PENDING_CHECK = "A builder is reading the design.";
const PENDING_LINE = "Taking in your change.";

// the agent has taken a line delivered at `at` once its turn ends after it, or its file changed while it is not at
// work. A write mid-turn settles nothing: a line sent before that turn ends would join it, not start the next
function lineTaken(at: number, written: boolean, agent: Pick<AgentVM, "state" | "idleSince"> | undefined): boolean {
    const turnEnded = agent?.state === "idle" && agent.idleSince != null && agent.idleSince > at;
    return turnEnded || (written && agent?.state !== "working");
}

export function settleSent(
    sent: SentLine | null,
    modifiedMs: number | null,
    agent: Pick<AgentVM, "state" | "idleSince"> | undefined
): SentLine | null {
    if (sent == null) {
        return null;
    }
    return lineTaken(sent.at, modifiedMs !== sent.modifiedMs, agent) ? null : sent;
}

// Arc's record of the builder check, from the agent's tab meta (brainstorm:check*); only the server writes it
export type BuilderCheckRecord = {
    state: "reading" | "answered" | "failed" | "stopped";
    ts: number;
    runId?: string;
    reason?: string;
};

// a pending check is the builder reading, then the agent taking in the builder's questions
export type BuilderCheckView =
    | { kind: "none" }
    | { kind: "pending"; stage: "reading" | "taking-in"; text: string }
    | { kind: "failed"; reason: string };

const CHECK_TAKING_IN = "Taking in the builder's questions.";
const CHECK_NOT_STARTED = "The agent ended its turn without starting the builder check.";

// the send time of the last `brainstorm: check`, kept once the agent has taken it (settled), until a record newer
// than it says the check started, or the agent asks or changes a decision instead: the check is set aside then, not
// failed, and is offered anew once the design is the user's again
export function nextSentCheckAt(
    prev: number | null,
    sent: SentLine | null,
    settled: SentLine | null,
    record: BuilderCheckRecord | undefined,
    f: BrainstormFile | null
): number | null {
    if (f != null && !canCheck(f)) {
        return null;
    }
    const at = sent?.kind === "check" && settled == null ? sent.at : prev;
    return at != null && record != null && record.ts >= at ? null : at;
}

// the builder check as the pane shows it. Once the agent takes the delivered questions the record is inert and the
// file's check drives the view; a failure shows only while the file has no check, and while the design could be checked
// again: its Try again would otherwise hand a builder decisions the user has yet to confirm, keep or restore
export function builderCheckView(
    record: BuilderCheckRecord | undefined,
    sentCheckAt: number | null,
    f: BrainstormFile | null,
    modifiedMs: number | null,
    agent: Pick<AgentVM, "state" | "idleSince"> | undefined
): BuilderCheckView {
    const unchecked = f == null || (f.check == null && canCheck(f));
    if (sentCheckAt != null && (record == null || record.ts < sentCheckAt)) {
        return unchecked ? { kind: "failed", reason: CHECK_NOT_STARTED } : { kind: "none" };
    }
    if (record?.state === "reading") {
        return { kind: "pending", stage: "reading", text: PENDING_CHECK };
    }
    if (record?.state === "answered") {
        const taken = lineTaken(record.ts, modifiedMs != null && modifiedMs > record.ts, agent);
        return taken ? { kind: "none" } : { kind: "pending", stage: "taking-in", text: CHECK_TAKING_IN };
    }
    if (record?.state === "failed" && unchecked) {
        return { kind: "failed", reason: record.reason ?? "" };
    }
    return { kind: "none" };
}

// an answer typed in the terminal never passes through Arc: a turn that started after the file last asked is one,
// pending like a sent answer until that turn ends. A turn that wrote the question itself started before the write
export function terminalAnswer(
    f: BrainstormFile,
    modifiedMs: number | null,
    agent: Pick<AgentVM, "state"> | undefined,
    turnStartMs: number | undefined
): SentLine | null {
    if (f.question == null || agent?.state !== "working" || modifiedMs == null || turnStartMs == null) {
        return null;
    }
    return turnStartMs > modifiedMs ? { at: turnStartMs, modifiedMs, kind: "answer" } : null;
}

// the file as Arc shows it: the agent writes once per turn, so while a sent line is pending Arc says the agent is
// writing, as a `working` the file sets itself would
// A line sent during the judge's wait reads as it does with no `working` at all: the judge's own `working` would
// otherwise hide that Arc sent it.
export function shownFile(f: BrainstormFile, sent: SentLine | null): BrainstormFile {
    if (sent == null || sent.kind === "saved" || (f.working != null && !judgeWait(f, false))) {
        return f;
    }
    if (sent.kind === "answer") {
        return { ...f, working: PENDING_ANSWER, question: null };
    }
    return { ...f, working: sent.kind === "check" ? PENDING_CHECK : PENDING_LINE };
}

/** Pure: whether the file sits in the gap after an answer, before the agent writes `working` or the next question
 *  (docs/superpowers/specs/2026-12-17-decided-in-rail-design.md, chunk 10): it has asked before, asks nothing now and
 *  writes nothing, and the design is not done, checked, run or handed to a kickoff. Read with the agent at work
 *  (BrainstormState.gap), the gap is still the talk phase: shownBrainstormFile reads it as the agent writing up the
 *  answer, so the rail keeps its switch and Chat its line instead of falling back to the timeline and a held card. An
 *  answer typed in the terminal opens it: terminalAnswer holds only while the question is in the file. */
export function inTalkGap(f: BrainstormFile): boolean {
    return (
        f.question == null &&
        f.working == null &&
        !f.done &&
        f.check == null &&
        f.run == null &&
        f.kickoff == null &&
        f.history.some((h) => h.kind === "question")
    );
}

/** Pure: the gap's file as the views draw it, the agent writing up the answer. */
export function gapFile(f: BrainstormFile): BrainstormFile {
    return { ...f, working: PENDING_ANSWER };
}

// why a line is not sent, for the file as Arc shows it: a check while the agent is at work, one already underway
// included, would start a second builder
export function sendBlocker(a: BrainstormAction, shown: BrainstormFile | null): string | null {
    return a.kind === "check" && shown?.working != null
        ? "The agent is still working; check with a builder once it is done"
        : null;
}

export function isAsking(f: BrainstormFile): boolean {
    return f.question != null && f.working == null;
}

// the decisions Confirm the design waits on: guesses to confirm and changed ones to keep or restore
function toReview(f: BrainstormFile): number {
    return decisionParts(f).filter((p) => {
        const v = partView(f, p);
        return v === "guess" || v === "changed";
    }).length;
}

// the design waits on the user's review, not on a question: no question open, nothing being written, no builder check
// or run yet, and a decision still the agent's guess or changed since the user confirmed it
export function awaitsReview(f: BrainstormFile): boolean {
    return f.question == null && f.working == null && f.check == null && f.run == null && toReview(f) > 0;
}

// the builder check waits on the user: its results are in the file, nothing is being written (a pending check shows as
// working, shownBrainstormFile) and no run has started, so a builder question is open or the review waits on Approve,
// as the Chat check card's "Waiting on you" (chatbrainstorm.ts checkCard)
export function checkWaits(f: BrainstormFile): boolean {
    return f.check != null && f.working == null && f.run == null;
}

// the file waits on the user: a question to answer, guesses to confirm, or the builder check's questions and review.
// A run being started or queued from it does not: the user approved, and the start is what it waits on. Nor does a
// kickoff handed off: its parts may still read as guesses, but the conductor asks nothing more of them. Nor a design
// saved for later: the user chose to leave it, and the agent stopped
export function waitsOnUser(f: BrainstormFile): boolean {
    return (
        f.starting !== true &&
        f.queued !== true &&
        f.saved !== true &&
        !kickoffHandedOff(f) &&
        (isAsking(f) || awaitsReview(f) || checkWaits(f))
    );
}

const NO_CHECK: BuilderCheckView = { kind: "none" };

// `check` is the builder check as the pane shows it: while it is pending the design's edits are locked (editLock), keep
// and restore among them, so only a question the agent opened meanwhile is the user's to act on. Once the file holds the
// builder's results they wait on the user, whatever the record says
export function asksUser(
    f: BrainstormFile | null,
    agent: Pick<AgentVM, "state" | "atPrompt">,
    check: BuilderCheckView = NO_CHECK
): boolean {
    const locked = check.kind === "pending" && f?.question == null && f?.check == null;
    if (f == null || !waitsOnUser(f) || locked) {
        return false;
    }
    return agent.state === "idle" || agent.atPrompt === true;
}

// the file knows a question the agent's own status does not: its turn ended on a prose question
export function withBrainstorm(
    agent: AgentVM,
    f: BrainstormFile | null,
    now: number,
    check: BuilderCheckView = NO_CHECK
): AgentVM {
    if (!asksUser(f, agent, check)) {
        return agent;
    }
    return {
        ...agent,
        state: "asking",
        askFromFile: true,
        activeMs: undefined,
        blockedMs: agent.idleSince != null ? Math.max(0, now - agent.idleSince) : agent.blockedMs,
    };
}

export type TreeLine = { text: string; runId?: string };

// whether treeLine's words are the ask itself ("asking question 3", "confirm 2 decisions"), so the row's own "asking"
// note would say it twice; a brainstorm with a run names the run instead
export function treeLineAsks(f: BrainstormFile, asking: boolean): boolean {
    return asking && f.run == null;
}

/** Pure: the quick button a brainstorm's sidebar row offers beside its line (brainstormrowline.tsx), as a permission
 *  prompt's row offers Allow and Deny: `approve` once the builder check is answered and reviewed, `handoff` for a
 *  kickoff ready to hand off (no builder check), each only while Approve is on (approveBlocker). Null for anything
 *  else the brainstorm waits on (a question, a builder question, decisions to confirm), the agent writing, and a run
 *  starting, queued or started. `waiting`: the row's agent asks and the file waits on the user, as its tree line reads. */
export function rowApproveAction(
    f: BrainstormFile,
    waiting: boolean,
    starting: StartingRunMark | null = null,
    queued: QueuedForBrainstorm | null = null
): "approve" | "handoff" | null {
    if (!waiting || f.run != null || f.starting === true || f.queued === true || f.question != null) {
        return null;
    }
    const reviewed = f.check != null ? f.check.yours.every((y) => y.a != null) : kickoffReady(f);
    if (!reviewed || approveBlocker(f, starting, queued) != null) {
        return null;
    }
    return f.check == null ? "handoff" : "approve";
}

/** Pure: whether a brainstorm's sidebar row offers Check with a builder (brainstormrowline.tsx): when the Brainstorm
 *  tab's head does (reviewHead: every decision yours, nothing asked, no check under way or in the file, whose own
 *  view takes the head's place) and the agent's turn is over,
 *  as Approve waits for it. Not gated on the row's `waiting`: a design ready to check does not wait on the user by
 *  waitsOnUser, so its agent is not asking. Not while the agent writes (sendBlocker would refuse the line) nor once a
 *  run is starting, queued or started. */
export function rowCheckOffered(
    f: BrainstormFile,
    check: BuilderCheckView,
    agent: Pick<AgentVM, "state" | "atPrompt">
): boolean {
    return (
        reviewHead(f, check).action === "check" &&
        f.check == null &&
        f.working == null &&
        f.run == null &&
        f.starting !== true &&
        f.queued !== true &&
        (agent.state !== "working" || agent.atPrompt === true)
    );
}

// the sidebar line of a design kept in an initiative (Save for later)
export const SAVED_LINE = "saved for later";

// runText is what Arc knows of the brainstorm's run, `check` the builder check as the pane shows it
export function treeLine(
    f: BrainstormFile,
    asking: boolean,
    runText?: string,
    check: BuilderCheckView = NO_CHECK
): TreeLine {
    if (f.run != null) {
        return { text: runText ?? `run ${f.run.slice(0, RUN_ID_CHARS)}`, runId: f.run };
    }
    if (f.starting === true) {
        return { text: "starting run" };
    }
    if (f.queued === true) {
        return { text: "run queued" };
    }
    if (f.saved === true) {
        return { text: SAVED_LINE };
    }
    if (asking && f.question == null && awaitsReview(f)) {
        return { text: `confirm ${plural(toReview(f), "decision", "decisions")}` };
    }
    // the builder check waits on its questions or on the review, never on a talk question
    if (asking && f.question == null && f.check != null) {
        const unanswered = f.check.yours.filter((y) => y.a == null).length;
        return {
            text:
                unanswered > 0
                    ? `answer ${plural(unanswered, "builder question", "builder questions")}`
                    : "review builder check",
        };
    }
    if (asking) {
        return { text: `asking question ${f.question?.n ?? ""}`.trim() };
    }
    if (f.check != null || (check.kind === "pending" && f.question == null)) {
        return { text: "builder check" };
    }
    if (judgeWait(f, false)) {
        return { text: `judge weighing question ${f.question!.n}` };
    }
    // only a closed question means the agent is writing up an answer; a kept one is a change being taken in
    if (f.working != null) {
        return { text: f.question == null ? "writing up your answer" : "working" };
    }
    return { text: "in progress" };
}

export type BrainstormAction =
    | { kind: "answer"; text: string; typed?: true }
    | { kind: "guess" }
    | { kind: "skip" }
    | { kind: "confirm"; part: string }
    | { kind: "confirm-all" }
    | { kind: "edit"; part: string; text: string }
    | { kind: "keep"; part: string }
    | { kind: "restore"; part: string }
    | { kind: "keep-all" }
    | { kind: "check" }
    | { kind: "builder-answer"; text: string }
    | { kind: "builder-decide" }
    | { kind: "approved" }
    | { kind: "keep-talking" }
    // Save for later: the design is kept in `initiative` (its title) and not built now. The agent writes nothing, starts
    // nothing and stops; Arc reads that the design is saved from the initiative's chunk, not from the file
    | { kind: "saved"; initiative: string }
    | { kind: "run"; runId: string }
    // Approve queued the run instead of starting it (After run… or Queue in the launcher): the agent records nothing and
    // waits for the `run` line wavesrv sends when the entry starts
    | { kind: "queued"; entryId: string }
    // the user closed the brainstorm from the agent's header: the pane is gone, the talk goes on in the terminal
    | { kind: "close" };

// a typed line is one line: every run of whitespace, newlines included, becomes one space
function oneLine(text: string): string {
    return text.replace(/\s+/g, " ").trim();
}

export function brainstormLine(a: BrainstormAction): string | null {
    switch (a.kind) {
        case "answer":
            return oneLine(a.text) || null;
        case "edit": {
            const t = oneLine(a.text);
            return t ? `brainstorm: edit ${a.part}: ${t}` : null;
        }
        case "builder-answer": {
            const t = oneLine(a.text);
            return t ? `brainstorm: builder answer: ${t}` : null;
        }
        case "guess":
            return "brainstorm: guess";
        case "skip":
            return "brainstorm: skip questions";
        case "confirm":
            return `brainstorm: confirm ${a.part}`;
        case "confirm-all":
            return "brainstorm: confirm every guess";
        case "keep":
            return `brainstorm: keep ${a.part}`;
        case "restore":
            return `brainstorm: restore ${a.part}`;
        case "keep-all":
            return "brainstorm: keep every change";
        case "builder-decide":
            return "brainstorm: builder decide";
        case "check":
            return "brainstorm: check";
        case "approved":
            return "brainstorm: approved";
        case "keep-talking":
            return "brainstorm: keep talking";
        case "saved":
            // one line with words after `saved `: the unread count's notice rule needs them (unreadturns.ts)
            return `brainstorm: saved ${oneLine(a.initiative) || "its initiative"}`;
        case "run":
            return `brainstorm: run ${a.runId}`;
        case "queued":
            return `brainstorm: queued ${a.entryId}`;
        case "close":
            return "brainstorm: close";
    }
}

// a part id the file names but does not define shows as the raw id
export function partTitle(f: BrainstormFile, id: string): string {
    return f.parts.find((p) => p.id === id)?.title ?? id;
}

// a part's mockups draw once the brainstorm names its canvas and the canvas is served (base)
export function partBoards(f: BrainstormFile, p: BrainstormPart | undefined, base: string | null): string[] | null {
    return p?.boards != null && p.boards.length > 0 && f.canvas != null && base != null ? p.boards : null;
}

// a part's spikes, like its boards, open once the canvas is named and served
export function partSpikes(f: BrainstormFile, p: BrainstormPart | undefined, base: string | null): string[] | null {
    return p?.spikes != null && p.spikes.length > 0 && f.canvas != null && base != null ? p.spikes : null;
}

// whether a part has anything to open: a review row with nothing else under it still opens for this
export function hasMockups(f: BrainstormFile, p: BrainstormPart | undefined, base: string | null): boolean {
    return partBoards(f, p, base) != null || partSpikes(f, p, base) != null;
}

// a spike is served from the canvas folder itself, where boards are served from its project/ (boardUrl)
export function spikeUrl(base: string, canvas: string, path: string): string {
    return `${base}/${encodeURIComponent(canvas)}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

// the asked part's mockups, beside the answers, so a question between layouts shows them
export function questionBoards(f: BrainstormFile, base: string | null): string[] | null {
    const id = f.question?.part;
    const p = id ? f.parts.find((x) => x.id === id) : undefined;
    return partBoards(f, p, base);
}

// The brainstorm's right rail: the Boards tab beside the second tab (Decided so far, or the builder check's own rail),
// one width the user drags. Everything the rail decides without a DOM is here; brainstormrail.tsx draws it.

// the rail's smallest width: today's Decided so far, and the builder check's own rail
export const RAIL_MIN_W = 280;
export const RAIL_MIN_W_CHECK = 460;
// what the question keeps beside the rail, even when the rail is dragged or widened to its largest
export const QUESTION_MIN_W = 360;
// a board's tile in the rail (MIN_TILE_W, 560, would need a rail the pane rarely has room for) and the gap between two
export const RAIL_TILE_W = 380;
export const RAIL_TILE_GAP = 16;
// the rail opens at this share of the pane until the user drags it
export const RAIL_DEFAULT_FRAC = 0.32;

// the rail's width: the stored one, else its default share, kept between the smallest rail and what leaves the
// question its 360px. A pane too narrow for both gets the smallest rail, which the pane stacks under the question
// (railStacks)
export function clampRailWidth(stored: number | null, paneWidth: number, min: number): number {
    const max = paneWidth - QUESTION_MIN_W;
    if (max <= min) {
        return min;
    }
    const width = stored != null && Number.isFinite(stored) ? stored : paneWidth * RAIL_DEFAULT_FRAC;
    return Math.min(max, Math.max(min, width));
}

// the pane cannot hold the question and the smallest rail side by side (640px in the design, 820px in the check): the
// rail goes under the question. The pane's container query says the same; this is the one place the cutoffs are tested
export function railStacks(paneWidth: number, min: number): boolean {
    return paneWidth < QUESTION_MIN_W + min;
}

// two columns once the rail's inner width fits two tiles and the gap between them; a single board is always one column
export function railColumns(innerWidth: number, boardCount: number): 1 | 2 {
    return boardCount >= 2 && innerWidth >= 2 * RAIL_TILE_W + RAIL_TILE_GAP ? 2 : 1;
}

// the quiet line beside the tabs: the columns and the rail's share of the pane
export function railReadout(columns: 1 | 2, railWidth: number, paneWidth: number): string {
    const share = paneWidth > 0 ? Math.round((railWidth / paneWidth) * 100) : 0;
    return `${columns === 2 ? "2 columns" : "1 column"} · ${share}%`;
}

// what heads a board in the rail. letter, label and option name the option the board shows, or are the board's own
// title when it shows none: a letter and the hover link exist only where the board's place among the part's boards
// says which option it is
export type RailBoardHead = { name: string; letter: string | null; label: string; option: number | null };

// A part's boards in the order the agent lists them, each headed by its option when the open question is about this
// part, offers options, and the part has as many boards as options (two or more): board i then shows option i. Any
// other count leaves the match a guess, so the head is the board's title in canvas.json (boards), else its file name,
// and the board is linked to no option
export function railBoardHeads(f: BrainstormFile, partId: string, boards: CanvasBoard[]): RailBoardHead[] {
    const names = f.parts.find((p) => p.id === partId)?.boards ?? [];
    const q = f.question;
    const options = q != null && q.part === partId ? q.options : undefined;
    const linked = options != null && names.length >= 2 && options.length === names.length;
    return names.map((name, i) => {
        if (linked) {
            return { name, letter: optionLetter(i), label: options[i].label, option: i };
        }
        const title = boards.find((b) => b.name === name)?.title?.trim();
        return { name, letter: null, label: title ? title : name, option: null };
    });
}

// The option a chip letter stands for: the question names the chip's slot, and option i is letter i (optionLetter), so a
// letter past the options is none. A slot the question does not name maps to no option, whatever its letter
export function slotOptionFor(q: BrainstormQuestion | null, slotId: string, letter: string): number | null {
    if (q?.slot == null || q.slot !== slotId) {
        return null;
    }
    const i = (q.options ?? []).findIndex((_, j) => optionLetter(j) === letter);
    return i < 0 ? null : i;
}

// The answer a board opened large offers under it: the option the board shows, while the question is on screen (an
// open question in the design is answered from the question, so the design's board offers none). label is what the pick
// sends, as the option's row does; leaning names whose pick the option is, as the row's tag does, or is null.
//
// A question that names a slot (question.slot) is about one prototype board, whose chip letters are the options. With
// that slot in the board's report (the opened board's latest), the offer is the option whose letter the chip shows
// (shownLetter, never the stored pick); without it, the screen showing has no such slot, so the board's own option decides,
// as for a board per option
export type BoardPick = { option: number; letter: string; label: string; leaning: string | null };

export function boardPick(
    f: BrainstormFile,
    head: { option: number | null },
    questionShown: boolean,
    report: ProtoReport | null = null
): BoardPick | null {
    const q = f.question;
    const slot = q?.slot != null ? report?.slots.find((s) => s.id === q.slot) : undefined;
    const option = slot != null ? slotOptionFor(q, slot.id, shownLetter(slot)) : head.option;
    const o = option != null ? q?.options?.[option] : undefined;
    if (!questionShown || q == null || option == null || o == null) {
        return null;
    }
    const leaning = o.pick ? (judgeWork(q)?.judged ? "Judge’s pick" : "Agent’s pick") : null;
    return { option, letter: optionLetter(option), label: o.label, leaning };
}

// a part's boards and spikes as the rail lists them: the spikes are links under the group's boards
export type RailGroup = { partId: string; title: string; boards: string[]; spikes: string[] };

// The parts that have boards or spikes, in the design's order (the decisions, the builder's last, then the notes), or
// only partId's group. Nothing until the canvas is named and served, as for partBoards
export function railGroups(f: BrainstormFile, base: string | null, partId?: string): RailGroup[] {
    const groups: RailGroup[] = [];
    for (const p of [...decisionParts(f), ...noteParts(f)]) {
        if (partId != null && p.id !== partId) {
            continue;
        }
        const boards = partBoards(f, p, base) ?? [];
        const spikes = partSpikes(f, p, base) ?? [];
        if (boards.length > 0 || spikes.length > 0) {
            groups.push({ partId: p.id, title: p.title, boards, spikes });
        }
    }
    return groups;
}

// "second" is whatever the shell is given for its other tab: Decided so far in the design, the builder check's own rail in
// the check
export type RailTab = "boards" | "second";

// The tabs the rail draws, the one it opens on, and the part whose boards Boards lists (undefined: every part's, each
// under its part's title). Boards exists whenever any part has a board or a spike (a spike is a link in the part's group,
// so a part with only spikes still has something to list). With a question open whose part has one, Boards lists only
// that part and opens first, in the check too; a question on a part with neither keeps Boards, listing every part, but
// opens on the second tab, so the design's boards stay one click away. With no question open (the design, the judge's
// wait, the agent writing, the review), Boards lists every part and opens first in the design, but in the check the
// check's tab does. The tab's count is the boards, not the spikes
export function railTabs(
    f: BrainstormFile,
    base: string | null,
    at: { question: boolean; check: boolean }
): { tabs: RailTab[]; first: RailTab; part?: string } {
    if (!f.parts.some((p) => hasMockups(f, p, base))) {
        return { tabs: ["second"], first: "second" };
    }
    const askedId = at.question ? f.question?.part : undefined;
    const asked = askedId ? f.parts.find((p) => p.id === askedId) : undefined;
    if (at.question && hasMockups(f, asked, base)) {
        return { tabs: ["boards", "second"], first: "boards", part: asked.id };
    }
    return { tabs: ["boards", "second"], first: at.question || at.check ? "second" : "boards" };
}

export type HistoryRow = {
    // the entry's place in the history: entries only append, so a new one leaves the others' keys alone
    key: string;
    kind: "question" | "recon";
    // a question dropped after pushback: nothing was decided by it
    dropped: boolean;
    label: string;
    q: string;
    // every option the question offered, the picked one and the agent's recommendation marked
    options: { label: string; detail: string; picked: boolean; agentPick: boolean }[];
    // the judge weighed the question, so the marked recommendation is the judge's
    judged: boolean;
    why: string | null;
    // the reasoning toggle has something to show: why it was asked, or an option not picked that says what it is
    reasons: boolean;
    // the answer as said, drawn after the options; null when it was one of them
    answer: string | null;
    // the question offered options and the user answered in their own words instead
    ownWords: boolean;
    into: { id: string; title: string }[];
    // a recon entry added or changed since the user last saw the design
    unseen: boolean;
};

function historyRow(f: BrainstormFile, h: HistoryEntry, i: number, unseen: Unseen): HistoryRow {
    const picked = pickedIndexes(h);
    const options = (h.options ?? []).map((o, j) => ({
        label: o.label,
        detail: o.detail,
        picked: picked.includes(j),
        agentPick: o.pick === true,
    }));
    const recon = h.kind === "recon";
    const answer = h.picked != null ? null : (recon ? h.a || h.q : h.a) || null;
    const why = recon ? null : (h.why ?? null);
    return {
        key: `${h.kind}:${i}`,
        kind: h.kind,
        dropped: h.superseded === true,
        label: recon ? "Recon" : `Q${h.n ?? i + 1}`,
        q: h.q,
        options,
        judged: h.judge?.kind === "weighed",
        why,
        reasons: why != null || options.some((o) => !o.picked && o.detail !== ""),
        answer,
        ownWords: answer != null && options.length > 0,
        into: h.into.map((id) => ({ id, title: partTitle(f, id) })),
        unseen: unseen.recon.includes(i),
    };
}

// the questions the user answered: one dropped after pushback was never answered
export function answeredQuestions(f: BrainstormFile): HistoryEntry[] {
    return f.history.filter((h) => h.kind === "question" && h.superseded !== true);
}

// what was decided, oldest first so the newest lands at the bottom; recon is the ground every question stood on, so it
// stays at the top
export function historyRows(f: BrainstormFile, unseen: Unseen = NOTHING_UNSEEN): HistoryRow[] {
    const rows = f.history.map((h, i) => historyRow(f, h, i, unseen));
    return [...rows.filter((r) => r.kind === "recon"), ...rows.filter((r) => r.kind === "question")];
}

// each answered question's row by its number, for Chat's ✓ row to open into the question as it was asked: the options,
// the one picked and the agent's pick. A number asked twice (the first dropped after pushback) keeps the answered one
export function answeredRowsByNumber(f: BrainstormFile): Map<number, HistoryRow> {
    const byN = new Map<number, HistoryRow>();
    f.history.forEach((h, i) => {
        if (h.kind === "question" && h.superseded !== true && h.n != null) {
            byN.set(h.n, historyRow(f, h, i, NOTHING_UNSEEN));
        }
    });
    return byN;
}

export const OPTION_KEYS = ["a", "b", "c", "d"] as const;

// the question carries the agent's reasons, which the pane draws under each answer behind one toggle
export function hasProsCons(q: BrainstormQuestion): boolean {
    return (q.options ?? []).some((o) => o.pros != null || o.cons != null);
}

export function optionLetter(i: number): string {
    return String.fromCharCode("A".charCodeAt(0) + i);
}

// several picked options reach the agent as their labels joined by " + ", one as its label alone
export function pickedLine(labels: string[]): string {
    return labels.join(" + ");
}

// the ticked rows of a question that takes more than one option, kept in the order the options are listed
export function togglePick(picked: number[], i: number): number[] {
    return picked.includes(i) ? picked.filter((j) => j !== i) : [...picked, i].sort((a, b) => a - b);
}

// what the send button for the ticked rows says: "Send B + D"
export function sendPickedLabel(picked: number[]): string {
    return `Send ${pickedLine(picked.map(optionLetter))}`;
}

export type JudgeWork = { line: string; judged: boolean; dropped: { name: string; reason: string }[] };

// "A", "A and B", "A, B and C"
function nameList(names: string[]): string {
    return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// the line under a judged question's options, after "Judge’s work: ": how the judge got to its options, or on a
// failed judge why the read and pick are still the agent's. How many the agent listed is never stored, only counted
export function judgeWork(q: BrainstormQuestion): JudgeWork | null {
    const j = q.judge;
    if (j == null) {
        return null;
    }
    if (j.kind === "failed") {
        return {
            line: `the judge failed, so the read and pick are the agent’s: ${j.reason}`,
            judged: false,
            dropped: [],
        };
    }
    const listed =
        q.approaches != null ? `the ${plural(q.approaches.length, "approach", "approaches")}` : "the approaches";
    const added = j.added.length > 0 ? nameList(j.added) : "none";
    const dropped = j.dropped.length > 0 ? String(j.dropped.length) : "none";
    return {
        line: `weighed ${listed} the agent listed, added ${added}, dropped ${dropped}.`,
        judged: true,
        dropped: j.dropped,
    };
}

// the judge weighing an approach question: the file says it works while the question already lists the approaches.
// The agent writing up an answer has `working` but no question, and a `working` over no approaches is any other wait.
// A line Arc sent (linePending) ends the wait: the agent has taken the question over
export function judgeWait(f: BrainstormFile, linePending: boolean): boolean {
    return !linePending && f.working != null && (f.question?.approaches?.length ?? 0) > 0;
}

// a line sent during the wait stops the judge: an answer or Skip, which the agent takes before the judge's options, or
// Close, after which its options would land on no question
export function stopsJudge(a: BrainstormAction, f: BrainstormFile | null, linePending: boolean): boolean {
    return f != null && judgeWait(f, linePending) && (a.kind === "answer" || a.kind === "skip" || a.kind === "close");
}

// what the design view's main area holds: the question, or the agent writing, unless the user opened the design
// over it; with neither, the design itself, a pending builder check's clock included. The judge's wait is the
// question with its approaches, "judging"
export type MainView = "question" | "judging" | "working" | "design";

export function mainView(f: BrainstormFile, designOpen: boolean, linePending = false): MainView {
    if (designOpen) {
        return "design";
    }
    if (f.working != null) {
        return judgeWait(f, linePending) ? "judging" : "working";
    }
    return f.question != null ? "question" : "design";
}

// the main view the design was opened over, which the design's back control returns to; the design itself when it
// was not opened over one
export function designUnder(f: BrainstormFile, designOpen: boolean, linePending = false): MainView {
    return designOpen ? mainView(f, false, linePending) : "design";
}

// what the builder check's main area holds. The talk question comes first: the agent waits on it in the terminal, and
// its answer may settle the builder's questions. The design opened over a question is the review
export type CheckMain = "working" | "judging" | "question" | "builder" | "review";

export function checkMain(f: BrainstormFile, designOpen: boolean, linePending = false): CheckMain {
    if (designOpen) {
        return "review";
    }
    if (f.working != null) {
        return judgeWait(f, linePending) ? "judging" : "working";
    }
    if (f.question != null) {
        return "question";
    }
    return openBuilderQuestion(f) != null ? "builder" : "review";
}

// the check's main area the review was opened over, which the review's back control returns to; the review itself
// when it was not opened over one
export function checkUnder(f: BrainstormFile, designOpen: boolean, linePending = false): CheckMain {
    return designOpen ? checkMain(f, false, linePending) : "review";
}

function openBuilderQuestion(f: BrainstormFile): BuilderQuestion | null {
    return f.check?.yours.find((y) => y.a == null) ?? null;
}

// the box for a line of the user's own, which the agent reads as pushback or a question back: offered whenever no
// question (talk or builder) is open and no run has started, locked while the agent writes or a check is pending
export type LineBox = "open" | "locked" | "none";

export function lineBox(f: BrainstormFile, checkPending = false): LineBox {
    if (f.question != null || f.run != null || openBuilderQuestion(f) != null) {
        return "none";
    }
    return f.working != null || checkPending ? "locked" : "open";
}

// why the design's edits are locked: the agent writing, or a builder check pending, since the agent rewrites parts
// while it takes in the builder's questions; null while they are open
export type EditLock = "working" | "check" | null;

export function editLock(f: BrainstormFile, check: BuilderCheckView): EditLock {
    if (f.working != null) {
        return "working";
    }
    return check.kind === "pending" ? "check" : null;
}

// a pending check's start and, once the builder is done, its end (ms). The check's run is the source, the one place
// both survive a reload; until the run loads, a reading check starts at its record's time and a finished one is
// unknown, since the record's time was moved to when the builder finished
export type CheckSpan = { start: number; end: number | null };
type CheckRunTimes = { createdts?: number; completedts?: number };

export function checkSpan(record: BuilderCheckRecord | undefined, run: CheckRunTimes | null): CheckSpan | null {
    if (record?.state === "reading") {
        return { start: run?.createdts || record.ts, end: null };
    }
    if (record?.state === "answered" && run?.createdts && run.completedts) {
        return { start: run.createdts, end: run.completedts };
    }
    return null;
}

// the clock strip over the design while a check is pending: the check's time against how long this machine's past
// checks took. bar is fractions of the longest, null before the first past check or with no time to show; over is
// a reading check past the usual time
export type CheckClock = {
    line: string;
    elapsed: string | null;
    running: boolean;
    bar: { fill: number; usual: number } | null;
    note: string;
    over: boolean;
    times: string | null;
};

// m:ss, the clock's own reading
export function clockText(ms: number): string {
    const secs = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
}

function aboutText(ms: number): string {
    const mins = Math.round(ms / 60_000);
    return mins < 1 ? "under a minute" : `about ${plural(mins, "minute", "minutes")}`;
}

export function checkClock(
    check: Extract<BuilderCheckView, { kind: "pending" }>,
    span: CheckSpan | null,
    times: BrainstormCheckTimes | null,
    now: number
): CheckClock {
    const ms = span == null ? null : (span.end ?? now) - span.start;
    const elapsed = ms == null ? null : clockText(ms);
    const known = times != null && times.usualms > 0 && times.longestms > 0;
    const bar =
        known && ms != null
            ? { fill: Math.min(1, ms / times.longestms), usual: Math.min(1, times.usualms / times.longestms) }
            : null;
    const clock = { line: check.text, elapsed, running: check.stage === "reading", bar, over: false };
    const timesText = known ? `usual ${clockText(times.usualms)} · longest ${clockText(times.longestms)}` : null;
    if (check.stage === "taking-in") {
        const done = elapsed == null ? "The builder finished." : `The builder finished in ${elapsed}.`;
        return {
            ...clock,
            note: `${done} The agent is sorting its questions into yours, its calls and what the design already answers.`,
            times: timesText,
        };
    }
    if (!known) {
        return { ...clock, note: "You can read the design meanwhile.", times: null };
    }
    const about = aboutText(times.usualms);
    const over = ms != null && ms > times.usualms;
    return {
        ...clock,
        note: over
            ? `Taking longer than usual: most checks here finish in ${about}.`
            : `Checks here usually take ${about}. You can read the design meanwhile.`,
        over,
        times: timesText,
    };
}

// how many of the asked question's options a letter key picks in the center: as many as the pane draws, up to the keys
// there are. Only the builder check's main area draws answers there (the talk question, the builder's own, the judge's
// approaches as rows during its wait): in the design phase the question is the right rail's Brainstorm tab's, whose own
// keys pick (talkOptions), so the center's letters do nothing. A board widened in the rail leaves the check's question on
// screen, so it does not change the count
export function pickableOptions(
    f: BrainstormFile | null,
    s: { designOpen: boolean; removed: boolean; sent?: SentLine | null }
): number {
    if (f == null || s.removed || f.check == null) {
        return 0;
    }
    const main = checkMain(f, s.designOpen, s.sent != null);
    const options =
        main === "question"
            ? f.question!.options
            : main === "builder"
              ? openBuilderQuestion(f)!.options
              : main === "judging"
                ? f.question!.approaches
                : [];
    return Math.min(options?.length ?? 0, OPTION_KEYS.length);
}

// the bar over the question: one segment per question answered, the one asked now, and one per part still open,
// each of which a question is still to fill. The builder part is written last without one
export type TrackSegment = "done" | "now" | "ahead";

export function questionTrack(f: BrainstormFile): TrackSegment[] {
    const done = answeredQuestions(f).length;
    const ahead = decisionParts(f).filter((p) => p.state === "open" && p.id !== BUILDER_PART).length;
    return [
        ...Array<TrackSegment>(done).fill("done"),
        ...(f.question != null ? (["now"] as TrackSegment[]) : []),
        ...Array<TrackSegment>(ahead).fill("ahead"),
    ];
}

export function designLabel(f: BrainstormFile): string {
    const n = decisionParts(f).length;
    if (n === 0) {
        return "The design";
    }
    return `The design · ${brainstormCounts(f).yours} of ${n} yours`;
}

export function orderedParts(f: BrainstormFile): BrainstormPart[] {
    return [...f.parts.filter((p) => p.id !== BUILDER_PART), ...f.parts.filter((p) => p.id === BUILDER_PART)];
}

// what the run builds, each of which has to be yours
export function decisionParts(f: BrainstormFile): BrainstormPart[] {
    return orderedParts(f).filter((p) => !isNote(p));
}

export function noteParts(f: BrainstormFile): BrainstormPart[] {
    return orderedParts(f).filter(isNote);
}

// what the user has seen of a brainstorm: each part's text and each recon entry, as the design last drew them. A
// state change is left out, since the user's own confirm makes it
export type SeenMark = { parts: Record<string, string>; recon: string[] };

function partText(p: BrainstormPart): string {
    return [p.title, p.gist ?? "", p.body].join("\n");
}

function reconText(h: HistoryEntry): string {
    return `${h.q}\n${h.a}`;
}

export function seenMark(f: BrainstormFile): SeenMark {
    return {
        parts: Object.fromEntries(f.parts.map((p) => [p.id, partText(p)])),
        recon: f.history.filter((h) => h.kind === "recon").map(reconText),
    };
}

// what the file holds that the user has not seen: parts added or changed since (notes among them, in the design's
// order) and recon entries, by their index in history. Before the first read there is nothing to compare against
export type Unseen = { parts: string[]; notes: string[]; recon: number[] };

const NOTHING_UNSEEN: Unseen = { parts: [], notes: [], recon: [] };

export function unseenSince(f: BrainstormFile, seen: SeenMark | null): Unseen {
    if (seen == null) {
        return NOTHING_UNSEEN;
    }
    // a decision written from the user's own answer is not news to them: its answer line already says where it came from
    const parts = orderedParts(f).filter(
        (p) => seen.parts[p.id] !== partText(p) && !(p.state === "yours" && partAnswer(f, p) != null)
    );
    const known = new Set(seen.recon);
    return {
        parts: parts.map((p) => p.id),
        notes: parts.filter(isNote).map((p) => p.id),
        recon: f.history.flatMap((h, i) => (h.kind === "recon" && !known.has(reconText(h)) ? [i] : [])),
    };
}

// how a part draws: a guess that was yours reads as changed, an asked part the agent is writing up as writing
export type PartView = "yours" | "guess" | "changed" | "asked" | "writing" | "open";

export function partView(f: BrainstormFile, p: BrainstormPart): PartView {
    if (p.state === "guess") {
        return p.was != null ? "changed" : "guess";
    }
    if (p.state === "asked" && f.working != null && f.question == null) {
        return "writing";
    }
    return p.state;
}

export type Phase = "talk" | "check" | "run";
export type PhaseStep = { phase: Phase; label: string; status: "done" | "current" | "todo" };

const PHASES: { phase: Phase; label: string }[] = [
    { phase: "talk", label: "Talking it through" },
    { phase: "check", label: "Builder check" },
    { phase: "run", label: "Run" },
];

export function brainstormPhase(f: BrainstormFile): Phase {
    if (f.run != null) {
        return "run";
    }
    return f.check != null ? "check" : "talk";
}

// once the run merged nothing is current: every phase is done
export function phaseSteps(f: BrainstormFile, merged = false): PhaseStep[] {
    const at = merged ? PHASES.length : PHASES.findIndex((p) => p.phase === brainstormPhase(f));
    return PHASES.map((p, i) => ({ ...p, status: i < at ? "done" : i === at ? "current" : "todo" }));
}

export type ProgressView = {
    segments: { id: string; title: string; state: PartState }[];
    lead: string;
    rest: string;
};

// one segment per part, in the order the design draws them; the label reads per phase
export function progressView(f: BrainstormFile): ProgressView {
    const parts = decisionParts(f);
    const { yours, open } = brainstormCounts(f);
    const segments = parts.map((p) => ({ id: p.id, title: p.title, state: p.state }));
    if (brainstormPhase(f) === "talk") {
        return { segments, lead: `${yours} of ${parts.length}`, rest: "parts yours" };
    }
    return { segments, lead: `${yours} yours`, rest: open === 0 ? "· nothing open" : `· ${open} open` };
}

// the answer a part came from, as the user said it, so a part that says more than the answer shows it
export type PartAnswer = { n: number; text: string };

const ANSWER_FROM = /^(?:your )?answer (\d+)/i;

// the answer the part's from names: the answered question with that n whose into lists the part. A from that names
// no answer, or an answer the history does not tie to the part, has none
export function partAnswer(f: BrainstormFile, p: BrainstormPart): PartAnswer | null {
    const m = ANSWER_FROM.exec(p.from ?? "");
    if (m == null) {
        return null;
    }
    const n = Number(m[1]);
    const h = answeredQuestions(f)
        .filter((e) => e.n === n && e.into.includes(p.id))
        .pop();
    const text = h == null ? "" : h.a || pickedLine(pickedIndexes(h).map((i) => h.options![i].label));
    return text ? { n, text } : null;
}

// an opened row shows the body only when it says more than the gist the row already reads
export function bodyBeyondGist(f: BrainstormFile, p: BrainstormPart): boolean {
    const body = p.body.trim();
    return body !== "" && body !== partGist(f, p).trim();
}

export function answerLine(a: PartAnswer): string {
    return `answer ${a.n}: “${a.text}”`;
}

// a decision still open because pushback dropped the question asked for it: that question's n. A later question for
// the part makes it asked, so the drop no longer stands
export function droppedQuestion(f: BrainstormFile, p: BrainstormPart): number | null {
    if (isNote(p) || p.state !== "open") {
        return null;
    }
    const h = f.history.filter((e) => e.superseded === true && (e.part === p.id || e.into.includes(p.id))).pop();
    return h?.n ?? null;
}

// the one line a part reads as in the design: the agent's gist, else the body's first sentence, else what the part
// waits on
export function partGist(f: BrainstormFile, p: BrainstormPart): string {
    if (p.gist) {
        return p.gist;
    }
    const first = sentences(p.body.trim())[0];
    if (first) {
        return first;
    }
    switch (partView(f, p)) {
        case "asked":
            return f.question?.part === p.id
                ? `Written from your answer to question ${f.question.n}.`
                : "Waiting on the agent’s question.";
        case "writing":
            return "The agent is writing this from your answer.";
        case "open": {
            const dropped = droppedQuestion(f, p);
            if (dropped != null) {
                return `Question ${dropped} was dropped after your pushback; nothing is decided yet.`;
            }
            return p.id === BUILDER_PART ? "The agent writes this last." : "Not talked through yet.";
        }
        default:
            return "";
    }
}

// the guesses one press confirms: a changed part is left out, since it asks keep or restore
export function confirmableGuesses(f: BrainstormFile): number {
    return decisionParts(f).filter((p) => partView(f, p) === "guess").length;
}

// the head of the design once there is something to review: what stands before the builder check, and the one
// press that moves it on. Confirm all needs two guesses, since one has its own That's right. Check is offered only
// with no check under way: a pending one shows its clock in this head's place, a failed one its Try again
export type ReviewHead = { line: string; action: "confirm-all" | "check" | null; guesses: number };

export function reviewHead(f: BrainstormFile, check: BuilderCheckView = { kind: "none" }): ReviewHead {
    if (canCheck(f)) {
        return {
            line: "Every decision is yours. Next, a fresh agent reads the design as a builder would.",
            action: check.kind === "none" ? "check" : null,
            guesses: 0,
        };
    }
    const guesses = confirmableGuesses(f);
    const changed = decisionParts(f).filter((p) => partView(f, p) === "changed").length;
    const said: string[] = [];
    if (guesses > 0) {
        said.push(`${plural(guesses, "decision is", "decisions are")} still the agent’s guess.`);
    }
    if (changed > 0) {
        said.push(
            `${plural(changed, "decision", "decisions")} changed since you confirmed ${changed === 1 ? "it" : "them"}.`
        );
    }
    if (said.length > 0) {
        said.push("Each reads in one line; open one to read it whole.");
    } else {
        said.push("Nothing to confirm; the agent still has questions.");
    }
    return { line: said.join(" "), action: guesses > 1 ? "confirm-all" : null, guesses };
}

// what the left column holds under the question: the builder check once it is ready, else what stands before it.
// nothing while the agent writes, nor beside the first question, when the list would only repeat it
export function leftPanel(f: BrainstormFile): "ready" | "left" | "none" {
    if (f.working != null || kickoffReady(f)) {
        return "none";
    }
    if (canCheck(f)) {
        return "ready";
    }
    return f.history.length === 0 && f.question != null ? "none" : "left";
}

export type SentenceDiff = { kind: "same" | "added" | "removed"; text: string }[];

// a sentence ends at . ! or ? followed by a space and a word that does not start in lowercase, outside parentheses;
// a line break always ends one. "(/compact, ! lệnh, /btw)" and "v.v. còn" stay inside their sentence. A stop just
// inside the bracket that closes back to the top level ends the sentence after that bracket: "(… chưa xác nhận.) Lệnh"
// is two sentences, so a sentence added after a bracketed one diffs as added, not as the whole paragraph rewritten
export function sentences(text: string): string[] {
    const out: string[] = [];
    let start = 0;
    let depth = 0;
    const cut = (end: number, next: number) => {
        const s = text.slice(start, end).trim();
        if (s !== "") {
            out.push(s);
        }
        start = next;
    };
    // cut after text[i] when a space and a word that does not start in lowercase follow it
    const cutBeforeWord = (i: number) => {
        const gap = /^[ \t]+/.exec(text.slice(i + 1));
        const next = gap == null ? "" : (text[i + 1 + gap[0].length] ?? "");
        if (gap != null && next !== "" && next !== "\n" && !/\p{Ll}/u.test(next)) {
            cut(i + 1, i + 1 + gap[0].length);
        }
    };
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === "(" || c === "[") {
            depth++;
        } else if ((c === ")" || c === "]") && depth > 0) {
            depth--;
            if (depth === 0 && i > start && ".!?".includes(text[i - 1])) {
                cutBeforeWord(i);
            }
        } else if (c === "\n") {
            depth = 0;
            cut(i, i + 1);
        } else if (".!?".includes(c) && depth === 0 && i > start) {
            cutBeforeWord(i);
        }
    }
    cut(text.length, text.length);
    return out;
}

export function sentenceDiff(was: string, now: string): SentenceDiff {
    const a = sentences(was);
    const b = sentences(now);
    // lcs[i][j]: the longest common run of a[i..] and b[j..]
    const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--) {
        for (let j = b.length - 1; j >= 0; j--) {
            lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
        }
    }
    const out: SentenceDiff = [];
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
        if (i < a.length && j < b.length && a[i] === b[j]) {
            out.push({ kind: "same", text: a[i] });
            i++;
            j++;
        } else if (i < a.length && (j === b.length || lcs[i + 1][j] >= lcs[i][j + 1])) {
            out.push({ kind: "removed", text: a[i++] });
        } else {
            out.push({ kind: "added", text: b[j++] });
        }
    }
    return out;
}

/** A piece of an edited sentence read in one line: a word kept, struck (`delete`) or new (`insert`). A struck run
 *  stands right before the new one that takes its place. */
export type WordOp = { text: string; op: "same" | "delete" | "insert" };

/** A line of `changedSentences`: a sentence that left or came in whole, or one edited in a few words, drawn as one line
 *  from its `was` to its `text`. */
export type ChangedSentence =
    | { kind: "added" | "removed"; text: string }
    | { kind: "edited"; was: string; text: string; words: WordOp[] };

// a removed and an added sentence that share at least this share of their words are one sentence edited
export const REWORD_SIMILARITY = 0.5;

/** What a rewritten decision changed: `sentenceDiff` without the sentences both sides share. Between two shared
 *  sentences, a removed sentence and an added one that share most of their words are one sentence edited: one
 *  `edited` line with the old words struck beside the new ones, so the eye reads the difference at once instead of
 *  matching two lines far apart. Sentences that came in (or left) whole one after another are one line, read as the
 *  paragraph they make, not a box per sentence. The Brainstorm tab's review and Chat's Confirm and check cards draw
 *  exactly these lines. */
export function changedSentences(was: string, body: string): ChangedSentence[] {
    const out: ChangedSentence[] = [];
    for (const d of changedSentenceRuns(was, body)) {
        const last = out[out.length - 1];
        if (last != null && last.kind !== "edited" && last.kind === d.kind) {
            last.text = `${last.text} ${d.text}`;
        } else {
            out.push({ ...d });
        }
    }
    return out;
}

function changedSentenceRuns(was: string, body: string): ChangedSentence[] {
    const out: ChangedSentence[] = [];
    let removed: string[] = [];
    let added: string[] = [];
    const flush = () => {
        out.push(...pairReworded(removed, added));
        removed = [];
        added = [];
    };
    for (const d of sentenceDiff(was, body)) {
        if (d.kind === "same") {
            flush();
        } else if (d.kind === "removed") {
            removed.push(d.text);
        } else {
            added.push(d.text);
        }
    }
    flush();
    return out;
}

// one run of changed sentences: the edited pairs (a monotone pairing that maximizes the summed similarity) are one line
// each; a sentence with no partner keeps its place before the next pair
function pairReworded(removed: string[], added: string[]): ChangedSentence[] {
    const rw = removed.map(words);
    const aw = added.map(words);
    const n = removed.length;
    const m = added.length;
    const sim = (i: number, j: number) => {
        const s = wordSimilarity(rw[i], aw[j]);
        return s >= REWORD_SIMILARITY ? s : -1;
    };
    // best[i][j]: the best summed similarity pairing removed[i..] with added[j..]
    const best = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            const s = sim(i, j);
            best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], s < 0 ? -1 : s + best[i + 1][j + 1]);
        }
    }
    const out: ChangedSentence[] = [];
    let rest: ChangedSentence[] = [];
    // unpaired sentences: the removed ones before the added ones, as the lines read when nothing pairs
    const flushRest = () => {
        out.push(...rest.filter((d) => d.kind === "removed"), ...rest.filter((d) => d.kind === "added"));
        rest = [];
    };
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
        const s = sim(i, j);
        if (s >= 0 && best[i][j] === s + best[i + 1][j + 1]) {
            flushRest();
            out.push({ kind: "edited", was: removed[i], text: added[j], words: wordOps(removed[i], added[j]) });
            i++;
            j++;
        } else if (best[i][j] === best[i + 1][j]) {
            rest.push({ kind: "removed", text: removed[i++] });
        } else {
            rest.push({ kind: "added", text: added[j++] });
        }
    }
    rest.push(...removed.slice(i).map((text) => ({ kind: "removed" as const, text })));
    rest.push(...added.slice(j).map((text) => ({ kind: "added" as const, text })));
    flushRest();
    return out;
}

// a word's key for how alike two sentences are ignores case and the punctuation around it: "lại;" and "lại" are the
// same word (the line's marks still show the semicolon, wordOps)
const wordKey = (w: string) =>
    w
        .trim()
        .toLowerCase()
        .replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, "");

function words(text: string): string[] {
    return text
        .split(/\s+/)
        .map(wordKey)
        .filter((w) => w !== "");
}

function lcsTable(a: string[], b: string[]): number[][] {
    const t = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--) {
        for (let j = b.length - 1; j >= 0; j--) {
            t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
        }
    }
    return t;
}

// shared words over all words, both sides: 2·LCS / (|a| + |b|)
function wordSimilarity(a: string[], b: string[]): number {
    const total = a.length + b.length;
    return total === 0 ? 0 : (2 * lcsTable(a, b)[0][0]) / total;
}

// a word for the line's marks: letters and digits with the punctuation between them ("R&D", "1.19.21"), or one
// character of the punctuation at a word's edge, each with the spaces after it; "lại;" against "lại" is the same
// word and a struck semicolon
const PIECE = /(?:[\p{L}\p{N}\p{M}]+(?:[^\s\p{L}\p{N}\p{M}]+[\p{L}\p{N}\p{M}]+)*|\S)\s*/gu;

const tailSpace = (w: string) => /\s*$/.exec(w)?.[0] ?? "";

// both sentences cut into pieces and walked along their LCS (case ignored): a kept word is drawn from the new
// sentence, so the line without its struck runs reads exactly as the new sentence and without its new runs as the
// old one, punctuation included. At one place the struck pieces come before the new ones.
function wordOps(was: string, now: string): WordOp[] {
    const a = was.match(PIECE) ?? [];
    const b = now.match(PIECE) ?? [];
    const key = (w: string) => w.trim().toLowerCase();
    const ak = a.map(key);
    const bk = b.map(key);
    const t = lcsTable(ak, bk);
    const ops: WordOp[] = [];
    const push = (op: WordOp["op"], text: string) => {
        const last = ops[ops.length - 1];
        if (text === "") {
            return;
        }
        if (last?.op === op) {
            last.text += text;
        } else {
            ops.push({ op, text });
        }
    };
    // what only the new sentence has, held until the struck pieces at the same place are out
    let held = "";
    const flush = () => {
        push("insert", held);
        held = "";
    };
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
        if (i < a.length && j < b.length && ak[i] === bk[j]) {
            flush();
            const before = tailSpace(a[i]);
            const after = tailSpace(b[j]);
            push("same", b[j].slice(0, b[j].length - after.length));
            // a space both sides have is kept; one only one side has is that side's
            if (before !== "" && after !== "") {
                push("same", after);
            } else if (before !== "") {
                push("delete", before);
            } else {
                held += after;
            }
            i++;
            j++;
        } else if (i < a.length && (j === b.length || t[i + 1][j] >= t[i][j + 1])) {
            push("delete", a[i++]);
        } else {
            held += b[j++];
        }
    }
    flush();
    return hugMarks(ops, was, now);
}

// a sentence as the line draws it: spaces collapsed, so only whether a space is there counts
const readAs = (ops: WordOp[], skip: WordOp["op"]) =>
    ops
        .filter((o) => o.op !== skip)
        .map((o) => o.text)
        .join("")
        .replace(/\s+/g, " ")
        .trim();

// a mark hugs its words: the spaces at a struck or new run's ends move out of it wherever both sentences still read
// as they are
function hugMarks(runs: WordOp[], was: string, now: string): WordOp[] {
    const wasRead = was.replace(/\s+/g, " ").trim();
    const nowRead = now.replace(/\s+/g, " ").trim();
    const holds = (ops: WordOp[]) => readAs(ops, "insert") === wasRead && readAs(ops, "delete") === nowRead;
    const split = (ops: WordOp[], k: number, parts: WordOp[]) => [...ops.slice(0, k), ...parts, ...ops.slice(k + 1)];
    let ops = runs;
    // one move can open another (a space moved out of a new run lets a struck space beside it go), so walk until
    // nothing moves; each move takes a space out of a mark, so the walks end
    for (let moved = true; moved; ) {
        moved = false;
        for (let k = 0; k < ops.length; k++) {
            const r = ops[k];
            if (r.op === "same" || r.text.trim() === r.text) {
                continue;
            }
            // a mark of spaces alone goes when the kept text beside it already spaces both sentences
            const tail = tailSpace(r.text);
            const lead = /^\s*/.exec(r.text)?.[0] ?? "";
            const tries: WordOp[][] =
                r.text.trim() === ""
                    ? [[], [{ op: "same", text: r.text }]]
                    : [
                          ...(tail === ""
                              ? []
                              : [
                                    [
                                        { op: r.op, text: r.text.slice(0, r.text.length - tail.length) },
                                        { op: "same" as const, text: tail },
                                    ],
                                ]),
                          ...(lead === ""
                              ? []
                              : [
                                    [
                                        { op: "same" as const, text: lead },
                                        { op: r.op, text: r.text.slice(lead.length) },
                                    ],
                                ]),
                      ];
            for (const parts of tries) {
                const next = split(
                    ops,
                    k,
                    parts.filter((p) => p.text !== "")
                );
                if (holds(next)) {
                    ops = next;
                    moved = true;
                    break;
                }
            }
        }
    }
    const out: WordOp[] = [];
    for (const o of ops) {
        const last = out[out.length - 1];
        if (o.text === "") {
            continue;
        }
        if (last?.op === o.op) {
            last.text += o.text;
        } else {
            out.push({ ...o });
        }
    }
    // the spaces a kept run gathered from both sentences are one
    return out.map((o) => (o.op === "same" ? { op: o.op, text: o.text.replace(/\s{2,}/g, " ") } : o));
}

export type HandoffView = {
    questions: number;
    open: BuilderQuestion | null;
    // the builder's questions the user answered; those left to the agent are `delegated`, and their decisions are calls
    answered: BuilderQuestion[];
    delegated: number;
    calls: BuilderCall[];
    callsByPart: Record<string, string[]>;
    touched: BrainstormPart[];
    untouched: BrainstormPart[];
    // the check's three tiles: the builder's questions for you, the calls the agent made, those already answered
    forYou: number;
    already: number;
};

export function handoffView(f: BrainstormFile): HandoffView {
    const check = f.check ?? { yours: [], calls: [], answered: [] };
    const calls = checkCalls(f);
    const callsByPart: Record<string, string[]> = {};
    for (const c of calls) {
        if (c.part != null) {
            (callsByPart[c.part] ??= []).push(c.text);
        }
    }
    const parts = orderedParts(f);
    const touchedIds = check.touched != null ? new Set(check.touched) : null;
    const isTouched = (p: BrainstormPart) => touchedIds == null || touchedIds.has(p.id);
    const open = openBuilderQuestion(f);
    return {
        questions: check.yours.length + check.calls.length + check.answered.length,
        open,
        answered: check.yours.filter((y) => y.a != null && y.by !== "agent"),
        delegated: check.yours.filter((y) => y.a != null && y.by === "agent").length,
        calls,
        callsByPart,
        touched: parts.filter(isTouched),
        untouched: parts.filter((p) => !isTouched(p)),
        forYou: check.yours.length,
        already: check.answered.length,
    };
}

// the builder check's line in the review rail: what the builder asked and who settled it. calls counts every decision
// the agent made, those the user left to it (delegated) included
export function answeredLine(
    questions: number,
    forYou: number,
    answered: number,
    delegated: number,
    calls: number
): string {
    const yours =
        answered === forYou
            ? `${forYou} for you, all answered`
            : delegated > 0
              ? `${forYou} for you, ${answered} answered, ${delegated} left to the agent`
              : `${forYou} for you, ${answered} answered`;
    const decided = calls > 0 ? `; the agent decided ${calls}, shown under their decisions` : "";
    return `It had ${questions} questions: ${yours}${decided}.`;
}

export function plural(n: number, one: string, many: string): string {
    return `${n} ${n === 1 ? one : many}`;
}

function capitalize(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
}

// A run Arc is starting from this design, from the launcher's Start until the file records it: CreateRun takes up to a
// minute, and the agent hears the run's id only once it returns, so without this Approve reads as on in between and
// starts the same run twice. runId is set once CreateRun has returned. `entryId` marks a start the person queued instead
// (After run… or Queue): the queue entry that holds it, which the queue itself then speaks for (queuedForBrainstorm), so
// the mark alone does not keep Approve off.
export type StartingRunMark = { runId: string | null; entryId?: string };

export const RUN_STARTING = "The run is starting";

// the file with the run Arc started from it, before the agent has recorded that run itself; a start from the launcher
// whose CreateRun has not returned yet is `starting`. A queued start is not: the queue speaks for it
// (queuedForBrainstorm), and a removed entry turns Approve back on. `queued` is whether the run queue holds an entry
// for this brainstorm: read from the queue, not from the start's mark, which a reload drops while the entry stays
export function withStartingRun(
    f: BrainstormFile,
    starting: StartingRunMark | null,
    queued: boolean = false
): BrainstormFile {
    if (f.run != null) {
        return f;
    }
    if (starting?.runId != null) {
        return { ...f, run: starting.runId };
    }
    let out = f;
    if (starting != null && starting.entryId == null && f.starting !== true) {
        out = { ...out, starting: true };
    }
    if (queued && f.queued !== true) {
        out = { ...out, queued: true };
    }
    return out;
}

/** What the run queue holds for a brainstorm's Approve: its entry waiting (`after` names the runs it waits on that have
 *  not landed, as titles), blocked (the entry's block reason), or started (the run it became, before the agent has
 *  recorded it). */
export type QueuedForBrainstorm =
    | { state: "waiting"; after?: string }
    | { state: "blocked"; reason: string }
    | { state: "started"; runId: string };

/** What the queue's After ids look like now: the title of each run (an id that names a queued entry reads that entry's
 *  own title) and the ids of the runs that have landed (those leave the entry waiting for room only). */
export type QueueAfterRuns = { titles: Readonly<Record<string, string>>; landed: ReadonlySet<string> };

const NO_AFTER_RUNS: QueueAfterRuns = { titles: {}, landed: new Set() };

/** Pure: whether the entry was queued for the brainstorm at `path`: its `brainstorm.path` is that file, compared as a
 *  path (an entry queued from elsewhere may spell it with the other slash, or another case on Windows). */
export function isQueuedFor(entry: RunQueueEntry, path: string): boolean {
    return entry.brainstorm != null && sameRepoPath(entry.brainstorm.path, path);
}

/** Pure: what the run queue holds for the brainstorm at `path`, or null when it holds nothing. The entry is found by the
 *  `brainstorm.path` it was queued with. An entry that is no longer listed is a start when `mark` remembers its id and
 *  `started` (runqueue:changed's entry -> run pairs) names the run it became; otherwise it is gone without a start (the
 *  person removed it), and null turns Approve back on. */
export function queuedForBrainstorm(
    entries: readonly RunQueueEntry[],
    started: Readonly<Record<string, string>>,
    path: string,
    mark: StartingRunMark | null,
    afterRuns: QueueAfterRuns = NO_AFTER_RUNS
): QueuedForBrainstorm | null {
    const entry = entries.find((e) => isQueuedFor(e, path));
    if (entry == null) {
        const runId = mark?.entryId != null ? started[mark.entryId] : undefined;
        return runId != null ? { state: "started", runId } : null;
    }
    if (isBlockedEntry(entry)) {
        return { state: "blocked", reason: entry.reason ?? "" };
    }
    const titles = new Map(entries.map((e) => [e.id, e.title]));
    // the runs it still waits for: one that has landed leaves only room to wait for
    const after = entryAfter(entry)
        .filter((id) => titles.has(id) || !afterRuns.landed.has(id))
        .map((id) => afterRuns.titles[id] || titles.get(id) || id.slice(0, RUN_ID_CHARS));
    return after.length > 0 ? { state: "waiting", after: after.join(", ") } : { state: "waiting" };
}

/** The words that stand where Approve was while the queue holds the run: Queued, Queued after <titles>, or the block
 *  reason; a start that is under way reads as the launcher's own start does. */
export function queuedLine(q: QueuedForBrainstorm): string {
    switch (q.state) {
        case "waiting":
            return q.after != null ? `Queued after ${q.after}` : "Queued";
        case "blocked":
            return q.reason !== "" ? `Queued, but blocked: ${q.reason}` : "Queued, but blocked";
        case "started":
            return RUN_STARTING;
    }
}

// why Approve is off, said in words beside it; null when it is on. The design is settled only once the builder is
// answered, no talk question is open, and every decision is yours. `queued` is what the run queue holds for this
// brainstorm (queuedForBrainstorm): a queued run stands where Approve was, and a queue entry that is gone leaves the
// start's mark with nothing to keep Approve off
export function approveBlocker(
    f: BrainstormFile,
    starting: StartingRunMark | null = null,
    queued: QueuedForBrainstorm | null = null
): string | null {
    if (f.run != null) {
        return null;
    }
    if (queued != null) {
        return queuedLine(queued);
    }
    if (starting != null && starting.entryId == null) {
        return RUN_STARTING;
    }
    if (f.working != null) {
        return "The agent is writing; this opens when it is done";
    }
    // a kickoff hands the initiative where its work lands: nothing to hand off until that is chosen. Go's refusal
    // says the same (pkg/brainstormcheck/approve.go approveLandingLine)
    if (f.kickoff != null && f.kickoff.landing == null) {
        return "Answer the landing question";
    }
    if (kickoffHandedOff(f)) {
        return "Handed off to the conductor";
    }
    const asked = f.question != null ? `answer question ${f.question.n}` : null;
    const unanswered = f.check?.yours.filter((y) => y.a == null).length ?? 0;
    if (unanswered > 0) {
        const answer = `Answer the builder’s ${plural(unanswered, "question, then review what it changes", "questions, then review what they change")}`;
        return asked != null ? `${answer}, and ${asked}` : answer;
    }
    const decisions = decisionParts(f);
    const count = (view: PartView) => decisions.filter((p) => partView(f, p) === view).length;
    const changed = count("changed");
    const guesses = count("guess");
    const open = decisions.filter((p) => (p.state === "asked" || p.state === "open") && p.id !== f.question?.part);
    // one open decision is named, since a bare count leaves the user hunting for it
    const openLine =
        open.length === 1
            ? `“${open[0].title}” still open`
            : open.length > 1
              ? `${plural(open.length, "decision", "decisions")} still open`
              : null;
    const items = [
        changed > 0 ? `review ${plural(changed, "change", "changes")}` : null,
        guesses > 0 ? `confirm ${plural(guesses, "guess", "guesses")}` : null,
        asked,
        openLine,
    ].filter((s): s is string => s != null);
    return items.length > 0 ? capitalize(items.join(", ")) : null;
}

// the agent's calls under the part each is about. A call about no part, or one the design does not have, is still
// shown, among the others
// the check's calls: the builder's questions the agent decided while sorting them, then those the user left to it, as
// the decision it made, in queue order
export function checkCalls(f: BrainstormFile): BuilderCall[] {
    const delegated = (f.check?.yours ?? [])
        .filter((y) => y.by === "agent" && y.a != null)
        .map((y): BuilderCall => ({ text: y.a!, ...(y.part != null ? { part: y.part } : {}) }));
    return [...(f.check?.calls ?? []), ...delegated];
}

function groupCalls(f: BrainstormFile): { byPart: Map<string, string[]>; other: string[] } {
    const ids = new Set(f.parts.map((p) => p.id));
    const byPart = new Map<string, string[]>();
    const other: string[] = [];
    for (const c of checkCalls(f)) {
        if (c.part != null && ids.has(c.part)) {
            byPart.set(c.part, [...(byPart.get(c.part) ?? []), c.text]);
        } else {
            other.push(c.text);
        }
    }
    return { byPart, other };
}

// the builder check while it asks: the open builder question, the rail's queue, and the agent's calls by part
export type AskModel = {
    index: number;
    total: number;
    open: BuilderQuestion | null;
    // decided: the user left it to the agent
    queue: { label: string; state: "now" | "waiting" | "answered" | "decided" }[];
    callGroups: { part: string | null; title: string; calls: string[] }[];
    calls: number;
    already: string[];
    questions: number;
};

export function checkAsk(f: BrainstormFile): AskModel {
    const check = f.check ?? { yours: [], calls: [], answered: [] };
    const open = openBuilderQuestion(f);
    const { byPart, other } = groupCalls(f);
    const callGroups: AskModel["callGroups"] = orderedParts(f)
        .filter((p) => byPart.has(p.id))
        .map((p) => ({ part: p.id, title: p.title, calls: byPart.get(p.id)! }));
    if (other.length > 0) {
        callGroups.push({ part: null, title: "Other decisions", calls: other });
    }
    return {
        index: open != null ? check.yours.indexOf(open) + 1 : 0,
        total: check.yours.length,
        open,
        queue: check.yours.map((y) => ({
            label: y.label ?? y.q,
            state: y === open ? "now" : y.a == null ? "waiting" : y.by === "agent" ? "decided" : "answered",
        })),
        callGroups,
        calls: checkCalls(f).length,
        already: check.answered,
        questions: check.yours.length + check.calls.length + check.answered.length,
    };
}

// one decision in the check's review: what caused its change, and the one action it asks for
export type ReviewRow = {
    id: string;
    title: string;
    gist: string;
    cause: string;
    // the answer the part came from, as said; the cause leaves out the from it replaces
    said?: PartAnswer;
    was?: string;
    body: string;
    view: PartView;
    action: "keep-restore" | "confirm" | "answer" | null;
    question?: number;
    calls: string[];
};

export type ReviewModel = {
    changed: ReviewRow[];
    fresh: ReviewRow[];
    unchanged: BrainstormPart[];
    notes: BrainstormPart[];
    cursorIds: string[];
    // the changed decisions still waiting on keep or put back
    pending: number;
    summary: string;
    answered: { q: string; a: string; changed: { id: string; title: string }[] }[];
};

function reviewRow(f: BrainstormFile, p: BrainstormPart, calls: string[]): ReviewRow {
    const view = partView(f, p);
    const asks = p.state === "asked" && f.question?.part === p.id;
    // an open decision the agent wrote out but asks nothing about (the builder part left open) is confirmed like a
    // guess: with no action its row would hold Approve off with nothing to press
    const unasked = (p.state === "open" || p.state === "asked") && !asks && p.body.trim() !== "";
    const action =
        view === "changed" ? "keep-restore" : view === "guess" || unasked ? "confirm" : asks ? "answer" : null;
    const said = partAnswer(f, p);
    return {
        id: p.id,
        title: p.title,
        gist: partGist(f, p),
        // the skill names the answer that caused the change in why
        cause: p.why ?? (said != null ? "" : (p.from ?? "")),
        ...(said != null ? { said } : {}),
        ...(p.was != null ? { was: p.was } : {}),
        body: p.body,
        view,
        action,
        ...(asks ? { question: f.question!.n } : {}),
        calls,
    };
}

function reviewSummary(changed: number, fresh: number, pending: number, calls: number): string {
    const what: string[] = [];
    if (changed > 0) {
        what.push(
            `Your answers to the builder changed ${plural(changed, "decision", "decisions")} you had confirmed` +
                (fresh > 0 ? `, and ${fresh} ${fresh === 1 ? "is" : "are"} new.` : ".")
        );
    } else if (fresh > 0) {
        what.push(`${plural(fresh, "decision is", "decisions are")} new since the check.`);
    } else {
        what.push("The check changed nothing you had confirmed.");
    }
    const callLine =
        calls > 0
            ? `the agent’s ${plural(calls, "call sits under the decision it belongs", "calls sit under the decision they belong")} to.`
            : null;
    if (pending > 0) {
        what.push(
            callLine != null ? `Keep each change or put yours back; ${callLine}` : "Keep each change or put yours back."
        );
    } else if (callLine != null) {
        what.push(capitalize(callLine));
    }
    return what.join(" ");
}

// what the check changed, for the review. Only yours exists when the check starts, so a decision that is a guess
// without was, or asked or open, is new since it; a yours decision the check touched or put a call under is changed,
// though settled
export function checkReview(f: BrainstormFile): ReviewModel {
    const { byPart } = groupCalls(f);
    const touched = new Set(f.check?.touched ?? []);
    const callsOf = (p: BrainstormPart) => byPart.get(p.id) ?? [];
    const changed: ReviewRow[] = [];
    const fresh: ReviewRow[] = [];
    const unchanged: BrainstormPart[] = [];
    for (const p of decisionParts(f)) {
        if (p.was != null || (p.state === "yours" && (touched.has(p.id) || callsOf(p).length > 0))) {
            changed.push(reviewRow(f, p, callsOf(p)));
        } else if (p.state !== "yours") {
            fresh.push(reviewRow(f, p, callsOf(p)));
        } else {
            unchanged.push(p);
        }
    }
    const rows = [...changed, ...fresh];
    const pending = changed.filter((r) => r.action === "keep-restore").length;
    const calls = rows.reduce((n, r) => n + r.calls.length, 0);
    return {
        changed,
        fresh,
        unchanged,
        notes: noteParts(f),
        cursorIds: rows.map((r) => r.id),
        pending,
        summary: reviewSummary(changed.length, fresh.length, pending, calls),
        // a question left to the agent is not an answer of the user's: its decision sits under its part as a call
        answered: (f.check?.yours ?? [])
            .filter((y) => y.a != null && y.by !== "agent")
            .map((y) => ({
                q: y.q,
                a: y.a!,
                changed: (y.into ?? []).map((id) => ({ id, title: partTitle(f, id) })),
            })),
    };
}

export function compactedSummary(f: BrainstormFile): string {
    const c = brainstormCounts(f);
    return `The agent compacted its context and re-read its brainstorm file: ${plural(c.yours, "part", "parts")} yours, ${plural(c.guesses, "guess", "guesses")}, ${c.open} open. Nothing was lost.`;
}

export function exitedSummary(f: BrainstormFile): string {
    const c = brainstormCounts(f);
    const saved = `The brainstorm is saved: ${plural(c.yours, "part", "parts")} yours, ${plural(c.guesses, "guess", "guesses")}`;
    if (f.question != null) {
        return `${saved}, and question ${f.question.n} still unanswered. A new agent reads it and carries on from that question.`;
    }
    return `${saved}. A new agent reads it and carries on.`;
}

export function resumePrompt(path: string): string {
    return `Resume the brainstorm in ${path} with arc:brainstorm.`;
}

// What a new agent that carries a brainstorm on starts with, from the exited pane's Resume and the palette's Resume
// brainstorm alike: the resume prompt in the brainstorm's own project, and the file attached to its tab up front
// (launchAgent writes session:brainstorm). The agent's hook reveals the pane only when its own write creates the file,
// and a resumed brainstorm's file already exists, so without this a resumed agent never got its pane.
export function resumeLaunch(
    path: string,
    projectPath: string
): { task: string; brainstormFile: string; projectPath: string } {
    return { task: resumePrompt(path), brainstormFile: path, projectPath };
}

// a brainstorm a new agent can carry on, listed by the command palette's Resume brainstorm, since one whose tab is gone
// is otherwise lost. question is the one still open, if any.
export type OpenBrainstorm = {
    topic: string;
    path: string;
    title: string;
    question: { n: number; text: string } | null;
    modifiedMs: number;
};

// the row's second line: the open question's number and first line, since the palette's meta column truncates and
// holds the age
export function openBrainstormLine(b: Pick<OpenBrainstorm, "question">): string {
    if (b.question == null) {
        return "No question open";
    }
    const text = b.question.text.split("\n")[0].trim();
    return `Question ${b.question.n} · ${text}`;
}

// one an agent still has attached is carried on there, so a second agent would write the same file
export function notAttached<T extends { path: string }>(rows: T[], attachedPaths: string[]): T[] {
    return rows.filter((b) => !attachedPaths.some((p) => sameRepoPath(p, b.path)));
}

// An empty file beside brainstorm.json hides it from the open list. It holds only while it is newer than the
// brainstorm, so an agent that carries the brainstorm on brings it back without anyone removing the marker.
export function dismissedMarkerPath(brainstormFile: string): string {
    return brainstormFile.replace(/brainstorm\.json$/i, "dismissed");
}

export function isDismissed(brainstormMs: number, markerMs: number | null): boolean {
    return markerMs != null && markerMs >= brainstormMs;
}

const ABSOLUTE_PATH = /^([a-zA-Z]:[\\/]|[\\/])/;

function absoluteSpec(spec: string, cwd: string): string {
    if (ABSOLUTE_PATH.test(spec)) {
        return spec;
    }
    const sep = cwd.includes("\\") ? "\\" : "/";
    return join(cwd, ...spec.split(/[\\/]+/).filter(Boolean)).replace(/[\\/]/g, sep);
}

// the first board any part lists: a brainstorm's canvas need not have a Main board
function firstBoard(f: BrainstormFile): string | undefined {
    return f.parts.find((p) => p.boards != null && p.boards.length > 0)?.boards?.[0];
}

// the run the approve bar offers: quick only when the agent judged the build small, and never with a board to attach,
// since a prototype rides only an orchestrator run (prefillToLaunch would turn it back anyway)
export function suggestedShape(f: BrainstormFile): RunShape {
    return f.runShape === "quick" && !(f.canvas && firstBoard(f)) ? "quick" : "orchestrator";
}

/** The goal an approved design opens New run with: Approve writes it from a brainstorm (runPrefill), and New run on a saved
 *  design writes it from the title and spec path the design kept. `spec` is the spec's absolute path, none when there is
 *  none. This file is in the phone page's bundle: it takes no value import. */
export function designGoal(title: string, spec?: string): string {
    return spec ? `Build ${title} as specified in ${spec}.` : `Build ${title}.`;
}

export function runPrefill(f: BrainstormFile, a: { projectName: string; cwd: string }): NewRunPrefill {
    const board = firstBoard(f);
    const prototype = f.canvas && board ? join(canvasProjectDir(canvasDir(a.cwd, f.canvas)), board) : undefined;
    const spec = f.spec ? absoluteSpec(f.spec, a.cwd) : null;
    const goal = designGoal(f.title, spec ?? undefined);
    // the spec travels as data too, so the launcher's When row can compare its files with the live runs'
    return {
        projectName: a.projectName,
        shape: suggestedShape(f),
        goal,
        ...(prototype != null ? { prototype } : {}),
        ...(spec != null ? { specPath: spec } : {}),
    };
}

export function runTitle(shape: RunShape): string {
    return shape === "quick" ? "Approve and start a quick run" : "Approve and start an orchestrator run";
}

export function runLine(projectName: string, shape: RunShape = "orchestrator"): string {
    return shape === "quick"
        ? `${projectName} · quick run · one worker, no plan`
        : `${projectName} · orchestrator · this design attached`;
}

// made in the frontend and fed only to the taskbar flash; the server has no such item
export function brainstormAttention(
    a: { agentId: string; agentName: string; topic: string },
    f: BrainstormFile
): AttentionItem {
    // a review has no question: its own key, so the flash fires once when the design comes up for confirming
    const review = f.question == null && awaitsReview(f);
    const q = f.question ?? { n: 0, text: "", part: "" };
    return {
        kind: "brainstorm",
        key: review ? `brainstorm:${a.agentId}:review` : `brainstorm:${a.agentId}:${q.n}`,
        source: a.agentName,
        text: review ? reviewHead(f).line : q.text,
        action: "brainstorm",
        oref: `brainstorm:${a.topic}`,
        phaseidx: 0,
        waitingsince: 0,
    };
}

/** Pure: whether the agent's process exit reads as an exit. Putting an agent to sleep ends its process too, but the
 *  agent is asleep, not gone: the card over the terminal wakes it with its conversation, which the exited card's
 *  "Resume in a new agent" would not. */
export function procExited(exit: { code: number; at: number } | undefined, sleeping: AgentVM["sleeping"]): boolean {
    return exit != null && sleeping == null;
}

export type PaneView = "error" | "removed" | "exited" | "run" | "check" | "design";

// `board` is the board open in its dialog over the pane (openBrainstormBoard): the pane keeps its view while one is, since
// the question is still there under the dialog
export function paneView(s: {
    file: BrainstormFile | null;
    error: string | null;
    removed: boolean;
    exited: boolean;
    showDesign: boolean;
    board: string | null;
}): PaneView {
    if (s.removed) {
        return "removed";
    }
    if (s.error != null && s.file == null) {
        return "error";
    }
    if (s.exited && !s.showDesign && s.file?.run == null) {
        return "exited";
    }
    if (s.file?.run != null) {
        return "run";
    }
    return s.file?.check != null ? "check" : "design";
}

// The one level the pane's back control steps up, or null where it draws none: an open board's dialog closes, the check's
// review opened over its question goes back to it, and the design opened over Chat during the talk phase is left (the
// question stays in the rail's Brainstorm tab, so there is no question here to go back to). Esc takes the same
// step (agent:brainstorm-back), so the key and the controls cannot disagree on when there is one
export type PaneBack = "board" | "design" | "leave";

// `sent` is a line Arc sent that the agent has not taken yet: it reads as the agent writing, which is still the talk phase
export function paneBack(
    s: Parameters<typeof paneView>[0] & { designOpen: boolean; sent: SentLine | null },
    f: BrainstormFile | null
): PaneBack | null {
    const view = paneView(s);
    // the rail opens a board in the design and in the check, and nowhere else
    if (s.board != null && (view === "design" || view === "check")) {
        return "board";
    }
    if (f == null) {
        return null;
    }
    if (view === "check") {
        return checkUnder(f, s.designOpen) !== "review" ? "design" : null;
    }
    if (view === "design") {
        // keyed on the talk phase, not on designOpen: the link in the tab that opens the design does not set it (P4)
        if (talkInRail(f, s, s.exited)) {
            return "leave";
        }
        // an exited agent talks no more (talkInRail is false), so the design opened over its exit card steps back as before
        return designUnder(f, s.designOpen) !== "design" ? "design" : null;
    }
    return null;
}

/** Pure: whether the brainstorm is in its talk phase, in which the question is drawn only in the rail's Brainstorm tab
 *  (docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md P1). It is the design phase (`paneView` "design":
 *  no check, no run, nothing removed or unreadable) with an agent still running, and the main view under the design is a
 *  question, the judge's wait or the agent writing (`mainView` is not "design"). `f` is the file as the views draw it
 *  (shownBrainstormFile), and `s.sent` a line Arc sent that the agent has not taken yet, which reads as the agent writing.
 *  An exited agent talks no more, even with the design opened over its exit card (`showDesign`): nothing answers there.
 *  A done design with no question open is the review, which is the center's (decision 2): the agent writing up a press
 *  in it (That's right, Keep the change) leaves it there, rather than sending the layout back to the talk phase for the
 *  turn. A question the agent opens from the review sets `done: false`, and talks again.
 *  The rail, the center, the keys, the doors and the first open all ask this one question. */
export function talkInRail(
    f: BrainstormFile | null,
    s: { error: string | null; removed: boolean; showDesign: boolean; board: string | null; sent: SentLine | null },
    exited: boolean
): boolean {
    if (f == null || exited || (f.done && f.question == null)) {
        return false;
    }
    const view = paneView({
        file: f,
        error: s.error,
        removed: s.removed,
        exited,
        showDesign: s.showDesign,
        board: s.board,
    });
    return view === "design" && mainView(f, false, s.sent != null) !== "design";
}

/** Pure: whether the agent header's view switch lists Brainstorm. The rail's Brainstorm tab, with its own dot, is the one
 *  place that names the brainstorm while another view holds the center, so the header does not repeat it just above. It is
 *  listed whenever the center shows the brainstorm (`centerOn`), so the switch says what the center shows and leads back
 *  out of it, and while no rail is drawn (`railHidden`: fullscreen), since the tab is not there then; in the talk phase
 *  (talkInRail) not even then, as the question is the rail's alone. Before the poller's first read (`s.file`, `s.error` and `s.removed` all unset)
 *  the phase is unknown and nothing is listed, so the option never shows for a moment and goes. `f` is the file as the
 *  views draw it (shownBrainstormFile). */
export function switchListsBrainstorm(
    f: BrainstormFile | null,
    s: {
        file: unknown;
        error: string | null;
        removed: boolean;
        showDesign: boolean;
        board: string | null;
        sent: SentLine | null;
    },
    exited: boolean,
    centerOn: boolean,
    railHidden: boolean
): boolean {
    if (centerOn) {
        return true;
    }
    if (!railHidden) {
        return false;
    }
    const read = s.file != null || s.error != null || s.removed;
    return read && !talkInRail(f, s, exited);
}

/** Pure: how many answers the rail's question offers to the letter keys: the question's options, or the judge's approaches
 *  during its wait, up to the keys there are. None with a check in the file (the center owns that phase), while a line
 *  Arc sent is pending, and for a removed file. Unlike pickableOptions it asks nothing of the center's design. */
export function talkOptions(f: BrainstormFile | null, s: { removed: boolean; sent?: SentLine | null }): number {
    if (f == null || s.removed || f.check != null || s.sent != null) {
        return 0;
    }
    let options: unknown[] | undefined;
    if (isAsking(f)) {
        options = f.question!.options;
    } else if (judgeWait(f, false)) {
        options = f.question!.approaches;
    }
    return Math.min(options?.length ?? 0, OPTION_KEYS.length);
}

/** Pure: whether the rail should open now on its own: the talk phase shows a question, and the brainstorm's file has not
 *  opened the rail before (`opened`, kept per path in memory, brainstormroute.ts). Once per brainstorm: after that the tab
 *  the person picks and the rail they close stay as they left them. */
export function firstRailOpen(talk: boolean, f: BrainstormFile | null, opened: boolean): boolean {
    return talk && f?.question != null && !opened;
}
