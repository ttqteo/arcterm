// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The one initiative picker Save for later and its toast's Move to… share (plan 2026-12-17-save-to-initiative.md, decision
// 8). A save of a passage (Chat's right-click menu) and a save of a design (the Handoff card, the Approve card) both ask
// "which initiative?" at a point on the screen, and the card that asked has folded away, or its menu closed, by the time a
// toast's Move to… is pressed: so the picker has one host in the cockpit root (laterpickerhost.tsx) that reads this store,
// and an asker gets a promise of the pick. A pick is the initiative's oref or "new"; null is a picker closed with none.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";

/** What the picker is asked: "save" lists the initiatives with "+ New initiative from this session"; "move" leaves out the
 *  ones in `excluding` (the one the chunk is in) and has no New row. `at` is the viewport point it opens at; `project` the
 *  agent's project, whose initiatives come first. */
export interface LaterPickerAsk {
    mode: "save" | "move";
    at: { x: number; y: number };
    project: string;
    excluding?: readonly string[];
}

/** The picker as the host draws it. `open` goes false the moment it is answered, while its reveal plays out: it stays mounted
 *  until the next ask replaces it. */
export interface LaterPickerState {
    id: number;
    ask: LaterPickerAsk;
    open: boolean;
}

export const laterPickerAtom = atom<LaterPickerState | null>(null) as PrimitiveAtom<LaterPickerState | null>;

let nextId = 1;
// the resolver of each ask not yet answered: a picker that is closed but still on screen takes a press or Enter, and a
// second pick in that time would save (or move) the item twice, so an answer counts once
const waiting = new Map<number, (pick: string | null) => void>();

/** Opens the picker and resolves with the pick (an initiative's oref, or "new"), or null when it is closed with none. An
 *  ask made while another is open closes that one first (null): there is one picker. */
export function pickInitiative(ask: LaterPickerAsk): Promise<string | null> {
    const open = globalStore.get(laterPickerAtom);
    if (open != null && open.open) {
        settleLaterPicker(open.id, null);
    }
    const id = nextId++;
    return new Promise<string | null>((resolve) => {
        waiting.set(id, resolve);
        globalStore.set(laterPickerAtom, { id, ask, open: true });
    });
}

/** The answer to ask `id`: a pick, or null for a close. Only the first counts; a later one (a second press while the picker
 *  reveals out) and one for an ask that was replaced are dropped. */
export function settleLaterPicker(id: number, pick: string | null): void {
    const resolve = waiting.get(id);
    if (resolve == null) {
        return;
    }
    waiting.delete(id);
    const state = globalStore.get(laterPickerAtom);
    if (state != null && state.id === id) {
        globalStore.set(laterPickerAtom, { ...state, open: false });
    }
    resolve(pick);
}
