// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study tour's state (studytourview.tsx): the index of the step on show, or null while the tour is closed. A module
// atom because the dispatcher reads it to stand the Study surface's keys down while the tour shows
// (keybindings/dispatcher.ts), and buildStudyTourBindings gates on it.

import { atom, type PrimitiveAtom } from "jotai";

export const studyTourAtom = atom<number | null>(null) as PrimitiveAtom<number | null>;
