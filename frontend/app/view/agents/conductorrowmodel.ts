// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A conductor's row in the Agent tree: its compass mark, the word beside its name and the count line under it, per the
// phase of the initiative's conductor (docs/superpowers/specs/2026-12-16-kael-sync-conductor-tree-row-design.md, D7 and
// D8). The phase is the server's (conductor.Phase, carried on the effort summary): there is no state kept here, only what
// the row says for each. Pure: no React, no jotai, no RPC.

import { conductorReviewing } from "@/app/view/jarvis/conductorband";
import type { AgentVM } from "./agentsviewmodel";
import { kickoffHandedOff, type BrainstormFile } from "./brainstormmodel";
import type { LeadMarkTone } from "./leadcardmodel";

/** What the conductor's own session is doing, off its agent's state (agent.state === "asking" / "working"). */
export type ConductorSession = { asking: boolean; acting: boolean };

export type ConductorRowView = {
    // the compass: LEAD_MARK_CLASS names the tone, `pulse-dot` is the pulse
    mark: { tone: LeadMarkTone; pulse: boolean };
    // beside the name; the band and the Waiting on you cards already say paused, stopping and review
    word?: "check-in";
    // the count line under the name; absent until the summary has loaded and while it holds no conductor. done: it leads
    // with a check. detail: the next chunk, for the count's tooltip.
    line?: { text: string; tone: "muted" | "warning" | "success"; done: boolean; detail?: string };
    // takes the wash an asking row wears
    tint: boolean;
};

// kickoff and driving, no summary yet and an unknown phase follow the session, the way leadMark tones a lead: asking and
// acting pulse, a run still live under the row keeps a still green mark, and nothing at all is muted
function sessionMark(session: ConductorSession, live: boolean): ConductorRowView["mark"] {
    if (session.asking) {
        return { tone: "warning", pulse: true };
    }
    if (session.acting) {
        return { tone: "working", pulse: true };
    }
    return live ? { tone: "working", pulse: false } : { tone: "muted", pulse: false };
}

const STILL_MUTED: ConductorRowView["mark"] = { tone: "muted", pulse: false };

// `D/T chunks` as the Brief counts them, and the next chunk as the detail when there is one
function countLine(summary: EffortSummary, withDetail: boolean): NonNullable<ConductorRowView["line"]> {
    const line: NonNullable<ConductorRowView["line"]> = {
        text: `${summary.done}/${summary.total} chunks`,
        tone: "muted",
        done: false,
    };
    if (withDetail && summary.activechunk) {
        line.detail = summary.activechunk;
    }
    return line;
}

/**
 * The row of a conductor. `summary` is its initiative's (undefined while none is loaded, or when it holds no conductor),
 * `session` what its own agent is doing, `live` whether a run nested under it is not complete (ConductorFold.live).
 */
export function conductorRowView(
    summary: EffortSummary | undefined,
    session: ConductorSession,
    live: boolean
): ConductorRowView {
    const conductor = summary?.conductor;
    if (summary == null || conductor == null) {
        return { mark: sessionMark(session, live), tint: false };
    }
    switch (conductor.phase) {
        case "kickoff":
            return {
                mark: sessionMark(session, live),
                line: { text: "kickoff", tone: "muted", done: false },
                tint: false,
            };
        case "driving":
            return { mark: sessionMark(session, live), line: countLine(summary, true), tint: false };
        case "checkin":
            // the plan outgrew its baseline and waits on the person. The conductor's own question wins over the word.
            return {
                mark: { tone: "warning", pulse: false },
                ...(session.asking ? {} : { word: "check-in" as const }),
                line: {
                    text: `plan grew from ${conductor.baseline} to ${conductor.chunktotal} chunks`,
                    tone: "warning",
                    done: false,
                },
                tint: true,
            };
        case "paused":
        case "stopping":
            return { mark: STILL_MUTED, line: countLine(summary, true), tint: false };
        case "finished":
            if (conductorReviewing(conductor, summary.status)) {
                // it waits for its Merge: the person's to answer, so not yet a success
                return { mark: STILL_MUTED, line: countLine(summary, false), tint: false };
            }
            return {
                mark: { tone: "success", pulse: false },
                line: { text: `${summary.done}/${summary.total} chunks done`, tone: "success", done: true },
                tint: false,
            };
        default:
            // a phase a newer server added: shown as the plain count, the session's mark
            return { mark: sessionMark(session, live), line: countLine(summary, false), tint: false };
    }
}

/**
 * Which of its two lines a conductor's row draws: the brainstorm's (BrainstormTreeLine, the kickoff's question or its
 * `in progress`) and the count (ConductorCount), given the brainstorm attached to its tab. Nothing clears
 * `session:brainstorm` once Hand off went through, so a conductor that had a kickoff keeps its file for the whole
 * initiative: a kickoff handed off says nothing more, and the row is back to its count. A kickoff still open is the
 * brainstorm's alone (the count would read `kickoff` beside it); any other brainstorm sits beside the count.
 */
export function conductorLines(f: BrainstormFile | null): { brainstorm: boolean; count: boolean } {
    if (f == null || kickoffHandedOff(f)) {
        return { brainstorm: false, count: true };
    }
    return { brainstorm: true, count: f.kickoff == null };
}

/**
 * The key that says when the conductors' summaries are worth reloading: one entry per conductor (an agent with
 * `conductor` set and an initiative), naming its tab, its initiative and whether it is working. So it changes when a
 * conductor joins or leaves, or starts or ends a turn (the conductor writes chunk statuses, notes and new chunks in its
 * turns, so a turn's end is when the count moves), and stays put for any other change on the roster. "" when the roster
 * holds no conductor. Entries are sorted, so the roster reordering its agents by state is no change.
 */
export function conductorReloadKey(
    agents: readonly Pick<AgentVM, "id" | "conductor" | "effortId" | "state">[]
): string {
    return agents
        .filter((a) => a.conductor === true && a.effortId != null && a.effortId !== "")
        .map((a) => `${a.id}:${a.effortId}:${a.state === "working" ? "working" : "still"}`)
        .sort()
        .join("|");
}
