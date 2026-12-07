// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: the words of the mark an agent's header and Chat's model chip carry while Claude's safeguards have moved its
// session to another model (AgentStatusData.safeguard, read off the transcript by the Claude hook). Claude Code does it
// on a second flag, for the rest of the session, and says so only once in its terminal; the header's model alone reads
// "opus" in a narrow header either way, so the session's work since then looked like the launch model's.

import { modelChipLabel } from "./chatfootermodel";

function clock(ts: number): string {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** The mark's tooltip: which model the safeguards moved the session from and to, and when. */
export function safeguardNote(sw: AgentSafeguardSwitch): string {
    const from = sw.from ? modelChipLabel(sw.from) : "its model";
    const to = modelChipLabel(sw.to);
    const when = sw.ts > 0 ? ` at ${clock(sw.ts)}` : "";
    return `Claude's safeguards flagged this session and moved it from ${from} to ${to}${when}. Every turn since runs on ${to}.`;
}
