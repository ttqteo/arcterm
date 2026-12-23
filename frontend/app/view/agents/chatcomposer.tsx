// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The message box of the chat view (a Claude agent's cell in Chat, and its sleeping overlay), as
// chat-compact-composer/Main.dc.html draws it (spec 2026-11-17-chat-calm-turn-design.md section 6): the floating box
// (chatpane.tsx lays it over the conversation) is one row 44px high, the round `+` menu (chatplusmenu.tsx: add files, a
// folder, a slash command, MCP servers, plugins) at its left, the text in the middle, Send (Stop while the agent works) at
// its right. Several lines of text, an attachment or bash mode grow it (composerLayout): the text and the attachments take
// the top and `+` and Send/Stop sit in a row at the bottom; the editor is never remounted between the two, only placed
// (flex-wrap and order). Outside the box: the line of chips above it (the running agent's actions, a finished turn's
// suggested replies, chatsuggest.ts), and under it, right-aligned plain text, the model and effort and
// the context ring (chatfooter.tsx), with the asleep words at that line's left. The parts fold in place when the agent
// sleeps or wakes. The box is one object that changes shape by state (chatboxstate.ts: idle, running, drop, suggest, bash,
// asleep): its root is `data-chat-box` carrying `data-chat-box-state` and `data-chat-box-layout` (row or grown), its
// height springs to its content's measured height, a running agent puts Stop where Send was (Send comes back in its place
// once there is a message to send; Esc still stops), a drag of files turns the box into a dashed drop zone. The wrapper around the chips, the
// box and the line under it carries `data-agent-chat-composer` (and the sleeping overlay's `data-sleeping-composer`).
// What it sends and how a sleeping agent is woken is
// useAgentSend's (agentcomposer.tsx), the same path as the compact composer; this adds attachments
// (composerattachments.ts: a pasted or dropped image is kept and goes as the "Attached images:" block your bubble draws
// as a picture; Ctrl+U, Cmd+U on a Mac, opens the file dialog), the `/` command menu (slashmenu.tsx) and the `@` file
// picker (filemention.tsx), Stop, and the look. The attachments' ways in, the two menus and the text-and-caret plumbing
// are the core it shares with the New dialog's Task box (promptbox.ts). A text that starts with `!` is a bash command (chatmodel.ts `bashMode`): the
// box draws it in a shell well under a "Bash" caption, with the newest `!` command of Claude Code's history that starts so
// as grey ghost text, which → or Tab takes (chatbash.ts has the rules, chatbashstore.ts the history); with no ghost text
// Tab completes the word under the caret (commands, `$variables`, files) in a list over the box (bashcomplete.tsx). Callers key it by agent id:
// its text and its attachments are local to the box.
//
// The text is a small Lexical editor (chateditor.tsx) that draws a file you @-mentioned as a pill, but the plain text
// stays the source of truth: `text` is the message as the agent receives it, and everything here (the menus, recall, the
// insert registry, the send) works on that string and offsets in it, through the editor's handle (`editorRef`), which
// answers like the part of a textarea they use.
//
// While the agent has background work running (shells, Monitors, background subagents), a line at the box's top names it
// and unfolds into the list (chatbgline.tsx).

import { pushToast } from "@/app/cockpit/notificationstore";
import { microFade, MOTION, springReveal, turnTransition } from "@/app/element/motiontokens";
import { getApi } from "@/app/store/global";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { focusTerm } from "@/app/view/term/termpaste";
import { isMacOS } from "@/util/platformutil";
import { cn, fireAndForget, stringToBase64 } from "@/util/util";
import { atom, useAtomValue, type Atom } from "jotai";
import {
    ArrowRight,
    ArrowUpFromLine,
    Check,
    CircleCheck,
    CornerDownLeft,
    Diamond,
    FileDiff,
    GitCommitHorizontal,
    Hammer,
    Moon,
    Scale,
    Search,
    Terminal,
    X,
    type LucideIcon,
} from "lucide-react";
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { canSendComposer, canStop, useAgentSend } from "./agentcomposer";
import type { AgentsViewModel } from "./agents";
import { sleepingLine, wakeAgent, wakeErrorToast } from "./agentsleep";
import { submitToAgent } from "./agentsubmit";
import type { AgentEntry, AgentVM } from "./agentsviewmodel";
import { answerAgentAsk } from "./askanswer";
import { AttachmentTray } from "./attachmenttray";
import { useBashComplete } from "./bashcomplete";
import { bashGhost } from "./chatbash";
import { noteBashRun, useBashHistory } from "./chatbashstore";
import { ChatBgLine } from "./chatbgline";
import { ChatBoardChip, setBoardPicked, useChatBoard } from "./chatboardchip";
import { boxLayout, boxState, boxTabPlaceholder, type BoxState, type HintPart } from "./chatboxstate";
import { bubbleOpenAtom } from "./chatbubblestore";
import { ContextNudgeLine } from "./chatcontextnudgeline";
import { ChatEditor, type KeyLike } from "./chateditor";
import { ChatFooter, Fold, usePartMotion } from "./chatfooter";
import { boxAnswersAsk } from "./chathandoff";
import { SWITCH_NOTE } from "./chatinitiative";
import {
    dropSwitchLine,
    holdSwitchLine,
    putBackResultLines,
    takeResultLines,
    usePendingSwitch,
    useSwitchLineHeld,
} from "./chatinitiativestore";
import { insertAt, registerChatBox, registerChatInsert } from "./chatinsert";
import { judgePauseOf, sendEndsRound } from "./chatjudgepause";
import { answersInChat, localCommand, type LocalRoute } from "./chatlocal";
import { clearLocalCards } from "./chatlocalstore";
import { noteLostBash } from "./chatlostbashstore";
import { bashMode } from "./chatmodel";
import { setChatMode } from "./chatmodestore";
import { PasteChips } from "./chatpastechips";
import { expandPastes, joinPastes, splitPastes, unfoldPaste, withoutPaste, withPaste } from "./chatpastes";
import {
    btwQuestion,
    holdLine,
    isSendNowKey,
    pendingKind,
    pendingStill,
    pendsAsBubble,
    permissionHolds,
    recall,
    releasesHeld,
    sendHold,
    WAKE_SETTLE_MS,
    wakeHoldLine,
    type SendFailure,
} from "./chatpending";
import {
    addPending,
    deliveredPending,
    dropPending,
    dropPendingIds,
    getPending,
    noteSent,
    sentHistory,
    setHeldSend,
    useHeldSend,
} from "./chatpendingstore";
import { ChatPlusMenu } from "./chatplusmenu";
import { asleepCommand, runBlocks, runsAsleep, type SleepRun } from "./chatsleepbash";
import { putBackSleepRuns, runWhileAsleep, takeSleepRuns } from "./chatsleepbashstore";
import {
    chipEditable,
    chipGhost,
    chipIcon,
    chipMatch,
    chipPickLogLine,
    drawnChips,
    fitChips,
    lastReply,
    pickedChip,
    pickedHint,
    quickChip,
    rowHold,
    runningActions,
    stepPick,
    suggestTake,
    tabWalk,
    withChipText,
    type ChatChip,
    type ChipIcon,
    type ChipRowKind,
    type RunningActions,
} from "./chatsuggest";
import { cancelDropsBubble, mergeTaken, takeBackPlan, takenBackOf, takenCaret } from "./chattakeback";
import { noteTakenBack, takeBack } from "./chattakebackstore";
import { CommandKindProvider } from "./commandbadge";
import { attachmentBlocker, useComposerAttachments } from "./composerattachments";
import { fallAsleepLabel } from "./fallasleepstore";
import { chatFilesRoot, recentMentionPaths } from "./launchermention";
import { MentionRoots } from "./mentionlabel";
import { usePairOf } from "./pairstore";
import { permissionBoxKey } from "./permissionmodel";
import { permissionCardKey, usePermission } from "./permissionstore";
import { projectsAtom } from "./projectsstore";
import { useDropArea, usePromptBox } from "./promptbox";
import { useScreenDialogUp } from "./screendialogstore";
import { showSideChat } from "./sidechatstore";
import { liveSkillVerdict, opensTui } from "./slashcommands";
import { bumpAgentInTree } from "./treeviewstore";
import { failureOfSleep, useWakeFailure } from "./wakingstore";

// one line of the editor (14px at line-height 1.9): the one-row box's text; grows as the text wraps, then scrolls
const ChatMinH = 27;
const ChatMaxH = 200;

const NO_BLOCK: Atom<Block | undefined> = atom(undefined as Block | undefined);
const NO_CHIPS: ChatChip[] = [];
const NO_ACTS: RunningActions = { diff: false, terminal: false, terminalAt: null };

// how long after an Esc that stopped a turn another Esc is swallowed, while the agent's state catches up
const INTERRUPT_SETTLE_MS = 1_500;

// the box's content height while it is a drop zone: the board's dashed zone is 120px high in an 8px margin
const DropMinH = 136;

/** The box, with the line that waits over it after the Initiative tab moved the agent to another chunk. The line is not
 *  in the box: the box's height is its content's, and this line is no part of what the box holds. */
export function ChatComposer(props: Parameters<typeof ComposerBox>[0]) {
    return (
        <>
            <SwitchLine agent={props.agent} />
            <ContextNudgeLine agent={props.agent} />
            <ComposerBox {...props} />
        </>
    );
}

// The switched line (chatinitiativestore.ts) goes in front of the next plain message, which is the person's next send, so
// it shows over the box until then; ✕ drops it and leaves the switch in place. A wake send leaves the waiting lines for the
// next message (takeResultLines in ComposerBox), so an asleep box says nothing yet. A `go on with:` click switches the chunk
// and sends the chip's text at once, so its line is held back (holdSwitchLine) and never draws on that path.
function SwitchLine({ agent }: { agent: AgentVM }) {
    const switched = usePendingSwitch(agent.id);
    const held = useSwitchLineHeld(agent.id);
    const part = usePartMotion(springReveal);
    return (
        <AnimatePresence initial={false}>
            {switched != null && !held && agent.sleeping == null ? (
                <motion.div key="switch" {...part} className="overflow-hidden">
                    <div
                        data-chat-switch-line=""
                        role="status"
                        // a frame on the surface, as the goal strip has: the line floats over the conversation, which
                        // scrolls under the dock, and with no ground of its own the turns below drew through its text
                        className="mb-1.5 flex items-center gap-2 rounded-[10px] border border-edge-mid bg-surface py-[5px] pl-3 pr-1.5 text-[12px] text-muted"
                    >
                        <Diamond size={12} strokeWidth={1.8} aria-hidden className="flex-none" />
                        <span className="min-w-0 truncate">
                            Switched to chunk {switched.n} {switched.label}. The agent is told with your next message.
                        </span>
                        <button
                            type="button"
                            data-chat-switch-drop=""
                            aria-label="Drop the switch line"
                            title="Drop it: the agent is not told of the switch"
                            onClick={() => dropSwitchLine(agent.id)}
                            className="flex size-[20px] flex-none cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent p-0 text-ink-mid hover:text-primary"
                        >
                            <X size={12} strokeWidth={1.8} aria-hidden />
                        </button>
                    </div>
                </motion.div>
            ) : null}
        </AnimatePresence>
    );
}

function ComposerBox({
    model,
    agent,
    placeholder,
    dataAttrs,
    entries,
    onSent,
    onBoxState,
    onShowDiff,
    chips,
    judgeReason,
    onMarkDone,
    onClose,
    onGoOn,
    onLocal,
    onSendNow,
    questionWaits,
}: {
    model: AgentsViewModel;
    agent: AgentVM;
    placeholder: string;
    /** the conversation as drawn: a send is shown as a pending bubble until the transcript holds it, a wake send's (to a
     *  sleeping agent) with Waking… under it until the wake delivers it. Left out, no bubble stands in for a send. */
    entries?: AgentEntry[];
    /** called as soon as a message is taken (a wake send too), before its pending bubble is added, with the text that
     *  went to the agent (a bare panel command Chat answers itself, and a command the + menu types, pass theirs): the chat
     *  scrolls to the end, so the bubble lands in view even when the reader had scrolled up */
    onSent?: (text: string) => void;
    /** the box's state (chatboxstate.ts) whenever it changes, and once as the box mounts: the pane words the empty box's
     *  placeholder from it */
    onBoxState?: (state: BoxState) => void;
    /** the running agent's "Show the diff" chip; left out, the chip is not drawn */
    onShowDiff?: () => void;
    /** the replies suggested once the turn ended (chatsuggest.ts chatChips), drawn as chips, typing or not; a
     *  click sends one (asking first over typed text). Left out, none. */
    chips?: ChatChip[];
    /** why the judge picked the chip it marked (chatjudge.ts judgeReason): the box's line says it when Tab lands on that
     *  chip. Left out, or null, the line says only what Enter sends. */
    judgeReason?: string | null;
    /** a chunk's done chip: ticks it on the agent's initiative. Left out, that chip is not drawn. */
    onMarkDone?: (chunk: string) => void;
    /** the close chip (chatsuggest.ts closeChip): closes the agent as the header's ✓ Close does, asking as it does. Left
     *  out, that chip is not drawn. */
    onClose?: () => void;
    /** a "go on with: <chunk>" chip: moves the agent to the chunk, then sends the chip's text (the caller does both, so a
     *  switch that fails sends nothing). Left out, that chip is sent as typed. */
    onGoOn?: (chunk: string, text: string) => void;
    /** a bare /usage, /tasks, /diff… typed in the box (chatlocal.ts): Chat answers it instead of sending it. Left out,
     *  every command is sent. */
    onLocal?: (route: LocalRoute) => void;
    /** a queued message's Send now, while one shows: Ctrl+Enter (Cmd+Enter on a Mac) in an empty box presses it. A box
     *  with text sends it as Enter does: the chord could reach the terminal before the text was typed in */
    onSendNow?: () => void;
    /** a brainstorm question's card waits on an answer (chatbrainstormwire.ts boxPlaceholderOverride): what is typed is that
     *  answer, which the card pairs with the transcript by exact text, so no initiative result line goes in front of it */
    questionWaits?: boolean;
    /** extra data attributes on the box: the sleeping overlay keeps `data-sleeping-composer` there */
    dataAttrs?: Record<`data-${string}`, string>;
}) {
    const asleep = agent.sleeping != null;
    // the text and the chips are kept per agent outside the box, so switching to another agent or surface (which
    // unmounts it) and back finds what you were writing
    const att = useComposerAttachments({ keep: true, draftKey: agent.id });
    // flips the pane to the agent's terminal with the keyboard in it
    const showTerminal = () => {
        setChatMode(agent.id, "terminal");
        const blockId = agent.blockId;
        if (blockId != null) {
            requestAnimationFrame(() => focusTerm(blockId));
        }
    };
    // Asleep the attachments ride the wake's message as they ride any other: a pasted file is already on disk (wavesrv
    // wrote it), and the message reaches the agent once it is back, seconds later. The box lets go of the text and the
    // chips at the press, as an awake send does, and the message's pending bubble rises from the box and stands in with
    // Waking… under it until the transcript holds it. A wake that failed drops the bubble and puts the text
    // (useAgentSend) and the chips back. `wake` is the wake send in flight: its bubble and the paths of what rode along.
    const wake = useRef<{ pendingId: string | null; paths: string[]; runs: SleepRun[] } | null>(null);
    // the board in the agent's split, offered under the box; picked, it rides the next message as `board:<id>`
    const chatBoard = useChatBoard(agent.id);
    // drawn in its bubble's window over the board (ChatPaneBody's inBubble), not the Agent surface's own Chat
    const inBubble = useAtomValue(bubbleOpenAtom).has(agent.id);
    const {
        text: fullText,
        setText: setFullText,
        message,
        canSend,
        waking,
        fallingAsleep,
        send,
    } = useAgentSend(agent.blockId, agent, att.attachments, {
        onWoken: () => {
            const w = wake.current;
            wake.current = null;
            if (w?.pendingId != null) {
                deliveredPending(agent.id, w.pendingId);
            }
        },
        wakeClears: true,
        boardRef: chatBoard?.picked ? chatBoard.board.boardId : undefined,
        onWakeFailed: () => {
            const w = wake.current;
            wake.current = null;
            // its text comes back ahead of what was typed since: the person looks before it all goes
            setHeldSend(agent.id, false);
            if (w == null) {
                return;
            }
            if (w.pendingId != null) {
                dropPendingIds(agent.id, [w.pendingId]);
            }
            if (w.paths.length > 0) {
                att.addPaths(w.paths);
            }
            putBackSleepRuns(agent.id, w.runs);
        },
        keepDraft: true,
        // a /btw reads the conversation as drawn, and its side chat opens in the rail's Ask tab beside it
        entries,
        onBtwAsked: (chat) => showSideChat(agent.id, chat.blockid, chat.id),
    });
    // A long paste folds out of the text into a chip over the editor (chatpastes.ts): it stays in the draft after the
    // typed text, `text` is what the editor shows and edits, the rest of the box works on it, and `message` (what goes)
    // writes the pastes out. The outside box API (registerChatBox) reads and writes the whole draft. A Reply's quote is
    // `>` lines in the text where it was put (chatquote.ts withChatQuote), which the editor draws as a quote pill in place.
    const { body: text, pastes } = splitPastes(fullText);
    const setText = (t: string) => setFullText(joinPastes(t, pastes));
    // a Sleep under way (fallasleepstore): the box is shut until the agent sleeps, and says what is happening
    const dozing = fallingAsleep != null;
    // asleep with nothing to send, Send is Wake: it relaunches the agent with no message (the card over the terminal
    // that offered it gave its place to this box)
    const wakeOnly = asleep && !waking && message === "";
    const wakeBare = () =>
        fireAndForget(async () => {
            try {
                await wakeAgent(agent.id);
            } catch (e) {
                wakeErrorToast(agent.name, e);
            }
        });
    // `!` first: Claude Code runs the text as a bash command, so the box says so as its own box does (chatmodel.ts)
    const bash = bashMode(text);
    // the judge's ⏸ / ▶: pause the agent's pair while it relays, resume it once stopped (chatjudgepause.ts). The press
    // waits for the pair's answer and takes no second press meanwhile; the pair's update redraws the button
    const pairOfAgent = usePairOf(agent.id);
    const judgePause = judgePauseOf(pairOfAgent);
    const [judgePauseBusy, setJudgePauseBusy] = useState(false);
    const toggleJudgePause = () => {
        if (judgePause == null || judgePauseBusy) {
            return;
        }
        setJudgePauseBusy(true);
        const pausing = !judgePause.paused;
        RpcApi.PairPauseCommand(TabRpcClient, { pairid: judgePause.pairId, paused: pausing })
            .catch((e) =>
                // a refusal changes nothing on screen, so it says why
                pushToast({
                    title: pausing ? "Couldn't pause the judge" : "Couldn't resume the judge",
                    message: e instanceof Error ? e.message : String(e),
                    level: "error",
                })
            )
            .finally(() => setJudgePauseBusy(false));
    };
    const block = useAtomValue(
        agent.blockId ? WOS.getWaveObjectAtom<Block>(WOS.makeORef("block", agent.blockId)) : NO_BLOCK
    );
    const projects = useAtomValue(projectsAtom);
    // ↑ / ↓ walk what was sent from this box. `at` is the place in the history; `shown` the text recall put in the box,
    // so an edit (the text no longer equal to it) ends the recall.
    const recalled = useRef<{ at: number | null; shown: string }>({ at: null, shown: "" });
    // the whole message box: the frosted suggestion panels (the `/` and `@` lists) stand just above it as wide as it is,
    // and Tab's list in bash mode opens over it
    const boxRef = useRef<HTMLDivElement>(null);
    const cwd = block?.meta?.["cmd:cwd"];
    const filesRoot = chatFilesRoot(cwd, agent.project, projects);
    // the files this agent read or wrote lead the `@` list, newest first
    const recentFiles = useMemo(() => recentMentionPaths(entries, filesRoot), [entries, filesRoot]);
    // The core the New dialog's Task box shares (promptbox.ts): the editor's handle (`editorRef`), the text the box was
    // last given or said (every edit goes out through `onChange`, which skips a call that changes nothing: a click that
    // only moves the caret says the same text again), the caret an outside change asks for (setTextAt: the editor places
    // it as it draws the text, and a mention it ends stays text rather than a pill), the `/` menu, the `@` picker (files,
    // and the live agents, the project's runs and councils, the past conversations and the initiatives), the drop zone
    // and the file dialog.
    const promptBox = usePromptBox({
        text,
        setText,
        name: "chat",
        att,
        filesRoot,
        cwd,
        projectName: agent.project ?? "",
        projectPath: projects[agent.project ?? ""]?.path ?? "",
        selfId: agent.id,
        recent: recentFiles,
        look: "frosted",
        frame: boxRef,
        // a bash command has no @mentions: the picker is shut while the text starts with `!`
        mentionOff: bash,
        slash: {
            // a recalled "/compact" is a message to resend, not a command being typed, so the menu stays closed over it
            // until it is edited
            off: recalled.current.at != null && text === recalled.current.shown,
            blockId: agent.blockId,
            // the box answers /usage, /context… itself only when Chat takes local commands, and a pick of one runs it at
            // once: it goes through the one send path, as Enter on the typed command would
            inChat: onLocal != null ? answersInChat : undefined,
            onRun: (name) => {
                const typed = `/${name}`;
                if (typed === text) {
                    submitRef.current();
                    return;
                }
                submitNext.current = true;
                promptBox.setTextAt(typed);
            },
        },
    });
    // files dropped anywhere on the Chat pane attach to the box, not only over the box itself; the box draws the zone
    useDropArea(() => boxRef.current?.closest<HTMLElement>("[data-agent-chat]") ?? boxRef.current, promptBox.dropProps);
    const { editorRef, told, outsideCaret, setTextAt, slash, mention, attach, dragging } = promptBox;
    // the names the `/` menu knows: the box draws its leading `/name` of one as a command badge
    const commandNames = slash.commands;
    const isCommand = useMemo(() => {
        const names = new Set(commandNames.map((c) => c.name));
        return (name: string) => names.has(name);
    }, [commandNames]);
    // and which of them the list itself calls a built-in, so that badge is the accent colour, not a skill's purple
    const commandKind = useMemo(() => liveSkillVerdict(commandNames), [commandNames]);
    // Bash mode's ghost text (as Claude Code's TUI has it): the newest `!` command from its history that starts with what
    // is typed, shown after the caret at the end of the text. `saidCaret` is the caret the editor last said, with its text;
    // a text that came from outside (a recall, a pick, the ghost taken) has the caret where setTextAt put it, or at the end.
    const [saidCaret, setSaidCaret] = useState({ text, caret: text.length });
    const bashHistory = useBashHistory(cwd, bash);
    const caretNow =
        saidCaret.text === text
            ? saidCaret.caret
            : outsideCaret.current?.text === text
              ? outsideCaret.current.caret
              : text.length;
    // Tab completes the word under the caret in bash mode: one answer is put in the text, several open a list over the box
    const bashList = useBashComplete({ text, setText: setTextAt, cwd, inputRef: editorRef, boxRef, on: bash });
    // the ghost text steps aside while the Tab list is open, so → and Tab do not offer two things at once
    const ghost = bash && !bashList.shown ? bashGhost(bashHistory, text, caretNow) : "";
    // An Alt-drop's @mention lands here (chatinsert.ts): at the caret, through the text state, which the editor draws
    // from; the caret is put after it once the new text is drawn.
    const latest = useRef({ text, setText: setTextAt, full: fullText, setFull: setFullText });
    latest.current = { text, setText: setTextAt, full: fullText, setFull: setFullText };
    const caretAfter = useRef<number | null>(null);
    useEffect(
        () =>
            registerChatInsert(agent.id, (insert) => {
                const box = editorRef.current;
                if (box == null || box.readOnly) {
                    return false;
                }
                const next = insertAt(latest.current.text, box.selectionStart, box.selectionEnd, insert);
                caretAfter.current = next.caret;
                latest.current.setText(next.text, next.caret);
                box.focus({ preventScroll: true });
                return true;
            }),
        [agent.id]
    );
    useLayoutEffect(() => {
        const caret = caretAfter.current;
        const box = editorRef.current;
        if (caret != null && box != null) {
            caretAfter.current = null;
            box.setSelectionRange(caret, caret);
            // the menus read the caret from events, and a caret set from code may raise none before the next key: a `/`
            // put in the box by the + menu opens the `/` list at once
            promptBox.onCaret(box);
        }
    }, [text]);
    // A visual in the conversation (chatvisualview.tsx) reads the box, sends a text through it and appends to it. A send
    // puts the text in the box and submits once the box shows it, so it takes the one send path below (wake, holds,
    // pending bubble, scroll); `submitNext` is set only when the text will change, so it never outlives that render.
    const submitNext = useRef(false);
    const submitRef = useRef<() => void>(() => {});
    const interruptRef = useRef<() => boolean>(() => false);
    const cancelQueuedRef = useRef<() => boolean>(() => false);
    useEffect(
        () =>
            registerChatBox(agent.id, {
                text: () => latest.current.full,
                submit: (sent) => {
                    const box = editorRef.current;
                    if (box == null || box.readOnly) {
                        return false;
                    }
                    if (sent === latest.current.full) {
                        submitRef.current();
                        // the send was tried: a `go on with:` click's hold on the waiting line ends (a line the send did
                        // not take is the one that waits for the next message)
                        holdSwitchLine(agent.id, false);
                        return true;
                    }
                    submitNext.current = true;
                    latest.current.setFull(sent);
                    return true;
                },
                append: (added) => {
                    const box = editorRef.current;
                    if (box == null || box.readOnly) {
                        return false;
                    }
                    // the end of the box, never the caret: the person may be typing elsewhere in it; the paste chips stay
                    const cur = latest.current.text;
                    latest.current.setText(cur.trim() ? cur.replace(/\s+$/, "") + "\n" + added : added);
                    return true;
                },
                focus: () => {
                    const box = editorRef.current;
                    if (box == null || box.readOnly) {
                        return false;
                    }
                    box.focus({ preventScroll: true });
                    return true;
                },
                replace: (t) => {
                    const box = editorRef.current;
                    if (box == null || box.readOnly) {
                        return false;
                    }
                    recalled.current = { at: null, shown: "" };
                    caretAfter.current = splitPastes(t).body.length;
                    latest.current.setFull(t);
                    box.focus({ preventScroll: true });
                    return true;
                },
                interrupt: () => interruptRef.current(),
                cancelQueued: () => cancelQueuedRef.current(),
            }),
        [agent.id]
    );
    // appendAttachments leaves out an upload in flight and a failed one: sending past them would drop a file unannounced
    const blocker = attachmentBlocker(att.attachments);
    // Typed into a permission prompt or a question, a message's first digit would pick an option: the send waits. Send
    // then queues the message (`held`, kept per agent while the box unmounts for the terminal), and it goes by itself
    // once the prompt is answered.
    const permissionOref = agent.blockId != null ? `block:${agent.blockId}` : undefined;
    const permission = usePermission(permissionOref);
    // A question of one is the exception (boxAnswersAsk): what is typed is sent as the ask's typed answer (the answer
    // path the card's own field uses, which locks the ask) instead of waiting behind it. Files riding the message can't
    // go in an ask's answer, so with any attached it waits as before. An agent put to sleep while it asked keeps its
    // question (agent.sleeping.asking), and what is typed answers it the same way: wavesrv holds the answer for the wake
    // and does not wake the agent. A sleeping agent with no question left takes it as the message that wakes it.
    const answersAsk =
        (!asleep || agent.sleeping?.asking === true) && boxAnswersAsk(agent.ask) && att.attachments.length === 0;
    // a dialog no hook reports on Claude Code's screen (the "Held peer message" select): the text would go into it
    const dialogUp = useScreenDialogUp(agent.blockId);
    // While the agent wakes the box is written in as ever, and Send queues the message the same way until the agent is
    // back. `afterWake` outlasts the wake: until the roster reads the agent awake, then WAKE_SETTLE_MS more.
    const [afterWake, setAfterWake] = useState(false);
    const wakeFailed = failureOfSleep(useWakeFailure(agent.id), agent.sleeping?.since ?? 0) != null;
    const wakeHold = waking || (afterWake && !asleep);
    const hold = wakeHold
        ? `${agent.name} is waking up`
        : asleep
          ? null
          : sendHold(
                permissionHolds(permission, agent.ask != null),
                agent.ask != null && !agent.ask.hold && !answersAsk,
                dialogUp
            );
    const held = useHeldSend(agent.id);
    const ready = (canSend || (wakeHold && !dozing && canSendComposer(message, agent.blockId))) && blocker == null;
    const sendable = ready && hold == null;
    const holdText = wakeHold ? wakeHoldLine(agent.name, held) : holdLine(hold, held);
    // a bare /model, /config… draws a menu on Claude Code's own screen: show that screen to answer it
    const flipIfTui = (sent: string) => {
        if (opensTui(sent, slash.commands)) {
            showTerminal();
        }
    };
    const submit = () => {
        // a bare /usage, /tasks… is Chat's to answer (chatlocal.ts): nothing goes to the agent, so it needs no process
        // and wakes no sleeping one, and the attachments stay for the next message
        const local = onLocal != null && att.attachments.length === 0 ? localCommand(text) : null;
        if (local != null && !waking) {
            onSent?.(local.command);
            recalled.current = { at: null, shown: "" };
            noteSent(agent.id, local.command);
            setTextAt("");
            onLocal(local);
            return;
        }
        // a `! cmd` to a sleeping agent runs here, without waking it (chatsleepbash.ts): its row shows under the
        // conversation, and what it printed rides the next message you send
        if (!waking && !dozing && runsAsleep(text, asleep, att.attachments.length)) {
            const command = asleepCommand(text);
            onSent?.(text);
            recalled.current = { at: null, shown: "" };
            noteSent(agent.id, text);
            noteBashRun(cwd, command);
            setTextAt("");
            fireAndForget(() => runWhileAsleep(agent.id, cwd ?? agent.cwd ?? "", command));
            return;
        }
        if (hold != null && ready) {
            setHeldSend(agent.id, true);
            return;
        }
        if (answersAsk && ready) {
            // the paste chips are part of the answer
            const words = expandPastes(fullText).trim();
            // nothing typed, or the ask was already answered (a row clicked meanwhile): nothing goes
            if (words === "" || !answerAgentAsk(model, agent.id, {}, { 0: words })) {
                return;
            }
            onSent?.(words);
            recalled.current = { at: null, shown: "" };
            noteSent(agent.id, words);
            bumpAgentInTree(agent.id);
            setFullText("");
            return;
        }
        if (wakeOnly && att.attachments.length === 0) {
            wakeBare();
            return;
        }
        if (!sendable) {
            return;
        }
        const sent = message;
        // What became of the cards the person handled (chatinitiativestore.ts) goes in front of their next plain message
        // only: a /command or /btw (a line before one breaks it), a `!` command, a wake send, and an answer typed while a
        // brainstorm question waits (its record pairs with the transcript by exact text) leave the lines queued for the
        // next one. `sent` and everything kept of it (recall, the pending bubble, onSent) stay the person's own text.
        const lines = !asleep && !questionWaits && !bash && !sent.startsWith("/") ? takeResultLines(agent.id) : [];
        // the `!` runs made while the agent slept ride the next plain message too, the wake send's included: that is
        // the message the agent reads first, so it learns what ran (chatsleepbash.ts)
        const runs = !questionWaits && !bash && !sent.startsWith("/") ? takeSleepRuns(agent.id) : [];
        const wire = [...lines, ...runBlocks(runs)];
        // the paths of the files riding the message, put back as chips if it never reaches Claude Code
        const ridingPaths = att.attachments.map((a) => a.path).filter((p): p is string => p != null);
        const agentId = agent.id;
        // a send that failed on its way to Claude Code (useAgentSend put the text back and toasted): its Queued bubble
        // goes, and what rode along comes back, unless the text waits in Claude Code's box (only the Enter failed)
        // a plain message to the working agent of a stopped pair ends the round as it reaches the agent, not when the
        // agent's reply comes (chatjudgepause.ts): its turn is then never drawn inside the round
        let endRound: (() => void) | null = null;
        if (sendEndsRound(pairOfAgent, sent, bash)) {
            let told = false;
            endRound = () => {
                if (told) {
                    return;
                }
                told = true;
                RpcApi.PairWorkerMessageCommand(TabRpcClient, { workertab: agentId }).catch((e) =>
                    console.warn("pair: end the round:", e)
                );
            };
        }
        const onFailed = (f: SendFailure) => {
            dropPending(agentId, sent);
            if (!f.restore) {
                return;
            }
            if (lines.length > 0) {
                putBackResultLines(agentId, lines);
            }
            putBackSleepRuns(agentId, runs);
            if (ridingPaths.length > 0) {
                att.addPaths(ridingPaths);
            }
        };
        // the pending bubble waits on the send's way into Claude Code's box (the echo wait takes seconds while Claude
        // Code is busy), and only once the Enter went on the idle agent (chatpending.ts sending)
        let pendingId: string | null = null;
        let deliveredEarly = false;
        const onDelivered = () => {
            endRound?.();
            if (pendingId != null) {
                deliveredPending(agentId, pendingId);
            } else {
                deliveredEarly = true;
            }
        };
        const taken = send(wire, onFailed, onDelivered);
        if (!taken && lines.length > 0) {
            putBackResultLines(agent.id, lines);
        }
        if (!taken) {
            putBackSleepRuns(agent.id, runs);
        } else if (asleep) {
            // an agent asleep writes nothing before the message wakes it, so the pair can be told now
            endRound?.();
        }
        if (taken) {
            // a picked board rides this one message only
            if (chatBoard?.picked) {
                setBoardPicked(agent.id, null);
            }
            onSent?.(sent);
            recalled.current = { at: null, shown: "" };
            noteSent(agent.id, sent);
            // a command run moves to the front of the ghost text's list, as Claude Code moves it in its own history
            if (bash) {
                noteBashRun(cwd, text.slice(1).trim());
            }
            // going on closes Chat's own cards, as a panel on Claude Code's screen closes
            clearLocalCards(agent.id);
            if (!asleep) {
                // a /command is no bubble of yours: the transcript draws it as a command row, which would leave the
                // pending bubble up beside it for minutes. A bare panel command and a `! cmd` are: nothing of them
                // lands until the panel closes or the command finishes (chatpending.ts pendingKind). A /btw has none:
                // it went to the side chat and Chat draws its link once the chat is kept
                // the Initiative tab's own switch message draws as arcterm's row once it lands, never as a bubble of yours
                const switchNote = sent === SWITCH_NOTE && lines.length > 0;
                if (entries != null && pendsAsBubble(sent) && !switchNote) {
                    pendingId = addPending(agent.id, sent, entries, agent.state !== "idle", false, !deliveredEarly);
                    // a `! cmd` is kept past a restart too: one that closes arcterm never reaches the transcript
                    noteLostBash(agent.transcriptPath, sent, entries);
                }
                flipIfTui(sent);
                for (const a of att.attachments) {
                    att.remove(a.id);
                }
            } else {
                // the wake carries it, and a plain message's bubble shows from the press; a command draws none (its
                // row lands once the agent runs it). A /btw to a sleeping agent starts no wake (the side chat answers
                // it, the agent stays asleep), so there is no wake for the box to keep what rode along for
                if (btwQuestion(sent) == null) {
                    const plain = pendsAsBubble(sent) && pendingKind(sent) == null;
                    const pendingId =
                        entries != null && plain ? addPending(agent.id, sent, entries, false, true) : null;
                    wake.current = { pendingId, paths: ridingPaths, runs };
                }
                for (const a of att.attachments) {
                    att.remove(a.id);
                }
            }
        }
    };
    submitRef.current = submit;
    useEffect(() => {
        if (submitNext.current) {
            submitNext.current = false;
            submit();
            holdSwitchLine(agent.id, false);
        }
    }, [fullText]);
    useEffect(() => {
        if (waking) {
            setAfterWake(true);
            return;
        }
        if (!afterWake) {
            return;
        }
        if (asleep) {
            // a wake that failed, wherever it was started: a queued message must not start another by itself
            if (wakeFailed) {
                setAfterWake(false);
                setHeldSend(agent.id, false);
            }
            return;
        }
        const t = setTimeout(() => setAfterWake(false), WAKE_SETTLE_MS);
        return () => clearTimeout(t);
    }, [waking, asleep, afterWake, wakeFailed, agent.id]);
    // the queued message goes as soon as its prompt is answered; a box emptied meanwhile has nothing left to queue
    useEffect(() => {
        if (afterWake && asleep && !waking) {
            // the wake is over and the roster has not said how: the effect above decides
            return;
        }
        if (releasesHeld(held, hold, sendable)) {
            setHeldSend(agent.id, false);
            submit();
        } else if (held && fullText.trim() === "" && att.attachments.length === 0) {
            setHeldSend(agent.id, false);
        }
    }, [held, hold, sendable, fullText, att.attachments.length, afterWake, asleep, waking]);
    // The + menu's MCP servers and Plugins rows: a one-line command typed into the terminal, as the send path types it
    // (useAgentSend), without touching the box's own text or its attachments. It waits behind a permission prompt or a
    // question as Send does.
    const sendCommand = (command: string) => {
        const blockid = agent.blockId;
        if (asleep || waking || dozing || blockid == null) {
            return;
        }
        if (hold != null) {
            pushToast({ title: "Not sent", message: hold, level: "info" });
            return;
        }
        fireAndForget(() => submitToAgent(blockid, command));
        onSent?.(command);
        noteSent(agent.id, command);
        flipIfTui(command);
    };
    // A suggested reply's chip: its text goes through the box's own send, as Enter on it typed would (the pending bubble,
    // the card results in front of it, the wait behind a prompt), so the chips leave at once and a second click finds none
    // Over text the person has typed it sends nothing yet: the chip arms (chatsuggest.ts suggestTake), asking on itself
    // where the eye already is, picked so Enter takes it from the box; a second click or Enter sends, and typing, Esc, Tab
    // or a click anywhere else lets go of it (sendSuggested's state lives with the pick, below).
    const sendNow = (t: string) => {
        submitNext.current = true;
        setTextAt(t);
    };
    // What a chip sends is its text, except the judge's added chip, whose label does not say what the option is: it sends
    // the label with the judge's description and facts (chatsuggest.ts ChatChip.send). The chip is picked and armed by its
    // text, the one the row knows it by. A box that already holds what the chip sends takes it as a send too.
    const chipBody = (c: ChatChip) => c.send ?? c.text;
    const takesSend = (c: ChatChip) => text === chipBody(c) || suggestTake(text, armed, c.text) === "send";
    const sendSuggested = (c: ChatChip) => {
        if (takesSend(c)) {
            setArmed(null);
            sendNow(chipBody(c));
            return;
        }
        setPicked(c.text);
        setArmed(c.text);
        editorRef.current?.focus();
    };
    // The + menu's Add folder and Slash commands rows: an empty box becomes `t`; a box that already starts with `/` is
    // a command being written and stays as it is; any other text gets `t` put before it. The box takes the focus, the
    // caret right after `t` when it was put in (so a lone `/` opens the `/` menu), where it was otherwise.
    const putText = (t: string) => {
        const box = editorRef.current;
        if (box == null || box.readOnly) {
            return;
        }
        if (!text.startsWith("/")) {
            recalled.current = { at: null, shown: "" };
            caretAfter.current = t.length;
            setTextAt(text === "" ? t : t + text, t.length);
        }
        box.focus();
    };
    // ↑ in an empty box (or one still showing a recalled text, unedited, with the caret on its first line) puts back the
    // last message sent; ↓ walks forward and back to empty. True when the key was taken.
    const recallKey = (e: KeyLike): boolean => {
        const dir = e.key === "ArrowUp" ? "up" : e.key === "ArrowDown" ? "down" : null;
        const box = e.currentTarget;
        if (
            dir == null ||
            e.shiftKey ||
            e.altKey ||
            e.ctrlKey ||
            e.metaKey ||
            box.readOnly ||
            e.nativeEvent.isComposing
        ) {
            return false;
        }
        // ↑ in an empty box takes back the messages queued in Claude Code first, as ↑ in its own box does; when Claude's box
        // never shows them (it took them already) the key recalls the last message sent, as it would with no queue
        if (
            dir === "up" &&
            text === "" &&
            takeBackKey("ArrowUp", () => {
                if (latest.current.text === "") {
                    stepHistory("up");
                }
            })
        ) {
            return true;
        }
        const r = recalled.current;
        const empty = text === "";
        const editing = r.at != null && text === r.shown;
        if (!empty && !editing) {
            return false;
        }
        if (!empty) {
            const caretLine =
                dir === "up"
                    ? !text.slice(0, box.selectionStart).includes("\n")
                    : !text.slice(box.selectionEnd).includes("\n");
            if (!caretLine) {
                return false;
            }
        }
        return stepHistory(dir);
    };
    // one step through the messages sent, from where the last recall left off; false when none was sent
    const stepHistory = (dir: "up" | "down"): boolean => {
        const history = sentHistory(agent.id);
        if (history.length === 0) {
            return false;
        }
        const next = recall(history, recalled.current.at, dir);
        recalled.current = { at: next.at, shown: next.text };
        latest.current.setText(next.text);
        return true;
    };
    // Esc, or ↑ in an empty box: a message Claude has not taken or answered yet comes back into the box
    // (chattakeback.ts), put ahead of what the box holds. False when there is none: the key keeps its old job.
    // `onNone` runs when Claude Code's box never showed the text, so nothing came back. `discard`: the queued messages'
    // ×, which takes them out of Claude Code's queue the same way and drops them rather than filling the box
    const takeBackKey = (key: "Escape" | "ArrowUp", onNone?: () => void, discard = false): boolean => {
        const blockid = agent.blockId;
        if (blockid == null || asleep) {
            return false;
        }
        const plan = takeBackPlan(
            key,
            pendingStill(getPending(agent.id), entries ?? [], Date.now(), null, sentHistory(agent.id)),
            entries,
            agent.state
        );
        if (plan == null) {
            return false;
        }
        // an Esc's message may be in the transcript already: the record is kept as the text comes back, in the same tick,
        // so its bubble goes as the text lands in the box (chattakeback.ts withoutTakenBack)
        const held = entries ?? [];
        fireAndForget(async () => {
            const result = await takeBack(agent.id, blockid, plan, (texts) => {
                if (discard) {
                    return;
                }
                if (plan.kind === "interrupt") {
                    noteTakenBack(agent.id, takenBackOf(plan, held, Date.now()));
                    // a message that had landed still has its sent record: with the record hidden it would read as not
                    // arrived and draw its pending bubble again (a pending one went with plan.ids)
                    if (plan.ids.length === 0) {
                        for (const t of texts) {
                            dropPending(agent.id, t);
                        }
                    }
                }
                // a message that carried pastes brings them back as chips, so it writes the whole draft (the caret then
                // goes to the end); any other goes into the typed text with the caret after it
                if (splitPastes(mergeTaken(texts, "")).pastes.length > 0) {
                    latest.current.setFull(mergeTaken(texts, latest.current.full));
                } else {
                    latest.current.setText(mergeTaken(texts, latest.current.text), takenCaret(texts));
                }
            });
            // the ×'s bubble goes with its message, and also when Claude Code never held the message: left up, it read
            // Queued for good
            if (discard && cancelDropsBubble(result)) {
                dropPendingIds(agent.id, plan.ids);
            }
            if (result === "none") {
                onNone?.();
            }
        });
        return true;
    };
    const stop = () => {
        const blockid = agent.blockId;
        if (blockid == null) {
            return;
        }
        fireAndForget(() =>
            RpcApi.ControllerInputCommand(TabRpcClient, { blockid, inputdata64: stringToBase64("\x1b") })
        );
    };
    // Esc while Claude works stops the turn, as Esc in Claude Code's own box does: a message it has not taken or answered
    // yet comes back into the box (chattakeback.ts), else the turn just stops. A second Esc while the first one lands is
    // swallowed: two reaching Claude Code once it is idle would open its rewind menu. False when it is not working, so
    // the key keeps its old job (the box lets go of the keys, or the surface goes back).
    const interruptedAt = useRef(0);
    const interrupt = (): boolean => {
        if (agent.state !== "working" || asleep || agent.blockId == null) {
            return false;
        }
        const now = Date.now();
        if (now - interruptedAt.current < INTERRUPT_SETTLE_MS) {
            return true;
        }
        interruptedAt.current = now;
        if (!takeBackKey("Escape")) {
            stop();
        }
        return true;
    };
    interruptRef.current = interrupt;
    // ↑'s take-back, never Esc's: the × cancels what waits and the turn runs on
    cancelQueuedRef.current = () => takeBackKey("ArrowUp", undefined, true);
    // not while a Sleep is under way: Esc would cut short the compaction the sleep waits on
    const showStop = !asleep && !dozing && agent.blockId != null && canStop(agent.state, agent.sleeping);
    // the finished turn's suggested replies: they stay while the person types (a click over typed text asks first,
    // sendSuggested) and stay with an attachment in the box too: a chip sends through the box's own send, so the files
    // ride along with its text. Asleep they show too, and one sent wakes the agent as a typed message does; they hide
    // while the agent falls asleep or wakes, when the box is shut
    const suggested = chips != null && !waking && !dozing ? chips : NO_CHIPS;
    // the running agent's actions that have something to show (chatsuggest.ts runningActions): the diff once the turn
    // edited a file, the terminal once a command has run a while; read again when a running command gets there
    const acts = showStop ? runningActions(entries ?? [], Date.now()) : NO_ACTS;
    const [, tick] = useState(0);
    useEffect(() => {
        if (acts.terminalAt == null) {
            return;
        }
        const t = setTimeout(() => tick((n) => n + 1), Math.max(0, acts.terminalAt - Date.now()) + 50);
        return () => clearTimeout(t);
    }, [acts.terminalAt]);
    // the chip line: those actions while the agent works, else the replies; a change to or from the actions shows once
    // the agent's state has held it (chatsuggest.ts rowHold), so a state that flips and comes back leaves the line alone
    const row = useChipRow({
        kind: showStop && (acts.diff || acts.terminal) ? "actions" : suggested.length > 0 ? "suggest" : "none",
        chips: suggested,
        diff: acts.diff,
        terminal: acts.terminal,
    });
    // Tab walks the suggested replies on screen (chatsuggest.ts stepPick), Shift+Tab back. The picked chip is kept by its
    // text, so a row that changes under it lets it go; typing lets it go too. Enter takes it as a click does.
    // The row is one line: of the chips it could draw, those that fit whole (chatsuggest.ts fitChips, over the widths
    // SuggestChips measures), so Tab, Cmd+Enter and the line under the box only ever name a chip on screen.
    const rowChips = row.kind === "suggest" ? drawnChips(row.chips, onMarkDone != null, onClose != null) : NO_CHIPS;
    const [chipFit, setChipFit] = useState<ChipFit | null>(null);
    const tabChips = chipFit == null ? rowChips : fitChips(rowChips, chipFit.widths, chipFit.avail);
    const [pickedText, setPicked] = useState<string | null>(null);
    const picked = pickedChip(tabChips, pickedText);
    // As the person types, the chips the text matches light up and Tab walks only those (chatsuggest.ts tabWalk), and the
    // first chip the text starts shows its rest as ghost text after the caret at the end, which → or Tab takes, putting
    // the chip's whole text in the box (chipGhost: "dong" takes "đóng agent"). Bash mode's own ghost comes first; a
    // picked chip owns Enter, so it shows none.
    const walkChips = tabWalk(tabChips, text);
    const chipGhostNow =
        !bash && picked == null && caretNow === text.length ? chipGhost(tabChips, text, onGoOn != null) : null;
    // an open `/` menu or `@` list ghosts the rest of its highlighted row (menughost.ts) ahead of a chip's; → or Tab
    // takes it as a pick of that row
    const menuGhostNow = bash ? null : ([promptBox.slash, promptBox.mention].find((m) => m.ghost !== "") ?? null);
    const shownGhost = ghost !== "" ? ghost : (menuGhostNow?.ghost ?? chipGhostNow?.rest ?? "");
    // the chip that asks before its text replaces the typed one (sendSuggested): it is always the picked chip, so
    // whatever lets go of the pick (typing, Esc, Tab, a send) lets go of it too
    const [armedText, setArmed] = useState<string | null>(null);
    const armed = armedText != null && armedText === picked?.text ? armedText : null;
    useEffect(() => {
        if (armedText != null && armedText !== pickedText) {
            setArmed(null);
        }
    }, [pickedText]);
    // a press anywhere but on the armed chip lets go of it
    useEffect(() => {
        if (armed == null) {
            return;
        }
        const off = (e: PointerEvent) => {
            if (!(e.target instanceof Element) || e.target.closest("[data-chat-suggest-armed]") == null) {
                setArmed(null);
            }
        };
        document.addEventListener("pointerdown", off, true);
        return () => document.removeEventListener("pointerdown", off, true);
    }, [armed]);
    // which chip the person takes goes to waveapp.log (chatsuggest.ts chipPickLogLine); a reply chip over typed text
    // only arms on its first press (sendSuggested), so it is logged on the press that sends
    const logPick = (c: ChatChip, how: "send" | "edit") =>
        getApi().sendLog(chipPickLogLine(agent.blockId, c, rowChips, lastReply(entries ?? []), how));
    const activateChip = (c: ChatChip) => {
        if (c.kind !== "reply" || takesSend(c)) {
            logPick(c, "send");
        }
        if (c.kind === "close" && onClose != null) {
            onClose();
        } else if (c.kind === "done" && c.chunk != null && onMarkDone != null) {
            onMarkDone(c.chunk);
        } else if (c.kind === "next" && c.chunk != null && onGoOn != null) {
            onGoOn(c.chunk, c.text);
        } else {
            sendSuggested(c);
        }
    };
    // Shift+Enter on a picked chip whose Enter sends its text (chatsuggest.ts chipEditable) puts that text in the box
    // instead, caret at its end, to edit before sending: after what was typed (withChipText), which only Enter, taken
    // twice, replaces. The chip lets go, so Shift+Enter is a new line again
    const pickedEditable = picked != null && chipEditable(picked, onGoOn != null);
    const editChip = (c: ChatChip) => {
        logPick(c, "edit");
        recalled.current = { at: null, shown: "" };
        const next = withChipText(text, chipBody(c));
        setTextAt(next, next.length);
        editorRef.current?.focus();
    };
    // Send is a word asleep and while the wake is in flight. The word stays what it last was while it fades out, so a
    // finished wake does not swap "Waking…" for "Send" under the eye.
    const showWord = asleep || waking;
    const sendWord = useRef("Send");
    if (showWord) {
        sendWord.current = waking ? (ready && !held ? "Queue" : "Waking…") : wakeOnly ? "Wake" : "Send";
    }
    // One button: Stop takes Send's place while the agent works and there is nothing to send; a message ready to go brings
    // Send back in its place (a running agent queues what is sent), so a box with text never loses its way to send, and
    // Esc still stops the turn
    const showSend = !(showStop && !ready);
    const showStopButton = showStop && !showSend;
    // the box's shape (chatboxstate.ts): the root says it, and the pane words the empty box from it
    const state = boxState({
        asleep,
        running: showStop,
        dragging,
        suggesting: promptBox.menuShown,
        bash,
    });
    useLayoutEffect(() => {
        onBoxState?.(state);
    }, [state]);
    // the empty box's line: what Enter does with a picked chip, and why the judge picked it when it is the judge's pick
    // (the keyboard's way to the reason the line under the message shows on hover); while chips show, the idle or asleep
    // line names Tab (a waiting question keeps its own words); else the pane's line
    const hint: HintPart[] | string =
        picked != null
            ? pickedHint(picked, pickedEditable, picked.judged === true ? (judgeReason ?? undefined) : undefined)
            : tabChips.length > 0 && (state === "idle" || state === "asleep") && !questionWaits
              ? boxTabPlaceholder(agent.name, state === "asleep")
              : placeholder;
    // The box's height springs to its content's measured height, so a state that adds or drops a line (the action chips,
    // the drop zone, a wrapping text) opens and closes the box instead of snapping it. The content sits at the bottom of
    // the box (justify-end), so Send and the row stay put while the top edge moves; the box clips only while it moves, so
    // a menu or a focus ring past its edge shows once it has settled. Reduced motion snaps it. Until the first
    // measure the height is auto.
    const reduceMotion = useReducedMotion();
    const innerRef = useRef<HTMLDivElement>(null);
    const [contentH, setContentH] = useState<number | null>(null);
    const [moving, setMoving] = useState(false);
    useLayoutEffect(() => {
        const el = innerRef.current;
        if (el == null) {
            return;
        }
        const ro = new ResizeObserver((entries) => {
            const h = entries[entries.length - 1]?.borderBoxSize?.[0]?.blockSize ?? el.offsetHeight;
            setContentH((cur) => (cur != null && Math.abs(cur - h) < 0.01 ? cur : h));
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    // The line under the box springs to its height the same way: in a narrow Chat a part that comes or widens (the
    // effort, a board beside it) can wrap the model's group to a second line
    const underRef = useRef<HTMLDivElement>(null);
    const [underH, setUnderH] = useState<number | null>(null);
    const [underMoving, setUnderMoving] = useState(false);
    useLayoutEffect(() => {
        const el = underRef.current;
        if (el == null) {
            return;
        }
        const ro = new ResizeObserver((entries) => {
            const h = entries[entries.length - 1]?.borderBoxSize?.[0]?.blockSize ?? el.offsetHeight;
            setUnderH((cur) => (cur != null && Math.abs(cur - h) < 0.01 ? cur : h));
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    // One row or grown (chatboxstate.ts boxLayout). `wrapped` latches once the editor measures past one line and lets go
    // when the text is empty, so a line that fits only at the grown width does not flip the box back and forth.
    const wellRef = useRef<HTMLDivElement>(null);
    const [wrapped, setWrapped] = useState(false);
    useLayoutEffect(() => {
        const el = wellRef.current;
        if (el == null) {
            return;
        }
        const ro = new ResizeObserver(() => {
            if (el.offsetHeight > ChatMinH + 2) {
                setWrapped(true);
            }
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    useEffect(() => {
        if (text === "") {
            setWrapped(false);
        }
    }, [text]);
    // the words at the left of the line under the box while the agent sleeps or is going to sleep
    const asleepWords = asleep
        ? sleepingLine("Asleep", agent.sleeping!)
        : fallingAsleep != null
          ? fallAsleepLabel(fallingAsleep)
          : "";
    const grown = boxLayout({ text, attachments: att.attachments.length, wrapped }) === "grown";
    return (
        // the chips above the box, the box, the line under it: one wrapper, so the cell's input lookup
        // (cellinput.ts) and the sleeping overlay's attribute reach all three
        <div {...dataAttrs} data-agent-chat-composer={agent.id} className="flex w-full flex-col">
            <MotionConfig reducedMotion="user">
                {/* The line of chips above the box (chatsuggest.ts): while the agent works, the two things Chat can show
                    of it once they hold something (the diff of what it changed, the terminal of a command running a
                    while); once its turn ends, the replies the person would likely send next, in their words, which a
                    click sends (asking first over typed text). One line goes before the next comes, and the actions come
                    and go only once the agent's state has held (useChipRow). */}
                <AnimatePresence initial={false} mode="wait">
                    {row.kind === "actions" ? (
                        <ActionChips
                            key="actions"
                            onShowDiff={row.diff ? onShowDiff : undefined}
                            onOpenTerminal={row.terminal ? showTerminal : undefined}
                        />
                    ) : row.kind === "suggest" ? (
                        <SuggestChips
                            key="suggest"
                            chips={tabChips}
                            all={rowChips}
                            onMeasure={setChipFit}
                            picked={picked?.text ?? null}
                            armed={armed}
                            onActivate={(c) => {
                                setPicked(null);
                                activateChip(c);
                            }}
                            canGoOn={onGoOn != null}
                            quick={quickChip(tabChips, text)?.text ?? null}
                            typed={text}
                        />
                    ) : null}
                </AnimatePresence>
                <motion.div
                    ref={boxRef}
                    data-chat-box=""
                    data-chat-box-state={state}
                    data-chat-box-layout={grown ? "grown" : "row"}
                    data-chat-bash-mode={bash ? "" : undefined}
                    initial={false}
                    animate={{ height: contentH ?? "auto" }}
                    transition={contentH == null || reduceMotion ? { duration: 0 } : MOTION.spring}
                    onAnimationStart={() => setMoving(true)}
                    onAnimationComplete={() => setMoving(false)}
                    // box-content: the animated height is the content's, the border comes on top
                    className={cn(
                        "relative box-content flex w-full flex-col justify-end rounded-[14px] border border-edge-mid bg-surface-raised shadow-popover-soft transition-colors duration-[140ms] focus-within:border-edge-strong motion-reduce:transition-none",
                        moving && "overflow-hidden"
                    )}
                >
                    {/* one row: 7px above and below the 28px controls make the board's 44px with the border */}
                    <div
                        ref={innerRef}
                        aria-hidden={dragging ? true : undefined}
                        style={{ ...turnTransition, minHeight: dragging ? DropMinH : undefined }}
                        className={cn(
                            "flex flex-none flex-col gap-2 pl-[10px] pr-[8px] transition-opacity motion-reduce:transition-none",
                            grown ? "pb-[8px] pt-[10px]" : "py-[7px]",
                            dragging && "opacity-0"
                        )}
                    >
                        {/* a prompt holds the send: says so in the box itself (a disabled Send said it only in its tooltip), and once
                Send was pressed, that the message waits for the answer */}
                        {holdText != null ? (
                            <div
                                data-chat-hold={held ? "queued" : "waiting"}
                                role="status"
                                className="flex items-center gap-1.5 whitespace-nowrap text-[12px] text-muted"
                            >
                                <span
                                    aria-hidden
                                    className={cn(
                                        "h-[6px] w-[6px] flex-none rounded-full bg-asking",
                                        held && "pulse-dot"
                                    )}
                                />
                                <span className="min-w-0 truncate">{holdText}</span>
                                {held ? (
                                    <button
                                        type="button"
                                        data-chat-hold-cancel
                                        onClick={() => setHeldSend(agent.id, false)}
                                        className="ml-auto flex-none cursor-pointer text-accent-soft hover:underline"
                                    >
                                        Cancel
                                    </button>
                                ) : null}
                            </div>
                        ) : null}
                        {/* the agent's background work still running (chatbgline.tsx): under the queued-message line, which asks
                the person to act */}
                        <ChatBgLine model={model} agent={agent} />
                        <AttachmentTray items={att.attachments} onRemove={att.remove} onRetry={att.retry} />
                        <PasteChips
                            pastes={pastes}
                            frame={boxRef}
                            onRemove={(i) => latest.current.setFull(withoutPaste(latest.current.full, i))}
                            onUnfold={(i) => {
                                latest.current.setFull(unfoldPaste(latest.current.full, i));
                                editorRef.current?.focus();
                            }}
                        />
                        {/* `+`, the text and Send/Stop. One row; grown, the well takes a line of its own first (order-first,
                basis-full) and `+` and Send/Stop wrap under it. The well and its editor stay this element's child either
                way, so the editor is never remounted, and its parts fold in place through a sleep and a wake. */}
                        <div
                            data-chat-row=""
                            className={cn("flex flex-wrap items-center", grown ? "gap-y-2" : "gap-x-2.5")}
                        >
                            <AnimatePresence initial={false}>
                                <Fold key="attach">
                                    <ChatPlusMenu
                                        onAttach={attach}
                                        onText={putText}
                                        onSend={sendCommand}
                                        onFocusBox={() => editorRef.current?.focus()}
                                        disabled={dozing}
                                        filesOnly={asleep || waking}
                                    />
                                </Fold>
                            </AnimatePresence>
                            {/* always this wrapper, so the editor is not remounted when the well comes and goes */}
                            <div
                                ref={wellRef}
                                data-chat-well=""
                                className={cn("min-w-0", grown ? "order-first basis-full px-1" : "flex-1")}
                            >
                                <CommandKindProvider value={commandKind}>
                                    <MentionRoots roots={[filesRoot, cwd, projects[agent.project ?? ""]?.path]}>
                                        <ChatEditor
                                            ref={editorRef}
                                            value={text}
                                            outsideCaret={outsideCaret.current}
                                            readOnly={dozing}
                                            minHeight={ChatMinH}
                                            maxHeight={ChatMaxH}
                                            placeholder={typeof hint === "string" ? hint : <HintLine parts={hint} />}
                                            bash={bash}
                                            ghost={shownGhost}
                                            isCommand={isCommand}
                                            // a shell command line is mono (DESIGN.md)
                                            className={cn(
                                                "text-primary",
                                                bash ? "font-mono text-[13px]" : "text-[14px]"
                                            )}
                                            // also called when only the caret moved (a click, an arrow), with the same text: that is no edit, so it
                                            // neither ends a recall nor sets the text again
                                            onChange={(t, caret) => {
                                                if (t !== recalled.current.shown) {
                                                    recalled.current = { at: null, shown: "" };
                                                }
                                                if (t !== told.current) {
                                                    told.current = t;
                                                    setText(t);
                                                    // typing lets go of a chip Tab picked: Enter is for the text again
                                                    setPicked(null);
                                                }
                                                setSaidCaret((cur) =>
                                                    cur.text === t && cur.caret === caret ? cur : { text: t, caret }
                                                );
                                                const box = editorRef.current;
                                                if (box != null) {
                                                    promptBox.onCaret(box);
                                                    bashList.onCaret(box);
                                                }
                                            }}
                                            // a click outside the box closes bash mode's Tab list (a click on a row keeps the focus here)
                                            onBlur={bashList.onBlur}
                                            onPasteFiles={promptBox.onPasteFiles}
                                            onLongPaste={(p) =>
                                                latest.current.setFull(withPaste(latest.current.full, p))
                                            }
                                            onKeyDown={(e) => {
                                                // → or Tab at the end of a bash command with the ghost text showing takes it, as Claude Code's does;
                                                // the ghost is never shown while the Tab list is open, so this Tab is not a completion's. A
                                                // suggested reply's ghost is taken the same way, as the chip's whole text.
                                                if (
                                                    shownGhost !== "" &&
                                                    (e.key === "ArrowRight" || e.key === "Tab") &&
                                                    !e.shiftKey &&
                                                    !e.altKey &&
                                                    !e.ctrlKey &&
                                                    !e.metaKey &&
                                                    !e.nativeEvent.isComposing
                                                ) {
                                                    const box = e.currentTarget;
                                                    if (
                                                        !box.readOnly &&
                                                        box.selectionStart === text.length &&
                                                        box.selectionEnd === text.length
                                                    ) {
                                                        e.preventDefault();
                                                        recalled.current = { at: null, shown: "" };
                                                        if (ghost === "" && menuGhostNow != null) {
                                                            menuGhostNow.takeGhost();
                                                            return;
                                                        }
                                                        if (ghost === "" && chipGhostNow != null) {
                                                            logPick(chipGhostNow.chip, "edit");
                                                            setTextAt(chipGhostNow.take, chipGhostNow.take.length);
                                                            return;
                                                        }
                                                        setTextAt(text + ghost, text.length + ghost.length);
                                                        return;
                                                    }
                                                }
                                                // the Tab list's keys (bash mode), the `/` menu's and the `@` picker's (↑↓, Enter and Tab to pick,
                                                // Escape to close) come first; at most one of them has a list open (the `/` and `@` lists are shut
                                                // while the text starts with `!`)
                                                if (bash) {
                                                    bashList.onKeyDown(e);
                                                }
                                                if (!e.defaultPrevented) {
                                                    promptBox.menuKeys(e);
                                                }
                                                if (e.defaultPrevented) {
                                                    return;
                                                }
                                                // a Tab the Tab list had nothing to do with stays in the box: in bash mode
                                                // Tab is for completing, never for moving the focus out
                                                if (
                                                    bash &&
                                                    e.key === "Tab" &&
                                                    !e.shiftKey &&
                                                    !e.altKey &&
                                                    !e.ctrlKey &&
                                                    !e.metaKey &&
                                                    !e.nativeEvent.isComposing
                                                ) {
                                                    e.preventDefault();
                                                    return;
                                                }
                                                // Tab and Shift+Tab walk the suggested replies; with one picked, Enter takes it as a click
                                                // does (asking first over typed text), Shift+Enter puts its text in the box to edit first (a
                                                // chip with no text to edit leaves Shift+Enter a new line), and Esc lets go of it
                                                if (
                                                    tabChips.length > 0 &&
                                                    !e.altKey &&
                                                    !e.ctrlKey &&
                                                    !e.metaKey &&
                                                    !e.nativeEvent.isComposing
                                                ) {
                                                    if (e.key === "Tab") {
                                                        e.preventDefault();
                                                        setPicked(stepPick(walkChips, pickedText, e.shiftKey));
                                                        return;
                                                    }
                                                    if (picked != null && e.key === "Enter" && !e.shiftKey) {
                                                        e.preventDefault();
                                                        setPicked(null);
                                                        activateChip(picked);
                                                        return;
                                                    }
                                                    if (
                                                        picked != null &&
                                                        pickedEditable &&
                                                        e.key === "Enter" &&
                                                        e.shiftKey
                                                    ) {
                                                        e.preventDefault();
                                                        setPicked(null);
                                                        editChip(picked);
                                                        return;
                                                    }
                                                    if (picked != null && e.key === "Escape") {
                                                        e.preventDefault();
                                                        setPicked(null);
                                                        return;
                                                    }
                                                }
                                                // Ctrl+U (Cmd+U on a Mac, where Ctrl+U is the text field's own delete-to-line-start) is Add files; an
                                                // open `/` or `@` list leaves it alone. Asleep it attaches too, as + does.
                                                const addFilesKey =
                                                    e.key.toLowerCase() === "u" &&
                                                    !e.altKey &&
                                                    !e.shiftKey &&
                                                    (isMacOS() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
                                                if (addFilesKey) {
                                                    if (!promptBox.menuShown) {
                                                        e.preventDefault();
                                                        attach();
                                                    }
                                                    return;
                                                }
                                                // the chat's permission card, while it can answer its prompt: from an empty box ↑ and ↓ move its
                                                // highlight and Enter sends the highlighted choice, as the prompt's own list does in the terminal
                                                const cardKey = permissionBoxKey(
                                                    {
                                                        key: e.key,
                                                        shiftKey: e.shiftKey,
                                                        altKey: e.altKey,
                                                        ctrlKey: e.ctrlKey,
                                                        metaKey: e.metaKey,
                                                        isComposing: e.nativeEvent.isComposing,
                                                    },
                                                    text === ""
                                                );
                                                if (
                                                    cardKey != null &&
                                                    permissionOref != null &&
                                                    !e.currentTarget.readOnly &&
                                                    permissionCardKey(permissionOref, cardKey)
                                                ) {
                                                    e.preventDefault();
                                                    return;
                                                }
                                                if (recallKey(e)) {
                                                    e.preventDefault();
                                                    return;
                                                }
                                                if (
                                                    onSendNow != null &&
                                                    text.trim() === "" &&
                                                    !e.nativeEvent.isComposing &&
                                                    isSendNowKey(e, isMacOS())
                                                ) {
                                                    e.preventDefault();
                                                    onSendNow();
                                                    return;
                                                }
                                                // Cmd+Enter (Ctrl+Enter off a Mac) over an empty box takes the first suggested reply, as a
                                                // click on it does; a queued message's Send now, above, comes first
                                                if (!e.nativeEvent.isComposing && isSendNowKey(e, isMacOS())) {
                                                    const first = quickChip(tabChips, text);
                                                    if (first != null) {
                                                        e.preventDefault();
                                                        setPicked(null);
                                                        activateChip(first);
                                                        return;
                                                    }
                                                }
                                                if (e.key === "Enter" && !e.shiftKey) {
                                                    // Enter that commits an IME composition (Telex, Pinyin…) is not a send
                                                    if (e.nativeEvent.isComposing) {
                                                        return;
                                                    }
                                                    e.preventDefault();
                                                    submit();
                                                } else if (e.key === "Escape") {
                                                    // while Claude works Esc stops the turn, as in Claude Code's box; else the box lets go of
                                                    // the keys
                                                    e.preventDefault();
                                                    if (!interrupt()) {
                                                        e.currentTarget.blur();
                                                    }
                                                }
                                            }}
                                        />
                                    </MentionRoots>
                                </CommandKindProvider>
                            </div>
                            {/* a bubble's board, offered to the next message (chatboardchip.tsx): its 28px mark left of
                                Send, in the one row (grown, the bottom row's), so the box stays one row in the bubble's
                                narrow window */}
                            <AnimatePresence initial={false}>
                                {chatBoard != null ? (
                                    <Fold key="board" className={cn("flex-none", grown && "pl-1.5")}>
                                        <ChatBoardChip agentId={agent.id} chat={chatBoard} />
                                    </Fold>
                                ) : null}
                            </AnimatePresence>
                            {/* Send or Stop at the row's right (grown, the bottom row's right), one at a time: Stop while
                    the agent works and the box has nothing to send, Send otherwise */}
                            <div className="ml-auto flex flex-none items-center gap-1.5">
                                {/* bash mode, as Claude Desktop marks its shell: a pill naming the shell beside Send. The
                                `!` before the command stays (Backspace at its start leaves bash mode); the pill's title says
                                where the command runs and how to take the ghost */}
                                {/* the judge's switch (chatjudgepause.ts): one ⚖, blue (the accent) while the agent's pair relays (a
                                press pauses the judge) and grey once the pair is stopped (a press resumes it). The title says
                                that a message sent while it is grey ends the round */}
                                <AnimatePresence initial={false}>
                                    {judgePause != null && !bash ? (
                                        <Fold key="judge-pause">
                                            <button
                                                type="button"
                                                data-chat-judge-pause={judgePause.paused ? "paused" : "relaying"}
                                                aria-label={judgePause.paused ? "Resume the judge" : "Pause the judge"}
                                                aria-disabled={judgePauseBusy || undefined}
                                                title={
                                                    judgePause.paused
                                                        ? "The judge is paused: a message now ends the round. Press to let the judge read the agent's next reply."
                                                        : "Pause the judge: it stops reading the agent's replies until you resume it"
                                                }
                                                onClick={toggleJudgePause}
                                                style={turnTransition}
                                                aria-pressed={!judgePause.paused}
                                                className={cn(
                                                    "flex h-[28px] w-[28px] flex-none cursor-pointer items-center justify-center rounded-full border-0 bg-transparent transition-[background-color,color,opacity] hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                                                    judgePause.paused
                                                        ? "text-ink-faint hover:text-muted"
                                                        : "text-accent",
                                                    judgePauseBusy && "cursor-default opacity-60"
                                                )}
                                            >
                                                <Scale size={14} strokeWidth={1.8} aria-hidden />
                                            </button>
                                        </Fold>
                                    ) : null}
                                </AnimatePresence>
                                <AnimatePresence initial={false}>
                                    {bash ? (
                                        <Fold key="bash">
                                            <span
                                                data-chat-bash-pill=""
                                                title={
                                                    "Runs in the agent's shell; its output joins the chat. " +
                                                    "→ or Tab takes the grey suggestion; Backspace at the start leaves bash mode."
                                                }
                                                className="flex-none select-none rounded-full bg-skill/15 px-2 py-[2px] text-[11px] font-medium whitespace-nowrap text-skill-soft"
                                            >
                                                Bash
                                            </span>
                                        </Fold>
                                    ) : null}
                                </AnimatePresence>
                                <AnimatePresence initial={false}>
                                    {showSend ? (
                                        <Fold key="send">
                                            {/* The return arrow on a filled accent square, dimmed until there is something to send. Asleep (and while a wake
                                    is in flight) the button widens to its word on the accent, the arrow and the word
                                    crossfading: Waking… is the one sign that the message was taken. The widths are the
                                    board's (CSS cannot transition to auto). */}
                                            <button
                                                type="button"
                                                data-chat-send
                                                title={
                                                    blocker ??
                                                    (hold != null
                                                        ? held
                                                            ? wakeHold
                                                                ? `Queued: sends once ${agent.name} is awake`
                                                                : "Queued: sends once you answer"
                                                            : `${hold}: Send queues your message until then`
                                                        : bash
                                                          ? "Run in the agent's shell"
                                                          : wakeOnly
                                                            ? "Wake: relaunch the agent where its conversation left off"
                                                            : showStop
                                                              ? "Send: the agent takes it after its turn · Esc stops the agent"
                                                              : "Send")
                                                }
                                                aria-label={hold != null ? "Queue" : showWord ? undefined : "Send"}
                                                onClick={submit}
                                                disabled={!(ready || wakeOnly) || held}
                                                style={turnTransition}
                                                className={cn(
                                                    "relative flex h-[28px] flex-none cursor-pointer items-center justify-center overflow-hidden rounded-[8px] bg-accent text-background shadow-inset-highlight transition-[width,background-color,color,opacity] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised disabled:cursor-default disabled:opacity-40 disabled:hover:opacity-40 motion-reduce:transition-none",
                                                    waking ? "w-[84px]" : asleep ? "w-[64px]" : "w-[28px]"
                                                )}
                                            >
                                                <span
                                                    aria-hidden
                                                    style={turnTransition}
                                                    className={cn(
                                                        "absolute flex transition-opacity motion-reduce:transition-none",
                                                        showWord ? "opacity-0" : "opacity-100"
                                                    )}
                                                >
                                                    <CornerDownLeft size={16} strokeWidth={2} aria-hidden />
                                                </span>
                                                <span
                                                    aria-hidden={!showWord}
                                                    style={turnTransition}
                                                    className={cn(
                                                        "whitespace-nowrap text-[12px] font-semibold transition-opacity motion-reduce:transition-none",
                                                        showWord ? "opacity-100" : "opacity-0"
                                                    )}
                                                >
                                                    {sendWord.current}
                                                </span>
                                            </button>
                                        </Fold>
                                    ) : null}
                                </AnimatePresence>
                                <AnimatePresence initial={false}>
                                    {showStopButton ? (
                                        <Fold key="stop">
                                            <button
                                                type="button"
                                                data-chat-stop
                                                aria-label="Stop (Esc)"
                                                title="Stop the agent (sends Esc)"
                                                // the Esc key's path, not a bare Esc: a turn with no answer yet is rewound,
                                                // and Claude Code puts its message back in its own box, out of sight, where
                                                // the next send was typed onto it ("làm đibáo council đi", 2026-11-16).
                                                // interrupt() takes it back into this box; when it does nothing (the agent
                                                // is not working), the plain Esc stops it as before
                                                onClick={() => {
                                                    if (!interrupt()) {
                                                        stop();
                                                    }
                                                }}
                                                className="flex size-[28px] flex-none cursor-pointer items-center justify-center rounded-[8px] transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised motion-reduce:transition-none"
                                            >
                                                <span aria-hidden className="size-[12px] rounded-[3px] bg-primary" />
                                            </button>
                                        </Fold>
                                    ) : null}
                                </AnimatePresence>
                            </div>
                        </div>
                        {slash.list}
                        {bashList.list}
                        {mention.list}
                    </div>
                    {/* the drop zone: the box's content fades out under it while files are dragged over (the content stays
                mounted, so the text and the attachments are as they were when the drag ends) */}
                    <div
                        data-chat-drop=""
                        aria-hidden={dragging ? undefined : true}
                        style={turnTransition}
                        className={cn(
                            "pointer-events-none absolute inset-2 flex flex-col items-center justify-center gap-1 rounded-[16px] border-[1.5px] border-dashed border-edge-strong bg-accent/6 px-4 text-center opacity-0 transition-opacity motion-reduce:transition-none",
                            dragging && "opacity-100"
                        )}
                    >
                        <span className="text-[14px] font-medium text-primary">Drop files to attach</span>
                        <span className="text-[12px] text-muted">
                            Images, text files, folders · they go in as @ mentions
                        </span>
                    </div>
                </motion.div>
                {/* Under the box, right-aligned plain text: the model and effort, the context ring
                    (chatfooter.tsx), each opening its menu; the asleep words at the line's left. In a narrow Chat the
                    model's group wraps to a second line rather than run past the edge, the line's height springing open
                    as the box's does (clipped only while it moves, so a chip's menu shows once it has settled) */}
                <motion.div
                    initial={false}
                    animate={{ height: underH ?? "auto" }}
                    transition={underH == null || reduceMotion ? { duration: 0 } : MOTION.spring}
                    onAnimationStart={() => setUnderMoving(true)}
                    onAnimationComplete={() => setUnderMoving(false)}
                    className={cn("min-w-0", underMoving && "overflow-hidden")}
                >
                    <div
                        ref={underRef}
                        data-chat-under=""
                        className="flex min-h-[22px] min-w-0 flex-wrap items-center gap-x-3.5 gap-y-1 pl-2.5 pr-2 pt-1.5"
                    >
                        <AnimatePresence initial={false}>
                            {/* one part from the Sleep to the wake, so going to sleep and asleep swap words in place */}
                            {/* in a bubble's window (the board chip is its sign) the words are cut rather than push the
                                model and the context to a second line: they keep the line's free width, the whole in
                                the title */}
                            {asleep || dozing ? (
                                <Fold key="asleep" className={cn(chatBoard != null && "min-w-0 flex-[1_1_0%]")}>
                                    <div
                                        data-chat-asleep={asleep ? "" : undefined}
                                        data-chat-falling-asleep={dozing && !asleep ? fallingAsleep : undefined}
                                        role="status"
                                        title={chatBoard != null ? asleepWords : undefined}
                                        className="flex h-[22px] min-w-0 items-center gap-1.5 whitespace-nowrap text-[12px] text-muted"
                                    >
                                        <Moon
                                            size={13}
                                            strokeWidth={1.8}
                                            aria-hidden
                                            className={cn("flex-none", !asleep && "pulse-dot")}
                                        />
                                        <span className="min-w-0 truncate">{asleepWords}</span>
                                    </div>
                                </Fold>
                            ) : null}
                        </AnimatePresence>
                        {/* in a bubble's window the account and the branch and total at the left are left out: the
                            narrow line keeps to the model, the mode and the context. A bubble's Chat at full width (its
                            board open, the window not) keeps them */}
                        <ChatFooter agent={agent} entries={entries} compact={inBubble} />
                    </div>
                </motion.div>
            </MotionConfig>
        </div>
    );
}

// The chip line as shown: the one the agent's state asks for, once it has held as long as rowHold says (chatsuggest.ts).
// While a change waits, the line shown stays with its chips as they last were: the replies kept while a turn starts are
// still the finished turn's, and a click on one sends it as before.
function useChipRow<T extends { kind: ChipRowKind }>(target: T): T {
    const shown = useRef(target);
    const latest = useRef(target);
    latest.current = target;
    const [, redraw] = useState(0);
    const hold = rowHold(shown.current.kind, target.kind);
    if (hold === 0) {
        shown.current = target;
    }
    const shownKind = shown.current.kind;
    useEffect(() => {
        if (hold === 0) {
            return;
        }
        const t = setTimeout(() => {
            shown.current = latest.current;
            redraw((n) => n + 1);
        }, hold);
        return () => clearTimeout(t);
    }, [shownKind, target.kind, hold]);
    return shown.current;
}

// The running agent's actions: what Chat already offers (no new commands), as chips with their names, each drawn only
// when given (it has something to show). They fade in on the micro ease, above the box.
function ActionChips({ onShowDiff, onOpenTerminal }: { onShowDiff?: () => void; onOpenTerminal?: () => void }) {
    const part = usePartMotion(microFade);
    return (
        <motion.div {...part} className="mb-2 flex flex-wrap items-center gap-1.5">
            <AnimatePresence initial={false}>
                {onShowDiff != null ? (
                    <motion.div key="diff" {...part}>
                        <Chip
                            icon={FileDiff}
                            label="Show the diff"
                            onClick={onShowDiff}
                            data={{ "data-chat-action-chip": "diff" }}
                        />
                    </motion.div>
                ) : null}
                {onOpenTerminal != null ? (
                    <motion.div key="terminal" {...part}>
                        <Chip
                            icon={Terminal}
                            label="Open the terminal"
                            onClick={onOpenTerminal}
                            data={{ "data-chat-action-chip": "terminal" }}
                        />
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </motion.div>
    );
}

// a reply chip has no icon: the only mark on one is the Enter key on the chip Tab picked (an arrow on every reply read
// as Enter); the chips that do something other than send keep theirs, and a reply asking for a build has the hammer
// (chatsuggest.ts chipIcon)
const SUGGEST_ICONS: Record<ChipIcon, LucideIcon> = {
    build: Hammer,
    commit: GitCommitHorizontal,
    push: ArrowUpFromLine,
    done: Check,
    next: ArrowRight,
    // the header's ✓ Close, in the chip row's shape
    close: CircleCheck,
    // the judge's pick (chatjudge.ts judgedChips)
    judge: Search,
};

// A key named in the empty box's line (chatboxstate.ts HintPart), drawn as a keycap.
function HintKey({ k }: { k: string }) {
    return (
        <kbd className="mx-0.5 inline-flex h-[18px] items-center rounded-[6px] border border-edge-strong bg-surface px-1.5 align-[1px] font-mono text-[11px] text-ink-hi">
            {k}
        </kbd>
    );
}

function HintLine({ parts }: { parts: HintPart[] }) {
    return (
        <>{parts.map((p, i) => (typeof p === "string" ? <span key={i}>{p}</span> : <HintKey key={i} k={p.key} />))}</>
    );
}

/** What the suggested replies' row measured: each chip's whole width by its text, and the row's own, px. */
interface ChipFit {
    widths: Record<string, number>;
    avail: number;
}

function sameFit(a: ChipFit | null, b: ChipFit): boolean {
    if (a == null || a.avail !== b.avail) {
        return false;
    }
    const ka = Object.keys(a.widths);
    return ka.length === Object.keys(b.widths).length && ka.every((k) => a.widths[k] === b.widths[k]);
}

// The finished turn's suggested replies (chatsuggest.ts drawnChips: the ones the row can act on), a click or Enter on the
// chip Tab picked takes one (onActivate): a reply is sent as typed, a chunk's done chip ticks it on the initiative, as the
// Initiative tab's Mark done does, and a go on with: chip moves the agent to its chunk first, then sends its text. A chip the model
// adds a few seconds after the rules' fades in beside them.
function SuggestChips({
    chips,
    all,
    onMeasure,
    picked,
    armed,
    onActivate,
    canGoOn,
    quick,
    typed,
}: {
    /** the chips drawn: those of `all` that fit on the line */
    chips: ChatChip[];
    /** every chip the row could draw, measured in a hidden copy so the row knows which fit */
    all: ChatChip[];
    onMeasure: (fit: ChipFit) => void;
    /** the text of the chip Tab picked, or null */
    picked: string | null;
    /** the text of the chip asking before it replaces the typed text, or null */
    armed: string | null;
    onActivate: (c: ChatChip) => void;
    canGoOn: boolean;
    /** the text of the chip Cmd+Enter takes now (quickChip), which shows the key; null when the box holds text */
    quick: string | null;
    /** the box's text: the chips it matches (chipMatch) show the matched letters lit, and while any does the rest fade */
    typed: string;
}) {
    const part = usePartMotion(microFade);
    const matches = new Map(chips.map((c) => [c.text, chipMatch(c.text, typed)]));
    const anyMatch = [...matches.values()].some((m) => m != null);
    const rowRef = useRef<HTMLDivElement>(null);
    const measureRef = useRef<HTMLDivElement>(null);
    const last = useRef<ChipFit | null>(null);
    const allKey = all.map((c) => c.text).join("\n");
    // the row's width and each chip's whole width (up to its 340px), read before paint and again when the row resizes;
    // the pane hears of a change only, so a measure that finds the same sizes draws nothing
    useLayoutEffect(() => {
        const measure = () => {
            const row = rowRef.current;
            const copy = measureRef.current;
            if (row == null || copy == null) {
                return;
            }
            const widths: Record<string, number> = {};
            copy.querySelectorAll<HTMLElement>("[data-chat-suggest-measure]").forEach((el) => {
                widths[el.dataset.chatSuggestMeasure ?? ""] = Math.ceil(el.getBoundingClientRect().width);
            });
            const fit = { widths, avail: Math.floor(row.getBoundingClientRect().width) };
            if (!sameFit(last.current, fit)) {
                last.current = fit;
                onMeasure(fit);
            }
        };
        measure();
        const ro = new ResizeObserver(measure);
        if (rowRef.current != null) {
            ro.observe(rowRef.current);
        }
        return () => ro.disconnect();
    }, [allKey]);
    return (
        // One line, as wide as the box it sits over: the chips that fit whole (fitChips), the first always, which alone
        // too wide ends in … (its whole text is in its tooltip and, once Tab picks it, in the box's line: pickedHint).
        // The hidden copy under it holds every chip at its whole width, for the measure.
        <motion.div {...part} data-chat-suggest="" className="relative mb-2 min-w-0">
            <div
                ref={measureRef}
                aria-hidden
                className="pointer-events-none invisible absolute left-0 top-0 flex h-0 w-[4000px] items-start gap-1.5 overflow-hidden"
            >
                {all.map((c) => {
                    const mark = chipIcon(c);
                    return (
                        <div key={c.text} data-chat-suggest-measure={c.text} className="flex max-w-[340px] flex-none">
                            <Chip
                                icon={mark != null ? SUGGEST_ICONS[mark] : undefined}
                                label={c.text}
                                onClick={() => {}}
                                data={{}}
                            />
                        </div>
                    );
                })}
            </div>
            <div ref={rowRef} className="flex min-w-0 flex-nowrap items-center gap-1.5">
                <AnimatePresence initial={false}>
                    {chips.map((c) => {
                        const ticks = c.kind === "done" && c.chunk != null;
                        const goes = c.kind === "next" && c.chunk != null && canGoOn;
                        const mark = chipIcon(c);
                        // what a click sends: the judge's added chip says more than its label (ChatChip.send)
                        const sends = c.send ?? c.text;
                        return (
                            <motion.div key={c.text} {...part} className="min-w-0 max-w-[340px] shrink">
                                <Chip
                                    icon={mark != null ? SUGGEST_ICONS[mark] : undefined}
                                    label={c.text}
                                    picked={c.text === picked}
                                    armed={c.text === armed}
                                    title={
                                        (c.text === armed
                                            ? `Send “${sends}” in place of the text in the box · Esc keeps your text`
                                            : c.kind === "close"
                                              ? "Its work is committed: close this agent, as the header's ✓ Close does"
                                              : ticks
                                                ? `Mark “${c.chunk}” done and move on to the next chunk`
                                                : goes
                                                  ? `Move this agent to “${c.chunk}” and send “${c.text}”`
                                                  : `Send “${sends}”`) +
                                        (c.text === quick && c.text !== armed ? ` · ${quickKeyLabel()}` : "")
                                    }
                                    quickKey={c.text === quick ? quickKeyLabel() : undefined}
                                    match={matches.get(c.text) ?? undefined}
                                    faded={anyMatch && matches.get(c.text) == null && c.text !== picked}
                                    onClick={() => onActivate(c)}
                                    data={{
                                        "data-chat-suggest-chip": c.source,
                                        "data-chat-suggest-kind": c.kind,
                                        // the judge's pick, drawn with the scale and first in the row
                                        ...(c.judged === true ? { "data-chat-suggest-judged": "" } : {}),
                                    }}
                                />
                            </motion.div>
                        );
                    })}
                </AnimatePresence>
            </div>
        </motion.div>
    );
}

// the key that takes the first suggested reply from an empty box (isSendNowKey's)
function quickKeyLabel(): string {
    return isMacOS() ? "⌘↵" : "Ctrl+↵";
}

// a suggested reply's chip, shared with the council's boxes (councilchat.tsx ComposerAsks)
export function Chip({
    icon: Icon,
    label,
    title,
    picked = false,
    armed = false,
    quickKey,
    match,
    faded = false,
    onClick,
    data,
}: {
    icon?: LucideIcon;
    label: string;
    title?: string;
    /** the part of the label the box's text matches (chatsuggest.ts chipMatch), drawn in the accent */
    match?: { start: number; end: number };
    /** the box's text matches other chips but not this one: drawn faint, still there and still taken by a click */
    faded?: boolean;
    /** Tab picked it: lit, with the Enter key that takes it */
    picked?: boolean;
    /** taking it would replace the typed text: it says so in warning colours, and taking it again sends */
    armed?: boolean;
    /** the key that takes it from an empty box (Cmd+Enter on the row's first chip), drawn faint while it is not picked */
    quickKey?: string;
    onClick: () => void;
    data: Record<`data-${string}`, string>;
}) {
    return (
        <button
            type="button"
            {...data}
            data-chat-suggest-picked={picked ? "" : undefined}
            data-chat-suggest-armed={armed ? "" : undefined}
            data-chat-suggest-match={match != null ? "" : undefined}
            data-chat-suggest-faded={faded ? "" : undefined}
            title={title}
            onClick={onClick}
            className={cn(
                "flex h-[28px] min-w-0 max-w-[min(340px,100%)] cursor-pointer items-center gap-1.5 rounded-full border pl-[11px] text-[12.5px] transition-[color,background-color,border-color,opacity] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                faded && "opacity-40 hover:opacity-100",
                armed
                    ? "border-warning bg-warning/10 pr-[5px] text-primary ring-2 ring-warning/30"
                    : picked
                      ? "border-accent bg-accentbg pr-[5px] text-primary ring-2 ring-accent/35"
                      : cn(
                            match != null
                                ? "border-accent/70 bg-surface text-primary hover:border-accent"
                                : "border-edge-mid bg-surface text-secondary hover:border-edge-strong hover:text-primary",
                            quickKey != null ? "pr-[5px]" : "pr-[11px]"
                        )
            )}
        >
            {Icon != null && !armed ? <Icon size={13} strokeWidth={1.8} aria-hidden className="flex-none" /> : null}
            {armed ? <span className="flex-none text-warning">Replace &amp; send</span> : null}
            <span className="min-w-0 truncate">
                {armed ? (
                    `“${label}”`
                ) : match != null && match.end > match.start ? (
                    <>
                        {label.slice(0, match.start)}
                        <span data-chat-suggest-hit="" className="font-semibold text-accent">
                            {label.slice(match.start, match.end)}
                        </span>
                        {label.slice(match.end)}
                    </>
                ) : (
                    label
                )}
            </span>
            {picked || armed ? (
                <kbd
                    aria-label="Enter"
                    className={cn(
                        "inline-flex h-[18px] min-w-[18px] flex-none items-center justify-center rounded-[6px] border px-1 font-mono text-[11px]",
                        armed
                            ? "border-warning/60 bg-warning/20 text-primary"
                            : "border-accent-500 bg-accent-900 text-accent-50"
                    )}
                >
                    ↵
                </kbd>
            ) : quickKey != null ? (
                <kbd
                    aria-label={quickKey}
                    data-chat-suggest-quick=""
                    className="inline-flex h-[18px] flex-none items-center rounded-[6px] border border-edge-mid px-1 font-mono text-[11px] text-muted"
                >
                    {quickKey}
                </kbd>
            ) : null}
        </button>
    );
}
