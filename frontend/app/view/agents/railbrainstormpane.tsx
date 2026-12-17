// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent panel's Brainstorm tab, a wide tab with a width of its own (docs/superpowers/specs/2026-12-14-brainstorm-in-right-
// rail-design.md P5, P8-P11, canvas board A). It draws one of three bodies (railBrainstormBody, railbrainstorm.ts):
//  - talk, while the agent asks its design questions: the question, the judge's wait or the agent writing, on top and
//    scrolling on its own (the center's own views in their narrow form, brainstormui.tsx), with Decided so far and Boards
//    folded under it, capped at 45% of the tab. Its links open the design in the center over Chat (openDesignAt); a board
//    chip opens the board large (openTabBoard);
//  - review, once the design is done and the center is not on it: a Review the design button over the timeline, with the
//    decisions the review waits on (the agent's guesses, the changed ones) listed under it, each a link to its row in the
//    review (openDesignAt). It stays the review while the agent writes up a press in it;
//  - timeline, for everything else (docs/superpowers/specs/2026-11-20-agent-rail-brainstorm-initiative-tabs-design.md, canvas
//    board D-timeline): the brainstorm attached to the agent as one timeline. The head is its title, `Open` with the `b` key
//    and one meta line (the agent's state, how many decisions are the user's, how many boards); the body numbers the
//    decisions in the design's order with each board under the decision it illustrates, then lists the boards of parts not
//    decided yet under `Open parts`. Each board is a card that draws its page small, always (the pages load only while this
//    tab is on screen, lazily, so the RAM is this one panel's); a card opens it large in the dialog over the agent's cell
//    (openTabBoard, ChatBoardDialog in brainstormbandview.tsx), and takes that board as seen; opening the tab takes none as
//    seen. What is drawn comes from railbrainstorm.ts over brainstormband.ts.
//
// The root is data-owns-keys, so the dispatcher counts focus in it as editable and the single-key bindings stand down; its
// handler answers instead (P11): a-d focus that answer of the question (as many as talkOptions counts), `b` picks B when B is
// an answer and otherwise opens the center (the design over Chat in the talk phase, the review after it), [ and ] open the
// last and the first board of the Boards fold in its dialog, Esc closes a board open in the design's dialog, then leaves
// the design when it is open over Chat and gives the keyboard back to Chat's box (railEscStep). The keys stand down while a field has the focus, Esc excepted. The tab takes the focus when a
// door asks for it (railBrainstormFocusAtom), so the letters work at once.

import { KeyCap } from "@/app/element/keycap";
import { foldReveal, MOTION, viewFade } from "@/app/element/motiontokens";
import { useDimensionsWithCallbackRef } from "@/app/hook/useDimensions";
import { globalStore } from "@/app/store/jotaiStore";
import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import { atom, useAtomValue, useSetAtom, type PrimitiveAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { ChevronDown, LayoutTemplate, PanelsTopLeft } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { getProcExitAtom } from "./agentcontrollerstore";
import { railBrainstormFocusAtom } from "./agentrailstore";
import type { AgentsViewModel } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import { backgroundActivity, shownState } from "./bgactivity";
import { useBoardDrawn } from "./boarddrawn";
import type { BandBoard, BrainstormBandModel } from "./brainstormband";
import { openTabBoard } from "./brainstormbandview";
import { DecidedRail } from "./brainstormdecided";
import {
    historyRows,
    mainView,
    OPTION_KEYS,
    paneView,
    procExited,
    talkInRail,
    talkOptions,
    unseenSince,
    type BrainstormFile,
    type MainView,
} from "./brainstormmodel";
import { leaveDesign, openDesignAt, showBrainstorm } from "./brainstormroute";
import type { BrainstormState } from "./brainstormstore";
import {
    brainstormAtom,
    brainstormBandAtom,
    brainstormSeenAtom,
    openBrainstormBoard,
    shownBrainstormFile,
} from "./brainstormstore";
import { JudgingMain, QuestionMain, StaleBanner, WorkingMain } from "./brainstormui";
import { boardUrl, DEFAULT_BOARD_H, DEFAULT_BOARD_W } from "./canvasmodel";
import { focusChatBox } from "./chatinsert";
import { machineServersReadingAtom } from "./machineserversstore";
import {
    brainstormPaneState,
    railBoardsFold,
    railBrainstormBody,
    railBrainstormRows,
    railEscStep,
    railWaitingRows,
    type RailBrainstormBody,
    type RailWaitingRow,
} from "./railbrainstorm";
import { backgroundTasksAtomFor } from "./subagentsstore";
import { SWAP_PRIMARY_BTN } from "./swapbar";

const boardsText = (n: number) => `${n} ${n === 1 ? "board" : "boards"}`;

type FoldId = "decided" | "boards";
// Decided so far keeps two flags: one over Chat, one while the design is open in the center (decidedOverDesign)
type FoldKey = FoldId | "decidedOverDesign";

// which folds of the talk view are open, per agent: Decided so far open, but closed while the design is open in the
// center, whose column lists it already; Boards closed until the person opens it. Kept in an atom, so a tab switch (the
// pane unmounts) or the question changing leaves them as they were
const railBrainstormFoldsAtom = atomFamily(
    (_agentId: string) =>
        atom<Record<FoldKey, boolean>>({ decided: true, decidedOverDesign: false, boards: false }) as PrimitiveAtom<
            Record<FoldKey, boolean>
        >
);

// whether a key came from a field the person types in: the letters are theirs then
function typing(target: EventTarget | null): boolean {
    return (
        target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
    );
}

export function RailBrainstormPane({ agent }: { model: AgentsViewModel; agent: AgentVM }) {
    const bs = useAtomValue(brainstormBandAtom(agent.id));
    const s = useAtomValue(brainstormAtom(agent.id));
    const exit = useAtomValue(getProcExitAtom(agent.blockId ?? ""));
    // the state the header words, so the line reads the same as the header's
    const bgTasks = useAtomValue(backgroundTasksAtomFor(agent.id));
    const machineServers = useAtomValue(machineServersReadingAtom).servers;
    const agentState =
        agent.startError != null ? "idle" : shownState(agent.state, backgroundActivity(bgTasks, machineServers));

    const f = shownBrainstormFile(s);
    const exited = procExited(exit, agent.sleeping);
    const talk = s != null && talkInRail(f, s, exited);
    const body: RailBrainstormBody =
        s == null
            ? "timeline"
            : railBrainstormBody({
                  talk,
                  view: paneView({
                      file: f,
                      error: s.error,
                      removed: s.removed,
                      exited,
                      showDesign: s.showDesign,
                      board: s.board,
                  }),
                  main: f != null ? mainView(f, false, s.sent != null) : null,
                  done: f?.done === true,
                  centerOnBrainstorm: s.mode === "brainstorm",
              });
    const state = brainstormPaneState(s != null, bs, s?.error ?? null);
    const view = bs != null ? railBrainstormRows(bs) : null;
    const fold = bs != null ? railBoardsFold(bs, f) : null;

    const rootRef = useRef<HTMLDivElement>(null);
    // Opened from a door (the `b` key, the header, the tree's chip, Chat's pointer line): the tab takes the keyboard once it
    // shows, so its letters work at once, and clears the request
    const focusReq = useAtomValue(railBrainstormFocusAtom);
    useEffect(() => {
        if (focusReq === agent.id) {
            const root = rootRef.current;
            if (root != null && !root.contains(document.activeElement)) {
                root.focus({ preventScroll: true });
            }
            globalStore.set(railBrainstormFocusAtom, null);
        }
    }, [focusReq, agent.id]);

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) {
            return;
        }
        const handled = () => {
            e.preventDefault();
            e.stopPropagation();
        };
        if (e.key === "Escape") {
            handled();
            // one level per press, the step the design's own back takes (P4): a board open in the design's dialog closes
            // first and the design stays (the focus too, so the next Esc comes back here); then the design opened over Chat
            // is left and the keyboard goes to the box once the cell shows it again
            const step = railEscStep(s != null ? { ...s, exited } : null, f);
            if (step === "board") {
                openBrainstormBoard(agent.id, null);
            } else if (step === "leave") {
                leaveDesign(agent.id);
                requestAnimationFrame(() => {
                    if (!focusChatBox(agent.id)) {
                        (document.activeElement as HTMLElement | null)?.blur();
                    }
                });
            } else if (!focusChatBox(agent.id)) {
                (document.activeElement as HTMLElement | null)?.blur();
            }
            return;
        }
        if (typing(e.target)) {
            return;
        }
        const at = (OPTION_KEYS as readonly string[]).indexOf(e.key);
        if (talk && at >= 0 && at < talkOptions(f, { removed: s?.removed === true, sent: s?.sent })) {
            const row = rootRef.current?.querySelector<HTMLElement>(
                `[data-brainstorm-talk] [data-brainstorm-option="${at}"]`
            );
            if (row != null) {
                handled();
                row.focus();
                return;
            }
        }
        if (e.key === "b") {
            handled();
            if (talk) {
                openDesignAt(agent.id, []);
            } else {
                showBrainstorm(agent);
            }
        } else if (talk && (e.key === "[" || e.key === "]") && fold != null && fold.boards.length > 0) {
            handled();
            openTabBoard(agent, (e.key === "]" ? fold.boards[0] : fold.boards[fold.boards.length - 1]).name);
        }
    };

    return (
        <div
            ref={rootRef}
            data-rail-brainstorm={agent.id}
            data-rail-brainstorm-body={body}
            data-owns-keys
            tabIndex={-1}
            onKeyDown={onKeyDown}
            className="flex min-h-0 flex-1 flex-col outline-none"
        >
            {/* keyed so a step change (the questions ending in the review, a check starting) or another agent's brainstorm
                fades in, as the center's pane does, instead of snapping */}
            <motion.div
                key={`${agent.id}:${body}`}
                variants={viewFade}
                initial="initial"
                animate="animate"
                className="flex min-h-0 flex-1 flex-col"
            >
                {body === "talk" && s != null && f != null ? (
                    <TalkView agent={agent} s={s} f={f} bs={bs} main={mainView(f, false, s.sent != null)} />
                ) : (
                    <>
                        <div className="flex flex-none flex-col gap-[3px] border-b border-edge-mid px-[12px] pb-[9px] pt-[10px]">
                            <div className="flex items-center gap-[6px]">
                                <span
                                    data-rail-brainstorm-title
                                    title={bs?.title}
                                    className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink-hi"
                                >
                                    {bs?.title ?? "Brainstorm"}
                                </span>
                                <button
                                    type="button"
                                    data-rail-brainstorm-open
                                    title={`Open in Brainstorm (${formatChordString("b")})`}
                                    onClick={() => showBrainstorm(agent)}
                                    className="flex flex-none cursor-pointer items-center gap-[4px] rounded-[4px] border-0 bg-transparent p-0 text-[11.5px] text-muted outline-none hover:text-ink-hi focus-visible:ring-2 focus-visible:ring-accent"
                                >
                                    Open
                                    <KeyCap
                                        chord="b"
                                        variant="inline"
                                        className="px-[4px] py-0 text-[10px] leading-[14px]"
                                    />
                                </button>
                            </div>
                            {bs != null ? (
                                <div data-rail-brainstorm-meta className="truncate text-[11.5px] text-muted">
                                    {agentState} · Decided {bs.decided.length} · {boardsText(bs.boards.length)}
                                </div>
                            ) : null}
                        </div>
                        {body === "review" ? (
                            <div className="flex flex-none flex-col gap-[8px] border-b border-edge-mid px-[12px] py-[10px]">
                                <span className="text-[12px] leading-[1.45] text-ink-mid">
                                    The design is done and waits on your review.
                                </span>
                                <button
                                    type="button"
                                    data-rail-brainstorm-review
                                    title={`Review the design (${formatChordString("b")})`}
                                    onClick={() => showBrainstorm(agent)}
                                    className={cn(SWAP_PRIMARY_BTN, "w-full justify-center py-[7px] text-[12.5px]")}
                                >
                                    Review the design
                                </button>
                                <WaitingRows agent={agent} rows={railWaitingRows(f)} />
                            </div>
                        ) : null}
                        <Timeline agent={agent} state={state} view={view} error={s?.error ?? null} />
                    </>
                )}
            </motion.div>
        </div>
    );
}

// The talk phase: the question on top (the center's own view, narrow), the folds pinned under it. `main` is what the
// design's main area holds with no design over it: the question, the judge's wait or the agent writing
function TalkView({
    agent,
    s,
    f,
    bs,
    main,
}: {
    agent: AgentVM;
    s: BrainstormState;
    f: BrainstormFile;
    bs: BrainstormBandModel | null;
    main: MainView;
}) {
    const seen = useAtomValue(brainstormSeenAtom)[s.path] ?? null;
    const unseen = unseenSince(f, seen);
    // every question answered, newest first: the fold's rows and its count
    const history = historyRows(f, unseen).reverse();
    const decided = history.filter((r) => r.kind === "question" && !r.dropped).length;
    const folds = useAtomValue(railBrainstormFoldsAtom(agent.id));
    const setFolds = useSetAtom(railBrainstormFoldsAtom(agent.id));
    const toggle = (id: FoldKey) => setFolds((cur) => ({ ...cur, [id]: !cur[id] }));
    // with the design open in the center, its own column already lists Decided so far: the fold here starts closed then,
    // on a flag of its own, so opening the design never undoes how the person left the fold over Chat
    const decidedKey: FoldKey = s.mode === "brainstorm" ? "decidedOverDesign" : "decided";
    const boards = bs != null ? railBoardsFold(bs, f) : { boards: [] as BandBoard[], scoped: false };
    // a link to a part, and the design itself, open the design in the center over Chat
    const goTo = (id: string) => openDesignAt(agent.id, [id]);
    const openDesign = () => openDesignAt(agent.id, []);
    return (
        <>
            <div data-brainstorm-talk className="flex min-h-0 flex-1 flex-col">
                <StaleBanner s={s} />
                {/* keyed so a new question, or the judge's wait giving way to its options, fades in and the answer box
                    starts empty, as the center's does */}
                <motion.div
                    key={`${agent.id}:${main === "question" ? `question:${f.question!.n}` : main}`}
                    variants={viewFade}
                    initial="initial"
                    animate="animate"
                    className="flex min-h-0 flex-1 flex-col"
                >
                    {main === "question" ? (
                        <QuestionMain
                            agent={agent}
                            s={s}
                            f={f}
                            goTo={goTo}
                            openDesign={openDesign}
                            narrow
                            findings={
                                unseen.notes.length > 0
                                    ? { count: unseen.notes.length, open: () => openDesignAt(agent.id, unseen.notes) }
                                    : undefined
                            }
                        />
                    ) : main === "judging" ? (
                        <JudgingMain agent={agent} f={f} goTo={goTo} openDesign={openDesign} narrow />
                    ) : (
                        <WorkingMain f={f} openDesign={openDesign} narrow />
                    )}
                </motion.div>
            </div>
            {/* at most 45% of the tab, scrolling inside, so the question keeps the rest */}
            <div
                data-rail-brainstorm-folds
                className="flex max-h-[45%] flex-none flex-col overflow-y-auto border-t border-edge-mid"
            >
                <Fold
                    id="decided"
                    label={`Decided so far · ${decided}`}
                    open={folds[decidedKey]}
                    onToggle={() => toggle(decidedKey)}
                >
                    <DecidedRail
                        rows={history}
                        decided={decided}
                        working={f.working != null}
                        goTo={goTo}
                        heading={false}
                    />
                </Fold>
                <Fold
                    id="boards"
                    label={`Boards · ${boards.boards.length}`}
                    hint={boards.scoped ? "for this question" : undefined}
                    open={folds.boards}
                    onToggle={() => toggle("boards")}
                >
                    {boards.boards.length > 0 ? (
                        <div className="flex min-w-0 flex-col items-stretch gap-[8px] px-[16px] pb-[14px] pt-[4px]">
                            {boards.boards.map((b) => (
                                <BoardChip key={b.name} agent={agent} board={b} />
                            ))}
                        </div>
                    ) : (
                        <p className="m-0 px-[16px] pb-[14px] pt-[2px] text-[12px] leading-[1.5] text-muted">
                            No board drawn yet. Boards the agent draws list here.
                        </p>
                    )}
                </Fold>
            </div>
        </>
    );
}

// One fold: its head is the toggle (the label, a hint, a chevron that turns), its body opens and closes with the fold's own
// motion. The head comes first in the fold, so the first aria-expanded in it is the toggle's.
// Both heads stick in the folds' scroll: the fold is display:contents, so a head's sticky box is that whole scroll and not
// its own fold. Decided so far's head holds the top; the Boards head holds the bottom while a long Decided list scrolls
// above it (else it fell out of view and the person missed it), and the top once its own boards scroll past
function Fold({
    id,
    label,
    hint,
    open,
    onToggle,
    children,
}: {
    id: FoldId;
    label: string;
    hint?: string;
    open: boolean;
    onToggle: () => void;
    children: ReactNode;
}) {
    return (
        <div data-rail-brainstorm-fold={id} data-open={open ? "" : undefined} className="contents">
            <button
                type="button"
                data-rail-brainstorm-fold-toggle
                aria-expanded={open}
                onClick={onToggle}
                className={cn(
                    "sticky z-[2] flex w-full flex-none cursor-pointer items-center gap-[8px] bg-surface px-[16px] py-[9px] text-left text-[12.5px] font-semibold text-secondary outline-none hover:text-ink-hi focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                    // the line between the two folds rides on the Boards head, so it stays with it at the bottom
                    id === "boards"
                        ? "bottom-0 top-0 border-x-0 border-b-0 border-t border-solid border-edge-faint"
                        : "top-0 border-0"
                )}
            >
                <span className="min-w-0 truncate">{label}</span>
                {hint != null ? <span className="flex-none text-[11.5px] font-normal text-muted">{hint}</span> : null}
                <span className="flex-1" />
                <motion.span
                    aria-hidden
                    initial={false}
                    animate={{ rotate: open ? 0 : -90 }}
                    transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
                    className="flex flex-none text-muted"
                >
                    <ChevronDown size={14} strokeWidth={1.9} />
                </motion.span>
            </button>
            <AnimatePresence initial={false}>
                {open ? (
                    <motion.div key="body" variants={foldReveal} initial="initial" animate="animate" exit="exit">
                        {children}
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}

// The review body's list of the decisions the review waits on (railWaitingRows), which the timeline under it leaves out:
// each a link that opens the review in the center at that decision. A row the person settles folds away with the fold's
// motion; none left, the list goes
function WaitingRows({ agent, rows }: { agent: AgentVM; rows: RailWaitingRow[] }) {
    return (
        <AnimatePresence initial={false}>
            {rows.length > 0 ? (
                <motion.div
                    key="waiting"
                    data-rail-brainstorm-waiting
                    variants={foldReveal}
                    initial="initial"
                    animate="animate"
                    exit="exit"
                    className="flex min-w-0 flex-col"
                >
                    <span className="pb-[2px] pt-[2px] text-[11px] text-muted">Waiting on you · {rows.length}</span>
                    <AnimatePresence initial={false}>
                        {rows.map((r) => (
                            <motion.div
                                key={r.id}
                                variants={foldReveal}
                                initial="initial"
                                animate="animate"
                                exit="exit"
                            >
                                <button
                                    type="button"
                                    data-rail-brainstorm-waiting-row={r.id}
                                    data-view={r.view}
                                    title={`Open “${r.title}” in the review`}
                                    onClick={() => openDesignAt(agent.id, [r.id])}
                                    className="-mx-[6px] flex w-[calc(100%+12px)] min-w-0 cursor-pointer flex-col gap-[2px] rounded-[6px] border-0 bg-transparent px-[6px] py-[5px] text-left outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-accent"
                                >
                                    <span className="flex min-w-0 items-baseline gap-[6px]">
                                        <span className="min-w-0 truncate text-[12px] font-semibold text-ink-hi">
                                            {r.title}
                                        </span>
                                        <span className="flex-none text-[10.5px] text-accent-soft">
                                            {r.view === "changed" ? "Changed" : "Agent’s guess"}
                                        </span>
                                    </span>
                                    <span className="line-clamp-2 text-[11.5px] leading-[16px] text-ink-mid">
                                        {r.gist}
                                    </span>
                                </button>
                            </motion.div>
                        ))}
                    </AnimatePresence>
                </motion.div>
            ) : null}
        </AnimatePresence>
    );
}

// the timeline: the decisions in the design's order with each board under the decision it illustrates, then the boards of
// parts not decided yet
function Timeline({
    agent,
    state,
    view,
    error,
}: {
    agent: AgentVM;
    state: ReturnType<typeof brainstormPaneState>;
    view: ReturnType<typeof railBrainstormRows> | null;
    error: string | null;
}) {
    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-[12px] pb-[40px] pt-[10px] [scrollbar-gutter:stable]">
            {state === "reading" ? (
                <div data-rail-brainstorm-state={state} className="text-[12px] text-muted">
                    Reading brainstorm.json…
                </div>
            ) : null}
            {state === "error" ? (
                <div
                    data-rail-brainstorm-state={state}
                    className={cn("break-words text-[12px] text-error", view != null && "mb-[10px]")}
                >
                    {error}
                </div>
            ) : null}
            {state === "empty" && view != null ? (
                <div
                    data-rail-brainstorm-state={state}
                    className={cn("text-[12px] text-muted", view.openParts.length > 0 && "mb-[10px]")}
                >
                    Nothing decided yet
                </div>
            ) : null}
            {view != null
                ? view.rows.map((row, i) => (
                      <div
                          key={row.id}
                          data-rail-brainstorm-row={row.n}
                          data-has-new={row.hasNew ? "" : undefined}
                          className="flex gap-[9px]"
                      >
                          <div className="flex w-[18px] flex-none flex-col items-center">
                              <span
                                  className={cn(
                                      "flex h-[18px] w-[18px] flex-none items-center justify-center rounded-full text-[10px] font-semibold",
                                      row.hasNew ? "bg-accent text-background" : "border border-edge-strong text-muted"
                                  )}
                              >
                                  {row.n}
                              </span>
                              {i < view.rows.length - 1 ? <span className="w-px flex-1 bg-edge-mid" /> : null}
                          </div>
                          <div className="flex min-w-0 flex-1 flex-col gap-[2px] pb-[9px] pt-px">
                              <span className="flex items-center gap-[6px] text-[12px] font-semibold text-ink-hi">
                                  <span className="min-w-0 break-words">{row.title}</span>
                                  {row.hasNew ? (
                                      <span className="flex-none text-[10.5px] font-semibold text-accent">new</span>
                                  ) : null}
                              </span>
                              {row.gist !== "" ? (
                                  <span className="line-clamp-2 text-[11.5px] leading-[16px] text-ink-mid">
                                      {row.gist}
                                  </span>
                              ) : null}
                              {row.boards.length > 0 ? (
                                  <div className="mt-[3px] flex min-w-0 flex-col items-start gap-[4px]">
                                      {row.boards.map((b) => (
                                          <BoardChip key={b.name} agent={agent} board={b} />
                                      ))}
                                  </div>
                              ) : null}
                          </div>
                      </div>
                  ))
                : null}
            {view != null && view.openParts.length > 0 ? (
                <div className={cn("flex min-w-0 flex-col items-start gap-[4px]", view.rows.length > 0 && "pt-[6px]")}>
                    <span data-rail-brainstorm-open-parts className="mb-[2px] text-[11px] text-muted">
                        Open parts
                    </span>
                    {view.openParts.map((b) => (
                        <BoardChip key={b.name} agent={agent} board={b} />
                    ))}
                </div>
            ) : null}
        </div>
    );
}

// the thumbnail's tallest: a tall board shows its top, as the gallery's card does
const THUMB_MAX_H = 150;

/** One board, as a card: its page drawn small (the board itself at the card's width, scaled, its top when it is tall)
 *  over its file name and `new` while the person has not seen it. The page loads lazily and takes no pointer or focus, so
 *  the card is one button: Tab reaches it, and it opens the board in the dialog over the cell (or, with the design open in
 *  the center, in the design's own dialog; openTabBoard). Until wavesrv serves the design folder there is no page, and the
 *  card is its name; until the page has drawn, the picture is a placeholder (boarddrawn.ts). */
function BoardChip({ agent, board }: { agent: AgentVM; board: BandBoard }) {
    const s = useAtomValue(brainstormAtom(agent.id));
    const [measureRef, , rect] = useDimensionsWithCallbackRef<HTMLDivElement>();
    const canvas = s?.file?.canvas;
    const src = s?.base != null && canvas != null ? boardUrl(s.base, canvas, board.name) : null;
    const size = s?.boards.find((b) => b.name === board.name);
    const w = size?.w ?? DEFAULT_BOARD_W;
    const h = size?.h ?? DEFAULT_BOARD_H;
    const width = rect?.width ?? 0;
    const scale = width > 0 ? width / w : 0;
    const { frameRef, drawn, onLoad } = useBoardDrawn(board.name, scale > 0 ? src : null);
    const open = () => openTabBoard(agent, board.name);
    // a div with the button role, not a <button>: a button may not hold the iframe
    return (
        <div
            role="button"
            tabIndex={0}
            data-rail-board={board.name}
            data-new={board.isNew ? "" : undefined}
            aria-label={`Open ${board.name}`}
            title={`Open ${board.name}`}
            onClick={open}
            onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    open();
                }
            }}
            className={cn(
                "group relative flex w-full min-w-0 cursor-zoom-in flex-col overflow-hidden rounded-[8px] border bg-surface-raised outline-none focus-visible:ring-2 focus-visible:ring-accent",
                board.isNew ? "border-accent/60" : "border-edge-mid hover:border-edge-strong"
            )}
        >
            {src != null ? (
                <div
                    ref={measureRef}
                    data-rail-board-thumb
                    className="relative w-full overflow-hidden border-b border-edge-mid bg-background"
                    style={{ height: scale > 0 ? Math.min(THUMB_MAX_H, Math.round(h * scale)) : THUMB_MAX_H }}
                >
                    {scale > 0 ? (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: drawn ? 1 : 0 }}
                            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
                            className="absolute inset-0"
                        >
                            <iframe
                                ref={frameRef}
                                src={src}
                                title={board.name}
                                aria-hidden
                                tabIndex={-1}
                                loading="lazy"
                                sandbox="allow-scripts allow-same-origin"
                                onLoad={onLoad}
                                className="pointer-events-none absolute left-0 top-0 border-0"
                                style={{ width: w, height: h, transform: `scale(${scale})`, transformOrigin: "0 0" }}
                            />
                        </motion.div>
                    ) : null}
                    {drawn ? null : (
                        <PanelsTopLeft
                            size={18}
                            strokeWidth={1.6}
                            aria-hidden
                            className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-ink-faint"
                        />
                    )}
                </div>
            ) : null}
            <div className="flex h-[26px] min-w-0 items-center gap-[6px] px-[8px] text-[11px] text-secondary group-hover:text-ink-hi">
                <LayoutTemplate size={13} strokeWidth={1.8} aria-hidden className="flex-none text-muted" />
                <span className="min-w-0 truncate">{board.name}</span>
                {board.isNew ? <span className="flex-none text-[10.5px] font-semibold text-accent">new</span> : null}
            </div>
        </div>
    );
}
