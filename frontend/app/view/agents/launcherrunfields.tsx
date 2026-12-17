// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the New launcher's card holds for a run (launchercard.tsx, docs/superpowers/specs/2026-12-17-new-agent-task-card-design.md,
// section 8): RunCardBody is the goal box, or the plan's path and table, with the Prototype chip; RunStartSwitch is the
// card's "A goal / A plan file"; RunRows are the labelled rows under the card (the models, Approvals, Workers at once and
// When). Every control writes the run launcher's own atoms (runconfigstore), the same ones the Brief's launcher reads.

import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { X } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import {
    planMixLine,
    planModelRows,
    workersModelName,
    type PlanModelTone,
    type WorkersSetting,
} from "../jarvis/newrunplan";
import { planShapeText, planWarnings } from "../orchestrate/dagdigest";
import { CapacityWarn } from "./capacitywarn";
import { leadRuntimesAtom } from "./harnessstore";
import { launcherGoalAtom, launcherPrefillNoteAtom, launcherPrototypeAtom } from "./launcherstore";
import { ROW_LABEL, SEGMENT_GROUP, segmentTone, WhenRow } from "./launcherwhenrow";
import { RoutePicker } from "./routepicker";
import { approvalsNote, START_OPTIONS, startNote } from "./runconfig";
import {
    autonomousAtom,
    lightReviewerRouteAtom,
    parallelismAtom,
    planPathAtom,
    reviewerPicksAtom,
    reviewerRouteAtom,
    routeOpenRequestAtom,
    runRouteAtom,
    runShapeAtom,
    setAutonomous,
    setLightReviewerRoute,
    setPlanPath,
    setReviewerPicks,
    setReviewerRoute,
    setRunRoute,
    setStart,
    setWorkerRoute,
    startAtom,
    stepParallelism,
    workerRouteAtom,
} from "./runconfigstore";
import { START_LABEL, usePlanPreview, WorkerStepper } from "./runlauncher";
import { capacityWarnTitle, extraWorkers, overCapacity } from "./workercapacity";
import { useWorkerCapacity } from "./workercapacitystore";

// the plan's table: task, title, lane, needs, model (the model cell reads "Sonnet 5.5 · plan" when the plan sets it)
const PLAN_GRID = "grid grid-cols-[34px_minmax(0,1fr)_36px_72px_104px] gap-x-2 px-3";
const MODEL_TONE: Record<PlanModelTone, string> = {
    "plan-live": "text-accent-soft",
    "plan-ignored": "text-ink-faint line-through",
    "at-review": "text-muted",
    workers: "text-ink-mid",
};
// the goal's box inside the card (the card draws the border): it grows with what is typed, up to about eleven lines,
// then scrolls. A caret and no border mark where typing goes.
const GOAL_FIELD =
    "block field-sizing-content max-h-[240px] w-full resize-none overflow-y-auto bg-transparent px-4 py-3.5 text-[15px] leading-normal text-primary outline-none placeholder:text-muted";
// the plan's path, in the card
const PLAN_PATH_FIELD =
    "h-[34px] w-full rounded-[8px] border border-border bg-surface-raised px-3 text-[12.5px] text-primary outline-none placeholder:text-muted focus:border-edge-strong";

function PlanTable({ result, workers }: { result: CommandDagPlanPreviewRtnData; workers: WorkersSetting }) {
    const tasks = result.tasks ?? [];
    const mix = planMixLine(tasks, workers);
    return (
        <div data-jarvis-plan-preview="ready" className="flex flex-col gap-2.5">
            <div className="flex items-baseline gap-2.5 px-1">
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink-hi">
                    {result.title ?? ""}
                </span>
                <span className="flex-none text-[12px] tabular-nums text-muted">{planShapeText(result.shape)}</span>
                <span
                    className={cn("flex-none text-[12px] tabular-nums", mix.accent ? "text-accent-soft" : "text-muted")}
                >
                    {mix.text}
                </span>
            </div>
            {planWarnings(result.shape, result.verify).map((warning) => (
                <span key={warning} className="px-1 text-[12px] leading-[1.5] text-warning">
                    {warning}
                </span>
            ))}
            {/* long plans scroll in the table, its header staying */}
            <div className="max-h-[240px] overflow-y-auto rounded-[8px] border border-border">
                <div className={cn(PLAN_GRID, "sticky top-0 h-7 items-center bg-surface text-[12px] text-muted")}>
                    <span>Task</span>
                    <span>Title</span>
                    <span>Lane</span>
                    <span>Needs</span>
                    <span>Model</span>
                </div>
                {planModelRows(tasks, workers).map((row) => (
                    <div
                        key={row.id}
                        className={cn(PLAN_GRID, "h-7 items-center border-t border-border text-[12px] text-muted")}
                    >
                        <span>{row.id}</span>
                        <span className="truncate text-primary">{row.title}</span>
                        <span className="tabular-nums">{row.lane}</span>
                        <span title={row.needs} className="truncate">
                            {row.needs}
                        </span>
                        <span title={row.model} className={cn("truncate", MODEL_TONE[row.tone])}>
                            {row.model}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}

// The plan is parsed here, before anything is created: a plan that will not run shows the parser's message in place
// of the table and holds the start.
function PlanPane({
    projectPath,
    workers,
    inputRef,
}: {
    projectPath: string;
    workers: WorkersSetting;
    inputRef: RefObject<HTMLInputElement>;
}) {
    const path = useAtomValue(planPathAtom);
    const current = usePlanPreview(path, projectPath);
    return (
        <>
            <input
                ref={inputRef}
                data-jarvis-plan-path
                value={path}
                aria-label="Plan file path"
                onChange={(e) => setPlanPath(e.target.value)}
                placeholder="Plan path, absolute or relative to the project"
                className={PLAN_PATH_FIELD}
            />
            {current?.error != null ? (
                <span data-jarvis-plan-preview="error" className="px-1 text-[12px] leading-[1.5] text-error">
                    {current.error}
                </span>
            ) : current?.result != null ? (
                <PlanTable result={current.result} workers={workers} />
            ) : null}
        </>
    );
}

// one of the four models: its name over its picker, which takes the width of its half of the grid
function ModelPick({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex min-w-0 flex-col gap-1">
            <span className="text-[12px] text-muted">{label}</span>
            {children}
        </div>
    );
}

function LeadPicker() {
    const route = useAtomValue(runRouteAtom);
    const openRequest = useAtomValue(routeOpenRequestAtom);
    const leadRuntimes = useAtomValue(leadRuntimesAtom);
    return (
        <RoutePicker
            value={route}
            onChange={setRunRoute}
            placement="bottom-start"
            openRequest={openRequest}
            title="Lead model"
            runtimes={leadRuntimes}
            fill
        />
    );
}

const APPROVALS: { autonomous: boolean; label: string }[] = [
    { autonomous: false, label: "Ask me" },
    { autonomous: true, label: "Autonomous" },
];

// Approvals: who answers the run's questions, the human or the lead on its own. What each does is the line under the row.
function RunApprovals() {
    const autonomous = useAtomValue(autonomousAtom);
    return (
        <div data-launcher-approvals className="flex flex-col gap-2">
            <div className="flex min-h-7 items-center gap-2.5">
                <span className={ROW_LABEL}>Approvals</span>
                <div role="group" aria-label="Approvals" className={SEGMENT_GROUP}>
                    {APPROVALS.map((option) => (
                        <button
                            key={option.label}
                            type="button"
                            aria-pressed={autonomous === option.autonomous}
                            onClick={() => setAutonomous(option.autonomous)}
                            className={segmentTone(autonomous === option.autonomous)}
                        >
                            {option.label}
                        </button>
                    ))}
                </div>
            </div>
            <span className="text-[12px] leading-normal text-muted">{approvalsNote(autonomous)}</span>
        </div>
    );
}

// An Orchestrate's four models, two to a row. The word "default" is left out of the light reviewers' "Sonnet": in a
// project's profile and the run sheet it tells that route from "Same as global", and here there is no such choice.
function RunModels() {
    const workerRoute = useAtomValue(workerRouteAtom);
    const reviewerPicks = useAtomValue(reviewerPicksAtom);
    const reviewerRoute = useAtomValue(reviewerRouteAtom);
    const lightReviewerRoute = useAtomValue(lightReviewerRouteAtom);
    const leadRuntimes = useAtomValue(leadRuntimesAtom);
    return (
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 pb-1">
            <ModelPick label="Lead">
                <LeadPicker />
            </ModelPick>
            <ModelPick label="Workers">
                <RoutePicker
                    value={workerRoute}
                    onChange={setWorkerRoute}
                    placement="bottom-start"
                    title="Workers model"
                    canInherit
                    inheritedLabel="Same as lead"
                    extraOption={{
                        label: "Reviewer picks",
                        selected: reviewerPicks,
                        onSelect: () => setReviewerPicks(true),
                    }}
                    fill
                />
            </ModelPick>
            <ModelPick label="Reviewers">
                <RoutePicker
                    value={reviewerRoute}
                    onChange={setReviewerRoute}
                    placement="bottom-start"
                    title="Reviewers model"
                    canInherit
                    inheritedLabel="Same as lead"
                    runtimes={leadRuntimes}
                    fill
                />
            </ModelPick>
            <span data-light-reviewers-row className="contents">
                <ModelPick label="Light reviewers">
                    <RoutePicker
                        value={lightReviewerRoute}
                        onChange={setLightReviewerRoute}
                        placement="bottom-start"
                        title="Light reviewers model"
                        canInherit
                        inheritedLabel="Sonnet"
                        fill
                    />
                </ModelPick>
            </span>
        </div>
    );
}

// the goal's text box, for a Quick run and for an Orchestrate started from a goal: the card's text, 110px high at least
// for a Quick run and 96px for an Orchestrate, which has more rows under it
function GoalBox({ goalRef, orchestrator }: { goalRef: RefObject<HTMLTextAreaElement>; orchestrator: boolean }) {
    const goal = useAtomValue(launcherGoalAtom);
    return (
        <textarea
            id="launcher-goal"
            ref={goalRef}
            aria-label="Goal"
            value={goal}
            onChange={(e) => globalStore.set(launcherGoalAtom, e.target.value)}
            placeholder="What should it do?"
            className={cn(GOAL_FIELD, orchestrator ? "min-h-24" : "min-h-[110px]")}
        />
    );
}

// The canvas a Build this… started from, which the goal is written against; null when there is none. A chip like the
// card's others (an attachment, a flag): it sits under the text.
function PrototypeChip() {
    const prototype = useAtomValue(launcherPrototypeAtom);
    if (prototype === "") {
        return null;
    }
    return (
        <div data-launcher-prototype className="flex min-w-0 px-3 pb-2.5">
            <span className="flex h-6 min-w-0 items-center gap-1.5 rounded-[6px] bg-surface-hover pl-[9px] pr-1 text-[12px] text-secondary">
                <span title={prototype} className="min-w-0 truncate">
                    Prototype · {prototype}
                </span>
                <button
                    type="button"
                    aria-label="Remove prototype"
                    onClick={() => globalStore.set(launcherPrototypeAtom, "")}
                    className="flex flex-none cursor-pointer items-center p-[3px] text-muted hover:text-primary"
                >
                    <X size={11} aria-hidden />
                </button>
            </span>
        </div>
    );
}

// The card's body for a run (launchercard.tsx): the goal box, or for an Orchestrate started from a plan file the path and
// the table of its tasks, with the parser's error in the table's place. A canvas's Prototype chip sits with them.
export function RunCardBody({
    projectPath,
    goalRef,
    planRef,
}: {
    projectPath: string;
    goalRef: RefObject<HTMLTextAreaElement>;
    planRef: RefObject<HTMLInputElement>;
}) {
    const shape = useAtomValue(runShapeAtom);
    const start = useAtomValue(startAtom);
    const workerRoute = useAtomValue(workerRouteAtom);
    const runRoute = useAtomValue(runRouteAtom);
    const reviewerPicks = useAtomValue(reviewerPicksAtom);
    const orchestrator = shape === "orchestrator";
    return (
        <div className="flex min-w-0 flex-col">
            {orchestrator && start === "plan" ? (
                <div className="flex min-w-0 flex-col gap-2.5 px-3 pb-2.5 pt-3">
                    <PlanPane
                        projectPath={projectPath}
                        workers={{ picks: reviewerPicks, model: workersModelName(workerRoute, runRoute) }}
                        inputRef={planRef}
                    />
                </div>
            ) : (
                <GoalBox goalRef={goalRef} orchestrator={orchestrator} />
            )}
            {orchestrator ? <PrototypeChip /> : null}
        </div>
    );
}

// "A goal / A plan file", in the card's button row: where an Orchestrate starts. It sets startAtom, which the card's body and the rows' note read.
export function RunStartSwitch() {
    const start = useAtomValue(startAtom);
    return (
        <div role="group" aria-label="Start from" data-launcher-start-switch className={SEGMENT_GROUP}>
            {START_OPTIONS.map((option) => (
                <button
                    key={option}
                    type="button"
                    aria-pressed={start === option}
                    onClick={() => setStart(option)}
                    className={segmentTone(start === option)}
                >
                    {START_LABEL[option]}
                </button>
            ))}
        </div>
    );
}

// Workers at once: the stepper, with the capacity line under it when the width asks for more than the machine has room for
function RunWorkersRow() {
    const parallelism = useAtomValue(parallelismAtom);
    const cap = useWorkerCapacity();
    const extra = extraWorkers(parallelism);
    const over = overCapacity(cap, extra);
    return (
        <div className="flex flex-col gap-1.5">
            <div className="flex min-h-7 items-center gap-2.5">
                <span className={ROW_LABEL}>Workers at once</span>
                <div className="flex items-center gap-1.5">
                    <WorkerStepper
                        value={parallelism}
                        onStep={stepParallelism}
                        unsetLabel="auto"
                        unsettable
                        warn={over}
                    />
                </div>
            </div>
            {cap != null && over ? (
                <div className="flex items-start gap-1.5 text-[12px] leading-normal text-warning">
                    <CapacityWarn cap={cap} extra={extra} />
                    <span>{capacityWarnTitle(cap)}</span>
                </div>
            ) : null}
        </div>
    );
}

const QUICK_NOTE = "One fresh worker. It stops and asks if the goal turns out bigger.";

// The rows under the card, each its own: a Quick run's model; an Orchestrate's four models, Approvals and Workers at once;
// When for both (launcherwhenrow.tsx), where the After list opens under it. A line says what the start does, first. The
// low-RAM line is not here: it is the card's status line.
export function RunRows({ projectPath, channelId }: { projectPath: string; channelId: string | null }) {
    const shape = useAtomValue(runShapeAtom);
    const start = useAtomValue(startAtom);
    const prefillNote = useAtomValue(launcherPrefillNoteAtom);
    const orchestrator = shape === "orchestrator";
    return (
        <div data-launcher-run-rows className="flex min-w-0 flex-col gap-2 px-4 pt-3">
            <span className="text-[12px] leading-normal text-muted">
                {orchestrator ? startNote(start) : QUICK_NOTE}
            </span>
            {/* what the prefill left out (New run on a saved design whose board is gone): it goes with the draft */}
            {prefillNote !== "" ? (
                <span data-launcher-prefill-note className="text-[12px] leading-normal text-ink-mid">
                    {prefillNote}
                </span>
            ) : null}
            {orchestrator ? (
                <>
                    <RunModels />
                    <RunApprovals />
                    <RunWorkersRow />
                </>
            ) : (
                <div className="flex min-h-7 items-center gap-2.5">
                    <span className={ROW_LABEL}>Model</span>
                    <div className="w-[220px] min-w-0 max-w-full">
                        <LeadPicker />
                    </div>
                </div>
            )}
            <WhenRow projectPath={projectPath} channelId={channelId} />
        </div>
    );
}
