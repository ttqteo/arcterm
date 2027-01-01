// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Which of the waiting things (attentionAtom) count outside the Brief. The menu bar icon, its popover and Sprout count
// the urgent ones of this machine; the rest of this machine's can wait, and another machine's are left out: the vault
// carries initiatives between machines, and their due chunks and reports with them. The Brief lists them all, another
// machine's under a fold of their own. Pure.

// The kinds that are urgent: an agent or a run is stopped until you act (spec 2026-12-17-sidecar-simple-design.md, "What is
// urgent"). Everything else, and any kind not named here, can wait.
const URGENT_KINDS = new Set([
    "ask",
    "escalation",
    "dag-gate",
    "dag-blocked",
    "plan-review",
    "run-unverified",
    "run-land-held",
    "run-queue-blocked",
]);

/**
 * Whether an AttentionItem of this kind is urgent, so it counts on the menu bar icon, on Sprout and in Sidecar's number.
 * The slow kinds (`chunk-due`, `learn-proposal`, `session-ideas`, `council`, `bug-reports`, `clean-slate`,
 * `worker-orphan`, every `initiative-*`) and a kind added later `can wait`: a new kind never takes the number until it is
 * named here.
 */
export function isUrgentKind(kind: string): boolean {
    return URGENT_KINDS.has(kind);
}

export interface Waits {
    urgent: AttentionItem[];
    slow: AttentionItem[];
}

/** This machine's waiting things, each part in the list's order. One whose machine nothing names counts as this one's. */
export function waitsHere(items: readonly AttentionItem[] | null | undefined): Waits {
    const urgent: AttentionItem[] = [];
    const slow: AttentionItem[] = [];
    for (const item of items ?? []) {
        if (item.elsewhere) {
            continue;
        }
        (isUrgentKind(item.kind) ? urgent : slow).push(item);
    }
    return { urgent, slow };
}

/** The title of Sprout's popup: what is urgent is waiting on you, the rest can wait. */
export function waitsTitle(urgent: number, slow: number): string {
    if (urgent === 0 && slow === 0) {
        return "Nothing waiting on you";
    }
    const parts = [urgent > 0 ? `${urgent} waiting on you` : "", slow > 0 ? `${slow} can wait` : ""];
    return parts.filter((p) => p !== "").join(" · ");
}
