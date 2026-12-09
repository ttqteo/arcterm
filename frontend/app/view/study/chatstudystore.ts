// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What Chat holds of English study mode (docs/superpowers/specs/2026-12-09-english-study-mode-design.md): each session's
// notes, which wavesrv owns (pkg/study; StudyNotesCommand) and this only reads, the keys that match them to Chat's items
// and the asks for a note that did not come. The matching and the timing rules are chatstudy.ts's pure halves.
//
// A session's notes are read when a Chat of it mounts, after a websocket reconnect and on `study:changed` for their part,
// so a surface switch, a remount and a reopened app draw them again. A note that is still pending when Chat has had it
// ASK_AFTER_MS, or a reply with none after a study message, is asked of wavesrv once (StudyNoteAskCommand: the mod's answer
// if it comes, else a headless claude); its answer is read back as any other change to the notes. A failed read or ask is
// logged and draws nothing.

import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { addWSReconnectHandler, removeWSReconnectHandler } from "@/app/store/ws";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { fireAndForget } from "@/util/util";
import { atom, useAtomValue } from "jotai";
import { atomFamily } from "jotai/utils";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChatItem } from "../agents/chatmodel";
import { sessionIdFromTranscript } from "../agents/launch";
import {
    askDecision,
    isFresh,
    matchStudy,
    noteDraw,
    sameTargets,
    studyTargets,
    wakeAt,
    type StudyDraw,
    type StudyTarget,
    type StudyWant,
} from "./chatstudy";
import { studyKey } from "./studykey";

// wavesrv waits 2 s for the mod to begin and 10 s for it to end, then runs claude headless (3-4 s, longer on a busy
// machine): the ask is given a good deal more than that
const ASK_TIMEOUT_MS = 40_000;

// the keys made so far, by text: studyKey is async (crypto.subtle), and a message's key never changes
const KEYS = new Map<string, string>();
const KEYS_MAX = 2000;

// the asks made in this window, so a remount or a second Chat of the session asks nothing again
const asked = new Set<string>();
const ASKED_MAX = 500;

// the opens counted, so folding and opening a row again says nothing more (wavesrv counts each once as well)
const counted = new Set<string>();

function logStudyError(what: string, e: unknown): void {
    console.warn(`[study] ${what}:`, e instanceof Error ? e.message : String(e));
}

const notesOf = atomFamily((_session: string) => atom<readonly StudyNote[]>([]));

// a read answers with the notes as of when wavesrv handled it, so one that lands after a newer read began is older than
// what the atom may already hold and is dropped
const readSeq = new Map<string, number>();

/** Reads one session's notes from wavesrv into the atom Chat draws from. */
export async function loadStudyNotes(session: string): Promise<void> {
    const seq = (readSeq.get(session) ?? 0) + 1;
    readSeq.set(session, seq);
    try {
        const rtn = await RpcApi.StudyNotesCommand(TabRpcClient, { session });
        if (readSeq.get(session) === seq) {
            globalStore.set(notesOf(session), rtn?.notes ?? []);
        }
    } catch (e) {
        logStudyError("notes not read", e);
    }
}

// keeps a session's notes current while a Chat of it is mounted
function useNotesFeed(session: string | undefined): void {
    useEffect(() => {
        if (session == null) {
            return;
        }
        const reload = () => fireAndForget(() => loadStudyNotes(session));
        const stopEvents = waveEventSubscribeSingle({
            eventType: "study:changed",
            handler: (event) => {
                // an event with no part says nothing of what moved, so it reads too
                const part = event.data?.part;
                if (
                    part == null ||
                    (part === "notes" && (event.data?.session == null || event.data.session === session))
                ) {
                    reload();
                }
            },
        });
        // an event sent while the socket was down is never heard
        addWSReconnectHandler(reload);
        reload();
        return () => {
            stopEvents();
            removeWSReconnectHandler(reload);
        };
    }, [session]);
}

const NO_KEYS: ReadonlyMap<string, string> = new Map();

// the key of each text the targets hold, made as they arrive: `keyOf` changes identity when more are known, so what is
// matched with it is matched again
function useKeys(targets: readonly StudyTarget[], active: boolean): (text: string) => string | undefined {
    const [keys, setKeys] = useState(NO_KEYS);
    useEffect(() => {
        if (!active) {
            return;
        }
        const texts = [...new Set(targets.map((t) => t.text))];
        const known = () =>
            new Map(texts.flatMap((text) => (KEYS.has(text) ? [[text, KEYS.get(text)!] as const] : [])));
        const missing = texts.filter((text) => !KEYS.has(text));
        if (missing.length === 0) {
            setKeys(known());
            return;
        }
        let live = true;
        Promise.all(
            missing.map(async (text) => {
                const key = await studyKey(text);
                if (KEYS.size >= KEYS_MAX) {
                    KEYS.delete(KEYS.keys().next().value as string);
                }
                KEYS.set(text, key);
            })
        ).then(
            () => live && setKeys(known()),
            (e) => logStudyError("key not made", e)
        );
        return () => {
            live = false;
        };
    }, [targets, active]);
    return useCallback((text: string) => keys.get(text), [keys]);
}

async function askStudyNote(session: string, blockId: string, want: StudyWant): Promise<void> {
    try {
        await RpcApi.StudyNoteAskCommand(
            TabRpcClient,
            { blockid: blockId, session, kind: want.kind, text: want.text },
            { timeout: ASK_TIMEOUT_MS }
        );
    } catch (e) {
        logStudyError("note not asked for", e);
    }
    // its answer is the note as it is then; the read brings it in the way any other change does
    await loadStudyNotes(session);
}

/** What Chat draws of study for one conversation, by item key: the toggle lines over messages, and the note under each of
 *  your messages and under a reply, already reduced to what it draws (chatstudy.ts noteDraw). An entry stays while its
 *  note draws nothing (`draw` null: failed, pending too long, nothing in it), so a line that was drawn can close on the
 *  spring instead of vanishing. `fresh`: it arrived while Chat was open, so it opens on the spring (chatstudy.ts isFresh). */
export interface ChatStudyDraw {
    session: string;
    marks: ReadonlyMap<string, { label: string; fresh: boolean }>;
    you: ReadonlyMap<string, { draw: StudyDraw | null; fresh: boolean }>;
    /** `key` is the reply's key, which the opens of its rows are counted under */
    reply: ReadonlyMap<string, { key: string; draw: SummaryDraw | null; fresh: boolean }>;
}

export type SummaryDraw = Extract<StudyDraw, { kind: "summary" }>;

const NO_TARGETS: readonly StudyTarget[] = [];

/** The agent a Chat is of, as study reads it: only a Claude agent has study notes, kept by the session its transcript
 *  names. */
export interface StudyAgent {
    agent?: string;
    transcriptPath?: string;
    blockId?: string;
}

/** The study draw for a Chat's items, or null while the agent has no notes (study never on in its session, not a Claude
 *  agent, or not read yet). Reads the session's notes, makes the keys, and asks wavesrv for a note that is late. */
export function useChatStudy(agent: StudyAgent | undefined, items: readonly ChatItem[]): ChatStudyDraw | null {
    const session = agent?.agent === "claude" ? sessionIdFromTranscript(agent.transcriptPath) : undefined;
    const blockId = agent?.blockId;
    useNotesFeed(session);
    const notes = useAtomValue(notesOf(session ?? ""));
    // with no notes there is nothing to match: the keys, and the targets they would be made of, wait for the first
    const active = session != null && notes.length > 0;
    const found = useMemo(() => (active ? studyTargets(items) : NO_TARGETS), [active, items]);
    const kept = useRef(found);
    const targets = sameTargets(kept.current, found) ? kept.current : (kept.current = found);
    const keyOf = useKeys(targets, active);
    const match = useMemo(() => matchStudy(targets, keyOf, notes), [targets, keyOf, notes]);

    // when Chat first drew each want, and a count of the moments something changed by itself (an ask came due, a pending
    // note outlived any call): the timer below wakes for the next one
    const seen = useRef(new Map<string, number>());
    const [wakes, setWakes] = useState(0);
    useEffect(() => {
        if (session == null || match.wants.length === 0) {
            return;
        }
        const at = Date.now();
        for (const w of match.wants) {
            if (!seen.current.has(w.id)) {
                seen.current.set(w.id, at);
            }
        }
        for (const w of match.wants) {
            if (!asked.has(w.id) && blockId != null && askDecision(w, seen.current.get(w.id), at) === "ask") {
                if (asked.size >= ASKED_MAX) {
                    asked.clear();
                }
                asked.add(w.id);
                fireAndForget(() => askStudyNote(session, blockId, w));
            }
        }
        const wake = wakeAt(match.wants, seen.current, at, asked);
        if (wake == null) {
            return;
        }
        const timer = setTimeout(() => setWakes((n) => n + 1), Math.max(0, wake - at));
        return () => clearTimeout(timer);
    }, [match.wants, wakes, session, blockId]);

    return useMemo(() => {
        if (session == null || match.marks.size + match.you.size + match.reply.size === 0) {
            return null;
        }
        // read when the notes or the match change, and at each wake: a pending note outliving a call is what the wake is for
        const now = Date.now();
        const marks = new Map<string, { label: string; fresh: boolean }>();
        for (const [itemKey, mark] of match.marks) {
            marks.set(itemKey, { label: mark.label, fresh: isFresh(mark.ts, now) });
        }
        const you = new Map<string, { draw: StudyDraw | null; fresh: boolean }>();
        for (const [itemKey, note] of match.you) {
            you.set(itemKey, { draw: noteDraw(note, now), fresh: isFresh(note.ts, now) });
        }
        const reply = new Map<string, { key: string; draw: SummaryDraw | null; fresh: boolean }>();
        for (const [itemKey, note] of match.reply) {
            const draw = noteDraw(note, now);
            reply.set(itemKey, {
                key: note.key,
                draw: draw?.kind === "summary" ? draw : null,
                fresh: isFresh(note.ts, now),
            });
        }
        return { session, marks, you, reply };
    }, [session, match, wakes]);
}

/** A row of a reply's summaries opened: counted once for its (session, key, event), whatever the person does with it
 *  after. Chat sends it; wavesrv adds it to the week's numbers the level rule reads. */
export function countStudyOpen(session: string, key: string, event: "vi-opened" | "short-opened"): void {
    const id = `${session}:${key}:${event}`;
    if (counted.has(id)) {
        return;
    }
    counted.add(id);
    RpcApi.StudyCountCommand(TabRpcClient, { event, session, key }).catch((e) => {
        // not counted: the next open says it again
        counted.delete(id);
        logStudyError("open not counted", e);
    });
}
