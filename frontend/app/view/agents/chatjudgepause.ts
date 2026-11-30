// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The judge's ⏸ / ▶ in the working agent's composer: while the agent's pair relays, ⏸ pauses the judge for the whole pair
// (agentpair.Manager.Pause); while it is stopped, ▶ lets it relay again. A plain message sent while the pair is stopped
// ends the round as it reaches the agent (agentpair.Manager.WorkerMessage), so the turn that answers it is never drawn
// inside the round. These are the pure rules; the composer makes the calls.

type PairOf = { pair: Pick<PairInfo, "id" | "state" | "stopreason">; role: string } | null;

/** What the composer's judge button does for the agent, null when it shows none: the agent is not the working agent of a
 *  pair, the pair ended, or it stopped with no judge left (▶ would stop it again; ⚖ under a reply pairs a new one).
 *  `paused` is a stopped pair, whatever stopped it: the button resumes it. */
export function judgePauseOf(of: PairOf): { pairId: string; paused: boolean } | null {
    if (of == null || of.role !== "worker") {
        return null;
    }
    const { id, state, stopreason } = of.pair;
    if (state === "relaying") {
        return { pairId: id, paused: false };
    }
    if (state === "stopped" && stopreason !== "judges-gone") {
        return { pairId: id, paused: true };
    }
    return null;
}

/** Pure: whether a sent text is a message the agent answers with a reply. A `!` command and a /command get none. */
export function plainMessage(sent: string, bash: boolean): boolean {
    return !bash && !sent.trimStart().startsWith("/") && sent.trim() !== "";
}

/** Pure: whether sending `sent` ends the agent's judge round: it is the working agent of a stopped pair and the message is
 *  a plain one. */
export function sendEndsRound(of: PairOf, sent: string, bash: boolean): boolean {
    return of != null && of.role === "worker" && of.pair.state === "stopped" && plainMessage(sent, bash);
}
