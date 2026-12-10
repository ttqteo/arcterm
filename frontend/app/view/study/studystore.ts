// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// English study mode (docs/superpowers/specs/2026-12-09-english-study-mode-design.md) as the cockpit holds it: the
// toggle and where the person stands, which wavesrv owns (pkg/study; StudyStateCommand) and this only reads and asks to
// change. The composer's label, the rail's Study tab and the Study surface all read one atom, so a surface that
// unmounts on a switch loses nothing.
//
// wavesrv publishes `study:changed` with the part that changed; the state, today's practice and the notebook all move
// numbers the state carries (TodayDone, Due, Words), so those three parts read it again. A reader mounts the feed with
// startStudyFeed(); several can, and the subscription lives while any does. A failed read or write is logged and leaves
// the last value in place.

import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { addWSReconnectHandler, removeWSReconnectHandler } from "@/app/store/ws";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { fireAndForget } from "@/util/util";
import { atom, type PrimitiveAtom } from "jotai";

/** The levels, easiest first: the order of the Study surface's level chart. */
export const STUDY_LEVELS = ["Easy", "Medium", "Hard", "Native"] as const;

/** The toggle and the level; null until a read has succeeded. */
export const studyStateAtom = atom<StudyState | null>(null) as PrimitiveAtom<StudyState | null>;

// a read or a write answers with the state as of when wavesrv handled it, so an answer that lands after a newer ask began
// is older than what the atom may already hold and is dropped
let stateSeq = 0;

function logStudyError(what: string, e: unknown): void {
    console.warn(`[study] ${what}:`, e instanceof Error ? e.message : String(e));
}

/** Reads the state from wavesrv. wavesrv runs the Monday re-evaluation on the first read of a week that has no recap. */
export async function loadStudyState(): Promise<void> {
    const seq = ++stateSeq;
    try {
        const state = await RpcApi.StudyStateCommand(TabRpcClient);
        if (seq === stateSeq) {
            globalStore.set(studyStateAtom, state);
        }
    } catch (e) {
        logStudyError("state not read", e);
    }
}

async function applyStudySet(data: CommandStudySetData): Promise<void> {
    const seq = ++stateSeq;
    try {
        const state = await RpcApi.StudySetCommand(TabRpcClient, data);
        if (seq === stateSeq) {
            globalStore.set(studyStateAtom, state);
        }
    } catch (e) {
        logStudyError("change not saved", e);
    }
}

/** The English only button: one toggle for every agent, in force from the next message. */
export function setEnglishOnly(on: boolean): Promise<void> {
    return applyStudySet({ englishonly: on });
}

/** Puts a project English only left out back in (the chip `English: off in <project>`); `wsh study project off` leaves
 *  one out. */
export function setStudyProjectOn(project: string): Promise<void> {
    return applyStudySet({ projecton: project });
}

/** A manual level change (`Keep Easy` / `Change level` on the Monday recap). */
export function setStudyLevel(level: string): Promise<void> {
    return applyStudySet({ level });
}

/** `Not this week` on the nudge: wavesrv keeps it off for 7 days. */
export function snoozeStudyNudge(): Promise<void> {
    return applyStudySet({ snooze: true });
}

let feedUsers = 0;
let stopFeed: (() => void) | null = null;

/** Reads the state once and keeps it current from `study:changed` and after a websocket reconnect (an event sent while
 *  it was down is never heard). Returns the stop for this caller; the subscription ends when the last caller stops. */
export function startStudyFeed(): () => void {
    feedUsers++;
    if (feedUsers === 1) {
        const reload = () => fireAndForget(loadStudyState);
        const stopEvents = waveEventSubscribeSingle({
            eventType: "study:changed",
            handler: (event) => {
                // an event with no part says nothing of what moved, so it reads too
                const part = event.data?.part;
                if (part == null || part === "state" || part === "today" || part === "words") {
                    reload();
                }
            },
        });
        addWSReconnectHandler(reload);
        stopFeed = () => {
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
        feedUsers--;
        if (feedUsers === 0) {
            stopFeed?.();
            stopFeed = null;
        }
    };
}
