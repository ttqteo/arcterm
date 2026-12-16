// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({
    SideChatAskCommand: vi.fn(),
    SideChatListCommand: vi.fn(),
}));
const wps = vi.hoisted(() => ({ waveEventSubscribeSingle: vi.fn() }));
// the rail's store pulls in half the app; showSideChat only needs to say which agent's Ask tab to open
const rail = vi.hoisted(() => ({ openRailAsk: vi.fn() }));

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: rpc }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/wps", () => wps);
vi.mock("./agentrailstore", () => rail);

import { globalStore } from "@/app/store/jotaiStore";
import {
    askSideChat,
    clearPendingQuote,
    closedChatsAtom,
    closeNewTab,
    closeSideChat,
    loadSideChats,
    newTabAtom,
    openChatIdsAtom,
    openNewTab,
    openSideChat,
    openSideChatAtom,
    pendingQuoteAtom,
    pendingQuotesAtom,
    resetSideChat,
    setPendingQuote,
    showSideChat,
    sideChatAtom,
    sideChatsAtom,
} from "./sidechatstore";

const msg = (over: Partial<SideChatMessage>): SideChatMessage => ({
    id: "m1",
    question: "why?",
    state: "queued",
    ts: 1_000,
    ...over,
});

// a chat: its id, its block, its messages oldest first; its own ts is its last activity, as wavesrv keeps it
const chat = (id: string, blockid: string, ...messages: SideChatMessage[]): SideChatThread => ({
    id,
    blockid,
    messages,
    ts: messages.length > 0 ? messages[messages.length - 1].ts : 0,
});

/** feeds one sidechat:update event to the handler the store subscribed (it subscribes on its first load or ask) */
function pushUpdate(update: SideChatUpdateData): void {
    const sub = wps.waveEventSubscribeSingle.mock.calls.map(([s]) => s).find((s) => s.eventType === "sidechat:update");
    expect(sub).toBeDefined();
    sub.handler({ event: "sidechat:update", data: update });
}

const chatsOf = (blockId: string) => globalStore.get(sideChatsAtom(blockId));
const chatById = (blockId: string, chatId: string) => chatsOf(blockId).find((c) => c.id === chatId);
const ids = (blockId: string) => chatsOf(blockId).map((c) => c.id);
const openOf = (blockId: string) => globalStore.get(openSideChatAtom(blockId));

/** forgets which blocks were read (the read is once per block per app life) without dropping the chats or passages */
function forgetLoaded(): void {
    const chats = globalStore.get(sideChatAtom);
    const quotes = globalStore.get(pendingQuotesAtom);
    const open = globalStore.get(openChatIdsAtom);
    resetSideChat();
    globalStore.set(sideChatAtom, chats);
    globalStore.set(pendingQuotesAtom, quotes);
    globalStore.set(openChatIdsAtom, open);
}

beforeEach(() => {
    resetSideChat();
    globalStore.set(closedChatsAtom, []);
    for (const f of [...Object.values(rpc), ...Object.values(rail)]) {
        f.mockReset();
    }
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("loadSideChats", () => {
    it("puts the chats wavesrv lists into the store, newest first, and asks for that block's", async () => {
        const newer = chat("c2", "b1", msg({ id: "m2", ts: 2_000, state: "done", answer: "a" }));
        const older = chat("c1", "b1", msg({ id: "m1", ts: 1_000, state: "done", answer: "because" }));
        rpc.SideChatListCommand.mockResolvedValue([newer, older]);
        await loadSideChats("b1");
        expect(rpc.SideChatListCommand).toHaveBeenCalledTimes(1);
        expect(rpc.SideChatListCommand.mock.calls[0][1]).toEqual({ blockid: "b1" });
        expect(chatsOf("b1")).toEqual([newer, older]);
        expect(globalStore.get(sideChatAtom)).toEqual({ b1: [newer, older] });
    });

    it("orders them by when each started, not by their last activity, whatever order the list came in", async () => {
        // c1 started first but was answered last: its chip must not jump ahead of c2's
        const c1 = chat("c1", "b1", msg({ id: "m1", ts: 1_000 }), msg({ id: "m3", ts: 8_000 }));
        const c2 = chat("c2", "b1", msg({ id: "m2", ts: 5_000 }));
        rpc.SideChatListCommand.mockResolvedValue([c1, c2]);
        await loadSideChats("b1");
        expect(ids("b1")).toEqual(["c2", "c1"]);
    });

    it("leaves no chat for an empty list, an empty chat or no answer", async () => {
        rpc.SideChatListCommand.mockResolvedValueOnce([chat("c1", "b1")]);
        await loadSideChats("b1");
        rpc.SideChatListCommand.mockResolvedValueOnce([]);
        await loadSideChats("b2");
        rpc.SideChatListCommand.mockResolvedValueOnce(null);
        await loadSideChats("b3");
        rpc.SideChatListCommand.mockResolvedValueOnce(undefined);
        await loadSideChats("b4");
        expect(globalStore.get(sideChatAtom)).toEqual({});
        expect(chatsOf("b1")).toEqual([]);
    });

    it("gives the same empty list each time for a block with no chat, so a pane reading it does not redraw", () => {
        expect(chatsOf("b1")).toBe(chatsOf("b1"));
        expect(chatsOf("b1")).toEqual([]);
    });

    it("asks once per block: a second look at the same block asks nothing", async () => {
        rpc.SideChatListCommand.mockResolvedValue([chat("c1", "b1", msg({ state: "done", answer: "a" }))]);
        await loadSideChats("b1");
        await loadSideChats("b1");
        expect(rpc.SideChatListCommand).toHaveBeenCalledTimes(1);
    });

    it("does not throw for a read that failed, and asks again the next time", async () => {
        rpc.SideChatListCommand.mockRejectedValueOnce(new Error("down"));
        const log = vi.spyOn(console, "warn").mockImplementation(() => {});
        await expect(loadSideChats("b1")).resolves.toBeUndefined();
        log.mockRestore();
        expect(chatsOf("b1")).toEqual([]);
        rpc.SideChatListCommand.mockResolvedValueOnce([chat("c1", "b1", msg({ state: "done", answer: "a" }))]);
        await loadSideChats("b1");
        expect(rpc.SideChatListCommand).toHaveBeenCalledTimes(2);
        expect(chatsOf("b1")).toHaveLength(1);
    });

    it("keeps what an event brought while the read was out: a read never moves a turn backwards", async () => {
        const stored = chat("c1", "b1", msg({ state: "answering", startts: 5_000, answer: "par" }));
        rpc.SideChatListCommand.mockResolvedValueOnce([stored]);
        await loadSideChats("b1");
        pushUpdate({
            blockid: "b1",
            chatid: "c1",
            msgid: "m1",
            state: "done",
            answer: "partial answer",
            endts: 9_000,
        });
        // a read made before that event, answered after it
        forgetLoaded();
        rpc.SideChatListCommand.mockResolvedValueOnce([stored]);
        await loadSideChats("b1");
        expect(chatById("b1", "c1")?.messages[0]).toMatchObject({ state: "done", answer: "partial answer" });
    });

    it("keeps a chat and a question the window got while the read was out", async () => {
        const c1 = chat("c1", "b1", msg({ id: "m1", ts: 1_000, state: "done", answer: "a" }));
        rpc.SideChatListCommand.mockResolvedValueOnce([c1]);
        await loadSideChats("b1");
        // asked and answered while the next read was out: the read's answer does not hold them
        const c1Grown = chat("c1", "b1", c1.messages[0], msg({ id: "m2", ts: 3_000, question: "and?" }));
        const c2 = chat("c2", "b1", msg({ id: "m3", ts: 4_000, question: "new" }));
        rpc.SideChatAskCommand.mockResolvedValueOnce(c1Grown).mockResolvedValueOnce(c2);
        await askSideChat("b1", { question: "and?", turns: [], chatId: "c1" });
        await askSideChat("b1", { question: "new", turns: [] });
        forgetLoaded();
        rpc.SideChatListCommand.mockResolvedValueOnce([c1]);
        await loadSideChats("b1");
        expect(ids("b1")).toEqual(["c2", "c1"]);
        expect(chatById("b1", "c1")?.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    });
});

describe("the sidechat:update event", () => {
    // two chats of one block that both hold a message "m1": an update names the chat as well as the message
    beforeEach(async () => {
        rpc.SideChatListCommand.mockResolvedValue([
            chat("c2", "b1", msg({ id: "m1", ts: 2_000, state: "queued", question: "second?" })),
            chat("c1", "b1", msg({ id: "m1", ts: 1_000, state: "queued", question: "why?", quote: "the passage" })),
        ]);
        await loadSideChats("b1");
    });

    const upd = (over: Partial<SideChatUpdateData>): SideChatUpdateData => ({
        blockid: "b1",
        chatid: "c1",
        msgid: "m1",
        state: "answering",
        ...over,
    });

    it("subscribes once, however many blocks are loaded", async () => {
        rpc.SideChatListCommand.mockResolvedValue([chat("c9", "b2")]);
        await loadSideChats("b2");
        const subs = wps.waveEventSubscribeSingle.mock.calls.filter(([s]) => s.eventType === "sidechat:update");
        expect(subs).toHaveLength(1);
    });

    it("adds nothing for a block, a chat or a message it does not know", () => {
        const before = globalStore.get(sideChatAtom);
        pushUpdate(upd({ blockid: "ghost", chatid: "c1" }));
        pushUpdate(upd({ chatid: "c9" }));
        pushUpdate(upd({ msgid: "m9" }));
        expect(globalStore.get(sideChatAtom)).toBe(before);
        expect(chatsOf("ghost")).toEqual([]);
        expect(chatById("b1", "c1")?.messages).toHaveLength(1);
    });

    it("folds into the chat it names: the same message id in another chat is left alone", () => {
        const other = chatById("b1", "c2");
        pushUpdate(upd({ chatid: "c1", answer: "Because", state: "answering", startts: 5_000 }));
        expect(chatById("b1", "c1")?.messages[0]).toMatchObject({ state: "answering", answer: "Because" });
        expect(chatById("b1", "c2")).toBe(other);
        expect(chatById("b1", "c2")?.messages[0].state).toBe("queued");
        pushUpdate(upd({ chatid: "c2", state: "failed", error: "boom" }));
        expect(chatById("b1", "c2")?.messages[0]).toMatchObject({ state: "failed", error: "boom" });
        expect(chatById("b1", "c1")?.messages[0].state).toBe("answering");
    });

    it("keeps the order of the chats as it folds", () => {
        pushUpdate(upd({ chatid: "c1", state: "done", answer: "x", endts: 9_000 }));
        expect(ids("b1")).toEqual(["c2", "c1"]);
    });

    it("replaces the message's answer whole at each update, and keeps its question and quote", () => {
        pushUpdate(upd({ answer: "Because", startts: 5_000 }));
        expect(chatById("b1", "c1")?.messages[0]).toMatchObject({
            state: "answering",
            answer: "Because",
            startts: 5_000,
            question: "why?",
            quote: "the passage",
        });
        pushUpdate(upd({ answer: "Because the loop" }));
        expect(chatById("b1", "c1")?.messages[0].answer).toBe("Because the loop");
        expect(chatById("b1", "c1")?.messages[0].startts).toBe(5_000);
    });

    it("takes the engine, the fallback and the tokens an update names", () => {
        pushUpdate(upd({ model: "session", answer: "" }));
        expect(chatById("b1", "c1")?.messages[0].model).toBe("session");
        // the fork failed and sonnet took the message over
        pushUpdate(upd({ model: "sonnet", fallback: "fork: nothing-to-fork", answer: "Be" }));
        pushUpdate(
            upd({ state: "done", answer: "Be done", model: "sonnet", fallback: "fork: nothing-to-fork", tokens: 812 })
        );
        expect(chatById("b1", "c1")?.messages[0]).toMatchObject({
            state: "done",
            model: "sonnet",
            fallback: "fork: nothing-to-fork",
            tokens: 812,
            answer: "Be done",
        });
    });

    it("leaves the final text when a later done arrives", () => {
        pushUpdate(upd({ answer: "Because", startts: 5_000 }));
        pushUpdate(upd({ state: "done", answer: "Because the loop ends.", startts: 5_000, endts: 8_000 }));
        expect(chatById("b1", "c1")?.messages[0]).toMatchObject({
            state: "done",
            answer: "Because the loop ends.",
            endts: 8_000,
        });
    });

    it("marks a turn failed with its error", () => {
        pushUpdate(upd({ state: "failed", error: "claude exited", endts: 7_000 }));
        const m = chatById("b1", "c1")?.messages[0];
        expect(m).toMatchObject({ state: "failed", error: "claude exited" });
        expect(m?.answer).toBeUndefined();
    });

    it("never moves a turn backwards: a late answering after done changes nothing", () => {
        pushUpdate(upd({ state: "done", answer: "final", endts: 8_000 }));
        const before = globalStore.get(sideChatAtom);
        pushUpdate(upd({ state: "answering", answer: "fin" }));
        expect(globalStore.get(sideChatAtom)).toBe(before);
        expect(chatById("b1", "c1")?.messages[0]).toMatchObject({ state: "done", answer: "final" });
    });

    it("changes only the block it names", async () => {
        rpc.SideChatListCommand.mockResolvedValueOnce([chat("c1", "b2", msg({ id: "m1", state: "queued" }))]);
        await loadSideChats("b2");
        const other = chatsOf("b2");
        pushUpdate(upd({ answer: "x" }));
        expect(chatsOf("b2")).toBe(other);
    });

    it("ignores an event with no data", () => {
        const before = globalStore.get(sideChatAtom);
        const sub = wps.waveEventSubscribeSingle.mock.calls
            .map(([s]) => s)
            .find((s) => s.eventType === "sidechat:update");
        sub.handler({ event: "sidechat:update" });
        expect(globalStore.get(sideChatAtom)).toBe(before);
    });

    it("holds an update for a chat it does not hold yet and applies it when the chat lands", async () => {
        pushUpdate(upd({ chatid: "c7", msgid: "m7", state: "failed", error: "claude exited", endts: 2_000 }));
        expect(chatsOf("b1")).toHaveLength(2);
        rpc.SideChatAskCommand.mockResolvedValue(chat("c7", "b1", msg({ id: "m7", ts: 3_000, state: "queued" })));
        await askSideChat("b1", { question: "why?", turns: [] });
        expect(chatById("b1", "c7")?.messages[0]).toMatchObject({ state: "failed", error: "claude exited" });
    });
});

describe("a fork that falls back to sonnet", () => {
    const WHY = "fork: the API answered an error (529)";
    const forking = () => msg({ id: "m1", state: "answering", model: "session", startts: 5_000, answer: "" });
    const fallback = (over: Partial<SideChatMessage> = {}) =>
        msg({ id: "m1", state: "queued", model: "sonnet", fallback: WHY, ...over });
    const upd = (over: Partial<SideChatUpdateData>): SideChatUpdateData => ({
        blockid: "b1",
        chatid: "c1",
        msgid: "m1",
        state: "answering",
        ...over,
    });
    const first = () => chatById("b1", "c1")?.messages[0];

    beforeEach(async () => {
        rpc.SideChatListCommand.mockResolvedValue([chat("c1", "b1", forking())]);
        await loadSideChats("b1");
    });

    it("shows sonnet waiting for a slot, with no clock of the fork's, until sonnet starts; the fork's late news does not bring it back", () => {
        pushUpdate(upd({ state: "queued", model: "sonnet", fallback: WHY }));
        expect(first()).toMatchObject({ state: "queued", model: "sonnet", fallback: WHY });
        expect(first()?.startts).toBeUndefined();
        pushUpdate(upd({ state: "answering", model: "session", startts: 6_000, answer: "x" }));
        expect(first()).toMatchObject({ state: "queued", model: "sonnet" });
        expect(first()?.startts).toBeUndefined();
        pushUpdate(upd({ state: "answering", model: "sonnet", fallback: WHY, startts: 8_000 }));
        expect(first()).toMatchObject({ state: "answering", model: "sonnet", startts: 8_000 });
        pushUpdate(upd({ state: "done", model: "sonnet", fallback: WHY, answer: "Be", tokens: 12 }));
        expect(first()).toMatchObject({ state: "done", model: "sonnet", fallback: WHY, answer: "Be", startts: 8_000 });
    });

    it("keeps a held sonnet fallback when a read answers with the fork's copy of the message", async () => {
        pushUpdate(upd({ state: "queued", model: "sonnet", fallback: WHY }));
        // a read made before the fallback, answered after it
        forgetLoaded();
        rpc.SideChatListCommand.mockResolvedValueOnce([chat("c1", "b1", forking())]);
        await loadSideChats("b1");
        expect(first()).toMatchObject({ state: "queued", model: "sonnet", fallback: WHY });
        expect(first()?.startts).toBeUndefined();
    });

    it("replaces a held fork message with the sonnet fallback a read answers with", async () => {
        forgetLoaded();
        rpc.SideChatListCommand.mockResolvedValueOnce([chat("c1", "b1", fallback())]);
        await loadSideChats("b1");
        expect(first()).toMatchObject({ state: "queued", model: "sonnet", fallback: WHY });
        expect(first()?.startts).toBeUndefined();
    });

    it("applies the fallback an update brought before the chat landed, over the fork's copy the answer carries", async () => {
        rpc.SideChatAskCommand.mockImplementation(async () => {
            pushUpdate(upd({ chatid: "c7", msgid: "m7", state: "queued", model: "sonnet", fallback: WHY }));
            return chat("c7", "b1", msg({ id: "m7", ts: 3_000, state: "answering", model: "session", startts: 3_000 }));
        });
        await askSideChat("b1", { question: "why?", turns: [] });
        expect(chatById("b1", "c7")?.messages[0]).toMatchObject({ state: "queued", model: "sonnet", fallback: WHY });
        expect(chatById("b1", "c7")?.messages[0].startts).toBeUndefined();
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

    it("is never written to the chat store", () => {
        setPendingQuote("b1", "a passage");
        expect(globalStore.get(sideChatAtom)).toEqual({});
        expect(chatsOf("b1")).toEqual([]);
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
    it("starts a new chat when no chat is named: nothing but the question and the turns is sent, and the chat is kept", async () => {
        const c = chat("c1", "b1", msg({ id: "m1", state: "queued" }));
        rpc.SideChatAskCommand.mockResolvedValue(c);
        const got = await askSideChat("b1", { question: "  what is this?  ", turns: ["person: go"] });
        expect(rpc.SideChatAskCommand).toHaveBeenCalledTimes(1);
        expect(rpc.SideChatAskCommand.mock.calls[0][1]).toEqual({
            blockid: "b1",
            question: "what is this?",
            turns: ["person: go"],
        });
        expect(got).toEqual(c);
        expect(chatsOf("b1")).toEqual([c]);
    });

    it("adds the question to the chat it names, not to a new one, and sends that chat's id", async () => {
        const first = msg({ id: "m1", ts: 1_000, state: "done", answer: "a" });
        rpc.SideChatListCommand.mockResolvedValue([chat("c1", "b1", first)]);
        await loadSideChats("b1");
        const second = msg({ id: "m2", ts: 2_000, question: "and then?", state: "queued" });
        rpc.SideChatAskCommand.mockResolvedValue(chat("c1", "b1", first, second));
        await askSideChat("b1", { question: "and then?", turns: [], chatId: "c1" });
        expect(rpc.SideChatAskCommand.mock.calls[0][1].chatid).toBe("c1");
        expect(ids("b1")).toEqual(["c1"]);
        expect(chatById("b1", "c1")?.messages.map((m) => m.id)).toEqual(["m1", "m2"]);
    });

    it("sends a staged passage with a question that names no chat, which makes it a new one", async () => {
        setPendingQuote("b1", "the passage");
        const c = chat("c2", "b1", msg({ id: "m1", quote: "the passage" }));
        rpc.SideChatAskCommand.mockResolvedValue(c);
        await askSideChat("b1", { question: "why this?", turns: ["person: go"] });
        const sent = rpc.SideChatAskCommand.mock.calls[0][1];
        expect(sent).toEqual({ blockid: "b1", question: "why this?", quote: "the passage", turns: ["person: go"] });
        expect(sent.chatid).toBeUndefined();
    });

    it("leaves the staged passage in the new tab when the question is typed in a chat's own tab", async () => {
        rpc.SideChatListCommand.mockResolvedValue([chat("c1", "b1", msg({ id: "m1", state: "done" }))]);
        await loadSideChats("b1");
        setPendingQuote("b1", "the passage");
        openSideChat("b1", "c1");
        rpc.SideChatAskCommand.mockResolvedValue(
            chat("c1", "b1", msg({ id: "m1", state: "done" }), msg({ id: "m2", ts: 2_000 }))
        );
        await askSideChat("b1", { question: "and?", turns: [], chatId: "c1" });
        expect(rpc.SideChatAskCommand.mock.calls[0][1]).toEqual({
            blockid: "b1",
            question: "and?",
            turns: [],
            chatid: "c1",
        });
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
        expect(globalStore.get(newTabAtom)).toEqual({ b1: false });
        expect(openOf("b1")?.id).toBe("c1");
    });

    describe("a passage chat's first question", () => {
        // a block that already has a chat, which is the open one: the case where the pane used to show it for a moment
        const older = chat("c1", "b1", msg({ id: "m1", ts: 1_000, state: "done", answer: "a" }));
        const asked = chat("c2", "b1", msg({ id: "m2", ts: 2_000, quote: "the passage" }));

        async function stagedWithChats(): Promise<void> {
            rpc.SideChatListCommand.mockResolvedValue([older]);
            await loadSideChats("b1");
            setPendingQuote("b1", "the passage");
        }

        /** the open chat's id each time the pane's atom changes value, from now on (undefined for new-chat mode) */
        function watchOpen(): { seen: (string | undefined)[]; stop: () => void } {
            const seen: (string | undefined)[] = [];
            const stop = globalStore.sub(openSideChatAtom("b1"), () => seen.push(openOf("b1")?.id));
            return { seen, stop };
        }

        it("stays staged while the ask is out, so the pane stays in new-chat mode and does not show the chat opened before", async () => {
            await stagedWithChats();
            expect(openOf("b1")).toBeUndefined();
            let answer: (c: SideChatThread) => void = () => {};
            rpc.SideChatAskCommand.mockReturnValue(new Promise((resolve) => (answer = resolve)));
            const p = askSideChat("b1", { question: "why this?", turns: [] });
            expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
            expect(openOf("b1")).toBeUndefined();
            answer(asked);
            await p;
        });

        it("is cleared when the ask returns, in the step that opens the new chat: new-chat mode, then the new chat, nothing between", async () => {
            await stagedWithChats();
            rpc.SideChatAskCommand.mockResolvedValue(asked);
            const { seen, stop } = watchOpen();
            await askSideChat("b1", { question: "why this?", turns: [] });
            stop();
            expect(globalStore.get(pendingQuoteAtom("b1"))).toBeUndefined();
            expect(openOf("b1")?.id).toBe("c2");
            expect(globalStore.get(openChatIdsAtom).b1).toBe("c2");
            // the pane never showed the chat opened before (c1): it went from no chat straight to the new one
            expect(seen).toEqual(["c2"]);
        });

        it("is left staged by a rejected ask, and the open chat is as it was", async () => {
            await stagedWithChats();
            openSideChat("b1", "c1");
            setPendingQuote("b1", "the passage");
            rpc.SideChatAskCommand.mockRejectedValue(new Error("no slot"));
            const { seen, stop } = watchOpen();
            await expect(askSideChat("b1", { question: "why this?", turns: [] })).rejects.toThrow("no slot");
            stop();
            expect(seen).toEqual([]);
            expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
            expect(openOf("b1")).toBeUndefined();
            expect(globalStore.get(openChatIdsAtom).b1).toBe("c1");
            // taking the passage back shows the chat that was open
            clearPendingQuote("b1");
            expect(openOf("b1")?.id).toBe("c1");
        });

        it("keeps a passage staged meanwhile: only the one that was sent is taken", async () => {
            await stagedWithChats();
            let answer: (c: SideChatThread) => void = () => {};
            rpc.SideChatAskCommand.mockReturnValue(new Promise((resolve) => (answer = resolve)));
            const p = askSideChat("b1", { question: "why this?", turns: [] });
            setPendingQuote("b1", "another passage");
            answer(asked);
            await p;
            expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("another passage");
            expect(globalStore.get(openChatIdsAtom).b1).toBe("c2");
            expect(openOf("b1")).toBeUndefined();
        });

        it("is never taken by a /btw, while the ask is out or when it returns", async () => {
            await stagedWithChats();
            let answer: (c: SideChatThread) => void = () => {};
            rpc.SideChatAskCommand.mockReturnValue(new Promise((resolve) => (answer = resolve)));
            const p = askSideChat("b1", { question: "by the way?", turns: [], btw: true });
            expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
            answer(chat("c3", "b1", msg({ id: "m3", ts: 3_000 })));
            await p;
            // the /btw's own tab is shown, and the passage waits in the new tab behind it
            expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
            expect(openOf("b1")?.id).toBe("c3");
            expect(globalStore.get(newTabAtom)).toEqual({ b1: false });
        });

        it("changes nothing for a follow-up with no passage staged: its chat stays the one shown", async () => {
            rpc.SideChatListCommand.mockResolvedValue([older]);
            await loadSideChats("b1");
            rpc.SideChatAskCommand.mockResolvedValue(
                chat("c1", "b1", older.messages[0], msg({ id: "m2", ts: 2_000, question: "and?" }))
            );
            await askSideChat("b1", { question: "and?", turns: [], chatId: "c1" });
            expect(openOf("b1")?.id).toBe("c1");
            expect(globalStore.get(pendingQuotesAtom)).toEqual({});
        });
    });

    it("sends only its own block's passage", async () => {
        setPendingQuote("b2", "another agent's passage");
        rpc.SideChatAskCommand.mockResolvedValue(chat("c1", "b1", msg({})));
        await askSideChat("b1", { question: "q", turns: [] });
        expect(rpc.SideChatAskCommand.mock.calls[0][1].quote).toBeUndefined();
        expect(globalStore.get(pendingQuoteAtom("b2"))).toBe("another agent's passage");
    });

    it("sends a /btw's flag and anchor, and the engine a button asks for", async () => {
        rpc.SideChatAskCommand.mockResolvedValue(chat("c1", "b1", msg({})));
        await askSideChat("b1", { question: "q", turns: [], btw: true, anchor: "u3" });
        expect(rpc.SideChatAskCommand.mock.calls[0][1]).toEqual({
            blockid: "b1",
            question: "q",
            turns: [],
            btw: true,
            anchor: "u3",
        });
        await askSideChat("b1", { question: "q", turns: [], chatId: "c1", engine: "resumed" });
        expect(rpc.SideChatAskCommand.mock.calls[1][1]).toEqual({
            blockid: "b1",
            question: "q",
            turns: [],
            chatid: "c1",
            engine: "resumed",
        });
    });

    it("never takes the passage staged with `a` for a /btw: it stays staged, and the /btw carries none", async () => {
        setPendingQuote("b1", "the passage");
        rpc.SideChatAskCommand.mockResolvedValue(chat("c1", "b1", msg({})));
        await askSideChat("b1", { question: "by the way?", turns: [], btw: true, anchor: "" });
        const sent = rpc.SideChatAskCommand.mock.calls[0][1];
        expect(sent.quote).toBeUndefined();
        expect(sent.btw).toBe(true);
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
    });

    it("shows a /btw's chat even while a passage is staged, and the passage stays staged behind it", async () => {
        setPendingQuote("b1", "the passage");
        rpc.SideChatAskCommand.mockResolvedValue(chat("c1", "b1", msg({})));
        await askSideChat("b1", { question: "by the way?", turns: [], btw: true });
        expect(ids("b1")).toEqual(["c1"]);
        expect(openOf("b1")?.id).toBe("c1");
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
        clearPendingQuote("b1");
        expect(openOf("b1")?.id).toBe("c1");
    });

    it("never takes the staged passage for Ask the whole session (engine resumed): it asks in the chat it names", async () => {
        rpc.SideChatAskCommand.mockResolvedValue(chat("c1", "b1", msg({})));
        setPendingQuote("b1", "the passage");
        await askSideChat("b1", { question: "q", turns: [], chatId: "c1", engine: "resumed" });
        const sent = rpc.SideChatAskCommand.mock.calls.at(-1)?.[1];
        expect(sent?.quote).toBeUndefined();
        expect(sent?.chatid).toBe("c1");
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
    });

    it("shows a new chat and puts it first; a follow-up shows nothing: the person may be in another tab by then", async () => {
        rpc.SideChatListCommand.mockResolvedValue([chat("c1", "b1", msg({ id: "m1", ts: 1_000, state: "done" }))]);
        await loadSideChats("b1");
        expect(openOf("b1")?.id).toBe("c1");
        rpc.SideChatAskCommand.mockResolvedValue(chat("c2", "b1", msg({ id: "m2", ts: 2_000 })));
        await askSideChat("b1", { question: "new", turns: [] });
        expect(ids("b1")).toEqual(["c2", "c1"]);
        expect(openOf("b1")?.id).toBe("c2");
        // a follow-up in the older chat does not move its tab
        rpc.SideChatAskCommand.mockResolvedValue(
            chat("c1", "b1", msg({ id: "m1", ts: 1_000, state: "done" }), msg({ id: "m3", ts: 3_000 }))
        );
        await askSideChat("b1", { question: "more", turns: [], chatId: "c1" });
        expect(ids("b1")).toEqual(["c2", "c1"]);
        expect(openOf("b1")?.id).toBe("c2");
    });

    it("does not count the block as read: its other chats are still listed on the first load", async () => {
        rpc.SideChatAskCommand.mockResolvedValue(chat("c2", "b1", msg({ id: "m2", ts: 2_000 })));
        await askSideChat("b1", { question: "q", turns: [] });
        rpc.SideChatListCommand.mockResolvedValue([
            chat("c2", "b1", msg({ id: "m2", ts: 2_000 })),
            chat("c1", "b1", msg({ id: "m1", ts: 1_000, state: "done", answer: "a" })),
        ]);
        await loadSideChats("b1");
        expect(rpc.SideChatListCommand).toHaveBeenCalledTimes(1);
        expect(ids("b1")).toEqual(["c2", "c1"]);
        // the open chat is still the one asked, not the newest of the read
        expect(openOf("b1")?.id).toBe("c2");
    });

    it("rejects a blank question without sending it, and keeps the passage", async () => {
        setPendingQuote("b1", "the passage");
        await expect(askSideChat("b1", { question: "   ", turns: [] })).rejects.toThrow();
        await expect(askSideChat("", { question: "q", turns: [] })).rejects.toThrow();
        expect(rpc.SideChatAskCommand).not.toHaveBeenCalled();
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
    });

    it("rejects with the error and leaves the passage staged when the call fails", async () => {
        setPendingQuote("b1", "the passage");
        rpc.SideChatAskCommand.mockRejectedValue(new Error("no slot"));
        await expect(askSideChat("b1", { question: "why?", turns: [] })).rejects.toThrow("no slot");
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
        expect(chatsOf("b1")).toEqual([]);
    });

    it("leaves the passage selected while the call was out when the call fails", async () => {
        setPendingQuote("b1", "old passage");
        let fail: (e: Error) => void = () => {};
        rpc.SideChatAskCommand.mockReturnValue(new Promise((_, reject) => (fail = reject)));
        const p = askSideChat("b1", { question: "why?", turns: [] });
        setPendingQuote("b1", "new passage");
        fail(new Error("no slot"));
        await expect(p).rejects.toThrow("no slot");
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("new passage");
    });

    it("touches no passage when a /btw's call fails", async () => {
        setPendingQuote("b1", "the passage");
        rpc.SideChatAskCommand.mockRejectedValue(new Error("down"));
        await expect(askSideChat("b1", { question: "q", turns: [], btw: true })).rejects.toThrow("down");
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
        expect(chatsOf("b1")).toEqual([]);
    });

    it("rejects, and leaves the passage staged, when wavesrv answers with no chat", async () => {
        setPendingQuote("b1", "the passage");
        rpc.SideChatAskCommand.mockResolvedValue(null);
        await expect(askSideChat("b1", { question: "why?", turns: [] })).rejects.toThrow();
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
    });

    it("applies an update that raced ahead of the ask's own answer", async () => {
        const queued = chat("c1", "b1", msg({ id: "m1", state: "queued" }));
        rpc.SideChatAskCommand.mockImplementation(async () => {
            // the turn already failed: its event reaches the window before the reply that names the message
            pushUpdate({
                blockid: "b1",
                chatid: "c1",
                msgid: "m1",
                state: "failed",
                error: "claude exited",
                endts: 2_000,
            });
            return queued;
        });
        await askSideChat("b1", { question: "why?", turns: [] });
        expect(chatById("b1", "c1")?.messages[0]).toMatchObject({ state: "failed", error: "claude exited" });
    });
});

describe("the open chat", () => {
    beforeEach(async () => {
        rpc.SideChatListCommand.mockResolvedValue([
            chat("c2", "b1", msg({ id: "m2", ts: 2_000 })),
            chat("c1", "b1", msg({ id: "m1", ts: 1_000 })),
        ]);
        await loadSideChats("b1");
    });

    it("is the newest chat while none was chosen", () => {
        expect(openOf("b1")?.id).toBe("c2");
    });

    it("is none for a block with no chat", () => {
        expect(openOf("b9")).toBeUndefined();
    });

    it("is the chat opened, and survives the other chats changing", () => {
        openSideChat("b1", "c1");
        expect(openOf("b1")?.id).toBe("c1");
        pushUpdate({ blockid: "b1", chatid: "c2", msgid: "m2", state: "answering", answer: "x" });
        expect(openOf("b1")?.id).toBe("c1");
    });

    it("is the same object until its own chat changes, so a pane reading it redraws only for its own chat", () => {
        openSideChat("b1", "c1");
        const before = openOf("b1");
        pushUpdate({ blockid: "b1", chatid: "c2", msgid: "m2", state: "answering", answer: "x" });
        expect(openOf("b1")).toBe(before);
        pushUpdate({ blockid: "b1", chatid: "c1", msgid: "m1", state: "answering", answer: "y" });
        expect(openOf("b1")).not.toBe(before);
        expect(openOf("b1")?.messages[0].answer).toBe("y");
    });

    it("is none while a passage is staged (new-chat mode), and the chat again once it is taken back", () => {
        openSideChat("b1", "c1");
        setPendingQuote("b1", "the passage");
        expect(openOf("b1")).toBeUndefined();
        clearPendingQuote("b1");
        expect(openOf("b1")?.id).toBe("c1");
    });

    it("falls back to the newest when the chat it names is not held", () => {
        openSideChat("b1", "gone");
        expect(openOf("b1")?.id).toBe("c2");
    });

    it("openSideChat shows the chat and leaves a staged passage waiting in the new tab", () => {
        setPendingQuote("b1", "the passage");
        openSideChat("b1", "c1");
        expect(openOf("b1")?.id).toBe("c1");
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
        expect(globalStore.get(newTabAtom)).toEqual({ b1: false });
        openNewTab("b1");
        expect(openOf("b1")).toBeUndefined();
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBe("the passage");
    });

    it("keeps each block's own open chat and passage", async () => {
        rpc.SideChatListCommand.mockResolvedValue([chat("d1", "b2", msg({ id: "m1" }))]);
        await loadSideChats("b2");
        setPendingQuote("b2", "elsewhere");
        openSideChat("b1", "c1");
        expect(globalStore.get(pendingQuoteAtom("b2"))).toBe("elsewhere");
        expect(openOf("b2")).toBeUndefined();
        expect(openOf("b1")?.id).toBe("c1");
    });
});

describe("the tabs", () => {
    beforeEach(async () => {
        rpc.SideChatListCommand.mockResolvedValue([
            chat("c3", "b1", msg({ id: "m3", ts: 3_000 })),
            chat("c2", "b1", msg({ id: "m2", ts: 2_000 })),
            chat("c1", "b1", msg({ id: "m1", ts: 1_000 })),
        ]);
        await loadSideChats("b1");
    });

    it("closing the tab shown shows the one to its right (the newer), else the one to its left, and keeps every chat", () => {
        openSideChat("b1", "c2");
        closeSideChat("b1", "c2");
        expect(openOf("b1")?.id).toBe("c3");
        closeSideChat("b1", "c3");
        expect(openOf("b1")?.id).toBe("c1");
        expect(ids("b1")).toEqual(["c3", "c2", "c1"]);
        expect(globalStore.get(closedChatsAtom)).toEqual(["c2", "c3"]);
    });

    it("closing a tab that is not shown leaves the one shown", () => {
        openSideChat("b1", "c1");
        closeSideChat("b1", "c3");
        expect(openOf("b1")?.id).toBe("c1");
    });

    it("closing the only tab shows no chat, or the new tab waiting behind it", () => {
        closeSideChat("b1", "c3");
        closeSideChat("b1", "c2");
        setPendingQuote("b1", "the passage");
        openSideChat("b1", "c1");
        closeSideChat("b1", "c1");
        expect(openOf("b1")).toBeUndefined();
        expect(globalStore.get(newTabAtom)).toEqual({ b1: true });
    });

    it("opening a closed chat brings its tab back, and so does a question in it", async () => {
        closeSideChat("b1", "c1");
        openSideChat("b1", "c1");
        expect(globalStore.get(closedChatsAtom)).toEqual([]);
        expect(openOf("b1")?.id).toBe("c1");
        closeSideChat("b1", "c1");
        rpc.SideChatAskCommand.mockResolvedValue(chat("c1", "b1", msg({ id: "m1", ts: 1_000 })));
        await askSideChat("b1", { question: "q", turns: [], chatId: "c1" });
        expect(globalStore.get(closedChatsAtom)).toEqual([]);
    });

    it("an answer arriving in a closed chat does not bring its tab back", () => {
        closeSideChat("b1", "c3");
        pushUpdate({ blockid: "b1", chatid: "c3", msgid: "m3", state: "done", answer: "x" });
        expect(globalStore.get(closedChatsAtom)).toEqual(["c3"]);
        expect(openOf("b1")?.id).toBe("c2");
    });

    it("the new tab shows no chat, starts one with its question and goes once that chat is there", async () => {
        openNewTab("b1");
        expect(openOf("b1")).toBeUndefined();
        rpc.SideChatAskCommand.mockResolvedValue(chat("c4", "b1", msg({ id: "m4", ts: 4_000 })));
        await askSideChat("b1", { question: "q", turns: [] });
        expect(openOf("b1")?.id).toBe("c4");
        expect(globalStore.get(newTabAtom)).toEqual({});
    });

    it("closing the new tab takes its passage back and shows the chat shown before", () => {
        openSideChat("b1", "c1");
        setPendingQuote("b1", "the passage");
        closeNewTab("b1");
        expect(globalStore.get(pendingQuoteAtom("b1"))).toBeUndefined();
        expect(openOf("b1")?.id).toBe("c1");
        expect(globalStore.get(newTabAtom)).toEqual({});
    });
});

describe("showSideChat", () => {
    it("opens the chat, then the agent's Ask tab, and on the next frame puts the caret in the box", () => {
        const focus = vi.fn();
        const doc = { querySelector: vi.fn(() => ({ focus })) };
        let frame: (() => void) | undefined;
        vi.stubGlobal("document", doc);
        vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
            frame = cb;
            return 1;
        });
        globalStore.set(sideChatAtom, {
            b1: [chat("c2", "b1", msg({ id: "m2", ts: 2_000 })), chat("c1", "b1", msg({ id: "m1", ts: 1_000 }))],
        });
        // what the rail's tab sees at the moment it is told to open: the chat is already the open one
        let seenOpen: string | undefined;
        rail.openRailAsk.mockImplementation(() => {
            seenOpen = openOf("b1")?.id;
        });

        showSideChat("a1", "b1", "c1");

        expect(rail.openRailAsk).toHaveBeenCalledTimes(1);
        expect(rail.openRailAsk).toHaveBeenCalledWith("a1");
        expect(seenOpen).toBe("c1");
        expect(focus).not.toHaveBeenCalled();
        expect(frame).toBeDefined();
        frame!();
        expect(doc.querySelector).toHaveBeenCalledWith('[data-rail-ask="b1"] [data-rail-ask-input]');
        expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    });

    it("does nothing at the next frame for a box that is not drawn", () => {
        const doc = { querySelector: vi.fn(() => null) };
        vi.stubGlobal("document", doc);
        vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
            cb();
            return 1;
        });
        expect(() => showSideChat("a1", "b1", "c1")).not.toThrow();
    });
});

describe("the DEV seams", () => {
    it("answers in place of RpcApi when window.__sideChatFake is set: a list for 'list', a chat for 'ask'", async () => {
        const c = chat("c2", "b1", msg({ id: "m2", ts: 2_000, state: "queued" }));
        const listed = chat("c1", "b1", msg({ id: "m1", ts: 1_000, state: "done", answer: "a" }));
        const fake = vi.fn(async (cmd: string) => (cmd === "ask" ? c : [listed]));
        vi.stubGlobal("window", { __sideChatFake: fake });
        await loadSideChats("b1");
        expect(fake).toHaveBeenCalledWith("list", { blockid: "b1" });
        expect(ids("b1")).toEqual(["c1"]);
        setPendingQuote("b1", "the passage");
        await askSideChat("b1", { question: "why?", turns: ["person: go"] });
        expect(fake).toHaveBeenLastCalledWith("ask", {
            blockid: "b1",
            question: "why?",
            quote: "the passage",
            turns: ["person: go"],
        });
        expect(ids("b1")).toEqual(["c2", "c1"]);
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
        win.__sideChatFake = async () => [chat("c1", "b1", msg({ id: "m1", state: "queued" }))];
        await fresh.loadSideChats("b1");
        win.__sideChatPush!({
            blockid: "b1",
            msgid: "m1",
            chatid: "c1",
            state: "answering",
            answer: "Be",
            startts: 5_000,
        });
        expect(store.get(fresh.sideChatsAtom("b1"))[0].messages[0]).toMatchObject({
            state: "answering",
            answer: "Be",
        });
        win.__sideChatReset!();
        expect(store.get(fresh.sideChatAtom)).toEqual({});
        expect(store.get(fresh.openChatIdsAtom)).toEqual({});
    });
});
