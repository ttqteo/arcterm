// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// A new note in one press, from the rail's Note button or Mod+Shift+N: the Note panel beside the rail (notepanel.tsx),
// as Translate's, a box saved as it is typed. Float hides the rail, so there the same press opens Search's Notes with a
// new note in its right pane (command-palette.tsx reads and clears paletteNewNoteAtom as it opens). The panel and
// Translate share the corner: opening one closes the other.

import { globalStore } from "@/app/store/jotaiStore";
import { floatModeAtom } from "@/app/view/agents/floatstore";
import { closeTranslate, translateOpenAtom } from "@/app/view/agents/translatestore";
import { atom, type PrimitiveAtom } from "jotai";

type PaletteModel = { paletteOpenAtom: PrimitiveAtom<boolean> };

export const paletteNewNoteAtom = atom(false) as PrimitiveAtom<boolean>;

// whether the rail's Note panel is up
export const noteOpenAtom = atom(false) as PrimitiveAtom<boolean>;

// A note the panel could not write as it closed: the next open brings it back instead of an empty box.
export interface NoteRescue {
    id: string | null;
    text: string;
}
export const noteRescueAtom = atom<NoteRescue | null>(null) as PrimitiveAtom<NoteRescue | null>;

export function closeNote(): void {
    globalStore.set(noteOpenAtom, false);
}

export function openNewNote(model: PaletteModel): void {
    if (globalStore.get(floatModeAtom)) {
        globalStore.set(paletteNewNoteAtom, true);
        globalStore.set(model.paletteOpenAtom, true);
        return;
    }
    if (globalStore.get(noteOpenAtom)) {
        closeNote();
        return;
    }
    closeTranslate();
    globalStore.set(noteOpenAtom, true);
}

// The Notes list, from the Open on Chat's "Added to Notes" toast and the panel's All notes: it lists newest first with
// an empty query, so the note just added is the selected row and its preview shows.
export const paletteNotesListAtom = atom(false) as PrimitiveAtom<boolean>;

export function openNotesList(model: PaletteModel): void {
    globalStore.set(paletteNotesListAtom, true);
    globalStore.set(model.paletteOpenAtom, true);
}

// Translate opening takes the corner; entering or leaving Float hides the rail the panel sits beside
globalStore.sub(translateOpenAtom, () => {
    if (globalStore.get(translateOpenAtom)) {
        closeNote();
    }
});
globalStore.sub(floatModeAtom, closeNote);
