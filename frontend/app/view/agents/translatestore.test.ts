// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Add to notebook goes through addStudyWord, whose toasts are what the person sees of an add
const pushToast = vi.hoisted(() => vi.fn());
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast }));
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: { TranslateCommand: vi.fn(), StudyCountCommand: vi.fn(), StudyWordAddCommand: vi.fn() },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
// the key's digest is the real crypto's, which answers off the fake clock; studykey.test.ts pins the key itself
vi.mock("@/app/view/study/studykey", () => ({ studyKey: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("./floatstore", async () => {
    const { atom } = await import("jotai");
    return { enterFloat: vi.fn(), floatModeAtom: atom(false) };
});

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { studyKey } from "@/app/view/study/studykey";
import { invoke } from "@tauri-apps/api/core";
import { floatModeAtom } from "./floatstore";
import { AUTO_ADD_AT, LOOKUP_GAP_MS, LOOKUPS_KEY } from "./translatelookups";
import {
    DEFAULT_PAIR,
    entryKey,
    HISTORY_KEY,
    HISTORY_SETTLE_MS,
    PAIR_KEY,
    TRANSLATE_DEBOUNCE_MS,
    TRANSLATE_TIMEOUT_MS,
    translateErrorLine,
    type TranslateResult,
} from "./translatemodel";
import {
    acceptClipSuggestion,
    addLookupToNotebook,
    checkClipboard,
    clearTranslate,
    closeTranslate,
    openTranslate,
    readStoredHistory,
    readStoredPair,
    removeHistoryEntry,
    reuseHistoryEntry,
    setPair,
    setTranslateText,
    swapTranslate,
    toggleHistoryStar,
    toggleTranslate,
    translateAddAtom,
    translateClipAtom,
    translateClipBlockedAtom,
    translateErrorAtom,
    translateHistoryAtom,
    translateLookupAtom,
    translateLookupsAtom,
    translateOpenAtom,
    translatePairAtom,
    translateResultAtom,
    translateTextAtom,
} from "./translatestore";

const rpc = vi.mocked(RpcApi.TranslateCommand);
const countRpc = vi.mocked(RpcApi.StudyCountCommand);
const addRpc = vi.mocked(RpcApi.StudyWordAddCommand);

const answer = (translation: string, source = "en"): TranslateResult => ({ translation, source });

// a reply the test settles by hand, so two requests can be answered out of order
function deferred() {
    let resolve!: (r: TranslateResult) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<TranslateResult>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

const text = () => globalStore.get(translateTextAtom);
const result = () => globalStore.get(translateResultAtom);
const error = () => globalStore.get(translateErrorAtom);
const pair = () => globalStore.get(translatePairAtom);

beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    // a request or timer left by the last test must not leak into this one
    clearTranslate();
    closeTranslate();
    globalStore.set(floatModeAtom, false);
    globalStore.set(translatePairAtom, { ...DEFAULT_PAIR });
    globalStore.set(translateHistoryAtom, []);
    globalStore.set(translateAddAtom, null);
    rpc.mockImplementation(async (_c, req) => answer(`vi:${req.text}`));
    vi.mocked(studyKey).mockImplementation(async (t) => `key:${t}`);
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("setTranslateText", () => {
    it("sends one request, TRANSLATE_DEBOUNCE_MS after the last keystroke", async () => {
        setTranslateText("c");
        await vi.advanceTimersByTimeAsync(300);
        setTranslateText("compaction");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS - 1);
        expect(rpc).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(rpc).toHaveBeenCalledWith(
            {},
            { source: "en", target: "vi", text: "compaction" },
            { timeout: TRANSLATE_TIMEOUT_MS }
        );
        expect(result()).toEqual(answer("vi:compaction"));
    });
    it("shows the text at once, before any request", () => {
        setTranslateText("hello");
        expect(text()).toBe("hello");
        expect(rpc).not.toHaveBeenCalled();
    });
    it("never lets a stale reply overwrite a newer one", async () => {
        const first = deferred();
        const second = deferred();
        rpc.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        setTranslateText("one");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        setTranslateText("two");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        expect(rpc).toHaveBeenCalledTimes(2);
        second.resolve(answer("hai"));
        await vi.advanceTimersByTimeAsync(0);
        first.resolve(answer("mot"));
        await vi.advanceTimersByTimeAsync(0);
        expect(result()).toEqual(answer("hai"));
    });
    it("drops a stale failure as well", async () => {
        const first = deferred();
        const second = deferred();
        rpc.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
        setTranslateText("one");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        setTranslateText("two");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        second.resolve(answer("hai"));
        await vi.advanceTimersByTimeAsync(0);
        first.reject(new Error("late"));
        await vi.advanceTimersByTimeAsync(0);
        expect(error()).toBeNull();
        expect(result()).toEqual(answer("hai"));
    });
    it("drops a reply that arrives after the box was emptied", async () => {
        const reply = deferred();
        rpc.mockReturnValueOnce(reply.promise);
        setTranslateText("one");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        setTranslateText("");
        reply.resolve(answer("mot"));
        await vi.advanceTimersByTimeAsync(0);
        expect(result()).toBeNull();
    });
    it("treats whitespace as blank: nothing is sent and the translation goes", async () => {
        setTranslateText("one");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        expect(result()).not.toBeNull();
        setTranslateText("   ");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(result()).toBeNull();
    });
    it("cancels the request a blank text overtakes", async () => {
        setTranslateText("one");
        setTranslateText("");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS * 2);
        expect(rpc).not.toHaveBeenCalled();
    });
});

describe("clearTranslate", () => {
    it("empties the input, the translation and the error", async () => {
        setTranslateText("one");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        clearTranslate();
        expect(text()).toBe("");
        expect(result()).toBeNull();
        expect(error()).toBeNull();
    });
    it("drops a reply still out, so a late one never refills the cleared result", async () => {
        const reply = deferred();
        rpc.mockReturnValueOnce(reply.promise);
        setTranslateText("one");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        clearTranslate();
        reply.resolve(answer("mot"));
        await vi.advanceTimersByTimeAsync(0);
        expect(result()).toBeNull();
    });
    it("cancels a request still waiting on the debounce", async () => {
        setTranslateText("one");
        clearTranslate();
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS * 2);
        expect(rpc).not.toHaveBeenCalled();
    });
});

describe("setPair", () => {
    it("translates the current text into the new pair at once, without the debounce pause", async () => {
        setTranslateText("hello");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        rpc.mockClear();
        setPair({ source: "en", target: "fr" });
        await vi.advanceTimersByTimeAsync(0);
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(rpc).toHaveBeenCalledWith(
            {},
            { source: "en", target: "fr", text: "hello" },
            { timeout: TRANSLATE_TIMEOUT_MS }
        );
        expect(pair()).toEqual({ source: "en", target: "fr" });
    });
    it("sends nothing for a blank box", async () => {
        setPair({ source: "en", target: "fr" });
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        expect(rpc).not.toHaveBeenCalled();
    });
    it("round-trips through localStorage", () => {
        const store = new Map<string, string>();
        vi.stubGlobal("localStorage", {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => void store.set(k, v),
        });
        setPair({ source: "auto", target: "ja" });
        expect(JSON.parse(store.get(PAIR_KEY) ?? "null")).toEqual({ source: "auto", target: "ja" });
        expect(readStoredPair()).toEqual({ source: "auto", target: "ja" });
    });
    it("reads the default when storage is missing, throws or holds garbage", () => {
        expect(readStoredPair()).toEqual(DEFAULT_PAIR);
        vi.stubGlobal("localStorage", {
            getItem: () => {
                throw new Error("blocked");
            },
            setItem: () => {
                throw new Error("blocked");
            },
        });
        expect(readStoredPair()).toEqual(DEFAULT_PAIR);
        setPair({ source: "en", target: "de" });
        expect(pair()).toEqual({ source: "en", target: "de" });
        vi.stubGlobal("localStorage", { getItem: () => "{not json", setItem: () => {} });
        expect(readStoredPair()).toEqual(DEFAULT_PAIR);
    });
});

describe("swapTranslate", () => {
    it("flips the pair, moves the translation into the input and translates it back at once", async () => {
        setTranslateText("hello");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        rpc.mockClear();
        swapTranslate();
        expect(pair()).toEqual({ source: "vi", target: "en" });
        expect(text()).toBe("vi:hello");
        expect(result()).toBeNull();
        await vi.advanceTimersByTimeAsync(0);
        expect(rpc).toHaveBeenCalledWith(
            {},
            { source: "vi", target: "en", text: "vi:hello" },
            { timeout: TRANSLATE_TIMEOUT_MS }
        );
        expect(result()).toEqual(answer("vi:vi:hello"));
    });
    it("uses the detected language as the target when the source is Detect language", async () => {
        globalStore.set(translatePairAtom, { source: "auto", target: "vi" });
        rpc.mockResolvedValueOnce(answer("xin chao", "fr"));
        setTranslateText("bonjour");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        swapTranslate();
        expect(pair()).toEqual({ source: "vi", target: "fr" });
        expect(text()).toBe("xin chao");
    });
    it("does nothing from Detect language before anything is detected", async () => {
        globalStore.set(translatePairAtom, { source: "auto", target: "vi" });
        setTranslateText("bonjour");
        swapTranslate();
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        expect(pair()).toEqual({ source: "auto", target: "vi" });
        expect(text()).toBe("bonjour");
        // the one request is the typed text's own
        expect(rpc).toHaveBeenCalledTimes(1);
    });
});

describe("the engine", () => {
    it("falls through the native stub to the RPC", async () => {
        setTranslateText("hello");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(result()).toEqual(answer("vi:hello"));
    });
    it("asks a scenario's stub first, and never the RPC", async () => {
        const stub = vi.fn(async (req: { text: string }) => answer(`stub:${req.text}`));
        vi.stubGlobal("window", { __arcTranslateStub: stub });
        setTranslateText("hello");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        expect(stub).toHaveBeenCalledWith({ source: "en", target: "vi", text: "hello" });
        expect(rpc).not.toHaveBeenCalled();
        expect(result()).toEqual(answer("stub:hello"));
    });
});

describe("a failed request", () => {
    it("sets the error line and keeps the text", async () => {
        const err = new Error("text is over 5000 characters");
        rpc.mockRejectedValueOnce(err);
        setTranslateText("hello");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        expect(error()).toBe(translateErrorLine(err));
        expect(text()).toBe("hello");
        expect(result()).toBeNull();
    });
    it("is cleared by the next answer", async () => {
        rpc.mockRejectedValueOnce(new Error("offline"));
        setTranslateText("hello");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        expect(error()).not.toBeNull();
        setTranslateText("hello!");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        expect(error()).toBeNull();
        expect(result()).toEqual(answer("vi:hello!"));
    });
    it("is cleared by emptying the box", async () => {
        rpc.mockRejectedValueOnce(new Error("offline"));
        setTranslateText("hello");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        clearTranslate();
        expect(error()).toBeNull();
    });
});

describe("the panel", () => {
    it("opens, closes and toggles", () => {
        openTranslate();
        expect(globalStore.get(translateOpenAtom)).toBe(true);
        closeTranslate();
        expect(globalStore.get(translateOpenAtom)).toBe(false);
        toggleTranslate();
        expect(globalStore.get(translateOpenAtom)).toBe(true);
        toggleTranslate();
        expect(globalStore.get(translateOpenAtom)).toBe(false);
    });
    it("keeps the text and the translation across a close", async () => {
        openTranslate();
        setTranslateText("hello");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        closeTranslate();
        expect(text()).toBe("hello");
        expect(result()).toEqual(answer("vi:hello"));
    });
});

describe("Float", () => {
    const open = () => globalStore.get(translateOpenAtom);
    it("closes the panel when Float starts, so the rail's panel does not turn into Float's", () => {
        openTranslate();
        globalStore.set(floatModeAtom, true);
        expect(open()).toBe(false);
    });
    it("closes the panel when Float ends, so Float's panel does not turn into the rail's", () => {
        globalStore.set(floatModeAtom, true);
        openTranslate();
        expect(open()).toBe(true);
        globalStore.set(floatModeAtom, false);
        expect(open()).toBe(false);
    });
    it("keeps the text and the translation across a Float round trip", async () => {
        setTranslateText("hello");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        globalStore.set(floatModeAtom, true);
        globalStore.set(floatModeAtom, false);
        expect(text()).toBe("hello");
        expect(result()).toEqual(answer("vi:hello"));
    });
    it("closing the panel leaves Float on", () => {
        globalStore.set(floatModeAtom, true);
        openTranslate();
        closeTranslate();
        expect(open()).toBe(false);
        expect(globalStore.get(floatModeAtom)).toBe(true);
    });
});

describe("history", () => {
    const history = () => globalStore.get(translateHistoryAtom);
    const texts = () => history().map((e) => e.text);
    // types a text and lets its answer arrive
    async function translateText(t: string) {
        setTranslateText(t);
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
    }

    it("records an answer once it has stood HISTORY_SETTLE_MS with no edit", async () => {
        await translateText("compaction");
        expect(history()).toEqual([]);
        await vi.advanceTimersByTimeAsync(HISTORY_SETTLE_MS);
        expect(history()).toEqual([
            expect.objectContaining({ text: "compaction", translation: "vi:compaction", source: "en", target: "vi" }),
        ]);
    });
    it("drops the answer to a half-typed word when typing goes on", async () => {
        await translateText("compa");
        await vi.advanceTimersByTimeAsync(HISTORY_SETTLE_MS / 2);
        await translateText("compaction");
        await vi.advanceTimersByTimeAsync(HISTORY_SETTLE_MS);
        expect(texts()).toEqual(["compaction"]);
    });
    it("records at once when the panel closes, the box is cleared, the pair changes or ⇄ is pressed", async () => {
        openTranslate();
        await translateText("close");
        closeTranslate();
        expect(texts()).toEqual(["close"]);
        await translateText("clear");
        clearTranslate();
        expect(texts()).toEqual(["clear", "close"]);
        await translateText("pair");
        setPair({ source: "en", target: "fr" });
        expect(texts()).toEqual(["pair", "clear", "close"]);
        await vi.advanceTimersByTimeAsync(HISTORY_SETTLE_MS);
        expect(history()[0]).toMatchObject({ text: "pair", target: "fr" });
        setPair({ ...DEFAULT_PAIR });
        await translateText("swap");
        swapTranslate();
        expect(history()[0]).toMatchObject({ text: "swap", target: "vi" });
    });
    it("records nothing for a failed request", async () => {
        rpc.mockRejectedValue(new Error("offline"));
        await translateText("hello");
        await vi.advanceTimersByTimeAsync(HISTORY_SETTLE_MS);
        closeTranslate();
        expect(history()).toEqual([]);
    });
    it("a row brings its pair and text back and translates them at once", async () => {
        await translateText("hello");
        closeTranslate();
        const [entry] = history();
        clearTranslate();
        setPair({ source: "en", target: "ja" });
        rpc.mockClear();
        reuseHistoryEntry(entry);
        expect(pair()).toEqual({ source: "en", target: "vi" });
        expect(text()).toBe("hello");
        // no debounce: the request is out before the debounce would have fired
        await vi.advanceTimersByTimeAsync(0);
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(result()).toEqual(answer("vi:hello"));
    });
    it("stars, unstars and removes a row", async () => {
        await translateText("assess");
        closeTranslate();
        const key = entryKey(history()[0]);
        toggleHistoryStar(key);
        expect(history()[0].starred).toBe(true);
        toggleHistoryStar(key);
        expect(history()[0].starred).toBe(false);
        removeHistoryEntry(key);
        expect(history()).toEqual([]);
    });
    it("round-trips through localStorage", async () => {
        const store = new Map<string, string>();
        vi.stubGlobal("localStorage", {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => void store.set(k, v),
        });
        await translateText("flashy");
        closeTranslate();
        toggleHistoryStar(entryKey(history()[0]));
        expect(readStoredHistory()).toEqual(history());
        expect(JSON.parse(store.get(HISTORY_KEY) ?? "[]")[0]).toMatchObject({ text: "flashy", starred: true });
    });
    it("holds the history for the session when storage is blocked", async () => {
        vi.stubGlobal("localStorage", {
            getItem: () => {
                throw new Error("blocked");
            },
            setItem: () => {
                throw new Error("blocked");
            },
        });
        expect(readStoredHistory()).toEqual([]);
        await translateText("skeptic");
        closeTranslate();
        expect(texts()).toEqual(["skeptic"]);
    });
});

describe("the paste suggestion", () => {
    const host = vi.mocked(invoke);
    const clip = () => globalStore.get(translateClipAtom);
    // the clipboard's change counter outlives a test in the store, so every copy here is newer than the last
    let change = 1000;
    function copy(text: string | null, blocked = false): number {
        change += 1;
        const now = change;
        host.mockImplementation(async (_cmd, args) => ({
            change: now,
            text: (args as { since: number }).since === now ? null : text,
            blocked,
        }));
        return now;
    }

    it("offers a copied word when the panel opens", async () => {
        openTranslate();
        copy("serendipity");
        await checkClipboard();
        expect(host).toHaveBeenCalledWith("clipboard_text", { since: expect.any(Number) });
        expect(clip()).toBe("serendipity");
    });
    it("offers nothing for a link or a file name", async () => {
        openTranslate();
        copy("https://example.com/a");
        await checkClipboard();
        expect(clip()).toBeNull();
        copy("photo.png");
        await checkClipboard();
        expect(clip()).toBeNull();
    });
    it("offers each copy once: closing passes it over, and reopening reads nothing new", async () => {
        openTranslate();
        const now = copy("glance");
        await checkClipboard();
        expect(clip()).toBe("glance");
        closeTranslate();
        expect(clip()).toBeNull();
        openTranslate();
        await checkClipboard();
        expect(host).toHaveBeenLastCalledWith("clipboard_text", { since: now });
        expect(clip()).toBeNull();
    });
    it("leaves a copy unread when the panel closed before the answer", async () => {
        openTranslate();
        copy("later");
        const check = checkClipboard();
        closeTranslate();
        await check;
        expect(clip()).toBeNull();
        openTranslate();
        await checkClipboard();
        expect(clip()).toBe("later");
    });
    it("taking it fills the box and translates at once, no debounce", async () => {
        openTranslate();
        copy("At a glance");
        await checkClipboard();
        acceptClipSuggestion();
        expect(text()).toBe("At a glance");
        expect(clip()).toBeNull();
        // the engine asks once its on-device check has passed: a tick, far short of TRANSLATE_DEBOUNCE_MS
        await vi.advanceTimersByTimeAsync(0);
        expect(rpc).toHaveBeenCalledWith(
            {},
            { source: "en", target: "vi", text: "At a glance" },
            { timeout: TRANSLATE_TIMEOUT_MS }
        );
        expect(result()).toEqual(answer("vi:At a glance"));
    });
    it("replaces the text the box held", async () => {
        openTranslate();
        setTranslateText("old words");
        copy("new words");
        await checkClipboard();
        acceptClipSuggestion();
        expect(text()).toBe("new words");
    });
    it("typing passes it over", async () => {
        openTranslate();
        copy("glance");
        await checkClipboard();
        setTranslateText("g");
        expect(clip()).toBeNull();
        acceptClipSuggestion();
        expect(text()).toBe("g");
    });
    it("is not the text the box holds or the translation just copied", async () => {
        openTranslate();
        setTranslateText("flashy");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        copy("vi:flashy");
        await checkClipboard();
        expect(clip()).toBeNull();
        copy("flashy");
        await checkClipboard();
        expect(clip()).toBeNull();
    });
    it("says when macOS denies the clipboard, and stops saying it once allowed", async () => {
        openTranslate();
        copy(null, true);
        await checkClipboard();
        expect(globalStore.get(translateClipBlockedAtom)).toBe(true);
        expect(clip()).toBeNull();
        copy("allowed");
        await checkClipboard();
        expect(globalStore.get(translateClipBlockedAtom)).toBe(false);
        expect(clip()).toBe("allowed");
    });
    it("survives a host that cannot answer", async () => {
        openTranslate();
        host.mockRejectedValue(new Error("the browser app answers no Tauri command clipboard_text"));
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        await checkClipboard();
        expect(clip()).toBeNull();
        warn.mockRestore();
    });
});

describe("English study lookups", () => {
    const lookup = () => globalStore.get(translateLookupAtom);
    const add = () => globalStore.get(translateAddAtom);
    // types a text and lets its answer, and the count that follows it, arrive
    async function translateText(t: string) {
        setTranslateText(t);
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        await vi.advanceTimersByTimeAsync(0);
    }

    describe("counting", () => {
        it("counts one lookup for an English word, keyed by the word", async () => {
            await translateText("  Flaky ");
            expect(studyKey).toHaveBeenCalledWith("Flaky");
            expect(countRpc).toHaveBeenCalledTimes(1);
            expect(countRpc).toHaveBeenCalledWith({}, { event: "lookup", key: "key:Flaky" });
        });
        it("counts a phrase of up to four words, and nothing longer", async () => {
            await translateText("out of scope");
            expect(countRpc).toHaveBeenCalledTimes(1);
            await translateText("at the end of the day");
            expect(countRpc).toHaveBeenCalledTimes(1);
        });
        it("counts every answer, so a word looked up twice counts twice", async () => {
            await translateText("flaky");
            await translateText("flaky ");
            expect(countRpc).toHaveBeenCalledTimes(2);
            expect(countRpc).toHaveBeenLastCalledWith({}, { event: "lookup", key: "key:flaky" });
        });
        it("counts a word from a row of the history as well", async () => {
            await translateText("flaky");
            closeTranslate();
            const [entry] = globalStore.get(translateHistoryAtom);
            clearTranslate();
            reuseHistoryEntry(entry);
            await vi.advanceTimersByTimeAsync(0);
            expect(countRpc).toHaveBeenCalledTimes(2);
        });
        it("counts nothing for text that is not English", async () => {
            setPair({ source: "fr", target: "vi" });
            await translateText("bonjour");
            expect(countRpc).not.toHaveBeenCalled();
            expect(lookup()).toBeNull();
        });
        it("counts nothing for a blank box, a failure or a number", async () => {
            await translateText("   ");
            rpc.mockRejectedValueOnce(new Error("offline"));
            await translateText("flaky");
            await translateText("42");
            expect(countRpc).not.toHaveBeenCalled();
        });
        it("counts nothing for an answer that was dropped as stale", async () => {
            const first = deferred();
            const second = deferred();
            rpc.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
            setTranslateText("one");
            await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
            setTranslateText("two");
            await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
            second.resolve(answer("hai"));
            await vi.advanceTimersByTimeAsync(0);
            first.resolve(answer("mot"));
            await vi.advanceTimersByTimeAsync(0);
            expect(countRpc).toHaveBeenCalledTimes(1);
            expect(countRpc).toHaveBeenCalledWith({}, { event: "lookup", key: "key:two" });
        });
        it("under Detect language counts what was found to be English, and nothing else", async () => {
            setPair({ source: "auto", target: "vi" });
            rpc.mockResolvedValueOnce(answer("xin chao", "fr"));
            await translateText("bonjour");
            expect(countRpc).not.toHaveBeenCalled();
            await translateText("hello");
            expect(countRpc).toHaveBeenCalledTimes(1);
            expect(countRpc).toHaveBeenCalledWith({}, { event: "lookup", key: "key:hello" });
        });
        it("counts a lookup into another language too, and keeps its translation out of the Vietnamese", async () => {
            setPair({ source: "en", target: "fr" });
            await translateText("flaky");
            expect(countRpc).toHaveBeenCalledTimes(1);
            expect(lookup()).toEqual({ word: "flaky", source: "lookup" });
        });
        it("logs a count that failed and leaves the answer as it was", async () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
            countRpc.mockRejectedValueOnce(new Error("wavesrv is down"));
            await translateText("flaky");
            expect(result()).toEqual(answer("vi:flaky"));
            expect(error()).toBeNull();
            expect(warn).toHaveBeenCalled();
            warn.mockRestore();
        });
        it("does not wait for the count to show the answer", async () => {
            countRpc.mockReturnValueOnce(new Promise<void>(() => {}));
            await translateText("flaky");
            expect(result()).toEqual(answer("vi:flaky"));
        });
    });

    describe("the lookup on screen", () => {
        it("is what Add to notebook sends: the word, its Vietnamese and the lookup source", async () => {
            await translateText("flaky");
            expect(lookup()).toEqual({ word: "flaky", vi: "vi:flaky", source: "lookup" });
        });
        it("goes with the answer: a clear, a failure, a swap and a longer text drop it", async () => {
            await translateText("flaky");
            clearTranslate();
            expect(lookup()).toBeNull();
            await translateText("flaky");
            rpc.mockRejectedValueOnce(new Error("offline"));
            await translateText("flaky!");
            expect(lookup()).toBeNull();
            await translateText("flaky");
            swapTranslate();
            expect(lookup()).toBeNull();
            setPair({ ...DEFAULT_PAIR });
            await translateText("one two three four five");
            expect(lookup()).toBeNull();
        });
    });

    describe("Add to notebook", () => {
        const entry = { word: "flaky", vi: "vi:flaky", source: "lookup" };

        it("sends the word and turns into Added", async () => {
            await translateText("flaky");
            const done = addLookupToNotebook();
            expect(add()).toEqual({ word: "flaky", status: "adding" });
            await done;
            expect(addRpc).toHaveBeenCalledTimes(1);
            expect(addRpc).toHaveBeenCalledWith({}, entry);
            expect(add()).toEqual({ word: "flaky", status: "added" });
        });
        it("sends nothing a second time while it is out or once it landed", async () => {
            await translateText("flaky");
            const first = addLookupToNotebook();
            await addLookupToNotebook();
            await first;
            await addLookupToNotebook();
            expect(addRpc).toHaveBeenCalledTimes(1);
        });
        it("shows a failure inline and tries again on the next press", async () => {
            addRpc.mockRejectedValueOnce(new Error("vault is read-only"));
            await translateText("flaky");
            await addLookupToNotebook();
            expect(add()).toEqual({
                word: "flaky",
                status: "failed",
                error: "Couldn't add to the notebook: vault is read-only. Try again.",
            });
            await addLookupToNotebook();
            expect(addRpc).toHaveBeenCalledTimes(2);
            expect(add()).toEqual({ word: "flaky", status: "added" });
        });
        it("does nothing with no lookup on screen", async () => {
            await addLookupToNotebook();
            setPair({ source: "fr", target: "vi" });
            await translateText("bonjour");
            await addLookupToNotebook();
            expect(addRpc).not.toHaveBeenCalled();
            expect(add()).toBeNull();
        });
        it("stays Added for the same word typed again, and goes with a different one", async () => {
            await translateText("flaky");
            await addLookupToNotebook();
            await translateText("flaky ");
            expect(add()).toEqual({ word: "flaky", status: "added" });
            await translateText("robust");
            expect(add()).toBeNull();
        });
        it("drops a failure at the next answer, so the line is not left under another lookup", async () => {
            addRpc.mockRejectedValueOnce(new Error("offline"));
            await translateText("flaky");
            await addLookupToNotebook();
            await translateText("flaky ");
            expect(add()).toBeNull();
        });
        it("does not mark a word the person moved on from while it was out", async () => {
            const out = deferred();
            addRpc.mockReturnValueOnce(out.promise as never);
            await translateText("flaky");
            const done = addLookupToNotebook();
            await translateText("robust");
            out.resolve(answer("") as never);
            await done;
            expect(add()).toBeNull();
        });
    });

    // the add is addStudyWord's (studyaddword.ts), so it shows the same toasts as Chat's and the Words tab's
    describe("Add to notebook, through addStudyWord", () => {
        const card = { word: "flaky", added: 1, due: 1, interval: 0, strength: 0, reps: 0, lapses: 0 };
        const toasts = () => pushToast.mock.calls.map((c) => c[0].title);

        it("shows the added toast, once, and sends the Vietnamese with the lookup source", async () => {
            addRpc.mockResolvedValueOnce({ word: card, existed: false });
            await translateText("flaky");
            await addLookupToNotebook();
            expect(toasts()).toEqual(["Added “flaky” to your words. Its meaning comes in a moment."]);
            expect(addRpc.mock.calls[0][1]).toEqual({ word: "flaky", vi: "vi:flaky", source: "lookup" });
            expect(add()).toEqual({ word: "flaky", status: "added" });
        });
        it("shows the already-there toast for a word the notebook has, and the button reads Added", async () => {
            addRpc.mockResolvedValueOnce({ word: card, existed: true });
            await translateText("flaky");
            await addLookupToNotebook();
            expect(toasts()).toEqual(["“flaky” is already in your words."]);
            expect(add()).toEqual({ word: "flaky", status: "added" });
        });
        it("keeps the failed line under the button, from the returned error, and toasts the failure too", async () => {
            vi.spyOn(console, "warn").mockImplementation(() => {});
            addRpc.mockRejectedValueOnce(new Error("vault is read-only"));
            await translateText("flaky");
            await addLookupToNotebook();
            expect(add()).toEqual({
                word: "flaky",
                status: "failed",
                error: "Couldn't add to the notebook: vault is read-only. Try again.",
            });
            expect(pushToast).toHaveBeenCalledWith(
                expect.objectContaining({
                    title: "Couldn't add “flaky”",
                    message: "vault is read-only",
                    level: "error",
                })
            );
        });
        it("sends a lookup with no Vietnamese as the word alone", async () => {
            addRpc.mockResolvedValueOnce({ word: card, existed: false });
            setPair({ source: "en", target: "fr" });
            await translateText("flaky");
            await addLookupToNotebook();
            expect(addRpc.mock.calls[0][1]).toEqual({ word: "flaky", source: "lookup" });
        });
        it("sends nothing and toasts nothing with no lookup on screen", async () => {
            await addLookupToNotebook();
            expect(addRpc).not.toHaveBeenCalled();
            expect(pushToast).not.toHaveBeenCalled();
        });
    });
});

describe("a word looked up often", () => {
    const card = { word: "anecdote", added: 1, due: 1, interval: 0, strength: 0, reps: 0, lapses: 0 };
    const counts = () => globalStore.get(translateLookupsAtom);

    // one lookup that settles into the history
    async function lookUp(t: string) {
        setTranslateText(t);
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        await vi.advanceTimersByTimeAsync(0);
        await vi.advanceTimersByTimeAsync(HISTORY_SETTLE_MS);
    }
    // the next lookup of the same word, past the gap: the box is cleared and the word typed again later
    async function lookUpLater(t: string) {
        clearTranslate();
        await vi.advanceTimersByTimeAsync(LOOKUP_GAP_MS);
        await lookUp(t);
    }

    beforeEach(() => {
        globalStore.set(translateLookupsAtom, {});
        addRpc.mockResolvedValue({ word: card, existed: false });
    });

    it("is counted once its answer settles, and kept in localStorage", async () => {
        const stored = new Map<string, string>();
        vi.stubGlobal("localStorage", {
            getItem: (k: string) => stored.get(k) ?? null,
            setItem: (k: string, v: string) => void stored.set(k, v),
        });
        await lookUp("anecdote");
        expect(counts().anecdote?.n).toBe(1);
        expect(JSON.parse(stored.get(LOOKUPS_KEY) ?? "{}").anecdote.n).toBe(1);
    });

    it("is not counted for a half-typed word the next keystroke passes over", async () => {
        setTranslateText("anec");
        await vi.advanceTimersByTimeAsync(TRANSLATE_DEBOUNCE_MS);
        await vi.advanceTimersByTimeAsync(0);
        await lookUp("anecdote");
        expect(counts().anec).toBeUndefined();
        expect(counts().anecdote?.n).toBe(1);
    });

    it("is counted once when looked up again within the gap", async () => {
        await lookUp("anecdote");
        clearTranslate();
        await lookUp("anecdote");
        expect(counts().anecdote?.n).toBe(1);
    });

    it(`goes into the notebook by itself at its ${AUTO_ADD_AT}rd lookup, with a toast that says why`, async () => {
        await lookUp("anecdote");
        for (let i = 1; i < AUTO_ADD_AT; i++) {
            expect(addRpc).not.toHaveBeenCalled();
            await lookUpLater("anecdote");
        }
        expect(addRpc).toHaveBeenCalledTimes(1);
        expect(addRpc.mock.calls[0][1]).toEqual({ word: "anecdote", vi: "vi:anecdote", source: "lookup" });
        expect(pushToast).toHaveBeenCalledWith(
            expect.objectContaining({ message: `You looked it up ${AUTO_ADD_AT} times.` })
        );
        expect(counts().anecdote?.added).toBe(true);
        // the word on screen reads Added
        expect(globalStore.get(translateAddAtom)).toEqual({ word: "anecdote", status: "added" });
        // and it is never added by itself again
        await lookUpLater("anecdote");
        expect(addRpc).toHaveBeenCalledTimes(1);
    });

    it("is never added by itself once it was added by hand", async () => {
        await lookUp("anecdote");
        await addLookupToNotebook();
        expect(addRpc).toHaveBeenCalledTimes(1);
        for (let i = 1; i <= AUTO_ADD_AT; i++) {
            await lookUpLater("anecdote");
        }
        expect(addRpc).toHaveBeenCalledTimes(1);
    });

    it("is due again at its next lookup when the add failed", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        addRpc.mockRejectedValueOnce(new Error("vault is read-only"));
        await lookUp("anecdote");
        for (let i = 1; i < AUTO_ADD_AT; i++) {
            await lookUpLater("anecdote");
        }
        expect(addRpc).toHaveBeenCalledTimes(1);
        expect(counts().anecdote?.added).toBeUndefined();
        await lookUpLater("anecdote");
        expect(addRpc).toHaveBeenCalledTimes(2);
        expect(counts().anecdote?.added).toBe(true);
        warn.mockRestore();
    });

    it("is only marked, with no toast, when the notebook has it already", async () => {
        addRpc.mockResolvedValue({ word: card, existed: true });
        await lookUp("anecdote");
        for (let i = 1; i < AUTO_ADD_AT; i++) {
            await lookUpLater("anecdote");
        }
        expect(addRpc).toHaveBeenCalledTimes(1);
        expect(pushToast).not.toHaveBeenCalled();
        expect(counts().anecdote?.added).toBe(true);
    });
});
