// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The builder check: the main area asks the talk question, then the builder's questions, then reviews what the
// check changed; the rail beside it says what the builder asked, and Approve sits under the main area.

import { cn } from "@/util/util";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentsViewModel } from "./agents";
import { projectOf, type AgentVM } from "./agentsviewmodel";
import {
    approveBlocker,
    checkAsk,
    checkMain,
    checkUnder,
    hasMockups,
    kickoffLine,
    kickoffRows,
    lineBox,
    partTitle,
    queuedForBrainstorm,
    RAIL_MIN_W_CHECK,
    runLine,
    runTitle,
    suggestedShape,
    type AskModel,
    type BrainstormFile,
    type BrainstormQuestion,
    type Kickoff,
    type TrackSegment,
} from "./brainstormmodel";
import { BrainstormRail, RailRow, type RailFocus } from "./brainstormrail";
import { AnsweredRail, CheckReview, ReviewHints } from "./brainstormreview";
import { approveAndOpenRun, handOffKickoff, openRunLauncher, saveForLater, sendBrainstorm } from "./brainstormsend";
import { openBrainstormDesign, setReviewCursor, type BrainstormState } from "./brainstormstore";
import {
    AnswerBox,
    CHIP,
    DesignButton,
    DOT,
    ERROR_LINE,
    JudgingMain,
    LineBar,
    LINK,
    MainBody,
    QuestionAnswers,
    QuestionMain,
    SECTION_HEAD,
    SMALL_DOT,
    StaleBanner,
    Toolbar,
    Track,
    useAction,
    useAnswer,
    WORKING_TITLE,
    WorkingMain,
} from "./brainstormui";
import { useBrainstormQueue } from "./runqueuestore";
import { SavedDesignRow } from "./saveddesignrow";
import { useSaveFromCard, useSaveTarget } from "./saveddesignstore";
import { SWAP_BTN, SWAP_PRIMARY_BTN } from "./swapbar";

type QueueState = AskModel["queue"][number]["state"];

const QUEUE_TRACK: Record<QueueState, TrackSegment> = {
    answered: "done",
    decided: "done",
    now: "now",
    waiting: "ahead",
};
const QUEUE_DOT: Record<QueueState, string> = {
    now: "bg-warning",
    waiting: "border-[1.5px] border-ink-faint",
    answered: "bg-success",
    // left to the agent: settled, but not by the user
    decided: "border-[1.5px] border-success",
};
const QUEUE_TEXT: Record<QueueState, string> = {
    now: "text-primary",
    waiting: "text-ink-mid",
    answered: "text-muted",
    decided: "text-muted",
};

export function Check({
    model,
    agent,
    s,
    f,
}: {
    model: AgentsViewModel;
    agent: AgentVM;
    s: BrainstormState;
    f: BrainstormFile;
}) {
    const linePending = s.sent != null;
    const main = checkMain(f, s.designOpen, linePending);
    // the review opened over a question or the working note: the way back to it
    const under = checkUnder(f, s.designOpen, linePending);
    const openDesign = () => openBrainstormDesign(agent.id, true);
    const goTo = (id: string) => {
        setReviewCursor(agent.id, id);
        openDesign();
    };
    // The rail shows a part's boards and spikes (they no longer sit in its review row). Opening a part that has some,
    // by its row's toggle, its arrow or Enter (all end in s.review.open), by a link under the review or by the cursor
    // key, asks the rail to switch to Boards and scroll to the part's group; a new nonce moves it even for the same part.
    const [focus, setFocus] = useState<RailFocus | null>(null);
    const focusPart = useCallback(
        (partId: string) => setFocus((cur) => ({ partId, nonce: (cur?.nonce ?? 0) + 1 })),
        []
    );
    const openBefore = useRef(s.review.open);
    useEffect(() => {
        const before = openBefore.current;
        openBefore.current = s.review.open;
        for (const id of Object.keys(s.review.open)) {
            const part = f.parts.find((p) => p.id === id);
            if (s.review.open[id] === true && before[id] !== true && hasMockups(f, part, s.base)) {
                focusPart(id);
            }
        }
        // only a change of the opened rows asks for focus; the file and the base it is read against are current then
    }, [s.review.open]);
    return (
        <>
            <Toolbar topic={s.topic} f={f} progress={false} />
            <StaleBanner s={s} />
            <RailRow
                agentId={agent.id}
                // the row stacks at the same cutoff as the rail it holds (820px here), or the full-width rail squeezes the
                // question column to nothing between the design's 640px and the check's 820px
                minWidth={RAIL_MIN_W_CHECK}
                question={
                    <>
                        {under !== "review" ? (
                            <div className="flex flex-none items-center border-b border-border px-[22px] py-[8px]">
                                <button
                                    type="button"
                                    data-brainstorm-back
                                    onClick={() => openBrainstormDesign(agent.id, false)}
                                    className={cn(
                                        CHIP,
                                        "flex items-center gap-[8px]",
                                        under !== "working" && "border-warning/45 bg-warning/12"
                                    )}
                                >
                                    <span
                                        className={cn(SMALL_DOT, under === "working" ? "bg-success" : "bg-warning")}
                                    />
                                    {under === "working" ? "Back to what the agent is writing" : "Back to the question"}
                                </button>
                            </div>
                        ) : null}
                        {main === "question" ? (
                            <QuestionMain agent={agent} s={s} f={f} goTo={goTo} openDesign={openDesign} skip={false} />
                        ) : main === "builder" ? (
                            <BuilderAsk agent={agent} f={f} goTo={goTo} openDesign={openDesign} />
                        ) : main === "judging" ? (
                            <JudgingMain agent={agent} f={f} goTo={goTo} openDesign={openDesign} skip={false} />
                        ) : main === "working" ? (
                            <WorkingMain f={f} openDesign={openDesign} />
                        ) : (
                            <CheckReview model={model} agent={agent} s={s} f={f} onOpenPart={focusPart} />
                        )}
                        {main === "review" ? <LineBar agent={agent} box={lineBox(f)} /> : null}
                        {/* a design kept for later folds the bar into one row, until the file is written again */}
                        {f.saved === true && s.saved != null ? (
                            <SavedDesignRow model={model} saved={s.saved} pane />
                        ) : (
                            <ApproveBar model={model} agent={agent} s={s} f={f} />
                        )}
                    </>
                }
                rail={
                    <BrainstormRail
                        agent={agent}
                        s={s}
                        f={f}
                        minWidth={RAIL_MIN_W_CHECK}
                        // only the talk question shown in the check opens Boards; the builder's own questions do not
                        question={main === "question"}
                        focus={focus}
                        second={{
                            label: "Builder check",
                            render: () =>
                                main === "review" ? (
                                    <AnsweredRail f={f} agent={agent} />
                                ) : (
                                    <AskRail f={f} goTo={goTo} />
                                ),
                        }}
                    />
                }
            />
            {main === "review" ? <ReviewHints /> : null}
        </>
    );
}

// the builder's open question, asked as the talk question is: its answers, a box for your own, or the agent decides
function BuilderAsk({
    agent,
    f,
    goTo,
    openDesign,
}: {
    agent: AgentVM;
    f: BrainstormFile;
    goTo: (id: string) => void;
    openDesign: () => void;
}) {
    const ask = checkAsk(f);
    const ans = useAnswer(agent, "builder-answer");
    const open = ask.open!;
    // drawn with the talk question's answers, which read a question's options
    const asked: BrainstormQuestion = { n: ask.index, text: open.q, part: open.part ?? "", options: open.options };
    return (
        <div data-brainstorm-builder-question className="flex min-h-0 flex-1 flex-col">
            <Track segments={ask.queue.map((y) => QUEUE_TRACK[y.state])} />
            <MainBody>
                <div className="flex flex-col gap-[14px]">
                    <span
                        data-brainstorm-builder-head
                        className="flex items-center gap-[10px] text-[13px] text-warning"
                    >
                        <span className="font-semibold">
                            Builder {ask.index} of {ask.total}
                        </span>
                        {open.part ? (
                            <>
                                <span className="text-muted">·</span>
                                <span>
                                    for{" "}
                                    <button
                                        type="button"
                                        onClick={() => goTo(open.part!)}
                                        className="cursor-pointer border-0 bg-transparent p-0 text-warning hover:underline"
                                    >
                                        {partTitle(f, open.part)}
                                    </button>
                                </span>
                            </>
                        ) : null}
                    </span>
                    <h1 className="m-0 whitespace-pre-line text-[30px] font-bold leading-[1.3] text-primary">
                        {open.q}
                    </h1>
                    {open.why ? (
                        <p data-brainstorm-why className="m-0 text-[16px] leading-[1.6] text-ink-mid">
                            {open.why}
                        </p>
                    ) : null}
                </div>
                <QuestionAnswers key={ask.index} q={asked} ans={ans} compact={false} />
                <AnswerBox ans={ans} options={open.options != null} />
                <div className="flex flex-col gap-[10px]">
                    <div className="flex flex-wrap items-center gap-[10px]">
                        <button
                            type="button"
                            data-brainstorm-builder-decide
                            disabled={ans.act.busy}
                            onClick={() => void ans.send({ kind: "builder-decide" })}
                            className={CHIP}
                        >
                            Let the agent decide
                        </button>
                        <div className="flex-1" />
                        <DesignButton f={f} onClick={openDesign} />
                    </div>
                    {ans.act.error != null ? <span className={ERROR_LINE}>{ans.act.error}</span> : null}
                </div>
            </MainBody>
        </div>
    );
}

// what the builder asked: the questions only you can answer, the calls the agent made by part, and what was
// already in the design
function AskRail({ f, goTo }: { f: BrainstormFile; goTo: (id: string) => void }) {
    const ask = checkAsk(f);
    return (
        <aside
            data-brainstorm-check-rail
            aria-label="The builder check"
            className="flex flex-col gap-[20px] px-[24px] py-[22px] *:flex-none"
        >
            <div className="flex flex-col gap-[8px]">
                <h2 className="m-0 text-[15px] font-semibold text-primary">A builder read the design</h2>
                <p className="m-0 text-[13px] leading-[1.5] text-ink-mid">
                    A fresh agent checked whether it could plan from this without coming back to you. It had{" "}
                    {ask.questions} questions.
                </p>
            </div>
            {ask.total > 0 ? (
                <section aria-label="For you" className="flex flex-col">
                    <RailHead title={`For you · ${ask.total}`} caption="only you can answer" />
                    {ask.queue.map((y, i) => (
                        <div
                            key={i}
                            data-brainstorm-queue={y.state}
                            className={cn(
                                "flex items-start gap-[10px] rounded-[7px] px-[10px] py-[8px]",
                                y.state === "now" && "bg-warning/12"
                            )}
                        >
                            <span className={cn(DOT, "mt-[6px] box-border", QUEUE_DOT[y.state])} />
                            <span className={cn("text-[13px] leading-[1.45]", QUEUE_TEXT[y.state])}>
                                {y.label}
                                {y.state === "decided" ? (
                                    <span data-brainstorm-queue-decided className="text-[12px] text-ink-faint">
                                        {" "}
                                        · the agent decided
                                    </span>
                                ) : null}
                            </span>
                        </div>
                    ))}
                </section>
            ) : null}
            {ask.calls > 0 ? (
                <section aria-label="The agent decided" className="flex flex-col">
                    <RailHead title={`The agent decided · ${ask.calls}`} caption="you review them with the changes" />
                    {ask.callGroups.map((g) => (
                        <div
                            key={g.part ?? ""}
                            data-brainstorm-call-group={g.part ?? ""}
                            className="flex flex-col gap-[5px] border-t border-edge-faint py-[9px]"
                        >
                            {g.part != null ? (
                                <button
                                    type="button"
                                    onClick={() => goTo(g.part!)}
                                    className={cn(
                                        LINK,
                                        "self-start border-0 bg-transparent p-0 text-left text-[12px] font-semibold"
                                    )}
                                >
                                    {g.title}
                                </button>
                            ) : (
                                <span className="text-[12px] font-semibold text-ink-mid">{g.title}</span>
                            )}
                            {g.calls.map((c, i) => (
                                <span key={i} className="text-[12.5px] leading-[1.5] text-ink-mid">
                                    {c}
                                </span>
                            ))}
                        </div>
                    ))}
                </section>
            ) : null}
            {ask.already.length === 0 ? (
                <span data-brainstorm-already className="text-[12px] text-muted">
                    Nothing the builder asked was already in the design.
                </span>
            ) : (
                <section data-brainstorm-already aria-label="Already in the design" className="flex flex-col">
                    <RailHead title={`Already in the design · ${ask.already.length}`} />
                    {ask.already.map((a, i) => (
                        <div
                            key={i}
                            className="border-t border-edge-faint py-[8px] text-[12.5px] leading-[1.5] text-ink-mid"
                        >
                            {a}
                        </div>
                    ))}
                </section>
            )}
        </aside>
    );
}

function RailHead({ title, caption }: { title: string; caption?: string }) {
    return (
        <div className="flex flex-wrap items-baseline gap-x-[8px] pb-[6px]">
            <h3 className={cn(SECTION_HEAD, "flex-none")}>{title}</h3>
            {caption ? <span className="text-[12px] text-muted">{caption}</span> : null}
        </div>
    );
}

// A done kickoff's approve bar, in the builder check's place: the record it hands off, then Hand off, which gives the
// initiative to its conductor instead of opening the launcher. ApproveBar's frame under four label rows
export function KickoffBar({
    agent,
    s,
    f,
    kickoff,
}: {
    agent: AgentVM;
    s: BrainstormState;
    f: BrainstormFile;
    kickoff: Kickoff;
}) {
    const act = useAction();
    const working = f.working != null;
    const blocker = approveBlocker(f);
    return (
        <div data-brainstorm-kickoff-bar className="flex flex-none flex-col border-t border-border">
            <div className="flex flex-col px-[22px] pb-[10px] pt-[8px]">
                {kickoffRows(kickoff).map((r) => (
                    <div
                        key={r.label}
                        data-brainstorm-kickoff-row={r.label}
                        className="flex items-baseline gap-[14px] border-t border-edge-faint py-[8px] first:border-t-0"
                    >
                        <span className="w-[96px] flex-none text-[12px] font-semibold text-secondary">{r.label}</span>
                        <span className="min-w-0 flex-1 whitespace-pre-line text-[13px] leading-[1.5] text-ink-mid">
                            {r.text}
                        </span>
                    </div>
                ))}
            </div>
            <div className="@container flex-none border-t border-border bg-surface px-[22px] py-[12px]">
                <div className="flex items-center gap-[14px] @max-[700px]:flex-col @max-[700px]:items-stretch @max-[700px]:gap-[10px]">
                    <div className="flex min-w-[240px] flex-1 flex-col gap-[3px] @max-[700px]:min-w-0 @max-[700px]:flex-none">
                        <span
                            data-brainstorm-kickoff-title
                            className="whitespace-nowrap text-[13px] font-semibold text-primary"
                        >
                            Approve and hand off to the conductor
                        </span>
                        <span data-brainstorm-kickoff-line className="truncate text-[11px] text-muted">
                            {kickoffLine(projectOf(agent), kickoff.landing)}
                        </span>
                        {act.error != null ? (
                            <span data-brainstorm-kickoff-error className={ERROR_LINE}>
                                {act.error}
                            </span>
                        ) : null}
                    </div>
                    {blocker != null ? (
                        <span
                            data-brainstorm-kickoff-reason
                            className="min-w-0 text-right text-[12px] leading-[1.45] text-warning @max-[700px]:text-left"
                        >
                            {blocker}
                        </span>
                    ) : null}
                    <div className="flex flex-none items-center gap-[14px] @max-[700px]:flex-wrap @max-[700px]:justify-end @max-[700px]:gap-[10px]">
                        <button
                            type="button"
                            disabled={working || act.busy}
                            title={working ? WORKING_TITLE : undefined}
                            onClick={() => void act.run(() => sendBrainstorm(agent, { kind: "keep-talking" }))}
                            className={cn(SWAP_BTN, "disabled:cursor-default disabled:opacity-50")}
                        >
                            Keep talking
                        </button>
                        <button
                            type="button"
                            data-brainstorm-handoff
                            disabled={blocker != null || act.busy}
                            title={blocker ?? undefined}
                            onClick={() => void act.run(() => handOffKickoff(agent, s))}
                            className={SWAP_PRIMARY_BTN}
                        >
                            Hand off
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

function ApproveBar({
    model,
    agent,
    s,
    f,
}: {
    model: AgentsViewModel;
    agent: AgentVM;
    s: BrainstormState;
    f: BrainstormFile;
}) {
    const act = useAction();
    // Save for later's failure shows under the title while this bar is up, else in a toast: the picker outlives the bar,
    // and the person may have gone to Terminal or another agent while the picker or the write was open
    const fromCard = useSaveFromCard();
    const working = f.working != null;
    // a queued run (After run… or Queue in the launcher) stands where Approve was: Queued, Queued after <titles>, or why
    // the entry is blocked; an entry that is removed turns Approve back on
    const queue = useBrainstormQueue(s.path);
    const queued =
        queue != null
            ? queuedForBrainstorm(queue.entries, queue.started, queue.path, s.starting, queue.afterRuns)
            : null;
    const blocker = approveBlocker(f, s.starting, queued);
    const shape = suggestedShape(f);
    // where Save for later goes: the initiative of the chunk this brainstorm already has, else the agent's own; null: the
    // picker opens at the button
    const target = useSaveTarget(agent, { brainstorm: { tab: agent.id, path: s.path } });
    // @container: the title column (240 at least), the blocker's reason and the two buttons need ~700px in one line, so
    // a narrower bar (the builder rail takes 460px of the pane) stacks them: the run, the reason, the buttons at the end
    return (
        <div
            data-brainstorm-approve-bar
            className="@container flex-none border-t border-border bg-surface px-[22px] py-[12px]"
        >
            <div className="flex items-center gap-[14px] @max-[700px]:flex-col @max-[700px]:items-stretch @max-[700px]:gap-[10px]">
                <div className="flex min-w-[240px] flex-1 flex-col gap-[3px] @max-[700px]:min-w-0 @max-[700px]:flex-none">
                    <span className="whitespace-nowrap text-[13px] font-semibold text-primary">{runTitle(shape)}</span>
                    <span className="truncate text-[11px] text-muted">
                        {runLine(projectOf(agent), shape)} ·{" "}
                        <button
                            type="button"
                            disabled={s.starting != null || queued != null}
                            onClick={() => openRunLauncher(model, agent, s)}
                            className={cn(LINK, "disabled:cursor-default disabled:opacity-50")}
                        >
                            Change
                        </button>
                    </span>
                    {act.error != null ? <span className={ERROR_LINE}>{act.error}</span> : null}
                </div>
                {blocker != null ? (
                    <span
                        data-brainstorm-approve-reason
                        className={cn(
                            "min-w-0 text-right text-[12px] leading-[1.45] @max-[700px]:text-left",
                            queued != null ? "text-secondary" : "text-warning"
                        )}
                    >
                        {blocker}
                    </span>
                ) : null}
                <div className="flex flex-none items-center gap-[14px] @max-[700px]:flex-wrap @max-[700px]:justify-end @max-[700px]:gap-[10px]">
                    <button
                        type="button"
                        disabled={working || act.busy}
                        title={working ? WORKING_TITLE : undefined}
                        onClick={() => void act.run(() => sendBrainstorm(agent, { kind: "keep-talking" }))}
                        className={cn(SWAP_BTN, "disabled:cursor-default disabled:opacity-50")}
                    >
                        Keep talking
                    </button>
                    {/* Save for later keeps the design in an initiative and stops the agent: off where Approve is, with
                        the same reason */}
                    <button
                        type="button"
                        data-brainstorm-save
                        disabled={blocker != null || act.busy}
                        title={
                            blocker ??
                            (target != null
                                ? `Keep the design in ${target}; nothing starts until you open it there`
                                : "Keep the design in an initiative you pick; nothing starts until you open it there")
                        }
                        onClick={(e) => {
                            // a press with the keyboard has no pointer: the picker opens under the button
                            const r = e.currentTarget.getBoundingClientRect();
                            const at = e.detail > 0 ? { x: e.clientX, y: e.clientY } : { x: r.left, y: r.bottom };
                            void act.run(async () => {
                                await fromCard(() => saveForLater(model, agent, s, at));
                            });
                        }}
                        className={cn(SWAP_BTN, "disabled:cursor-default disabled:opacity-50")}
                    >
                        Save for later
                    </button>
                    <button
                        type="button"
                        data-brainstorm-approve
                        disabled={blocker != null || act.busy}
                        title={blocker ?? undefined}
                        onClick={() => void act.run(() => approveAndOpenRun(model, agent, s))}
                        className={SWAP_PRIMARY_BTN}
                    >
                        Approve and start run
                    </button>
                </div>
            </div>
        </div>
    );
}
