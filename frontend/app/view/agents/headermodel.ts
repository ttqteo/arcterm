// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: what the agent header's one row shows and how it gives way to a narrow window
// (docs/superpowers/specs/2026-12-17-agent-header-compact-design.md, section 3), rendered by agentheader.tsx. The header's
// width level and the steps it takes as the row runs out of room, the state it reads, the model it names, the one run link
// that replaces the old lead / origin / started-runs arrows and the run menu's sections. No React, no Wave runtime.

import type { ShownState } from "./bgactivity";
import { isTerminal } from "./runmodel";
import type { RunOrigin } from "./runorigin";

// The header's width level, read from its own width: step 1 of the row's width order.
export type HeaderWidth = "wide" | "narrow";

// below this width (px) the header is narrow (the smallest window's bar with the sidebar open, a 2x2 split's cell)
export const NARROW_PX = 720;

export function headerWidth(px: number): HeaderWidth {
    if (px > 0 && px < NARROW_PX) {
        return "narrow";
    }
    // 0 is a header not laid out yet, which reads as wide until it is measured
    return "wide";
}

// The linked initiative's words after its ◇ icon: its title, or "initiative" when it has none of its own (the title is
// the agent's name). initiativeLinkText carries its own ◇ for the places that draw no icon.
export function initiativeTitle(agentName: string, effort: { title: string } | undefined): string {
    return effort == null || effort.title === agentName ? "initiative" : effort.title;
}

// The model's family, its first word: "opus 5.5" → "opus". A narrow header shows only that, save for a session
// Claude's safeguards moved to another model (`moved`): "opus" alone reads the same as the model it left.
export function modelShown(model: string, width: HeaderWidth, moved = false): string {
    if (width === "wide" || moved) {
        return model;
    }
    return model.trim().split(/\s+/)[0] ?? model;
}

// Split, Float and Fullscreen fold into the ⋯ menu below the wide level, whatever Settings says.
export function foldsIntoMore(width: HeaderWidth): boolean {
    return width !== "wide";
}

// What the row names after its state: the model (its short name when narrow), or the runtime's name while no model is
// known yet. `moved`: the safeguards moved the session, which keeps its version whole and its shield.
export function headerMetaText(
    input: { model: string | undefined; runtime: string; moved?: boolean },
    width: HeaderWidth
): { model: string; moved?: true } {
    const model = input.model?.trim();
    if (!model) {
        return { model: input.runtime };
    }
    return input.moved === true
        ? { model: modelShown(model, width, true), moved: true }
        : { model: modelShown(model, width) };
}

// What the header reads of its own box after a draw: its width, what its row runs past its edge (`rowCut`), what its
// name has cut (`nameCut`), how far the name sits below its floor (`nameLack`: 0 while it is as wide as the floor, or as
// the name itself when that is shorter), and the agent and items the draw belongs to (`key`).
export type HeaderRead = { px: number; rowCut: number; nameCut: number; nameLack: number; key: string };

// the width the name is cut down to before model and context give way (headermodel step 3)
export const NAME_FLOOR_PX = 120;

/** How far a name of `natural` width, drawn `drawn` wide, is below its floor (NAME_FLOOR_PX, or the name itself when it is
 *  shorter): the room the row has to give it back for the name to stand at its floor. */
export function nameLack(natural: number, drawn: number): number {
    return Math.max(0, Math.min(NAME_FLOOR_PX, natural) - drawn);
}

// The row's width level, and the steps it took past narrow, in the order it took them. Each step keeps the header width
// it needs to be undone (the width it was taken at, plus what the row ran past its edge then), so the steps come back in
// the reverse order and a width between two of them never flips.
export type HeaderFit = { width: HeaderWidth; needs: number[]; key: string };

// The steps past narrow: 2 the words give way to icons, 3 the name is cut (down to its floor), 4 model and context
// leave, 5 Verify and servers show as bare marks. State, the asking buttons, the view switch and ⋯ never leave.
export const HEADER_STEPS = 4;

export type HeaderSteps = { icons: boolean; nameCut: boolean; noMeta: boolean; bare: boolean };

export function headerSteps(fit: HeaderFit): HeaderSteps {
    const n = fit.needs.length;
    return { icons: n >= 1, nameCut: n >= 2, noMeta: n >= 3, bare: n >= 4 };
}

/** The full row, for an agent and its items (`key`): where every read starts for another agent or another set of items,
 *  since in the bar the width does not change and a step taken for one row would stay for the next. */
export function freshHeaderFit(key: string, px = 0): HeaderFit {
    return { width: headerWidth(px), needs: [], key };
}

/** The fit after a read; `fit` itself when nothing changed, so the header sets no state then (a set that changes
 *  nothing while a transition waits on the header drew it again without end: React error 185). One step is taken or
 *  undone per read: the draw after it reads again. */
export function nextHeaderFit(fit: HeaderFit, r: HeaderRead): HeaderFit {
    if (r.px <= 0) {
        return fit;
    }
    if (r.key !== fit.key) {
        return freshHeaderFit(r.key, r.px);
    }
    // undo, last step first, the ones the width has room for again, a pixel to spare
    let needs = fit.needs;
    while (needs.length > 0 && r.px >= needs[needs.length - 1] + 1) {
        needs = needs.slice(0, -1);
    }
    if (needs === fit.needs) {
        // the name may be cut only from step 3 on, down to its floor: before it, a cut name is as much overflow as the
        // row's own, after it only what is missing to the floor is
        const overflow = r.rowCut + (needs.length >= 2 ? r.nameLack : r.nameCut);
        if (overflow > 0.5 && needs.length < HEADER_STEPS) {
            needs = [...needs, r.px + overflow];
        }
    }
    const width = headerWidth(r.px);
    return width === fit.width && needs === fit.needs ? fit : { width, needs, key: fit.key };
}

// What the row says of the agent's state: the word, its tone, and what the dot shows. Only the dot has colour; the word
// is grey, but asking keeps the asking colour and a failed start the error's.
export type HeaderStateInput = {
    ended: boolean; // a done task's worker
    landed: boolean; // that worker's task merged
    failed: boolean; // its controller refused to start
    startError: string | undefined;
    resuming: boolean;
    asleep: boolean;
    waitingJudge: boolean;
    pausedPair: string | null;
    shown: ShownState;
    liveText: string; // the live word: asking's label, or the state's
    asking: boolean; // `liveText` is a question
};
export type HeaderState = {
    text: string;
    tone: "muted" | "asking" | "error";
    dot: ShownState | "ended" | "failed";
    error?: string; // a failed start: why, after the word
};

export function headerState(i: HeaderStateInput): HeaderState {
    if (i.ended) {
        return { text: i.landed ? "landed" : "done", tone: "muted", dot: "ended" };
    }
    if (i.failed) {
        return { text: "failed to start", tone: "error", dot: "failed", error: i.startError };
    }
    // a resume still loading reads idle, which says nothing of the load; a sleeping agent says so where it would read idle
    const idle = i.shown === "idle";
    const text =
        i.resuming && idle
            ? "resuming"
            : i.waitingJudge && idle
              ? "waiting on judge"
              : i.pausedPair != null && idle
                ? i.pausedPair
                : i.asleep && idle && !i.asking
                  ? "asleep"
                  : i.liveText;
    return { text, tone: i.asking && text === i.liveText ? "asking" : "muted", dot: i.shown };
}

export type RunRef = { oid: string; goal?: string; status: string; createdts?: number };

const shortId = (id: string) => id.slice(0, 8);

const goalLine = (goal: string | undefined) => goal?.trim().split("\n")[0] || "an untitled run";

// What the header knows about the agent's place among runs.
export type RunLinkInput = {
    // a run's worker or its final stage: the way back is the lead
    lineage?: { kind: "worker" | "stage"; leadName?: string; runTitle?: string } | null;
    // the run this agent is the session of: a lead's, or a Quick run's agent's
    ownRunId?: string | null;
    // the runs it started (startedRunsShown: cancelled ones neither counted nor listed)
    started: readonly RunRef[];
};

// What a click on the run link does.
export type RunLinkClick =
    | { kind: "lead" } // focus the lead (a worker or a stage session)
    | { kind: "open"; runId: string } // open that one run
    | { kind: "menu" } // the run menu (runMenuSections)
    | { kind: "none" }; // a worker whose lead is not in the roster

export type RunLink = {
    icon: "workflow" | "up";
    text: string; // at the wide level
    short: string; // narrow and very narrow
    mono: boolean; // the text is a run id
    title: string;
    click: RunLinkClick;
};

// The one run link, or null when the agent has nothing to do with a run. A lead (or a Quick run's agent) shows its own
// run's id even when it also started runs; the menu lists both.
export function runLink(input: RunLinkInput): RunLink | null {
    const { lineage, ownRunId, started } = input;
    if (lineage != null) {
        const lead = lineage.leadName;
        return {
            icon: "up",
            text: lead ?? lineage.runTitle ?? "no lead",
            short: "lead",
            mono: false,
            // the header cuts a long name to one line, so the title carries the whole of it
            title:
                lead != null
                    ? `Go to the lead, ${lead}`
                    : lineage.runTitle != null
                      ? `${lineage.runTitle}: the run's lead is not open`
                      : "The run's lead is not open",
            click: lead != null ? { kind: "lead" } : { kind: "none" },
        };
    }
    if (ownRunId) {
        return {
            icon: "workflow",
            text: `run ${shortId(ownRunId)}`,
            short: shortId(ownRunId),
            mono: true,
            title: "This run, the session it started from and the runs this session started",
            click: { kind: "menu" },
        };
    }
    if (started.length === 0) {
        return null;
    }
    if (started.length === 1) {
        const run = started[0];
        return {
            icon: "workflow",
            text: `run ${shortId(run.oid)}`,
            short: shortId(run.oid),
            mono: true,
            title: `A run this session started (${run.status}): ${goalLine(run.goal)}. Open it`,
            click: { kind: "open", runId: run.oid },
        };
    }
    const active = started.filter((r) => !isTerminal(r.status)).length;
    return {
        icon: "workflow",
        text: active > 0 ? `${started.length} runs · ${active} active` : `${started.length} runs`,
        short: String(started.length),
        mono: false,
        title: "Runs this session started: pick one to open",
        click: { kind: "menu" },
    };
}

// One row of the run menu: `target` null is a row that only says something (a closed session).
export type RunMenuRow = {
    label: string;
    meta: string;
    target: { kind: "run"; runId: string } | { kind: "origin"; origin: RunOrigin } | null;
};
export type RunMenuSection = { head: string; rows: RunMenuRow[] };

// The run menu, in sections: This run, Started from, Started runs (the ones still going first, as runsStartedBy sorts
// them). A section with nothing in it is left out.
export function runMenuSections(
    own: RunRef | null,
    origin: RunOrigin | null,
    started: readonly RunRef[]
): RunMenuSection[] {
    const sections: RunMenuSection[] = [];
    if (own != null) {
        sections.push({
            head: "This run",
            rows: [
                {
                    label: `run ${shortId(own.oid)} · ${goalLine(own.goal)}`,
                    meta: own.status,
                    target: { kind: "run", runId: own.oid },
                },
            ],
        });
    }
    if (origin != null) {
        sections.push({
            head: "Started from",
            rows: [
                origin.kind === "gone"
                    ? { label: "a closed session", meta: "closed", target: null }
                    : { label: origin.name, meta: "session", target: { kind: "origin", origin } },
            ],
        });
    }
    const others = started.filter((r) => r.oid !== own?.oid);
    if (others.length > 0) {
        sections.push({
            head: "Started runs",
            rows: others.map((r) => ({
                label: goalLine(r.goal),
                meta: r.status,
                target: { kind: "run", runId: r.oid },
            })),
        });
    }
    return sections;
}
