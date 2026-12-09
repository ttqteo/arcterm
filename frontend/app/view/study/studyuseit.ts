// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The review card's "Use it in a sentence about your work" step (docs/superpowers/specs/2026-12-09-study-tips-design.md,
// decisions 12 and 13): after a Good or an Easy the graded card stays, and the person may write a sentence with the word;
// wavesrv corrects it with the same haiku call Chat uses (StudyUseItCommand) and says whether the word was used right.
// Held in an atom, not in the view, because the surface unmounts on a switch: a half-typed sentence, a call on its way and
// the answer are still there when the person comes back. The transitions are pure functions of the step; the store
// functions below apply them. A failed call is logged, shown, and leaves the draft so it can be sent again.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type PrimitiveAtom } from "jotai";
import { mistakeLabel, tipForKind, type Tip } from "./studytips";

/** One open step: the graded word it belongs to, what has been typed, whether the call is on its way, and the answer or
 *  the reason there is none. */
export type UseItState = {
    word: string;
    draft: string;
    busy: boolean;
    result: CommandStudyUseItRtnData | null;
    error: string | null;
};

/** The open step, or null. While it is set, the review's card on top is its word (studysurfacestore.gradeWord opens it). */
export const studyUseItAtom = atom<UseItState | null>(null) as PrimitiveAtom<UseItState | null>;

// ---- transitions (pure) ----

export function openUseIt(word: string): UseItState {
    return { word, draft: "", busy: false, result: null, error: null };
}

/** The step with `draft` typed. Not while the sentence is on its way or once it was answered: the sentence on screen is
 *  the one that was corrected. */
export function withDraft(s: UseItState, draft: string): UseItState {
    return s.busy || s.result != null ? s : { ...s, draft };
}

/** Whether Enter may send: a sentence with something in it, not already sent, not answered. */
export function canSend(s: UseItState): boolean {
    return !s.busy && s.result == null && s.draft.trim() !== "";
}

export function sending(s: UseItState): UseItState {
    return { ...s, busy: true, error: null };
}

export function sent(s: UseItState, result: CommandStudyUseItRtnData): UseItState {
    return { ...s, busy: false, error: null, result };
}

/** The call failed: the draft stays, so the person can send it again. */
export function failed(s: UseItState, error: string): UseItState {
    return { ...s, busy: false, error };
}

export type UseItFixRow = {
    wrong: string;
    right: string;
    why?: string;
    /** The kind's name, or the kind text as it came ("" for a fix with no kind). */
    label: string;
    /** The tip of the fix's kind, when the fix says to draw one; null for `other`, an old fix and unknown text. */
    tip: Tip | null;
    /** `full` draws the tip's line under the fix, `chip` a small `tip` button that unfolds it (decision 9). */
    mode: "full" | "chip" | null;
};

/** The answer's fix rows: each with its kind's label and, when wavesrv set a tip mode and the kind has a tip, that tip. */
export function useItFixRows(fixes: StudyFix[] | null | undefined): UseItFixRow[] {
    return (fixes ?? []).map((fix) => {
        const tip = fix.tip === "full" || fix.tip === "chip" ? tipForKind(fix.kind) : null;
        return {
            wrong: fix.wrong,
            right: fix.right,
            why: fix.why,
            label: mistakeLabel(fix.kind ?? ""),
            tip,
            mode: tip == null ? null : (fix.tip as "full" | "chip"),
        };
    });
}

// ---- the store ----

function logUseItError(e: unknown): void {
    console.warn("[study] use-it sentence not corrected:", e instanceof Error ? e.message : String(e));
}

// a call answers for the step that sent it: one that lands after the step closed, or after another opened, is dropped
let sendSeq = 0;

/** Opens the step for a word that was just graded Good or Easy. */
export function startUseIt(word: string): void {
    sendSeq++;
    globalStore.set(studyUseItAtom, openUseIt(word));
}

/** Closes the step: the card goes on. An answer still on its way is dropped. */
export function closeUseIt(): void {
    sendSeq++;
    globalStore.set(studyUseItAtom, null);
}

export function setUseItDraft(draft: string): void {
    globalStore.set(studyUseItAtom, (cur) => (cur == null ? cur : withDraft(cur, draft)));
}

/** Sends the sentence (trimmed) with its word. Nothing happens for an empty draft, a sentence already on its way or one
 *  already answered. */
export async function sendUseIt(): Promise<void> {
    const cur = globalStore.get(studyUseItAtom);
    if (cur == null || !canSend(cur)) {
        return;
    }
    const seq = ++sendSeq;
    globalStore.set(studyUseItAtom, sending(cur));
    const settle = (next: (s: UseItState) => UseItState) => {
        if (seq !== sendSeq) {
            return;
        }
        globalStore.set(studyUseItAtom, (s) => (s == null ? s : next(s)));
    };
    try {
        const result = await RpcApi.StudyUseItCommand(TabRpcClient, { word: cur.word, sentence: cur.draft.trim() });
        settle((s) => sent(s, result));
    } catch (e) {
        logUseItError(e);
        settle((s) => failed(s, e instanceof Error ? e.message : String(e)));
    }
}
