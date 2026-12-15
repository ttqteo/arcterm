// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The store half of the side chat on the right rail (Ask privately; sidechatmodel.ts has the pure part, pkg/sidechat the
// calls). wavesrv owns the threads and the calls: a question is one SideChatAskCommand that answers at once with the
// question queued, and the answer then arrives as sidechat:update events carrying the whole answer so far. The events
// are folded in here, in one subscription that no pane owns: the rail's panes unmount when the person switches tabs and
// the answer must keep arriving. The passage the person selected is staged here (pendingQuoteAtom) until the question
// that carries it is sent; it is never written to a thread, so pressing `a` and changing your mind leaves nothing behind.

import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, useAtomValue, type Atom, type PrimitiveAtom } from "jotai";
import { atomFamily, selectAtom } from "jotai/utils";
import { applyUpdate, isBeyond } from "./sidechatmodel";

// the updates kept for a message the window does not hold yet (see holdLate): past this the oldest go
const LATE_KEEP = 50;

// the fake's "get" is the read of a block's chats, which answers one thread: the newest, as loadSideChat takes it from
// the list (the name goes when the store holds several chats)
type SideChatFakeCmd = "ask" | "get";
type SideChatFakeData = CommandSideChatAskData | CommandSideChatListData;

declare global {
    interface Window {
        // DEV: a CDP scenario answers the two commands itself (no sonnet call), and reads what was asked
        __sideChatFake?: (
            cmd: SideChatFakeCmd,
            data: SideChatFakeData
        ) => SideChatThread | null | undefined | Promise<SideChatThread | null | undefined>;
        // DEV: a scenario's stand-in for a sidechat:update event, to drive the states of a turn with no call
        __sideChatPush?: (update: SideChatUpdateData) => void;
        // DEV: forgets every thread and staged passage, as an app restart does
        __sideChatReset?: () => void;
    }
}

/** each agent block's side chat thread by block id */
export const sideChatAtom = atom<Record<string, SideChatThread>>({}) as PrimitiveAtom<Record<string, SideChatThread>>;

const threadFamily = atomFamily((blockId: string) => selectAtom(sideChatAtom, (m) => m[blockId]));

/** One block's thread, or undefined while it has none: a pane reads only its own, so a stream step for another agent
 *  redraws nothing here. */
export const sideChatThreadAtom = (blockId: string): Atom<SideChatThread | undefined> => threadFamily(blockId);

export function useSideChatThread(blockId: string | null | undefined): SideChatThread | undefined {
    return useAtomValue(sideChatThreadAtom(blockId ?? ""));
}

/** the passage each block is about to ask about, by block id: one at a time */
export const pendingQuotesAtom = atom<Record<string, string>>({}) as PrimitiveAtom<Record<string, string>>;

const pendingFamily = atomFamily((blockId: string) => selectAtom(pendingQuotesAtom, (m) => m[blockId]));

/** One block's staged passage, or undefined when none waits. */
export const pendingQuoteAtom = (blockId: string): Atom<string | undefined> => pendingFamily(blockId);

export function usePendingQuote(blockId: string | null | undefined): string | undefined {
    return useAtomValue(pendingQuoteAtom(blockId ?? ""));
}

/** Stages `text` as the passage the block's next question is about. A second call replaces the first, so there is never
 *  more than one waiting; a blank one takes the staged passage back. Nothing is written to the thread. */
export function setPendingQuote(blockId: string, text: string): void {
    if (text.trim() === "") {
        clearPendingQuote(blockId);
        return;
    }
    const cur = globalStore.get(pendingQuotesAtom);
    if (cur[blockId] !== text) {
        globalStore.set(pendingQuotesAtom, { ...cur, [blockId]: text });
    }
}

/** Takes the block's staged passage back; a block with none is left as it is (nothing is written). */
export function clearPendingQuote(blockId: string): void {
    const cur = globalStore.get(pendingQuotesAtom);
    if (!(blockId in cur)) {
        return;
    }
    const next = { ...cur };
    delete next[blockId];
    globalStore.set(pendingQuotesAtom, next);
}

// ---- the events ----

// An update for a message the window does not hold yet: the turn's events and the ask's own answer travel apart, so
// the first of them (or all, for a turn that fails at once) can reach the window before the answer that names the
// message. They wait here, newest per message, and are applied when the thread lands (putThread). They add nothing to
// the thread atom meanwhile.
const late = new Map<string, SideChatUpdateData>();

function holdLate(data: SideChatUpdateData): void {
    const key = `${data.blockid}/${data.msgid}`;
    late.delete(key);
    late.set(key, data);
    if (late.size > LATE_KEEP) {
        late.delete(late.keys().next().value as string);
    }
}

function foldUpdate(data: SideChatUpdateData | null | undefined): void {
    if (data?.blockid == null || data.msgid == null) {
        return;
    }
    const cur = globalStore.get(sideChatAtom);
    const held = cur[data.blockid];
    const i = held?.messages.findIndex((m) => m.id === data.msgid) ?? -1;
    if (held == null || i < 0) {
        holdLate(data);
        return;
    }
    const next = applyUpdate(held.messages[i], data);
    if (next === held.messages[i]) {
        return;
    }
    const messages = held.messages.slice();
    messages[i] = next;
    globalStore.set(sideChatAtom, { ...cur, [data.blockid]: { ...held, messages } });
}

let subscribed = false;

/** The one subscription to sidechat:update, made once for the whole window and never undone. It is made by the first
 *  load or ask, not when this file is imported: the event client does not exist before the app has booted. */
export function setupSideChatSubscription(): void {
    if (subscribed) {
        return;
    }
    subscribed = true;
    waveEventSubscribeSingle({ eventType: "sidechat:update", handler: (event) => foldUpdate(event.data) });
}

// ---- the commands ----

// the blocks whose thread was read (or asked about): once each per app life
const loaded = new Set<string>();

function sideChatFake(): Window["__sideChatFake"] {
    return import.meta.env.DEV && typeof window !== "undefined" ? window.__sideChatFake : undefined;
}

/** Keeps the thread a command answered with. An empty answer (the block has no side chat) leaves none. A message that is
 *  further along here than in the answer stays as it is (an event the answer was made before), and an update that was
 *  waiting for a message of the answer is applied to it. */
function putThread(blockId: string, incoming: SideChatThread | null | undefined): void {
    if (incoming == null || (incoming.messages ?? []).length === 0) {
        return;
    }
    const cur = globalStore.get(sideChatAtom);
    const held = cur[blockId]?.messages ?? [];
    const messages = incoming.messages.map((m) => {
        const mine = held.find((h) => h.id === m.id);
        let out = mine != null && isBeyond(mine, m.state) ? mine : m;
        const key = `${blockId}/${m.id}`;
        const waiting = late.get(key);
        if (waiting != null) {
            late.delete(key);
            out = applyUpdate(out, waiting);
        }
        return out;
    });
    globalStore.set(sideChatAtom, { ...cur, [blockId]: { ...incoming, blockid: blockId, messages } });
}

/** The block's newest chat: wavesrv lists a block's chats newest first, and the newest stands as the block's thread. */
async function readNewestChat(data: CommandSideChatListData): Promise<SideChatThread | null | undefined> {
    const fake = sideChatFake();
    if (fake != null) {
        return await fake("get", data);
    }
    const chats = await RpcApi.SideChatListCommand(TabRpcClient, data);
    return chats?.[0];
}

/** Reads a block's chats from wavesrv, once per block per app life, so a thread kept over a restart brings its tab
 *  back. Never rejects: a read that failed is logged and asked again the next time. */
export async function loadSideChat(blockId: string): Promise<void> {
    if (blockId === "" || loaded.has(blockId)) {
        return;
    }
    loaded.add(blockId);
    setupSideChatSubscription();
    try {
        const rtn = await readNewestChat({ blockid: blockId });
        putThread(blockId, rtn);
    } catch (e) {
        loaded.delete(blockId);
        console.warn("sidechat: could not read the thread of", blockId, e);
    }
}

/** Asks one question on a block's thread: the block's staged passage goes with it and is taken back at once (the pill
 *  is gone when the question is sent, and a second press cannot send it twice), the `turns` are the agent's recent turns
 *  as they are now (sidechatmodel.turnLines), and the thread wavesrv answers with, the question queued in it, is kept.
 *  The answer then arrives as sidechat:update events. A blank question sends nothing. A call that fails puts the
 *  passage back (unless another was staged meanwhile) and rejects with its error, for the pane to show. */
export async function askSideChat(blockId: string, question: string, turns: string[]): Promise<void> {
    const text = question.trim();
    if (blockId === "" || text === "") {
        return;
    }
    setupSideChatSubscription();
    const quote = globalStore.get(pendingQuotesAtom)[blockId];
    clearPendingQuote(blockId);
    const data: CommandSideChatAskData = { blockid: blockId, question: text, turns };
    if (quote != null) {
        data.quote = quote;
    }
    const fake = sideChatFake();
    try {
        const rtn = await (fake != null ? fake("ask", data) : RpcApi.SideChatAskCommand(TabRpcClient, data));
        putThread(blockId, rtn);
        loaded.add(blockId);
    } catch (e) {
        if (quote != null && globalStore.get(pendingQuotesAtom)[blockId] == null) {
            setPendingQuote(blockId, quote);
        }
        throw e;
    }
}

/** Forgets every thread, staged passage and waiting update, and which blocks were read: what an app restart does (DEV:
 *  window.__sideChatReset). The subscription stays. */
export function resetSideChat(): void {
    globalStore.set(sideChatAtom, {});
    globalStore.set(pendingQuotesAtom, {});
    loaded.clear();
    late.clear();
}

if (import.meta.env.DEV && typeof window !== "undefined") {
    window.__sideChatPush = foldUpdate;
    window.__sideChatReset = resetSideChat;
}
