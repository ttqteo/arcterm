// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The store half of the side chats on the right rail (Ask privately, and a /btw; sidechatmodel.ts has the pure part,
// pkg/sidechat the calls). wavesrv owns the chats and the calls: a question is one SideChatAskCommand that answers at
// once with its chat, the question queued, and the answer then arrives as sidechat:update events carrying the whole
// answer so far. The events are folded in here, in one subscription that no pane owns: the rail's panes unmount when the
// person switches tabs and the answer must keep arriving.
//
// A block holds several chats, newest first by when each started (so the pane's order never moves because a chat was answered),
// and has one open: the one a link in Chat (or the last ask) opened, else the newest; the pane scrolls to it, and draws
// every chat in one scroll. The passage the person selected is
// staged here (pendingQuotesAtom) until the ask that carries it returns, and while it waits the box is in "new chat"
// mode: no chat is open, and the question starts one. It is never written to a chat, so pressing `a` and changing your
// mind leaves nothing behind.

import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, useAtomValue, type Atom, type PrimitiveAtom } from "jotai";
import { atomFamily, selectAtom } from "jotai/utils";
import { openRailAsk } from "./agentrailstore";
import { applyUpdate, isOlderNews } from "./sidechatmodel";

// the updates kept for a message the window does not hold yet (see holdLate): past this the oldest go
const LATE_KEEP = 50;

/** One question to put in a block's chats. `chatId` names the chat it goes into (a follow-up); without it the question
 *  starts a chat. A staged passage makes any non-/btw question a new chat. `btw` and `anchor` are a /btw's (the chat is
 *  linked from Chat at the entry `anchor`); `engine` "resumed" is "Ask the whole session"'s. */
export interface SideChatAsk {
    question: string;
    turns: string[];
    chatId?: string;
    btw?: boolean;
    anchor?: string;
    engine?: string;
}

type SideChatFakeCmd = "ask" | "list";
type SideChatFakeData = CommandSideChatAskData | CommandSideChatListData;
type SideChatFakeResult = SideChatThread | SideChatThread[] | null | undefined;

declare global {
    interface Window {
        // DEV: a CDP scenario answers the two commands itself (no model call), and reads what was asked: a chat for
        // "ask", the block's chats (newest first) for "list"
        __sideChatFake?: (
            cmd: SideChatFakeCmd,
            data: SideChatFakeData
        ) => SideChatFakeResult | Promise<SideChatFakeResult>;
        // DEV: a scenario's stand-in for a sidechat:update event, to drive the states of a turn with no call
        __sideChatPush?: (update: SideChatUpdateData) => void;
        // DEV: forgets every chat and staged passage, as an app restart does
        __sideChatReset?: () => void;
    }
}

// what a block with no chat reads: one array, so a pane reading it is not redrawn by every step of another block's stream
const NO_CHATS: SideChatThread[] = [];

/** each agent block's side chats by block id, newest first by when each started */
export const sideChatAtom = atom<Record<string, SideChatThread[]>>({}) as PrimitiveAtom<
    Record<string, SideChatThread[]>
>;

/** the chat each block has open, by chat id: what the person (or a link in Chat) opened last. A block with none chosen,
 *  or whose chosen one is gone, shows its newest. */
export const openChatIdsAtom = atom<Record<string, string>>({}) as PrimitiveAtom<Record<string, string>>;

/** the passage each block is about to ask about, by block id: one at a time */
export const pendingQuotesAtom = atom<Record<string, string>>({}) as PrimitiveAtom<Record<string, string>>;

const chatsFamily = atomFamily((blockId: string) => selectAtom(sideChatAtom, (m) => m[blockId] ?? NO_CHATS));

/** One block's chats, newest first, or [] while it has none: a pane reads only its own block's, so a stream step for
 *  another agent redraws nothing here. */
export const sideChatsAtom = (blockId: string): Atom<SideChatThread[]> => chatsFamily(blockId);

const openFamily = atomFamily((blockId: string) =>
    atom((get): SideChatThread | undefined => {
        if (get(pendingQuotesAtom)[blockId] != null) {
            return undefined;
        }
        const chats = get(sideChatAtom)[blockId] ?? NO_CHATS;
        const id = get(openChatIdsAtom)[blockId];
        return chats.find((c) => c.id === id) ?? chats[0];
    })
);

/** The chat a block's pane shows: none while a passage is staged (the pane is in new-chat mode), else the chat opened,
 *  else the newest, or undefined for a block with no chat. The same object until that chat itself changes. */
export const openSideChatAtom = (blockId: string): Atom<SideChatThread | undefined> => openFamily(blockId);

/** A block's chats, newest first; [] for none. */
export function useSideChats(blockId: string | null | undefined): SideChatThread[] {
    return useAtomValue(sideChatsAtom(blockId ?? ""));
}

/** The chat a block's pane shows (openSideChatAtom). */
export function useOpenSideChat(blockId: string | null | undefined): SideChatThread | undefined {
    return useAtomValue(openSideChatAtom(blockId ?? ""));
}

const pendingFamily = atomFamily((blockId: string) => selectAtom(pendingQuotesAtom, (m) => m[blockId]));

/** One block's staged passage, or undefined when none waits. */
export const pendingQuoteAtom = (blockId: string): Atom<string | undefined> => pendingFamily(blockId);

export function usePendingQuote(blockId: string | null | undefined): string | undefined {
    return useAtomValue(pendingQuoteAtom(blockId ?? ""));
}

/** Stages `text` as the passage the block's next question is about. A second call replaces the first, so there is never
 *  more than one waiting; a blank one takes the staged passage back. Nothing is written to a chat. */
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

/** Opens one of the block's chats (a link in Chat): the pane scrolls to where it starts. A staged passage stays staged:
 *  the pane draws every chat in one scroll, and the box keeps meaning what it meant (a question on the passage). */
export function openSideChat(blockId: string, chatId: string): void {
    const cur = globalStore.get(openChatIdsAtom);
    if (cur[blockId] !== chatId) {
        globalStore.set(openChatIdsAtom, { ...cur, [blockId]: chatId });
    }
}

/** Shows a chat to the person: opens it, opens the agent's Ask tab (showing the rail when it is hidden), and on the next
 *  frame scrolls the pane to where that chat starts and puts the caret in the Ask box, as Chat's `a` does
 *  (chatquotemenu.tsx). The pane does both itself when it mounts or the open chat changes, so the frame is for a pane
 *  already open on the same chat (the same link pressed again), which that does not move. */
export function showSideChat(agentId: string, blockId: string, chatId: string): void {
    openSideChat(blockId, chatId);
    openRailAsk(agentId);
    requestAnimationFrame(() => {
        const pane = document.querySelector<HTMLElement>(`[data-rail-ask="${blockId}"]`);
        const feed = pane?.querySelector<HTMLElement>("[data-rail-ask-feed]");
        const start = Array.from(feed?.querySelectorAll<HTMLElement>("[data-rail-ask-chat]") ?? []).find(
            (el) => el.dataset.railAskChat === chatId
        );
        if (feed != null && start != null) {
            feed.scrollTop += start.getBoundingClientRect().top - feed.getBoundingClientRect().top;
        }
        pane?.querySelector<HTMLTextAreaElement>("[data-rail-ask-input]")?.focus({ preventScroll: true });
    });
}

// ---- the events ----

// An update for a message the window does not hold yet: the turn's events and the ask's own answer travel apart, so
// the first of them (or all, for a turn that fails at once) can reach the window before the answer that names the
// message. They wait here, newest per message, and are applied when the chat lands (mergeChat). They add nothing to
// the chat atom meanwhile.
const late = new Map<string, SideChatUpdateData>();

const lateKey = (chatId: string, msgId: string): string => `${chatId}/${msgId}`;

function holdLate(data: SideChatUpdateData): void {
    const key = lateKey(data.chatid, data.msgid);
    late.delete(key);
    late.set(key, data);
    if (late.size > LATE_KEEP) {
        late.delete(late.keys().next().value as string);
    }
}

function foldUpdate(data: SideChatUpdateData | null | undefined): void {
    if (data?.blockid == null || data.chatid == null || data.msgid == null) {
        return;
    }
    const cur = globalStore.get(sideChatAtom);
    const chats = cur[data.blockid] ?? NO_CHATS;
    const ci = chats.findIndex((c) => c.id === data.chatid);
    const held = ci >= 0 ? chats[ci] : undefined;
    const mi = held?.messages.findIndex((m) => m.id === data.msgid) ?? -1;
    if (held == null || mi < 0) {
        holdLate(data);
        return;
    }
    const next = applyUpdate(held.messages[mi], data);
    if (next === held.messages[mi]) {
        return;
    }
    const messages = held.messages.slice();
    messages[mi] = next;
    const list = chats.slice();
    list[ci] = { ...held, messages };
    globalStore.set(sideChatAtom, { ...cur, [data.blockid]: list });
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

// the blocks whose chats were read: once each per app life. An ask does not count: its answer holds the one chat.
const loaded = new Set<string>();

function sideChatFake(): Window["__sideChatFake"] {
    return import.meta.env.DEV && typeof window !== "undefined" ? window.__sideChatFake : undefined;
}

/** when a chat started: its first question (a chat's own ts is its last activity, which moves as it is answered, and
 *  the pane's order must not) */
const startedAt = (c: SideChatThread): number => c.messages[0]?.ts ?? c.ts;

/** the chats newest first by when each started; chats that started together keep the order they came in */
function newestFirst(chats: SideChatThread[]): SideChatThread[] {
    return chats.slice().sort((a, b) => startedAt(b) - startedAt(a));
}

/** One chat wavesrv answered with, joined with the copy this window holds: a message that is further along here than in
 *  the answer stays as it is (an event the answer was made before; the same rule as an update's, isOlderNews, so a fork
 *  that fell back to sonnet is further along than its own fork copy), a message only the window holds stays (a read made
 *  before a follow-up landed), and an update that was waiting for a message of the answer is applied to it. */
function mergeChat(held: SideChatThread | undefined, incoming: SideChatThread): SideChatThread {
    const merged = incoming.messages.map((m) => {
        const mine = held?.messages.find((h) => h.id === m.id);
        let out = mine != null && isOlderNews(mine, m) ? mine : m;
        const key = lateKey(incoming.id, m.id);
        const waiting = late.get(key);
        if (waiting != null) {
            late.delete(key);
            out = applyUpdate(out, waiting);
        }
        return out;
    });
    const only = (held?.messages ?? []).filter((h) => !incoming.messages.some((m) => m.id === h.id));
    const messages = only.length === 0 ? merged : [...merged, ...only].sort((a, b) => a.ts - b.ts);
    return { ...incoming, messages };
}

/** Keeps the chats a command answered with, in the block's list. A chat with no message or no id is none (a block with
 *  no side chat answers an empty list). Returns what was kept, in the order given. */
function putChats(blockId: string, incoming: readonly (SideChatThread | null | undefined)[]): SideChatThread[] {
    const usable = incoming.filter(
        (c): c is SideChatThread => c != null && c.id !== "" && (c.messages ?? []).length > 0
    );
    if (usable.length === 0) {
        return [];
    }
    const cur = globalStore.get(sideChatAtom);
    const held = cur[blockId] ?? NO_CHATS;
    const kept = usable.map((c) =>
        mergeChat(
            held.find((h) => h.id === c.id),
            { ...c, blockid: blockId }
        )
    );
    // the new and the read first, so chats that started together keep the order they came in, then the ones only held
    const rest = held.filter((h) => !kept.some((k) => k.id === h.id));
    globalStore.set(sideChatAtom, { ...cur, [blockId]: newestFirst([...kept, ...rest]) });
    return kept;
}

async function readChats(data: CommandSideChatListData): Promise<SideChatThread[]> {
    const fake = sideChatFake();
    const rtn = fake != null ? await fake("list", data) : await RpcApi.SideChatListCommand(TabRpcClient, data);
    return Array.isArray(rtn) ? rtn : [];
}

/** Reads a block's chats from wavesrv, once per block per app life, so chats kept over a restart bring the tab back.
 *  Never rejects: a read that failed is logged and asked again the next time. */
export async function loadSideChats(blockId: string): Promise<void> {
    if (blockId === "" || loaded.has(blockId)) {
        return;
    }
    loaded.add(blockId);
    setupSideChatSubscription();
    try {
        putChats(blockId, await readChats({ blockid: blockId }));
    } catch (e) {
        loaded.delete(blockId);
        console.warn("sidechat: could not read the chats of", blockId, e);
    }
}

/** Asks one question on a block's chats and answers the chat it went into, the question queued in it; that chat is kept
 *  and becomes the block's open one. The answer then arrives as sidechat:update events. `turns` are the agent's recent
 *  turns as they are now (sidechatmodel.turnLines).
 *
 *  The block's staged passage goes with a question that is not a /btw; the question is then a new chat, whatever chat it
 *  named. The passage stays staged while the ask is out, so the pane stays in new-chat mode and does not show the chat
 *  opened before; it is taken back when the ask returns, in the step that keeps the answered chat and opens it, so the pane
 *  goes from new-chat mode straight to the new chat. (A second press cannot send it twice: the pane locks its box while an
 *  ask is out.) A passage staged meanwhile is another one and stays. A call that fails leaves the passage staged, there
 *  is nothing to put back, and rejects with its error, for the caller to show. A /btw never takes the staged passage: it
 *  starts its own chat and the passage stays for its own question. Nor does "Ask the whole session" (engine resumed). A blank question, or no block, is no ask and
 *  rejects. */
export async function askSideChat(blockId: string, ask: SideChatAsk): Promise<SideChatThread> {
    const text = ask.question.trim();
    if (blockId === "" || text === "") {
        throw new Error("side chat: nothing to ask");
    }
    setupSideChatSubscription();
    // a /btw never takes the staged passage, and neither does "Ask the whole session" (engine resumed), which asks an
    // answered question again in its own chat
    const quote =
        ask.btw === true || ask.engine === "resumed" ? undefined : globalStore.get(pendingQuotesAtom)[blockId];
    const data: CommandSideChatAskData = { blockid: blockId, question: text, turns: ask.turns };
    if (quote != null) {
        data.quote = quote;
    } else if (ask.chatId != null && ask.chatId !== "") {
        data.chatid = ask.chatId;
    }
    if (ask.btw === true) {
        data.btw = true;
    }
    if (ask.anchor != null && ask.anchor !== "") {
        data.anchor = ask.anchor;
    }
    if (ask.engine != null && ask.engine !== "") {
        data.engine = ask.engine;
    }
    const fake = sideChatFake();
    const rtn = await (fake != null ? fake("ask", data) : RpcApi.SideChatAskCommand(TabRpcClient, data));
    const kept = putChats(blockId, [Array.isArray(rtn) ? undefined : rtn]);
    if (kept.length === 0) {
        throw new Error("side chat: wavesrv answered no chat");
    }
    // the chat is kept and opened while the passage still holds the pane in new-chat mode, and the passage goes last: that
    // is the one change the pane sees, from no chat to the new one, never the chat that was open before it
    globalStore.set(openChatIdsAtom, { ...globalStore.get(openChatIdsAtom), [blockId]: kept[0].id });
    if (quote != null && globalStore.get(pendingQuotesAtom)[blockId] === quote) {
        clearPendingQuote(blockId);
    }
    return kept[0];
}

/** Forgets every chat, open chat, staged passage and waiting update, and which blocks were read: what an app restart
 *  does (DEV: window.__sideChatReset). The subscription stays. */
export function resetSideChat(): void {
    globalStore.set(sideChatAtom, {});
    globalStore.set(openChatIdsAtom, {});
    globalStore.set(pendingQuotesAtom, {});
    loaded.clear();
    late.clear();
}

if (import.meta.env.DEV && typeof window !== "undefined") {
    window.__sideChatPush = foldUpdate;
    window.__sideChatReset = resetSideChat;
}
