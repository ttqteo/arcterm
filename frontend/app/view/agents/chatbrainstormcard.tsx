// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The brainstorm as Chat draws it (docs/superpowers/specs/2026-11-11-chat-redesign-design.md, section 6, and
// 2026-11-12-chat-brainstorm-review-design.md): the card at the end of the conversation, by its kind (the question the
// agent waits on here; the Confirm the design card, the builder check card and the run card are chatbrainstormconfirm.tsx,
// chatbrainstormcheck.tsx and chatbrainstormrun.tsx), and the ✓ rows a finished question or step folds into. What each
// draws is chatbrainstorm.ts's; the conversation decides where they go (chatconversation.tsx). What the cards share
// (shell, folds, option rows, the ✓ row) is chatbrainstormparts.tsx. Brainstorm stays its own tab: the question card
// shows the question, its why, the options, the read and the decisions made so far, and never the pros and cons. Its
// boards are chips that open one large over Chat: a Board chip on each option row when board i shows option i, else a
// row of chips over the options (a link in the footer alone was missed). Resting on a chip peeks at its board
// (chatboardpeek.tsx); the card at rest holds no board frame.

import { springReveal } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import { atom, useAtomValue } from "jotai";
import { atomFamily } from "jotai/utils";
import { Lightbulb, PanelRight, PanelsTopLeft } from "lucide-react";
import { motion } from "motion/react";
import { useContext, useState } from "react";
import { openRailBrainstorm, railShownAtom } from "./agentrailstore";
import { railShows } from "./agentrailtabs";
import type { AgentsViewModel } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import { DecidedOptions } from "./brainstormdecided";
import { optionLetter, pickedLine, sendPickedLabel, togglePick, type HistoryRow } from "./brainstormmodel";
import { sendBrainstorm } from "./brainstormsend";
import { shownBrainstormFile, type BrainstormState } from "./brainstormstore";
import { ERROR_LINE, useAction } from "./brainstormui";
import { BoardChip } from "./chatboardpeek";
import {
    boardChipLabel,
    builderAnswerText,
    builderDoneLine,
    builderQuestionHead,
    compareLine,
    designDoneLine,
    questionHead,
    weighingLine,
    type ChatCard,
    type PairedAnswer,
    type QuestionCard,
    type RunCard,
} from "./chatbrainstorm";
import { ChatBrainstormCheck } from "./chatbrainstormcheck";
import { ChatBrainstormConfirm } from "./chatbrainstormconfirm";
import {
    CardShell,
    DoneRow,
    FOCUS_RING,
    Fold,
    OptionRows,
    PRIMARY_BTN,
    SMALL_BTN,
    SlotSettled,
    StateDot,
    TickBox,
    openBrainstorm,
    type CardState,
} from "./chatbrainstormparts";
import { answeredText } from "./chatbrainstormwire";
import { railVisibleAtom } from "./railstore";
import { SavedDesignRow } from "./saveddesignrow";

// Send under the rows of a question that takes several, joining the ticked labels with " + " as the Brainstorm pane does.
// It is always there, off until a row is ticked (then it names them: "Send A + C"), so ticking the first row shoves
// nothing; Clear joins it once any is ticked.
function SendTicked({
    picked,
    busy,
    onSend,
    onClear,
}: {
    picked: number[];
    busy: boolean;
    onSend: () => void;
    onClear: () => void;
}) {
    return (
        <div className="flex items-center gap-[10px] p-[2px]">
            <button
                type="button"
                data-chat-bscard-send
                disabled={busy || picked.length === 0}
                onClick={onSend}
                className={cn(PRIMARY_BTN, FOCUS_RING)}
            >
                {picked.length > 0 ? sendPickedLabel(picked) : "Send"}
            </button>
            {picked.length > 0 ? (
                <button type="button" disabled={busy} onClick={onClear} className={cn(SMALL_BTN, FOCUS_RING)}>
                    Clear
                </button>
            ) : null}
        </div>
    );
}

function QuestionBox({ agent, q, onPick }: { agent: AgentVM; q: QuestionCard; onPick?: (text: string) => void }) {
    const act = useAction();
    const [picked, setPicked] = useState<number[]>([]);
    // an exited agent has nothing to send to: the card stays as the record of what it asked. An answered one (`working`)
    // holds its place, its rows off (ROW dims a disabled row), until the agent's next card takes it
    const answered = q.state === "working";
    const off = act.busy || q.state === "static" || answered;
    const send = async (text: string) => {
        if (off) {
            return;
        }
        if (await act.run(() => sendBrainstorm(agent, { kind: "answer", text }))) {
            setPicked([]);
            onPick?.(text);
        }
    };
    const sendTicked = () => {
        if (picked.length > 0) {
            void send(pickedLine(picked.map((i) => q.options[i].label)));
        }
    };
    return (
        <CardShell
            kind="question"
            state={q.state}
            head={questionHead(q.n, q.part)}
            icon={<Lightbulb size={14} strokeWidth={2} className="flex-none" aria-hidden />}
            agent={agent}
            label={`Brainstorm question ${q.n}`}
            extra={{ "data-chat-bscard": true, "data-chat-bscard-n": q.n }}
        >
            <div className="flex flex-col gap-[4px]">
                <div className="spot-ink text-[15px] font-semibold leading-[1.45] text-primary">{q.question}</div>
                {q.why ? <div className="text-[12.5px] leading-[1.5] text-muted">{q.why}</div> : null}
            </div>
            {q.state === "weighing" && q.weighing != null ? (
                <div data-chat-bscard-weighing className="text-[12.5px] leading-[1.5] text-secondary">
                    {weighingLine(q.weighing)}
                </div>
            ) : null}
            {q.boardNames.length > 0 && q.optionBoards == null ? (
                // boards that do not map one to one onto the options: a row of chips over them
                <div data-chat-bscard-boardstrip className="flex flex-wrap items-center gap-[6px]">
                    {q.boardNames.map((name) => (
                        <BoardChip key={name} agent={agent} name={name} label={boardChipLabel(name)} />
                    ))}
                </div>
            ) : null}
            {q.options.length > 0 ? (
                <OptionRows
                    options={q.options}
                    pick={q.pick}
                    pickLabel={q.pickLabel}
                    disabled={off}
                    onSend={(t) => void send(t)}
                    trail={
                        q.optionBoards != null
                            ? (i) => (
                                  <span className="flex flex-none items-center pr-[10px]">
                                      <BoardChip
                                          agent={agent}
                                          name={q.optionBoards![i]}
                                          label="Board"
                                          title={`Look at option ${optionLetter(i)}'s board`}
                                          iconOnlyNarrow
                                      />
                                  </span>
                              )
                            : undefined
                    }
                    tick={
                        q.multi
                            ? (i) => (
                                  <TickBox
                                      i={i}
                                      on={picked.includes(i)}
                                      disabled={off}
                                      onToggle={() => setPicked((p) => togglePick(p, i))}
                                  />
                              )
                            : undefined
                    }
                />
            ) : null}
            {q.multi && q.options.length > 0 ? (
                <SendTicked picked={picked} busy={off} onSend={sendTicked} onClear={() => setPicked([])} />
            ) : null}
            {act.error ? (
                <div role="alert" className={ERROR_LINE}>
                    {act.error}
                </div>
            ) : null}
            {q.read ? (
                <div data-chat-bscard-read className="text-[12.5px] leading-[1.5] text-secondary">
                    <span className="text-muted">Read · </span>
                    {q.read}
                </div>
            ) : null}
            <div className="border-t border-edge-mid pt-[10px]">
                {/* Decided so far opens under the whole footer row, so it shares that row with the link and the hint */}
                <Fold
                    name="decided"
                    label={`Decided ${q.decided.length}`}
                    items={q.decided}
                    beside={
                        <>
                            {q.boards > 0 ? (
                                <button
                                    type="button"
                                    data-chat-bscard-boards
                                    onClick={() => openBrainstorm(agent)}
                                    className={cn(
                                        "flex flex-none cursor-pointer items-center gap-[6px] whitespace-nowrap rounded-[4px] border-0 bg-transparent p-0 text-accent-soft hover:underline",
                                        FOCUS_RING
                                    )}
                                >
                                    <PanelsTopLeft size={13} strokeWidth={2} aria-hidden />
                                    {compareLine(q.boards)}
                                </button>
                            ) : null}
                            {q.reasons ? (
                                <span className="flex-none whitespace-nowrap">Pros and cons are there too</span>
                            ) : null}
                            {/* the end line takes what is left, and goes to a line of its own under 160px of it */}
                            {answered ? (
                                <span
                                    data-chat-bscard-sent
                                    className="ml-auto min-w-0 flex-1 basis-[160px] truncate text-right"
                                    title={q.sent != null ? answeredText(q.sent) : undefined}
                                >
                                    {q.sent != null
                                        ? `Sent · ${answeredText(q.sent)}`
                                        : "The agent is writing the next step"}
                                </span>
                            ) : q.state !== "static" ? (
                                <span className="ml-auto min-w-0 flex-1 basis-[160px] truncate text-right">
                                    Type below to answer in your own words
                                </span>
                            ) : null}
                        </>
                    }
                />
            </div>
        </CardShell>
    );
}

// whether the rail now shows the agent's Brainstorm tab (railShows, agentrailtabs.ts): a boolean per agent, so a
// conversation re-renders when that flips and not each time the rail moves to another tab or agent
const railOnBrainstormAtom = atomFamily((agentId: string) =>
    atom((get) => railShows(get(railShownAtom), get(railVisibleAtom), agentId, "brainstorm"))
);

/** Whether the rail shows this agent's Brainstorm tab now, so Chat draws one pointer line in place of the question card or
 *  the Confirm the design card (railPointerLine). Nothing is read for an empty id (a conversation with no agent). */
export function useRailShowsBrainstorm(agentId: string): boolean {
    return useAtomValue(railOnBrainstormAtom(agentId));
}

/** The one line Chat draws in place of a card while the rail shows the agent's Brainstorm tab (railPointerLine says which
 *  cards, and what the line reads): "Question 3 is open in the Brainstorm tab", or "The design is done: review it from the
 *  Brainstorm tab". It is a button that opens the tab with the keyboard focus in it, so its letter keys work at once
 *  (openRailBrainstorm). It sits in the conversation's CardSlot under a key of its own (`rail:<card key>`), so the card and
 *  the line swap on the slot's spring, and enters and leaves on springReveal as a card does. The amber dot stays while the
 *  step waits on you, as the card's state tag would show it. */
export function ChatBrainstormRailLine({
    agent,
    kind,
    state,
    line,
}: {
    agent: AgentVM;
    kind: "question" | "confirm";
    state: CardState;
    line: string;
}) {
    // in a CardSlot that is already on screen, the line draws at once: the slot springs its height
    const inSettledSlot = useContext(SlotSettled);
    return (
        <motion.div
            variants={springReveal}
            initial={inSettledSlot ? false : "initial"}
            animate="animate"
            exit="exit"
            className="overflow-hidden rounded-[10px]"
        >
            <button
                type="button"
                data-chat-bscard-rail={kind}
                data-chat-bscard-rail-state={state}
                title="Open the Brainstorm tab"
                onClick={() => openRailBrainstorm(agent.id, true)}
                className={cn(
                    "flex w-full min-w-0 cursor-pointer items-center gap-[10px] rounded-[10px] border border-edge-mid bg-surface px-[14px] py-[9px] text-left text-[12.5px] hover:border-edge-strong hover:bg-surface-hover",
                    "transition-colors duration-[140ms] motion-reduce:transition-none",
                    FOCUS_RING
                )}
            >
                <PanelRight size={14} strokeWidth={2} className="flex-none text-muted" aria-hidden />
                <span className="min-w-0 flex-1 truncate font-medium text-primary">{line}</span>
                {state === "waiting" ? <StateDot state="waiting" /> : null}
            </button>
        </motion.div>
    );
}

/** The card the conversation ends with, by its kind: the question it waits on (a click on an option sends exactly the
 *  line the Brainstorm pane sends, through sendBrainstorm, and `onPick` hears the text once it went), the Confirm the
 *  design card, the builder check card, or the saved row (a design kept for later). Each is its own `CardShell` (the
 *  saved row is a ✓ row), which enters on springReveal; the conversation
 *  wraps this in an AnimatePresence so it also leaves on it. The run card is `ChatBrainstormRunRow`'s, which draws its own
 *  end row (a done run draws no row at all), so it is not a card this takes. `model` and `state` are the cockpit and the
 *  agent's brainstorm the check and Confirm cards read from (the clock, the launcher, the file they were made from). */
export function ChatBrainstormCard({
    agent,
    card,
    model,
    state,
    onPick,
}: {
    agent: AgentVM;
    card: Exclude<ChatCard, RunCard>;
    model: AgentsViewModel;
    state: BrainstormState;
    onPick?: (text: string) => void;
}) {
    switch (card.kind) {
        case "question":
            // keyed by its number: the next question starts with nothing ticked and its folds closed
            return <QuestionBox key={card.n} agent={agent} q={card} onPick={onPick} />;
        case "confirm": {
            const file = shownBrainstormFile(state);
            return file == null ? null : (
                <ChatBrainstormConfirm agent={agent} card={card} path={state.path} file={file} />
            );
        }
        case "check":
            return <ChatBrainstormCheck agent={agent} card={card} model={model} state={state} />;
        case "saved":
            // the Approve card folded into its row: the design is kept in an initiative (Save for later)
            return <SavedDesignRow model={model} saved={card} />;
    }
}

/** An answered question as one ✓ row, drawn in place of the user's message that carried the answer, so it is never
 *  shown twice. It ends "You replied" for words the user typed (`typed`) and "You picked" for an option they clicked,
 *  which is also what a record stored before `typed` existed reads as. With `asked`, the question as the brainstorm
 *  file keeps it, the row opens into it: the question, why it was asked, and every option with the picked one ✓ and the
 *  agent's pick marked, read only. A brainstorm closed or another topic's has none, and the row stays flat. */
export function ChatBrainstormAnswered({
    n,
    part,
    text,
    typed,
    asked,
}: {
    n: number;
    part: string;
    text: string;
    typed?: boolean;
    asked?: HistoryRow;
}) {
    return (
        <DoneRow
            kind="answer"
            n={n}
            head={questionHead(n, part)}
            text={text}
            trailing={typed ? "You replied" : "You picked"}
            detail={asked != null ? <AskedQuestion h={asked} /> : undefined}
        />
    );
}

// the question an answered ✓ row opens into, as it was asked
function AskedQuestion({ h }: { h: HistoryRow }) {
    return (
        <div data-chat-bscard-asked className="flex flex-col gap-[10px]">
            <div className="flex flex-col gap-[4px]">
                <div className="spot-ink text-[13.5px] font-semibold leading-[1.45] text-primary">{h.q}</div>
                {h.why != null ? <div className="text-[12px] leading-[1.5] text-muted">{h.why}</div> : null}
            </div>
            <DecidedOptions h={h} details />
        </div>
    );
}

/** A builder question's answer as a ✓ row, "Builder question 2 · Motion — Fade", in place of the user's message that
 *  carried it. `text` is the record's whole line (`brainstorm: builder answer: …`) or the answer alone: the row never
 *  shows the prefix. */
export function ChatBrainstormBuilderAnswered({ n, part, text }: { n: number; part: string; text: string }) {
    return <DoneRow kind="builder-answer" n={n} head={builderQuestionHead(n, part)} text={builderAnswerText(text)} />;
}

/** The ✓ row a design or builder step folds into, drawn in place of the message that ended the step: "Design confirmed ·
 *  9 decisions", "Builder check · 2 questions, 3 calls". A record of another kind draws nothing. */
export function ChatBrainstormStepDone({ answer }: { answer: PairedAnswer }) {
    if (answer.kind === "design") {
        return <DoneRow kind="design" head={designDoneLine(answer.decisions ?? 0)} />;
    }
    if (answer.kind === "builder") {
        return (
            <DoneRow kind="builder" head={builderDoneLine(answer.questions ?? 0, answer.calls ?? 0, answer.outcome)} />
        );
    }
    return null;
}
