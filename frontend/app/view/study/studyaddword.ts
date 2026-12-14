// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Adding a word to the notebook by hand (spec 2026-12-10-study-five-features-design.md, decisions 2 and 3): the Words
// tab's + Add word box (source hand), Chat's Add to words (chat) and Quick translate's Add to notebook (lookup) all go
// through addStudyWord, so every add shows the same toasts. wavesrv saves the word at once and fills its meaning in the
// background, so the toast says so; a word the notebook already has is told apart (`existed`), not an error.

import { pushToast } from "@/app/cockpit/notificationstore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";

/** The most words a word or phrase may have: a longer selection is a sentence, not a word to learn. wavesrv refuses the
 *  same limit (pkg/study WordAdd); checking it here first shows the line without a round trip. */
export const MAX_ADD_WORDS = 6;

/** What the person is told when the text is empty or too long. */
export const ADD_REFUSAL = `Pick a word or a short phrase (${MAX_ADD_WORDS} words at most)`;

/** What checkAddWord found: the text as a word (`word`, "" when refused) and, when it may not be added, the line that says
 *  why (`error`, "" when it may). Exactly one of the two is set. */
export interface AddWordCheck {
    word: string;
    error: string;
}

/** The text with its ends trimmed and every run of spaces and line breaks inside it made one space, as wavesrv names a
 *  word, or the refusal line when there is nothing to add or more than MAX_ADD_WORDS words. */
export function checkAddWord(text: string): AddWordCheck {
    const word = text.trim().replace(/\s+/g, " ");
    if (word === "" || word.split(" ").length > MAX_ADD_WORDS) {
        return { word: "", error: ADD_REFUSAL };
    }
    return { word, error: "" };
}

/** The sources an add can come from: the Words tab's box, Chat's selection, Quick translate's lookup and the Read tab's
 *  selection. */
export type AddWordSource = "hand" | "chat" | "lookup" | "read";

export interface AddWordRequest {
    word: string;
    /** The sentence the word came from, when there is one: the meaning is filled for that use of the word. */
    sentence?: string;
    source: AddWordSource;
    /** A Vietnamese meaning the caller already has (Quick translate's lookup). */
    vi?: string;
    /** Why the word is added when the person did not ask (a word looked up often): the added toast's second line, and a
     *  word already in the notebook is then no news, so it shows no toast. */
    auto?: string;
}

export type AddWordOutcome = "added" | "existed" | "refused" | "failed";

export interface AddWordResult {
    outcome: AddWordOutcome;
    /** Why a refused or failed add did not happen, for a caller that draws its own failed state. */
    error?: string;
}

function errorText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

/** Adds the word to the notebook and says what happened in a toast. A text that is empty or too long is refused before any
 *  call; a word the notebook already has is `existed`; a call that failed gives its reason. Never throws. */
export async function addStudyWord(req: AddWordRequest): Promise<AddWordResult> {
    const checked = checkAddWord(req.word);
    if (checked.error !== "") {
        pushToast({ title: checked.error, message: "", level: "warn" });
        return { outcome: "refused", error: checked.error };
    }
    const { word } = checked;
    const sentence = req.sentence?.trim();
    const vi = req.vi?.trim();
    try {
        const rtn = await RpcApi.StudyWordAddCommand(TabRpcClient, {
            word,
            source: req.source,
            ...(sentence ? { sentence } : {}),
            ...(vi ? { vi } : {}),
        });
        if (rtn?.existed) {
            if (req.auto) {
                return { outcome: "existed" };
            }
            pushToast({ title: `“${word}” is already in your words.`, message: "", level: "info" });
            return { outcome: "existed" };
        }
        pushToast({
            title: `Added “${word}” to your words. Its meaning comes in a moment.`,
            message: req.auto ?? "",
            level: "info",
            check: true,
        });
        return { outcome: "added" };
    } catch (e) {
        const error = errorText(e);
        console.warn("[study] word not added:", error);
        pushToast({ title: `Couldn't add “${word}”`, message: error, level: "error" });
        return { outcome: "failed", error };
    }
}
