// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// History in a board's header (the board cell's and Library → Boards'): a clock with the turn count that opens the
// board's talk as a list, newest first, what each turn drew or asked, when, and how it went (historyRows). A press on a
// drawn turn eases the canvas to its drawing, as its chip in the drawings row does, and closes the list; it also asks the
// canvas to mark the shapes the turn added or changed there (boardMarkAskAtom), when the row has some; a row's tooltip
// holds the whole request. The board's latest drawn turn also has an Undo, which takes the whole turn back (boardapplier.ts
// undoBoardTurn) and leaves the row reading "undone". Stop and Retry are the status line's (boardstatus.tsx). An answer
// typed into an answer box is a row of yours, `“Answer: <question>”`, that says whether the agent got it and what it
// replied (boardtalkmodel.ts historyRows).

import { microFade, popoverReveal, springPop } from "@/app/element/motiontokens";
import { globalStore } from "@/app/store/jotaiStore";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { ChevronLeft, History, Undo2 } from "lucide-react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { undoBoardTurn } from "./boardapplier";
import { useMenu } from "./boardheader";
import { boardMarkAskAtom } from "./boardpointerstore";
import { boardBackAtom, boardDrawingsAtom, boardPickAtom, goBack } from "./boardstore";
import { historyRows, type TurnShown } from "./boardtalkmodel";

// Back, floating in the canvas's top-left corner (the sun/moon has the right): there while a followed link left a view
// to return to (boardBackAtom); a press, or Backspace on the canvas, eases back to it. It pops from its corner.
export function BoardBack({ boardId }: { boardId: string }) {
    const stack = useAtomValue(boardBackAtom(boardId));
    return (
        <MotionConfig reducedMotion="user">
            <AnimatePresence initial={false}>
                {stack.length > 0 ? (
                    <motion.button
                        key="back"
                        type="button"
                        data-board-back
                        variants={springPop}
                        initial="initial"
                        animate="animate"
                        exit="exit"
                        style={{ transformOrigin: "top left" }}
                        title="Back to the view the link left (Backspace)"
                        onClick={() => goBack(boardId)}
                        className="absolute left-3 top-3 z-10 flex h-8 cursor-pointer items-center gap-1 rounded-[8px] border border-edge-mid bg-surface-raised pl-2 pr-2.5 text-[12px] text-secondary shadow-popover-line hover:bg-surface-hover hover:text-primary"
                    >
                        <ChevronLeft size={14} strokeWidth={2} aria-hidden />
                        Back
                    </motion.button>
                ) : null}
            </AnimatePresence>
        </MotionConfig>
    );
}

const TONE: Partial<Record<TurnShown, string>> = {
    drawn: "text-success",
    answering: "text-success",
    slow: "text-warning",
    failed: "text-error",
};

export function BoardHistory({ boardId, talk }: { boardId: string; talk: BoardTalk | null }) {
    const [open, setOpen, root] = useMenu();
    const row = useAtomValue(boardDrawingsAtom(boardId));
    const count = talk?.turns.length ?? 0;
    if (count === 0) {
        return null;
    }
    const project = talk?.project ?? "";
    const rows = open ? historyRows(talk, row?.drawings ?? [], Date.now()) : [];
    return (
        <div
            ref={root}
            className="relative flex-none"
            onKeyDown={(e) => {
                if (open && e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen(false);
                }
            }}
        >
            <button
                type="button"
                data-board-history
                aria-haspopup="menu"
                aria-expanded={open}
                title="History: every turn of this board"
                onClick={() => setOpen(!open)}
                className={cn(
                    "flex h-[22px] flex-none cursor-pointer items-center gap-1 rounded-[6px] px-1.5 tabular-nums hover:bg-surface-hover hover:text-primary",
                    open ? "bg-surface-selected text-primary" : "text-muted"
                )}
            >
                <History size={13} strokeWidth={2} aria-hidden />
                <span data-board-history-count>{count}</span>
            </button>
            <MotionConfig reducedMotion="user">
                <AnimatePresence>
                    {open ? (
                        <motion.div
                            key="history"
                            role="menu"
                            aria-label="History of this board"
                            data-board-history-menu
                            variants={popoverReveal}
                            initial="initial"
                            animate="animate"
                            exit="exit"
                            style={{ transformOrigin: "top right" }}
                            className="absolute right-0 top-full z-30 mt-1 flex max-h-[min(420px,70vh)] w-[340px] max-w-[calc(100vw-32px)] flex-col overflow-y-auto rounded-[8px] border border-edge-mid bg-surface-raised py-1 shadow-popover-sm"
                        >
                            <div className="flex flex-none px-3 py-1 text-[11.5px] text-muted">
                                <span className="flex-1">History · {count}</span>
                                <span>newest first</span>
                            </div>
                            {rows.map((r) => {
                                const inView = r.drawingId != null && r.drawingId === row?.inView;
                                return (
                                    // the row is a button and so is its Undo, and a button holds no button: they sit side by
                                    // side in one row, which carries the selected and hover ground
                                    <div
                                        key={r.id}
                                        className={cn(
                                            "flex items-center",
                                            inView && "bg-surface-selected",
                                            r.drawingId != null && "hover:bg-surface-hover"
                                        )}
                                    >
                                        <button
                                            type="button"
                                            role="menuitem"
                                            data-board-history-row={r.id}
                                            data-board-history-state={r.state}
                                            data-board-history-undone={r.undone ? "" : undefined}
                                            aria-current={inView ? "true" : undefined}
                                            disabled={r.drawingId == null}
                                            title={r.brief || r.title}
                                            onClick={() => {
                                                if (r.drawingId == null) {
                                                    return;
                                                }
                                                setOpen(false);
                                                const ts = Date.now();
                                                // the ask first, so it is there when the canvas takes the pick: the
                                                // canvas matches it to the pick by `ts`
                                                if (r.marks != null) {
                                                    globalStore.set(boardMarkAskAtom(boardId), {
                                                        drawingId: r.drawingId,
                                                        req: r.marks,
                                                        ts,
                                                    });
                                                }
                                                globalStore.set(boardPickAtom(boardId), { drawingId: r.drawingId, ts });
                                            }}
                                            className="flex min-w-0 flex-1 gap-2 px-3 py-1.5 text-left text-[12px] enabled:cursor-pointer"
                                        >
                                            <span className="w-[42px] flex-none tabular-nums text-muted">{r.time}</span>
                                            <span className="flex min-w-0 flex-1 flex-col">
                                                <span
                                                    className={cn(
                                                        "truncate",
                                                        r.drawingId != null && !r.undone
                                                            ? "text-primary"
                                                            : "text-secondary"
                                                    )}
                                                >
                                                    {r.by === "you" ? `“${r.title}”` : r.title}
                                                </span>
                                                <span className="truncate text-[11px] text-muted">
                                                    <span className={TONE[r.state]}>{r.stateText}</span>
                                                    {r.by === "you" ? " · you" : " · agent"}
                                                    {r.detail ? ` · ${r.detail}` : ""}
                                                    {r.undone ? " · undone" : ""}
                                                    {inView ? " · in view" : ""}
                                                </span>
                                            </span>
                                        </button>
                                        {/* the board's latest drawn turn only (one snapshot per board); it leaves once used */}
                                        <AnimatePresence initial={false}>
                                            {r.undoable ? (
                                                <motion.button
                                                    key="undo"
                                                    type="button"
                                                    role="menuitem"
                                                    data-board-undo={r.id}
                                                    variants={microFade}
                                                    initial="initial"
                                                    animate="animate"
                                                    exit="exit"
                                                    title="Take this turn back: what it added goes, what it changed or removed returns"
                                                    onClick={() => fireAndForget(() => undoBoardTurn(project, boardId))}
                                                    className="mr-3 flex h-[22px] flex-none cursor-pointer items-center gap-1 rounded-[6px] border border-edge-mid bg-surface-raised px-2 text-[11.5px] text-secondary hover:border-edge-strong hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                                                >
                                                    <Undo2 size={12} strokeWidth={2} aria-hidden />
                                                    Undo
                                                </motion.button>
                                            ) : null}
                                        </AnimatePresence>
                                    </div>
                                );
                            })}
                        </motion.div>
                    ) : null}
                </AnimatePresence>
            </MotionConfig>
        </div>
    );
}
