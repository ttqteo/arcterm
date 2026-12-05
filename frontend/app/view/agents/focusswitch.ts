// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A switch to another agent from the tree, the arrows, Alt+1..9 or Ctrl+Tab draws in a transition. Measured on the
// installed app (M1, 8 GB, 2026-12-05) a switch held the webview's main thread for about 0.6 s, most of it Chat mounting
// the new agent's conversation: the click or key had no answer until it was done. Now the switch's writes go in
// startTransition, so the old agent stays on screen and keys and clicks are answered while React draws the new one, and
// a held arrow draws only the agent it stops on. The tree marks the row the switch goes to at once from focusIntentAtom,
// an urgent write, so the pick is seen at the press; AgentTree clears it once the focus it names has drawn.
// jotai's useAtomValue re-renders through a useReducer dispatched inside store.set, so a write inside the transition is
// a transition update for every component that reads it.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { startTransition } from "react";
import type { AgentsViewModel } from "./agents";

/** The agent a switch is on its way to while React draws it; null when no switch is drawing. */
export const focusIntentAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

/** Runs `apply`, a switch's writes to focusIdAtom and what goes with it, in a transition, and marks `to`'s row at once.
 *  A switch to the agent already focused marks nothing: no focus change would clear the mark. */
export function switchFocus(model: Pick<AgentsViewModel, "focusIdAtom">, to: string, apply: () => void): void {
    globalStore.set(focusIntentAtom, to === globalStore.get(model.focusIdAtom) ? null : to);
    startTransition(apply);
}

/** Pure: the row the tree reads as selected. None while the centre shows a council, an Overview or a held agent in
 *  place of the terminal; otherwise the agent a switch is drawing toward, else the focused one. */
export function selectedRowId(
    intent: string | null,
    focusId: string | undefined,
    centerMode: string
): string | undefined {
    if (centerMode !== "terminal") {
        return undefined;
    }
    return intent ?? focusId;
}

/** Pure: whether the mark can go once the tree drew `drawnFocus` while the store holds `storeFocus`: the switch it named
 *  has drawn, or a later write took the focus elsewhere (a switch still drawing to the mark keeps it). */
export function intentSettled(
    intent: string | null,
    drawnFocus: string | undefined,
    storeFocus: string | undefined
): boolean {
    return intent != null && (intent === drawnFocus || intent !== storeFocus);
}
