// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    loadStudyState,
    setEnglishOnly,
    setStudyLevel,
    snoozeStudyNudge,
    startStudyFeed,
    studyStateAtom,
} from "./studystore";

type Pending = { resolve: (s: StudyState) => void; reject: (e: Error) => void; data?: CommandStudySetData };
const reads: Pending[] = [];
const sets: Pending[] = [];
let handler: ((e: { data?: { part?: string } }) => void) | null = null;
let subscribed = 0;
const reconnectHandlers: (() => void)[] = [];

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        StudyStateCommand: () => new Promise<StudyState>((resolve, reject) => reads.push({ resolve, reject })),
        StudySetCommand: (_client: unknown, data: CommandStudySetData) =>
            new Promise<StudyState>((resolve, reject) => sets.push({ resolve, reject, data })),
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/wps", () => ({
    waveEventSubscribeSingle: (sub: { handler: (e: { data?: { part?: string } }) => void }) => {
        handler = sub.handler;
        subscribed++;
        return () => {
            subscribed--;
            handler = null;
        };
    },
}));
vi.mock("@/app/store/ws", () => ({
    addWSReconnectHandler: (h: () => void) => reconnectHandlers.push(h),
    removeWSReconnectHandler: (h: () => void) => {
        const i = reconnectHandlers.indexOf(h);
        if (i >= 0) reconnectHandlers.splice(i, 1);
    },
}));

const state = (patch: Partial<StudyState> = {}): StudyState => ({
    englishonly: false,
    level: "Easy",
    levelsince: 0,
    offdays: 0,
    nudge: false,
    todaydone: 0,
    due: 0,
    words: 0,
    notesdir: "",
    ...patch,
});
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    reads.length = 0;
    sets.length = 0;
    reconnectHandlers.length = 0;
    handler = null;
    subscribed = 0;
    globalStore.set(studyStateAtom, null);
    vi.restoreAllMocks();
});

describe("loadStudyState", () => {
    it("puts wavesrv's state in the atom", async () => {
        const read = loadStudyState();
        reads[0].resolve(state({ englishonly: true, level: "Medium" }));
        await read;
        expect(globalStore.get(studyStateAtom)).toEqual(state({ englishonly: true, level: "Medium" }));
    });

    it("logs a failed read and keeps the last value", async () => {
        globalStore.set(studyStateAtom, state({ words: 7 }));
        const read = loadStudyState();
        reads[0].reject(new Error("study: not built yet"));
        await read;
        expect(globalStore.get(studyStateAtom)).toEqual(state({ words: 7 }));
        expect(console.warn).toHaveBeenCalledWith("[study] state not read:", "study: not built yet");
    });

    it("drops a read that lands after a newer one", async () => {
        const first = loadStudyState();
        const second = loadStudyState();
        reads[1].resolve(state({ words: 2 }));
        await second;
        reads[0].resolve(state({ words: 1 }));
        await first;
        expect(globalStore.get(studyStateAtom)?.words).toBe(2);
    });
});

describe("the writes", () => {
    it("send only what they change and keep the answer", async () => {
        const on = setEnglishOnly(true);
        expect(sets[0].data).toEqual({ englishonly: true });
        sets[0].resolve(state({ englishonly: true }));
        await on;
        expect(globalStore.get(studyStateAtom)?.englishonly).toBe(true);

        const level = setStudyLevel("Hard");
        expect(sets[1].data).toEqual({ level: "Hard" });
        sets[1].resolve(state({ englishonly: true, level: "Hard" }));
        await level;
        expect(globalStore.get(studyStateAtom)?.level).toBe("Hard");

        const snooze = snoozeStudyNudge();
        expect(sets[2].data).toEqual({ snooze: true });
        sets[2].resolve(state({ englishonly: true, level: "Hard" }));
        await snooze;
    });

    it("send englishonly false, not nothing, when the button turns it off", async () => {
        const off = setEnglishOnly(false);
        expect(sets[0].data).toEqual({ englishonly: false });
        sets[0].resolve(state());
        await off;
    });

    it("log a failed write, keep the last value, and do not throw", async () => {
        globalStore.set(studyStateAtom, state({ englishonly: true }));
        const off = setEnglishOnly(false);
        sets[0].reject(new Error("boom"));
        await expect(off).resolves.toBeUndefined();
        expect(globalStore.get(studyStateAtom)?.englishonly).toBe(true);
        expect(console.warn).toHaveBeenCalledWith("[study] change not saved:", "boom");
    });

    it("drop a read that began before the write was answered", async () => {
        const read = loadStudyState();
        const write = setEnglishOnly(true);
        sets[0].resolve(state({ englishonly: true }));
        await write;
        reads[0].resolve(state({ englishonly: false }));
        await read;
        expect(globalStore.get(studyStateAtom)?.englishonly).toBe(true);
    });
});

describe("startStudyFeed", () => {
    it("reads once, then reads again for the parts that move the state", async () => {
        const stop = startStudyFeed();
        expect(reads).toHaveLength(1);
        reads[0].resolve(state({ words: 1 }));
        await flush();

        for (const part of ["state", "today", "words"]) {
            handler!({ data: { part } });
        }
        expect(reads).toHaveLength(4);
        stop();
    });

    it("ignores the parts the state does not carry, and reads for an event with no part", async () => {
        const stop = startStudyFeed();
        const base = reads.length;
        for (const part of ["notes", "overview"]) {
            handler!({ data: { part } });
        }
        expect(reads).toHaveLength(base);
        handler!({});
        expect(reads).toHaveLength(base + 1);
        stop();
    });

    it("reads again after the websocket reconnects", async () => {
        const stop = startStudyFeed();
        const base = reads.length;
        expect(reconnectHandlers).toHaveLength(1);
        reconnectHandlers[0]();
        expect(reads).toHaveLength(base + 1);
        stop();
    });

    it("shares one subscription between readers and ends it with the last", async () => {
        const stopA = startStudyFeed();
        const stopB = startStudyFeed();
        expect(subscribed).toBe(1);
        expect(reconnectHandlers).toHaveLength(1);
        expect(reads).toHaveLength(1);

        stopA();
        stopA(); // a second stop of the same reader changes nothing
        expect(subscribed).toBe(1);
        stopB();
        expect(subscribed).toBe(0);
        expect(reconnectHandlers).toHaveLength(0);

        const stopC = startStudyFeed();
        expect(subscribed).toBe(1);
        stopC();
    });
});
