// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { speak, stopSpeaking } from "@/app/view/agents/translatespeech";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SpeechPart } from "./studylisten";
import { listeningAtom, startListening, stopListening } from "./studylistenstore";

class FakeUtterance {
    text: string;
    rate = 1;
    lang = "";
    voice: unknown = null;
    onend: ((e?: unknown) => void) | null = null;
    onerror: ((e?: unknown) => void) | null = null;
    constructor(text: string) {
        this.text = text;
    }
}

/** A speechSynthesis that records what is spoken. cancel() fires onerror on the utterance being spoken at once, as
 *  Chromium does (a little later there). */
function makeSynth() {
    let speaking: FakeUtterance | null = null;
    const spoken: FakeUtterance[] = [];
    return {
        spoken,
        speak: vi.fn((u: FakeUtterance) => {
            speaking = u;
            spoken.push(u);
        }),
        cancel: vi.fn(() => {
            const u = speaking;
            speaking = null;
            u?.onerror?.({ error: "interrupted" });
        }),
        getVoices: () => [],
        addEventListener: () => {},
        removeEventListener: () => {},
        /** the utterance being spoken reaches its end */
        finish() {
            const u = speaking;
            speaking = null;
            u?.onend?.();
        },
        /** an utterance fails: it is no longer being spoken */
        fail(u: FakeUtterance) {
            if (speaking === u) {
                speaking = null;
            }
            u.onerror?.({ error: "synthesis-failed" });
        },
    };
}

const PARTS: SpeechPart[] = [
    { block: 0, text: "First." },
    { block: 2, text: "Second." },
    { block: 2, text: "Third." },
];
const OTHER: SpeechPart[] = [{ block: 5, text: "Other." }];

let synth: ReturnType<typeof makeSynth>;

beforeEach(() => {
    synth = makeSynth();
    vi.stubGlobal("window", { speechSynthesis: synth });
    vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
    stopListening();
    synth.spoken.length = 0;
    synth.speak.mockClear();
    synth.cancel.mockClear();
});

afterEach(() => {
    stopListening();
    vi.unstubAllGlobals();
});

describe("startListening", () => {
    it("speaks the parts in turn at rate 0.9 and reports the block being read", () => {
        const onBlock = vi.fn();
        startListening("a", PARTS, onBlock);
        expect(synth.spoken.map((u) => u.text)).toEqual(["First."]);
        expect(synth.spoken[0].rate).toBe(0.9);
        expect(synth.spoken[0].lang).toBe("en");
        expect(onBlock).toHaveBeenLastCalledWith(0);
        expect(globalStore.get(listeningAtom)).toEqual({ owner: "a", block: 0 });

        synth.finish();
        expect(synth.spoken.map((u) => u.text)).toEqual(["First.", "Second."]);
        expect(onBlock).toHaveBeenLastCalledWith(2);
        expect(globalStore.get(listeningAtom)).toEqual({ owner: "a", block: 2 });

        synth.finish();
        expect(synth.spoken.map((u) => u.text)).toEqual(["First.", "Second.", "Third."]);

        synth.finish();
        expect(synth.spoken).toHaveLength(3);
        expect(onBlock).toHaveBeenLastCalledWith(null);
        expect(onBlock.mock.calls.map((c) => c[0])).toEqual([0, 2, 2, null]);
        expect(globalStore.get(listeningAtom)).toBeNull();
    });

    it("moves on after a part that errors", () => {
        const onBlock = vi.fn();
        startListening("a", PARTS, onBlock);
        synth.fail(synth.spoken[0]);
        expect(synth.spoken.map((u) => u.text)).toEqual(["First.", "Second."]);
        expect(globalStore.get(listeningAtom)).toEqual({ owner: "a", block: 2 });
    });

    it("counts a part once when its utterance fires both onend and onerror", () => {
        const onBlock = vi.fn();
        startListening("a", PARTS, onBlock);
        const first = synth.spoken[0];
        synth.finish();
        first.onerror?.({ error: "interrupted" });
        first.onend?.();
        expect(synth.spoken.map((u) => u.text)).toEqual(["First.", "Second."]);
        expect(globalStore.get(listeningAtom)).toEqual({ owner: "a", block: 2 });
    });

    it("stops the reply that plays when another starts, and the cancelled utterance starts nothing", () => {
        const onA = vi.fn();
        const onB = vi.fn();
        startListening("a", PARTS, onA);
        const cancelled = synth.spoken[0];
        startListening("b", OTHER, onB);
        expect(onA).toHaveBeenLastCalledWith(null);
        expect(synth.spoken.map((u) => u.text)).toEqual(["First.", "Other."]);
        expect(onB).toHaveBeenLastCalledWith(5);
        expect(globalStore.get(listeningAtom)).toEqual({ owner: "b", block: 5 });

        // Chromium fires the cancelled utterance's onerror a little later, and some webviews fire onend too
        cancelled.onerror?.({ error: "interrupted" });
        cancelled.onend?.();
        expect(synth.spoken.map((u) => u.text)).toEqual(["First.", "Other."]);
        expect(globalStore.get(listeningAtom)).toEqual({ owner: "b", block: 5 });
        expect(onB).toHaveBeenCalledTimes(1);
    });

    it("restarting the same owner begins again from the first part", () => {
        const onBlock = vi.fn();
        startListening("a", PARTS, onBlock);
        synth.finish();
        startListening("a", PARTS, onBlock);
        expect(synth.spoken.map((u) => u.text)).toEqual(["First.", "Second.", "First."]);
        expect(globalStore.get(listeningAtom)).toEqual({ owner: "a", block: 0 });
    });

    it("with no speech at all reports no block at once and plays nothing", () => {
        vi.stubGlobal("window", {});
        const onBlock = vi.fn();
        expect(() => startListening("a", PARTS, onBlock)).not.toThrow();
        expect(onBlock).toHaveBeenCalledTimes(1);
        expect(onBlock).toHaveBeenCalledWith(null);
        expect(globalStore.get(listeningAtom)).toBeNull();
        expect(() => stopListening()).not.toThrow();
    });

    it("with no parts reports no block at once and plays nothing", () => {
        const onBlock = vi.fn();
        startListening("a", [], onBlock);
        expect(onBlock).toHaveBeenCalledWith(null);
        expect(synth.spoken).toHaveLength(0);
        expect(globalStore.get(listeningAtom)).toBeNull();
    });
});

describe("stopListening", () => {
    it("an owner stops only its own reading", () => {
        const onA = vi.fn();
        const onB = vi.fn();
        startListening("a", PARTS, onA);
        startListening("b", OTHER, onB);
        onA.mockClear();
        onB.mockClear();
        synth.cancel.mockClear();

        stopListening("a");
        expect(onB).not.toHaveBeenCalled();
        expect(onA).not.toHaveBeenCalled();
        expect(synth.cancel).not.toHaveBeenCalled();
        expect(globalStore.get(listeningAtom)).toEqual({ owner: "b", block: 5 });

        stopListening();
        expect(onB).toHaveBeenCalledWith(null);
        expect(synth.cancel).toHaveBeenCalled();
        expect(globalStore.get(listeningAtom)).toBeNull();
        // the cancelled utterance's onerror starts nothing
        expect(synth.spoken.map((u) => u.text)).toEqual(["First.", "Other."]);
    });

    it("stops its own reading when named, and the part after the cancelled one never plays", () => {
        const onA = vi.fn();
        startListening("a", PARTS, onA);
        stopListening("a");
        expect(onA).toHaveBeenLastCalledWith(null);
        expect(globalStore.get(listeningAtom)).toBeNull();
        expect(synth.spoken).toHaveLength(1);
    });

    it("silences nothing when the player is not reading", () => {
        stopListening();
        stopListening("a");
        expect(synth.cancel).not.toHaveBeenCalled();
    });
});

describe("speech another caller starts or stops", () => {
    it("ends the reading, and plays no next part, when another caller speaks (Quick translate, Today's Listen)", () => {
        const onA = vi.fn();
        startListening("a", PARTS, onA);
        speak("x", "en");
        // the outside speak() cancelled the player's utterance: its onerror reached the player already
        expect(onA).toHaveBeenLastCalledWith(null);
        expect(globalStore.get(listeningAtom)).toBeNull();
        expect(synth.spoken.map((u) => u.text)).toEqual(["First.", "x"]);

        // a late onerror or onend of the cancelled utterance changes nothing either
        synth.spoken[0].onerror?.({ error: "interrupted" });
        expect(synth.spoken.map((u) => u.text)).toEqual(["First.", "x"]);
    });

    it("ends the reading, and plays no next part, when another caller stops speech", () => {
        const onA = vi.fn();
        startListening("a", PARTS, onA);
        stopSpeaking();
        expect(onA).toHaveBeenLastCalledWith(null);
        expect(globalStore.get(listeningAtom)).toBeNull();
        expect(synth.spoken.map((u) => u.text)).toEqual(["First."]);
    });

    it("ends the reading when the cancel's event comes after the outside speak() has returned", () => {
        // a webview that fires the cancelled utterance's onerror later, not within cancel()
        const late: (() => void)[] = [];
        synth.cancel.mockImplementation(() => {
            const u = synth.spoken[synth.spoken.length - 1];
            late.push(() => u?.onerror?.({ error: "interrupted" }));
        });
        const onA = vi.fn();
        startListening("a", PARTS, onA);
        speak("x", "en");
        expect(onA).not.toHaveBeenLastCalledWith(null);
        for (const f of late) {
            f();
        }
        expect(onA).toHaveBeenLastCalledWith(null);
        expect(globalStore.get(listeningAtom)).toBeNull();
        expect(synth.spoken.map((u) => u.text)).toEqual(["First.", "x"]);
    });

    it("does not end on its own parts: a part ending naturally still moves to the next", () => {
        const onA = vi.fn();
        startListening("a", PARTS, onA);
        synth.finish();
        synth.finish();
        expect(synth.spoken.map((u) => u.text)).toEqual(["First.", "Second.", "Third."]);
        expect(globalStore.get(listeningAtom)).toEqual({ owner: "a", block: 2 });
    });
});
