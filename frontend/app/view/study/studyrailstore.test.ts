// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    checkStudyToday,
    leaveCheckedItem,
    loadStudyToday,
    loadStudyWords,
    saveStudyHours,
    startTodayFeed,
    startWordsFeed,
    studyTodayAtom,
    studyTodayBusyAtom,
    studyTodayDraftsAtom,
    studyTodayErrorAtom,
    studyTodayPickAtom,
    studyWordsAtom,
} from "./studyrailstore";
import { studyStateAtom } from "./studystore";

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; data?: any };
const pending: Record<"state" | "today" | "words" | "check" | "config", Pending[]> = {
    state: [],
    today: [],
    words: [],
    check: [],
    config: [],
};
const defer = (name: keyof typeof pending) => (_client: unknown, data?: unknown) =>
    new Promise<any>((resolve, reject) => pending[name].push({ resolve, reject, data }));

type Handler = (e: { data?: { part?: string } }) => void;
let handlers: Handler[] = [];
const reconnectHandlers: (() => void)[] = [];

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        StudyStateCommand: (c: unknown) => defer("state")(c),
        StudyTodayCommand: (c: unknown) => defer("today")(c),
        StudyWordsCommand: (c: unknown) => defer("words")(c),
        StudyTodayCheckCommand: (c: unknown, data: unknown) => defer("check")(c, data),
        SetConfigCommand: (c: unknown, data: unknown) => defer("config")(c, data),
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: vi.fn() }));
vi.mock("@/app/store/wps", () => ({
    waveEventSubscribeSingle: (sub: { handler: Handler }) => {
        handlers.push(sub.handler);
        return () => {
            handlers = handlers.filter((h) => h !== sub.handler);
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

const today = (patch: Partial<StudyToday> = {}): StudyToday => ({
    date: "2026-12-09",
    items: [
        { kind: "intro", question: "Introduce yourself.", done: false },
        { kind: "star", question: "A time you fixed an incident.", done: false },
        { kind: "technical", question: "Explain your thesis.", done: false },
    ],
    ...patch,
});
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    for (const list of Object.values(pending)) list.length = 0;
    handlers = [];
    reconnectHandlers.length = 0;
    globalStore.set(studyTodayAtom, null);
    globalStore.set(studyWordsAtom, null);
    globalStore.set(studyStateAtom, null);
    globalStore.set(studyTodayPickAtom, null);
    globalStore.set(studyTodayDraftsAtom, {});
    globalStore.set(studyTodayBusyAtom, null);
    globalStore.set(studyTodayErrorAtom, null);
    vi.restoreAllMocks();
});

describe("the reads", () => {
    it("put today's practice and the notebook in their atoms", async () => {
        const t = loadStudyToday();
        pending.today[0].resolve(today());
        await t;
        expect(globalStore.get(studyTodayAtom)).toEqual(today());

        const w = loadStudyWords();
        pending.words[0].resolve({ words: [], mistakes: [] });
        await w;
        expect(globalStore.get(studyWordsAtom)).toEqual({ words: [], mistakes: [] });
    });

    it("log a failed read and keep the last value", async () => {
        globalStore.set(studyTodayAtom, today({ summary: "kept" }));
        const t = loadStudyToday();
        pending.today[0].reject(new Error("study: not built yet"));
        await t;
        expect(globalStore.get(studyTodayAtom)?.summary).toBe("kept");
        expect(console.warn).toHaveBeenCalledWith("[study] today not read:", "study: not built yet");
    });

    it("drop a read that lands after a newer one", async () => {
        const first = loadStudyToday();
        const second = loadStudyToday();
        pending.today[1].resolve(today({ summary: "newer" }));
        await second;
        pending.today[0].resolve(today({ summary: "older" }));
        await first;
        expect(globalStore.get(studyTodayAtom)?.summary).toBe("newer");
    });
});

describe("checkStudyToday", () => {
    const key = "2026-12-09:0";

    it("sends the index and the answer, holds the item busy, then keeps the checked item on show", async () => {
        globalStore.set(studyTodayDraftsAtom, { [key]: "I am working", "2026-12-09:1": "another draft" });
        const check = checkStudyToday(0, "I am working");
        expect(pending.check[0].data).toEqual({ index: 0, answer: "I am working" });
        expect(globalStore.get(studyTodayBusyAtom)).toBe(0);

        const checked = today();
        checked.items[0] = { ...checked.items[0], done: true, answer: "I am working", fixes: [] };
        pending.check[0].resolve(checked);
        await flush();
        // the tab's dot reads TodayDone, so the state is read again
        expect(pending.state).toHaveLength(1);
        pending.state[0].resolve({ todaydone: 1 });
        await check;

        expect(globalStore.get(studyTodayAtom)).toEqual(checked);
        expect(globalStore.get(studyTodayPickAtom)).toEqual({ date: "2026-12-09", index: 0 });
        expect(globalStore.get(studyTodayDraftsAtom)).toEqual({ "2026-12-09:1": "another draft" });
        expect(globalStore.get(studyTodayBusyAtom)).toBeNull();
        expect(globalStore.get(studyTodayErrorAtom)).toBeNull();
    });

    it("says it failed, keeps the typed answer and frees the item", async () => {
        globalStore.set(studyTodayDraftsAtom, { [key]: "I am working" });
        const check = checkStudyToday(0, "I am working");
        pending.check[0].reject(new Error("claude exited"));
        await check;
        expect(globalStore.get(studyTodayErrorAtom)).toBe("claude exited");
        expect(globalStore.get(studyTodayDraftsAtom)).toEqual({ [key]: "I am working" });
        expect(globalStore.get(studyTodayPickAtom)).toBeNull();
        expect(globalStore.get(studyTodayBusyAtom)).toBeNull();
        expect(console.warn).toHaveBeenCalledWith("[study] answer not checked:", "claude exited");
    });

    it("clears the last failure when it tries again", async () => {
        const first = checkStudyToday(0, "a");
        pending.check[0].reject(new Error("boom"));
        await first;
        expect(globalStore.get(studyTodayErrorAtom)).toBe("boom");
        const again = checkStudyToday(0, "a");
        expect(globalStore.get(studyTodayErrorAtom)).toBeNull();
        pending.check[1].reject(new Error("boom again"));
        await again;
    });

    it("sends one check at a time", async () => {
        const first = checkStudyToday(0, "a");
        void checkStudyToday(1, "b");
        expect(pending.check).toHaveLength(1);
        pending.check[0].reject(new Error("x"));
        await first;
        void checkStudyToday(1, "b");
        expect(pending.check).toHaveLength(2);
        pending.check[1].reject(new Error("x"));
        await flush();
    });

    it("lets go of the checked item on Next", () => {
        globalStore.set(studyTodayPickAtom, { date: "2026-12-09", index: 1 });
        leaveCheckedItem();
        expect(globalStore.get(studyTodayPickAtom)).toBeNull();
    });
});

describe("saveStudyHours", () => {
    it("writes the setting study:hours alone, then reads the state again for the row", async () => {
        const save = saveStudyHours("mon-sat 08:30-17:30");
        expect(pending.config).toHaveLength(1);
        expect(pending.config[0].data).toEqual({ "study:hours": "mon-sat 08:30-17:30" });
        expect(pending.state).toHaveLength(0);
        pending.config[0].resolve(undefined);
        await flush();
        // the row reads StudyState.hours, which the setting moved
        expect(pending.state).toHaveLength(1);
        pending.state[0].resolve({ hours: "mon-sat 08:30-17:30" });
        await expect(save).resolves.toBe(true);
        expect(globalStore.get(studyStateAtom)).toEqual({ hours: "mon-sat 08:30-17:30" });
    });

    it("writes `off` as it is", async () => {
        const save = saveStudyHours("off");
        expect(pending.config[0].data).toEqual({ "study:hours": "off" });
        pending.config[0].resolve(undefined);
        await flush();
        pending.state[0].resolve({ hours: "off" });
        await expect(save).resolves.toBe(true);
    });

    it("says it could not save, keeps the state and reads nothing again", async () => {
        globalStore.set(studyStateAtom, { hours: "mon-fri 09:00-18:00" } as StudyState);
        const save = saveStudyHours("off");
        pending.config[0].reject(new Error("config is read-only"));
        await expect(save).resolves.toBe(false);
        expect(pending.state).toHaveLength(0);
        expect(globalStore.get(studyStateAtom)).toEqual({ hours: "mon-fri 09:00-18:00" });
        expect(pushToast).toHaveBeenCalledWith({
            title: "Could not save the English hours",
            message: "config is read-only",
            level: "error",
        });
    });
});

describe("the feeds", () => {
    it("read once, then again for their own part and for an event with no part", async () => {
        const stop = startTodayFeed();
        expect(pending.today).toHaveLength(1);
        handlers[0]({ data: { part: "today" } });
        expect(pending.today).toHaveLength(2);
        handlers[0]({});
        expect(pending.today).toHaveLength(3);
        for (const part of ["words", "state", "notes", "overview"]) {
            handlers[0]({ data: { part } });
        }
        expect(pending.today).toHaveLength(3);
        stop();
    });

    it("keep the notebook's own part apart from today's", async () => {
        const stop = startWordsFeed();
        expect(pending.words).toHaveLength(1);
        handlers[0]({ data: { part: "today" } });
        expect(pending.words).toHaveLength(1);
        handlers[0]({ data: { part: "words" } });
        expect(pending.words).toHaveLength(2);
        stop();
    });

    it("read again after the websocket reconnects", () => {
        const stop = startTodayFeed();
        const base = pending.today.length;
        expect(reconnectHandlers).toHaveLength(1);
        reconnectHandlers[0]();
        expect(pending.today).toHaveLength(base + 1);
        stop();
    });

    it("share one subscription between readers and end it with the last", () => {
        const stopA = startTodayFeed();
        const stopB = startTodayFeed();
        expect(handlers).toHaveLength(1);
        expect(pending.today).toHaveLength(1);
        stopA();
        stopA(); // a second stop of the same reader changes nothing
        expect(handlers).toHaveLength(1);
        stopB();
        expect(handlers).toHaveLength(0);
        expect(reconnectHandlers).toHaveLength(0);
    });
});
