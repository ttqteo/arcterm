// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A judge's answer to the question card its working agent waits on (wshrpc.PairAskPick, read by wavesrv from the
// judge's arc-answer block): which pick belongs to the card on screen, what it pre-fills, and the line under each
// question that says what the judge chose and why. The card pre-fills and the person submits: nothing here sends.

import type { AgentAskQuestion } from "./agentsviewmodel";

/** Pure: the judge's pick for the ask askId of the working agent agentId, from the active pairs; null when no live pair
 *  of that agent has one for this very card (a pick for an earlier card answers nothing). */
export function pickForAsk(pairs: readonly PairInfo[], agentId: string, askId: string | undefined): PairAskPick | null {
    if (!askId) {
        return null;
    }
    for (const p of pairs) {
        if (p.worker.tab === agentId && p.state !== "ended" && p.askpick?.askid === askId) {
            return p.askpick;
        }
    }
    return null;
}

export type AskFill = { sel: Record<number, Set<number>>; texts: Record<number, string> };

/** Pure: the card's answers with the judge's pick filled in. A question the person already answered (an option picked
 *  or words typed) keeps their answer, and one the judge left to the person stays empty; an option the card does not
 *  have is skipped. null when the pick fills nothing new. */
export function fillFromPick(
    pick: PairAskPick,
    questions: readonly AgentAskQuestion[],
    sel: Record<number, Set<number>>,
    texts: Record<number, string>
): AskFill | null {
    const next: AskFill = { sel: { ...sel }, texts: { ...texts } };
    let changed = false;
    for (const a of pick.answers ?? []) {
        const q = questions[a.question];
        if (q == null || a.person) {
            continue;
        }
        if ((sel[a.question]?.size ?? 0) > 0 || (texts[a.question] ?? "").trim() !== "") {
            continue;
        }
        const n = q.options?.length ?? 0;
        const opts = (a.options ?? []).filter((oi) => oi >= 0 && oi < n);
        if (opts.length > 0 && (q.multiSelect || opts.length === 1)) {
            next.sel[a.question] = new Set(opts);
            changed = true;
        } else if ((a.text ?? "").trim() !== "") {
            next.texts[a.question] = a.text!.trim();
            changed = true;
        }
    }
    return changed ? next : null;
}

/** Pure: the line under each question the judge answered, by question index: "⚖ <judge>: <why>", or that it left the
 *  question to the person. Vietnamese words when the card is in Vietnamese. */
export function pickNotes(pick: PairAskPick, vi: boolean): Record<number, string> {
    const out: Record<number, string> = {};
    const name = pick.judgename || "Judge";
    for (const a of pick.answers ?? []) {
        const why = (a.why ?? "").trim();
        if (a.person) {
            const left = vi ? `${name} để bạn quyết` : `${name} leaves this to you`;
            out[a.question] = `⚖ ${left}${why ? `: ${why}` : ""}`;
        } else {
            const picked = vi ? `${name} chọn` : `${name} picks`;
            out[a.question] = `⚖ ${picked}${why ? `: ${why}` : ""}`;
        }
    }
    return out;
}

/** the picks already pre-filled, so a card the person changed is not filled again on the next render: by agent, card
 *  and the judge's reply */
const filled = new Set<string>();

/** Pure but for the memory of what was filled: whether the pick for this card was filled already, marking it filled. */
export function firstFill(agentId: string, pick: PairAskPick): boolean {
    const key = `${agentId}\u0000${pick.askid}\u0000${pick.ts}`;
    if (filled.has(key)) {
        return false;
    }
    filled.add(key);
    return true;
}
