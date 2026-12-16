// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The folded turns of Chat (chatfold.ts) the person opened, per conversation: the keys of the folds they pressed open
// (chatfold.ts foldStoreKey: the turn's first entry index less the window's offset, plus `.n` for the n-th side of a turn a
// card split). Module level, as every surface but Agent unmounts on a switch, so an opened turn stays open while the person
// stays in that Chat; kept for the app's life, not stored (the spec's decision 9). The scope is the agent's id, else the
// conversation's place id. The pattern of judgefoldstore.ts.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, useAtomValue } from "jotai";
import { atomFamily } from "jotai/utils";

const NONE: ReadonlySet<string> = new Set();

// the keys opened in one conversation
const openFoldsAtom = atomFamily((_scope: string) => atom<ReadonlySet<string>>(NONE));

// every scope asked for, so a clear reaches the conversations that are mounted and hold their atom
const scopes = new Set<string>();

export function useOpenFolds(scope: string): ReadonlySet<string> {
    scopes.add(scope);
    return useAtomValue(openFoldsAtom(scope));
}

/** Flips one fold: an opened one folds again, a folded one opens. */
export function toggleFold(scope: string, key: string): void {
    scopes.add(scope);
    const now = globalStore.get(openFoldsAtom(scope));
    const next = new Set(now);
    if (!next.delete(key)) {
        next.add(key);
    }
    globalStore.set(openFoldsAtom(scope), next);
}

/** Opens a fold; one already open stays so and nothing is written (the quote jump opens what holds its passage). */
export function openFold(scope: string, key: string): void {
    scopes.add(scope);
    const now = globalStore.get(openFoldsAtom(scope));
    if (now.has(key)) {
        return;
    }
    globalStore.set(openFoldsAtom(scope), new Set(now).add(key));
}

/** Forget every choice: every turn folded again. For the scenarios that open folds, so a second run on the same app starts
 *  from the folded turns. */
export function clearChatFolds(): void {
    for (const scope of scopes) {
        if (globalStore.get(openFoldsAtom(scope)).size > 0) {
            globalStore.set(openFoldsAtom(scope), NONE);
        }
    }
}
