// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the person just did to an initiative (pause, archive, pin), drawn over the lists the Brief reads until a list
// that can know about it has come in. A press shows at once; a refusal takes it back. Pure: effortstore.ts writes the
// atom, briefingstore.ts and effortstore.ts read their lists through it.

import { atom, type PrimitiveAtom } from "jotai";

// one press's change: to the initiative's status, or to its pin. A press on the same initiative and field replaces it.
export type EffortOverlay = {
    id: number;
    oref: string;
    status?: string;
    pinnedts?: number;
    updatedts?: number; // the server's stamp, known once it answered: what the lists sort by
    // when the server had answered (ms). A list asked for before then may not hold the change, so the overlay still
    // covers it; one asked for since does, and is read as it came. Unset while the write is on its way.
    settledAt?: number;
};

export const effortOverlaysAtom = atom<EffortOverlay[]>([]) as PrimitiveAtom<EffortOverlay[]>;

const isStatus = (o: EffortOverlay) => o.status != null;

// the press replaces what an earlier one said of the same field
export function pressOverlay(list: EffortOverlay[], next: EffortOverlay): EffortOverlay[] {
    return [...list.filter((o) => o.oref !== next.oref || isStatus(o) !== isStatus(next)), next];
}

// The server took it. `said` is what its answer holds, where that differs from the guess at the press. An id that is
// gone belongs to a press that a later one replaced: nothing to settle.
export function settleOverlay(
    list: EffortOverlay[],
    id: number,
    at: number,
    said: Pick<EffortOverlay, "status" | "pinnedts" | "updatedts"> = {}
): EffortOverlay[] {
    return list.map((o) => (o.id === id ? { ...o, ...said, settledAt: at } : o));
}

export function dropOverlay(list: EffortOverlay[], id: number): EffortOverlay[] {
    return list.filter((o) => o.id !== id);
}

// the overlays a list asked for at `askedAt` still needs
function due(list: EffortOverlay[], askedAt: number): EffortOverlay[] {
    return list.filter((o) => o.settledAt == null || askedAt < o.settledAt);
}

function patched(e: EffortSummary, overlays: EffortOverlay[]): EffortSummary {
    let out = e;
    for (const o of overlays) {
        if (o.oref !== e.oref) {
            continue;
        }
        out = {
            ...out,
            ...(o.status != null ? { status: o.status } : {}),
            ...(o.pinnedts != null ? { pinnedts: o.pinnedts } : {}),
            ...(o.updatedts != null ? { updatedts: o.updatedts } : {}),
        };
    }
    return out;
}

// The initiatives of one of the two lists with the overlays on: `live` wants the open ones, else the archived ones.
// A row that an overlay moved to the other list leaves this one, and one it moved here is taken from `other`. The same
// array comes back when nothing is laid over it, so a reader keyed on it does not draw again.
export function overlaidEfforts(
    own: EffortSummary[],
    askedAt: number,
    other: EffortSummary[],
    overlays: EffortOverlay[],
    live: boolean
): EffortSummary[] {
    const on = due(overlays, askedAt);
    if (on.length === 0) {
        return own;
    }
    const belongs = (e: EffortSummary) => (e.status === "archived") !== live;
    const held = new Set(own.map((e) => e.oref));
    const moved = other.filter((e) => !held.has(e.oref) && on.some((o) => o.oref === e.oref && isStatus(o)));
    return [...own, ...moved].map((e) => patched(e, on)).filter(belongs);
}
