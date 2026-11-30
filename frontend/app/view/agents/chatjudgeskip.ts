// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Skip judge in the working agent's composer: while the agent's pair relays, the person can send one message with the
// judge off, and the agent's reply to it is kept from the judges (agentpair.SkipNext). These are the pure rules; the
// switch and the call are chatjudgeskipstore.ts's.

/** Pure: whether the composer offers Skip judge, the agent being its pair's working agent (role) in a pair that relays.
 *  A stopped pair relays nothing (a message to its working agent ends the round), and a judge's replies are the pair's
 *  own business. */
export function offersJudgeSkip(of: { pair: Pick<PairInfo, "state">; role: string } | null): boolean {
    return of != null && of.role === "worker" && of.pair.state === "relaying";
}

/** Pure: whether a sent text is a message the skip rides: a plain message the agent answers with a reply. A `!` command
 *  and a /command get no reply of the agent's, so the skip waits for the next plain message. */
export function skipRides(sent: string, bash: boolean): boolean {
    return !bash && !sent.trimStart().startsWith("/") && sent.trim() !== "";
}
