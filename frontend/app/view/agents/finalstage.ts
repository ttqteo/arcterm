// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The final stage as every site draws it: the Agent tree's row, the stage pane, the rails and the DAG's last
// node all read this one view. Derived from the dag's FinalStage and the run's final-step events, which alone
// keep a finished step's duration and result. No React, no store.

import { stageHasShots } from "@/app/view/jarvis/finalshotsmodel";
import type { AgentVM } from "./agentsviewmodel";
import { fmtDuration } from "./runcompletion";
import { detailOf } from "./runtimeline";

// review: a fast-track stage's end review, beside the commands
export type FinalStepKey = "tree" | "check" | "verify" | "final" | "review" | "verifier";
// notrun: the stage ended before it. stopped: a human ended the stage while it ran.
export type FinalStepState = "waiting" | "running" | "passed" | "failed" | "unverified" | "stopped" | "notrun";
export type FinalTone = "wait" | "run" | "pass" | "fail" | "warn";

export interface FinalStep {
    key: FinalStepKey;
    label: string;
    state: FinalStepState;
    tone: FinalTone;
    // a finished step's duration, or a running step's elapsed
    ms?: number;
    text: string;
    // the plan's own command; for tree, review and verifier, what the step does
    command: string;
    // where a command step that ended kept its output; ts is its end, so a rerun's output is not read from cache
    kept?: { path: string; ts: number };
}

export interface FinalRoundLine {
    round: number;
    tone: FinalTone;
    text: string;
}

export interface FinalStageView {
    // whether the tree has a row
    visible: boolean;
    round: number;
    // final.state, "" when not started
    state: string;
    tone: FinalTone;
    steps: FinalStep[];
    // the command step running; the verifier when only it runs
    running?: FinalStepKey;
    // the verifier works beside a running command
    alongside: boolean;
    // 1-based position of the running step, 0 when none
    stepIndex: number;
    // the running step's elapsed, or a finished stage's total
    elapsedMs?: number;
    // the round's time: since its start while it runs, the total once it has ended
    stageMs?: number;
    // ids of the tasks not done yet, in plan order
    waitsOn: string[];
    // final.output while a command runs, else ""
    output: string;
    detail: string;
    // what the verifier said, whole, once the stage ended and passed; "" otherwise. A failed stage's own text is
    // `detail`, and the stage's reasons for being unverified are `unverified`
    verdict: string;
    unverified: string[];
    // a human ended the stage
    endedByYou: boolean;
    // earlier rounds, oldest first
    past: FinalRoundLine[];
    subline: string;
    nodeMeta: string;
    headline: string;
    // "next Final, then the verifier"; "" when nothing follows
    next: string;
}

const FINAL_STEP_EVENT = "final-step";
// the engine's finalEndedByHuman, trimmed: what opens the reason of a stage a human ended
const ENDED_BY_HUMAN = "ended by the human:";
const RUNNING_STATES = new Set(["checking", "final", "verifying"]);
const DID_NOT_RUN = "did not run";
const TASK_FINISHED = new Set(["done", "skipped"]);

const LABELS: Record<FinalStepKey, string> = {
    tree: "Tree",
    check: "Check",
    verify: "Verify",
    final: "Final",
    review: "End review",
    verifier: "Verifier",
};
const WHAT_IT_DOES: Partial<Record<FinalStepKey, string>> = {
    tree: "prepares the tree the stage runs in",
    review: "reviews the whole run's diff",
    verifier: "judges the merged result",
};
// FinalEndReview.state as a step: lost twice reads as failed
const END_REVIEW_STEP_STATES: Record<string, FinalStepState> = {
    reviewing: "running",
    passed: "passed",
    failed: "failed",
    lost: "failed",
    stopped: "stopped",
};
// the engine's endReviewDetail, which opens a failed end review's block in the stage's Detail
const END_REVIEW_DETAIL = "[End review] ";
// the engine's endReviewUnverified and endReviewDidNotFinish, which open the end review's unverified reasons
const END_REVIEW_REASONS = ["end review: ", "the end review did not finish: "];
const STEP_TONES: Record<FinalStepState, FinalTone> = {
    waiting: "wait",
    notrun: "wait",
    running: "run",
    passed: "pass",
    failed: "fail",
    unverified: "warn",
    stopped: "warn",
};
const STEP_WORDS: Record<FinalStepState, string> = {
    waiting: "waiting",
    notrun: "not run",
    running: "running",
    passed: "passed",
    failed: "failed",
    unverified: "unverified",
    stopped: "stopped",
};
const STAGE_TONES: Record<string, FinalTone> = {
    checking: "run",
    final: "run",
    verifying: "run",
    passed: "pass",
    failed: "fail",
    unverified: "warn",
};

// the steps whose output the engine keeps once they end (keepFinalStepOutput)
const KEPT_STEPS = new Set<FinalStepKey>(["check", "verify", "final"]);

/** Pure: where the engine keeps a round's finished step output, beside its ARC_FINAL_OUT (finalStepsDir in
 *  pkg/orchestrate/final.go). */
export function finalStepOutputPath(outDir: string, key: FinalStepKey): string {
    return `${outDir}-steps/${key}.txt`;
}

type StepEvent = { ts: number; ms: number; ok: boolean; failed: boolean };
type StepEventDetail = { round?: number; step?: string; ms?: number; ok?: boolean; failed?: boolean };
type Commands = Pick<TaskGroup, "check" | "verify" | "finalcmd">;

function stepKeys(group: Commands, stage: FinalStage | undefined): FinalStepKey[] {
    const commands = (["check", "verify", "final"] as const).filter((k) => commandOf(group, k) !== "");
    const tree: FinalStepKey[] = commands.length > 0 ? ["tree", ...commands] : [];
    const review: FinalStepKey[] = stage?.endreview ? ["review"] : [];
    return [...tree, ...review, "verifier"];
}

function commandOf(group: Commands, key: FinalStepKey): string {
    return finalStepCommand({ ...group, final: { state: "", round: 0, step: key } });
}

// the newest event of each of a round's steps: a restart reruns a step
function roundEvents(events: RunEvent[], round: number): Map<string, StepEvent> {
    const byStep = new Map<string, StepEvent>();
    for (const e of events) {
        if (e.kind !== FINAL_STEP_EVENT) {
            continue;
        }
        const d = detailOf<StepEventDetail>(e);
        if (d?.round !== round || !d.step || (byStep.get(d.step)?.ts ?? -Infinity) >= e.ts) {
            continue;
        }
        byStep.set(d.step, { ts: e.ts, ms: d.ms ?? 0, ok: d.ok === true, failed: d.failed === true });
    }
    return byStep;
}

function endedByHuman(stage: FinalStage): boolean {
    return [stage.detail ?? "", ...(stage.unverified ?? [])].some((s) => s.startsWith(ENDED_BY_HUMAN));
}

// the command step an ended stage stopped at, or -1 when its commands all ran and the verifier ended it
function endedAt(stage: FinalStage, group: Commands, commands: FinalStepKey[], evs: Map<string, StepEvent>): number {
    // with a Final command the verifier starts only once the commands are over
    if (group.finalcmd && stage.verifierrunid) {
        return -1;
    }
    if (endedByHuman(stage)) {
        return commands.findIndex((k) => evs.get(k)?.ok !== true);
    }
    if (stage.state === "unverified") {
        return evs.get("tree")?.ok === false ? commands.indexOf("tree") : -1;
    }
    // the engine opens a command's failure with its name; any other detail is the verifier's. The detail
    // decides first: a Check that could not verify is not ok either, yet the stage goes on past it
    const detail = stage.detail ?? "";
    if (detail !== "") {
        const named = /^(Check|Verify|Final) `/.exec(detail)?.[1];
        return commands.findIndex((k) => LABELS[k] === named);
    }
    const ran = commands.filter((k) => evs.has(k));
    const last = ran[ran.length - 1];
    return last != null && evs.get(last).ok === false ? commands.indexOf(last) : -1;
}

function stepStates(
    stage: FinalStage | undefined,
    group: Commands,
    keys: FinalStepKey[],
    evs: Map<string, StepEvent>
): FinalStepState[] {
    const commands = keys.slice(0, -1);
    // a step the stage went on past: a failed Verify still lets the Final run, and one that is not ok without having
    // failed could not verify
    const settled = (k: FinalStepKey): FinalStepState => {
        const ev = evs.get(k);
        return ev?.failed ? "failed" : ev?.ok === false ? "unverified" : "passed";
    };
    const state = stage?.state ?? "";
    if (state === "") {
        return keys.map(() => "waiting");
    }
    if (state === "passed") {
        return [...commands.map(settled), "passed"];
    }
    if (RUNNING_STATES.has(state)) {
        const reviewing = state === "verifying";
        const at = commands.indexOf(stage.step as FinalStepKey);
        const verifier = reviewing || (state === "checking" && !!stage.verifierrunid) ? "running" : "waiting";
        return [
            ...commands.map((k, i): FinalStepState => {
                if (reviewing || i < at || (at < 0 && evs.has(k))) {
                    return settled(k);
                }
                return i === at ? "running" : "waiting";
            }),
            verifier,
        ];
    }
    const ending: FinalStepState = endedByHuman(stage) ? "stopped" : state === "failed" ? "failed" : "unverified";
    const at = endedAt(stage, group, commands, evs);
    if (at < 0) {
        return [...commands.map(settled), ending];
    }
    // a step after the failed one ran when its event is the newer: an older one is from before a rerun of the stage
    const endedTs = evs.get(commands[at])?.ts ?? Infinity;
    return keys.map((k, i) => {
        if (i === at) {
            return ending;
        }
        return i < at || (evs.get(k)?.ts ?? -Infinity) > endedTs ? settled(k) : "notrun";
    });
}

// the stage as its commands and verifier left it: the end review's Detail block and reasons taken out, and a stage
// that ended, or waits only on the end review, read by what is left
function withoutEndReview(stage: FinalStage): FinalStage {
    const detail = stage.detail ?? "";
    const at = detail.startsWith(END_REVIEW_DETAIL) ? 0 : detail.indexOf(`\n\n${END_REVIEW_DETAIL}`);
    const rest: FinalStage = {
        ...stage,
        detail: at < 0 ? detail : detail.slice(0, at),
        unverified: (stage.unverified ?? []).filter((r) => !END_REVIEW_REASONS.some((p) => r.startsWith(p))),
    };
    const settled = !RUNNING_STATES.has(stage.state) || stage.endreview?.waiting === true;
    if (stage.state !== "" && settled) {
        rest.state = rest.detail !== "" ? "failed" : rest.unverified.length > 0 ? "unverified" : "passed";
    }
    return rest;
}

// every step's state: the end review's from its own record, the others' as the stage reads without it
function allStepStates(
    stage: FinalStage | undefined,
    group: Commands,
    keys: FinalStepKey[],
    evs: Map<string, StepEvent>
): FinalStepState[] {
    const er = stage?.endreview;
    if (er == null) {
        return stepStates(stage, group, keys, evs);
    }
    const states = stepStates(
        withoutEndReview(stage),
        group,
        keys.filter((k) => k !== "review"),
        evs
    );
    // a pass that could not verify everything reads as unverified, as a command's does
    const review =
        er.state === "passed" && er.unverified ? "unverified" : (END_REVIEW_STEP_STATES[er.state] ?? "waiting");
    states.splice(keys.indexOf("review"), 0, review);
    return states;
}

// what works beside a running step: "verifier alongside", "verifier and end review alongside"
function besideText(verifier: boolean, review: boolean): string | undefined {
    const who = [verifier ? "verifier" : "", review ? "end review" : ""].filter(Boolean);
    return who.length > 0 ? `${who.join(" and ")} alongside` : undefined;
}

function withTime(word: string, ms: number | undefined, sep = " "): string {
    return ms == null ? word : `${word}${sep}${fmtDuration(ms)}`;
}

function span(from: number | undefined, to: number | undefined): number | undefined {
    return from && to && to >= from ? to - from : undefined;
}

// the Final command's CDP steps, from the shots.json manifest the engine copied onto the stage: how many ran (skips
// left out, as roundTally counts them) and which failed. undefined without a manifest or with no failed step, where
// the stage reads "failed at Final" as before
type FinalTally = { ran: number; failed: { scenario: string; step: string }[] };

function finalTally(stage: FinalStage | undefined): FinalTally | undefined {
    if (!stage?.shotsmanifest) {
        return undefined;
    }
    let ran = 0;
    const failed: FinalTally["failed"] = [];
    for (const shot of stage.shots ?? []) {
        for (const st of shot.steps ?? []) {
            if (st.state === "skip") {
                continue;
            }
            ran++;
            if (st.state === "fail") {
                failed.push({ scenario: shot.name, step: st.step || shot.name });
            }
        }
    }
    return failed.length > 0 ? { ran, failed } : undefined;
}

// the tally of a stage whose Final command failed, after a passed Verify or a failed one
function failedFinalTally(stage: FinalStage | undefined, steps: FinalStep[]): FinalTally | undefined {
    return steps.some((s) => s.key === "final" && s.state === "failed") ? finalTally(stage) : undefined;
}

// "Final: paired-button failed", "Final: 3 steps failed in pair-header", "Final: 3 steps failed"
function failedStepsText(tally: FinalTally): string {
    const { failed } = tally;
    if (failed.length === 1) {
        return `Final: ${failed[0].step} failed`;
    }
    const scenarios = new Set(failed.map((f) => f.scenario));
    const where = scenarios.size === 1 ? ` in ${failed[0].scenario}` : "";
    return `Final: ${failed.length} steps failed${where}`;
}

function buildSteps(
    stage: FinalStage | undefined,
    group: Commands,
    evs: Map<string, StepEvent>,
    now: number,
    verifierRun: Pick<Run, "completedts"> | undefined
): FinalStep[] {
    const keys = stepKeys(group, stage);
    const states = allStepStates(stage, group, keys, evs);
    const tally = finalTally(stage);
    // startedts is the verifier session's start only once there is one
    const verifierStart = stage?.verifierrunid ? stage.startedts : undefined;
    return keys.map((key, i) => {
        const state = states[i];
        let ms: number | undefined;
        if (key === "verifier") {
            ms =
                state === "running"
                    ? span(verifierStart, now)
                    : state !== "waiting" && state !== "notrun"
                      ? span(verifierStart, verifierRun?.completedts)
                      : undefined;
        } else if (key === "review") {
            ms = state === "running" ? span(stage.endreview.startedts, now) : evs.get(key)?.ms;
        } else if (state === "running") {
            ms = span(stage.stepts, now);
        } else if (state !== "waiting" && state !== "notrun") {
            ms = evs.get(key)?.ms;
        }
        const ended = evs.get(key);
        const kept =
            ended && stage?.outdir && KEPT_STEPS.has(key)
                ? { path: finalStepOutputPath(stage.outdir, key), ts: ended.ts }
                : undefined;
        // "1 of 51 failed · 3m 22s": a Final that failed on its CDP steps says how many
        const text =
            key === "final" && state === "failed" && tally
                ? withTime(`${tally.failed.length} of ${tally.ran} failed`, ms, " · ")
                : withTime(STEP_WORDS[state], ms);
        return {
            key,
            label: LABELS[key],
            state,
            tone: STEP_TONES[state],
            ms,
            text,
            command: WHAT_IT_DOES[key] ?? commandOf(group, key),
            kept,
        };
    });
}

// how an ended stage reads in a line: "failed at Final", "unverified", "passed". A Final that failed on its CDP steps
// gives their count ("Final: 1 of 51 steps failed"), or with named, the steps themselves ("Final: paired-button failed")
function outcomeText(stage: FinalStage, steps: FinalStep[], named = false): string {
    if (stage.state !== "failed") {
        return stage.state;
    }
    const stopped = steps.find((s) => s.state === "stopped");
    if (stopped) {
        return `failed, stopped at ${stopped.label}`;
    }
    const tally = failedFinalTally(stage, steps);
    const failed = steps.filter((s) => s.state === "failed" && s.key !== "review");
    if (tally) {
        const text = named
            ? failedStepsText(tally)
            : `Final: ${tally.failed.length} of ${plural(tally.ran, "step")} failed`;
        return failed[0].key === "final" ? text : `failed at ${failed[0].label} · ${text}`;
    }
    const at = failed.length > 0 ? failed : steps.filter((s) => s.state === "failed");
    return at.length > 0 ? `failed at ${at.map((s) => s.label).join(" and ")}` : "failed";
}

function plural(n: number, word: string): string {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function joinDot(parts: (string | undefined)[]): string {
    return parts.filter(Boolean).join(" · ");
}

function nextText(steps: FinalStep[]): string {
    const names = steps
        .filter((s) => s.state === "waiting")
        .map((s) => (s.key === "verifier" ? "the verifier" : s.label));
    if (!steps.some((s) => s.state === "running") || names.length === 0) {
        return "";
    }
    return names.length === 1
        ? `next ${names[0]}`
        : `next ${names.slice(0, -1).join(", ")}, then ${names[names.length - 1]}`;
}

const HIDDEN: FinalStageView = {
    visible: false,
    round: 1,
    state: "",
    tone: "wait",
    steps: [],
    alongside: false,
    stepIndex: 0,
    waitsOn: [],
    output: "",
    detail: "",
    verdict: "",
    unverified: [],
    endedByYou: false,
    past: [],
    subline: "",
    nodeMeta: "",
    headline: "",
    next: "",
};

/** Pure: the final stage of a dag, for every site that draws it. verifierRun is the Run of the current
 *  round's verifier session, undefined while there is none or it has not loaded. */
export function finalStageView(
    group: TaskGroup | undefined,
    events: RunEvent[],
    now: number,
    verifierRun?: Pick<Run, "completedts">
): FinalStageView {
    const tasks = group?.tasks ?? [];
    if (group == null || tasks.length === 0) {
        return HIDDEN;
    }
    const stage = group.final;
    const round = stage?.round || 1;
    const state = stage?.state ?? "";
    const evs = roundEvents(events, round);
    const steps = buildSteps(stage, group, evs, now, verifierRun);
    const isRunning = RUNNING_STATES.has(state);
    const ended = state !== "" && !isRunning;

    const command = steps.find((s) => s.state === "running" && s.key !== "verifier" && s.key !== "review");
    const verifier = steps[steps.length - 1];
    const verifierRunning = verifier.state === "running";
    const review = steps.find((s) => s.key === "review" && s.state === "running");
    const running = command ?? (verifierRunning ? verifier : review);
    const alongside = command != null && verifierRunning;

    // the end review works beside the other steps, so it adds nothing to the round's time
    const serial = steps.filter((s) => s.key !== "review");
    const total = serial.every((s) => s.ms != null) ? serial.reduce((sum, s) => sum + s.ms, 0) : undefined;
    const starts = [...evs.values()].map((e) => e.ts - e.ms);
    // with commands and no event left, startedts may already be the verifier's start, not the round's
    const startedTs = stage?.verifierrunid && steps.some((s) => s.key === "tree") ? undefined : stage?.startedts;
    const roundStart = starts.length > 0 ? Math.min(...starts) : startedTs;

    const waitsOn = tasks.filter((t) => !TASK_FINISHED.has(t.state)).map((t) => t.id);
    const roundText = `round ${round}`;
    const outcome = ended ? outcomeText(stage, steps) : "";
    const reasons = stage?.unverified ?? [];

    let subline: string;
    let nodeMeta: string;
    let headline: string;
    if (command) {
        const time = command.ms == null ? undefined : fmtDuration(command.ms);
        const position = `step ${steps.indexOf(command) + 1} of ${steps.length}`;
        subline = joinDot([command.label, time, besideText(verifierRunning, review != null) ?? position]);
        nodeMeta = joinDot([roundText, command.label, alongside ? "verifier" : review ? "end review" : time]);
        headline = joinDot([roundText, finalStageActivity(stage), time]);
    } else if (running) {
        const time = running.ms == null ? undefined : fmtDuration(running.ms);
        const who = running === review ? "end review" : "verifier";
        subline = joinDot([
            `${who} reviewing`,
            time,
            running === review ? undefined : besideText(false, review != null),
        ]);
        nodeMeta = joinDot([roundText, who, time]);
        headline = joinDot([roundText, `${who} reviewing`, time]);
    } else if (isRunning) {
        // between two commands the stage names no step
        subline = "starting";
        nodeMeta = headline = joinDot([roundText, "starting"]);
    } else if (state === "failed") {
        subline = joinDot([outcome, roundText]);
        nodeMeta = headline = joinDot([roundText, outcomeText(stage, steps, true)]);
    } else if (state === "unverified") {
        subline = joinDot(["unverified", reasons.length > 0 ? plural(reasons.length, "reason") : undefined]);
        nodeMeta = headline = joinDot([roundText, "unverified"]);
    } else if (ended) {
        const time = total == null ? undefined : fmtDuration(total);
        subline = joinDot([state, time]);
        nodeMeta = headline = joinDot([roundText, state, time]);
    } else if (stage == null && group.status === "cancelled") {
        subline = DID_NOT_RUN;
        nodeMeta = headline = joinDot([DID_NOT_RUN, "run cancelled"]);
    } else if (round > 1) {
        subline = waitsOn.length > 0 ? `${roundText} after ${plural(waitsOn.length, "fix task")}` : roundText;
        nodeMeta = headline = waitsOn.length > 0 ? `${roundText} waits on ${waitsOn.join(", ")}` : roundText;
    } else if (waitsOn.length > 0) {
        subline = `after ${plural(waitsOn.length, "more task")}`;
        nodeMeta = headline = "waits on every task";
    } else {
        subline = "starting";
        nodeMeta = headline = joinDot([roundText, "starting"]);
    }

    const past = [...(group.pastfinals ?? [])]
        .sort((a, b) => a.round - b.round)
        .map((p): FinalRoundLine => {
            const pastSteps = buildSteps(p, group, roundEvents(events, p.round), now, undefined);
            return {
                round: p.round,
                tone: STAGE_TONES[p.state] ?? "wait",
                text: joinDot([`round ${p.round}`, outcomeText(p, pastSteps)]),
            };
        });

    return {
        visible: group.status === "finalizing" || state !== "" || round > 1,
        round,
        state,
        tone: STAGE_TONES[state] ?? "wait",
        steps,
        running: running?.key,
        alongside,
        stepIndex: running ? steps.indexOf(running) + 1 : 0,
        elapsedMs: running ? running.ms : ended ? total : undefined,
        stageMs: isRunning ? span(roundStart, now) : ended ? total : undefined,
        waitsOn,
        output: command ? (stage.output ?? "") : "",
        detail: stage?.detail ?? "",
        verdict: state === "passed" ? (stage?.verdicttext ?? "") : "",
        unverified: reasons,
        endedByYou: ended && endedByHuman(stage),
        past,
        subline,
        nodeMeta,
        headline,
        next: nextText(steps),
    };
}

// final.step: the plan command the final stage is running
const FINAL_STEP_LABELS: Record<string, string> = {
    tree: "preparing the tree",
    check: "running Check",
    verify: "running Verify",
    final: "running Final",
};

/** Pure: what a running final stage is doing, or undefined when it is not running. With no Final command the
 *  verifier works alongside Check and Verify, and a fast-track stage's end review beside every step, so they show. */
export function finalStageActivity(final: FinalStage | undefined): string | undefined {
    const reviewing = final?.endreview?.state === "reviewing";
    if (final?.state === "verifying") {
        return final.endreview?.waiting
            ? "end review reviewing"
            : joinDot(["verifier reviewing", besideText(false, reviewing)]);
    }
    if (final?.state !== "checking" && final?.state !== "final") {
        return undefined;
    }
    const step = FINAL_STEP_LABELS[final.step ?? ""] ?? "starting";
    return joinDot([step, besideText(final.state === "checking" && !!final.verifierrunid, reviewing)]);
}

/** Pure: the plan's own command behind the final stage's running step, so the label stays generic and the
 *  detail is whatever this project runs. */
export function finalStepCommand(group: Pick<TaskGroup, "check" | "verify" | "finalcmd" | "final">): string {
    switch (group.final?.step) {
        case "check":
            return group.check ?? "";
        case "verify":
            return group.verify ?? "";
        case "final":
            return group.finalcmd ?? "";
        default:
            return "";
    }
}

const FINAL_STAGE_PREFIX = "final:";

// finalStageId is what the stage's row is focused by while no verifier session stands for it.
export function finalStageId(runId: string): string {
    return `${FINAL_STAGE_PREFIX}${runId}`;
}

export function isFinalStageId(id: string): boolean {
    return id.startsWith(FINAL_STAGE_PREFIX);
}

export function finalStageRunId(id: string): string | undefined {
    return isFinalStageId(id) ? id.slice(FINAL_STAGE_PREFIX.length) : undefined;
}

/** Pure: the id a click on the row focuses: the current round's verifier agent when it is in the roster, else
 *  the stage's own. A tab an earlier round's verifier left is not the row. */
export function finalRowFocusId(
    run: { runId: string; dag?: TaskGroup },
    agents: Pick<AgentVM, "id" | "runId">[]
): string {
    const verifierRunId = run.dag?.final?.verifierrunid;
    const agent = verifierRunId ? agents.find((a) => a.runId === verifierRunId) : undefined;
    return agent?.id ?? finalStageId(run.runId);
}

/** Pure: whether a step's output can be opened: a command running, or one that ended and kept its output. */
export function stepHasOutput(step: FinalStep): boolean {
    return step.kept != null || (step.state === "running" && KEPT_STEPS.has(step.key));
}

// What a past round opens to. A round that failed reads its Detail whole: it holds the verifier's defects and, after
// them, an end review's block, which the verdict text does not, and a verifier that passed beside a failed end review
// leaves a pass's text in the verdict beside a Detail that is only the failure. Its verdict text stands in when the
// Detail is gone. Any other round has no Detail, so what the verifier said is all it can open to.
function pastRoundText(stage: FinalStage): string {
    const detail = stage.detail ?? "";
    const verdict = stage.verdicttext ?? "";
    return stage.state === "failed" ? detail || verdict : verdict || detail;
}

/** Pure: what an earlier round's line opens beyond its text: the round's own words ("" when it kept none: its failure
 *  detail, or what the verifier said) and whether it kept screenshots. Read off the dag by round, so the lines in
 *  `past` keep the shape they always had. */
export function pastRoundExtras(group: TaskGroup, round: number): { detail: string; hasShots: boolean } {
    const stage = (group.pastfinals ?? []).find((p) => p.round === round);
    return stage ? { detail: pastRoundText(stage), hasShots: stageHasShots(stage) } : { detail: "", hasShots: false };
}

const RERUN_HINT = "Rerun it if the failure was outside the code.";

/** Pure: what a failed stage's pane tells the human, by its run's lead: asking about it, judging it, or gone. */
export function finalFailedNote(lead: { asking: boolean } | undefined): string {
    if (lead == null) return `This failure is yours. ${RERUN_HINT}`;
    if (lead.asking) return `The lead is asking you about this failure. ${RERUN_HINT}`;
    return "The lead has this failure and decides what happens next.";
}

/** Pure: the step whose output a site shows: the one picked while it has output to open, else the running command
 *  once it has printed. */
export function shownStep(view: FinalStageView, picked: FinalStepKey | null): FinalStep | undefined {
    const pick = view.steps.find((s) => s.key === picked && stepHasOutput(s));
    return pick ?? (view.output !== "" ? view.steps.find((s) => s.key === view.running) : undefined);
}

/** Pure: the last `lines` lines of a command's output. */
export function outputTail(output: string, lines: number): string {
    if (lines <= 0) {
        return "";
    }
    return output.replace(/\s+$/, "").split(/\r?\n/).slice(-lines).join("\n");
}
