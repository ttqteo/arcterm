// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the rail's Study tab reads beyond the toggle's state (studystore.ts): today's practice and the notebook, both
// wavesrv's (pkg/study; StudyTodayCommand, StudyWordsCommand). Each view mounts its feed with startTodayFeed() /
// startWordsFeed(); a rail tab that is not on show has none, so nothing is read for a tab nobody opened. Held in atoms,
// not in the views, because the tab unmounts on a switch: a half-typed answer and the result of the item just checked
// are still there when the person comes back. A failed read or write is logged and leaves the last value.

import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { addWSReconnectHandler, removeWSReconnectHandler } from "@/app/store/ws";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { fireAndForget } from "@/util/util";
import { atom, type PrimitiveAtom } from "jotai";
import { loadStudyState } from "./studystore";
import { draftKey } from "./studytoday";

export type StudyRailSub = "today" | "notebook";

/** The sub-tab the Study tab is on. One choice, not one per agent: the practice is the person's, not an agent's. */
export const studyRailSubAtom = atom<StudyRailSub>("today") as PrimitiveAtom<StudyRailSub>;

/** Today's three items; null until a read has succeeded. */
export const studyTodayAtom = atom<StudyToday | null>(null) as PrimitiveAtom<StudyToday | null>;

/** The notebook and the mistakes log; null until a read has succeeded. */
export const studyWordsAtom = atom<CommandStudyWordsRtnData | null>(
    null
) as PrimitiveAtom<CommandStudyWordsRtnData | null>;

/** The item just checked, kept on show with its result until the person presses Next. Tied to a day, so a pick that
 *  outlives midnight points at nothing. */
export const studyTodayPickAtom = atom<{ date: string; index: number } | null>(null) as PrimitiveAtom<{
    date: string;
    index: number;
} | null>;

/** Typed answers not yet checked, by draftKey. */
export const studyTodayDraftsAtom = atom<Record<string, string>>({}) as PrimitiveAtom<Record<string, string>>;

/** The item being checked (a haiku call, a second or two), or null. */
export const studyTodayBusyAtom = atom<number | null>(null) as PrimitiveAtom<number | null>;

/** Why the last Check failed, or null. */
export const studyTodayErrorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

function logStudyError(what: string, e: unknown): void {
    console.warn(`[study] ${what}:`, e instanceof Error ? e.message : String(e));
}

function errText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

// a read answers with wavesrv's view as of when it was handled: one that lands after a newer read began is older than
// what the atom may hold and is dropped
let todaySeq = 0;
let wordsSeq = 0;

export async function loadStudyToday(): Promise<void> {
    const seq = ++todaySeq;
    try {
        const today = await RpcApi.StudyTodayCommand(TabRpcClient);
        if (seq === todaySeq) {
            globalStore.set(studyTodayAtom, today);
        }
    } catch (e) {
        logStudyError("today not read", e);
    }
}

export async function loadStudyWords(): Promise<void> {
    const seq = ++wordsSeq;
    try {
        const words = await RpcApi.StudyWordsCommand(TabRpcClient);
        if (seq === wordsSeq) {
            globalStore.set(studyWordsAtom, words);
        }
    } catch (e) {
        logStudyError("notebook not read", e);
    }
}

// a ref-counted read: the first caller reads and subscribes (to `study:changed` of these parts, or one with no part, and
// to a websocket reconnect, since an event sent while it was down is never heard), the last one's stop unsubscribes
export function feed(parts: readonly string[], load: () => Promise<void>): () => () => void {
    let users = 0;
    let stopAll: (() => void) | null = null;
    return () => {
        users++;
        if (users === 1) {
            const reload = () => fireAndForget(load);
            const stopEvents = waveEventSubscribeSingle({
                eventType: "study:changed",
                handler: (event) => {
                    const part = event.data?.part;
                    if (part == null || parts.includes(part)) {
                        reload();
                    }
                },
            });
            addWSReconnectHandler(reload);
            stopAll = () => {
                stopEvents();
                removeWSReconnectHandler(reload);
            };
            reload();
        }
        let stopped = false;
        return () => {
            if (stopped) {
                return;
            }
            stopped = true;
            users--;
            if (users === 0) {
                stopAll?.();
                stopAll = null;
            }
        };
    };
}

/** Reads today's practice and keeps it current. Returns the stop for this caller. */
export const startTodayFeed = feed(["today"], loadStudyToday);

/** Reads the notebook and keeps it current. Returns the stop for this caller. */
export const startWordsFeed = feed(["words"], loadStudyWords);

/** Check on the item `index`: one haiku call, answered with the day's practice as it stands. The item stays on show with
 *  its result until Next. A failure leaves the answer typed and says so (studyTodayErrorAtom). */
export async function checkStudyToday(index: number, answer: string): Promise<void> {
    if (globalStore.get(studyTodayBusyAtom) != null) {
        return;
    }
    globalStore.set(studyTodayBusyAtom, index);
    globalStore.set(studyTodayErrorAtom, null);
    try {
        const today = await RpcApi.StudyTodayCheckCommand(TabRpcClient, { index, answer });
        ++todaySeq;
        globalStore.set(studyTodayAtom, today);
        globalStore.set(studyTodayPickAtom, { date: today.date, index });
        globalStore.set(studyTodayDraftsAtom, (drafts) => {
            const { [draftKey(today.date, index)]: _checked, ...rest } = drafts;
            return rest;
        });
        // the tab's dot reads TodayDone, which this moved
        await loadStudyState();
    } catch (e) {
        logStudyError("answer not checked", e);
        globalStore.set(studyTodayErrorAtom, errText(e));
    } finally {
        globalStore.set(studyTodayBusyAtom, null);
    }
}

/** `Next: …`: the checked item goes, the next question comes. */
export function leaveCheckedItem(): void {
    globalStore.set(studyTodayPickAtom, null);
}

/** `Change` → Save on the English hours row: writes `study:hours` (a per-machine setting, which the config keeps out of the
 *  vault; the value is studytoday.ts's hoursValue), then reads the state again, since the row shows StudyState.hours as
 *  wavesrv resolved it. True once it is saved; a failure says so in a toast, leaves the state and answers false. */
export async function saveStudyHours(value: string): Promise<boolean> {
    try {
        await RpcApi.SetConfigCommand(TabRpcClient, { "study:hours": value });
    } catch (e) {
        pushToast({ title: "Could not save the English hours", message: errText(e), level: "error" });
        return false;
    }
    await loadStudyState();
    return true;
}

let picking = false;

/** `Pick your interview notes folder`: the native folder dialog, then `study:notesdir` (a per-machine setting, which the
 *  config keeps out of the vault). Today and the state read again, since the questions come from that folder. */
export async function pickStudyNotesDir(): Promise<void> {
    if (picking) {
        return;
    }
    picking = true;
    try {
        let picked: string | null;
        try {
            // dynamic import keeps non-Tauri contexts (the browser build, vitest) clean, as the New project dialog does
            const { open } = await import("@tauri-apps/plugin-dialog");
            const rtn = await open({ directory: true, multiple: false, title: "Pick your interview notes folder" });
            picked = typeof rtn === "string" ? rtn : null;
        } catch (e) {
            pushToast({ title: "Could not open the folder picker", message: errText(e), level: "error" });
            return;
        }
        if (picked == null || picked === "") {
            return;
        }
        try {
            await RpcApi.SetConfigCommand(TabRpcClient, { "study:notesdir": picked });
        } catch (e) {
            pushToast({ title: "Could not save the notes folder", message: errText(e), level: "error" });
            return;
        }
        await Promise.all([loadStudyToday(), loadStudyState()]);
    } finally {
        picking = false;
    }
}
