// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Quick translate's state (docs/superpowers/specs/2026-10-29-rail-translate-design.md): whether the panel is up, the
// input, the last answer, the error line, the language pair, the history and the paste suggestion from the clipboard,
// with the debounce and the ordering of replies. Module-level atoms: the rail's panel unmounts when it closes and every surface but Agent unmounts on a
// switch, and the text must outlive both (it does not outlive the launch; the pair and the history do, in
// localStorage). The pure parts are
// translatemodel.ts; the engine is translateengine.ts. Float shows the same panel on its own, and the lines at the end
// keep the two variants from showing together.
//
// English study mode (docs/superpowers/specs/2026-12-09-english-study-mode-design.md, Lookups) listens here: an answer
// for an English word or phrase counts one lookup toward the Monday numbers and offers Add to notebook. wavesrv's
// pkg/study owns both facts; this only sends them. Add to notebook goes through addStudyWord (studyaddword.ts), the one
// add that Chat's Add to words and the Words tab's box use too, so every add shows the same toasts. A lookup that settles
// into the history is also counted per word (translatelookups.ts), and a word looked up AUTO_ADD_AT times goes into the
// notebook by itself. The Study rail's Translate card (studytranslatecard.tsx) is a second view of this same state.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { addStudyWord } from "@/app/view/study/studyaddword";
import { studyKey } from "@/app/view/study/studykey";
import { invoke } from "@tauri-apps/api/core";
import { atom, type PrimitiveAtom } from "jotai";
import { floatModeAtom } from "./floatstore";
import { translate } from "./translateengine";
import {
    countLookup as countWordLookup,
    LOOKUPS_KEY,
    markAdded,
    parseLookups,
    type LookupCounts,
} from "./translatelookups";
import {
    HISTORY_KEY,
    HISTORY_SETTLE_MS,
    historyEntryFor,
    isCurrent,
    LOOKUP_EVENT,
    notebookAddFor,
    notebookEntryFor,
    notebookErrorLine,
    PAIR_KEY,
    parseHistory,
    parsePair,
    pasteSuggestion,
    recordEntry,
    removeEntry,
    requestFor,
    swap,
    toggleStar,
    TRANSLATE_DEBOUNCE_MS,
    translateErrorLine,
    type HistoryEntry,
    type HistoryFilter,
    type NotebookAdd,
    type Pair,
    type SwapState,
    type TranslateResult,
} from "./translatemodel";

/** The pair out of localStorage, the default when storage is unavailable or holds nothing usable. */
export function readStoredPair(): Pair {
    try {
        return parsePair(localStorage.getItem(PAIR_KEY));
    } catch {
        return parsePair(null);
    }
}

// whether the rail's panel is up
export const translateOpenAtom = atom(false) as PrimitiveAtom<boolean>;
// the input box's text
export const translateTextAtom = atom("") as PrimitiveAtom<string>;
// the last answer for the text; null before one, after a clear, a blank input, a failure or a swap
export const translateResultAtom = atom<TranslateResult | null>(null) as PrimitiveAtom<TranslateResult | null>;
// the line shown in the translation's place after a failed request; the next answer clears it
export const translateErrorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
// what Add to notebook would send for the answer on screen, from the text that was asked (not the box, which may have
// moved on); null when the answer is not an English lookup
export const translateLookupAtom = atom<CommandStudyWordAddData | null>(
    null
) as PrimitiveAtom<CommandStudyWordAddData | null>;
// what Add to notebook last did with a word; the panel reads it for the word on screen (translatemodel.notebookAddFor)
export const translateAddAtom = atom<NotebookAdd | null>(null) as PrimitiveAtom<NotebookAdd | null>;

const pairBaseAtom = atom<Pair>(readStoredPair());

// writing it remembers the pair for the next launch
export const translatePairAtom = atom(
    (get) => get(pairBaseAtom),
    (_get, set, next: Pair) => {
        set(pairBaseAtom, next);
        try {
            localStorage.setItem(PAIR_KEY, JSON.stringify(next));
        } catch {
            // storage unavailable: the pair holds for this session
        }
    }
);

// ---- history ----

/** The history out of localStorage, empty when storage is unavailable or holds nothing usable. */
export function readStoredHistory(): HistoryEntry[] {
    try {
        return parseHistory(localStorage.getItem(HISTORY_KEY));
    } catch {
        return [];
    }
}

const historyBaseAtom = atom<HistoryEntry[]>(readStoredHistory());

// newest first; writing it remembers it for the next launch
export const translateHistoryAtom = atom(
    (get) => get(historyBaseAtom),
    (_get, set, next: HistoryEntry[]) => {
        set(historyBaseAtom, next);
        try {
            localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
        } catch {
            // storage unavailable or full: the history holds for this session
        }
    }
);

// which rows the list shows under an empty box; for this launch only
export const translateHistoryFilterAtom = atom<HistoryFilter>("all") as PrimitiveAtom<HistoryFilter>;

// ---- lookups per word ----

/** The counts out of localStorage, none when storage is unavailable or holds nothing usable. */
export function readStoredLookups(): LookupCounts {
    try {
        return parseLookups(localStorage.getItem(LOOKUPS_KEY));
    } catch {
        return {};
    }
}

const lookupsBaseAtom = atom<LookupCounts>(readStoredLookups());

// how often each English word was looked up; writing it remembers it for the next launch
export const translateLookupsAtom = atom(
    (get) => get(lookupsBaseAtom),
    (_get, set, next: LookupCounts) => {
        set(lookupsBaseAtom, next);
        try {
            localStorage.setItem(LOOKUPS_KEY, JSON.stringify(next));
        } catch {
            // storage unavailable or full: the counts hold for this session
        }
    }
);

function noteAdded(word: string): void {
    const counts = globalStore.get(translateLookupsAtom);
    const next = markAdded(counts, word, Date.now());
    if (next !== counts) {
        globalStore.set(translateLookupsAtom, next);
    }
}

// A word looked up often enough goes into the notebook with no press. Its toast says why; a word that is there already
// is only marked. The button under the answer reads Added when the word is the one on screen. A failed add is toasted
// by addStudyWord and left unmarked, so the word is due again at its next lookup.
async function autoAddLookup(lookup: CommandStudyWordAddData, n: number): Promise<void> {
    const res = await addStudyWord({
        word: lookup.word,
        vi: lookup.vi,
        source: "lookup",
        auto: `You looked it up ${n} times.`,
    });
    if (res.outcome !== "added" && res.outcome !== "existed") {
        return;
    }
    noteAdded(lookup.word);
    if (globalStore.get(translateLookupAtom)?.word === lookup.word) {
        globalStore.set(translateAddAtom, { word: lookup.word, status: "added" });
    }
}

// counts the lookup that just settled into the history, and adds the word once it is due
function settleLookup(lookup: CommandStudyWordAddData): void {
    const r = countWordLookup(globalStore.get(translateLookupsAtom), lookup.word, Date.now());
    if (r.counts !== globalStore.get(translateLookupsAtom)) {
        globalStore.set(translateLookupsAtom, r.counts);
    }
    if (r.autoAdd) {
        void autoAddLookup(lookup, r.n);
    }
}

// the entry the last answer makes, waiting HISTORY_SETTLE_MS for the text to stand still, and the English lookup it is
// (null for none), counted when the entry is recorded
let pending: HistoryEntry | null = null;
let pendingLookup: CommandStudyWordAddData | null = null;
let settleTimer: ReturnType<typeof setTimeout> | null = null;

function dropPending(): void {
    if (settleTimer != null) {
        clearTimeout(settleTimer);
        settleTimer = null;
    }
    pending = null;
    pendingLookup = null;
}

// records the waiting entry now: the answer has stood still, or the person moved on from it (close, ×, ⇄, a new pair)
function flushPending(): void {
    const entry = pending;
    const lookup = pendingLookup;
    dropPending();
    if (entry != null) {
        globalStore.set(translateHistoryAtom, recordEntry(globalStore.get(translateHistoryAtom), entry));
        if (lookup != null) {
            settleLookup(lookup);
        }
    }
}

function holdForHistory(
    text: string,
    pair: Pair,
    result: TranslateResult,
    lookup: CommandStudyWordAddData | null
): void {
    dropPending();
    pending = historyEntryFor(text, pair, result, Date.now());
    if (pending != null) {
        pendingLookup = lookup;
        settleTimer = setTimeout(flushPending, HISTORY_SETTLE_MS);
    }
}

/** A row's ☆: stars it to learn, or unstars it. */
export function toggleHistoryStar(key: string): void {
    flushPending();
    globalStore.set(translateHistoryAtom, toggleStar(globalStore.get(translateHistoryAtom), key));
}

/** A row's ×. */
export function removeHistoryEntry(key: string): void {
    flushPending();
    globalStore.set(translateHistoryAtom, removeEntry(globalStore.get(translateHistoryAtom), key));
}

/** A row clicked: its pair and text come back into the box and are translated at once, which moves it to the top. */
export function reuseHistoryEntry(entry: HistoryEntry): void {
    flushPending();
    globalStore.set(translateClipAtom, null);
    globalStore.set(translatePairAtom, { source: entry.source, target: entry.target });
    globalStore.set(translateTextAtom, entry.text);
    send();
}

// ---- requests ----

let timer: ReturnType<typeof setTimeout> | null = null;
// counts requests, clears and blank inputs; a reply for any other number is dropped (translatemodel.isCurrent)
let latest = 0;

function stopTimer(): void {
    if (timer != null) {
        clearTimeout(timer);
        timer = null;
    }
}

// Puts an answer on screen with the lookup it is (null for none). Add to notebook's state stays for the word it was
// pressed on, typed again; a failure and another word's state go, so a line never sits under a different lookup.
function setAnswer(result: TranslateResult | null, lookup: CommandStudyWordAddData | null): void {
    globalStore.set(translateResultAtom, result);
    globalStore.set(translateLookupAtom, lookup);
    const held = globalStore.get(translateAddAtom);
    const kept = notebookAddFor(held, lookup);
    const next = kept?.status === "failed" ? null : kept;
    if (next !== held) {
        globalStore.set(translateAddAtom, next);
    }
}

// Counts one lookup toward the Monday numbers (wavesrv counts every call, so a word looked up twice counts twice). Never
// waited for and never shown: a failed count is logged and the answer stays as it is.
async function countLookup(word: string): Promise<void> {
    try {
        await RpcApi.StudyCountCommand(TabRpcClient, { event: LOOKUP_EVENT, key: await studyKey(word) });
    } catch (err) {
        console.warn("counting the lookup failed", err);
    }
}

// Translates the text as it stands now. A blank text sends nothing and drops every reply still out.
function send(): void {
    stopTimer();
    const seq = ++latest;
    const req = requestFor(globalStore.get(translateTextAtom), globalStore.get(translatePairAtom));
    if (req == null) {
        setAnswer(null, null);
        globalStore.set(translateErrorAtom, null);
        return;
    }
    translate(req).then(
        (result) => {
            if (isCurrent(seq, latest)) {
                const pair = { source: req.source, target: req.target };
                // the answer shown is the one counted, once: a reply dropped as stale never reaches this line
                const lookup = notebookEntryFor(req.text, pair, result);
                setAnswer(result, lookup);
                globalStore.set(translateErrorAtom, null);
                holdForHistory(req.text, pair, result, lookup);
                if (lookup != null) {
                    void countLookup(lookup.word);
                }
            }
        },
        (err) => {
            if (isCurrent(seq, latest)) {
                // the text stays; the answer for it is gone, so a swap never moves an older one into the input
                setAnswer(null, null);
                globalStore.set(translateErrorAtom, translateErrorLine(err));
            }
        }
    );
}

/** The Add to notebook button: sends the word on screen (a lookup) to the notebook. Nothing happens with no lookup on
 *  screen, while the word is being added or once it was; after a failure the next press tries again. */
export async function addLookupToNotebook(): Promise<void> {
    const lookup = globalStore.get(translateLookupAtom);
    if (lookup == null) {
        return;
    }
    const held = notebookAddFor(globalStore.get(translateAddAtom), lookup);
    if (held != null && held.status !== "failed") {
        return;
    }
    // the person may move on to another word while the call is out: then its result is no longer theirs to see
    const finish = (next: NotebookAdd) => {
        if (globalStore.get(translateAddAtom)?.word === lookup.word) {
            globalStore.set(translateAddAtom, next);
        }
    };
    globalStore.set(translateAddAtom, { word: lookup.word, status: "adding" });
    // addStudyWord (studyaddword.ts) sends it and toasts what happened, as Chat's Add to words does: added, or already in
    // the notebook (which reads Added on the button too: the word is there). A failure is toasted there and its reason is
    // kept here for the line under the button.
    const res = await addStudyWord({ word: lookup.word, vi: lookup.vi, sentence: lookup.sentence, source: "lookup" });
    if (res.outcome === "added" || res.outcome === "existed") {
        noteAdded(lookup.word);
        finish({ word: lookup.word, status: "added" });
    } else {
        finish({ word: lookup.word, status: "failed", error: notebookErrorLine(res.error ?? "") });
    }
}

/** A keystroke in the input: shows at once and translates TRANSLATE_DEBOUNCE_MS after the last one; blank text clears. */
export function setTranslateText(text: string): void {
    // an edit within HISTORY_SETTLE_MS of the answer means it was for a half-typed text
    dropPending();
    // typing (or pasting by hand) passes the suggestion over
    globalStore.set(translateClipAtom, null);
    globalStore.set(translateTextAtom, text);
    if (text.trim() === "") {
        send();
        return;
    }
    stopTimer();
    timer = setTimeout(send, TRANSLATE_DEBOUNCE_MS);
}

/** The × button: empties the input and the translation, and drops any reply still out. */
export function clearTranslate(): void {
    flushPending();
    globalStore.set(translateTextAtom, "");
    send();
}

/** A new pair, remembered, and the current text translated into it at once. */
export function setPair(next: Pair): void {
    flushPending();
    globalStore.set(translatePairAtom, next);
    send();
}

/** The ⇄ button (translatemodel.swap): the pair flips and the translation becomes the input, translated back at once.
 *  From Detect language with nothing detected it does nothing. */
export function swapTranslate(): void {
    const before: SwapState = {
        pair: globalStore.get(translatePairAtom),
        input: globalStore.get(translateTextAtom),
        result: globalStore.get(translateResultAtom),
    };
    const after = swap(before);
    if (after === before) {
        return;
    }
    flushPending();
    globalStore.set(translatePairAtom, after.pair);
    globalStore.set(translateTextAtom, after.input);
    setAnswer(after.result, null);
    send();
}

// ---- the paste suggestion ----

/** The host's clipboard_text answer (src-tauri/src/clipboard.rs): the clipboard's change counter, its text when it
 *  changed since the read asked about (null for no text, a file, an image or a long text), and whether macOS denies
 *  arcterm the clipboard (Paste from Other Apps set to Deny). */
export type ClipRead = { change: number; text: string | null; blocked: boolean };

// the copied text offered under the input, to paste and translate in one go; null for none
export const translateClipAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
// macOS denies arcterm the clipboard, so no suggestion can come: the panel says how to allow it
export const translateClipBlockedAtom = atom(false) as PrimitiveAtom<boolean>;

// the clipboard change the panel last read: a check reads the text again only after a newer copy, so each copy is
// offered once (and on a Mac, macOS asks about pasting from another app at most once per copy)
let clipChange = -1;
// counts checks; an answer for an older one is dropped
let clipSeq = 0;

// scenarios.mjs sets window.__arcClipboardStub ({ change, text, blocked }) to stand in for a copy, on the Tauri host as in
// the browser app; the check is compiled out of a production build
function devClipboardStub(): ClipRead | null {
    if (!import.meta.env.DEV || typeof window === "undefined") {
        return null;
    }
    const stub = (window as unknown as { __arcClipboardStub?: ClipRead }).__arcClipboardStub;
    return stub != null && typeof stub === "object" ? stub : null;
}

/** Looks at the clipboard as the panel opens and when the window comes back to the front while it is open: a new copy
 *  that reads as words to translate (translatemodel.pasteSuggestion) becomes the suggestion. */
export async function checkClipboard(): Promise<void> {
    const seq = ++clipSeq;
    let read: ClipRead;
    try {
        read = devClipboardStub() ?? (await invoke<ClipRead>("clipboard_text", { since: clipChange }));
    } catch (err) {
        console.warn("reading the clipboard failed", err);
        return;
    }
    // the panel closed meanwhile: the copy stays unread, for the next time it opens
    if (seq !== clipSeq || !globalStore.get(translateOpenAtom)) {
        return;
    }
    globalStore.set(translateClipBlockedAtom, read.blocked);
    if (read.blocked || read.change === clipChange) {
        return;
    }
    clipChange = read.change;
    const translation = globalStore.get(translateResultAtom)?.translation ?? "";
    globalStore.set(translateClipAtom, pasteSuggestion(read.text, globalStore.get(translateTextAtom), translation));
}

/** The suggestion taken (its chip, or Tab in the box): the copied text replaces the box's and is translated at once. */
export function acceptClipSuggestion(): void {
    const clip = globalStore.get(translateClipAtom);
    if (clip == null) {
        return;
    }
    flushPending();
    globalStore.set(translateClipAtom, null);
    globalStore.set(translateTextAtom, clip);
    send();
}

// ---- the panel ----

export function openTranslate(): void {
    globalStore.set(translateOpenAtom, true);
}

export function closeTranslate(): void {
    flushPending();
    // a suggestion is offered while the panel is up; its copy is not offered again
    globalStore.set(translateClipAtom, null);
    globalStore.set(translateOpenAtom, false);
}

/** The `translate` binding, the rail's button and Float's Translate tab. */
export function toggleTranslate(): void {
    if (globalStore.get(translateOpenAtom)) {
        closeTranslate();
    } else {
        openTranslate();
    }
}

// ---- Float ----

// One open flag serves the rail's panel (drawn only outside Float, cockpitshell.tsx) and Float's (drawn only in it,
// cockpit-root.tsx), so a flag left set across a switch would bring the other variant up over the new view: entering or
// leaving Float closes the panel.
globalStore.sub(floatModeAtom, closeTranslate);
