// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The page of an agent on the person's other machine, in the Agent surface's centre (`peer` mode, agentcenter.ts). Its
// terminal stays on that machine: the page shows the agent's last few prompts and answers (its last answer alone from a
// harness or build that sends none), read when the page opens (unless one read in the same state stands), when a
// machine that sends its changes says the agent moved on or is heard from after a read it did not answer, and on Read
// again (from a machine that does not send its changes, and after a read that failed). It reads the ones before them
// when the person scrolls up to the oldest, and sends it the person's prompt as typed there, then waits for its answer
// while the page stays open (peerblockstore.ts). A prompt's files are copied to that machine first, and the prompt names the
// copies. What is typed and attached stays under the agent until it is sent. Messages are pinned as in Chat, on this
// machine: the other one is not told, and its own Chat keeps its own pins.

import { pushToast } from "@/app/cockpit/notificationstore";
import { MOTION, sentRise, springFoldHeight, springPop } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { globalStore } from "@/app/store/jotaiStore";
import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { ArrowDown, ArrowUp, ChevronUp, Loader2, Monitor, RotateCw } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { showTerminal } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import { formatAgo } from "./agentsviewmodel";
import { RuntimeGlyph, SleepGlyph } from "./agenttree";
import { AttachButton, AttachmentTray } from "./attachmenttray";
import type { ShownState } from "./bgactivity";
import { useChatPins } from "./chatconversation";
import { insertAt, registerChatInsert } from "./chatinsert";
import { CHAT_JUMP_KEYS, registerChatJump } from "./chatjump";
import { sayPinGone, scrollToPinned } from "./chatpinjump";
import { ChatPinList } from "./chatpinlist";
import type { ChatPin } from "./chatpins";
import { removeChatPin } from "./chatpinsstore";
import { clearQuoteSource } from "./chatquotejump";
import {
    attachmentBlocker,
    freeAttachments,
    messageWithAttachments,
    putBackAttachments,
    takeDraftAttachments,
    useComposerAttachments,
} from "./composerattachments";
import { TaskNotificationRow } from "./narrationtimeline";
import { stopPeer } from "./peeracts";
import { PeerAsk } from "./peerask";
import {
    PEER_OLDER_EDGE_PX,
    peerAgentName,
    peerBoxId,
    peerConversation,
    peerGoneAfterMs,
    peerReadFailure,
    peerReadView,
    peerStateWord,
    peerWantsOlder,
    sentEndNote,
} from "./peerblock";
import {
    notePeerPage,
    peerAnswerAtom,
    peerAttachments,
    peerListAtom,
    peerSelAtom,
    readPeerAnswer,
    readPeerOlder,
    sendToPeer,
    stopPeerWait,
    waitPeerAnswer,
    type PeerAnswerState,
} from "./peerblockstore";
import { PeerMessagesHost, PeerPrompt, PeerProse, PeerReply } from "./peermessage";
import { peerMessages, peerMsgKey, peerPinSession, peerPinSource, peerPinStep, peerStepLists } from "./peerparts";
import { PeerPermission } from "./peerperm";
import { PeerRail } from "./peerrail";
import { peerPlaceAt, peerPlaceTop, savedPeerPlace, savePeerPlace, type MessageBox } from "./peerscrollplace";
import { newestTs, peerDoing, peerWorkingLine, sentPromptRead, withPeerTurn, withPromptsAsWritten } from "./peerturn";
import { followPeerTurn, peerTurnAtom } from "./peerturnstore";
import { pinnedLabel } from "./pinnedlabel";
import { PinnedPromptBar, usePinnedPrompt } from "./pinnedpromptbar";
import { pickPaths, useDropArea, useFileDrop } from "./promptbox";
import { setWakeDraft, useWakeDraft, wakeDraftsAtom } from "./wakingstore";
import { WorkingGlyph } from "./workingglyph";

export function PeerPane({ model }: { model: AgentsViewModel }) {
    const shown = useAtomValue(model.surfaceAtom) === "agent";
    const sel = useAtomValue(peerSelAtom);
    const list = useAtomValue(peerListAtom(sel?.machine ?? ""));
    const listed = sel == null ? null : (list.agents.find((a) => a.tabid === sel.tab) ?? null);
    // the agent as it was last listed: a machine that went quiet lists nobody, and one waking an agent leaves it out
    // until it is up
    const last = useRef<AgentInfo | null>(null);
    if (listed != null) {
        last.current = listed;
    }
    const agent = listed ?? (last.current?.tabid === sel?.tab ? last.current : null);
    // an agent the machine no longer lists leaves the centre to the terminal after a while (peerGoneAfterMs), unless the
    // machine went quiet: then the page stays and says so
    const gone = sel == null || (listed == null && list.err === "" && !list.reading);
    const goneAfter = agent == null ? 0 : peerGoneAfterMs(agent.state);
    useEffect(() => {
        if (!gone) {
            return;
        }
        const timer = setTimeout(showTerminal, goneAfter);
        return () => clearTimeout(timer);
    }, [gone, goneAfter]);
    // the turns of the agent on screen are read: as the page opens, and as the window or the surface comes back to it
    useEffect(() => {
        const look = () => notePeerPage(shown);
        look();
        window.addEventListener("focus", look);
        return () => {
            window.removeEventListener("focus", look);
            notePeerPage(false);
        };
    }, [shown, sel]);
    if (sel == null || agent == null) {
        return null;
    }
    return (
        <div className="flex min-h-0 min-w-0 flex-1">
            <PeerBody
                key={`${sel.machine}:${sel.tab}`}
                machine={sel.machine}
                agent={agent}
                offline={list.err !== ""}
                live={list.live === true}
                shown={shown}
            />
            <PeerRail machine={sel.machine} agent={agent} shown={shown} offline={list.err !== ""} />
        </div>
    );
}

// A prompt sent from the page, until the conversation holds it (sentPromptRead). `after`: the newest message drawn when it
// was sent. `waiting`: the page looks for its answer; once that gave up, `note` says why. `midTurn`: the agent was at
// work, so its bubble is dimmed until it is read, as Chat's queued one is.
type Sent = { id: number; text: string; after: number; waiting: boolean; midTurn: boolean; note: string };

function PeerBody({
    machine,
    agent,
    offline,
    live,
    shown,
}: {
    machine: string;
    agent: AgentInfo;
    offline: boolean;
    live: boolean;
    shown: boolean;
}) {
    const answer = useAtomValue(peerAnswerAtom(`${machine}:${agent.tabid}`));
    // what is typed and attached is kept under the agent, as Chat keeps it: it is there when the page opens on it again
    const boxId = peerBoxId(machine, agent.tabid);
    const draft = useWakeDraft(boxId);
    const setDraft = (text: string) => setWakeDraft(boxId, text);
    const elsewhere = useMemo(() => peerAttachments(machine), [machine]);
    const att = useComposerAttachments({ draftKey: boxId, elsewhere });
    const blocker = attachmentBlocker(att.attachments);
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState<Sent | null>(null);
    const [sendErr, setSendErr] = useState("");
    const boxRef = useRef<HTMLTextAreaElement>(null);
    const sentMotion = usePartMotion(sentRise);
    const alertMotion = usePartMotion(springFoldHeight);
    const errMotion = usePartMotion(springFoldHeight);
    const name = peerAgentName(agent);
    const asleep = agent.state === "sleeping";
    // the page takes the keyboard when it opens: the box is what it is for, the caret after a draft kept in it
    useEffect(() => {
        const el = boxRef.current;
        el?.focus({ preventScroll: true });
        el?.setSelectionRange(el.value.length, el.value.length);
    }, []);
    // a character typed off the box goes into it (agentsurface.tsx), the caret after it once the text is drawn
    const caret = useRef<number | null>(null);
    useEffect(
        () =>
            registerChatInsert(boxId, (typed) => {
                const el = boxRef.current;
                if (el == null || el.disabled) {
                    return false;
                }
                const next = insertAt(el.value, el.selectionStart, el.selectionEnd, typed);
                caret.current = next.caret;
                setWakeDraft(boxId, next.text);
                el.focus({ preventScroll: true });
                return true;
            }),
        [boxId]
    );
    useLayoutEffect(() => {
        if (caret.current != null) {
            boxRef.current?.setSelectionRange(caret.current, caret.current);
            caret.current = null;
        }
    }, [draft]);
    const paneRef = useRef<HTMLDivElement>(null);
    const { dragging, dropProps } = useFileDrop(att, () => boxRef.current?.focus());
    useDropArea(() => paneRef.current, dropProps);
    const attach = async () => {
        const paths = await pickPaths();
        if (paths.length > 0) {
            att.addPaths(paths);
        }
        boxRef.current?.focus();
    };
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    // a wait for an answer ends with the page
    useEffect(() => () => stopPeerWait(machine, agent.tabid), [machine, agent.tabid]);

    const reading = answer == null || answer.reading;
    const { failed, canReread, knowsAnswer } = peerReadView({ err: answer?.err ?? "", reading, live, offline });
    const read = peerConversation(answer?.messages ?? [], answer?.answer ?? "");
    // its turn as it goes, from a machine that sends its changes; it stands until the read of the finished turn lands
    const inTurn = agent.state === "working" || agent.state === "asking";
    const follows = live && shown && !offline && inTurn && agent.harness === "claude";
    useEffect(() => (follows ? followPeerTurn(machine, agent.tabid) : undefined), [follows, machine, agent.tabid]);
    const followed = useAtomValue(peerTurnAtom(`${machine}:${agent.tabid}`));
    const turn = live && (inTurn || reading) ? followed : null;
    const convo = withPromptsAsWritten(withPeerTurn(read, turn));
    // once a read brought the prompt just sent, the conversation draws it and the agent's own state says the rest
    const sentRead = sent != null && sentPromptRead(convo, sent);
    useEffect(() => {
        if (sentRead) {
            setSent(null);
        }
    }, [sentRead]);
    const bubble = sentRead ? null : sent;
    const working = peerWorkingLine({ state: agent.state, awaited: bubble?.waiting === true, offline });
    const scrollRef = useRef<HTMLDivElement>(null);
    const empty = draft.trim() === "" && att.attachments.length === 0;
    const canSend = !offline && !sending && !empty && blocker == null;
    // one button at a time, as Chat has it: Stop while the agent works and the box holds nothing to send
    const canStop = agent.state === "working" && !offline;
    const showStop = canStop && empty;
    // drawn as sent at once, as Chat does: the box empties, the bubble and the working line stand until the agent's own turn
    // takes over. A send that failed puts the prompt and its files back in the box, and says so wherever the person is
    const send = async () => {
        if (!canSend) {
            return;
        }
        const typed = draft.trim();
        const files = takeDraftAttachments(boxId);
        const text = messageWithAttachments(typed, files);
        const id = Date.now();
        setSending(true);
        setSendErr("");
        setDraft("");
        setSent({ id, text, after: newestTs(convo), waiting: true, midTurn: inTurn, note: "" });
        const el = scrollRef.current;
        if (el != null) {
            // at the end, so the page follows the bubble there (usePeerScroll)
            el.scrollTop = el.scrollHeight;
        }
        let rtn: CommandAgentsSendRtnData;
        try {
            rtn = await sendToPeer(machine, agent.tabid, text);
        } catch (e) {
            setSent(null);
            const since = globalStore.get(wakeDraftsAtom).get(boxId) ?? "";
            setDraft([typed, since].filter((t) => t.trim() !== "").join("\n"));
            putBackAttachments(boxId, files);
            const why = String(e).replace(/^Error:\s*/, "");
            setSendErr(why);
            if (!mounted.current) {
                pushToast({ title: `Couldn't send to ${name} on ${machine}`, message: why, level: "error" });
            }
            return;
        } finally {
            setSending(false);
        }
        freeAttachments(files);
        setSent((cur) => (cur?.id === id ? { ...cur, midTurn: rtn.midturn } : cur));
        const end = await waitPeerAnswer(machine, agent, rtn);
        if (end == null) {
            return;
        }
        setSent((cur) =>
            cur?.id !== id
                ? cur
                : end === "answered"
                  ? null
                  : { ...cur, waiting: false, note: sentEndNote(end, machine) }
        );
    };
    const loadOlder = () => void readPeerOlder(machine, agent.tabid);
    const placeId = `${machine}:${agent.tabid}`;
    const { away, noteScroll, toEnd } = usePeerScroll(
        scrollRef,
        placeId,
        shown,
        answer,
        convo,
        `${bubble?.text ?? ""}|${bubble?.note ?? ""}|${working ?? ""}`
    );
    // the prompt of the turn being read stays pinned to the top, as in Chat. `prompts` is each data-user-prompt bubble, in
    // document order: the bar counts and lists those read so far
    const columnRef = useRef<HTMLDivElement>(null);
    const messages = peerMessages(convo);
    const steps = peerStepLists(messages, agent.state);
    const labels = convo.map((m) => (m.role === "user" ? pinnedLabel(m.text) : null));
    const prompts = convo.flatMap((m, i) => (labels[i] != null ? [{ name: peerMsgKey(m), text: labels[i] }] : []));
    const pinned = usePinnedPrompt(columnRef, "always", prompts[0]?.name);
    // the messages pinned here (chatpinsstore.ts): kept on this machine, under the agent's page
    const pinSession = peerPinSession(machine, agent.tabid);
    const { pins, pinCtl } = useChatPins(pinSession);
    const turnFrom = turn?.messages?.[0]?.ts;
    const pinJump = usePeerPinJump({ columnRef, scrollRef, machine, tab: agent.tabid, answer });
    const jump = () => {
        pinJump.drop();
        toEnd();
    };
    // false at the end already, and the key keeps its own job
    const jumpFromKey = useRef<() => boolean>(() => false);
    jumpFromKey.current = () => {
        if (away) {
            jump();
        }
        return away;
    };
    useEffect(() => registerChatJump(boxId, () => jumpFromKey.current()), [boxId]);

    return (
        <div
            ref={paneRef}
            data-peer-pane={`${machine}:${agent.tabid}`}
            className="flex min-h-0 min-w-0 flex-1 flex-col"
        >
            <div className="flex h-[40px] flex-none items-center gap-[10px] border-b border-border px-[18px]">
                <span className="flex w-[14px] flex-none justify-center">
                    {asleep ? (
                        <SleepGlyph id={agent.tabid} runtime={agent.harness} />
                    ) : (
                        <RuntimeGlyph runtime={agent.harness} state={agent.state as ShownState} />
                    )}
                </span>
                <span title={name} className="min-w-0 truncate text-[14px] font-semibold text-primary">
                    {name}
                </span>
                <span className="min-w-0 shrink-[2] truncate text-[12px] text-muted">
                    {machine} · {offline ? "offline" : peerStateWord(agent.state)}
                </span>
                <span className="flex-1" />
                {canReread ? (
                    <button
                        type="button"
                        data-peer-reread
                        disabled={answer?.reading === true}
                        onClick={() => void readPeerAnswer(machine, agent, true)}
                        title="Read its last answer again"
                        className="flex h-[26px] flex-none cursor-pointer items-center gap-[6px] rounded-[6px] border border-edge-mid bg-surface-raised px-[10px] text-[12px] text-muted outline-none hover:border-edge-strong hover:bg-surface-hover focus-visible:ring-1 focus-visible:ring-accent disabled:cursor-default disabled:opacity-60"
                    >
                        <RotateCw size={12} strokeWidth={1.8} aria-hidden />
                        Read again
                    </button>
                ) : null}
            </div>

            <div
                ref={scrollRef}
                data-peer-scroll
                onWheel={pinJump.drop}
                onScroll={(e) => {
                    keepPeerPlace(e.currentTarget, placeId);
                    noteScroll();
                    if (
                        answer?.messages != null &&
                        peerWantsOlder(
                            e.currentTarget.scrollTop,
                            answer.before,
                            answer.older || answer.reading,
                            answer.olderErr !== ""
                        )
                    ) {
                        loadOlder();
                    }
                }}
                className="min-h-0 flex-1 overflow-y-auto px-[22px] [overflow-anchor:none]"
            >
                <div ref={columnRef} className="mx-auto flex w-full max-w-read flex-col gap-[14px] pt-[24px] pb-4">
                    {/* -mb cancels the gap the zero-height sticky row would add to the column */}
                    <PinnedPromptBar
                        rootRef={columnRef}
                        index={pinned}
                        name={prompts[pinned]?.name}
                        text={prompts[pinned]?.text}
                        prompts={prompts.map((p) => p.text)}
                        aside={
                            pins.length > 0
                                ? (corners) => (
                                      <ChatPinList
                                          pins={pins}
                                          onPick={(uuid) => pinJump.go(pins.find((p) => p.uuid === uuid))}
                                          onUnpin={(uuid) => removeChatPin(pinSession, uuid)}
                                          className={corners}
                                      />
                                  )
                                : undefined
                        }
                        bg="bg-background"
                        className="-mb-[14px]"
                    />
                    {reading && !(answer?.answer ?? "") && convo.length === 0 ? (
                        <div className="flex flex-col gap-[10px]">
                            <div role="status" className="text-[12px] text-muted">
                                Reading from {machine}…
                            </div>
                            <div className="h-[10px] w-[86%] rounded-[4px] bg-surface-raised" />
                            <div className="h-[10px] w-[72%] rounded-[4px] bg-surface-raised" />
                            <div className="h-[10px] w-[64%] rounded-[4px] bg-surface-raised" />
                        </div>
                    ) : (
                        <>
                            <div className="flex items-center gap-[8px] text-[12px] text-muted">
                                <span>Last answer</span>
                                {answer?.answerTs ? (
                                    <>
                                        <span aria-hidden className="text-ink-faint">
                                            ·
                                        </span>
                                        <span className="tabular-nums">{formatAgo(Date.now() - answer.answerTs)}</span>
                                    </>
                                ) : null}
                                <span aria-hidden className="text-ink-faint">
                                    ·
                                </span>
                                <span className="font-mono text-[11px] text-ink-faint">{agent.tabid.slice(0, 8)}</span>
                            </div>
                            <motion.div
                                data-peer-answer
                                initial={{ opacity: 0 }}
                                animate={{
                                    opacity: 1,
                                    transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid },
                                }}
                            >
                                <PeerMessagesHost machine={machine} agent={agent} steps={steps} pins={pinCtl}>
                                    {convo.length > 0 ? (
                                        <div className="flex flex-col gap-4">
                                            {answer?.messages != null ? (
                                                <OlderRow answer={answer} onLoad={loadOlder} />
                                            ) : null}
                                            {messages.map((message, i) => {
                                                const m = message.msg;
                                                const pin = peerPinSource(m, turnFrom);
                                                if (m.role === "task") {
                                                    return (
                                                        <div
                                                            key={message.key}
                                                            data-peer-msg="task"
                                                            data-peer-msg-key={peerMsgKey(m)}
                                                        >
                                                            <TaskNotificationRow summary={m.text} status={m.status} />
                                                        </div>
                                                    );
                                                }
                                                return m.role === "user" ? (
                                                    <div
                                                        key={message.key}
                                                        data-peer-msg="user"
                                                        data-user-prompt={labels[i] != null ? "" : undefined}
                                                        data-peer-msg-key={peerMsgKey(m)}
                                                        className="flex max-w-[75%] flex-col items-end self-end"
                                                    >
                                                        <PeerPrompt
                                                            text={m.text}
                                                            machine={machine}
                                                            uuid={pin?.uuid}
                                                            at={pin?.at}
                                                        />
                                                    </div>
                                                ) : (
                                                    <div
                                                        key={message.key}
                                                        data-peer-msg="assistant"
                                                        data-peer-msg-key={peerMsgKey(m)}
                                                    >
                                                        <PeerReply message={message} pin={pin} />
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : (answer?.answer ?? "") !== "" ? (
                                        <PeerProse text={answer?.answer ?? ""} />
                                    ) : knowsAnswer ? (
                                        <div className="text-[13px] text-muted">It has not answered yet.</div>
                                    ) : null}
                                </PeerMessagesHost>
                            </motion.div>
                        </>
                    )}
                    <AnimatePresence initial={false}>
                        {failed || offline ? (
                            <motion.div key="alert" {...alertMotion}>
                                <div
                                    role="alert"
                                    data-peer-alert
                                    className="flex flex-col gap-[8px] rounded-[8px] bg-errorbg px-[12px] py-[10px] text-[12px] leading-[1.5] text-primary"
                                >
                                    <span>
                                        {offline
                                            ? `${machine} stopped answering. Its turn may still be running there.`
                                            : peerReadFailure(machine, answer?.err ?? "", live)}
                                    </span>
                                </div>
                            </motion.div>
                        ) : null}
                    </AnimatePresence>
                    {agent.ask != null && !offline ? (
                        <PeerAsk key={agent.ask.askid} machine={machine} agent={agent} ask={agent.ask} />
                    ) : agent.perm != null && !offline ? (
                        <PeerPermission key={agent.perm.id} machine={machine} agent={agent} perm={agent.perm} />
                    ) : agent.state === "asking" && !offline ? (
                        <div data-peer-ask="terminal" className="text-[12px] text-warning">
                            It waits on you in its terminal on {machine}.
                        </div>
                    ) : null}
                    {bubble != null ? (
                        <motion.div
                            key={bubble.id}
                            {...sentMotion}
                            data-peer-sent
                            className="flex max-w-[75%] origin-bottom-right flex-col items-end gap-[6px] self-end"
                        >
                            <div className={cn("max-w-full", bubble.midTurn && "opacity-55")}>
                                <PeerPrompt text={bubble.text} machine={machine} />
                            </div>
                            {bubble.note !== "" ? (
                                <div role="status" data-peer-sent-note className="text-[11px] text-muted">
                                    {bubble.note}
                                </div>
                            ) : null}
                        </motion.div>
                    ) : null}
                    {working != null ? (
                        <div
                            role="status"
                            data-peer-working
                            title={(turn != null ? peerDoing(turn) : null) ?? undefined}
                            className="flex items-center gap-2 self-start text-[12px] text-muted"
                        >
                            <WorkingGlyph />
                            <span className="volt-text flex min-w-0">
                                <span className="min-w-0 truncate shimmer-jarvis">{working}</span>
                            </span>
                        </div>
                    ) : null}
                    <div className="mt-[8px] flex items-center gap-[6px] text-[11px] text-ink-faint">
                        <Monitor size={12} strokeWidth={1.8} aria-hidden className="flex-none" />
                        <span>
                            Runs on {machine}: its terminal stays there. This page shows its last messages and sends it
                            prompts.
                        </span>
                    </div>
                </div>
            </div>

            <div className="flex-none px-[20px] pb-[18px]">
                <div className="relative mx-auto w-full max-w-read">
                    <JumpToEnd show={away} onJump={jump} />
                    <AnimatePresence initial={false}>
                        {sendErr !== "" ? (
                            <motion.div key="send-err" {...errMotion}>
                                <div
                                    role="alert"
                                    data-peer-send-err
                                    className="px-[14px] pb-[6px] text-[12px] text-error"
                                >
                                    {sendErr}
                                </div>
                            </motion.div>
                        ) : null}
                    </AnimatePresence>
                    <div
                        className={cn(
                            "relative flex flex-col gap-[8px] rounded-[22px] border p-[8px] shadow-popover-soft transition-colors duration-[140ms]",
                            offline ? "border-border bg-surface" : "border-edge-mid bg-surface-raised"
                        )}
                    >
                        {att.attachments.length > 0 ? (
                            <div data-peer-attachments className="px-[6px] pt-[2px]">
                                <AttachmentTray items={att.attachments} onRemove={att.remove} onRetry={att.retry} />
                            </div>
                        ) : null}
                        <div className="flex items-end gap-[8px]">
                            <div className="flex h-[30px] flex-none items-center">
                                <AttachButton onClick={() => void attach()} disabled={offline} />
                            </div>
                            <label htmlFor="peer-send-box" className="sr-only">
                                Prompt for {name} on {machine}
                            </label>
                            <textarea
                                id="peer-send-box"
                                ref={boxRef}
                                data-peer-send-box={boxId}
                                rows={1}
                                value={draft}
                                disabled={offline}
                                onChange={(e) => setDraft(e.target.value)}
                                onPaste={att.onPaste}
                                onKeyDown={(e) => {
                                    if (e.nativeEvent.isComposing) {
                                        return;
                                    }
                                    if (e.key === "Enter" && !e.shiftKey) {
                                        e.preventDefault();
                                        void send();
                                    } else if (e.key === "Escape") {
                                        // while the agent works Esc stops its turn, as in Chat's box; else the box lets
                                        // go of the keys
                                        e.preventDefault();
                                        if (canStop) {
                                            void stopPeer(machine, agent);
                                        } else {
                                            e.currentTarget.blur();
                                        }
                                    }
                                }}
                                placeholder={
                                    offline
                                        ? `Cannot send while ${machine} is offline`
                                        : `Send to ${name} on ${machine}`
                                }
                                className="spot-ink max-h-[160px] min-h-[30px] min-w-0 flex-1 resize-none bg-transparent py-[5px] text-[14px] leading-[20px] text-primary outline-none placeholder:text-ink-faint [field-sizing:content] disabled:cursor-default"
                            />
                            {showStop ? (
                                <button
                                    key="stop"
                                    type="button"
                                    data-peer-stop
                                    onClick={() => void stopPeer(machine, agent)}
                                    aria-label={`Stop ${name} on ${machine}`}
                                    title={`Stop the agent (${formatChordString("Escape")})`}
                                    className="flex h-[30px] w-[30px] flex-none cursor-pointer items-center justify-center rounded-full outline-none hover:bg-surface-hover focus-visible:ring-1 focus-visible:ring-accent"
                                >
                                    <span aria-hidden className="size-[12px] rounded-[3px] bg-primary" />
                                </button>
                            ) : (
                                <button
                                    key="send"
                                    type="button"
                                    data-peer-send
                                    disabled={!canSend}
                                    onClick={() => void send()}
                                    aria-label={`Send to ${name} on ${machine}`}
                                    title={blocker ?? `Send (${formatChordString("Enter")})`}
                                    className={cn(
                                        "flex h-[30px] w-[30px] flex-none items-center justify-center rounded-full outline-none focus-visible:ring-1 focus-visible:ring-accent",
                                        canSend
                                            ? "cursor-pointer bg-accent text-background hover:bg-accenthover"
                                            : "cursor-default bg-surface-hover text-ink-faint"
                                    )}
                                >
                                    <ArrowUp size={14} strokeWidth={2} aria-hidden />
                                </button>
                            )}
                        </div>
                        {/* over the box while files are dragged on the page; what the box holds stays as it is */}
                        <div
                            data-peer-drop={dragging ? "on" : "off"}
                            aria-hidden={dragging ? undefined : true}
                            className={cn(
                                "pointer-events-none absolute inset-0 flex items-center justify-center rounded-[21px] border-[1.5px] border-dashed border-edge-strong bg-surface-raised px-4 text-center text-[13px] text-primary opacity-0 transition-opacity motion-reduce:transition-none",
                                dragging && "opacity-100"
                            )}
                        >
                            Drop files to copy them to {machine}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

/** Chat's jump to latest (chatpane.tsx), where it stands there: a ↓ centred just above the box while the person reads
 *  above the end, its key beside it unless the key is itself an arrow. */
function JumpToEnd({ show, onJump }: { show: boolean; onJump: () => void }) {
    const keys = formatChordString(CHAT_JUMP_KEYS);
    const arrow = keys.includes("↓");
    return (
        <div className="absolute bottom-full left-1/2 z-10 mb-4 -translate-x-1/2">
            <AnimatePresence initial={false}>
                {show ? (
                    <motion.button
                        key="jump"
                        type="button"
                        data-peer-jump
                        variants={springPop}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        style={{ transformOrigin: "bottom" }}
                        onClick={onJump}
                        title={`Jump to latest (${keys})`}
                        aria-label="Jump to latest"
                        className={cn(
                            "group flex h-[32px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-edge-strong bg-surface-raised text-secondary shadow-popover-sm hover:border-accent hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                            arrow ? "w-[32px]" : "pl-[9px] pr-3"
                        )}
                    >
                        <ArrowDown size={14} strokeWidth={2} aria-hidden />
                        {arrow ? null : (
                            <kbd className="font-sans text-[10.5px] text-muted group-hover:text-secondary">{keys}</kbd>
                        )}
                    </motion.button>
                ) : null}
            </AnimatePresence>
        </div>
    );
}

/** The way to a pinned message from the list on the band: the page reads back until it holds the message, then brings it
 *  under the band. `drop` lets go of one still being read for, once the reader scrolls themselves. Its effect stands after
 *  usePeerScroll's, which holds the page still as older messages go in front. */
function usePeerPinJump({
    columnRef,
    scrollRef,
    machine,
    tab,
    answer,
}: {
    columnRef: React.RefObject<HTMLDivElement | null>;
    scrollRef: React.RefObject<HTMLDivElement | null>;
    machine: string;
    tab: string;
    answer: PeerAnswerState | null;
}): { go: (pin: ChatPin | undefined) => void; drop: () => void } {
    const reduceMotion = useReducedMotion();
    const wanted = useRef<{ pin: ChatPin; tried: boolean } | null>(null);
    const [seq, setSeq] = useState(0);
    const go = useCallback((pin: ChatPin | undefined) => {
        wanted.current = pin != null ? { pin, tried: false } : null;
        setSeq((n) => n + 1);
    }, []);
    const drop = useCallback(() => {
        wanted.current = null;
    }, []);
    useEffect(() => () => clearQuoteSource(), []);
    useLayoutEffect(() => {
        const want = wanted.current;
        const column = columnRef.current;
        const scroller = scrollRef.current;
        if (want == null || column == null || scroller == null) {
            return;
        }
        const { pin } = want;
        const el = column.querySelector<HTMLElement>(`[data-peer-msg-key="${CSS.escape(pin.uuid)}"]`);
        if (el != null) {
            wanted.current = null;
            // near the oldest message the scroll itself reads the ones before it, which go in front under a glide
            const top = scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
            const readsOlder = (answer?.before ?? 0) > 0 && top < PEER_OLDER_EDGE_PX + scroller.clientHeight;
            scrollToPinned(column, scroller, el, {
                reply: pin.who === "agent",
                smooth: !reduceMotion && !readsOlder,
            });
            return;
        }
        const step = peerPinStep(answer, pin.at ?? 0, want.tried);
        if (step === "wait") {
            return; // runs again when the read lands
        }
        if (step === "older") {
            want.tried = true;
            void readPeerOlder(machine, tab);
            return;
        }
        wanted.current = null;
        if (step === "gone") {
            sayPinGone();
        } else {
            pushToast({ title: "Could not read earlier messages", message: answer?.olderErr ?? "", level: "error" });
        }
    }, [seq, answer, machine, tab, reduceMotion]);
    return { go, drop };
}

// how far from the end still counts as reading the newest message
const NEAR_END_PX = 160;

const fromEnd = (el: HTMLElement) => el.scrollHeight - el.scrollTop - el.clientHeight;

function messageBoxes(el: HTMLElement): MessageBox[] {
    const top = el.getBoundingClientRect().top;
    return [...el.querySelectorAll<HTMLElement>("[data-peer-msg-key]")].map((m) => {
        const r = m.getBoundingClientRect();
        return { key: m.dataset.peerMsgKey, top: r.top - top, bottom: r.bottom - top };
    });
}

/** Keeps where the reader is on the page (peerscrollplace.ts). */
function keepPeerPlace(el: HTMLElement, id: string): void {
    // a hidden scroller has no height and reads as the top: not the reader's place
    if (el.clientHeight > 0) {
        savePeerPlace(id, peerPlaceAt(messageBoxes(el), el));
    }
}

// back to where the person left the page, or to its end when they left it there or what they read is gone
function toPeerPlace(el: HTMLElement, id: string): void {
    const place = savedPeerPlace(id);
    const top = place == null ? null : peerPlaceTop(place, messageBoxes(el), el.scrollTop);
    el.scrollTop = top ?? el.scrollHeight;
}

/** The page's scroll: it opens where the person left it, else at the end of the conversation, and follows the newest
 *  message while they are at the end; what they are reading stays in place when messages come after it or go in front.
 *  `tail` is what stands under the messages (a prompt just sent, the working line), followed as they are. `away`: the
 *  person reads above the end; toEnd takes them back to it, following what is said on the way. */
function usePeerScroll(
    ref: React.RefObject<HTMLDivElement | null>,
    id: string,
    shown: boolean,
    answer: PeerAnswerState | null,
    convo: readonly SessionPeekMessage[],
    tail: string
): { away: boolean; noteScroll: () => void; toEnd: () => void } {
    const reduceMotion = useReducedMotion();
    const [away, setAway] = useState(false);
    const arriving = useRef(false); // toEnd's glide reads as far from the end until it lands
    const lastTop = useRef(0);
    const noteScroll = () => {
        const el = ref.current;
        // a hidden scroller has no height: nothing of it is read
        if (el == null || el.clientHeight === 0) {
            return;
        }
        const near = fromEnd(el) < NEAR_END_PX;
        if (near || el.scrollTop < lastTop.current) {
            arriving.current = false; // it landed, or the person scrolled up out of it
        }
        lastTop.current = el.scrollTop;
        setAway(!near && !arriving.current);
    };
    const toEnd = () => {
        const el = ref.current;
        if (el == null) {
            return;
        }
        arriving.current = true;
        lastTop.current = el.scrollTop;
        setAway(false);
        el.scrollTo({ top: el.scrollHeight, behavior: reduceMotion ? "auto" : "smooth" });
    };
    const prev = useRef<{ end: string; first: string; oldest: number; height: number } | null>(null);
    // the newest message and the oldest: a new newest is a fresh read, a new oldest with the same newest is an older page
    // (its length too: a reply being written grows)
    const end = `${answer?.answerTs ?? 0}:${answer?.messages == null ? "-" : "m"}:${convo.at(-1)?.ts ?? 0}:${convo.length}:${convo.at(-1)?.text.length ?? 0}:${tail}`;
    const oldest = convo[0]?.ts ?? 0;
    const first = convo.length > 0 ? `${oldest}:${convo.length}` : "";
    useLayoutEffect(() => {
        const el = ref.current;
        // laid out again when the surface comes back
        if (el == null || !shown) {
            prev.current = null;
            return;
        }
        const was = prev.current;
        if (was == null || was.first === "") {
            toPeerPlace(el, id);
        } else if (was.end !== end) {
            if (arriving.current || was.height - el.scrollTop - el.clientHeight < NEAR_END_PX) {
                el.scrollTop = el.scrollHeight;
            } else if (was.oldest !== oldest) {
                // more was said than one read holds, so the messages were replaced
                toPeerPlace(el, id);
            }
        } else if (was.first !== first) {
            el.scrollTop += el.scrollHeight - was.height;
        }
        prev.current = { end, first, oldest, height: el.scrollHeight };
        noteScroll();
    }, [ref, id, shown, end, first, oldest]);
    return { away, noteScroll, toEnd };
}

/** The row above the oldest message shown: the way to the messages before it (scrolling up to it reads them too), the
 *  read on its way, why it failed, or the start of the conversation. One height in every state, so nothing under it
 *  moves when it changes. */
function OlderRow({ answer, onLoad }: { answer: PeerAnswerState; onLoad: () => void }) {
    const row = "flex h-[26px] items-center justify-center gap-[6px] text-[12px]";
    if (answer.older) {
        return (
            <div role="status" data-peer-older="reading" className={cn(row, "text-muted")}>
                <Loader2 size={12} strokeWidth={1.8} aria-hidden className="animate-spin motion-reduce:animate-none" />
                Reading earlier messages…
            </div>
        );
    }
    if (answer.olderErr !== "") {
        return (
            <div role="alert" data-peer-older="failed" className={cn(row, "text-error")}>
                <span className="min-w-0 truncate" title={answer.olderErr}>
                    Could not read earlier messages: {answer.olderErr}
                </span>
                <button
                    type="button"
                    onClick={onLoad}
                    className="flex-none cursor-pointer rounded-[4px] px-[4px] text-muted underline outline-none hover:text-primary focus-visible:ring-1 focus-visible:ring-accent"
                >
                    Try again
                </button>
            </div>
        );
    }
    if (answer.before > 0) {
        return (
            <div className={row}>
                <button
                    type="button"
                    data-peer-older="more"
                    onClick={onLoad}
                    className="flex h-[26px] cursor-pointer items-center gap-[6px] rounded-[6px] px-[10px] text-muted outline-none hover:bg-surface-hover hover:text-primary focus-visible:ring-1 focus-visible:ring-accent"
                >
                    <ChevronUp size={12} strokeWidth={1.8} aria-hidden />
                    Earlier messages
                </button>
            </div>
        );
    }
    return (
        <div data-peer-older="start" className={cn(row, "text-ink-faint")}>
            Start of the conversation
        </div>
    );
}
