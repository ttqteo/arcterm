// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The plan handoff as Chat draws it (docs/superpowers/specs/2026-11-12-chat-verdict-handoff-design.md section 3, board
// H-A-rows): a card holding the plan's title and facts and the four ways to build it as lettered rows, in place of the
// plain choices of the AskUserQuestion with header `Handoff`; once answered, one ✓ row. The rows, the facts line and the
// ✓ row text come from chathandoff.ts; the plan's facts and the run slots from chathandoffstore.ts. The card sends
// nothing itself: a click hands the agent's own option index to `onPick`, whose owner answers the ask.
//
// Under the four choices, a rule, "Not building it yet?" and one row of Arc's own, Save for later (handoffsave.ts), which
// keeps the plan in an initiative instead of building it (docs/superpowers/specs/2026-12-17-save-to-initiative-design.md).
// It hands the design to `onSave`, whose owner writes the chunk and answers the ask. While a save runs (the picker open
// included) the row and the four choices are off; a save that does not happen shows its reason on the row's error line, and
// the card stays as it was. The picker lives in the cockpit root, so the card can be gone before the save is refused (the
// ask was answered in the terminal): then no line would be read, and the reason is a toast instead (useSaveFromCard).

import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { Bookmark, FileCheck } from "lucide-react";
import { useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { projectOf, type AgentAskOption, type AgentVM } from "./agentsviewmodel";
import { brainstormAtom, shownBrainstormFile } from "./brainstormstore";
import { ERROR_LINE } from "./brainstormui";
import { CardShell, DoneRow, FOCUS_RING, LETTER, ROW, ROW_PICK, ROW_PLAIN } from "./chatbrainstormparts";
import { factsLine, handoffDoneLine, handoffRows, planPathOf } from "./chathandoff";
import { useAgentCwd, usePlanFacts, useRunSlots } from "./chathandoffstore";
import { HANDOFF_SAVE_HEAD, HANDOFF_SAVE_LABEL, handoffBrainstorm, handoffDesign, handoffSaveRow } from "./handoffsave";
import { openAgentPath } from "./pathlinkroute";
import { resolvePath } from "./pathlinks";
import { useSaveFromCard, useSaveTarget } from "./saveddesignstore";

// the header's own link, as the board draws it: the accent colour, no box
const LINK_BTN =
    "flex-none cursor-pointer rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-accent hover:text-accent-soft hover:underline";

// the file name of the facts line in the mono face, as the board draws it; the rest of the line stays in its own face
function FactsLine({ line, path }: { line: string; path: string | null }): ReactNode {
    const name =
        path
            ?.trim()
            .replace(/[\\/]+$/, "")
            .split(/[\\/]/)
            .pop() ?? "";
    if (name === "" || !line.startsWith(name)) {
        return line;
    }
    return (
        <>
            <span className="font-medium text-primary">{name}</span>
            {line.slice(name.length)}
        </>
    );
}

/** The handoff card. `waiting` is the live card (the agent is asking and the rows answer it); `static` is an agent that has
 *  exited, whose rows are drawn but cannot be clicked. A row sends the index of the agent's own option for its choice
 *  through `onPick`; one the agent did not offer is disabled. `agent` is for resolving and opening the plan, so the link is
 *  left out without one (or without a path in the question), and for naming where Save for later goes. `answered` is the
 *  ask having been answered, which turns every row off. `onSave` keeps the plan: it is given where the picker opens (the
 *  press) and the design, and resolves once the save is over (the agent answered, or the picker closed), or rejects with
 *  the reason nothing was saved; without it the Save for later row is off. */
export function ChatHandoffCard({
    question,
    state,
    agent,
    answered,
    onPick,
    onSave,
}: {
    question: { question: string; options?: AgentAskOption[] };
    state: "waiting" | "static";
    agent?: AgentVM;
    answered?: boolean;
    onPick?: (optionIndex: number) => void;
    onSave?: (at: { x: number; y: number }, design: Omit<SavedDesign, "savedts">) => Promise<void>;
}) {
    const path = useMemo(() => planPathOf(question.question), [question.question]);
    const rows = useMemo(() => handoffRows(question), [question]);
    const cwd = useAgentCwd(agent);
    const facts = usePlanFacts(path, cwd);
    const slots = useRunSlots();
    const line = factsLine({ path, facts, runs: slots });
    const waiting = state === "waiting";
    const openPlan = agent != null && path != null ? () => fireAndForget(() => openAgentPath(agent, path)) : null;
    // Save for later: the plan by its absolute path, the brainstorm it came from when that is done and has no run, and where
    // the save would go (the initiative of the chunk it updates, else the agent's own, else the picker)
    const abs = path != null ? resolvePath(cwd, path) : null;
    const brainstormState = useAtomValue(brainstormAtom(agent?.id ?? ""));
    const brainstorm =
        agent != null
            ? handoffBrainstorm(
                  agent.id,
                  brainstormState != null
                      ? { path: brainstormState.path, file: shownBrainstormFile(brainstormState) }
                      : null
              )
            : undefined;
    const target = useSaveTarget(agent, abs != null ? { plan: abs, brainstorm } : null);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const fromCard = useSaveFromCard();
    const saveRow = handoffSaveRow({ state, sent: answered === true, saving, path, abs, target });
    const saveOff = saveRow.off || onSave == null || agent == null;
    const save = (e: MouseEvent<HTMLButtonElement>) => {
        if (saveOff || abs == null || agent == null) {
            return;
        }
        // a press with the keyboard has no pointer: the picker opens under the row
        const r = e.currentTarget.getBoundingClientRect();
        const at = e.detail > 0 ? { x: e.clientX, y: e.clientY } : { x: r.left, y: r.bottom };
        const design = handoffDesign({
            planTitle: facts?.title,
            planPath: abs,
            project: projectOf(agent) || undefined,
            brainstorm,
        });
        setSaving(true);
        setSaveError(null);
        // a failure with the card up is this line; with the card gone, a toast (saveFromCard)
        fromCard(() => onSave(at, design))
            .catch((err) => setSaveError(err instanceof Error ? err.message : String(err)))
            .finally(() => setSaving(false));
    };
    return (
        <CardShell
            kind="handoff"
            state={state}
            head="Plan ready"
            icon={<FileCheck size={14} strokeWidth={2} className="flex-none" aria-hidden />}
            label="Plan handoff"
            action={
                openPlan != null ? (
                    <button
                        type="button"
                        data-chat-hcard-plan-open
                        title={`Open ${path}`}
                        onClick={openPlan}
                        className={cn(LINK_BTN, FOCUS_RING)}
                    >
                        Open the plan
                    </button>
                ) : undefined
            }
        >
            {facts?.title != null || line !== "" ? (
                <div className="flex min-w-0 flex-col gap-[4px]">
                    {facts?.title != null ? (
                        <div
                            data-chat-hcard-title
                            title={facts.title}
                            className="truncate text-[15px] font-semibold leading-[1.45] text-primary"
                        >
                            {facts.title}
                        </div>
                    ) : null}
                    {line !== "" ? (
                        <div data-chat-hcard-facts className="truncate text-[12.5px] leading-[1.5] text-muted">
                            <FactsLine line={line} path={path} />
                        </div>
                    ) : null}
                </div>
            ) : null}
            <div role="group" aria-label="How to build it" className="flex flex-col gap-[6px]">
                {rows.map((r) => (
                    <div key={r.letter} className={cn(ROW, r.recommended ? ROW_PICK : ROW_PLAIN)}>
                        <button
                            type="button"
                            data-chat-hcard-row={r.letter}
                            data-choice={r.label}
                            disabled={!waiting || r.optionIndex == null || onPick == null || saving}
                            onClick={() => {
                                if (r.optionIndex != null) {
                                    onPick?.(r.optionIndex);
                                }
                            }}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-[12px] border-0 bg-transparent px-[12px] py-[9px] text-left outline-none disabled:cursor-default"
                        >
                            <span className={LETTER}>{r.letter}</span>
                            <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
                                <span className="text-[13.5px] font-semibold leading-[1.4] text-primary">
                                    {r.label}
                                </span>
                                <span className="text-[12.5px] leading-[1.45] text-ink-mid">{r.detail}</span>
                            </span>
                            {r.recommended ? (
                                <span
                                    data-chat-hcard-recommended
                                    className="flex-none text-[12px] font-semibold text-accent-soft"
                                >
                                    Recommended
                                </span>
                            ) : null}
                        </button>
                    </div>
                ))}
            </div>
            {/* the plan is kept, not built: Arc's own row, since the agent's ask has no room for a fifth option */}
            <div data-chat-hcard-save-block className="flex flex-col gap-[8px] border-t border-edge-mid pt-[12px]">
                <span className="text-[12px] text-muted">{HANDOFF_SAVE_HEAD}</span>
                <div className={cn(ROW, ROW_PLAIN)}>
                    <button
                        type="button"
                        data-chat-hcard-save
                        disabled={saveOff}
                        onClick={save}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-[12px] border-0 bg-transparent px-[12px] py-[9px] text-left outline-none disabled:cursor-default"
                    >
                        <span className="flex h-[24px] w-[24px] flex-none items-center justify-center text-secondary">
                            <Bookmark size={16} strokeWidth={2} aria-hidden />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
                            <span className="text-[13.5px] font-semibold leading-[1.4] text-primary">
                                {HANDOFF_SAVE_LABEL}
                            </span>
                            <span data-chat-hcard-save-detail className="text-[12.5px] leading-[1.45] text-ink-mid">
                                {saveRow.detail}
                            </span>
                        </span>
                    </button>
                </div>
                {saveError != null ? (
                    <div role="alert" data-chat-hcard-save-error className={ERROR_LINE}>
                        {saveError}
                    </div>
                ) : null}
            </div>
            {waiting ? (
                <div className="text-[12px] leading-[1.5] text-muted">Or type below to answer in your own words</div>
            ) : null}
        </CardShell>
    );
}

/** The ✓ row an answered handoff folds into: `Handoff · Arc engine`, or `Handoff · You replied` for words typed in the box
 *  (the words as the row's tooltip). `picked` and `typed` are the answered question's own fields. */
export function ChatHandoffDone({ picked, typed }: { picked: readonly string[]; typed?: string }) {
    const row = <DoneRow kind="handoff" head={handoffDoneLine({ picked, typed })} />;
    return typed?.trim() ? (
        <div title={typed} className="min-w-0">
            {row}
        </div>
    ) : (
        row
    );
}
