// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the slow read (docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md, decision 2) keeps in the cockpit:
// the day's read as wavesrv has it (pkg/study/read.go; StudyReadCommand), why a read of it failed, and where the person is
// in it: the part on show, the summary typed, the check on its way. Held in atoms, not in the views, because the Study
// surface unmounts on a switch (only the Agent surface stays mounted). A failed read is logged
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

// ---- where the person is in the read (the Study surface unmounts on a switch, so it lives here) ----

/** The place in the text, by the read's date: the part on show (one past the last part is the summary step). An app
 *  restart starts the text again from the top. */
export const studyReadAtAtom = atom<Record<string, number>>({}) as PrimitiveAtom<Record<string, number>>;

/** Whether the person pressed Read it again on a checked read, by date: the whole text shows, the result kept. */
export const studyReadAgainAtom = atom<Record<string, boolean>>({}) as PrimitiveAtom<Record<string, boolean>>;

/** The summary being typed, by date. */
export const studyReadDraftAtom = atom<Record<string, string>>({}) as PrimitiveAtom<Record<string, string>>;

/** The date of the read whose summary is being checked, or null: one check at a time. */
export const studyReadBusyAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

/** Why the last check failed, or null; the view says "The check failed. Try again." and keeps the answer. */
export const studyReadCheckErrorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

/** Checks `answer`, the summary of the read of `date` (the read's own day: a read finished after midnight is checked, stored
 *  and counted in the day it belongs to). The result replaces the read; a failed check keeps the draft. */
export async function checkStudyRead(date: string, answer: string): Promise<void> {
    if (globalStore.get(studyReadBusyAtom) != null) {
        return;
    }
    globalStore.set(studyReadBusyAtom, date);
    globalStore.set(studyReadCheckErrorAtom, null);
    try {
        const read = await RpcApi.StudyReadCheckCommand(TabRpcClient, { date, answer });
        globalStore.set(studyReadAgainAtom, (m) => ({ ...m, [date]: false }));
        globalStore.set(studyReadDraftAtom, (m) => ({ ...m, [date]: "" }));
        if (globalStore.get(studyReadAtom)?.date === read.date) {
            globalStore.set(studyReadAtom, read);
        } else {
            // the cockpit has moved on to another day's read: the one it holds is not this one
            void loadStudyRead();
        }
    } catch (e) {
        console.warn("[study] read not checked:", errText(e));
        globalStore.set(studyReadCheckErrorAtom, errText(e));
    } finally {
        globalStore.set(studyReadBusyAtom, null);
    }
}
