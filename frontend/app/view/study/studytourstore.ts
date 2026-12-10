// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study tour's state (studytourview.tsx): the index of the step on show, or null while the tour is closed. A module
// atom because the dispatcher reads it to stand the Study surface's keys down while the tour shows
// (keybindings/dispatcher.ts), and buildStudyTourBindings gates on it.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";

export const studyTourAtom = atom<number | null>(null) as PrimitiveAtom<number | null>;

/** Starts the tour from its first step: the first open of the surface, and Tips' Take the tour again. */
export function startStudyTour(): void {
    globalStore.set(studyTourAtom, 0);
}

/** Ends the tour: Close, Escape, Done, and the surface unmounting under it. */
export function endStudyTour(): void {
    globalStore.set(studyTourAtom, null);
}
