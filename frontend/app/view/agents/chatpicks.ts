// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A /model or /effort that worked, read off the line Claude Code prints for it. Chat draws no card for one: the model
// chip under the box names the new model and effort at once, ahead of the hooks, which name them only once a reply
// ran on them. Anything else either command prints (an unknown model, a warning) keeps its card. Pure, and part of the
// phone page's bundle (remoteprojectors.ts).

import type { AgentEntry, ShellResult } from "./agentsviewmodel";

// "Set model to `Opus 5.6` and saved as your default for new sessions"; an older Claude Code wrote no backticks
const MODEL_SET = /^Set model to (?:`([^`]+)`|(.+?))(?: and saved as .*| for this session.*)?$/;
// "Set effort level to high (saved as your default for new sessions): …", "Effort level set to auto …"
const EFFORT_SET = /^(?:Set effort level to|Effort (?:level )?set to) ([A-Za-z]+)\b.*$/;

export type Pick = { kind: "model" | "effort"; value: string };

/** What a command set, or null when it is neither command, has printed nothing yet, or printed more than the one line. */
export function pickOf(c: { name: string; shell?: ShellResult }): Pick | null {
    if (c.shell == null || c.shell.error !== "") {
        return null;
    }
    const line = c.shell.output.trim();
    if (c.name === "/model") {
        const m = MODEL_SET.exec(line);
        return m == null ? null : { kind: "model", value: (m[1] ?? m[2]).trim() };
    }
    if (c.name === "/effort") {
        const m = EFFORT_SET.exec(line);
        return m == null ? null : { kind: "effort", value: m[1].toLowerCase() };
    }
    return null;
}

export interface StandingPicks {
    model?: string;
    effort?: string;
}

/**
 * The model and effort picked that the hooks have not reported yet. A pick stands until a reply follows it; while that
 * reply's turn still runs (`working`) it stands on, since the hook that names the new model comes after the reply's
 * first text. The newest pick of each kind wins.
 */
export function standingPicks(entries: readonly AgentEntry[] | undefined, working: boolean): StandingPicks {
    const out: StandingPicks = {};
    let replied = false;
    for (let i = (entries?.length ?? 0) - 1; i >= 0; i--) {
        const e = entries[i];
        if (e.kind === "message" || e.kind === "action") {
            if (!working) {
                break;
            }
            replied = true;
        } else if (e.kind === "user" && replied) {
            // the turn this message began is the one running: a pick above it is still unreported only if no reply came
            // between the two, which the next pass of the loop finds out
            working = false;
        } else if (e.kind === "command") {
            const pick = pickOf(e);
            if (pick != null && out[pick.kind] == null) {
                out[pick.kind] = pick.value;
            }
        }
    }
    return out;
}
