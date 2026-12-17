// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The run launcher's When row (docs/superpowers/specs/2026-11-16-run-start-choice-design.md, "The launcher row"; its place
// and look are section 8 of 2026-12-17-new-agent-task-card-design.md): three buttons, Run now, After run… and Queue, the
// one Jarvis suggests tagged, its reason on a line under them, and for After the project's live runs to tick, which open
// under the reason on the spring. The state and its words are launcherwhen.ts; the suggestion is asked here, once when
// the row appears and again 400 ms after the goal, the plan, the project or the spec changes. Start never waits for it:
// until an answer lands the row reads Run now.
//
// It is the last of the labelled rows under the card (launcherrunfields.tsx RunRows): the label has the width every row's
// label has, so the controls line up down the rows. The segmented buttons and the label are exported for those rows.

import { springReveal } from "@/app/element/motiontokens";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";
import {
    checkRunStart,
    launcherGoalAtom,
    launcherSpecPathAtom,
    launcherWhenAtom,
    markRunStartChecking,
    pickWhen,
    tickWhen,
} from "./launcherstore";
import { reasonLines, runNote, suggestedChoice, type WhenChoice } from "./launcherwhen";
import { planPathAtom, runShapeAtom, startAtom } from "./runconfigstore";

// how long the goal, plan, project or spec must sit still before the suggestion is asked again
const CHECK_PAUSE_MS = 400;

// the label of a row under the card
export const ROW_LABEL = "w-28 shrink-0 text-[12.5px] text-muted";
// a group of segmented buttons (When, Approvals, the card's "A goal / A plan file"): one tone for the group and one for a
// button, the picked one grey like every selection
export const SEGMENT_GROUP = "flex w-fit flex-wrap gap-0.5";
export function segmentTone(on: boolean): string {
    return cn(
        "inline-flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2.5 text-[12.5px]",
        on ? "bg-surface-selected font-semibold text-primary" : "text-muted hover:bg-surface-hover hover:text-primary"
    );
}

const CHOICES: { id: WhenChoice; label: string; hint: string }[] = [
    { id: "now", label: "Run now", hint: "Start the run at once" },
    { id: "after", label: "After run…", hint: "Wait until the runs you pick have landed, then start" },
    { id: "queue", label: "Queue", hint: "Start when there is room under the cap on active runs" },
];

function AfterList() {
    const when = useAtomValue(launcherWhenAtom);
    const live = when.suggestion?.live ?? [];
    if (live.length === 0) {
        return (
            <span data-when-list="empty" className="block pl-2.5 text-[12px] leading-[1.5] text-muted">
                {when.checking ? "Reading the live runs…" : "No live run in this project to wait for."}
            </span>
        );
    }
    return (
        <div
            role="group"
            aria-label="Runs to wait for"
            data-when-list
            className="flex max-h-[168px] flex-col gap-px overflow-y-auto rounded-[8px] border border-border bg-surface p-1"
        >
            {live.map((run) => {
                const on = when.ticked.includes(run.runid);
                const note = runNote(run);
                return (
                    <label
                        key={run.runid}
                        data-when-run={run.runid}
                        data-when-held={run.held ? "" : undefined}
                        title={run.held ? (run.heldreason ?? "") : undefined}
                        className={cn(
                            "flex min-w-0 items-start gap-2 rounded-[6px] px-2 py-1.5",
                            run.held ? "cursor-not-allowed" : "cursor-pointer hover:bg-surface-hover"
                        )}
                    >
                        <input
                            type="checkbox"
                            checked={on}
                            disabled={run.held}
                            onChange={() => tickWhen(run.runid)}
                            className="m-0 mt-[3px] h-[13px] w-[13px] shrink-0 cursor-[inherit] accent-accent"
                        />
                        <span className="flex min-w-0 flex-col leading-[1.4]">
                            <span className={cn("truncate text-[12.5px]", run.held ? "text-muted" : "text-primary")}>
                                {run.title}
                            </span>
                            {note !== "" ? (
                                <span data-when-run-note className="truncate text-[11.5px] text-muted">
                                    {note}
                                </span>
                            ) : null}
                        </span>
                    </label>
                );
            })}
        </div>
    );
}

/** The When row. `projectPath` is the picked project's folder (no check without one); `channelId` is its channel when it
 *  has one, which the suggestion may use to name the project. */
export function WhenRow({ projectPath, channelId }: { projectPath: string; channelId: string | null }) {
    const when = useAtomValue(launcherWhenAtom);
    const shape = useAtomValue(runShapeAtom);
    const start = useAtomValue(startAtom);
    const goal = useAtomValue(launcherGoalAtom);
    const planPath = useAtomValue(planPathAtom);
    const specPath = useAtomValue(launcherSpecPathAtom);
    const reduce = useReducedMotion();
    // a plan start is named by its plan and has no goal (launchGoal)
    const planStart = shape === "orchestrator" && start === "plan";
    const goalText = planStart ? "" : goal.trim();
    const plan = planStart ? planPath.trim() : "";
    const lines = reasonLines(when);
    const suggested = suggestedChoice(when);

    // the first ask goes out as the row appears (the dialog opening on a run), later ones after the pause
    const first = useRef(true);
    useEffect(() => {
        if (projectPath === "") {
            return;
        }
        const pause = first.current ? 0 : CHECK_PAUSE_MS;
        first.current = false;
        // read Checking… at once, and drop an answer still on its way: it is for what was there before
        markRunStartChecking();
        const timer = setTimeout(() => {
            fireAndForget(() =>
                checkRunStart({
                    projectpath: projectPath,
                    goal: goalText,
                    ...(channelId != null ? { channelid: channelId } : {}),
                    ...(plan !== "" ? { planpath: plan } : {}),
                    ...(specPath !== "" ? { specpath: specPath } : {}),
                })
            );
        }, pause);
        return () => clearTimeout(timer);
    }, [projectPath, channelId, goalText, plan, specPath]);

    return (
        <div data-launcher-when className="flex shrink-0 items-start gap-2.5">
            <span className={cn(ROW_LABEL, "leading-7")}>When</span>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div role="group" aria-label="When" className={SEGMENT_GROUP}>
                    {CHOICES.map((c) => (
                        <button
                            key={c.id}
                            type="button"
                            data-when-choice={c.id}
                            aria-pressed={when.choice === c.id}
                            title={suggested === c.id ? `${c.hint} (Jarvis suggests it)` : c.hint}
                            onClick={() => pickWhen(c.id)}
                            className={segmentTone(when.choice === c.id)}
                        >
                            {c.label}
                            {suggested === c.id ? (
                                <span
                                    data-when-suggested
                                    className="rounded-full bg-pill px-1.5 text-[10px] font-medium leading-[15px] text-ink-mid"
                                >
                                    Jarvis
                                </span>
                            ) : null}
                        </button>
                    ))}
                </div>
                {lines.length > 0 ? (
                    <div data-when-reason className="flex flex-col gap-0.5 pl-2.5 text-[12px] leading-[1.5] text-muted">
                        {lines.map((line, i) => (
                            <span key={i}>{line}</span>
                        ))}
                    </div>
                ) : null}
                {/* the After list opens and closes on the spring; under reduced motion it is there at once */}
                <AnimatePresence initial={false}>
                    {when.choice === "after" ? (
                        <motion.div
                            key="after"
                            variants={springReveal}
                            initial={reduce ? false : "initial"}
                            animate="animate"
                            exit="exit"
                            className="overflow-hidden"
                        >
                            <AfterList />
                        </motion.div>
                    ) : null}
                </AnimatePresence>
            </div>
        </div>
    );
}
