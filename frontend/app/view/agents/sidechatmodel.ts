// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The side chats on the right rail (Ask privately, and a /btw; pkg/sidechat holds the calls): the pure half. What the
// pane sends along with a question (turnLines, btwAnchor), how it words the passage, the state of a turn, who answered
// and why (engineLabel, fallbackText), and when the tab's dot and the answer's one button are on. sidechatstore.ts holds
// the chats and makes the calls; railaskpane.tsx draws them.

import type { AgentEntry } from "./agentsviewmodel";

// the turns sent with a question: wavesrv cuts them again to its own cap (pkg/sidechat CapTurns)
const MAX_TURNS = 20;

// the states of a SideChatMessage (wshrpc.SideChatState_*)
const QUEUED = "queued";
const ANSWERING = "answering";
const DONE = "done";

// the engines that answer (wshrpc.SideChatEngine_*) and the fallbacks that say why sonnet did (wshrpc.SideChatFallback_*)
const ENGINE_SESSION = "session";
const ENGINE_SONNET = "sonnet";
const ENGINE_RESUMED = "resumed";
const FALLBACK_ASLEEP = "asleep";
const FALLBACK_NOMOD = "nomod";
const FALLBACK_FORK = "fork";

const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();

/** "fork" or "fork: <why>": the fallback sonnet wears when the session fork could not answer (the others say the agent
 *  sleeps or has no mod, and sonnet was the engine from the start). */
const isForkFallback = (fallback: string | null | undefined): boolean =>
    fallback != null && (fallback === FALLBACK_FORK || fallback.startsWith(`${FALLBACK_FORK}:`));

/** Pure: the agent's recent turns as Chat draws them, oldest first and one line each: what the person said, what the
 *  agent said and its tool calls ("ran: read auth.ts"). The side chat reads these in place of the transcript, so an
 *  agent of any runtime can be asked about. What a picture or a paste brought along, a slash command, a notice and an
 *  API error's line are no turn and are left out. Only the last `max` lines are kept; the length of one line is
 *  wavesrv's to cut, with the rest of the cap. */
export function turnLines(entries: readonly AgentEntry[], max = MAX_TURNS): string[] {
    const out: string[] = [];
    for (let i = entries.length - 1; i >= 0 && out.length < max; i--) {
        const e = entries[i];
        let line = "";
        if (e.kind === "user") {
            line = oneLine(e.text.split(/\n\s*Attached images:/)[0]);
            line = line === "" ? "" : `person: ${line}`;
        } else if (e.kind === "message" && e.apiError !== true) {
            line = oneLine(e.text);
            line = line === "" ? "" : `agent: ${line}`;
        } else if (e.kind === "action") {
            line = `ran: ${oneLine(`${e.verb} ${e.target}`)}`;
        }
        if (line !== "") {
            out.unshift(line);
        }
    }
    return out;
}

/** Pure: the uuid a /btw is anchored to, where Chat draws its link: the last entry that has one (a message of the
 *  agent's, or one of the person's), "" when none has (the /btw is the first thing typed). */
export function btwAnchor(entries: readonly AgentEntry[]): string {
    for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i];
        if ((e.kind === "message" || e.kind === "user") && e.uuid != null && e.uuid !== "") {
            return e.uuid;
        }
    }
    return "";
}

/** Pure: who answered, as the pane's head and a turn's label say it ("session fork" is the live session's fork through
 *  its arc mod, "resumed session" a headless fork of its session file). "" for a message no engine has taken yet; an
 *  engine this build does not know is said as it came. */
export function engineLabel(model: string | null | undefined): string {
    switch (model) {
        case ENGINE_SESSION:
            return "session fork";
        case ENGINE_SONNET:
            return "sonnet";
        case ENGINE_RESUMED:
            return "resumed session";
        default:
            return model ?? "";
    }
}

/** Pure: why sonnet answered where the session's fork was wanted, as the engine label's tooltip. "fork: <why>" carries
 *  the fork's own reason; "" for an answer with no fallback; one this build does not know is said as it came. */
export function fallbackText(fallback: string | null | undefined): string {
    if (fallback == null || fallback === "") {
        return "";
    }
    if (fallback === FALLBACK_ASLEEP) {
        return "This agent is asleep, so sonnet answered from its recent turns. It was not woken.";
    }
    if (fallback === FALLBACK_NOMOD) {
        return "This agent has no session mod running, so sonnet answered from its recent turns.";
    }
    if (isForkFallback(fallback)) {
        const why = fallback.slice(FALLBACK_FORK.length).replace(/^:/, "").trim();
        return why === ""
            ? "The session fork could not answer, so sonnet did, from the agent's recent turns."
            : `The session fork could not answer (${why}), so sonnet did, from the agent's recent turns.`;
    }
    return fallback;
}

/** Pure: a chat's name: its first question on one line (Chat's link to the chat shows it, and its CSS cuts it). */
export function chatTitle(chat: SideChatThread | null | undefined): string {
    return oneLine(chat?.messages?.[0]?.question ?? "");
}

/** Pure: the chats that have a tab, in the order given: all but the closed ones. The same array when none is closed. */
export function withTab(chats: SideChatThread[], closed: readonly string[]): SideChatThread[] {
    return chats.some((c) => closed.includes(c.id)) ? chats.filter((c) => !closed.includes(c.id)) : chats;
}

/** Pure: the tab to show once `chatId`'s closes: the one to its right, else the one to its left, undefined when it was the
 *  only one. `tabs` is newest first, as the store keeps the chats; the strip draws them the other way, newest last. */
export function neighbourTab(tabs: readonly SideChatThread[], chatId: string): SideChatThread | undefined {
    const at = tabs.findIndex((c) => c.id === chatId);
    return at < 0 ? undefined : (tabs[at - 1] ?? tabs[at + 1]);
}

/** Pure: the block's chat whose tab was closed last, which the empty New side chat tab offers to reopen. */
export function lastClosed(chats: readonly SideChatThread[], closed: readonly string[]): SideChatThread | undefined {
    for (let i = closed.length - 1; i >= 0; i--) {
        const c = chats.find((x) => x.id === closed[i]);
        if (c != null) {
            return c;
        }
    }
    return undefined;
}

/** Pure: the answer offers "Ask the whole session": it is the last message of its chat (so pressing it once adds the
 *  turn that takes the button away), it is done, sonnet answered it because the agent sleeps (the fork had nothing to
 *  fork), and the agent is a Claude one (the headless fork resumes a Claude session file). An agent whose runtime is not
 *  named counts as Claude, as the rail does. */
export function canAskWholeSession(
    chat: SideChatThread | null | undefined,
    msg: SideChatMessage,
    harness: string | null | undefined
): boolean {
    const messages = chat?.messages ?? [];
    const last = messages[messages.length - 1];
    return (
        last != null &&
        last.id === msg.id &&
        msg.state === DONE &&
        msg.model === ENGINE_SONNET &&
        msg.fallback === FALLBACK_ASLEEP &&
        (harness || "claude") === "claude"
    );
}

/** Pure: a passage as the pane draws it. Its own line breaks are kept — the pane folds it to three lines with CSS and
 *  opens it in place, so flattening it here would lose the shape of what was selected — and the blank space around it,
 *  and at the end of each line, is dropped. */
export function quoteText(text: string): string {
    return text
        .split("\n")
        .map((line) => line.replace(/[ \t]+$/, ""))
        .join("\n")
        .trim();
}

/** Pure: the line under a turn that has not answered yet. A queued question says it waits for a slot and shows no clock,
 *  since seconds that stand still read as a hang; an answering one counts from the call's own start (`startts`), not
 *  from when it was asked. `dot` is the green dot of a call that is running. Null for a turn that is done or failed. */
export function stateLine(msg: SideChatMessage, now: number): { dot: boolean; text: string } | null {
    if (msg.state === QUEUED) {
        return { dot: false, text: "Waiting for a slot" };
    }
    if (msg.state === ANSWERING) {
        if (msg.startts == null || msg.startts <= 0) {
            return { dot: true, text: "Answering" };
        }
        return { dot: true, text: `Answering · ${Math.max(0, Math.floor((now - msg.startts) / 1000))} s` };
    }
    return null;
}

// how far a turn has got: a turn only goes forward, and the two ends are the same step
const STEP: Record<string, number> = { [QUEUED]: 0, [ANSWERING]: 1, done: 2, failed: 2 };
const stepOf = (state: string): number => STEP[state] ?? 0;

/** Pure: the message is further along than `state`, so what carries `state` is older news (an event that reached the
 *  window after a later one, or a read that was answered before the events it missed). */
export function isBeyond(msg: SideChatMessage, state: string): boolean {
    return stepOf(msg.state) > stepOf(state);
}

/** What an update or a message of a read says of a message: where it is and who is answering it. */
type News = Pick<SideChatMessage, "state" | "model" | "fallback">;

/** Pure: `news` is the fork's fallback for `msg`: the session fork was answering it (its model is "session") and the news
 *  says sonnet took it over because the fork could not answer. A message takes this one step back, from the fork's
 *  answering (or whatever state it was in) to sonnet's queued, with sonnet's own start and none of the fork's. */
export function takesForkFallback(msg: SideChatMessage, news: News): boolean {
    return msg.model === ENGINE_SESSION && news.model === ENGINE_SONNET && isForkFallback(news.fallback);
}

/** Pure: `news` is older than what `msg` already is, so it changes nothing: one rule for an update (applyUpdate) and for
 *  a message a read brings back (the store's merge). A message only goes forward through its steps (isBeyond), with one
 *  exception, the fork's fallback: that is newer than the fork's message whatever the two states, and once the message
 *  is that fallback, news that names the session is older whatever its state (a fork's update, or a read answered before
 *  the fallback, must not bring the fork back). News that names no engine is judged by the steps alone. */
export function isOlderNews(msg: SideChatMessage, news: News): boolean {
    if (takesForkFallback(msg, news)) {
        return false;
    }
    if (msg.model === ENGINE_SONNET && isForkFallback(msg.fallback) && news.model === ENGINE_SESSION) {
        return true;
    }
    return isBeyond(msg, news.state);
}

/** Pure: the message after one sidechat:update. The update carries the message's whole state (the answer so far, never
 *  a delta), so the answer and the error are replaced, and what it leaves out is kept: the start and end times, and the
 *  engine, the fallback and the tokens (an update names who is answering, which can change on the same message when a
 *  fork fails and sonnet takes over, and the tokens come with the end). The question and the quote are not in an update
 *  and stay. An update that is older than the message changes nothing: the message itself comes back (isOlderNews).
 *  The fork's fallback starts the message over under sonnet: its start time is the update's as given, none included, so
 *  the turn waits for a slot instead of counting on from the fork's clock. */
export function applyUpdate(msg: SideChatMessage, upd: SideChatUpdateData): SideChatMessage {
    if (isOlderNews(msg, upd)) {
        return msg;
    }
    return {
        ...msg,
        state: upd.state,
        answer: upd.answer,
        error: upd.error,
        model: upd.model ?? msg.model,
        fallback: upd.fallback ?? msg.fallback,
        tokens: upd.tokens ?? msg.tokens,
        startts: takesForkFallback(msg, upd) ? upd.startts : (upd.startts ?? msg.startts),
        endts: upd.endts ?? msg.endts,
    };
}

/** Pure: a turn of this chat is queued or answering. */
export function chatBusy(chat: SideChatThread | null | undefined): boolean {
    return (chat?.messages ?? []).some((m) => m.state === QUEUED || m.state === ANSWERING);
}

/** Pure: a turn of any of these chats is queued or answering, which is the Ask tab's green dot (for the person on
 *  another tab, so a chat that is not the open one counts). */
export function anyBusy(chats: readonly SideChatThread[] | null | undefined): boolean {
    return (chats ?? []).some(chatBusy);
}

/** Pure: Esc in the Ask box takes the staged passage back. Only when a passage is staged, the box holds no words (spaces
 *  alone are none) and no turn is running; otherwise the box keeps its own Esc and the key travels on as it always did, so
 *  a person who has typed a question never loses it to the key. */
export function escTakesQuoteBack(quote: string | undefined, draft: string, locked: boolean): boolean {
    return quote != null && quote !== "" && draft.trim() === "" && !locked;
}
