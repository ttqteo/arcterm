// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { cn, fireAndForget } from "@/util/util";
import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { getControllerStatusAtom, restartAgentProcess, seedControllerStatus } from "./agentcontrollerstore";
import { wakeAgent, wakeErrorToast } from "./agentsleep";
import { logLine, submitToAgent } from "./agentsubmit";
import type { AgentEntry, AgentState, AgentVM } from "./agentsviewmodel";
import { answerAgentAsk, type AskModel } from "./askanswer";
import { withBoardRef } from "./chatboardref";
import { exitedBeforeSession, harnessLabel } from "./chatempty";
import { answersKeptAsk } from "./chathandoff";
import { withResultLines } from "./chatinitiative";
import { expandPastes, joinPastes, splitPastes } from "./chatpastes";
import {
    btwQuestion,
    exitedFailure,
    processGone,
    repeatsSend,
    sendFailure,
    wakeFailure,
    type LastSend,
    type SendFailure,
} from "./chatpending";
import { mergeTaken } from "./chattakeback";
import { messageWithAttachments, type Attachment } from "./composerattachments";
import { useFallingAsleep, type FallAsleepPhase } from "./fallasleepstore";
import { liveEntriesFor } from "./livetranscriptatoms";
import { btwAnchor, turnLines } from "./sidechatmodel";
import { askSideChat } from "./sidechatstore";
import { bumpAgentInTree } from "./treeviewstore";
import { setWakeDraft, useWakeDraft, useWaking, wakeDraftsAtom } from "./wakingstore";

// one line at 12px (rows={1}: the default two rows would set the floor instead); it grows as text wraps
const ComposerMinH = 32;
const ComposerMaxH = 160; // grows up to here, then the textarea scrolls

// the last message each agent's box sent (by block id), shared by every box on that agent: a second send of the same
// text right after it is dropped (chatpending.ts repeatsSend)
const lastSends = new Map<string, LastSend>();

/** Pure: a composer can send only with non-empty text AND a live terminal block. Shared by send(), the
 *  Enter guard, and the button's disabled state so all three agree (T4). */
export function canSendComposer(text: string, blockId?: string): boolean {
    return text.trim() !== "" && blockId != null;
}

/** Pure: a Stop button has something to stop: the agent is working or asking, and awake (an asleep agent has no
 *  process to send Esc to). `sleeping` is the roster's record (`AgentVM.sleeping`) or a plain flag. */
export function canStop(state: AgentState, sleeping?: boolean | AgentVM["sleeping"]): boolean {
    return !sleeping && (state === "working" || state === "asking");
}

/** Grows a textarea with its text, between `minH` and `maxH` (px), then lets it scroll. The height is the border box:
 *  scrollHeight leaves out the border, so without it a box of two lines or more came out short and showed a scrollbar.
 *  The 1px more covers scrollHeight's rounding at a page zoom (cockpit.zoom 1.25 left a wrapped placeholder 1px short). */
export function useGrowingTextarea(
    ref: RefObject<HTMLTextAreaElement | null>,
    text: string,
    minH: number,
    maxH: number
): void {
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) {
            return;
        }
        el.style.height = "auto";
        const border = el.offsetHeight - el.clientHeight;
        el.style.height = `${Math.min(Math.max(el.scrollHeight + border + 1, minH), maxH)}px`;
    }, [text]);
}

export interface AgentComposerHandle {
    fill: (text: string) => void;
}

/** What a send needs to know of the agent: its tab id (the wake draft's key), its name (the wake error's), and whether
 *  it sleeps. Its harness, kind, start error and transcript path tell a send that found no process whether the agent
 *  exited before it started a session (chatempty.ts exitedBeforeSession; a plain terminal never did). */
export interface AgentSendTarget {
    id: string;
    name?: string;
    agent?: AgentVM["agent"];
    kind?: AgentVM["kind"];
    sleeping?: AgentVM["sleeping"];
    ask?: AgentVM["ask"];
    startError?: AgentVM["startError"];
    transcriptPath?: AgentVM["transcriptPath"];
}

export interface AgentSend {
    text: string;
    setText: (text: string) => void;
    /** The exact text a send types: the box's text with its attachments' blocks. */
    message: string;
    /** Something to send (text, or a ready attachment), a live block, and no wake in flight. */
    canSend: boolean;
    /** A wake is relaunching this agent, from this box or from anywhere else. */
    waking: boolean;
    /** A Sleep is putting this agent to sleep (fallasleepstore): nothing is sent until it sleeps, then a send wakes it. */
    fallingAsleep: FallAsleepPhase | undefined;
    /** Sends the box. Answers whether it did (false when `canSend` is not); the box's text is cleared by it, the
     *  attachments' tray is the caller's. `lines`, when given, go in front of the message on the wire (chatinitiative.ts
     *  withResultLines): the box, and everything the caller keeps of the message, stay the person's own text. A send that
     *  fails after it was taken (submitToAgent rejects) is toasted, and its text put back ahead of what the box holds
     *  when none of it reached Claude Code (chatpending.ts sendFailure); `onFailed` then tells the caller, which puts back
     *  what it let go of (the pending bubble, the attachments, the result lines). `onDelivered` is told once the Enter
     *  went (an awake send only: a wake's delivery is onWoken's). A `/btw <question>` is none of these: it is asked of the
     *  side chat (useAgentSend's onBtwAsked), types nothing into the terminal and wakes nobody; when the ask fails its text
     *  is put back and `onFailed` is told, with `restore` set. */
    send: (lines?: readonly string[], onFailed?: (f: SendFailure) => void, onDelivered?: () => void) => boolean;
}

// Sends free text to an agent's terminal block (submitToAgent: the text, then Enter on its own). A sleeping agent has no process to type into: given
// its agent, the message goes through Wake instead, which delivers it once the agent is back, and the text stays in
// the box until then (and for good when the wake fails), unless the caller shows it meanwhile (wakeClears). A sleeping agent's text is its wake draft (wakingstore), so
// it outlives the box: picking another agent mid-wake and coming back still shows what is being sent.
// The one send path of both composers (this file's and chatcomposer.tsx's): `attachments`, when given, ride the message
// (messageWithAttachments: images as the "Attached images:" block chat draws as pictures, other files as the "read
// these files" block), and alone they make a message.
export function useAgentSend(
    blockId: string | undefined,
    agent: AgentSendTarget | undefined,
    attachments?: Attachment[],
    // keepDraft: the text lives in the drafts store under the agent's id awake too (the chat box), so switching to
    // another agent or surface, which unmounts the box, keeps it; asleep it always does (the wake draft).
    // A `/btw <question>` is caught first, ahead of the kept-question and wake branches (so a sleeping agent is not
    // woken), and asked of the block's side chats (sidechatstore.ts askSideChat) with the agent's recent turns and the
    // anchor Chat draws its link at. It reaches no terminal and pends no bubble.
    // entries: the conversation that /btw reads its turns and its anchor from; without it the agent's live stream
    // (liveEntriesFor). With none at all (no stream open, so no entries) the turns are [] and sonnet answers from the
    // question alone and says what it lacks, and the anchor is "" so the link sits at the head of Chat.
    // onBtwAsked: runs with the chat once it is asked: the composers that sit beside the Ask tab (Chat's box, a sleeping
    // agent's transcript) show it there (sidechatstore.ts showSideChat); without it (an agent row, the idle section, a lead
    // card, which have no rail) the chat is started in the agent's Ask tab and a toast says so
    // onWoken: a wake this send started took its message (the agent is back and has it), so the caller can let go of
    // what rode along; a wake that failed keeps the draft, and the caller keeps its attachments too
    // wakeClears: a wake send empties the box at the press, as an awake send does (Chat, whose pending bubble shows the
    // message meanwhile), and puts the text back when the wake fails, telling onWakeFailed so the caller puts back what it
    // let go of; without it the text stays in the box until the agent is back (the composers with no conversation)
    // boardRef: the id of a board picked to ride this message (chatboardchip.tsx), put at its end as `board:<id>`
    // (chatboardref.withBoardRef), so the pending bubble, the repeat check and the wire all carry the same text
    // askModel: what answers a sleeping agent's kept question (answersKeptAsk) with the typed words instead of waking it;
    // without it the text wakes the agent, as before
    {
        keepDraft = false,
        entries,
        onBtwAsked,
        onWoken,
        wakeClears = false,
        onWakeFailed,
        boardRef,
        askModel,
    }: {
        askModel?: AskModel;
        boardRef?: string;
        entries?: readonly AgentEntry[];
        keepDraft?: boolean;
        onBtwAsked?: (chat: SideChatThread) => void;
        onWoken?: () => void;
        wakeClears?: boolean;
        onWakeFailed?: () => void;
    } = {}
): AgentSend {
    const draftId = agent != null && (agent.sleeping || keepDraft) ? agent.id : undefined;
    const draft = useWakeDraft(draftId);
    const [localText, setLocalText] = useState("");
    const text = draftId != null ? draft : localText;
    const setText = (t: string) => (draftId != null ? setWakeDraft(draftId, t) : setLocalText(t));
    const [sending, setSending] = useState(false);
    // a wake started anywhere else (the card's Wake, a row's menu) holds the box too: a message now would be a second wake
    const waking = useWaking(agent?.id) || sending;
    // a message now would undo the Sleep under way (or cut its compaction short): the box waits until it sleeps
    const fallingAsleep = useFallingAsleep(agent?.id, agent?.sleeping != null);
    // a long paste folded into a chip (chatpastes.ts) goes written out, in a <pasted_content> block its bubble folds
    const message = messageWithAttachments(withBoardRef(expandPastes(text, true).trim(), boardRef), attachments ?? []);
    const canSend = canSendComposer(message, blockId) && !waking && fallingAsleep == null;
    // a failed send's text back in the box, ahead of what was typed since (read from the store, not this render's text)
    const putBack = (t: string) => {
        if (draftId != null) {
            setWakeDraft(draftId, mergeTaken([t], globalStore.get(wakeDraftsAtom).get(draftId) ?? ""));
        } else {
            setLocalText((cur) => mergeTaken([t], cur));
        }
    };
    // A /btw: asked of the block's side chats, never typed into the terminal and never waking the agent. The box lets go
    // of the text as a send does (a failed ask puts it back, ahead of what was typed since) and the agent's row stays
    // where it is: nothing was said to the agent.
    const askAside = (target: string, question: string, onFailed?: (f: SendFailure) => void): boolean => {
        // the same /btw again right after it went is the one send repeated (as for any message below)
        const now = Date.now();
        const last = lastSends.get(target);
        if (repeatsSend(last, message, now)) {
            logLine(
                `[chat-send] repeat-dropped block=${target.slice(0, 8)} len=${Array.from(message).length} after=${now - last!.at}ms`
            );
            setText("");
            return false;
        }
        const sentNow: LastSend = { text: message, at: now };
        lastSends.set(target, sentNow);
        const own = text.trim();
        const name = agent?.name;
        // read now, as the person presses: a stream that goes on while the ask is in flight changes nothing of it
        const list = entries ?? (agent != null ? liveEntriesFor(agent.id) : undefined) ?? [];
        fireAndForget(async () => {
            let chat: SideChatThread;
            try {
                chat = await askSideChat(target, {
                    question,
                    turns: turnLines(list),
                    btw: true,
                    anchor: btwAnchor(list),
                });
            } catch (e) {
                const reason = e instanceof Error ? e.message : String(e);
                logLine(`[chat-send] btw-failed block=${target.slice(0, 8)} reason="${reason}"`);
                // it lets go again at once: the text is back in the box to resend
                if (lastSends.get(target) === sentNow) {
                    lastSends.delete(target);
                }
                if (own !== "") {
                    putBack(own);
                }
                pushToast({ title: "Couldn't ask on the side", message: reason, level: "error" });
                onFailed?.({ stage: "type", reason, restore: true, message: reason });
                return;
            }
            if (onBtwAsked != null) {
                onBtwAsked(chat);
            } else {
                pushToast({
                    title: "Asked on the side",
                    message: `${name ?? "The agent"}'s Ask tab has the answer`,
                    level: "info",
                });
            }
        });
        setText("");
        return true;
    };
    const send = (
        lines?: readonly string[],
        onFailed?: (f: SendFailure) => void,
        onDelivered?: () => void
    ): boolean => {
        if (!canSend) {
            return false;
        }
        // a /btw is the side chat's, ahead of the kept question and the wake below: a sleeping agent stays asleep
        const aside = btwQuestion(message);
        if (aside != null) {
            return askAside(blockId!, aside, onFailed);
        }
        // a kept question of one: the words answer it, wavesrv holds them for the wake, and the agent sleeps on
        if (
            agent?.sleeping &&
            askModel != null &&
            answersKeptAsk(agent) &&
            (lines?.length ?? 0) === 0 &&
            !attachments?.length
        ) {
            const words = expandPastes(text, true).trim();
            if (words !== "" && answerAgentAsk(askModel, agent.id, {}, { 0: words })) {
                setWakeDraft(agent.id, "");
                bumpAgentInTree(agent.id);
                onDelivered?.();
                return true;
            }
        }
        if (agent?.sleeping) {
            const id = agent.id;
            const own = text.trim();
            setSending(true);
            bumpAgentInTree(id);
            if (wakeClears) {
                setWakeDraft(id, "");
            }
            fireAndForget(async () => {
                try {
                    // the wake carries the lines too (the `!` runs made while it slept, chatsleepbash.ts)
                    await wakeAgent(id, { message: withResultLines(lines ?? [], message) });
                    if (!wakeClears) {
                        setWakeDraft(id, "");
                    }
                    onWoken?.();
                } catch (e) {
                    if (wakeClears) {
                        if (own !== "") {
                            putBack(own);
                        }
                        onWakeFailed?.();
                    }
                    wakeErrorToast(agent.name, e);
                } finally {
                    setSending(false);
                }
            });
            return true;
        }
        const target = blockId!;
        // the same message again right after it went is the one send repeated, whatever pressed it: it never reaches
        // Claude Code a second time. The box lets go of it as a send would, and the caller adds no second bubble.
        const now = Date.now();
        const last = lastSends.get(target);
        if (repeatsSend(last, message, now)) {
            logLine(
                `[chat-send] repeat-dropped block=${target.slice(0, 8)} len=${Array.from(message).length} after=${now - last!.at}ms`
            );
            setText("");
            return false;
        }
        const sentNow: LastSend = { text: message, at: now };
        lastSends.set(target, sentNow);
        // a send that failed lets its text go again at once (the box got it back to resend)
        const forget = () => {
            if (lastSends.get(target) === sentNow) {
                lastSends.delete(target);
            }
        };
        // the wire text carries the result lines; `message` stays the person's own
        const own = text.trim();
        const name = agent?.name;
        const wire = withResultLines(lines ?? [], message);
        fireAndForget(async () => {
            try {
                await submitToAgent(target, wire);
                onDelivered?.();
            } catch (e) {
                let f = sendFailure(e);
                if (agent != null && processGone(f)) {
                    // the status events before a reload are lost, and only Chat seeds the status as it mounts: a
                    // composer elsewhere reads it from the backend first, so it decides as Chat would
                    await seedControllerStatus(target);
                    if (exitedBeforeSession(agent, globalStore.get(getControllerStatusAtom(target)))) {
                        // it ended before it ever reported a session: wavesrv's roster does not list it, so a wake
                        // cannot bring it back, and it most often died at launch. The text goes back to the box
                        // and the toast offers Restart (in Chat its empty area does too, once the bubble is gone)
                        logLine(`[chat-send] exited-before-session block=${target.slice(0, 8)} after="${f.reason}"`);
                        f = exitedFailure(f, harnessLabel(agent.agent));
                    } else {
                        // the agent's process is gone (it exited: /exit, a crash), so nothing was typed: start it
                        // again on its session, as a wake does, and the message goes in once it is back
                        logLine(`[chat-send] restart block=${target.slice(0, 8)} after="${f.reason}"`);
                        try {
                            await wakeAgent(agent.id, { message: wire });
                            onDelivered?.();
                            return;
                        } catch (we) {
                            f = wakeFailure(f, we instanceof Error ? we.message : String(we));
                        }
                    }
                }
                if (f.restore) {
                    forget();
                }
                if (f.restore && own !== "") {
                    putBack(own);
                }
                const tabId = agent?.id;
                pushToast({
                    title: name ? `Message to ${name} not sent` : "Message not sent",
                    message: f.message,
                    level: "error",
                    action:
                        f.restart && tabId != null
                            ? {
                                  label: "Restart",
                                  run: () => fireAndForget(() => restartAgentProcess(tabId, target)),
                              }
                            : undefined,
                });
                onFailed?.(f);
            }
        });
        setText("");
        // a message you sent brings its agent's row to the top of its block, folder or list
        if (agent != null) {
            bumpAgentInTree(agent.id);
        }
        return true;
    };
    return { text, setText, message, canSend, waking, fallingAsleep, send };
}

export const AgentComposer = forwardRef<
    AgentComposerHandle,
    {
        blockId?: string;
        agent?: AgentSendTarget;
        placeholder: string;
        className?: string;
        onEscape?: () => void;
        // answers a sleeping agent's kept question with what is typed (useAgentSend's askModel)
        model?: AskModel;
        // the conversation a /btw reads its turns and anchor from, and what to do with the side chat it starts
        // (useAgentSend's entries and onBtwAsked): a box beside the rail's Ask tab shows the chat there
        entries?: readonly AgentEntry[];
        onBtwAsked?: (chat: SideChatThread) => void;
    }
>(function AgentComposer({ blockId, agent, placeholder, className, onEscape, model, entries, onBtwAsked }, ref) {
    // the agent's one draft, shared with its Chat box: what is typed here waits there too, and outlives a close
    const { text, setText, canSend, waking, send } = useAgentSend(blockId, agent, undefined, {
        keepDraft: true,
        askModel: model,
        entries,
        onBtwAsked,
    });
    const draftId = agent?.id;
    // a long paste Chat folded into a chip stays out of this box's text and rides along when it sends
    const { body, pastes } = splitPastes(text);
    const taRef = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(
        ref,
        () => ({
            fill: (t: string) => {
                setText(t);
                taRef.current?.focus();
            },
        }),
        [draftId]
    );
    useGrowingTextarea(taRef, body, ComposerMinH, ComposerMaxH);
    return (
        <div
            data-agent-composer
            className={cn("flex shrink-0 items-end gap-2 border-t border-border px-[14px] py-2", className)}
        >
            <textarea
                ref={taRef}
                rows={1}
                value={body}
                readOnly={waking}
                onChange={(e) => setText(joinPastes(e.target.value, pastes))}
                onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        send();
                    } else if (e.key === "Escape" && onEscape && !waking) {
                        // not while waking: closing the composer would drop the text a failed wake keeps
                        e.preventDefault();
                        onEscape();
                    }
                }}
                placeholder={placeholder}
                className="min-w-0 flex-1 resize-none overflow-y-auto rounded-sm border border-border bg-transparent px-2.5 py-1.5 text-[12px] leading-[1.4] text-primary outline-none placeholder:text-muted focus:border-accent-700"
            />
            <button
                type="button"
                onClick={() => send()}
                disabled={!canSend}
                className="shrink-0 cursor-pointer rounded-[5px] border border-edge-mid px-2.5 py-1 text-[11px] text-secondary hover:border-edge-strong hover:bg-surface-hover hover:text-primary disabled:cursor-default disabled:opacity-40"
            >
                {waking ? "Waking…" : "Send"}
            </button>
        </div>
    );
});
