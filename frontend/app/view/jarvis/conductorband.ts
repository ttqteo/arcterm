// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What an initiative's conductor looks like in Jarvis: the state word the Brief's row wears, and the band over the plan
// of the opened initiative (docs/superpowers/specs/2026-12-05-kael-sync-conductor-brakes-design.md, "Where it shows").
// The phase is the server's (conductor.Phase, carried on the effort summary): there is no state to keep in step here,
// only words and the one control each phase needs.
//
// Pure: no React.

import { formatAgo, type AgentVM } from "@/app/view/agents/agentsviewmodel";
import type { LineTone } from "./briefrows";
import type { EffortCardModel } from "./effortmodel";

/** The mark before a conductor's initiative in the Brief (the row's `kind` slot). */
export const CONDUCTOR_MARK = "Conductor";

/** The conductor of a card: the summary's copy (phase, landing, tab, note, the check-in's count, the baseline, and on the
 *  branch landing the branch, its base, the last sync of main and the last Merge's hold). */
export type CardConductor = NonNullable<EffortCardModel["conductor"]>;

// conductor.Phase's words (pkg/conductor/conductor.go) and what the row says for each
const WORDS: Record<string, { word: string; tone: LineTone }> = {
    kickoff: { word: "kickoff", tone: "active" },
    driving: { word: "auto", tone: "ok" },
    // the person's own brake, and a check-in waits on the person: both are theirs to answer
    paused: { word: "paused", tone: "asking" },
    checkin: { word: "check-in", tone: "asking" },
    stopping: { word: "stopping", tone: "muted" },
    finished: { word: "done", tone: "ok" },
};

/**
 * Whether an initiative waits for its Merge: its conductor finished, it lands on its own branch, the summary still holds
 * that branch, and the initiative is not done. The summary's twin of the server's conductor.Reviewing (the Merge clears
 * the branch and sets the initiative done, so the answer turns false the moment the work is merged). The ledger's phase is
 * "finished" exactly when the record's Finished flag is set, which is what the server reads.
 */
export function conductorReviewing(
    summary: Pick<CardConductor, "phase" | "landing" | "branch">,
    status?: string
): boolean {
    return (
        summary.phase === "finished" &&
        summary.landing === "branch" &&
        (summary.branch ?? "") !== "" &&
        status !== "done"
    );
}

/** The state word of a phase and its tone; an unknown phase (a newer server) shows as itself, muted. An initiative that
 *  finished on its branch and waits for its Merge is `reviewing` (conductorReviewing): the word is the person's to answer. */
export function conductorWord(phase: string, reviewing = false): { word: string; tone: LineTone } {
    if (reviewing) {
        return { word: "review", tone: "asking" };
    }
    return WORDS[phase] ?? { word: phase, tone: "muted" };
}

/** The acts of EffortConductorActCommand (pkg/conductor ActPause … ActAck). */
export type ConductorAct = "pause" | "resume" | "keep-going" | "stop" | "ack";

export type BandControl = {
    // Merge is not a conductor act: it is the Merge command (EffortMergeCommand), the one control that does not call
    // EffortConductorActCommand
    act: ConductorAct | "merge";
    label: string;
    // Stop and Merge ask first: Stop starts nothing new and winds the conductor up, Merge lands the branch in the project
    confirm?: boolean;
};

export type ConductorBandModel = {
    word: string;
    tone: LineTone;
    // what the conductor's agent is doing: its roster activity, else its state, else "not running" (its tab is gone)
    doing: string;
    // where the work lands; "" until the kickoff settles it
    lands: string;
    // when the check-in comes; "" where none is coming (no baseline yet, or the conductor is winding up or done)
    threshold: string;
    control: BandControl[];
    // the final report's text once the conductor finished; "" before
    report: string;
    // why the last Merge was held, under the Merge control; absent unless the initiative waits for its Merge and the last
    // one was held
    hold?: string;
};

const PAUSE: BandControl = { act: "pause", label: "Pause" };
const RESUME: BandControl = { act: "resume", label: "Resume" };
const KEEP_GOING: BandControl = { act: "keep-going", label: "Keep going" };
const STOP: BandControl = { act: "stop", label: "Stop", confirm: true };
const ACKNOWLEDGE: BandControl = { act: "ack", label: "Acknowledge" };
const MERGE: BandControl = { act: "merge", label: "Merge", confirm: true };

// where the work lands: main, or the initiative's own branch (its name once the hand-off opened it, and when main was last
// merged into it, which is what the person reads to know how far behind the base it is)
function landsLine(summary: CardConductor, now: number): string {
    if (summary.landing === "main") {
        return "Lands on main";
    }
    if (summary.landing !== "branch") {
        return "";
    }
    if ((summary.branch ?? "") === "") {
        return "Lands on a branch";
    }
    const synced = summary.syncedTs ?? 0;
    return synced > 0
        ? `Lands on ${summary.branch}, main merged in ${formatAgo(Math.max(0, now - synced))}`
        : `Lands on ${summary.branch}, main not merged in yet`;
}

/**
 * The band of an opened initiative. `record` is the initiative's conductor record (the report), `summary` what the
 * ledger says of it (the phase and the counts), `row` the conductor's agent on the roster (null when its tab is gone),
 * `status` the initiative's own status: an initiative the person already acknowledged is `done`, and offers no second
 * Acknowledge. `now` is the clock the branch's "main merged in <age>" reads.
 *
 * The control is the one the phase needs: Pause while it drives, Resume while it is paused, Keep going and Stop at the
 * check-in, Acknowledge once it finished on main, Merge once it finished on its branch and has not been merged (with the
 * last Merge's hold under it). A kickoff and a conductor winding up after Stop offer none.
 */
export function conductorBand(
    record: EffortConductor | undefined,
    summary: CardConductor,
    row: Pick<AgentVM, "state" | "activity"> | null,
    status?: string,
    now: number = Date.now()
): ConductorBandModel {
    const reviewing = conductorReviewing(summary, status);
    const { word, tone } = conductorWord(summary.phase, reviewing);
    const control: BandControl[] = [];
    switch (summary.phase) {
        case "driving":
            control.push(PAUSE);
            break;
        case "paused":
            control.push(RESUME);
            break;
        case "checkin":
            control.push(KEEP_GOING, STOP);
            break;
        case "finished":
            if (reviewing) {
                control.push(MERGE);
            } else if (summary.landing === "main" && status !== "done" && status !== "archived") {
                control.push(ACKNOWLEDGE);
            }
            break;
    }
    const counting = summary.phase === "driving" || summary.phase === "paused" || summary.phase === "checkin";
    const hold = reviewing ? (summary.mergeHold ?? "") : "";
    return {
        word,
        tone,
        doing: row == null ? "not running" : row.activity || row.state,
        lands: landsLine(summary, now),
        threshold:
            counting && summary.baseline > 0
                ? `Check-in at ${summary.baseline * 2} chunks (now ${summary.chunkTotal})`
                : "",
        control,
        report: summary.phase === "finished" ? (record?.report ?? "").trim() : "",
        ...(hold !== "" ? { hold } : {}),
    };
}

/** How many lines of the report the folded band shows. */
export const REPORT_FOLD_LINES = 3;

/**
 * The report as the band draws it: its first lines (always drawn) and the rest (drawn while the report is open, on its
 * own reveal). `rest` is "" for a report short enough to need no fold; the whole report is `head + "\n" + rest`.
 */
export function reportView(report: string): { head: string; rest: string } {
    const lines = report.replace(/\s+$/, "").split("\n");
    return {
        head: lines.slice(0, REPORT_FOLD_LINES).join("\n"),
        rest: lines.slice(REPORT_FOLD_LINES).join("\n"),
    };
}

/** The confirm Merge asks first: the same words the Waiting list's Merge uses, naming the branch it lands in where the band
 *  knows it (the Waiting list's item names none, so it says the project's checkout). */
export function mergeConfirm(title: string, base?: string): { title: string; message: string; confirmLabel: string } {
    return {
        title: "Merge the initiative",
        message: `Merge ${title} into ${base || "the project's checkout"}? Check and Verify run on the merged result first.`,
        confirmLabel: "Merge",
    };
}

/** The confirm Stop asks first, the one source of its words: the band's Stop and the Waiting list's
 *  (attentionrun.ts confirmStopConductor) both draw it. */
export function stopConfirm(title: string): { title: string; message: string; confirmLabel: string } {
    return {
        title: "Stop the conductor",
        message: `Stop ${title}? The conductor starts nothing new, lets live work finish, and writes its report.`,
        confirmLabel: "Stop",
    };
}
