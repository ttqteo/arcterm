// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Listen's player: reads a reply's speech parts (studylisten.ts) aloud one after another, through translatespeech.ts.
// One reply reads at a time in the whole app, so the player is a module, not one per button: a button asks it to
// start or stop and draws from `listeningAtom`.
//
// Three things end a reading besides its last part, and none may start the next part:
// - the player's own stop or a start for another reply: a cancelled utterance fires onend/onerror in Chromium (a
//   little later, so after the new reading began), so every start and stop raises `generation` and an onEnd of an
//   older one does nothing;
// - speech another caller starts or stops (Quick translate, Today's Listen, the monthly test): their speak() and
//   stopSpeaking() cancel the player's utterance the same way, but under the player's own generation, so the player
//   keeps translatespeech's `speechEpoch()` from its own last speak() and ends itself when it has moved on;
// - a webview with no speech at all: nothing starts and nothing throws.

import { globalStore } from "@/app/store/jotaiStore";
import { cannotSpeak, speak, speechEpoch, stopSpeaking } from "@/app/view/agents/translatespeech";
import { atom, type PrimitiveAtom } from "jotai";
import { STUDY_RATE, type SpeechPart } from "./studylisten";

/** Who is being read and which of its blocks, or null when nothing is. The owner is the reading button's key (a
 *  reply's, or the Read tab's), so a button draws "Stop" only for its own reading. */
export const listeningAtom = atom<{ owner: string; block: number | null } | null>(null) as PrimitiveAtom<{
    owner: string;
    block: number | null;
} | null>;

const LISTEN_KEY = "chat.listen";

function readListenOn(): boolean {
    try {
        return localStorage.getItem(LISTEN_KEY) !== "false";
    } catch {
        return true;
    }
}

const listenOnAtom = atom<boolean>(readListenOn());

/** Settings → Appearance → Chat's Listen switch: whether Chat draws Listen under a reply in English study mode. On unless
 *  localStorage `chat.listen` says false. Turning it off stops a reply being read, whose button is about to go. */
export const chatListenOnAtom = atom(
    (get) => get(listenOnAtom),
    (get, set, next: boolean) => {
        set(listenOnAtom, next);
        const playing = get(listeningAtom)?.owner;
        if (!next && playing?.startsWith(REPLY_OWNER) === true) {
            stopListening(playing);
        }
        try {
            localStorage.setItem(LISTEN_KEY, next ? "true" : "false");
        } catch {
            // storage unavailable: the switch holds for this session
        }
    }
);

/** The start of a reply's owner key (`reply:<session>:<item>`), which tells a reply's reading from the Read tab's. */
export const REPLY_OWNER = "reply:";

interface Reading {
    owner: string;
    parts: readonly SpeechPart[];
    index: number;
    onBlock: (block: number | null) => void;
    /** speechEpoch() right after this reading's own latest speak() */
    epoch: number;
}

let generation = 0;
let reading: Reading | null = null;

/** Ends the reading in play, without touching the voice: the callers below cut that off or leave it to whoever did. */
function endReading(): void {
    const r = reading;
    reading = null;
    generation++;
    globalStore.set(listeningAtom, null);
    r?.onBlock(null);
}

function speakPart(r: Reading): void {
    const part = r.parts[r.index];
    const gen = generation;
    // an utterance may fire both onend and onerror (a webview's cancel does): the part ends once
    let ended = false;
    const onEnd = () => {
        if (!ended) {
            ended = true;
            partEnded(gen);
        }
    };
    speak(part.text, "en", { rate: STUDY_RATE, onEnd });
    r.epoch = speechEpoch();
    globalStore.set(listeningAtom, { owner: r.owner, block: part.block });
    r.onBlock(part.block);
}

function partEnded(gen: number): void {
    const r = reading;
    if (gen !== generation || r == null) {
        return;
    }
    if (speechEpoch() !== r.epoch) {
        // speak() or stopSpeaking() of another caller cut this utterance off: let that caller's speech be
        endReading();
        return;
    }
    r.index++;
    if (r.index >= r.parts.length) {
        endReading();
        return;
    }
    speakPart(r);
}

/** Reads `parts` aloud, one after another, stopping whatever read before. `onBlock` gets the block being read, and
 *  null when the reading ends however it ends. With no speech in the webview, or no parts, it gets null at once. */
export function startListening(
    owner: string,
    parts: readonly SpeechPart[],
    onBlock: (block: number | null) => void
): void {
    const playing = reading != null;
    endReading();
    if (parts.length === 0 || cannotSpeak([], "en") != null) {
        if (playing) {
            stopSpeaking();
        }
        onBlock(null);
        return;
    }
    reading = { owner, parts, index: 0, onBlock, epoch: 0 };
    speakPart(reading);
}

/** Stops the reading: whatever plays with no owner, only that owner's reading with one. */
export function stopListening(owner?: string): void {
    if (reading == null || (owner !== undefined && reading.owner !== owner)) {
        return;
    }
    endReading();
    stopSpeaking();
}
