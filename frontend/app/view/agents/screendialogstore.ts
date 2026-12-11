// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Per block, session-only: whether the last read of the agent's screen found a dialog no hook reports
// (screendialog.ts screenCardOf, read by the screen card each second). The chat box holds its send while one is up
// (chatpending.ts sendHold): typed into the dialog, the text is lost and its Enter picks an option. Set from every read,
// not once two reads agree as the card draws: a send must wait from the first read that sees the dialog.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, useAtomValue } from "jotai";

const upAtom = atom<ReadonlySet<string>>(new Set<string>());

/** Marks whether a dialog no hook reports is on the block's screen now. */
export function setScreenDialogUp(blockId: string, up: boolean): void {
    const cur = globalStore.get(upAtom);
    if (cur.has(blockId) === up) {
        return;
    }
    const next = new Set(cur);
    if (up) {
        next.add(blockId);
    } else {
        next.delete(blockId);
    }
    globalStore.set(upAtom, next);
}

/** Whether a dialog no hook reports is on the block's screen; false with no block. */
export function useScreenDialogUp(blockId: string | undefined): boolean {
    const up = useAtomValue(upAtom);
    return blockId != null && up.has(blockId);
}
