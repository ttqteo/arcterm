// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the slow read (docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md, decision 2) keeps in the cockpit:
// the day's read as wavesrv has it (pkg/study/read.go; StudyReadCommand) and why a read of it failed. Held in atoms, not in
// the views, because the Study surface unmounts on a switch (only the Agent surface stays mounted). A failed read is logged
// and leaves the last value. The feed is the same ref-counted one the rail's other reads use: the Today card and the Read
// tab each mount it, and the subscription lives while any does.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type PrimitiveAtom } from "jotai";
import { feed } from "./studyrailstore";

/** The day's read; null until a read has succeeded. No Blocks means the day has nothing to read yet. */
export const studyReadAtom = atom<StudyRead | null>(null) as PrimitiveAtom<StudyRead | null>;

/** Why the day's read could not be got, or null; the tab says so only while it has no read to draw. */
export const studyReadLoadErrorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

function errText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

// a read answers with wavesrv's view as of when it was handled: one that lands after a newer read began is older than what
// the atom may hold and is dropped
let readSeq = 0;

export async function loadStudyRead(): Promise<void> {
    const seq = ++readSeq;
    try {
        const read = await RpcApi.StudyReadCommand(TabRpcClient);
        if (seq === readSeq) {
            globalStore.set(studyReadAtom, read);
            globalStore.set(studyReadLoadErrorAtom, null);
        }
    } catch (e) {
        console.warn("[study] read not got:", errText(e));
        if (seq === readSeq) {
            globalStore.set(studyReadLoadErrorAtom, errText(e));
        }
    }
}

/** Reads the day's read and keeps it current from `study:changed` (the read part, the state part, or one with no part).
 *  Returns the stop for this caller. */
export const startReadFeed = feed(["read", "state"], loadStudyRead);
