// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Chat bubble's open windows (chatbubble.ts): which bubble's chat window is open over the board. Kept in memory only: an
// app restart shows the split, as Focus board's kept layout does (boardfocusstore.ts).

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { toggleOpen } from "./chatbubble";

export const bubbleOpenAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

/** A click on a bubble: its window opens, or folds when it is open; opening one folds any other. */
export function toggleBubble(id: string): void {
    globalStore.set(bubbleOpenAtom, toggleOpen(globalStore.get(bubbleOpenAtom), id));
}

/** The Fold button: back to the bubble. */
export function foldBubble(id: string): void {
    const open = globalStore.get(bubbleOpenAtom);
    if (open.has(id)) {
        const next = new Set(open);
        next.delete(id);
        globalStore.set(bubbleOpenAtom, next);
    }
}
