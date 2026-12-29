// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A Claude agent's conversation as chat draws it (the agent-chat document-view board, Main.dc.html): your messages as
// bubbles on the right, a prompt arcterm typed (a run's launch prompt, a wake, a message from another agent) as an
// outlined card naming who sent it, and everything the agent said and did between two of them as a document column: its
// prose as Markdown with no bubble and no avatar, and between the paragraphs a stretch of tools as one plain "Worked for
// 38s · 5 tools" line that opens to one step line per call (chatstepsview.tsx), and the files that work edited as a chip
// each that opens its diff. Your prompt pins to the top once it scrolls away (pinnedpromptbar.tsx), as in the live feed.
// The items are chatmodel.ts's; the pieces shared with the other transcript views (a diff body, the compaction and
// interruption markers) are narrationtimeline.tsx's.
// Only the last CHAT_RENDER_STEP items are drawn at first; "Show earlier" draws CHAT_EARLIER_TURNS more of your turns,
// asking the caller for earlier entries when fewer are loaded. The place the reader left it is kept under `placeId`, and
// how far up they drew it, which a mount again draws back to (transcriptplace.ts).
// A row that arrives at the tail, or a part that lands in a row already there, opens its height on the spring instead of
// shoving what is above it (Arriving, chatarrival.ts); what is drawn at once (the first load, Show earlier, a restored place)
// never animates.
// The agent's brainstorm shows here as well (chatbrainstormcard.tsx and its siblings): the card it ends with (the question it
// waits on, Confirm the design, the builder check, the run) is a row after the last row, which opens and leaves on the
// spring, and each of your messages that is a line Arc sent draws in place of its bubble by what the line was: an answer
// or a step as its ✓ row, an action line (confirm, edit, keep…) as nothing at all (chatbrainstorm.ts pairs them by the
// record of what Arc sent). Chat never switches to the Brainstorm tab for it; the card's button does that.
// Three moments of the agent's reply draw as cards of their own, where they happened (docs/superpowers/specs/2026-11-12-chat-
// verdict-handoff-design.md): a reviewer's verdict (chatverdictcard.tsx: ticks and Fix / Skip while it waits on you), the plan
// handoff (chathandoffcard.tsx: a ✓ row once answered, the card itself lives in the dock while the agent asks), and every run
// the conversation started (chatruncard.tsx: at the `wsh runs start` call that started it, the rest at the end while they go
// on and at their run-ended message once over). Each folds in place into its ✓ row. Their modes and places are the pure models' (chatverdict.ts, chatruncards.ts); this file reads the
// stores they need and keeps an item's element only while everything its cards draw from is the same (DrawnItem.cards).
// Two more moments draw the same way (docs/superpowers/specs/2026-11-14-chat-council-design.md): a council the agent started
// with `wsh council start` (chatcouncilcard.tsx: a card at the end of the conversation, after the runs, live while it is
// queued, running or waits on you, and its ended card where it ended once it is over; chatcouncil.ts places it; the
// agent's summary of its report draws in a council panel, chatcouncil.ts councilReports) and a Doc review ask (chatdocreviewcard.tsx:
// the card is the dock's while the agent asks, and the ✓ row it folds into stands in place once answered).
// Boards draw here as well (docs/superpowers/specs/2026-11-19-kael-boards-design.md): a turn that ran `wsh board draw` ends in
// a card for each board it drew on (chatboardcard.tsx: the board's name, its shapes, `drawing…` while the drawer works, Open),
// and a message of yours that a board forwarded (boardforwardmarker.ts) draws a `from <board> · on <shapes>` chip over its
// bubble, the marker line hidden (chatboard.ts).

import { CopyButton } from "@/app/element/copybutton";
import { MOTION } from "@/app/element/motiontokens";
import { pageHidden, trackRun } from "@/app/element/pagehidden";
import { SkeletonLine } from "@/app/element/skeleton";
import { animateStyle } from "@/app/element/stylerun";
import { Tooltip } from "@/app/element/tooltip";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { getApi } from "@/app/store/global";
import { parseBoardForward } from "@/app/view/boards/boardforwardmarker";
import { openOrPeek } from "@/app/view/jarvis/openref";
import { useChatStudy } from "@/app/view/study/chatstudystore";
import {
    ChatListenContext,
    ListenSlot,
    chatStudyAfter,
    chatStudyBefore,
    useChatListen,
} from "@/app/view/study/chatstudyview";
import { isWindows } from "@/util/platformutil";
import { cn, fireAndForget } from "@/util/util";
import { atom, useAtomValue, type Atom } from "jotai";
import {
    ArrowRight,
    ArrowUpRight,
    ChevronDown,
    ChevronRight,
    Diamond,
    Flag,
    GitFork,
    MailOpen,
    MessageCircle,
    Scale,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
    createContext,
    memo,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
    type ReactNode,
} from "react";
import { parseMarks } from "../../../../claude/skim-mod/hooks/highlight-core";
import { getProcExitAtom } from "./agentcontrollerstore";
import { agentDiffScope, openDiff } from "./agentdiffnav";
import { openFileInPanel, railPanelsAtom, toggleRailSummary } from "./agentrailstore";
import { railSummaryShown } from "./agentrailtabs";
import type { AgentsViewModel } from "./agents";
import {
    conversationText,
    isNearBottom,
    projectOf,
    type AgentEntry,
    type AgentVM,
    type BtwAnswer,
    type ShellResult,
} from "./agentsviewmodel";
import { plainText } from "./ansitext";
import { backgroundActivity, holdsTurnOpen, withSubagents } from "./bgactivity";
import { answeredRowsByNumber, procExited, talkInRail, type HistoryRow } from "./brainstormmodel";
import { shownBrainstormFile, type BrainstormState } from "./brainstormstore";
import { ChatAgentAnswerCard, ChatAgentSendCard, SentMarkdown } from "./chatagentsendcard";
import { arrivalFrom, drawnStill, tailArrivals } from "./chatarrival";
import { ChatAskCard } from "./chataskcard";
import { boardsDrawn, nameKey, newestBoardCards, wordsOf } from "./chatboard";
import { ChatBoardCard, ChatBoardChip } from "./chatboardcard";
import { pairAnswers, railPointerLine, type ChatCard, type PairedAnswer, type SentAnswer } from "./chatbrainstorm";
import {
    ChatBrainstormAnswered,
    ChatBrainstormBuilderAnswered,
    ChatBrainstormCard,
    ChatBrainstormRailLine,
    ChatBrainstormStepDone,
    useRailShowsBrainstorm,
} from "./chatbrainstormcard";
import { CardSlot, FOCUS_RING } from "./chatbrainstormparts";
import { ChatBrainstormRunDone, ChatBrainstormRunRow, useDoneRuns } from "./chatbrainstormrun";
import { brainstormAnswersAtom } from "./chatbrainstormstore";
import { answerMessages, answeredText, pairedHidden } from "./chatbrainstormwire";
import { isBtwLink, itemAfter, lastItemKey, sameBtwChats, withBtwLinks } from "./chatbtwlink";
import { turnCanvas, turnReveal, type TurnCanvas } from "./chatcanvaspeek";
import { ChatCanvasPeekCard } from "./chatcanvaspeekcard";
import { councilEndedOnce, councilReports, placeCouncilCards } from "./chatcouncil";
import { ChatCouncilCard, ChatCouncilEnded, ChatCouncilSummary } from "./chatcouncilcard";
import { useChatCouncils, useCouncilsEndedOnce } from "./chatcouncilstore";
import { ChatDocReviewCard, ChatDocReviewDone } from "./chatdocreviewcard";
import { useChatDriftWatch } from "./chatdriftwatch";
import { earlierAction, readerScrolls } from "./chatearlier";
import { ChatFileCards } from "./chatfilecards";
import { splitAttachments } from "./chatfiles";
import { foldStateOf, foldStoreKey, foldTurns, foldsDrawn, withoutLifted, type Fold } from "./chatfold";
import { foldView, type FoldView } from "./chatfoldmotion";
import { moveFolds, type FoldMember, type FoldRun } from "./chatfoldrun";
import { openFold as openTurnFold, toggleFold as toggleTurnFold, useOpenFolds } from "./chatfoldstore";
import { canForkInChat, forkPointOfProse, forkPointOfYou, type ForkPoint } from "./chatfork";
import { forkFromChat } from "./chatforkaction";
import { ChatHandoffCard, ChatHandoffDone } from "./chathandoffcard";
import { holdScroll, noteHold, type Hold } from "./chathold";
import { ChatInitiativeHost, InitiativeMessageCards } from "./chatinitiativecard";
import { openMessageCard, useMessageCards } from "./chatinitiativestore";
import { sameChatItem, samePart } from "./chatitemeq";
import { judgeKeysByItem } from "./chatjudge";
import { ChatJudgeLine } from "./chatjudgeline";
import { judgeReplyParts, lastReplyOf } from "./chatjudgereply";
import { linkAt } from "./chatlink";
import { liveTexts, withLiveReply, type LiveReply } from "./chatlive";
import { withLostBash, type LostBash } from "./chatlostbash";
import {
    CHAT_EARLIER_TURNS,
    agentWentOn,
    chatItems,
    earlierTurnStart,
    shownItems,
    type AgentPart,
    type ChatItem,
    type ChatMarker,
    type SlashCommandParts,
} from "./chatmodel";
import { ChatPairHost } from "./chatpairblock";
import { ChatPairMarkLine, pairBarAttrs, pairBarClass, pairTintClass, useAgentPairViews } from "./chatpairmark";
import { PairRelayView, WithheldReplyCard } from "./chatpairrelay";
import { btwQuestion } from "./chatpending";
import { pictureMenuItems } from "./chatpictureaction";
import { ChatPlanReview } from "./chatplanreview";
import {
    centreRange,
    clearQuoteSource,
    closedFoldAt,
    flagMissing,
    openFold,
    paintQuoteSource,
    quoteAt,
    rangeOfProbe,
    scrollToTurn,
} from "./chatquotejump";
import { ChatQuoteMenu } from "./chatquotemenu";
import { findQuoteSource } from "./chatquotesource";
import { rowDrawn, shownRowBottom } from "./chatrows";
import { ChatRunCard } from "./chatruncard";
import {
    itemTimes,
    pairRunEnded,
    placeRunCards,
    placeTrailingRuns,
    type RunCardSlot,
    type RunEnded,
} from "./chatruncards";
import { minuteNow, sentAgo, sentAtTitle, subscribeMinute } from "./chatsentago";
import { withMarks } from "./chatskim";
import { useSkimFold } from "./chatskimstore";
import { agentNow, placeStepLists, stepsPartKey } from "./chatsteplist";
import { ChatStepsHost, StepList, StepsPart } from "./chatsteplistview";
import { foreignPathGuesses, turnFileAbs, turnFileDiff, turnFiles, type TurnFile } from "./chatsteps";
import { ChatSteps, useAgentSubagents } from "./chatstepsview";
import { recentPrompts, writesVietnamese } from "./chatsuggest";
import { chatJudgeAtom } from "./chatsuggeststore";
import { TaggedPromptText } from "./chattagblock";
import { ChatTurnFiles } from "./chatturnfiles";
import { useUnreadChatTurns, useUnreadReading, type ChatUnread } from "./chatunread";
import { VERDICT_TOPIC, verdictMode, type VerdictMode } from "./chatverdict";
import { ChatVerdictCard } from "./chatverdictcard";
import { useChatWidthHold } from "./chatwidthhold";
import {
    drawnCount,
    entryKey,
    itemAtEntry,
    itemHolding,
    keyIndex,
    openWindow,
    stableKey,
    startsAtEntry,
    windowOnItems,
} from "./chatwindow";
import { CommandBadge } from "./commandbadge";
import { CommandOutput, ShellCommand } from "./commandtext";
import { CouncilText } from "./councilchat";
import { firstExistingFile } from "./filetabload";
import { newestReplyCard, roundFolds } from "./judgefold";
import { useFoldedRounds } from "./judgefoldstore";
import { sessionIdFromTranscript } from "./launch";
import { machineServersReadingAtom } from "./machineserversstore";
import { CompactionDivider, InterruptedDivider, PromptImages, TaskNotificationRow } from "./narrationtimeline";
import { placePairLists, withoutPairBlocks } from "./pairblocks";
import { JudgeReplyMenu } from "./pairjudgemenu";
import { judgeNameOf, pairMarks, replyFirstLine, roundStartOf, type PairMarkLine } from "./pairmark";
import { canPair } from "./pairmodel";
import { quoteLine } from "./pairpanemodel";
import { usePairOf } from "./pairstore";
import { pinnedLabel } from "./pinnedlabel";
import { PinnedPromptBar, scrollParent, usePinnedPrompt } from "./pinnedpromptbar";
import { projectsAtom } from "./projectsstore";
import { opensRailSummary } from "./railcompaction";
import { railVisibleAtom } from "./railstore";
import { agentProject } from "./runlineage";
import { useConversationRuns } from "./runoriginstore";
import { runQueueAtom, runQueueStartedAtom, useRunQueueFeed } from "./runqueuestore";
import { showSideChat, useSideChats } from "./sidechatstore";
import { FOLLOW_TAIL_EVENT, tailEventAfterJump } from "./sticktobottom";
import { backgroundTasksAtomFor, compactionsAtomFor, openSubagent, subagentsAtomFor } from "./subagentsstore";
import {
    anchorIndex,
    anchorOf,
    drawnFrom,
    firstItemBelow,
    keepDrawnFrom,
    keepTranscriptPlace,
    layoutPerScreenPx,
    transcriptPlace,
} from "./transcriptplace";
import { markTurnsUnread, noteUnreadOpenedAt, takeUnreadOpen, unreadOpenedAt } from "./unreadagentsstore";
import { chatTurns, returnsToKeptPlace, turnsFromItem, unreadRuleLabel, unreadTurns } from "./unreadturns";
import { WorkedLine } from "./workedline";

/** A sent card shows this many of its lines until it is opened. */
const SENT_FOLD_LINES = 3;

// The agent's prose: 14px on a 1.65 line (1.5 packed Vietnamese's stacked marks against the line above;
// tailwindsetup.css sets its paragraphs 10px apart), and its headings 15px at weight 600 (the Markdown sheet sets them at 1em; its rules
// are outside Tailwind's layers, which win over a plain utility, so the size and the line are `!`). The rail's side chat
// draws its answers with it too (railaskpane.tsx)
export const CHAT_PROSE = [
    "text-[14px] leading-[1.65] text-ink-hi",
    "[&_h1]:text-[15px]! [&_h2]:text-[15px]! [&_h3]:text-[15px]! [&_h4]:text-[15px]!",
    "[&_h1]:font-semibold! [&_h2]:font-semibold! [&_h3]:font-semibold! [&_h4]:font-semibold!",
    "[&_h1]:leading-[1.4]! [&_h2]:leading-[1.4]! [&_h3]:leading-[1.4]! [&_h4]:leading-[1.4]!",
].join(" ");
// the same one step down the ink ramp (DESIGN.md's contrast steps), for the replies of a folded turn that was opened
const PROSE_MUTED = CHAT_PROSE.replace("text-ink-hi", "text-secondary");

// The /btw chats whose links Chat draws. A chat changes with every step of its answer and its link only when it starts, so
// the array it had stands while the links are the same: the conversation is not rebuilt for each step of an answer.
const NO_BTW_CHATS: SideChatThread[] = [];
function useBtwChats(blockId: string | undefined): SideChatThread[] {
    const chats = useSideChats(blockId);
    const kept = useRef(NO_BTW_CHATS);
    if (!sameBtwChats(kept.current, chats)) {
        kept.current = chats;
    }
    return kept.current;
}

function Caret({ open }: { open: boolean }) {
    const Icon = open ? ChevronDown : ChevronRight;
    return <Icon size={11} strokeWidth={2.2} aria-hidden className="shrink-0" />;
}

// Copy in the gap under a bubble's bottom edge (the bubble keeps a margin that holds it), shown while the bubble is hovered or the button has focus (the bubble is `group`).
// Beside it, Add to initiative… (`onAddInitiative`, given only in a live Claude agent's Chat: opens an initiative card
// from this message, chatinitiativecard.tsx) and Fork from here (`onFork`, given only where the item points at a
// transcript record of a forkable session), and under a reply ⚖ Judge this reply (`judgeFrom`: the record uuid the pair
// starts from, "" for the agent's latest; given only on the parts chatjudgereply.ts names), and last, under the last text of
// an English study reply, Listen (`listenFrom`, chatstudyview.tsx ListenSlot). The row stays drawn while the menu of its ⚖ is
// open and while its Listen reads. When the message has a time (`at`), the row says how long ago it was sent (SentAgo): at
// its start under your bubble, at its end under a reply, so it sits on the outer side of the buttons either way.
function BubbleCopy({
    text,
    align,
    at,
    onFork,
    onAddInitiative,
    judgeFrom,
    unreadFrom,
    listenFrom,
}: {
    text: string;
    align: "left" | "right";
    at?: number;
    onFork?: () => void;
    onAddInitiative?: () => void;
    judgeFrom?: string;
    // the item key of an agent reply: Mark unread from here (MarkUnreadContext) on its turn
    unreadFrom?: string;
    // the item key of an agent reply, on its last text: Listen when study keeps it (ChatListenContext)
    listenFrom?: string;
}) {
    return (
        <div
            data-chat-copy
            className={cn(
                "absolute top-full z-10 mt-0 flex items-center rounded-md bg-surface opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 has-[[data-chat-judge-reply][aria-expanded=true]]:opacity-100 has-[[data-chat-study-listen][aria-pressed=true]]:opacity-100 motion-reduce:transition-none",
                align === "left" ? "left-1" : "right-1"
            )}
        >
            {at != null && align === "right" ? <SentAgo at={at} /> : null}
            <CopyButton title="Copy" content={text} className="p-1 text-[12px]" />
            {onAddInitiative ? (
                <button
                    type="button"
                    data-chat-add-initiative
                    title="Add to initiative…"
                    aria-label="Add to initiative…"
                    onClick={onAddInitiative}
                    className="cursor-pointer rounded p-1 text-[12px] text-muted hover:bg-hover hover:text-ink-mid"
                >
                    <Flag size={12} strokeWidth={2} aria-hidden />
                </button>
            ) : null}
            {onFork ? (
                // the two-line tooltip of the 2026-11-12 reference: what it does, then that this session stays as it is
                <Tooltip
                    placement="top"
                    divClassName="flex"
                    hideOnClick
                    content={
                        <div data-chat-fork-tip className="flex max-w-[260px] flex-col gap-[2px] py-[2px]">
                            <span className="font-semibold">Fork from here</span>
                            <span className="text-muted">
                                Starts a new session from this point. This one stays as it is.
                            </span>
                        </div>
                    }
                >
                    <button
                        type="button"
                        data-chat-fork
                        aria-label="Fork from here"
                        onClick={onFork}
                        className="cursor-pointer rounded p-1 text-[12px] text-muted hover:bg-hover hover:text-ink-mid"
                    >
                        <GitFork size={12} strokeWidth={2} aria-hidden />
                    </button>
                </Tooltip>
            ) : null}
            {unreadFrom !== undefined ? <MarkUnreadButton itemKey={unreadFrom} /> : null}
            {judgeFrom !== undefined ? <JudgeReplyButton from={judgeFrom} /> : null}
            {listenFrom !== undefined ? <ListenSlot itemKey={listenFrom} /> : null}
            {at != null && align === "left" ? <SentAgo at={at} /> : null}
        </div>
    );
}

// "3 minutes ago" in the row under a message, the full date and time on hover. It reads the shared minute clock
// (chatsentago.ts), not the item: an item's element is kept while the item is unchanged, and the label must still move on.
function SentAgo({ at }: { at: number }) {
    const now = useSyncExternalStore(subscribeMinute, minuteNow);
    return (
        <span
            data-chat-sent-ago
            title={sentAtTitle(at)}
            className="select-none whitespace-nowrap px-1.5 text-[11px] text-muted tabular-nums"
        >
            {sentAgo(at, now)}
        </span>
    );
}

// Mark unread from here, under an agent's reply: the agent's unread count (the badge on its row) becomes this turn and
// every later one, and stays so until you scroll or leave it (unreadagentsstore.ts markTurnsUnread). The conversation gives the
// press through a context, as ⚖ does, since an item's element is kept while the item is unchanged.
const MarkUnreadContext = createContext<((itemKey: string) => void) | null>(null);

function MarkUnreadButton({ itemKey }: { itemKey: string }) {
    const mark = useContext(MarkUnreadContext);
    if (mark == null) {
        return null;
    }
    return (
        <button
            type="button"
            data-chat-mark-unread
            title="Mark unread from here"
            aria-label="Mark unread from here"
            onClick={() => mark(itemKey)}
            className="cursor-pointer rounded p-1 text-[12px] text-muted hover:bg-hover hover:text-ink-mid"
        >
            <MailOpen size={12} strokeWidth={2} aria-hidden />
        </button>
    );
}

// What ⚖ Judge this reply reads from the conversation's host (JudgeReplyHost): whether the agent is in a pair that has not
// ended, which button's menu is open, and the press. It comes through a context, not through the item's props, because an
// item's element is kept while the item is unchanged (DrawnItem): a pair starting or ending, or a menu opening, must reach
// the buttons in elements that are not drawn again.
type JudgeReplyCtl = {
    paired: boolean;
    expanded: HTMLElement | null;
    press: (anchor: HTMLElement, from: string) => void;
};
const JudgeReplyContext = createContext<JudgeReplyCtl | null>(null);

// ⚖ Judge this reply, in the row under a reply after Fork (a hover or focus away, like the buttons beside it). It opens the
// judge menu at itself, and the pair that menu starts is from this reply. While the agent is in a pair that has not ended it
// is dimmed and does nothing (an agent is in at most one pair, and a second judge is the header's +): aria-disabled, not
// disabled, so the keys still reach it and its tooltip says why.
function JudgeReplyButton({ from }: { from: string }) {
    const judge = useContext(JudgeReplyContext);
    const [button, setButton] = useState<HTMLButtonElement | null>(null);
    if (judge == null) {
        return null;
    }
    const running = judge.paired;
    const open = button != null && judge.expanded === button;
    return (
        <button
            ref={setButton}
            type="button"
            data-chat-judge-reply
            aria-label="Judge this reply"
            aria-haspopup={running ? undefined : "menu"}
            aria-expanded={running ? undefined : open}
            aria-disabled={running ? true : undefined}
            title={
                running
                    ? "A judge round is running: Unpair or let the round end"
                    : "Judge this reply: another agent reads it and answers it"
            }
            onClick={(e) => {
                if (!running) {
                    judge.press(e.currentTarget, from);
                }
            }}
            className={cn(
                "rounded p-1 text-[12px] text-muted",
                running ? "cursor-default opacity-40" : "cursor-pointer hover:bg-hover hover:text-ink-mid",
                open && "bg-hover text-ink-mid"
            )}
        >
            <Scale size={12} strokeWidth={2} aria-hidden />
        </button>
    );
}

// The conversation's one judge menu, and what the ⚖ buttons read. The menu is drawn here, once, and anchored at the
// pressed button (JudgeReplyMenu keeps the last anchor while it leaves); a menu left open belongs to neither the next agent
// nor a pair that has just started, so both close it.
function JudgeReplyHost({ model, agent, children }: { model: AgentsViewModel; agent: AgentVM; children: ReactNode }) {
    const paired = usePairOf(agent.id) != null;
    const project = agentProject(useAtomValue(model.lineageAtom), useAtomValue(model.agentsAtom), agent);
    const [menu, setMenu] = useState<{ anchor: HTMLElement | null; from: string; open: boolean }>({
        anchor: null,
        from: "",
        open: false,
    });
    useEffect(() => setMenu((m) => (m.open ? { ...m, open: false } : m)), [agent.id, paired]);
    const press = useCallback(
        (anchor: HTMLElement, from: string) =>
            setMenu((m) => (m.open && m.anchor === anchor ? { ...m, open: false } : { anchor, from, open: true })),
        []
    );
    const ctl = useMemo(
        () => ({ paired, expanded: menu.open ? menu.anchor : null, press }),
        [paired, menu.open, menu.anchor, press]
    );
    return (
        <JudgeReplyContext.Provider value={ctl}>
            {children}
            <JudgeReplyMenu
                model={model}
                worker={agent}
                project={project}
                from={menu.from}
                open={menu.open}
                anchor={menu.anchor}
                onClose={(refocus) => {
                    setMenu((m) => (m.open ? { ...m, open: false } : m));
                    if (refocus) {
                        menu.anchor?.focus({ preventScroll: true });
                    }
                }}
            />
        </JudgeReplyContext.Provider>
    );
}

// What the agent said, as Markdown, with the sentences the skim mod marked highlighted (the terminal's own highlight, found
// by the hash of the stored text: chatskimstore.ts) while Chat's highlighter toggle is on. Its own component so the hook
// runs per part. The copy button and the context menu keep the text as stored, without marks. With the toggle and
// Settings → Appearance → Chat's fold switch on, a long reply folds as the skim mod folds it in the terminal (chatFold):
// its verdict and marked sentences, then Show more.
// memo: a reply still being written redraws its group on each tick, and the stored replies above it in the group have
// not changed
// `muted`: a reply of a folded turn the person opened (chatfold.ts), a step down the ink ramp so the answer under it leads
const ProseText = memo(function ProseText({ text, muted }: { text: string; muted?: boolean }) {
    const { marks, fold, open, toggle } = useSkimFold(text);
    const full = useMemo(() => withMarks(text, marks), [text, marks]);
    const folded = fold != null && !open;
    return (
        <>
            <CouncilText
                text={folded ? fold.short : full}
                className={muted ? PROSE_MUTED : CHAT_PROSE}
                refs
                commands
                sections
            />
            {fold != null ? (
                <button
                    type="button"
                    data-chat-fold={folded ? "folded" : "open"}
                    aria-expanded={!folded}
                    onClick={toggle}
                    className="mt-1 flex cursor-pointer items-center gap-1 text-[12px] text-muted hover:text-primary"
                >
                    <Caret open={!folded} />
                    {folded ? `Show more · ${fold.lines} lines` : "Show less"}
                </button>
            ) : null}
        </>
    );
});

// a reply still being written (chatlive.ts): its marks are still in it, so they are read from it rather than from the
// skim mod's store, which keeps them only once the reply is stored; never folded, since it is still growing
function LiveProseText({ text }: { text: string }) {
    const full = useMemo(() => {
        const { clean, marks } = parseMarks(text);
        return withMarks(clean, marks);
    }, [text]);
    return <CouncilText text={full} className={CHAT_PROSE} refs commands sections />;
}

// the context menu of one bubble: Copy text and Copy conversation, with `initiative` (the text an initiative card opens
// with: a prose part's, or your own message's without the files it carried; given only in a live Claude agent's Chat)
// Add to initiative…, and with a fork point, Fork from here
type CopyMenu = (text: string, fork?: ForkPoint | null, initiative?: string | null) => (e: React.MouseEvent) => void;

// a slash command or skill you sent, as the box drew it: its pill (commandbadge.tsx) and its args after it in plain sans text,
// wrapping when they are long. It is the content of your command bubble, the header of CommandCard, and the header of the
// pending copy of a panel command (chatpane.tsx PendingCommand), so the three cannot drift: `className` is the padding of
// the one it sits in. The bubble the pill is on is the caller's. Its attribute is `data-chat-slash-line`, never the one
// the `/` menu's list carries (slashmenu.tsx): the older agent-chat steps find that menu by it, unscoped.
export function SlashLine({ slash, className }: { slash: SlashCommandParts; className?: string }) {
    return (
        <div
            data-chat-slash-line
            className={cn("flex flex-wrap items-center gap-2 text-[13.5px] leading-[1.55]", className)}
        >
            <CommandBadge name={slash.name} skill={slash.isSkill} className="h-[22px]" />
            {slash.args !== "" ? (
                <span data-chat-slash-args className="min-w-0 text-primary [overflow-wrap:anywhere]">
                    {slash.args}
                </span>
            ) : null}
        </div>
    );
}

// a command you ran, as one card: the command as you typed it, then what it printed under a rule, stderr in red, scrolling
// past 200 px, as the TUI draws it under its line. A bash-mode one (`! cmd`, `bash`) leads with the `!` in the accent and,
// before its output lands, is the command alone; a slash command has a card only once it printed something, or (`terminal`)
// when its panel showed on Claude Code's own screen, which the card says with a way there (`onOpenTerminal`, when the
// agent is live). A slash command or skill, given as `slash`, opens with its pill and its args in sans (SlashLine) in place
// of the mono line; what Copy takes is `command` either way.
// `note` is a muted line under it, as the status of a `!` run made while the agent slept ("Ran while asleep · exit 1"),
// and `actions` sit at that line's end (chatpane.tsx's asleep runs: Ask agent to fix, ×).
export function CommandCard({
    command,
    slash,
    bash,
    shell,
    terminal,
    onOpenTerminal,
    note,
    noteTone,
    actions,
    onContextMenu,
}: {
    command: string;
    slash?: SlashCommandParts;
    bash?: boolean;
    shell?: ShellResult;
    terminal?: boolean;
    onOpenTerminal?: () => void;
    note?: ReactNode;
    noteTone?: "error";
    actions?: ReactNode;
    onContextMenu?: CopyMenu;
}) {
    const printed = shell != null && (shell.output !== "" || shell.error !== "");
    // what Copy takes: the command and what it printed, as the terminal shows them (its colours left out)
    const copyText = [bash ? `! ${command}` : command, plainText(shell?.output ?? ""), plainText(shell?.error ?? "")]
        .filter((s) => s !== "")
        .join("\n");
    return (
        <div
            data-chat-you
            data-chat-command
            data-chat-shell={bash ? "" : undefined}
            onContextMenu={onContextMenu?.(copyText)}
            className="group relative mb-1 max-w-[75%] min-w-[220px] self-end"
        >
            <div className="flex flex-col overflow-hidden rounded-[12px] border border-edge-mid bg-surface-raised">
                {slash != null && !bash ? (
                    <SlashLine slash={slash} className="px-[14px] py-[8px]" />
                ) : (
                    <div className="flex items-baseline gap-2 px-[14px] py-[8px] font-mono text-[12.5px] text-primary [overflow-wrap:anywhere]">
                        {bash ? (
                            <span aria-label="bash" className="flex-none select-none font-semibold text-accent">
                                !
                            </span>
                        ) : null}
                        {/* a `!` command in the shell's colours, as the box drew it while you typed it */}
                        <span className="min-w-0">{bash ? <ShellCommand command={command} /> : command}</span>
                    </div>
                )}
                {terminal ? (
                    <div
                        data-chat-command-terminal
                        className="flex items-center justify-between gap-3 border-t border-edge-faint px-[14px] py-[7px] text-[11.5px] text-muted"
                    >
                        <span>Opens in Terminal</span>
                        {onOpenTerminal != null ? (
                            <button
                                type="button"
                                onClick={onOpenTerminal}
                                className="cursor-pointer text-secondary hover:text-primary"
                            >
                                Show Terminal
                            </button>
                        ) : null}
                    </div>
                ) : null}
                {shell != null ? (
                    <div
                        data-chat-shell-output
                        className="max-h-[200px] overflow-auto border-t border-edge-faint bg-surface-code px-[14px] py-[8px] font-mono text-[11.5px] leading-[1.6] whitespace-pre-wrap [overflow-wrap:anywhere]"
                    >
                        {printed ? (
                            <>
                                {/* in colour, as an agent's command output is: its ANSI, its tones, Task's echoes */}
                                {shell.output !== "" ? (
                                    <div className="text-ink-mid">
                                        <CommandOutput command={command} output={shell.output} />
                                    </div>
                                ) : null}
                                {shell.error !== "" ? (
                                    <div className="text-error-soft">
                                        <CommandOutput command={command} output={shell.error} />
                                    </div>
                                ) : null}
                            </>
                        ) : (
                            <span className="font-sans text-muted">No output</span>
                        )}
                    </div>
                ) : null}
                {note != null || actions != null ? (
                    <div
                        data-chat-command-note
                        className="flex items-center justify-between gap-3 border-t border-edge-faint px-[14px] py-[6px] text-[11.5px]"
                    >
                        <span className={cn("min-w-0 truncate", noteTone === "error" ? "text-error" : "text-muted")}>
                            {note}
                        </span>
                        {actions != null ? <span className="flex flex-none items-center gap-3">{actions}</span> : null}
                    </div>
                ) : null}
            </div>
            <BubbleCopy text={copyText} align="right" />
        </div>
    );
}

// the arc mod's failure reasons are lowercase clauses (btw-core.ts forkFailure); the card shows one as a sentence
function asSentence(text: string): string {
    const t = text.trim();
    const capped = t.charAt(0).toUpperCase() + t.slice(1);
    return /[.!?]$/.test(capped) ? capped : `${capped}.`;
}

// a /btw you asked from Chat, as one card in Claude's column, since it is mostly an answer: your question as its header,
// the side answer the arc mod's fork of the session gave as Markdown under it, or why there is none; the btw tag's tip
// says Claude never reads it. `btw` null is the card while the fork still asks (chatpane.tsx PendingCommand), so the
// transcript's copy that takes its place changes only the body.
export function BtwCard({
    question,
    btw,
    onContextMenu,
}: {
    question: string;
    btw: BtwAnswer | null;
    onContextMenu?: CopyMenu;
}) {
    const copyText = btw == null ? null : "answer" in btw ? btw.answer : btw.failure;
    return (
        <div
            data-chat-command
            data-chat-btw
            data-chat-btw-state={btw == null ? "asking" : "answer" in btw ? "answered" : "failed"}
            onContextMenu={copyText != null && onContextMenu != null ? onContextMenu(copyText) : undefined}
            // overflow-clip, not -hidden: a code block in the answer pins its head to the transcript, not to this card
            // (codeblock.tsx), and min-w-0 keeps the card from growing to a long line, as -hidden did
            className="mb-1 flex min-w-0 flex-col self-stretch overflow-clip rounded-[12px] border border-edge-mid bg-surface-raised"
        >
            <div className="flex min-h-[38px] items-center gap-2 py-[6px] pr-[10px] pl-[16px]">
                <span
                    title="Not in the conversation: Claude doesn't read side answers"
                    className="flex-none rounded-[5px] border border-edge-strong bg-pill px-1.5 text-[11px] leading-[17px] font-medium text-muted"
                >
                    btw
                </span>
                <span className="min-w-0 flex-1 text-[13.5px] font-medium text-primary [overflow-wrap:anywhere]">
                    {question}
                </span>
                {btw != null && "answer" in btw ? (
                    <CopyButton title="Copy the side answer" content={btw.answer} className="p-1 text-[12px]" />
                ) : null}
            </div>
            <div className="flex flex-col gap-3 border-t border-edge-faint px-[16px] pt-[12px] pb-[16px]">
                {btw == null ? (
                    <div className="flex flex-col gap-[9px]">
                        <SkeletonLine className="h-[10px] w-[92%] rounded-[4px]" />
                        <SkeletonLine className="h-[10px] w-[70%] rounded-[4px]" />
                    </div>
                ) : "answer" in btw ? (
                    <CouncilText text={btw.answer} className="text-[13.5px] leading-[1.6] text-ink-hi" />
                ) : (
                    <div data-chat-btw-failure className="flex flex-col gap-1">
                        <span className="text-[12.5px] font-medium text-secondary">No side answer</span>
                        <span className="text-[12.5px] leading-[1.55] text-muted">{asSentence(btw.failure)}</span>
                    </div>
                )}
            </div>
        </div>
    );
}

// The line Chat keeps where you typed a /btw (chatbtwlink.ts): its question, and a press opens the side chat that holds
// the answer in the rail's Ask tab. It is a pill on the right, as your messages are, and muted: the answer is not part of
// this conversation, and Claude never reads it. A long question is cut to the pill's width.
function BtwLink({
    chatId,
    question,
    onOpen,
}: {
    chatId: string;
    question: string;
    onOpen?: (chatId: string) => void;
}) {
    return (
        <button
            type="button"
            data-chat-btw-link={chatId}
            aria-label={`Open the side chat: ${question}`}
            onClick={() => onOpen?.(chatId)}
            className={cn(
                "mb-1 flex h-[30px] max-w-[min(420px,100%)] min-w-0 cursor-pointer items-center gap-[7px] rounded-full border border-edge-mid bg-transparent px-[10px] text-[12px] text-muted",
                "transition-colors duration-[140ms] hover:border-edge-strong hover:text-secondary motion-reduce:transition-none",
                FOCUS_RING
            )}
        >
            <MessageCircle size={13} strokeWidth={1.8} aria-hidden className="flex-none" />
            <span className="flex-none font-mono text-[11px]">/btw</span>
            <span className="min-w-0 truncate text-secondary">{question}</span>
            <span className="flex-none">· side chat</span>
            <ChevronRight size={12} strokeWidth={1.8} aria-hidden className="flex-none" />
        </button>
    );
}

// your bubble's box, shared with the bubble that stands in for a message on its way (chatpane.tsx PendingBubble), so the
// transcript's copy taking its place draws nothing new. The copy button hangs in the gap under the bubble; the files ride
// over it, so nothing sits in that gap
export function youBubbleBox(): string {
    return "mb-1 max-w-full rounded-[16px] bg-surface-raised px-[14px] py-[9px] text-[13.5px] leading-[1.55] text-primary";
}

// your message: a bubble on the right, long ones clamped (PromptText, as userNeedsClamp says), what you pasted under it
function YouBubble({
    item,
    onContextMenu,
    onOpenTerminal,
    onFork,
    onAddInitiative,
    onOpenSideChat,
}: {
    item: Extract<ChatItem, { kind: "you" }>;
    onContextMenu: CopyMenu;
    onOpenTerminal?: () => void;
    // given where this session can fork: starts the fork from the message's own record (forkPointOfYou finds none for a
    // command, or a message with no uuid, and then it offers nothing)
    onFork?: (point: ForkPoint) => void;
    // given in a live Claude agent's Chat: opens an initiative card with the message's text (a command offers none)
    onAddInitiative?: (text: string) => void;
    // opens the side chat a /btw's link names, in the agent's Ask tab
    onOpenSideChat?: (chatId: string) => void;
}) {
    if ("command" in item && item.sideChat != null) {
        return <BtwLink chatId={item.sideChat.chatId} question={item.sideChat.question} onOpen={onOpenSideChat} />;
    }
    if ("command" in item && item.command.startsWith("! ")) {
        return (
            <CommandCard
                command={item.command.slice(2)}
                bash
                shell={item.shell}
                note={item.asleep ?? item.lost}
                onContextMenu={onContextMenu}
            />
        );
    }
    if ("command" in item && item.btw != null) {
        return (
            <BtwCard
                question={btwQuestion(item.command) ?? item.command}
                btw={item.btw}
                onContextMenu={onContextMenu}
            />
        );
    }
    if ("command" in item && (item.shell != null || item.terminal)) {
        return (
            <CommandCard
                command={item.command}
                slash={item.slash}
                shell={item.shell}
                terminal={item.terminal}
                onOpenTerminal={onOpenTerminal}
                onContextMenu={onContextMenu}
            />
        );
    }
    if ("command" in item) {
        // a slash command or skill is the pill the box drew and its args in sans; an item with no `slash` keeps the mono line
        return item.slash != null ? (
            <div
                data-chat-you
                data-chat-command
                onContextMenu={onContextMenu(item.command)}
                className="max-w-[75%] self-end rounded-[16px] bg-surface-raised px-[12px] py-[8px]"
            >
                <SlashLine slash={item.slash} />
            </div>
        ) : (
            <div
                data-chat-you
                data-chat-command
                onContextMenu={onContextMenu(item.command)}
                className="max-w-[75%] self-end rounded-[16px] bg-surface-raised px-[14px] py-[9px] font-mono text-[12.5px] text-primary [overflow-wrap:anywhere]"
            >
                {item.command}
            </div>
        );
    }
    // a question forwarded from a board is your words under a marker line (boardforwardmarker.ts): the line is not shown,
    // a chip over the bubble says where the question came from
    const forward = parseBoardForward(item.text);
    const words = forward != null ? forward.question : item.text;
    // the files and images you sent ride the message as trailing blocks of paths (chatfiles.ts); images show as pictures in
    // the bubble and files as cards over it (a pile from two on), not as the blocks that name them. The wrapper is the prompt the pinned bar and
    // the scenarios find, when the message says something (pinnedLabel): one of only pictures or files is no pin, so the
    // bar keeps the message before it rather than a "(picture)"
    const said = splitAttachments(words);
    const text = said.text.trim();
    const hasPictures = (item.images?.length ?? 0) > 0 || said.images.length > 0;
    const hasFiles = said.files.length > 0;
    const fork = onFork != null ? forkPointOfYou(item) : null;
    // the card opens with what you wrote, not the paths of the files and pictures that rode with it
    const initiative = onAddInitiative != null && text !== "" ? text : null;
    const bubble = (
        <div
            data-chat-you
            data-user-prompt={text !== "" ? "" : undefined}
            onContextMenu={onContextMenu(words, fork, initiative)}
            className="flex max-w-[75%] flex-col items-end gap-2 self-end"
        >
            {hasFiles ? <ChatFileCards paths={said.files} /> : null}
            {text !== "" || hasPictures ? (
                <div className={cn("group relative", youBubbleBox())}>
                    {text !== "" ? <TaggedPromptText text={text} /> : null}
                    {hasPictures ? <PromptImages images={item.images} paths={said.images} /> : null}
                    {/* the whole message, files and all, as the context menu copies it */}
                    {text !== "" ? (
                        <BubbleCopy
                            text={words}
                            align="right"
                            at={item.at}
                            onFork={fork != null ? () => onFork?.(fork) : undefined}
                            onAddInitiative={initiative != null ? () => onAddInitiative?.(initiative) : undefined}
                        />
                    ) : null}
                </div>
            ) : null}
        </div>
    );
    return forward != null ? (
        <>
            <ChatBoardChip forward={forward} />
            {bubble}
        </>
    ) : (
        bubble
    );
}

// a prompt arcterm typed: an outlined card on the right naming its sender, its lines in mono, folded past three. A message
// another agent sent heads with a link to that agent's conversation (ctrl-click peeks it)
function SentCard({ item, model }: { item: Extract<ChatItem, { kind: "sent" }>; model?: AgentsViewModel }) {
    const [open, setOpen] = useState(false);
    const folds = item.lines.length > SENT_FOLD_LINES;
    const lines = folds && !open ? item.lines.slice(0, SENT_FOLD_LINES) : item.lines;
    const tabId = item.tabId;
    const head = (
        <>
            <span className="min-w-0 truncate font-medium text-primary">{item.header}</span>
            {/* the sender's tab, short: part of the head, so a click opens it too; the whole id on hover */}
            {tabId != null ? (
                <span
                    data-chat-sent-tab
                    title={`tab ${tabId}`}
                    className="flex-none self-center rounded-[4px] bg-surface-raised px-[5px] py-px font-mono text-[10.5px] leading-[1.4] text-muted group-hover:text-secondary"
                >
                    {tabId.slice(0, 8)}
                </span>
            ) : null}
            <span className="flex-none text-[11.5px] text-muted">
                {item.from === "run" ? "from the run" : "from the cockpit"}
            </span>
        </>
    );
    return (
        <div
            data-chat-sent
            data-chat-from={item.from}
            className="flex max-w-[75%] flex-col gap-[6px] self-end rounded-[12px] border border-edge-mid px-[14px] py-[9px]"
        >
            {tabId != null && model != null ? (
                <button
                    type="button"
                    data-chat-sent-open
                    title="Open the conversation that sent this"
                    onClick={(e) => fireAndForget(() => openOrPeek(model, { kind: "agent", tabId }, e))}
                    className={cn(
                        FOCUS_RING,
                        "group flex min-w-0 cursor-pointer items-baseline gap-2 self-start rounded-[4px] border-0 bg-transparent p-0 text-left text-[12.5px]"
                    )}
                >
                    {head}
                    <ArrowUpRight
                        size={12}
                        strokeWidth={2}
                        aria-hidden
                        className="flex-none self-center text-muted group-hover:text-primary"
                    />
                </button>
            ) : (
                <div className="flex min-w-0 items-baseline gap-2 text-[12.5px]">{head}</div>
            )}
            {item.markdown != null ? (
                <SentMarkdown text={item.markdown} />
            ) : lines.length > 0 ? (
                <div className="flex flex-col font-mono text-[11.5px] leading-[1.55] text-secondary">
                    {lines.map((line, i) => (
                        <div key={i} className="[overflow-wrap:anywhere]">
                            {line}
                        </div>
                    ))}
                </div>
            ) : null}
            {folds && item.markdown == null ? (
                <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpen((v) => !v)}
                    className="cursor-pointer self-start text-[11.5px] text-muted hover:text-secondary"
                >
                    {open ? "Show less" : `Show ${item.lines.length - SENT_FOLD_LINES} more`}
                </button>
            ) : null}
        </div>
    );
}

// The gaps of the columns Arriving sits in: gap-4 between the items, gap-2 between an item's parts. A row that opens from
// nothing takes its gap back (a negative margin that opens to 0 with the height) while it is closed, or its first frame
// would shove what is above it by the gap.
const ITEM_GAP = 16;
const PART_GAP = 8;

// The members of a folded turn whose fold changed in the commit being made (chatfoldrun.ts FoldMember): each Arriving hands
// itself in as its effect runs and ChatConversation's own layout effect handles them together (moveFolds), before any of
// its layout effects that read the layout. Without a batch (no conversation around) a member is drawn at once.
const FoldBatchContext = createContext<FoldMember[] | null>(null);

// A row of the conversation, or a part of an agent's reply. `arrive`: it landed just now at the tail, so it opens its height
// 0 -> its own on the spring (MOTION.spring, as springReveal) and fades in on the micro ease; otherwise it is drawn at once. A
// tall one opens only over its last ARRIVAL_CAP_PX. It is a plain div, never a motion component: a conversation holds
// hundreds of rows and parts, a motion element per one made every block's render pay for all of them (frame timing,
// chat-redesign step 16), and a row that has settled is just a div. Only the one render that mounts it decides, and the
// animation runs imperatively from there: its height is read before the first paint, the styles that close it are set in
// the same layout effect (so no frame shows it open), and all of them are removed when it ends, with the clip, so a copy
// button hanging under a bubble or a focus ring is never cut at rest. `arrive` is false under reduced motion (the caller).
// A member of a folded turn (chatfold.ts) is the same element whether its fold is closed or open, so a turn ending or a
// fold opening never remounts the reply or the tool line in it (the spec's decision 10): `fold` is its fold's key
// (data-chat-folded), and `shut` says the fold is closed. A shut member is display: none, written here and nowhere else
// (never a style prop, which would cut the closing motion short): at mount at once; when `shut` changes, while `glide`, it
// goes to the conversation's batch (FoldBatchContext), which handles every member of the commit together, from one reading
// of the open layout, on the same spring as an arrival (chatfoldrun.ts moveFolds). Only the members near the view move,
// when a fold opens: the others wait hidden and are drawn at once when the last spring is over (the follow-ups spec, 2026-12-16-
// chat-fold-follow-ups-design.md decisions 3-7); a closing fold moves those in the view and hides the rest at once. Without
// `glide` it is drawn, or hidden, at once here. A member inside a row that is itself folded away passes no `shut`: the row
// hides it, and one motion measures its height whole.
function Arriving({
    arrive,
    gap,
    itemKey,
    className,
    attrs,
    fold,
    shut = false,
    glide = false,
    children,
}: {
    arrive: boolean;
    gap: number;
    itemKey?: string;
    className?: string;
    // data attributes of the row: the marker of the judge round's bar it carries (pairBarAttrs)
    attrs?: Record<string, string>;
    // the key of the fold this member belongs to (chatfold.ts Fold.key), whether it is closed or open
    fold?: string;
    shut?: boolean;
    // a change of `shut` runs on the spring (no motion while a kept window catches up, or under reduced motion)
    glide?: boolean;
    children: ReactNode;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const arrivedAtMount = useRef(arrive);
    const batch = useContext(FoldBatchContext);
    // what the element's display says now (null before it mounted) and the motion running on it, or the hold of a member
    // that waits for the movers (chatfoldrun.ts FoldRun)
    const drawnShut = useRef<boolean | null>(null);
    const foldRun = useRef<FoldRun | null>(null);
    useLayoutEffect(() => {
        const el = ref.current;
        if (el == null) {
            return;
        }
        const was = drawnShut.current;
        drawnShut.current = shut;
        if (was == null || was === shut) {
            if (shut) {
                el.style.display = "none";
            }
            return;
        }
        // the conversation handles it with the others, and a press that cuts a motion short takes it from where it got to
        if (glide && !pageHidden() && batch != null) {
            batch.push({ el, shut, gap, run: foldRun });
            return;
        }
        foldRun.current?.stop();
        foldRun.current = null;
        el.style.display = shut ? "none" : "";
    }, [shut]);
    useLayoutEffect(
        () => () => {
            foldRun.current?.stop();
            foldRun.current = null;
        },
        []
    );
    useLayoutEffect(() => {
        const el = ref.current;
        // a row that arrives while the window is hidden is drawn whole: no frame would run its spring (pagehidden.ts)
        if (!arrivedAtMount.current || el == null || pageHidden()) {
            return;
        }
        const full = el.getBoundingClientRect().height;
        if (full <= 0) {
            return;
        }
        const from = arrivalFrom(full) ?? 0;
        const rest = () => {
            for (const prop of ["height", "margin-top", "opacity", "overflow"]) {
                el.style.removeProperty(prop);
            }
        };
        el.style.overflow = "hidden";
        el.style.height = `${from}px`;
        el.style.marginTop = `${-gap}px`;
        el.style.opacity = "0";
        // tracked, so the window hiding or showing again takes them to their end and `end` clears the styles
        const runs = [
            trackRun(animateStyle(el, "height", from, full, MOTION.spring)),
            trackRun(animateStyle(el, "margin-top", -gap, 0, MOTION.spring)),
            trackRun(animateStyle(el, "opacity", 0, 1, { duration: MOTION.durMicro, ease: MOTION.easeFluid }, "")),
        ];
        let over = false;
        const end = () => {
            if (!over) {
                over = true;
                rest();
            }
        };
        // all three are over before the styles go: a spring still running would write its value back after them
        void Promise.all(runs.map((run) => run.finished)).then(end, end);
        return () => {
            for (const run of runs) {
                run.stop();
            }
            end();
        };
    }, [gap]);
    return (
        <div ref={ref} data-chat-item={itemKey} data-chat-folded={fold} className={className} {...attrs}>
            {children}
        </div>
    );
}

const NO_KEYS: ReadonlySet<string> = new Set();
const NO_ITEMS: readonly ChatItem[] = [];
// what a turn draws under its last agent item (ChatConversation's underOf): the files its edits changed, the peek of the
// canvas boards among them, and a card for each board it drew on
interface TurnUnder {
    files: TurnFile[];
    canvas: TurnCanvas | null;
    boards: string[];
}
const NO_UNDER: TurnUnder = { files: [], canvas: null, boards: [] };
const NO_LIVE_REPLY: Atom<LiveReply | null> = atom<LiveReply | null>(null);
const NO_LOST: readonly LostBash[] = [];
const NO_ANSWERS: ReadonlyMap<string, PairedAnswer> = new Map();
const NO_JUDGE_KEYS: ReadonlyMap<string, string> = new Map();
const NO_JUDGE_PARTS: ReadonlyMap<string, string> = new Map();
const NO_ENDED: ReadonlyMap<string, { runId: string; ended: RunEnded }> = new Map();
// the run queue is read only by a conversation that has a queued start in it (placeRunCards tells an entry still waiting
// from one that left the queue by it)
const NO_QUEUE: Atom<RunQueueEntry[]> = atom<RunQueueEntry[]>([]);
const NO_STARTED: Atom<Record<string, string>> = atom<Record<string, string>>({});

// Loads the run queue for the conversation's queued starts. A component of its own, because a hook cannot be called only
// when a queued start is there.
function RunQueueFeed(): null {
    useRunQueueFeed();
    return null;
}

// What an item's cards depend on beyond the item itself: whether it is the last item drawn, and whether your message is the
// next one drawn (a verdict card's mode, chatverdict.ts verdictMode)
interface ItemCtx {
    lastDrawn: boolean;
    nextIsYou: boolean;
}

/** The agent's brainstorm as the conversation draws it: `card` is what the conversation ends with now (the question it
 *  waits on, the Confirm the design card, the builder check, or the run), `state` and `model` what its views read (the
 *  brainstorm they were made from, the cockpit for the clock and the launcher); `answers` and `topic` are the lines Arc
 *  sent, which pair with your messages so each draws as its ✓ row in place of your bubble, or draws nothing (an action
 *  line). */
export interface ChatBrainstorm {
    agent: AgentVM;
    topic: string;
    answers: readonly SentAnswer[];
    card: ChatCard | null;
    state: BrainstormState | null;
    model: AgentsViewModel;
}

// the one string a paired row is drawn from, for the item's kept element to be compared by: its kind and everything the
// row of that kind shows (a run's ✓ row shows its run-ended message, when one came: `ended`; a question's ✓ row the
// question it opens into: `asked`)
function answerKey(a: PairedAnswer | undefined, ended?: RunEnded, asked?: HistoryRow): string {
    return a == null
        ? ""
        : [
              a.kind,
              a.n,
              a.part,
              a.text,
              a.decisions,
              a.questions,
              a.calls,
              a.outcome,
              a.runId,
              a.typed,
              ended?.text,
              asked != null ? JSON.stringify(asked) : "",
          ].join("\n");
}

// the row a message that Arc sent draws in place of its bubble, by what the line was (a hidden line never gets here)
function PairedRow({ answer, ended, asked }: { answer: PairedAnswer; ended?: RunEnded; asked?: HistoryRow }) {
    switch (answer.kind) {
        case "answer":
            return (
                <ChatBrainstormAnswered
                    n={answer.n}
                    part={answer.part}
                    text={answeredText(answer.text)}
                    typed={answer.typed}
                    asked={asked}
                />
            );
        case "builder-answer":
            return <ChatBrainstormBuilderAnswered n={answer.n} part={answer.part} text={answer.text} />;
        case "design":
        case "builder":
            return <ChatBrainstormStepDone answer={answer} />;
        case "run":
            return answer.runId != null ? <ChatBrainstormRunDone runId={answer.runId} ended={ended} /> : null;
        case "action":
            return null;
    }
}

// the key the end row's wrapper animates a swap by: one per kind, and per question (n) for the question card
function cardKey(card: Exclude<ChatCard, { kind: "run" }>): string {
    return card.kind === "question" ? `question:${card.n}` : card.kind;
}

// an item's element as last drawn, and what it was drawn from (ChatConversation's drawnItems)
interface DrawnItem {
    item: ChatItem;
    // the keyOffset it was drawn at: the React keys inside the element name entries as of it (stableKey), so a render at
    // another offset draws the item again, whatever the element kept under its raw key held
    offset: number;
    last: boolean;
    active: boolean;
    live: boolean;
    terminal: boolean;
    fork: boolean;
    initiative: boolean;
    // the parts of the item that carry ⚖ and the `from` of each (ChatConversation's judgeByItem), "" for none
    judge: string;
    folds: string;
    answer: string;
    // what its verdict, handoff, Doc review, run and council cards draw from (ChatConversation's cardsOf)
    cards: string;
    // a relayed prompt's newest reply card, open by default (judgefold.ts newestReplyCard): its place, -1 for none
    newest: number;
    // the boards this item's card is the newest of (chatboard.ts newestBoardCards), as their name keys in one string, ""
    // for none: only that card offers Undo, so a later turn drawing on the board draws this item again
    boards: string;
    // what the item draws of its turn's folds (chatfold.ts foldStateOf): which of its parts and whole row are folded,
    // whether each fold is open, the line it carries, and whether its turn is the one under way, as one string, "" for none
    turnFolds: string;
    // for the item that ends a turn: the turn's earlier agent items, which its files, boards and canvas peek are read from
    others: readonly ChatItem[];
    element: ReactNode;
}

// One part of an agent's item as last drawn, and what it was drawn from (ChatConversation's drawnParts): the part, how many
// parts its item had (the last part of a live turn draws as growing), and the item's own keep as one string (`from`).
// An item that changed keeps the elements of the parts that did not: a reply being written changes its item's last part
// several times a second, and drawing the item anew drew every tool line of the turn with it (2026-11-30).
interface DrawnPart {
    part: AgentPart;
    len: number;
    from: string;
    element: ReactNode;
}

// whether two lists of items are the same, each by what it draws (sameChatItem)
function sameItems(a: readonly ChatItem[], b: readonly ChatItem[]): boolean {
    return a === b || (a.length === b.length && a.every((item, i) => sameChatItem(item, b[i])));
}

// the folds the person pressed inside one item: the keys of `opened` that are its own (`<item key>#<part>…`, drawPart's,
// each under its stableKey) with their choice, as one string. `itemKey` is the item's stableKey
function openedFor(opened: ReadonlyMap<string, boolean>, itemKey: string): string {
    const prefix = `${itemKey}#`;
    let out = "";
    for (const [key, open] of opened) {
        if (key.startsWith(prefix)) {
            out += `${key}=${open}\n`;
        }
    }
    return out;
}

// how long a quote jump waits for the passage of a closed fold to be drawn, by the clock and not by frames. It outlasts the
// springs of a fold that is opening (about 520 to 640 ms for a member of 40 to 200 px, MOTION.spring), whose members that
// wait hidden are drawn only when the last one is over (chatfoldrun.ts waitFold), at any frame rate: 20 frames were 333 ms
const QUOTE_FOLD_MS = 1000;

// where a chunk's work begins: the message that moved the agent to it (the Initiative tab's Work on this) carries the
// chunk, and the rule across the column says which one the turns below are for
function ChunkDivider({ n, label }: { n: number; label: string }) {
    return (
        <div data-chat-chunk-divider={n} className="mb-1 flex items-center gap-2.5 self-stretch">
            <span className="h-px flex-1 bg-edge-mid" />
            <span
                title={`Chunk ${n} · ${label}`}
                className="inline-flex min-w-0 max-w-[75%] items-center gap-1.5 rounded-full border border-edge-strong bg-surface px-2.5 py-0.5 text-[11.5px] leading-[1.6] text-secondary"
            >
                <Diamond size={11} strokeWidth={1.8} aria-hidden className="flex-none text-accent-soft" />
                <span className="flex-none text-[10.5px] tabular-nums text-muted">Chunk {n}</span>
                <span className="min-w-0 truncate text-ink-hi">{label}</span>
            </span>
            <span className="h-px flex-1 bg-edge-mid" />
        </div>
    );
}

// what stands for the message the Initiative tab sent to tell the agent of a switch: arcterm's words, on your side of the column
// The rule over the first of the turns that were unread when the agent came on screen, "N new turns" (unreadturns.ts):
// where Chat opens. It keeps the count it had then, and goes once the agent leaves the screen. No data-chat-item, so the
// place kept and restored never counts it
function UnreadRule({ n, vi }: { n: number; vi: boolean }) {
    return (
        <div data-chat-unread-rule={n} className="flex items-center gap-2.5 self-stretch">
            <span className="h-px flex-1 bg-unread/50" />
            <span className="flex-none text-[11.5px] font-medium leading-[1.6] text-unread">
                {unreadRuleLabel(n, vi)}
            </span>
            <span className="h-px flex-1 bg-unread/50" />
        </div>
    );
}

// how far below the view's top the rule sits once Chat jumps to it (px): the column's own top padding, below the pinned
// prompt's band, which stays up over the turn before the rule and would cover it
const UNREAD_JUMP_MARGIN = 16;
// the band's height when it is not drawn yet (a conversation that mounts at the jump): a one-line card and its padding
const PINNED_BAND_EST = 48;

// how far the pinned prompt's band reaches below the scroller's top (px): its own height less the scroller's top padding
// it covers (PinnedPromptBar's sticky row sits that padding above the top)
function pinnedBandReach(root: HTMLElement, scroller: HTMLElement): number {
    const band = root.querySelector<HTMLElement>(":scope > [data-pinned-prompt] > *");
    if (band == null) {
        return PINNED_BAND_EST;
    }
    return Math.max(0, band.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top);
}

function SwitchNoteRow({ n }: { n: number }) {
    return (
        <div data-chat-switch-note={n} className="flex items-center gap-1.5 text-[12px] text-muted">
            <ArrowRight size={12} strokeWidth={1.8} aria-hidden className="flex-none" />
            Moved to chunk {n} · sent by arcterm
        </div>
    );
}

// Chat's Compacted divider: the last compaction's opens and closes the rail's Summary tab, which draws its summary
function ChatCompactionDivider({
    item,
    agentId,
}: {
    item: Extract<ChatMarker, { kind: "compaction" }>;
    agentId?: string;
}) {
    const list = useAtomValue(compactionsAtomFor(agentId ?? ""));
    const panel = useAtomValue(railPanelsAtom)[agentId ?? ""];
    const railVisible = useAtomValue(railVisibleAtom);
    const canToggle = agentId != null && opensRailSummary(list, item.preTokens, item.postTokens);
    return (
        <CompactionDivider
            trigger={item.trigger}
            preTokens={item.preTokens}
            postTokens={item.postTokens}
            onToggle={canToggle ? () => toggleRailSummary(agentId) : undefined}
            open={canToggle && railSummaryShown(panel, railVisible)}
        />
    );
}

// Chat's finish notice of a background subagent: Open when the notice's tool-use id names a child of this agent that has
// a transcript on disk to show
function ChatTaskNotification({
    item,
    agentId,
}: {
    item: Extract<ChatMarker, { kind: "notification" }>;
    agentId?: string;
}) {
    const subs = useAgentSubagents(agentId, item.toolUseId != null);
    const sub = item.toolUseId != null ? subs?.find((s) => s.toolUseId === item.toolUseId) : undefined;
    const canOpen = sub?.transcriptPath != null && agentId != null;
    return (
        <TaskNotificationRow
            summary={item.summary}
            status={item.status}
            result={item.result}
            peer={item.peer}
            subagent={canOpen ? { id: sub.id, onOpen: () => openSubagent(agentId, sub) } : undefined}
        />
    );
}

function Marker({ item, agentId }: { item: ChatMarker; agentId?: string }) {
    switch (item.kind) {
        case "compaction":
            return <ChatCompactionDivider item={item} agentId={agentId} />;
        case "interrupted":
            return <InterruptedDivider dropped={item.dropped} />;
        case "notification":
            return <ChatTaskNotification item={item} agentId={agentId} />;
    }
}

export function ChatConversation({
    entries,
    lostBash,
    liveReply,
    liveNarrates,
    placeId,
    keyOffset = 0,
    catchingUp,
    onLoadEarlier,
    active,
    working,
    ownArrives,
    onOpenTerminal,
    brainstorm,
    model,
    agent,
    councilModel,
    ownTranscript,
    cwd,
    liveJudgeKey,
    unread,
    isStuck,
    className,
}: {
    entries: AgentEntry[];
    // the `!` commands arcterm's restart cut short, drawn as their rows where they were sent (chatlostbash.ts); left out
    // where there are none to draw (an ended session, a subagent's interior)
    lostBash?: readonly LostBash[];
    // the reply Claude is writing (chatlive.ts, chatlivestore.ts): drawn at the end until the transcript holds its blocks,
    // its thinking blocks too when `liveNarrates`. Read here, not by the caller, so its ticks redraw only the conversation
    liveReply?: Atom<LiveReply | null>;
    liveNarrates?: boolean;
    // keeps where the reader is under this id (transcriptplace.ts) and opens there again; a caller that sticks to the
    // end (useStickToBottom) passes it the same id, so it does not pin over a kept place
    placeId?: string;
    // what the caller's window counts in front of these entries (railtranscript.tsx View.keyOffset): the place is kept as
    // an entry index less it, so it still names the same message after the window loaded earlier lines or was cut to its
    // tail while the conversation was not shown
    keyOffset?: number;
    // a kept window shown again while it reads what the agent wrote meanwhile (railtranscript.tsx catchingUp): the rows
    // that read brings are drawn at once, as the first load's are, not opened one by one on the spring
    catchingUp?: boolean;
    // every item is drawn and the reader asked for earlier ones: the caller may load earlier entries
    // `turns`: read the lines that hold that many more of your turns (Show earlier), not a chunk of lines
    onLoadEarlier?: (turns?: number) => void;
    // the session is live: its last stretch of work is open while it is the last thing drawn
    active?: boolean;
    // the session is working, so a tool with no result is running (a spinner, counted in the stretch); one a session
    // that stopped left without a result is drawn neutral. Defaults to `active`; a session waiting on an answer is
    // `active` but not working
    working?: boolean;
    // a message of yours landing now opens on the spring as any row does: no pending bubble stood in for it (one typed in
    // the terminal, or one whose bubble went before its record landed). Left out, your rows are drawn at once, as a
    // bubble's twin must be: a row that opens from nothing in the bubble's place would dip
    ownArrives?: boolean;
    // shows the agent's terminal, for a command whose panel only Claude Code's own screen draws; left out where there is
    // no live terminal to show (an ended session)
    onOpenTerminal?: () => void;
    // the agent's brainstorm: its open question as a card after the last row, and its answered questions as ✓ rows. Left
    // out where there is none (a caller that has no agent to answer to)
    brainstorm?: ChatBrainstorm;
    // the cockpit and the agent this conversation is of, which Fork from here forks (chatforkaction.ts): left out where
    // there is no live agent to fork (an ended session, a subagent's interior), and then no item offers a fork
    model?: AgentsViewModel;
    agent?: AgentVM;
    // the cockpit a conversation drawn without `model` opens a council's room through (an ended session's transcript, a
    // subagent's interior): it turns on the council card and row (and the report reads they sit by) and nothing else
    // `model` gates. With `model` given, `model` is used and this is ignored
    councilModel?: AgentsViewModel;
    // these entries are the agent's own transcript, not the one a fork resumes while its own holds no message
    // (chatfork.ts forkShowsSource): only then do its replies carry ⚖ Judge this reply, whose uuid wavesrv looks for in the
    // agent's transcript. Left out, no reply does
    ownTranscript?: boolean;
    // the agent's working directory: the card of a finished turn's files names each one's folder relative to it
    cwd?: string | null;
    // the key (chatsuggest.ts suggestKey) of the pane's current turn while its suggested replies show, else null: the
    // judge's line under that turn's message is the live one, which offers Stop and Retry (chatjudgeline.tsx). Every other line shows what was judged and nothing to press
    liveJudgeKey?: string | null;
    // the agent's unread turns (chatunread.ts): opened on screen with some, the conversation opens at the first under the
    // rule, over a kept place; each turn read drops the count. Left out where there is no live agent
    unread?: ChatUnread;
    // whether the caller's scroller follows its tail now (useStickToBottom's isStuck): a fold that opens then grows under
    // a view that stays at the end, so the members that move are the ones nearest the end of Chat (chatfoldmotion.ts
    // foldView). Left out, the scroll is taken to stay where it is
    isStuck?: () => boolean;
    className?: string;
}) {
    const toolsLive = working ?? !!active;
    const stored = useMemo(() => withLostBash(chatItems(entries), lostBash ?? NO_LOST), [entries, lostBash]);
    const reply = useAtomValue(liveReply ?? NO_LIVE_REPLY);
    // The links to the side chats a /btw started (chatbtwlink.ts) go in last: the live reply joins the agent's last group,
    // which a link standing after it would cut off, and a link after the whole group is where it belongs
    const btwChats = useBtwChats(agent?.blockId);
    const items = useMemo(
        () => withBtwLinks(withLiveReply(stored, liveTexts(reply, !!liveNarrates), entries.length), btwChats),
        [stored, reply, liveNarrates, entries.length, btwChats]
    );
    // The judge records of the agent's choice turns (chatjudge.ts) and the item each is drawn under: a line after its row,
    // like the run and council cards (endedAfter), never inside the item's cached element, so a record arriving or the live
    // key changing redraws the line and leaves the item's cache keys as they are
    const judges = useAtomValue(chatJudgeAtom);
    const agentId = agent?.id;
    const judgeKeys = useMemo(
        () => (agentId != null ? judgeKeysByItem(agentId, items, judges) : NO_JUDGE_KEYS),
        [agentId, items, judges]
    );
    // English study mode (chatstudy.ts): the toggle line over a message and the correction under one of yours, as rows of
    // their own beside the item's row, never inside its cached element (chatstudyview.tsx); a reply's Listen is in the row
    // of buttons under it, reached through ChatListenContext
    const study = useChatStudy(agent, items);
    const listen = useChatListen(study);
    // The judge rounds this agent started (pairmark.ts): a ⚖ line under the reply each began from, as rows of their own
    // after the item's row (like the judge line above, never inside the item's cached element), and the bar on the left of
    // the rows each round covers. The pairs are the agent's own, live ones and the project's ended ones; the words are
    // Vietnamese when the person writes it, as the pair's other words choose
    const projects = useAtomValue(projectsAtom);
    const pairViews = useAgentPairViews(agent, projects[agent?.project ?? ""]?.path ?? "");
    const marks = useMemo(() => pairMarks(items, pairViews), [items, pairViews]);
    // the folds of the judge's part (judgefold.ts): the newest relayed reply card is open by default, every older one
    // folded; a round the person folded under its ⚖ line hides the rows its bar covers
    const newestCard = useMemo(() => newestReplyCard(items), [items]);
    // The newest Chat card of each board (chatboard.ts newestBoardCards): only it offers Undo, as every card of a board reads
    // the same talk and Undo takes the board's latest drawn turn. `newestBoards` is by board, the item that drew on it last;
    // the card itself is drawn under the end of that item's turn (`boardsByItem`, below)
    const newestBoards = useMemo(() => newestBoardCards(items), [items]);
    const foldedRounds = useFoldedRounds();
    const roundFold = useMemo(
        () =>
            roundFolds(
                items.map((item) => item.key),
                marks,
                foldedRounds
            ),
        [items, marks, foldedRounds]
    );
    const markVi = useMemo(() => writesVietnamese(recentPrompts(entries)), [entries]);
    // the cards the person opened from messages (Add to initiative…), by the item they were opened after
    const canAddInitiative = !!model && !!agent;
    // ⚖ Judge this reply (chatjudgereply.ts): in a live claude or pi agent's Chat where a pair is possible, under the
    // replies judgeReplyParts names, by part key. An item's element is kept, so the part keys with their `from` of each item
    // go into the keep (DrawnItem.judge); whether the agent is paired is the buttons' own, through JudgeReplyContext
    const canJudge = canAddInitiative && ownTranscript === true && canPair(agent!);
    const judgeHarness = agent?.agent === "pi" ? "pi" : "claude";
    const judgeParts = useMemo(
        () => (canJudge ? judgeReplyParts(items, { harness: judgeHarness, ownTranscript: true }) : NO_JUDGE_PARTS),
        [canJudge, judgeHarness, items]
    );
    const judgeByItem = useMemo(() => {
        const byItem = new Map<string, string>();
        for (const [partKey, from] of judgeParts) {
            const itemKey = partKey.slice(0, partKey.lastIndexOf("#"));
            byItem.set(itemKey, `${byItem.get(itemKey) ?? ""}${partKey}=${from}\n`);
        }
        return byItem;
    }, [judgeParts]);
    const messageCards = useMessageCards(canAddInitiative ? agent!.id : "");
    const cardAnchors = useMemo(() => new Set(messageCards.map((card) => card.anchor)), [messageCards]);
    // which of your messages answered a question, by row key: every answered question of the conversation, not only the
    // latest. Nothing to pair, nothing computed
    const sentAnswers = brainstorm?.answers;
    const sentTopic = brainstorm?.topic;
    // The agent's send records, which hold the Fix and Skip lines of verdict cards (under VERDICT_TOPIC, sharing the
    // brainstorm's store): a verdict card finds its record by its key and folds, and the line it sent draws nothing, so
    // those pair with their own messages beside the brainstorm's.
    const records = useAtomValue(brainstormAnswersAtom(agent?.id ?? ""));
    const verdictRecords = useMemo(() => {
        const byKey = new Map<string, SentAnswer>();
        for (const r of records) {
            if (r.topic === VERDICT_TOPIC && r.kind === "verdict" && r.verdictKey != null) {
                byKey.set(r.verdictKey, r);
            }
        }
        return byKey;
    }, [records]);
    const answers = useMemo(() => {
        const brainstormed =
            sentAnswers == null || sentAnswers.length === 0 || sentTopic == null
                ? NO_ANSWERS
                : pairAnswers(sentAnswers, answerMessages(stored), sentTopic);
        if (verdictRecords.size === 0) {
            return brainstormed;
        }
        const verdicts = pairAnswers(records, answerMessages(stored), VERDICT_TOPIC);
        return verdicts.size === 0 ? brainstormed : new Map([...brainstormed, ...verdicts]);
    }, [stored, sentAnswers, sentTopic, records, verdictRecords]);
    // each answered question of the brainstorm the rows pair with, by number, for its ✓ row to open into. Only while the
    // open brainstorm is that topic's: a closed one, or another topic's, leaves the rows flat. The file as last read (not
    // shownBrainstormFile, a new object each render): an answer opens once the agent has written it into the history
    const askedFile = brainstorm?.state != null && brainstorm.state.topic === sentTopic ? brainstorm.state.file : null;
    const askedRows = useMemo(
        () => (askedFile != null ? answeredRowsByNumber(askedFile) : new Map<number, HistoryRow>()),
        [askedFile]
    );
    // An agent that exited draws every card static (no ticks, no buttons, no amber dot); without an agent there is
    // nothing to answer to, so the same.
    const procExit = useAtomValue(getProcExitAtom(agent?.blockId ?? ""));
    const exited = agent == null || procExited(procExit, agent.sleeping);
    // where each turn's step checklist draws and what it shows (chatsteplist.ts); the blocks read it through the host, so
    // an item kept from an earlier render still redraws its list when a later block of its turn arrives
    const bgTasks = useAtomValue(backgroundTasksAtomFor(agent?.id ?? ""));
    const bgSubagents = useAtomValue(subagentsAtomFor(agent?.id ?? ""));
    const bgServers = useAtomValue(machineServersReadingAtom).servers;
    const gone = exited || agent?.startError != null;
    const background = withSubagents(backgroundActivity(bgTasks, bgServers), bgSubagents);
    const stepsNow = agentNow({ working: toolsLive, active: !!active, exited: gone, background });
    const heldOpen = holdsTurnOpen(background, gone);
    const stepLists = useMemo(() => placeStepLists(items, stepsNow), [items, stepsNow]);
    // which ```arc-pair list is the newest, drawn in full, and the list before each (pairblocks.ts); the blocks read it
    // and the agent's pair through the host
    const pairLists = useMemo(() => placePairLists(items), [items]);
    // The runs this conversation started. Each `wsh runs start` call's part is anchored to the run (or queued start) its
    // output names; `placeRunCards` says where every run draws: at its call, else at the end. The brainstorm's run keeps its
    // place at the end (the brainstorm card) and is claimed from the calls. A queued start is told from one that left the
    // queue by the queue itself, which is loaded while any call here queued a start.
    const convRuns = useConversationRuns(agent?.transcriptPath);
    const brainstormCard = brainstorm?.card;
    const brainstormRun = brainstormCard?.kind === "run" ? brainstormCard.runId : null;
    // While the rail shows this agent's Brainstorm tab, a question that is the rail's (the talk phase, talkInRail) gives
    // way to one line that points to it (railPointerLine); the Confirm the design, check and run cards, and a card of an
    // agent that exited, are drawn as ever
    const railOnBrainstorm = useRailShowsBrainstorm(agent?.id ?? "");
    const brainstormTalking =
        brainstorm?.state != null && talkInRail(shownBrainstormFile(brainstorm.state), brainstorm.state, exited);
    const railLine =
        railOnBrainstorm && brainstormCard != null ? railPointerLine(brainstormCard, brainstormTalking) : null;
    const runAnchors = useMemo(
        () =>
            stored.flatMap((item) =>
                item.kind === "agent"
                    ? item.parts.flatMap((part) =>
                          // `order` is the entry's index: a place in the conversation, far below any run's creation time
                          part.kind === "runstart"
                              ? [{ key: part.key, anchor: part.anchor, order: keyIndex(part.key) }]
                              : []
                      )
                    : []
            ),
        [stored]
    );
    const hasQueuedStart = runAnchors.some((a) => a.anchor.kind === "queued");
    const queue = useAtomValue(hasQueuedStart ? runQueueAtom : NO_QUEUE);
    const queueStarted = useAtomValue(hasQueuedStart ? runQueueStartedAtom : NO_STARTED);
    const placed = useMemo(
        () =>
            placeRunCards({
                anchors: runAnchors,
                runs: convRuns.map((r) => ({ runId: r.oid, createdTs: r.createdts })),
                brainstormRun,
                queued: queue,
                started: queueStarted,
            }),
        [runAnchors, convRuns, brainstormRun, queue, queueStarted]
    );
    // a slot draws a card when it names a run, or a start the queue still holds; a start that left the queue with no run
    // to be found draws nothing (and no empty slot in the column)
    const drawsRunCard = (slot: RunCardSlot): boolean =>
        slot.runId != null || ("entryId" in slot && queue.some((e) => e.id === slot.entryId));
    // The folds of the finished turns (chatfold.ts): the work and the replies between the tool calls of each turn that is
    // over fold into one "Worked for …" line, and only its answer shows under it; the turn under way (`active`) folds
    // nothing, and neither does the last turn while work it started still runs (`heldOpen`), though its files show.
    // A card that waits on or reports to the person stays outside a fold and splits the turn, but only where it
    // draws one (the spec's decision 4): an ask, a handoff or a Doc review the dock holds (a live agent's), and a run
    // whose card is not drawn, fold with the rest. Every agent item belongs to a turn (`endOf`): the files, boards and
    // canvas peek of a turn hang under its last item, and a last item with none of them under it folds whole (`drawsUnder`,
    // the follow-ups spec's decision 2).
    // What hangs under a turn is one reading, `underOf`, which the last item draws its cards from and `drawsUnder` asks, so
    // the row that folds whole is never one that draws something. A card of a board is drawn where there is an agent whose
    // project holds it and a cockpit to open it in (a conversation drawn without them, an ended session's, has none), the
    // canvas peek where there is an agent to open it for; the files line only for a turn that is over. It reads the
    // agent's presence and cwd, which is all the memo below lists of it. Known limit: a board the list does not hold draws
    // no card (ChatBoardCard), and counts as one here
    const boardsOf = agent != null && model != null && agent.project ? { agent, model, project: agent.project } : null;
    const canBoards = boardsOf != null;
    const canPeek = agent != null;
    const underOf = useCallback(
        (parts: readonly AgentPart[], live: boolean): TurnUnder => {
            const files = live ? [] : turnFiles(parts);
            return {
                files,
                canvas: canPeek && !live ? turnCanvas(files, cwd, turnReveal(parts)) : null,
                boards: canBoards ? boardsDrawn(parts) : [],
            };
        },
        [canPeek, canBoards, cwd]
    );
    const allFolds = useMemo(
        () =>
            foldTurns(items, {
                live: !!active,
                heldOpen,
                placed: stepLists,
                drawsUnder: (parts) => {
                    const under = underOf(parts, false);
                    return under.files.length > 0 || under.canvas != null || under.boards.length > 0;
                },
                staysOut: (part) => {
                    switch (part.kind) {
                        case "verdict":
                            return true;
                        case "handoff":
                        case "docreview":
                            return exited || part.question.picked.length > 0 || !!part.question.typed?.trim();
                        case "ask":
                            return part.ended || exited;
                        case "runstart": {
                            // as drawsRunCard reads it, from the `queue` this memo lists
                            const slot = placed.byAnchor.get(part.key);
                            return (
                                slot != null &&
                                (slot.runId != null || ("entryId" in slot && queue.some((e) => e.id === slot.entryId)))
                            );
                        }
                        default:
                            return false;
                    }
                },
            }),
        [items, active, heldOpen, stepLists, placed, queue, exited, underOf]
    );
    // The councils this conversation started, found as the runs are: by the `wsh council start` call whose output names
    // them (chatcouncil.ts), so a council the person started from this agent has no card here. Each is read through
    // `useChatCouncils` (loaded once, current on `council:changed`). One still going is a card at the end of the
    // conversation, after its runs; once it ended, its ended card (chatcouncil.ts councilEndedOnce) stays where it ended:
    // after the item its report reached the agent in, else after its call (placeCouncilCards `at`). Its
    // `wsh council start` call stays the tool line in the work, and the agent's summary of its report (councilReports)
    // draws in a council panel where it was written. The cards and the panel open the council's room
    // through the cockpit (`councilVia`: `model`, else the `councilModel` an ended session's transcript and a subagent's
    // interior pass, so those draw the council card and row and nothing else `model` gates), so a conversation drawn
    // with neither has none.
    const councilVia = model ?? councilModel;
    const councilAnchors = useMemo(
        () =>
            councilVia == null
                ? []
                : stored.flatMap((item) =>
                      item.kind === "agent"
                          ? item.parts.flatMap((part) =>
                                part.kind === "councilstart"
                                    ? [
                                          {
                                              key: part.key,
                                              item: item.key,
                                              anchor: part.anchor,
                                              order: keyIndex(part.key),
                                          },
                                      ]
                                    : []
                            )
                          : []
                  ),
        [stored, councilVia]
    );
    // the prose that sums a council's report up, by part key (`<item key>#<part index>`), live reply included, and the
    // item where each council's report reached the agent, where its ended card stays
    // Read from the transcript's own items first: a report reaches the agent in a tool call or a notification, which
    // only the transcript holds, so with none there the reply being written can sum nothing up, and the read is not
    // made again at each of its changes (it runs a regex over every tool line: 5.8 ms of every second while a reply
    // streamed into a long conversation, 2026-11-30).
    const storedReports = useMemo(
        () =>
            councilVia == null
                ? { summaries: new Map<string, string>(), reachedAt: new Map<string, string>() }
                : councilReports(stored),
        [stored, councilVia]
    );
    const reports = useMemo(
        () =>
            councilVia == null || storedReports.reachedAt.size === 0 || items === stored
                ? storedReports
                : councilReports(items),
        [items, stored, storedReports, councilVia]
    );
    const summaryOf = reports.summaries;
    const councilIds = useMemo(
        () => [...new Set([...councilAnchors.map((a) => a.anchor.councilId), ...summaryOf.values()])],
        [councilAnchors, summaryOf]
    );
    const councils = useChatCouncils(councilIds);
    const seenEnded = useCouncilsEndedOnce();
    const placedCouncils = useMemo(() => {
        const endedOnce = new Set<string>();
        for (const { anchor } of councilAnchors) {
            const id = anchor.councilId;
            if (councilEndedOnce(councils.get(id) ?? null, anchor, seenEnded.has(id))) {
                endedOnce.add(id);
            }
        }
        return placeCouncilCards({ anchors: councilAnchors, councils, endedOnce, reportAt: reports.reachedAt });
    }, [councilAnchors, councils, seenEnded, reports]);
    // The `[arc] Run … landed|held` messages of the runs that draw a card here (the brainstorm's included, and a call's run
    // the store has not listed yet): each draws nothing, its run's card folding into a ✓ row that carries it instead.
    // `runLines` are the runs of the `brainstorm: run` lines (below), whose ✓ row the message makes as well.
    const runLines = useMemo(
        () => [
            ...new Set([...answers.values()].flatMap((a) => (a.kind === "run" && a.runId != null ? [a.runId] : []))),
        ],
        [answers]
    );
    const cardRunIds = useMemo(() => {
        const ids = new Set<string>(convRuns.map((r) => r.oid));
        for (const slot of placed.byAnchor.values()) {
            if (slot.runId != null) {
                ids.add(slot.runId);
            }
        }
        if (brainstormRun != null) {
            ids.add(brainstormRun);
        }
        for (const id of runLines) {
            ids.add(id);
        }
        return [...ids];
    }, [convRuns, placed, brainstormRun, runLines]);
    const endedMessages = useMemo(
        () => (cardRunIds.length === 0 ? NO_ENDED : pairRunEnded(answerMessages(stored), cardRunIds)),
        [stored, cardRunIds]
    );
    // a run that ended more than once (held, then landed) is told by its last message
    const endedByRun = useMemo(() => {
        const byRun = new Map<string, RunEnded>();
        for (const { runId, ended } of endedMessages.values()) {
            byRun.set(runId, ended);
        }
        return byRun;
    }, [endedMessages]);
    // a run no call names stays at the end while it goes on; its ✓ row stays where its run-ended message came, or, for
    // one over with no message (a quick run), after the last item that ran a tool before it ended
    const trailingRuns = useMemo(() => {
        const endOf = new Map<string, number>();
        for (const r of convRuns) {
            const endMs = r.completedts || r.cancelledts;
            if (endMs) {
                endOf.set(r.oid, endMs);
            }
        }
        return placeTrailingRuns(placed.trailing, endedMessages, { endOf, times: itemTimes(stored) });
    }, [placed, endedMessages, convRuns, stored]);
    // How many of the last items are drawn (chatwindow.ts holds the rules). Entries arriving at the end are drawn on top
    // of it, so the first drawn item stays put while the agent works; of the entries the caller put in front
    // (onLoadEarlier: `keyOffset` moves), CHAT_EARLIER_TURNS turns are drawn once asked for. `exact` once the reader
    // chose how far up it is drawn (Show earlier, or a mount drawing back to where they drew it, `reach` while that item
    // is above the lines read): from then on the window is no longer at least CHAT_RENDER_STEP items, so a step draws
    // its turns and no more
    const isTurn = (item: ChatItem) =>
        item.kind === "you" && !("command" in item) && !answers.has(item.key) && !endedMessages.has(item.key);
    const [win, setWin] = useState(() =>
        openWindow(items, entries, keyOffset, placeId != null ? drawnFrom(placeId) : undefined)
    );
    const fitted = windowOnItems(win, items, entries, keyOffset, isTurn);
    if (fitted !== win) {
        setWin(fitted);
    }
    const windowed = shownItems(items, drawnCount(win, items.length));
    const hidden = items.length - windowed.length;
    // a folded judge round's rows are not drawn: what they would pin, list or open goes with them
    const visible = roundFold.hidden.size === 0 ? windowed : windowed.filter((item) => !roundFold.hidden.has(item.key));
    // The rule over the first unread turn, fixed the first time the conversation holds its items after the agent came on
    // screen with unread turns (not while a kept window still reads what was written meanwhile: those are the newest
    // turns), and gone once it leaves. `entry` names the item it stands over as the window names an entry (entryKey, at the
    // keyOffset of the render that fixes the rule), null when no turn was found to stand over. Not its raw key: the reach
    // for the unread turns reads earlier lines in front, which renumbers every key, and no item would carry the key again
    const unreadOpen = unread?.open ?? null;
    const unreadChatTurns = useUnreadChatTurns(items, unread?.agentId);
    const [rule, setRule] = useState<{ seq: number; entry: number | null; n: number; of: number } | null>(null);
    // more turns unread than the lines read so far hold (the first read is the transcript's last few hundred lines):
    // the rule waits while earlier lines are read
    const unreadShort =
        unreadOpen != null &&
        rule?.seq !== unreadOpen.seq &&
        items.length > 0 &&
        !catchingUp &&
        onLoadEarlier != null &&
        unreadTurns(unreadChatTurns, unreadOpen.count).length < unreadOpen.count;
    useEffect(() => {
        if (unreadShort) {
            onLoadEarlier?.();
        }
    }, [unreadShort, items.length]);
    if (unreadOpen == null) {
        if (rule != null) {
            setRule(null);
        }
    } else if (rule?.seq !== unreadOpen.seq && items.length > 0 && !catchingUp && !unreadShort) {
        const first = unreadTurns(unreadChatTurns, unreadOpen.count);
        setRule({
            seq: unreadOpen.seq,
            entry: first[0] != null ? entryKey(first[0].start, keyOffset) : null,
            n: first.length,
            of: unreadOpen.count,
        });
    }
    // the open the conversation jumped for: the turns are read only once it has (useUnreadReading's `armed`)
    const [jumpedSeq, setJumpedSeq] = useState<number | null>(null);
    // A line Arc sent can draw nothing at all (an action line, the Fix or Skip line of a verdict card, a run-ended message,
    // or the line that started a run while the run is live): such an item gets no wrapper, so it leaves no empty slot in
    // the column's gap. `drawnVisible` is what has an element, in order, which is what the place kept and restored below
    // indexes (the drawn elements, not `visible`). A run with a run-ended message is over for the `brainstorm: run` line,
    // held or not: that line draws the ✓ row with the message.
    const storeDoneRuns = useDoneRuns(runLines);
    const doneRuns = useMemo(() => {
        if (endedByRun.size === 0) {
            return storeDoneRuns;
        }
        return new Set([...storeDoneRuns, ...endedByRun.keys()]);
    }, [storeDoneRuns, endedByRun]);
    const pairedOf = (item: ChatItem): PairedAnswer | undefined =>
        item.kind === "you" && !("command" in item) ? answers.get(item.key) : undefined;
    // the run-ended message a paired `brainstorm: run` line's ✓ row carries
    const endedOf = (answer: PairedAnswer | undefined): RunEnded | undefined =>
        answer?.kind === "run" && answer.runId != null ? endedByRun.get(answer.runId) : undefined;
    // the question a paired answer's ✓ row opens into
    const askedOf = (answer: PairedAnswer | undefined): HistoryRow | undefined =>
        answer?.kind === "answer" ? askedRows.get(answer.n) : undefined;
    const hiddenLine = (item: ChatItem): boolean => {
        const answer = pairedOf(item);
        return (answer != null && pairedHidden(answer, doneRuns)) || endedMessages.has(item.key);
    };
    const drawnVisible = visible.filter((item) => !hiddenLine(item));
    // what the last commit drew (its rows' raw keys, and the keyOffset those name entries at), to tell what is new now: a
    // row appended at the tail, or a part landing in a row that was already there, opens on the spring (Arriving); a row the
    // first load, Show earlier or a restored place draws does not, nor any row in a render where keyOffset moved (`still`).
    // Your own message is drawn at once too: its pending twin (chatpane.tsx) stood in the tail until it landed, and a twin
    // swapped for a row that opens from nothing would dip. Under reduced motion nothing opens.
    const reduceMotion = useReducedMotion();
    // the card row's margin is no height or transform, so MotionConfig's reduced motion would still glide it: it jumps here
    const rowSpring = reduceMotion ? { duration: 0 } : MOTION.spring;
    // the end row's gap opens and closes on it (the card brings its own height)
    const endRow = {
        initial: { marginTop: -ITEM_GAP },
        animate: { marginTop: 0, transition: rowSpring },
        exit: { marginTop: -ITEM_GAP, transition: rowSpring },
    };
    const lastDrawn = useRef<{
        items: string[];
        // the keyOffset of the render the items were drawn in: their raw keys name entries as of it (chatarrival.ts)
        offset: number;
        parts: Set<string>;
        judges: Set<string>;
        marks: Set<string>;
        folds: Set<string>;
    }>({
        items: [],
        offset: keyOffset,
        parts: new Set(),
        judges: new Set(),
        marks: new Set(),
        folds: new Set(),
    });
    // nothing opens while a kept window catches up, nor in the render where it stops: the caught-up rows and the end of
    // catching up can land in one batched render. Nor in a render where keyOffset moved since the last: the load in front
    // renumbered every raw key, and whole turns loaded there realign them, so the last rows would read as arrivals
    const wasCatchingUp = useRef(false);
    const still = drawnStill({
        reduceMotion: !!reduceMotion,
        catchingUp: !!catchingUp,
        wasCatchingUp: wasCatchingUp.current,
        keyOffset,
        drawnAtOffset: lastDrawn.current.offset,
    });
    useLayoutEffect(() => {
        wasCatchingUp.current = !!catchingUp;
    });
    const visibleKeys = visible.map((item) => item.key);
    const arrived = still ? NO_KEYS : tailArrivals(lastDrawn.current.items, visibleKeys);
    const drawnBefore = new Set(lastDrawn.current.items);
    // The folds whose line is drawn. A window that starts inside a turn (its first items are drawn, the one carrying the
    // line is not), or a folded judge round over that item, leaves a fold's parts nothing to open them by: they draw as
    // they were. The person's opened folds are kept per conversation (chatfoldstore.ts), by the turn's entry index less
    // the window's offset, so an open turn stays open while the window loads earlier lines
    const chatFolds = foldsDrawn(allFolds, visible);
    const foldScope = agent?.id ?? placeId ?? "";
    const openFolds = useOpenFolds(foldScope);
    // nothing opened (the usual) is one set that every render shares
    const openKeys = useMemo(
        () =>
            openFolds.size === 0
                ? NO_KEYS
                : new Set(chatFolds.folds.filter((f) => openFolds.has(foldStoreKey(f, keyOffset))).map((f) => f.key)),
        [chatFolds, openFolds, keyOffset]
    );
    const isOpen = (fold: Fold): boolean => openKeys.has(fold.key);
    // the step lists a fold draws above its line are cut out of the prose they sit in (the spec's decision 7); the
    // conversation's own lists while no fold lifts one
    const liftedLists = useMemo(() => withoutLifted(stepLists, chatFolds), [stepLists, chatFolds]);
    // a turn's earlier agent items, by the item that ends it: its files, boards and canvas peek are read from all of them
    const othersOf = useMemo(() => {
        const byEnd = new Map<string, ChatItem[]>();
        for (const item of items) {
            const end = item.kind === "agent" ? allFolds.endOf.get(item.key) : undefined;
            if (end != null && end !== item.key) {
                byEnd.set(end, [...(byEnd.get(end) ?? []), item]);
            }
        }
        return byEnd;
    }, [items, allFolds]);
    // the board cards, one string of board keys per item that draws them (DrawnItem.boards): a board's newest card is under
    // the end of the turn of the item that drew on it last
    const boardsByItem = useMemo(() => {
        const byItem = new Map<string, string>();
        for (const [board, itemKey] of newestBoards) {
            const end = allFolds.endOf.get(itemKey) ?? itemKey;
            byItem.set(end, `${byItem.get(end) ?? ""}${board}\n`);
        }
        return byItem;
    }, [newestBoards, allFolds]);
    // The members whose fold changed in this commit were handed in by their Arriving effects, which run before this
    // component's own: they are handled together here, before any layout effect below that reads the layout (the follow-ups
    // spec's decision 3). The view is the scroller's box, or the last screenful of the open layout while it follows its tail
    const foldBatch = useRef<FoldMember[]>([]).current;
    useLayoutEffect(() => {
        moveFolds(foldBatch.splice(0), (): FoldView => {
            const scroller = scrollParent(rootRef.current);
            if (scroller == null) {
                return { top: 0, bottom: window.innerHeight };
            }
            const box = scroller.getBoundingClientRect();
            return foldView(
                { top: box.top, bottom: box.bottom },
                isStuck?.() === true
                    ? {
                          scrollTop: scroller.scrollTop,
                          scrollHeight: scroller.scrollHeight,
                          clientHeight: scroller.clientHeight,
                      }
                    : null
            );
        });
    });
    useLayoutEffect(() => {
        lastDrawn.current = {
            items: visibleKeys,
            offset: keyOffset,
            parts: new Set(
                visible.flatMap((item) => (item.kind === "agent" ? item.parts.map((_, p) => `${item.key}#${p}`) : []))
            ),
            judges: new Set(visible.flatMap((item) => judgeKeys.get(item.key) ?? [])),
            // the rounds whose line was drawn: a round's line opens on the spring the first time it is
            marks: new Set(visible.flatMap((item) => (marks.lines.get(item.key) ?? []).map((line) => line.pairId))),
            // the folds whose line was drawn: a line opens on the spring the first time it is (a turn ending in view). Read
            // from the lines of the items drawn, not from every fold of the conversation
            folds: new Set(
                visible.flatMap((item) =>
                    item.kind === "agent"
                        ? item.parts.flatMap((_, p) => {
                              const fold = chatFolds.lineAt.get(stepsPartKey(item.key, p));
                              return fold != null ? [fold.key] : [];
                          })
                        : []
                )
            ),
        };
    });
    // a fold is kept by its item's key and its part's place in the item, so it stays with its item as entries arrive; the key
    // is the item's stableKey (its entry index less keyOffset), so it stays with its item when entries are put in front too
    // (a raw key moves with every one, and a window loaded from a prompt gives it to another entry). The value is the
    // person's own choice (true opened, false folded); a stretch they never touched is open while it grows
    const [opened, setOpened] = useState<Map<string, boolean>>(new Map());
    const rootRef = useRef<HTMLDivElement>(null);
    // the prompt of the turn at the top of the view stays pinned there, its bubble in view or not, the end of the
    // conversation included (from the first prompt down; above it nothing pins); `prompts` is the text of each
    // data-user-prompt bubble, in document order (only YouBubble's prompt branch carries it, not the command bubble, nor the ✓ row a message that
    // answered a brainstorm question draws in its place, nor a run-ended message, which draws nothing, nor a message of only
    // pictures or files, which carries it only when it says something: pinnedLabel), which the bar shows for the pinned index
    // In a pair's working agent the judges' replies pin and list too, as the pair's own conversation does (pairpane.tsx):
    // each relayed judge card (chatpairrelay.tsx ReplyCard) and each withheld one carries data-user-prompt, in the order
    // drawn here (an item's row, then the withheld replies after it), and the list reads "Judge & you" with who wrote each
    // Each entry also names the reply its judge session started from (roundStartOf): the band shows its first line over
    // the entry, and a press there scrolls to it
    const pinned = usePinnedPrompt(rootRef, "always");
    const promptEntries = visible.flatMap((item): { text: string; tag: string; start?: string | null }[] => {
        const start = roundStartOf(marks, item.key);
        const after = (marks.withheld.get(item.key) ?? []).map((r) => ({
            text: quoteLine(r.message.text, 200),
            tag: "Judge",
            start,
        }));
        if (item.kind === "sent" && item.relay?.kind === "relay") {
            const judged = item.relay.messages.filter((m) => m.from === "judge" && m.text !== "");
            return [...judged.map((m) => ({ text: quoteLine(m.text, 200), tag: "Judge", start })), ...after];
        }
        if (item.kind !== "you" || "command" in item || answers.has(item.key) || endedMessages.has(item.key)) {
            return after;
        }
        // a question forwarded from a board pins by your words, as its bubble shows them (not the marker line)
        const label = pinnedLabel(wordsOf(item.text));
        return [...(label != null ? [{ text: label, tag: "You", start }] : []), ...after];
    });
    const prompts = promptEntries.map((e) => e.text);
    const judgesPinned = promptEntries.some((e) => e.tag === "Judge");
    const promptTags = judgesPinned ? promptEntries.map((e) => e.tag) : undefined;
    // (promptEntries is new each render, so this is too; it reads the items only in a Chat that has a judge session)
    const roundRoots = promptEntries.some((e) => e.start != null)
        ? (() => {
              const byKey = new Map(items.map((item) => [item.key, item]));
              return promptEntries.map((e) =>
                  e.start != null ? { key: e.start, text: quoteLine(replyFirstLine(byKey.get(e.start)), 200) } : null
              );
          })()
        : undefined;
    // the place before "Show earlier" draws items in front (chathold.ts): the rows in view with their tops, the scroll and the
    // page's height, and the entry that was first then (entryKey: its index less keyOffset, which names it across the load;
    // the raw key of an item drawn from a prompt is "you:0" before and after). It is noted at the press, at each commit while
    // a place is drawn back to (`win.reach`) and again in the render that draws the items, and written back by the rows
    const hold = useRef<Hold | null>(null);
    const placedFor = useRef<string | undefined>(undefined); // the placeId whose kept place was looked up
    const live = useRef(drawnVisible);
    live.current = drawnVisible;
    const offsetRef = useRef(keyOffset);
    offsetRef.current = keyOffset;

    // `shown` is what the stretch drew when it was pressed (its default included), so the press flips what the person sees.
    // `key` is the part's raw key as of the render that drew the part, kept under its stableKey at the keyOffset of that
    // render (offsetRef, set in each). A render at another keyOffset draws every item and part again (DrawnItem.offset, and
    // the keyOffset in a part's `from`), so no element React kept holds a `toggle` whose raw key names another entry now
    const toggle = (key: string, shown: boolean) =>
        setOpened((prev) => new Map(prev).set(stableKey(key, offsetRef.current), !shown));

    // the entry the first visible item starts at, by its name across loads in front; a link to a side chat and a lost `!`
    // start at none
    const firstVisible = visible.find((it) => startsAtEntry(it.key))?.key;
    const firstEntry = firstVisible != null ? entryKey(firstVisible, keyOffset) : undefined;

    // the place now, for the hold to put back once the items are drawn in front, noted as the entry `first` was first (null
    // with no scroller to read it from)
    const noteHere = (first: number | undefined): Hold | null => {
        const root = rootRef.current;
        const scroller = scrollParent(root);
        return root != null && scroller != null ? noteHold(scroller, root, first) : null;
    };
    // A hold waiting for the items to be drawn in front is noted again in the render that draws them, while the page still
    // holds the old rows, so the note is never older than a scroll (one taken on the scroll event would be: it comes a frame
    // after the scroll). It keeps the `first` it waits for. Only this render reads the page; a thrown-away one leaves a newer note
    const waiting = hold.current;
    if (waiting != null && waiting.first !== firstEntry) {
        hold.current = noteHere(waiting.first) ?? waiting;
    }

    const showEarlier = () => {
        hold.current = noteHere(firstEntry);
        // the turns are counted above the first item drawn; fewer loaded there, earlier lines are read first
        const start = earlierTurnStart(items, hidden, CHAT_EARLIER_TURNS, isTurn);
        if (start != null || onLoadEarlier == null) {
            setWin((w) => ({ ...w, shown: items.length - (start ?? 0), exact: true, reach: undefined }));
        } else {
            // what is drawn now stays drawn while the lines are read (no longer held up by the floor once `exact`)
            const drawnNow = windowed.length;
            setWin((w) => ({ ...w, shown: drawnNow, asked: true, exact: true, reach: undefined }));
            onLoadEarlier(CHAT_EARLIER_TURNS);
        }
    };

    // items drawn in front push what the reader is looking at down: scroll so the first row of those they were looking at
    // (as the render that drew them noted it, above) that is still drawn is back at its top (holdScroll; the old rule by the
    // page's height only when none is left). Only once the first drawn entry changed, so entries arriving at the end after a
    // load that gave nothing move nothing
    const firstKey = visible[0]?.key;
    useLayoutEffect(() => {
        const before = hold.current;
        const scroller = scrollParent(rootRef.current);
        if (before == null || scroller == null || before.first === firstEntry) {
            return;
        }
        hold.current = null;
        holdScroll(scroller, before);
    }, [firstEntry]);

    // How far up the reader drew it, which a mount again draws back to (transcriptplace.ts drawnFrom): kept only once
    // they chose it, so a Chat they never drew further up opens on its default part. The effect runs when the first drawn
    // entry changes, named across loads in front (entryKey): a window loaded from a prompt starts at "you:0" every time
    const drawnFirst = windowed.find((it) => startsAtEntry(it.key))?.key;
    const drawnEntry = drawnFirst != null ? entryKey(drawnFirst, keyOffset) : undefined;
    useEffect(() => {
        if (placeId != null && win.exact && win.reach == null && drawnFirst != null) {
            keepDrawnFrom(placeId, anchorOf(entries, keyIndex(drawnFirst)));
        }
    }, [placeId, win.exact, win.reach, drawnEntry]);
    // Drawing back to it while its item is above the lines read: earlier lines are read (after the fill that follows the
    // first read) until it is in, and the scroll is noted at each commit meanwhile, so what is in view stays put when the
    // items are drawn in front of it (the effect above). With the start reached and the item not found (the file was
    // written again), the default part stays and nothing is kept
    useLayoutEffect(() => {
        if (win.reach == null) {
            return;
        }
        hold.current = noteHere(firstEntry);
    });
    useEffect(() => {
        if (win.reach == null || catchingUp) {
            return;
        }
        if (onLoadEarlier != null) {
            onLoadEarlier();
            return;
        }
        if (placeId != null) {
            keepDrawnFrom(placeId, undefined);
        }
        setWin((w) => ({ ...w, reach: undefined }));
    }, [win.reach, catchingUp, items.length]);

    // Scrolled up to the top, the reader gets the earlier items without pressing Show earlier (chatearlier.ts): only once
    // they moved the scroll by hand, so the first load, a restored place and the unread jump read and draw no more than
    // before. Measured on each scroll and each change of the items, not observed: after a step the top may stay near and
    // fire nothing new
    const armedRef = useRef(false);
    const reachedAt = useRef<number | null>(null); // the item count the earlier lines were last asked for at
    const earlierLive = useRef({ showEarlier, hidden, itemCount: items.length, canLoad: onLoadEarlier != null });
    earlierLive.current = { showEarlier, hidden, itemCount: items.length, canLoad: onLoadEarlier != null };
    const checkEarlier = useCallback(() => {
        const scroller = scrollParent(rootRef.current);
        const root = rootRef.current;
        if (scroller == null || root == null || scroller.clientHeight === 0) {
            return;
        }
        const now = earlierLive.current;
        const action = earlierAction({
            armed: armedRef.current,
            topGap: scroller.getBoundingClientRect().top - root.getBoundingClientRect().top,
            hidden: now.hidden,
            itemCount: now.itemCount,
            canLoad: now.canLoad,
            reachedAt: reachedAt.current,
        });
        if (action === "reach") {
            reachedAt.current = now.itemCount;
        }
        if (action !== "none") {
            now.showEarlier();
        }
    }, []);
    useEffect(() => {
        armedRef.current = false;
        reachedAt.current = null;
    }, [placeId]);
    useEffect(() => {
        checkEarlier();
    }, [checkEarlier, firstKey, items.length]);
    useEffect(() => {
        const scroller = scrollParent(rootRef.current);
        if (scroller == null) {
            return;
        }
        const arm = (e: Event) => {
            // a press counts only on the scroller itself (its scrollbar), not a click on a row
            if (e.type === "pointerdown" && e.target !== scroller) {
                return;
            }
            if (readerScrolls(e as WheelEvent & KeyboardEvent)) {
                armedRef.current = true;
                // a wheel at the very top scrolls nothing, so it fires no scroll event to check on
                checkEarlier();
            }
        };
        const kinds = ["wheel", "keydown", "touchmove", "pointerdown"] as const;
        for (const kind of kinds) {
            scroller.addEventListener(kind, arm, { passive: true });
        }
        scroller.addEventListener("scroll", checkEarlier, { passive: true });
        return () => {
            for (const kind of kinds) {
                scroller.removeEventListener(kind, arm);
            }
            scroller.removeEventListener("scroll", checkEarlier);
        };
    }, [checkEarlier]);

    // Whether the scroller has a size. A board's bubble mounts its Chat hidden (display: none) and opens its window a
    // moment later: a place restored or an unread jump made before then reads every rect as 0 and is spent on a view
    // that is not there, so both wait for this
    const [sized, setSized] = useState(false);
    useLayoutEffect(() => {
        const scroller = scrollParent(rootRef.current);
        if (scroller == null) {
            return;
        }
        const check = () => setSized(scroller.clientHeight > 0);
        check();
        const ro = new ResizeObserver(check);
        ro.observe(scroller);
        return () => ro.disconnect();
    }, []);

    // opened again under a kept place: draw back to the item holding it and scroll it to the top, at the same depth
    useLayoutEffect(() => {
        // unread turns on open: the jump to the first of them wins over the kept place, unless a Chat of the agent
        // already made it since the agent came on screen (this one mounted again: back where the reader was)
        if (
            !sized ||
            placeId == null ||
            placedFor.current === placeId ||
            items.length === 0 ||
            (unreadOpen != null && !unreadOpen.taken)
        ) {
            return;
        }
        const kept = transcriptPlace(placeId);
        if (kept == null) {
            placedFor.current = placeId;
            return;
        }
        // the kept entry's index in these entries: by its anchor's record where it has one, -1 while that record is above
        // the lines read so far; else by its key, kept less the window's offset then. A key counts from the window's first
        // read, and the window may have been read again from another line since (the cache keeps only the last few), where
        // the same key names an entry far above the one kept
        const anchored = kept.anchor != null ? anchorIndex(entries, kept.anchor) : null;
        const place = { ...kept, key: anchored ?? kept.key + keyOffset };
        // the last item starting at or before the kept entry holds it
        const at = anchored === -1 ? -1 : itemHolding(items, place.key);
        if (at < 0) {
            // kept above the lines read so far (the first read is the transcript's last few dozen lines): wait for the
            // fill that follows it (catchingUp), then read earlier; this runs again when they bring items
            if (catchingUp) {
                return;
            }
            if (onLoadEarlier != null) {
                onLoadEarlier();
                return;
            }
            placedFor.current = placeId;
            getApi().sendLog(
                `[chat-place] ${placeId}: kept place not found (${anchored == null ? "key" : "anchor"}), left where it was`
            );
            return;
        }
        const need = items.length - at;
        if (need > visible.length) {
            setWin((w) => ({ ...w, shown: need })); // drawn on the next render, when this runs again
            return;
        }
        placedFor.current = placeId;
        // the last drawn item starting at or before the kept entry (as itemHolding finds it: one that starts at no entry, a
        // link to a side chat or a lost `!`, is passed over): a line that draws nothing has no element to scroll to. Its
        // place among the drawn items counts those before it, which are rows of their own
        let drawnAt = -1;
        drawnVisible.forEach((it, n) => {
            if (startsAtEntry(it.key) && keyIndex(it.key) <= place.key) {
                drawnAt = n;
            }
        });
        const rows = rootRef.current?.querySelectorAll<HTMLElement>(":scope > [data-chat-item]");
        // a place kept on a row that a folded turn hides now (the turn finished while the reader was away) goes to the
        // nearest row above it that is drawn, at its top: the reader's offset was into a row that has no box
        let shownAt = drawnAt;
        while (rows != null && shownAt > 0 && rows[shownAt] != null && !rowDrawn(rows[shownAt])) {
            shownAt--;
        }
        const el = drawnAt >= 0 ? rows?.[shownAt] : undefined;
        const scroller = scrollParent(rootRef.current);
        if (el != null && scroller != null) {
            // a window still scaling in draws the distance shorter than it is laid out (layoutPerScreenPx)
            const box = scroller.getBoundingClientRect();
            scroller.scrollTop +=
                (el.getBoundingClientRect().top - box.top) * layoutPerScreenPx(scroller.offsetHeight, box.height) +
                (shownAt === drawnAt ? place.offset : 0);
            // a diagnostic: Chat opened above its end on a turn the reader did not leave it on, now and then (2026-12-08)
            getApi().sendLog(
                `[chat-place] ${placeId}: restored to item ${drawnAt + 1} of ${drawnVisible.length} (entry ${place.key}, ${anchored == null ? `by key ${kept.key}+${keyOffset}` : "by anchor"}), top ${Math.round(scroller.scrollTop)} of ${scroller.scrollHeight}px`
            );
        }
    }, [sized, placeId, items.length, visible.length, keyOffset, unreadOpen, catchingUp]);

    // Opened on screen with unread turns: draw back to the first of them and scroll its rule to the top of the view, then
    // let go of the tail (useStickToBottom), so what arrives at the end no longer pulls the view down. With none found to
    // stand over, the conversation goes to its end, as it opens with nothing unread
    useLayoutEffect(() => {
        const root = rootRef.current;
        const scroller = scrollParent(root);
        if (!sized || rule == null || jumpedSeq === rule.seq || root == null || scroller == null) {
            return;
        }
        // mounted again while the agent stays on screen, after a Chat of it already went to these turns: no second jump
        // (the kept place puts the reader back); the turns are read from here as the reader scrolls
        if (unreadOpen?.taken === true) {
            setJumpedSeq(rule.seq);
            getApi().sendLog(
                `[chat-unread] mounted again, no jump: already opened at the unread turns (${placeId ?? "no place"})`
            );
            return;
        }
        const ruleEntry = rule.entry;
        const at = ruleEntry == null ? -1 : itemAtEntry(items, ruleEntry, keyOffset);
        // the turn's first entry, named as the kept place names one: by its record's anchor where it has one, and by its
        // key (less the window's offset) otherwise, as a transcript with no record ids has none
        const first =
            ruleEntry != null && at >= 0
                ? { key: ruleEntry, anchor: anchorOf(entries, keyIndex(items[at].key)) }
                : undefined;
        // back on the turn it already went to, which the reader left part read: the kept place restores them (the
        // effect above runs once the open is taken), where they were, not at the turn's start again
        if (
            unread != null &&
            returnsToKeptPlace(
                unreadOpenedAt(unread.agentId),
                first,
                placeId != null && transcriptPlace(placeId) != null
            )
        ) {
            setJumpedSeq(rule.seq);
            takeUnreadOpen(unread.agentId);
            getApi().sendLog(
                `[chat-unread] back at the turn already opened at, to the kept place (${rule.n} of ${rule.of} unread, ${placeId})`
            );
            return;
        }
        const need = items.length - at;
        if (at >= 0 && need > visible.length) {
            setWin((w) => ({ ...w, shown: need })); // drawn on the next render, when this runs again
            return;
        }
        placedFor.current = placeId;
        setJumpedSeq(rule.seq);
        if (unread != null) {
            takeUnreadOpen(unread.agentId);
            noteUnreadOpenedAt(unread.agentId, first);
        }
        // a diagnostic, to see what opens Chat above the end: the count it came with and the turns it found for it
        getApi().sendLog(
            `[chat-unread] opens at ${rule.n} of ${rule.of} unread turns (seq ${rule.seq}, ${placeId ?? "no place"})`
        );
        const el = at >= 0 ? root.querySelector<HTMLElement>(":scope > [data-chat-unread-rule]") : null;
        if (el == null) {
            scroller.scrollTop = scroller.scrollHeight;
            root.dispatchEvent(new Event(FOLLOW_TAIL_EVENT, { bubbles: true }));
            return;
        }
        const box = scroller.getBoundingClientRect();
        scroller.scrollTop +=
            (el.getBoundingClientRect().top - box.top - pinnedBandReach(root, scroller)) *
                layoutPerScreenPx(scroller.offsetHeight, box.height) -
            UNREAD_JUMP_MARGIN;
        root.dispatchEvent(new Event(tailEventAfterJump(scroller), { bubbles: true }));
    }, [sized, rule, jumpedSeq, items, visible.length, placeId, unreadOpen, keyOffset]);
    useUnreadReading(rootRef, items, unread, unreadOpen == null || (rule != null && jumpedSeq === rule.seq));

    // A click on a quote in your bubble goes to the turn it came from (chatquotesource.ts): the window draws back to it if
    // it left it out, then its passage is scrolled to the middle and painted (chatquotejump.ts). A quote whose source is
    // not above it (gone with the history not loaded, or reworded) says so under itself. `key` is the source's stableKey (its
    // entry index less keyOffset: a load in front between the click and the jump renumbers every raw key, and the same raw
    // key then names another entry), found again among the items by theirs. `seq` tells two clicks on the same quote apart.
    const [quoteJump, setQuoteJump] = useState<{ key: string; probe: string; seq: number } | null>(null);
    const quoteDone = useRef(0);
    const quoteFrame = useRef(0);
    // the jump opened a fold (it is drawing it open at once, with no spring: the passage is centred where it will stay)
    const quoteOpensFold = useRef(false);
    const onQuoteClick = (e: React.MouseEvent) => {
        const quote = quoteAt(e.target);
        // a drag that selected text in the quote ends in a click too: it is for Reply, not a jump
        if (quote == null || (window.getSelection()?.toString() ?? "") !== "") {
            return;
        }
        const key = quote.closest<HTMLElement>("[data-chat-item]")?.dataset.chatItem;
        const from = items.findIndex((it) => it.key === key);
        const found = from < 0 ? null : findQuoteSource(items, from, quote.innerText);
        if (found == null || roundFold.hidden.has(items[found.index].key)) {
            flagMissing(quote);
            return;
        }
        const source = stableKey(items[found.index].key, keyOffset);
        setQuoteJump((j) => ({ key: source, probe: found.probe, seq: (j?.seq ?? 0) + 1 }));
    };
    useLayoutEffect(() => {
        const root = rootRef.current;
        const scroller = scrollParent(root);
        if (quoteJump == null || quoteDone.current === quoteJump.seq || root == null || scroller == null) {
            return;
        }
        const at = items.findIndex((it) => stableKey(it.key, keyOffset) === quoteJump.key);
        const need = items.length - at;
        // the window's count, not what a folded round leaves of it: the source itself was never in a folded round
        if (at >= 0 && need > windowed.length) {
            setWin((w) => ({ ...w, shown: need })); // drawn on the next render, when this runs again
            return;
        }
        quoteDone.current = quoteJump.seq;
        // the row is drawn under its item's raw key, which is not the stable one it was found by
        const el =
            at >= 0
                ? root.querySelector<HTMLElement>(`:scope > [data-chat-item="${CSS.escape(items[at].key)}"]`)
                : null;
        if (el == null) {
            return;
        }
        // a fold that hides the passage is opened, and the passage looked for again once the turn has grown
        let opens = 0;
        // when the wait for a closed fold to draw the passage ends (null: not waiting yet)
        let waitUntil: number | null = null;
        const go = () => {
            quoteFrame.current = 0;
            const range = rangeOfProbe(el, quoteJump.probe);
            if (range == null && opens < 2 && openFold(el)) {
                opens++;
                quoteFrame.current = requestAnimationFrame(go);
                return;
            }
            if (range == null) {
                // the turn holds the quote but draws it otherwise (a formula): the turn itself is the place
                scrollToTurn(root, el, !reduceMotion);
                return;
            }
            // The passage is in a member of a folded turn that is closed (it has no box to scroll to): the fold opens, and
            // stays open as a press would leave it (the spec's decision 15), and the passage is looked for again on each
            // frame, for up to QUOTE_FOLD_MS, until the turn has drawn it. A fold the jump opens draws at once: the passage
            // is centred where it will stay, not where a spring has got to. A fold the person had pressed open is already
            // on its spring, its members that wait not drawn yet: the jump leaves it to its motion and waits for it.
            const closed = closedFoldAt(range);
            if (closed != null) {
                const fold = chatFolds.folds.find((f) => f.key === closed);
                if (fold == null || (waitUntil != null && performance.now() >= waitUntil)) {
                    quoteOpensFold.current = false;
                    return;
                }
                if (waitUntil == null) {
                    waitUntil = performance.now() + QUOTE_FOLD_MS;
                    if (!isOpen(fold)) {
                        quoteOpensFold.current = true;
                        openTurnFold(foldScope, foldStoreKey(fold, offsetRef.current));
                    }
                }
                quoteFrame.current = requestAnimationFrame(go);
                return;
            }
            quoteOpensFold.current = false;
            centreRange(root, scroller, range, !reduceMotion);
            paintQuoteSource(range, scroller);
        };
        go();
    }, [quoteJump, items, windowed.length, reduceMotion, keyOffset]);
    useEffect(
        () => () => {
            cancelAnimationFrame(quoteFrame.current);
            clearQuoteSource();
        },
        []
    );

    // keeps where the reader is, at most once a frame while they scroll: the item at the top of the view and how far
    // into it, or nothing once they are at the end. Not before the kept place was restored, nor while the view has no size
    useLayoutEffect(() => {
        const root = rootRef.current;
        const scroller = scrollParent(root);
        if (placeId == null || root == null || scroller == null) {
            return;
        }
        let frame = 0;
        const keep = () => {
            frame = 0;
            if (placedFor.current !== placeId || scroller.clientHeight === 0) {
                return;
            }
            if (isNearBottom(scroller)) {
                keepTranscriptPlace(placeId, null);
                return;
            }
            const drawn = root.querySelectorAll<HTMLElement>(":scope > [data-chat-item]");
            const box = scroller.getBoundingClientRect();
            const viewTop = box.top;
            // a row a closed fold hides has no box: its bottom is the one of the nearest row above it that is drawn
            // (shownRowBottom), so the bottoms stay in order for the search
            const below = firstItemBelow(drawn.length, (i) => shownRowBottom(drawn[i]), viewTop);
            // a link to a side chat or a lost `!` holds no entry to keep a place by (its key has no index): the item before
            // it is kept, and the offset reaches down from that one's top over the rows between. A row a closed fold hides
            // holds none either: the place is kept on the row above it that is drawn
            let at = below;
            while (at >= 0 && at < drawn.length && (!startsAtEntry(live.current[at].key) || !rowDrawn(drawn[at]))) {
                at--;
            }
            const item = live.current[at];
            if (below >= drawn.length || at < 0 || item == null) {
                return;
            }
            keepTranscriptPlace(placeId, {
                key: keyIndex(item.key) - offsetRef.current,
                anchor: anchorOf(entriesRef.current, keyIndex(item.key)),
                // in layout px, as the restore adds it: a scroll while the window scales in reads it shorter
                offset:
                    (viewTop - drawn[at].getBoundingClientRect().top) *
                    layoutPerScreenPx(scroller.offsetHeight, box.height),
            });
        };
        const onScroll = () => {
            if (frame === 0) {
                frame = requestAnimationFrame(keep);
            }
        };
        scroller.addEventListener("scroll", onScroll, { passive: true });
        return () => {
            scroller.removeEventListener("scroll", onScroll);
            cancelAnimationFrame(frame);
        };
    }, [placeId]);
    // the place kept across a change of the column's width, or while Chat is hidden; after the restore and the jumps
    // above, so it notes what they wrote
    useChatWidthHold(rootRef, placeId, isStuck);
    // a diagnostic: logs the view moving far with no input (chatdriftwatch.ts)
    useChatDriftWatch(rootRef, placeId);

    // Both read what is current when they are used, never what the render that made them saw: an item's element is kept
    // while the item is unchanged (drawnItems below), so the handlers inside it outlive the render that created them.
    const entriesRef = useRef(entries);
    entriesRef.current = entries;
    const openTerminalRef = useRef(onOpenTerminal);
    openTerminalRef.current = onOpenTerminal;
    const openTerminal = useCallback(() => openTerminalRef.current?.(), []);
    // Fork from here is offered while the agent can fork (a Claude agent with a .jsonl transcript, which can arrive after
    // the first items were drawn: DrawnItem.fork), and runs through a ref for the same reason as the two above
    const canFork = !!model && !!agent && canForkInChat(agent);
    const forkRef = useRef<((p: ForkPoint) => void) | null>(null);
    forkRef.current = canFork ? (p) => forkFromChat(model!, agent!, p) : null;
    const forkHere = useCallback((p: ForkPoint) => forkRef.current?.(p), []);
    // a /btw's link opens its side chat in this agent's Ask tab, through a ref for the same reason
    const sideChatRef = useRef<{ agentId: string; blockId: string } | null>(null);
    sideChatRef.current = agent?.blockId != null ? { agentId: agent.id, blockId: agent.blockId } : null;
    const openSideChat = useCallback((chatId: string) => {
        const at = sideChatRef.current;
        if (at != null) {
            showSideChat(at.agentId, at.blockId, chatId);
        }
    }, []);
    // the card of a finished turn's files opens a file in the rail, in a tab of its own beside the terminal, and Open Diff
    // the Diff on the agent's working tree (a relative path with no cwd to read it against falls back to the Diff on it);
    // only with the cockpit and the agent around (a transcript of an ended session has nothing to open them in), through
    // a ref as above
    const canOpenDiff = !!model && !!agent;
    const diffRef = useRef<((path?: string) => void) | null>(null);
    diffRef.current = canOpenDiff
        ? (path) => {
              const abs = path == null ? null : turnFileAbs(path, cwd);
              if (abs == null) {
                  openDiff(model!, agentDiffScope(agent!.id, agent!.name, agent!.agent), path);
                  return;
              }
              // reread: the agent may have changed it since its tab was last open; it opens on its Diff against the
              // last commit, read from the file's own folder (it may sit in a worktree under the agent's directory)
              const open = (at: string) =>
                  openFileInPanel(model!, agent!.id, {
                      abs: at,
                      root: cwd || null,
                      reread: Date.now(),
                      diff: turnFileDiff(at) ?? undefined,
                  });
              // a path the session wrote on the other machine (Windows `d:\…` read on a Mac) is looked for under the
              // agent's directory here; found nowhere, it opens as written and the tab says the file is gone
              const guesses = foreignPathGuesses(abs, cwd, isWindows());
              if (guesses.length === 0) {
                  open(abs);
                  return;
              }
              fireAndForget(async () => open((await firstExistingFile(guesses)) ?? abs));
          }
        : null;
    const openTurnDiff = useCallback((path?: string) => diffRef.current?.(path), []);
    // Add to initiative… is offered in a live Claude agent's Chat (a caller that passed the cockpit and the agent). It
    // opens a card after the last item as it is when asked, so the item key and the agent go through a ref as well
    const initiativeRef = useRef<{ agentId: string; anchor: string } | null>(null);
    initiativeRef.current = canAddInitiative
        ? { agentId: agent!.id, anchor: items[items.length - 1]?.key ?? "" }
        : null;
    const addToInitiative = useCallback((text: string) => {
        const at = initiativeRef.current;
        if (at != null) {
            openMessageCard(at.agentId, at.anchor, text);
        }
    }, []);
    // compact and without icons, as Claude desktop's: a group per kind of action, and a note only where the label
    // does not say what happens (Fork keeps this session)
    const copyMenu: CopyMenu = useCallback(
        (text, fork, initiative) => (e) => {
            const link = linkAt(e.target);
            ContextMenuModel.getInstance().showContextMenu(
                [
                    ...pictureMenuItems(e.target),
                    ...(link != null
                        ? [{ label: "Copy link", click: () => void navigator.clipboard.writeText(link) }]
                        : []),
                    { label: "Copy text", click: () => void navigator.clipboard.writeText(text) },
                    {
                        label: "Copy conversation",
                        click: () => void navigator.clipboard.writeText(conversationText(entriesRef.current)),
                    },
                    ...(initiative != null
                        ? [
                              { type: "separator" as const },
                              { label: "Add to initiative…", click: () => addToInitiative(initiative) },
                          ]
                        : []),
                    ...(fork != null
                        ? [
                              { type: "separator" as const },
                              {
                                  label: "Fork from here",
                                  note: "Starts a new session, keeps this one",
                                  click: () => forkRef.current?.(fork),
                              },
                          ]
                        : []),
                ],
                e,
                { compact: true }
            );
        },
        [addToInitiative]
    );

    // what a verdict card is doing: it is the last thing drawn (in the last item drawn, with the agent having gone on
    // after it no further than the closing words of the same reply: agentWentOn), and the agent works or waits, your
    // message follows it, or you already answered it (chatverdict.ts verdictMode)
    const verdictModeOf = (
        item: Extract<ChatItem, { kind: "agent" }>,
        part: Extract<AgentPart, { kind: "verdict" }>,
        p: number,
        ctx: ItemCtx
    ): VerdictMode =>
        verdictMode({
            last: ctx.lastDrawn && !agentWentOn(entries, item.parts, p),
            live: !exited,
            working: toolsLive,
            nextIsYou: ctx.nextIsYou,
            record: verdictRecords.get(part.key) ?? null,
            v: part.verdict,
        });
    // Everything an item's cards draw from that the item itself does not hold, as one string for the kept element to be
    // compared by: whether the agent exited, the agent fields a card sends and opens through (a kept element would hold a
    // stale one), each verdict's mode, for each run call the place its run draws at and the run-ended message that folds
    // it (the message is an item of its own, so its arrival does not change the item holding the call), for each prose
    // part the council whose summary it is (the report's arrival can be a marker before the item), and for a
    // handoff or a Doc review that the dock holds or the exited agent draws static (so `exited` is in the string). "" for
    // an item with no card.
    const cardsOf = (item: ChatItem, ctx: ItemCtx): string => {
        // a background subagent's finish notice opens the child of this agent its tool-use id names
        if (item.kind === "marker" && item.item.kind === "notification") {
            return ["notification", agent?.id].join("\n");
        }
        if (item.kind !== "agent") {
            return "";
        }
        const out: string[] = [];
        item.parts.forEach((part, p) => {
            if (part.kind === "verdict") {
                out.push(JSON.stringify(verdictModeOf(item, part, p, ctx)));
            } else if (part.kind === "handoff") {
                out.push("handoff");
            } else if (part.kind === "docreview") {
                out.push("docreview");
            } else if (part.kind === "ask") {
                // one still waiting is the dock's while the agent lives, the card once it exited
                out.push("ask");
            } else if (part.kind === "boarddraw") {
                // the end-of-turn card reads the agent's project and the cockpit it opens the board in
                out.push(`board:${model != null}`);
            } else if (part.kind === "agentsend" || part.kind === "agentanswer") {
                // the badge of the agent at the other end opens through the chat's links
                out.push(`peer:${model != null}`);
            } else if (part.kind === "runstart") {
                const slot = placed.byAnchor.get(part.key);
                const ended = slot?.runId != null ? endedByRun.get(slot.runId) : undefined;
                out.push(JSON.stringify([slot ?? null, slot != null && drawsRunCard(slot), ended?.text ?? null]));
            } else if (part.kind === "prose") {
                const id = summaryOf.get(`${item.key}#${p}`);
                if (id != null) {
                    out.push(`summary:${id}`);
                }
            }
        });
        // the line of the turn's files, which hangs under the item that ends the turn (its work may be in an earlier item):
        // its folders read against the cwd, its rows open (the rail, the Diff) only with an agent
        if (chatFolds.turns.has(item.key) || item.parts.some((part) => part.kind === "work")) {
            out.push(`files:${cwd ?? ""}:${canOpenDiff}`);
        }
        return out.length === 0
            ? ""
            : [
                  exited,
                  agent?.id,
                  agent?.blockId,
                  agent?.sleeping != null,
                  agent?.name,
                  agent?.project,
                  agent?.transcriptPath,
                  ...out,
              ].join("\n");
    };

    const drawPart = (
        item: Extract<ChatItem, { kind: "agent" }>,
        part: AgentPart,
        p: number,
        last: boolean,
        ctx: ItemCtx,
        // a reply of a folded turn that was opened: a step down the ink ramp
        muted: boolean
    ): ReactNode => {
        const key = `${item.key}#${p}`;
        switch (part.kind) {
            // what the agent said: a document column, no bubble and no avatar (only your messages are bubbles); its tools
            // and files sit between the paragraphs, and the copy button hangs in the gap under the text
            case "prose": {
                // a reply still being written: drawn as the stored one will be, but with no fold, copy or fork yet
                // StepsPart: a ```arc-steps block in it finds its turn's list by this part's key (chatsteplist.ts)
                // A reply that sums a council up (summaryOf) draws inside that council's panel, live or stored
                const summaryId = summaryOf.get(`${item.key}#${p}`);
                const inPanel = (node: ReactNode) =>
                    summaryId != null && model != null ? (
                        <ChatCouncilSummary councilId={summaryId} model={model}>
                            {node}
                        </ChatCouncilSummary>
                    ) : (
                        node
                    );
                if (part.live) {
                    return (
                        <div data-chat-prose data-chat-live className="relative mb-3 min-w-0 max-w-full self-stretch">
                            {inPanel(
                                <StepsPart partKey={stepsPartKey(item.key, p)}>
                                    <LiveProseText text={part.text} />
                                </StepsPart>
                            )}
                        </div>
                    );
                }
                const fork = canFork ? forkPointOfProse(part) : null;
                // Copy leaves out the pair list and judge marks drawn as cards under the text
                const copyText = withoutPairBlocks(part.text);
                return (
                    <div
                        data-chat-prose
                        onContextMenu={copyMenu(copyText, fork, canAddInitiative ? part.text : null)}
                        className="group relative mb-3 min-w-0 max-w-full self-stretch"
                    >
                        {inPanel(
                            <StepsPart partKey={stepsPartKey(item.key, p)}>
                                <ProseText text={part.text} muted={muted} />
                            </StepsPart>
                        )}
                        {/* only the turn's last text has the row: the text between tool calls is not a reply of its
                            own, and its right-click menu still copies it and forks from it */}
                        {p === lastReplyOf(item.parts) ? (
                            <BubbleCopy
                                text={copyText}
                                align="left"
                                at={part.at}
                                onFork={fork != null ? () => forkRef.current?.(fork) : undefined}
                                onAddInitiative={canAddInitiative ? () => addToInitiative(part.text) : undefined}
                                judgeFrom={judgeParts.get(key)}
                                unreadFrom={item.key}
                                listenFrom={item.key}
                            />
                        ) : null}
                    </div>
                );
            }
            // a stretch of tools: open while it grows, so the person sees the agent at work, and folded once the turn moves
            // past it; a press of the person's either way holds, under the stretch's stableKey (it holds across a load of
            // earlier turns in front, which gives its raw key to another stretch)
            case "work": {
                const growing = toolsLive && last && p === item.parts.length - 1;
                const shown = opened.get(stableKey(key, keyOffset)) ?? growing;
                return (
                    <ChatSteps
                        work={part.work}
                        open={shown}
                        live={toolsLive}
                        growing={growing}
                        onToggle={() => toggle(key, shown)}
                        agentId={agent?.id}
                    />
                );
            }
            // a reviewer's verdict: a card while it waits on you (or the agent works, or has exited), its ✓ row once it folds
            case "verdict":
                return (
                    <ChatVerdictCard
                        verdictKey={part.key}
                        verdict={part.verdict}
                        mode={verdictModeOf(item, part, p, ctx)}
                        agent={agent}
                        model={model}
                        reviewer={part.reviewer}
                    />
                );
            // the plan handoff: answered, its ✓ row. Unanswered, the live card is the dock's (chatpane.tsx), where the agent
            // waits on it, so a live agent's conversation draws nothing; an agent that exited has the static card here
            case "handoff": {
                const q = part.question;
                if (q.picked.length > 0 || !!q.typed?.trim()) {
                    return <ChatHandoffDone picked={q.picked} typed={q.typed} />;
                }
                return exited ? <ChatHandoffCard question={q} state="static" agent={agent} /> : null;
            }
            // a run the agent started: its card, where the call is. A run another call named first, the brainstorm's, or a
            // start that left the queue with no run to be found has none here
            case "runstart": {
                const slot = placed.byAnchor.get(part.key);
                if (slot == null || !drawsRunCard(slot)) {
                    return null;
                }
                return (
                    <ChatRunCard
                        slot={slot}
                        model={model}
                        live={!exited}
                        ended={slot.runId != null ? endedByRun.get(slot.runId) : undefined}
                    />
                );
            }
            // a council the agent started: its card, live or ended, sits at the end of the conversation, and the call
            // stays the tool line in the work before it, so nothing draws here
            case "councilstart":
                return null;
            // a `wsh board draw` call: its board's card is at the end of the turn (below the parts), once per board
            case "boarddraw":
                return null;
            // a message the agent sent another, and the answer it brought back (chatagentsendcard.tsx)
            case "agentsend":
                return <ChatAgentSendCard send={part.send} />;
            case "agentanswer":
                return <ChatAgentAnswerCard answer={part.answer} />;
            // a Doc review: answered, its row. Unanswered, the live card is the dock's (chatpane.tsx), as the handoff's is,
            // so a live agent's conversation draws nothing; an agent that exited has the static card here
            case "docreview": {
                const q = part.question;
                if (q.picked.length > 0 || !!q.typed?.trim()) {
                    return <ChatDocReviewDone question={q} agent={agent} />;
                }
                return exited ? <ChatDocReviewCard question={q} state="static" agent={agent} model={model} /> : null;
            }
            // any other ask: its questions and what you answered, as a card of its own. While it waits, the dock
            // (chatpane.tsx ChatAsk) is where you answer it, so a live agent's conversation draws nothing for it yet
            case "ask":
                return part.ended || exited ? <ChatAskCard questions={part.questions} /> : null;
        }
    };

    // A member of a fold closes and opens on the spring, except while a kept window catches up or the reader asked for no
    // motion (`still`), and for the fold a quote jump opens, which is centred on once it is drawn
    const glide = !still && !quoteOpensFold.current;
    // A fold's line, and above it the step list cut out of the replies it folds (chatfold.ts Fold.steps), which draw just
    // before the first of the fold's parts. They arrive on the spring when their turn ends in view. Neither is part of a
    // kept part's element: the item draws again whenever what they show changes (foldStateOf)
    const foldLine = (fold: Fold, itemKey: string): ReactNode[] => {
        const arrive = !still && drawnBefore.has(itemKey) && !lastDrawn.current.folds.has(fold.key);
        const lifted = fold.steps != null ? stepLists.get(fold.steps) : null;
        const storeKey = foldStoreKey(fold, keyOffset);
        // React names the line and its step list by the fold's stableKey (data-chat-fold-steps and data-chat-turn-fold keep
        // the raw one): the same element across a load in front, so the list does not mount and spring again
        const named = stableKey(fold.key, keyOffset);
        return [
            ...(lifted != null
                ? [
                      <Arriving
                          key={`fold-steps:${named}`}
                          gap={PART_GAP}
                          arrive={arrive}
                          className="min-w-0"
                          attrs={{ "data-chat-fold-steps": fold.key }}
                      >
                          <StepList steps={lifted.steps} phase={lifted.phase} />
                      </Arriving>,
                  ]
                : []),
            <Arriving key={`fold:${named}`} gap={PART_GAP} arrive={arrive} className="min-w-0">
                <WorkedLine
                    time={fold.time}
                    edits={fold.edits}
                    failed={fold.failed}
                    open={isOpen(fold)}
                    onToggle={() => toggleTurnFold(foldScope, storeKey)}
                    attrs={{ "data-chat-turn-fold": fold.key }}
                />
            </Arriving>,
        ];
    };
    // What an item draws of the folds, as one string for its kept element to be compared by (DrawnItem.turnFolds): the
    // value of the folds and never their objects (chatfold.ts foldStateOf), so a render that rebuilt them with the same
    // contents leaves every kept element as it was
    const foldState = (item: ChatItem): string =>
        foldStateOf(item, chatFolds, { open: isOpen, steps: stepLists, keyOffset });

    const drawItem = (item: ChatItem, last: boolean, ctx: ItemCtx, from: string): ReactNode => {
        switch (item.kind) {
            case "you": {
                // a message that is a line Arc sent to the brainstorm: its ✓ row in place of its bubble (a question's, a
                // builder question's, a step's), so it is shown once. A line that draws nothing never gets here: `rows`
                // gives it no wrapper (drawnVisible)
                const answer = pairedOf(item);
                if (answer != null) {
                    return (
                        <div className="min-w-0 self-stretch">
                            <PairedRow answer={answer} ended={endedOf(answer)} asked={askedOf(answer)} />
                        </div>
                    );
                }
                const bubble = (
                    <YouBubble
                        item={item}
                        onContextMenu={copyMenu}
                        onOpenTerminal={onOpenTerminal != null ? openTerminal : undefined}
                        onFork={canFork ? forkHere : undefined}
                        onAddInitiative={canAddInitiative ? addToInitiative : undefined}
                        onOpenSideChat={openSideChat}
                    />
                );
                // a message that moved the agent to another chunk opens that chunk's stretch of the conversation; the tab's
                // own message (Work on this with an empty box) is a muted row of arcterm's, not a bubble of yours
                return "command" in item || item.chunk == null ? (
                    bubble
                ) : (
                    <>
                        <ChunkDivider n={item.chunk.n} label={item.chunk.label} />
                        {item.switchNote ? <SwitchNoteRow n={item.chunk.n} /> : bubble}
                    </>
                );
            }
            case "sent":
                return item.relay != null ? (
                    <PairRelayView
                        relay={item.relay}
                        itemKey={item.key}
                        model={model}
                        agentTabId={agent?.id ?? null}
                        proseClass={CHAT_PROSE}
                        newestCard={newestCard?.key === item.key ? newestCard.index : null}
                    />
                ) : (
                    <SentCard item={item} model={model} />
                );
            case "agent": {
                // The turn this item ends (chatfold.ts): the files, boards and canvas peek of a turn hang under its last
                // item, read from every part of the turn (an earlier item of it draws none; with a compaction in the
                // turn, a card per item would sit inside the fold). Only the item that ends a turn has an entry.
                const turn = chatFolds.turns.get(item.key);
                // what it draws under it, read as the folds read it (underOf): a finished turn (not the one under way) ends
                // in a card of the files its edits changed (chatturnfiles.tsx), and one that drew on a canvas, over
                // that card, in a card of the boards (chatcanvaspeekcard.tsx), where there is an agent to open them for; and
                // a card for each board the turn drew on with `wsh board draw`, where `boardsOf` says there is one
                const { files, canvas: drew, boards } = turn != null ? underOf(turn.parts, turn.live) : NO_UNDER;
                // a row that folds whole is hidden by its row's wrapper, which moves it as one
                const rowFolded = chatFolds.byItem.has(item.key);
                const keptParts = drawnParts.current.get(item.key);
                const partsNow = new Map<string, DrawnPart>();
                drawnPartsNow.set(item.key, partsNow);
                return (
                    <div data-chat-agent className="flex min-w-0 flex-col gap-2">
                        {/* a part landing in a row that was already there opens on the spring; one of a row that arrives
                            now, or of a row drawn at once, is part of it. The line of a fold stands before its first part */}
                        {item.parts.flatMap((part, p) => {
                            const key = `${item.key}#${p}`;
                            const starts = chatFolds.lineAt.get(key);
                            const line = starts != null ? foldLine(starts, item.key) : null;
                            // a part drawn from the same things as last time keeps its element (DrawnPart): React skips
                            // it, so a part that changed, the reply being written above all, is the only one drawn
                            const keptPart = keptParts?.get(key);
                            if (
                                keptPart != null &&
                                keptPart.from === from &&
                                keptPart.len === item.parts.length &&
                                samePart(keptPart.part, part)
                            ) {
                                partsNow.set(key, keptPart);
                                return line != null ? [...line, keptPart.element] : [keptPart.element];
                            }
                            const fold = chatFolds.byPart.get(key);
                            const open = fold != null && isOpen(fold);
                            // a part that draws nothing (a handoff or a Doc review the dock holds, a run another call named,
                            // a council whose card is at the end) gets no wrapper, so it leaves no empty slot in the
                            // item's gap
                            const node = drawPart(item, part, p, last, ctx, open);
                            const arrive = !still && drawnBefore.has(item.key) && !lastDrawn.current.parts.has(key);
                            // Arriving reads `arrive` only as it mounts, so a kept element's stale one changes nothing. A
                            // member of a fold is the same element closed or open (its fold's key, whether it is shut)
                            const element =
                                node == null ? null : (
                                    <Arriving
                                        key={stableKey(key, keyOffset)}
                                        gap={PART_GAP}
                                        arrive={arrive}
                                        className="min-w-0"
                                        fold={fold?.key}
                                        shut={fold != null && !open && !rowFolded}
                                        glide={glide}
                                    >
                                        {node}
                                    </Arriving>
                                );
                            partsNow.set(key, { part, len: item.parts.length, from, element });
                            return line != null ? [...line, element] : [element];
                        })}
                        {/* a card for each board the turn drew on, live or not: the drawer works while the call runs, and
                            the card says so. They open on the spring when the turn they close arrives */}
                        {boardsOf != null
                            ? boards.map((board) => (
                                  <Arriving
                                      key={`board:${board.trim().toLowerCase()}`}
                                      gap={PART_GAP}
                                      arrive={!still && drawnBefore.has(item.key)}
                                      // a board the list does not hold draws nothing, and its empty wrapper no gap
                                      className="min-w-0 empty:hidden"
                                  >
                                      <ChatBoardCard
                                          board={board}
                                          project={boardsOf.project}
                                          model={boardsOf.model}
                                          // the board's newest card: the one under the end of the turn that drew on it last
                                          newest={
                                              chatFolds.endOf.get(newestBoards.get(nameKey(board)) ?? "") === item.key
                                          }
                                      />
                                  </Arriving>
                              ))
                            : null}
                        {/* they open on the spring when the turn they close ends in view */}
                        {drew != null ? (
                            <Arriving
                                key="canvas"
                                gap={PART_GAP}
                                arrive={!still && drawnBefore.has(item.key)}
                                className="min-w-0"
                            >
                                <ChatCanvasPeekCard agent={agent!} canvas={drew} />
                            </Arriving>
                        ) : null}
                        {files.length > 0 ? (
                            <Arriving
                                key="files"
                                gap={PART_GAP}
                                arrive={!still && drawnBefore.has(item.key)}
                                className="min-w-0"
                            >
                                <ChatTurnFiles
                                    files={files}
                                    cwd={cwd}
                                    onOpen={canOpenDiff ? openTurnDiff : undefined}
                                />
                            </Arriving>
                        ) : null}
                    </div>
                );
            }
            case "marker":
                return <Marker item={item.item} agentId={agent?.id} />;
        }
    };

    // An item that is the same as the one drawn for its key last time keeps that element: React skips an element it has
    // already seen, so a block landing at the end of a long conversation renders the last item and not every one before it
    // (chat-redesign step 16 reads that cost as frame time). The keep is by what the item draws from: its content
    // (sameChatItem), the keyOffset it was drawn at (the React keys inside it are named as of it, so a load in front draws
    // every item again), whether it is the last, whether the session is live, the folds opened inside it, whether there is
    // a terminal to open, whether it can fork (the transcript path arrives after the first rows are drawn), whether it
    // offers Add to initiative…, which of its parts carry ⚖ Judge this reply and with what `from` (DrawnItem.judge; that
    // the agent is paired reaches the buttons through JudgeReplyContext), the brainstorm answer it stands for, if any, the
    // boards its card is the newest of (DrawnItem.boards: a later turn drawing on the board takes the Undo from this card),
    // what it draws of the folds of finished turns (DrawnItem.turnFolds, foldStateOf) and, for the item that ends a turn,
    // the turn's earlier items (DrawnItem.others: its files, boards and canvas peek are read from them),
    // and what its cards draw from (cardsOf, below).
    // Everything else it draws from is state of
    // its own components or read through a ref. The initiative cards the person opened from messages are rows of their
    // own after the row of the item they were opened after (InitiativeMessageCards: no data-chat-item, so the place kept
    // and restored never counts them, and no part of the key above); one whose item is not drawn is drawn at the end.
    // The cards of an item (a verdict, a handoff, a Doc review, a run, a council) draw from more than the item: whether it
    // is the last thing drawn, whether your message follows (a verdict's mode), the agent, the run-ended messages (they are
    // items of their own, so an item holding a run's call is unchanged when its message arrives), where each run draws and
    // which prose sums a council up. `cards` is all of that in one string; the element is kept only while it
    // stays the same.
    const drawnIndex = new Map(drawnVisible.map((it, n) => [it.key, n]));
    const drawnItems = useRef(new Map<string, DrawnItem>());
    const drawnNow = new Map<string, DrawnItem>();
    // the parts of each agent's item as last drawn, by item then part key (DrawnPart)
    const drawnParts = useRef(new Map<string, Map<string, DrawnPart>>());
    const drawnPartsNow = new Map<string, Map<string, DrawnPart>>();
    const drawnKeys = new Set<string>();
    // The ended cards that stay where they ended, after the item they follow: a run no call names after its run-ended
    // message (which draws nothing itself), a council after the item its report reached the agent in, or its call
    // (placeTrailingRuns, placeCouncilCards `at`). One whose item is not among the items draws at the end; one whose item
    // is above the drawn window draws with it, once Show earlier draws it; a run over before any of it (`before`) draws
    // at the top.
    const itemKeys = new Set(items.map((it) => it.key));
    const tailRuns = [
        ...[...trailingRuns.at].flatMap(([key, ids]) => (itemKeys.has(key) ? [] : ids)),
        ...trailingRuns.end,
    ];
    const tailCouncils = placedCouncils.filter((c) => c.at == null || !itemKeys.has(c.at));
    const endedAfter = (key: string): ReactNode[] => [
        ...(trailingRuns.at.get(key) ?? []).map((runId) => (
            <div key={`run:${runId}`} data-chat-run-in-place className="flex flex-col">
                <ChatRunCard slot={{ runId }} model={model} live={!exited} ended={endedByRun.get(runId)} />
            </div>
        )),
        ...(councilVia != null
            ? placedCouncils
                  .filter((c) => c.at === key)
                  .map(({ id, anchor }) => (
                      <div key={`council:${id}`} data-chat-council-in-place className="flex flex-col">
                          <ChatCouncilEnded councilId={id} anchor={anchor} model={councilVia} />
                      </div>
                  ))
            : []),
    ];
    // the last of the agent's messages: a judge line under it writes its reason out rather than leaving it to the hover
    // (a marker such as a compaction may come after it)
    let lastAgentKey: string | null = null;
    for (const item of visible) {
        if (item.kind === "agent") {
            lastAgentKey = item.key;
        }
    }
    // the rule stands over the first unread turn's item, even one that draws nothing: the item starting at its entry (not a
    // side chat's link or a lost `!`, which start at none), found by `itemAtEntry` as the entry is named across a load in
    // front. Of the items starting at one entry (the `!` runs a message of yours carried, over its bubble) it is the first,
    // so the rule is drawn once
    const ruleKey =
        rule != null && rule.n > 0 && rule.entry != null
            ? items[itemAtEntry(items, rule.entry, keyOffset)]?.key
            : undefined;
    const ruleBefore = (item: ChatItem): ReactNode[] =>
        rule != null && ruleKey != null && item.key === ruleKey
            ? [<UnreadRule key="unread-rule" n={rule.n} vi={unread?.vi === true} />]
            : [];
    // The last item, and the one after each, as the turn before reads them: a link to a side chat (chatbtwlink.ts) stands
    // after the agent's live turn when a /btw was typed in it, and must not end that turn (its files card, its open stretch
    // of work, a verdict card's mode) nor count as your message following it
    const lastKey = lastItemKey(visible);
    const lastDrawnKey = lastItemKey(drawnVisible);
    const rows = visible.flatMap((item) => {
        if (hiddenLine(item)) {
            return [...ruleBefore(item), ...endedAfter(item.key)];
        }
        const paired = pairedOf(item);
        const last = item.key === lastKey;
        const at = drawnIndex.get(item.key) ?? 0;
        const next = itemAfter(drawnVisible, at);
        const ctx: ItemCtx = {
            lastDrawn: item.key === lastDrawnKey,
            nextIsYou: next?.kind === "you" && pairedOf(next) == null,
        };
        const folds = openedFor(opened, stableKey(item.key, keyOffset));
        const judge = judgeByItem.get(item.key) ?? "";
        const answer = answerKey(paired, endedOf(paired), askedOf(paired));
        const cards = cardsOf(item, ctx);
        const newest = newestCard?.key === item.key ? newestCard.index : -1;
        const boards = boardsByItem.get(item.key) ?? "";
        // the folds of finished turns (chatfold.ts) it draws, and, for the item that ends a turn, the turn's earlier items
        const turnFolds = foldState(item);
        const others = othersOf.get(item.key) ?? NO_ITEMS;
        const kept = drawnItems.current.get(item.key);
        // everything an item's element is kept by but the item itself, as one string: what a part's element is kept by. The
        // keyOffset is in it: a part's element holds its React key, named at the offset it was drawn at (stableKey)
        const from = [
            keyOffset,
            last,
            !!active,
            toolsLive,
            onOpenTerminal != null,
            canFork,
            canAddInitiative,
            judge,
            folds,
            answer,
            cards,
            newest,
            boards,
            turnFolds,
        ].join("\u0001");
        const reuse =
            kept != null &&
            kept.offset === keyOffset &&
            kept.last === last &&
            kept.active === !!active &&
            kept.live === toolsLive &&
            kept.terminal === (onOpenTerminal != null) &&
            kept.fork === canFork &&
            kept.initiative === canAddInitiative &&
            kept.judge === judge &&
            kept.folds === folds &&
            kept.answer === answer &&
            kept.cards === cards &&
            kept.newest === newest &&
            kept.boards === boards &&
            kept.turnFolds === turnFolds &&
            sameItems(kept.others, others) &&
            sameChatItem(kept.item, item);
        const drawn: DrawnItem = reuse
            ? kept
            : {
                  item,
                  offset: keyOffset,
                  last,
                  active: !!active,
                  live: toolsLive,
                  terminal: onOpenTerminal != null,
                  fork: canFork,
                  initiative: canAddInitiative,
                  judge,
                  folds,
                  answer,
                  cards,
                  newest,
                  boards,
                  turnFolds,
                  others,
                  element: drawItem(item, last, ctx, from),
              };
        drawnNow.set(item.key, drawn);
        // an item whose element was kept drew no part this time: its parts stay as they were
        if (reuse) {
            const partsKept = drawnParts.current.get(item.key);
            if (partsKept != null) {
                drawnPartsNow.set(item.key, partsKept);
            }
        }
        drawnKeys.add(item.key);
        // the judge round whose bar this row carries, and the lines of the rounds that began at this item: the bar is the
        // row's own class and markers (never part of the kept element), so a round ending only recolours it
        const bar = marks.bars.get(item.key);
        const markLines = marks.lines.get(item.key);
        const withheld = marks.withheld.get(item.key);
        // and whether the row is in a round's session, whose band it carries the same way: the row's class, so the kept
        // element stays
        const tinted = marks.tinted.has(item.key);
        // a row a fold hides whole (a compaction or interruption inside the turn, a /btw and its link, an agent item all of
        // whose parts fold): the row itself closes and opens, with its fold's key on it
        const rowFold = chatFolds.byItem.get(item.key);
        // React names everything drawn for the item by its stableKey, the row and what sits beside it: the same element
        // across a load in front, which gives every raw key to another entry. data-chat-item (itemKey) stays the raw key,
        // which the quote jump, the pinned prompt, the unread count and study look a row up by
        const named = stableKey(item.key, keyOffset);
        const row = (
            <Arriving
                key={named}
                itemKey={item.key}
                gap={ITEM_GAP}
                arrive={(item.kind !== "you" || ownArrives === true || isBtwLink(item)) && arrived.has(item.key)}
                fold={rowFold?.key}
                shut={rowFold != null && !isOpen(rowFold)}
                glide={glide}
                className={cn(
                    "flex flex-col",
                    item.kind === "you" || item.kind === "sent" ? "items-end" : undefined,
                    pairBarClass(bar),
                    pairTintClass(tinted)
                )}
                attrs={tinted ? { ...pairBarAttrs(bar), "data-chat-pair-tint": "" } : pairBarAttrs(bar)}
            >
                {drawn.element}
            </Arriving>
        );
        // the judge's line for the question this message ends in: its own row after the item's, so a change to the record
        // redraws the line only. It opens on the spring when it lands under a message that was already drawn
        const judgeKey = judgeKeys.get(item.key);
        // the judge rounds that began at this reply, the older round first: each line opens on the spring when its round
        // starts under a reply that was already drawn. As rows they carry the bar of the item they sit under; in the foot of
        // the reply's judge card (`embedded`: one card for both judges) the card's row carries it. A folded round's card
        // always stands on its own row
        const rounds = markLines != null && agent != null && model != null ? markLines : [];
        const shut = (line: PairMarkLine) =>
            foldedRounds.has(line.pairId) && (roundFold.foldable.get(line.pairId) ?? 0) > 0;
        const roundLine = (line: PairMarkLine, embedded: boolean) => (
            <ChatPairMarkLine
                key={`pairmark:${named}:${line.pairId}`}
                line={line}
                vi={markVi}
                model={model!}
                agentId={agent!.id}
                gap={ITEM_GAP}
                arrive={!still && drawnBefore.has(item.key) && !lastDrawn.current.marks.has(line.pairId)}
                bar={bar}
                tinted={tinted}
                foldable={roundFold.foldable.get(line.pairId) ?? 0}
                folded={foldedRounds.has(line.pairId)}
                embedded={embedded}
            />
        );
        return [
            ...ruleBefore(item),
            ...(paired == null ? chatStudyBefore(study, item.key, named, ITEM_GAP) : []),
            row,
            ...(paired == null ? chatStudyAfter(study, item.key, named, ITEM_GAP, model) : []),
            ...(judgeKey != null && agent != null
                ? [
                      <ChatJudgeLine
                          key={`judge:${named}`}
                          agentId={agent.id}
                          recKey={judgeKey}
                          live={judgeKey === liveJudgeKey}
                          inline={item.key === lastAgentKey}
                          cwd={cwd ?? null}
                          gap={ITEM_GAP}
                          arrive={!still && drawnBefore.has(item.key) && !lastDrawn.current.judges.has(judgeKey)}
                          bar={bar}
                          tinted={tinted}
                          pair={(inCard) => ({
                              inside: inCard ? rounds.filter((l) => !shut(l)).map((l) => roundLine(l, true)) : null,
                              after: rounds.filter((l) => !inCard || shut(l)).map((l) => roundLine(l, false)),
                          })}
                      />,
                  ]
                : rounds.map((l) => roundLine(l, false))),
            // the judge replies the pair kept from the agent, under the reply each answers and inside its round's bar,
            // drawn from the pair since the agent's conversation never held them
            ...(withheld ?? []).map((reply) => (
                <div
                    key={`withheld:${reply.pairId}:${reply.message.id}`}
                    // a judge's reply, so always on the judge's tint
                    className={cn("flex flex-col", pairBarClass(bar), pairTintClass(true))}
                    {...pairBarAttrs(bar)}
                >
                    <WithheldReplyCard
                        reply={reply}
                        judgeName={judgeNameOf(pairViews, reply)}
                        model={model}
                        proseClass={CHAT_PROSE}
                    />
                </div>
            )),
            ...(cardAnchors.has(item.key) && agent != null
                ? [<InitiativeMessageCards key={`${named}:initiative`} agentId={agent.id} anchor={item.key} />]
                : []),
            ...endedAfter(item.key),
        ];
    });
    drawnItems.current = drawnNow;
    drawnParts.current = drawnPartsNow;
    // the anchors of cards whose item is not drawn (another transcript epoch, or a window that dropped it): at the end
    const endAnchors = [...cardAnchors].filter((anchor) => !drawnKeys.has(anchor));

    // Mark unread from here (MarkUnreadButton): only in a live agent's Chat, which has an unread count to raise
    const unreadAgentId = unread?.agentId ?? null;
    // the items through a ref: the callback is a context's value, and one that changed with the items made every
    // message's button draw again at each change of a reply being written
    const itemsNow = useRef(items);
    itemsNow.current = items;
    const markUnread = useCallback(
        (itemKey: string) => {
            if (unreadAgentId == null) {
                return;
            }
            const n = turnsFromItem(itemsNow.current, chatTurns(itemsNow.current), itemKey);
            if (n != null) {
                markTurnsUnread(unreadAgentId, n);
            }
        },
        [unreadAgentId]
    );
    const body = (
        <div
            ref={rootRef}
            data-chat-conversation
            onClick={onQuoteClick}
            // reads the quote under the pointer once, so the hand shows only on one that goes somewhere (quoteAt)
            onMouseOver={(e) => quoteAt(e.target)}
            className={cn("mx-auto flex w-full max-w-read flex-col gap-4 pb-2 pt-4 leading-relaxed", className)}
        >
            {/* the sticky row is a flex child of a gap-4 column: -mb-4 cancels the gap its zero-height row would add. The
                card spans the column, which Chat's scroller already keeps clear of the Focus read and Skim toggles in the
                pane's corner (its right padding, chatpane.tsx), so a reply scrolling beneath
                never shows beside the card */}
            <PinnedPromptBar
                rootRef={rootRef}
                index={pinned}
                text={prompts[pinned]}
                prompts={prompts}
                tags={promptTags}
                roundRoots={roundRoots}
                menuTitle={judgesPinned ? "Judge & you" : undefined}
                itemWord={judgesPinned ? "message" : undefined}
                bg="bg-background"
                className="-mb-4"
            />
            {hidden > 0 || onLoadEarlier != null ? (
                <button
                    type="button"
                    data-chat-earlier
                    onClick={showEarlier}
                    className="cursor-pointer self-center rounded-full px-[10px] py-[3px] text-[12px] text-muted hover:bg-surface-hover hover:text-secondary"
                >
                    Show earlier
                </button>
            ) : null}
            {/* the runs over before anything here ran a tool (placeTrailingRuns `before`): their calls are in the part of
                the transcript not loaded, so they draw at its top, and only once nothing earlier is left to show */}
            {hidden === 0 && onLoadEarlier == null
                ? trailingRuns.before.map((runId) => (
                      <div key={`run:${runId}`} data-chat-run-in-place className="flex flex-col">
                          <ChatRunCard slot={{ runId }} model={model} live={!exited} ended={endedByRun.get(runId)} />
                      </div>
                  ))
                : null}
            {/* one wrapper per item, found by its first entry's raw key (data-chat-item: the place kept and restored, the
                quote jump, the unread count) and named for React by its stableKey, so it is the same element across a load
                in front (the key of each row of the item and of what sits beside it is named the same way) */}
            {rows}
            {/* Reply, Save as idea, Save for later and Add note on the right-click menu of selected text: only a live
                agent has a box to quote it into. Save for later goes into the initiative the agent is linked to */}
            {agent != null ? (
                <ChatQuoteMenu
                    agentId={agent.id}
                    blockId={agent.blockId}
                    name={agent.name}
                    project={projectOf(agent) || undefined}
                    session={sessionIdFromTranscript(agent.transcriptPath)}
                    effortId={agent.effortId}
                    model={model ?? undefined}
                    rootRef={rootRef}
                />
            ) : null}
            {hasQueuedStart ? <RunQueueFeed /> : null}
            {agent != null
                ? endAnchors.map((anchor) => (
                      <InitiativeMessageCards
                          key={`${stableKey(anchor, keyOffset)}:initiative`}
                          agentId={agent.id}
                          anchor={anchor}
                      />
                  ))
                : null}
            {/* The card the brainstorm ends with (the question it waits on, Confirm the design, the builder check, the
                run), after the last row: a row kind of its own, not an item (it is no data-chat-item, so the place kept
                and restored never counts it). The first card opens its height on the spring and the last leaves on it
                (the card's own variants); this wrapper does the same with the column's gap, which a closed row would
                otherwise hold open, so nothing above it shoves. The wrapper has one key for the whole brainstorm and
                holds a CardSlot: the next card takes the old one's place and the slot springs between their heights,
                never one card leaving and another coming in. The first render draws it at once. The run card draws its own
                wrapper (ChatBrainstormRunRow), which a run that is over leaves out altogether: no empty row holding
                the column's gap. The runs of the conversation that no call names (placeRunCards) come before it while
                they go on, each one a card of its own; once its run-ended message came, its ✓ row stays at the message
                instead (endedAfter). After them come the councils the agent started that are still going
                (placeCouncilCards), oldest call first, each in a wrapper of its own: the live card, or the ended card of
                one running again; a council that is over stays where it ended (endedAfter). */}
            <AnimatePresence initial={false}>
                {tailRuns.map((runId) => (
                    <ChatRunCard
                        key={`run:${runId}`}
                        slot={{ runId }}
                        model={model}
                        live={!exited}
                        ended={endedByRun.get(runId)}
                        rowProps={endRow}
                    />
                ))}
                {councilVia != null
                    ? tailCouncils.map(({ id, anchor, ended }) => (
                          <motion.div key={`council:${id}`} data-chat-council-tail {...endRow}>
                              {ended ? (
                                  <ChatCouncilEnded councilId={id} anchor={anchor} model={councilVia} />
                              ) : (
                                  <ChatCouncilCard councilId={id} anchor={anchor} model={councilVia} live={!exited} />
                              )}
                          </motion.div>
                      ))
                    : null}
                {brainstorm?.card != null && brainstorm.state != null ? (
                    brainstorm.card.kind === "run" ? (
                        <ChatBrainstormRunRow
                            key="run"
                            agent={brainstorm.agent}
                            model={brainstorm.model}
                            card={brainstorm.card}
                            rowProps={endRow}
                            ended={endedByRun.get(brainstorm.card.runId)}
                        />
                    ) : (
                        <motion.div key="brainstorm" data-chat-brainstorm-row {...endRow}>
                            {/* while the rail shows the Brainstorm tab the slot holds the pointer line (railLine) under a key
                                of its own, so the card and the line swap with the slot's spring */}
                            <CardSlot
                                swap={railLine != null ? `rail:${cardKey(brainstorm.card)}` : cardKey(brainstorm.card)}
                            >
                                {railLine != null &&
                                brainstorm.card.kind !== "check" &&
                                brainstorm.card.kind !== "saved" ? (
                                    <ChatBrainstormRailLine
                                        agent={brainstorm.agent}
                                        kind={brainstorm.card.kind}
                                        state={brainstorm.card.state}
                                        line={railLine}
                                    />
                                ) : (
                                    <ChatBrainstormCard
                                        agent={brainstorm.agent}
                                        card={brainstorm.card}
                                        model={brainstorm.model}
                                        state={brainstorm.state}
                                    />
                                )}
                            </CardSlot>
                        </motion.div>
                    )
                ) : null}
            </AnimatePresence>
            {/* the chunks the agent proposed for its initiative, last: what waits on you comes after everything else
                (chatplanreview.tsx; it opens and leaves on the spring itself). Only a live agent's Chat has an agent */}
            {agent != null ? <ChatPlanReview agent={agent} exited={exited} /> : null}
        </div>
    );
    // the initiative cards read their agent and the initiative list from a host: only a live Claude agent's Chat has one;
    // every Chat conversation draws its step checklists and its pair cards. The judge menu of ⚖ is drawn by a host of its
    // own beside it, in the same Chats (a live agent's: the buttons are drawn only where judgeParts names a reply)
    return (
        <FoldBatchContext.Provider value={foldBatch}>
            <MarkUnreadContext.Provider value={unreadAgentId != null ? markUnread : null}>
                <ChatListenContext.Provider value={listen}>
                    <ChatStepsHost placed={liftedLists}>
                        <ChatPairHost placed={pairLists} tabId={agent?.id ?? null}>
                            {canAddInitiative ? (
                                <JudgeReplyHost model={model!} agent={agent!}>
                                    <ChatInitiativeHost agent={agent!} model={model!}>
                                        {body}
                                    </ChatInitiativeHost>
                                </JudgeReplyHost>
                            ) : (
                                body
                            )}
                        </ChatPairHost>
                    </ChatStepsHost>
                </ChatListenContext.Provider>
            </MarkUnreadContext.Provider>
        </FoldBatchContext.Provider>
    );
}
