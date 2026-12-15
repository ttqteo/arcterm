// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({
    SideChatAskCommand: vi.fn(),
    SideChatListCommand: vi.fn(),
}));
const wps = vi.hoisted(() => ({ waveEventSubscribeSingle: vi.fn() }));

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: rpc }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/wps", () => wps);

import { globalStore } from "@/app/store/jotaiStore";
import {
    askSideChat,
    clearPendingQuote,
    loadSideChat,
    pendingQuoteAtom,
    pendingQuotesAtom,
    resetSideChat,
    setPendingQuote,
    sideChatAtom,
    sideChatThreadAtom,
} from "./sidechatstore";

const msg = (over: Partial<SideChatMessage>): SideChatMessage => ({
    id: "m1",
    question: "why?",
    state: "queued",
    ts: 1_000,
    ...over,
});

// a chat's id is its block's until a block holds several (a thread kept from before has the block id for its id)
const thread = (blockid: string, ...messages: SideChatMessage[]): SideChatThread => ({
    id: blockid,
    blockid,
    messages,
    ts: 1_000,
});

/** feeds one sidechat:update event to the handler the store subscribed (it subscribes on its first load or ask); the
 *  event names the chat, which is the block's own until a block holds several */
function pushUpdate(update: Omit<SideChatUpdateData, "chatid">): void {
    const sub = wps.waveEventSubscribeSingle.mock.calls.map(([s]) => s).find((s) => s.eventType === "sidechat:update");
    expect(sub).toBeDefined();
    sub.handler({ event: "sidechat:update", data: { chatid: update.blockid, ...update } });
}

const threadOf = (blockId: string) => globalStore.get(sideChatThreadAtom(blockId));

/** forgets which blocks were read (the read is once per block per app life) without dropping the threads or passages */
function forgetLoaded(): void {
    const threads = globalStore.get(sideChatAtom);
    const quotes = globalStore.get(pendingQuotesAtom);
    resetSideChat();
    globalStore.set(sideChatAtom, threads);
    globalStore.set(pendingQuotesAtom, quotes);
}

beforeEach(() => {
    resetSideChat();
    for (const f of Object.values(rpc)) {
        f.mockReset();
    }
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("loadSideChat", () => {
    it("puts the chat wavesrv lists into the atom, and asks for that block's", async () => {
        const t = thread("b1", msg({ id: "m1", state: "done", answer: "because" }));
        rpc.SideChatListCommand.mockResolvedValue([t]);
        await loadSideChat("b1");
        expect(rpc.SideChatListCommand).toHaveBeenCalledTimes(1);
        expect(rpc.SideChatListCommand.mock.calls[0][1]).toEqual({ blockid: "b1" });
        expect(threadOf("b1")).toEqual(t);
        expect(globalStore.get(sideChatAtom)).toEqual({ b1: t });
    });

    it("takes the newest chat, the first of the list, as the block's thread", async () => {
        const newest = { ...thread("b1", msg({ id: "m2", question: "newer?", state: "done", answer: "a" })), id: "c2" };
        const older = { ...thread("b1", msg({ id: "m1", question: "older?", state: "done", answer: "b" })), id: "c1" };
        rpc.SideChatListCommand.mockResolvedValue([newest, older]);
        await loadSideChat("b1");
        expect(threadOf("b1")).toEqual(newest);
    });

    it("leaves no thread for an empty list, an empty chat or no answer", async () => {
        rpc.SideChatListCommand.mockResolvedValueOnce([thread("b1")]);
        await loadSideChat("b1");
        rpc.SideChatListCommand.mockResolvedValueOnce([]);
        await loadSideChat("b2");
        rpc.SideChatListCommand.mockResolvedValueOnce(null);
        await loadSideChat("b3");
        rpc.SideChatListCommand.mockResolvedValueOnce(undefined);
        await loadSideChat("b4");
        expect(globalStore.get(sideChatAtom)).toEqual({});
        expect(threadOf("b1")).toBeUndefined();
    });

    it("asks once per block: a second look at the same block asks nothing", async () => {
        rpc.SideChatListCommand.mockResolvedValue([thread("b1", msg({ state: "done", answer: "a" }))]);
        await loadSideChat("b1");
        await loadSideChat("b1");
        expect(rpc.SideChatListCommand).toHaveBeenCalledTimes(1);
    });

    it("does not throw for a read that failed, and asks again the next time", async () => {
        rpc.SideChatListCommand.mockRejectedValueOnce(new Error("down"));
        const log = vi.spyOn(console, "warn").mockImplementation(() => {});
        await expect(loadSideChat("b1")).resolves.toBeUndefined();
        log.mockRestore();
        expect(threadOf("b1")).toBeUndefined();
        rpc.SideChatListCommand.mockResolvedValueOnce([thread("b1", msg({ state: "done", answer: "a" }))]);
        await loadSideChat("b1");
        expect(rpc.SideChatListCommand).toHaveBeenCalledTimes(2);
        expect(threadOf("b1")?.messages).toHaveLength(1);
    });

    it("keeps what an event brought while the read was out: a read never moves a turn backwards", async () => {
        const stored = thread("b1", msg({ state: "answering", startts: 5_000, answer: "par" }));
        rpc.SideChatListCommand.mockResolvedValueOnce([stored]);
        await loadSideChat("b1");
        pushUpdate({ blockid: "b1", msgid: "m1", state: "done", answer: "partial answer", endts: 9_000 });
        // a read made before that event, answered after it
        forgetLoaded();
        rpc.SideChatListCommand.mockResolvedValueOnce([stored]);
        await loadSideChat("b1");
        expect(threadOf("b1")?.messages[0]).toMatchObject({ state: "done", answer: "partial answer" });
    });
});

describe("the sidechat:update event", () => {
    beforeEach(async () => {
        rpc.SideChatListCommand.mockResolvedValue([
            thread("b1", msg({ id: "m1", state: "queued", question: "why?", quote: "the passage" })),
        ]);
        await loadSideChat("b1");
    });

    it("subscribes once, however many blocks are loaded", async () => {
        rpc.SideChatListCommand.mockResolvedValue([thread("b2")]);
        await loadSideChat("b2");
        const subs = wps.waveEventSubscribeSingle.mock.calls.filter(([s]) => s.eventType === "sidechat:update");
        expect(subs).toHaveLength(1);
    });

    it("adds nothing for a block it does not know", () => {
        const before = globalStore.get(sideChatAtom);
        pushUpdate({ blockid: "ghost", msgid: "m1", state: "answering", answer: "x" });
        expect(globalStore.get(sideChatAtom)).toBe(before);
        expect(threadOf("ghost")).toBeUndefined();
    });

    it("adds nothing for a message the thread does not hold", () => {
        pushUpdate({ blockid: "b1", msgid: "m9", state: "answering", answer: "x" });
        expect(threadOf("b1")?.messages).toHaveLength(1);
    });

    it("replaces the message's answer whole at each update, and keeps its question and quote", () => {
        pushUpdate({ blockid: "b1", msgid: "m1", state: "answering", answer: "Because", startts: 5_000 });
        expect(threadOf("b1")?.messages[0]).toMatchObject({
            state: "answering",
            answer: "Because",
            startts: 5_000,
            question: "why?",
            quote: "the passage",
        });
        pushUpdate({ blockid: "b1", msgid: "m1", state: "answering", answer: "Because the loop" });
        expect(threadOf("b1")?.messages[0].answer).toBe("Because the loop");
        expect(threadOf("b1")?.messages[0].startts).toBe(5_000);
    });

    it("leaves the final text when a later done arrives", () => {
        pushUpdate({ blockid: "b1", msgid: "m1", state: "answering", answer: "Because", startts: 5_000 });
        pushUpdate({
            blockid: "b1",
            msgid: "m1",
            state: "done",
            answer: "Because the loop ends.",
            startts: 5_000,
            endts: 8_000,
        });
        expect(threadOf("b1")?.messages[0]).toMatchObject({
            state: "done",
            answer: "Because the loop ends.",
            endts: 8_000,
        });
    });

    it("marks a turn failed with its error", () => {
        pushUpdate({ blockid: "b1", msgid: "m1", state: "failed", error: "claude exited", endts: 7_000 });
        const m = threadOf("b1")?.messages[0];
        expect(m).toMatchObject({ state: "failed", error: "claude exited" });
        expect(m?.answer).toBeUndefined();
    });

    it("never moves a turn backwards: a late answering after done changes nothing", () => {
        pushUpdate({ blockid: "b1", msgid: "m1", state: "done", answer: "final", endts: 8_000 });
        const before = globalStore.get(sideChatAtom);
        pushUpdate({ blockid: "b1", msgid: "m1", state: "answering", answer: "fin" });
        expect(globalStore.get(sideChatAtom)).toBe(before);
        expect(threadOf("b1")?.messages[0]).toMatchObject({ state: "done", answer: "final" });
    });

    it("changes only the block it names", () => {
        rpc.SideChatListCommand.mockResolvedValueOnce([thread("b2", msg({ id: "m1", state: "queued" }))]);
        return loadSideChat("b2").then(() => {
            const other = threadOf("b2");
            pushUpdate({ blockid: "b1", msgid: "m1", state: "answering", answer: "x" });
            expect(threadOf("b2")).toBe(other);
        });
    });

    it("ignores an event with no data", () => {
        const before = globalStore.get(sideChatAtom);
        const sub = wps.waveEventSubscribeSingle.mock.calls
            .map(([s]) => s)
            .find((s) => s.eventType === "sidechat:update");
        sub.handler({ event: "sidechat:update" });
        expect(globalStore.get(sideChatAtom)).toBe(before);
    });
});

describe("the pending quote", () => {
    it("holds one passage per block: a second selection replaces the first", () => {
        setPendingQuote("b1", "first passage");
        setPendingQuote("b1", "second passage");
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("second passage");
        expect(globalStore.get(pendingQuotesAtom)).toEqual({ b1: "second passage" });
    });

    it("keeps each block's own", () => {
        setPendingQuote("b1", "one");
        setPendingQuote("b2", "two");
        clearPendingQuote("b1");
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBeUndefined();
        expect(globalStore.get(pendingQuoteAtom("b2"))).toBe("two");
    });

    it("is never written to the thread store", () => {
        setPendingQuote("b1", "a passage");
        expect(globalStore.get(sideChatAtom)).toEqual({});
        expect(threadOf("b1")).toBeUndefined();
    });

    it("clearing a block that has none changes nothing", () => {
        setPendingQuote("b1", "one");
        const before = globalStore.get(pendingQuotesAtom);
        clearPendingQuote("b2");
        expect(globalStore.get(pendingQuotesAtom)).toBe(before);
    });

    it("takes a blank passage for none", () => {
        setPendingQuote("b1", "one");
        setPendingQuote("b1", "  \n ");
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBeUndefined();
    });
});

describe("askSideChat", () => {
    it("sends the question with the staged passage and the turns, clears the passage and keeps the thread it answers", async () => {
        setPendingQuote("b1", "the passage");
        const t = thread("b1", msg({ id: "m1", state: "queued", quote: "the passage" }));
        rpc.SideChatAskCommand.mockResolvedValue(t);
        const p = askSideChat("b1", "  why this?  ", ["person: go", "agent: ok"]);
        // the pill goes at once, not when the answer lands
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBeUndefined();
        await p;
        expect(rpc.SideChatAskCommand).toHaveBeenCalledTimes(1);
        expect(rpc.SideChatAskCommand.mock.calls[0][1]).toEqual({
            blockid: "b1",
            question: "why this?",
            quote: "the passage",
            turns: ["person: go", "agent: ok"],
        });
        expect(threadOf("b1")).toEqual(t);
    });

    it("sends no quote when none is staged", async () => {
        rpc.SideChatAskCommand.mockResolvedValue(thread("b1", msg({ state: "queued" })));
        await askSideChat("b1", "what is this?", []);
        const sent = rpc.SideChatAskCommand.mock.calls[0][1];
        expect(sent.quote).toBeUndefined();
        expect(sent.question).toBe("what is this?");
    });

    it("sends only its own block's passage", async () => {
        setPendingQuote("b2", "another agent's passage");
        rpc.SideChatAskCommand.mockResolvedValue(thread("b1", msg({ state: "queued" })));
        await askSideChat("b1", "q", []);
        expect(rpc.SideChatAskCommand.mock.calls[0][1].quote).toBeUndefined();
        expect(globalStore.get(pendingQuoteAtom("b2"))).toBe("another agent's passage");
    });

    it("sends nothing for a blank question, and keeps the passage", async () => {
        setPendingQuote("b1", "the passage");
        await askSideChat("b1", "   ", []);
        expect(rpc.SideChatAskCommand).not.toHaveBeenCalled();
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
    });

    it("adds the question to the thread already there, not to another", async () => {
        const first = msg({ id: "m1", state: "done", answer: "a" });
        rpc.SideChatListCommand.mockResolvedValue([thread("b1", first)]);
        await loadSideChat("b1");
        const second = msg({ id: "m2", question: "and then?", state: "queued" });
        rpc.SideChatAskCommand.mockResolvedValue(thread("b1", first, second));
        await askSideChat("b1", "and then?", []);
        expect(Object.keys(globalStore.get(sideChatAtom))).toEqual(["b1"]);
        expect(threadOf("b1")?.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    });

    it("rejects with the error and puts the passage back when the call fails", async () => {
        setPendingQuote("b1", "the passage");
        rpc.SideChatAskCommand.mockRejectedValue(new Error("no slot"));
        await expect(askSideChat("b1", "why?", [])).rejects.toThrow("no slot");
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
        expect(threadOf("b1")).toBeUndefined();
    });

    it("does not put the old passage back over one selected while the call was out", async () => {
        setPendingQuote("b1", "old passage");
        let fail: (e: Error) => void = () => {};
        rpc.SideChatAskCommand.mockReturnValue(new Promise((_, reject) => (fail = reject)));
        const p = askSideChat("b1", "why?", []);
        setPendingQuote("b1", "new passage");
        fail(new Error("no slot"));
        await expect(p).rejects.toThrow("no slot");
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("new passage");
    });

    it("applies an update that raced ahead of the ask's own answer", async () => {
        const queued = thread("b1", msg({ id: "m1", state: "queued" }));
        rpc.SideChatAskCommand.mockImplementation(async () => {
            // the turn already failed: its event reaches the window before the reply that names the message
            pushUpdate({ blockid: "b1", msgid: "m1", state: "failed", error: "claude exited", endts: 2_000 });
            return queued;
        });
        // the subscription is made by the first call, so it is made before the reply
        rpc.SideChatListCommand.mockResolvedValue([]);
        await loadSideChat("b0");
        await askSideChat("b1", "why?", []);
        expect(threadOf("b1")?.messages[0]).toMatchObject({ state: "failed", error: "claude exited" });
    });
});

describe("the DEV seams", () => {
    it("answers in place of RpcApi when window.__sideChatFake is set", async () => {
        const t = thread("b1", msg({ id: "m1", state: "queued" }));
        const fake = vi.fn(async (cmd: string) =>
            cmd === "ask" ? t : thread("b1", msg({ id: "m0", state: "done", answer: "a" }))
        );
        vi.stubGlobal("window", { __sideChatFake: fake });
        await loadSideChat("b1");
        expect(fake).toHaveBeenCalledWith("get", { blockid: "b1" });
        expect(threadOf("b1")?.messages[0].id).toBe("m0");
        setPendingQuote("b1", "the passage");
        await askSideChat("b1", "why?", ["person: go"]);
        expect(fake).toHaveBeenLastCalledWith("ask", {
            blockid: "b1",
            question: "why?",
            quote: "the passage",
            turns: ["person: go"],
        });
        expect(threadOf("b1")).toEqual(t);
        expect(rpc.SideChatListCommand).not.toHaveBeenCalled();
        expect(rpc.SideChatAskCommand).not.toHaveBeenCalled();
    });

    it("installs window.__sideChatPush, which folds an update in as the event does, and __sideChatReset", async () => {
        const win: {
            __sideChatPush?: (u: SideChatUpdateData) => void;
            __sideChatReset?: () => void;
            __sideChatFake?: () => unknown;
        } = {};
        vi.stubGlobal("window", win);
        vi.resetModules();
        const fresh = await import("./sidechatstore");
        const { globalStore: store } = await import("@/app/store/jotaiStore");
        expect(typeof win.__sideChatPush).toBe("function");
        expect(typeof win.__sideChatReset).toBe("function");
        win.__sideChatFake = async () => thread("b1", msg({ id: "m1", state: "queued" }));
        await fresh.loadSideChat("b1");
        win.__sideChatPush!({
            blockid: "b1",
            msgid: "m1",
            chatid: "b1",
            state: "answering",
            answer: "Be",
            startts: 5_000,
        });
        expect(store.get(fresh.sideChatThreadAtom("b1"))?.messages[0]).toMatchObject({
            state: "answering",
            answer: "Be",
        });
        win.__sideChatReset!();
        expect(store.get(fresh.sideChatAtom)).toEqual({});
    });
});
