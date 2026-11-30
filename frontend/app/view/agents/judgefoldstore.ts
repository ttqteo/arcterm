// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the person folded of the judge's part of Chat (judgefold.ts): each judge card they opened or folded, by its part
// key, and the judge rounds they folded, by pair id. Module level, as every surface but Agent unmounts on a switch; kept
// for the app's life, not stored.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, useAtomValue } from "jotai";
import { atomFamily } from "jotai/utils";

/** a card's choice: true opened, false folded, null none (its default holds) */
const cardChoiceAtom = atomFamily((_partKey: string) => atom(null as boolean | null));

export function useCardChoice(partKey: string): boolean | undefined {
    return useAtomValue(cardChoiceAtom(partKey)) ?? undefined;
}

export function setCardChoice(partKey: string, open: boolean): void {
    globalStore.set(cardChoiceAtom(partKey), open);
}

const foldedRoundsAtom = atom<ReadonlySet<string>>(new Set<string>());

export function useFoldedRounds(): ReadonlySet<string> {
    return useAtomValue(foldedRoundsAtom);
}

export function toggleRoundFold(pairId: string): void {
    const next = new Set(globalStore.get(foldedRoundsAtom));
    if (!next.delete(pairId)) {
        next.add(pairId);
    }
    globalStore.set(foldedRoundsAtom, next);
}

/** Forget every choice: each card back to its default, every round open. For the scenarios that fold, so a second run on
 *  the same app starts from the defaults. */
export function clearJudgeFolds(): void {
    cardChoiceAtom.setShouldRemove(() => true);
    cardChoiceAtom.setShouldRemove(null);
    globalStore.set(foldedRoundsAtom, new Set<string>());
}
