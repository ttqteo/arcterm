// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The strip above an open board's canvas: the board's drawings row (one chip per drawing, a click moves the view there).
// Its tools sit in the board's header (BoardTools): Copy view (the canvas as it shows now, at its zoom, on the
// clipboard), Export (the drawing in view to a PNG or SVG file), Model frame (the drawing in view is the board's model,
// which every turn builds into: a setting of the board, so it shows in View as well as Edit), and in Edit only Delete
// (the drawing in view, with an Undo on its toast), then the Edit switch. Both read and write the board's atoms only
// (boardstore.ts): the canvas publishes the row (each drawing's `main` too) and eases to a pick. Copy, Export, Delete
// and Model frame call the open canvas directly (boardcommands.ts), inside the press, as a clipboard write must start
// there. A board opens in view mode; Edit is what brings the drawing tools, selection and a selection's ask back.

import { pushToast } from "@/app/cockpit/notificationstore";
import { cardVariants, indicatorSlide, microFade, popoverReveal } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
    ArrowLeft,
    ArrowRight,
    Camera,
    ChevronLeft,
    ChevronRight,
    Download,
    Frame,
    PenLine,
    Trash2,
} from "lucide-react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { boardCommands, type ExportKind } from "./boardcommands";
import { stepDrawing, type BoardDrawings } from "./boarddrawings";
import { boardKey } from "./boardentries";
import { useMenu } from "./boardheader";
import { boardDrawingsAtom, boardEditingAtom, boardPickAtom } from "./boardstore";
import { nextUnread, type NextUnread } from "./boardunread";
import { boardUnreadAtom } from "./boardunreadstore";

// the current chip keeps this far from the row's edge when the row scrolls to it
const CHIP_MARGIN_PX = 12;

function errorText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

function fileName(path: string): string {
    return path.split(/[\\/]/).pop() ?? path;
}

function StripIcon({
    label,
    attr,
    disabled,
    onClick,
    children,
    expanded,
}: {
    label: string;
    attr: string;
    disabled?: boolean;
    onClick: () => void;
    children: ReactNode;
    expanded?: boolean;
}) {
    return (
        <button
            type="button"
            {...{ [attr]: "" }}
            aria-label={label}
            title={label}
            disabled={disabled}
            aria-haspopup={expanded != null ? "menu" : undefined}
            aria-expanded={expanded}
            onClick={onClick}
            className={cn(
                "flex h-[22px] w-[22px] flex-none cursor-pointer items-center justify-center rounded-[6px] text-secondary hover:bg-surface-hover hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-secondary",
                expanded && "bg-surface-hover text-primary"
            )}
        >
            {children}
        </button>
    );
}

function copyView(boardId: string): void {
    const cmds = boardCommands(boardId);
    if (cmds == null) {
        return;
    }
    cmds.copyView().then(
        () =>
            pushToast({
                title: "View copied",
                message: "The board as it shows now, as a picture",
                level: "info",
                check: true,
            }),
        (e) => pushToast({ title: "Couldn't copy the view", message: errorText(e), level: "error" })
    );
}

function exportDrawing(boardId: string, drawingId: string, kind: ExportKind): void {
    const cmds = boardCommands(boardId);
    if (cmds == null) {
        return;
    }
    cmds.exportDrawing(drawingId, kind).then(
        (path) =>
            path != null &&
            pushToast({ title: "Drawing exported", message: fileName(path), level: "info", check: true }),
        (e) => pushToast({ title: "Couldn't export the drawing", message: errorText(e), level: "error" })
    );
}

// Export's menu: the drawing in view as a PNG or an SVG
function ExportMenu({ boardId, drawingId }: { boardId: string; drawingId: string | null }) {
    const [open, setOpen, root] = useMenu();
    const pick = (kind: ExportKind) => {
        setOpen(false);
        if (drawingId != null) {
            exportDrawing(boardId, drawingId, kind);
        }
    };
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
            <StripIcon
                label="Export the drawing in view"
                attr="data-board-export"
                disabled={drawingId == null}
                expanded={open}
                onClick={() => setOpen(!open)}
            >
                <Download size={13} strokeWidth={2} aria-hidden />
            </StripIcon>
            <MotionConfig reducedMotion="user">
                <AnimatePresence>
                    {open ? (
                        <motion.div
                            key="export-menu"
                            role="menu"
                            aria-label="Export the drawing in view"
                            variants={popoverReveal}
                            initial="initial"
                            animate="animate"
                            exit="exit"
                            style={{ transformOrigin: "top right" }}
                            className="absolute right-0 top-full z-30 mt-1 flex min-w-[180px] flex-col rounded-[8px] border border-edge-mid bg-surface-raised py-1 shadow-popover-sm"
                        >
                            {(
                                [
                                    ["png", "PNG image", "twice its size"],
                                    ["svg", "SVG image", "scales to any size"],
                                ] as const
                            ).map(([kind, name, note]) => (
                                <button
                                    key={kind}
                                    type="button"
                                    role="menuitem"
                                    data-board-export-kind={kind}
                                    onClick={() => pick(kind)}
                                    className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-[12px] text-secondary hover:bg-surface-hover hover:text-primary"
                                >
                                    <span className="min-w-0 flex-1">{name}</span>
                                    <span className="flex-none text-[11.5px] text-muted">{note}</span>
                                </button>
                            ))}
                        </motion.div>
                    ) : null}
                </AnimatePresence>
            </MotionConfig>
        </div>
    );
}

// Model frame: the drawing in view is (pressed) or is not the board's model, the one frame every turn assembles into.
// Pressing it makes this drawing the model and takes the mark off any other, or, on the model itself, takes it off. In a
// narrow header the word goes and the icon stays (the name is its label).
function ModelFrameToggle({ boardId, drawingId, on }: { boardId: string; drawingId: string | null; on: boolean }) {
    const label = on
        ? "This drawing is the model: every turn builds into it. Press to stop"
        : "Make this drawing the model: every turn builds into it, with no limit on its size";
    return (
        <button
            type="button"
            data-board-model-toggle
            aria-pressed={on}
            aria-label="Model frame"
            title={label}
            disabled={drawingId == null}
            // a mouse press leaves focus on the canvas, whose ← → step the parts, as the drawings row's chips do
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => drawingId != null && boardCommands(boardId)?.setModelFrame(drawingId, !on)}
            className={cn(
                "flex h-[22px] flex-none cursor-pointer items-center gap-1.5 rounded-[6px] px-[5px] text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-50 @[640px]:px-2",
                on
                    ? "bg-surface-selected text-primary"
                    : "text-secondary hover:bg-surface-hover hover:text-primary disabled:hover:bg-transparent disabled:hover:text-secondary"
            )}
        >
            <Frame size={13} strokeWidth={2} aria-hidden />
            <span className="hidden @[640px]:inline">Model frame</span>
        </button>
    );
}

// The drawing tools of the drawing in view, at the right of the board's header (boardheader.tsx `tools`): in Edit
// Delete, then Copy view, Export, Model frame and the Edit switch. The header is a @container, so Model frame drops its
// word when the header is narrow.
export function BoardTools({ boardId }: { boardId: string }) {
    const [editing, setEditing] = useAtom(boardEditingAtom(boardId));
    const row = useAtomValue(boardDrawingsAtom(boardId));
    const inView = row?.inView ?? null;
    const modelInView = inView != null && row?.drawings.find((d) => d.id === inView)?.main === true;
    return (
        <span data-board-tools className="flex flex-none items-center gap-0.5">
            {/* Delete changes the board, so it shows in Edit only: left of the read-only pair, which holds still as it
                fades in and out */}
            <MotionConfig reducedMotion="user">
                <AnimatePresence initial={false}>
                    {editing ? (
                        <motion.span
                            key="delete"
                            variants={microFade}
                            initial="initial"
                            animate="animate"
                            exit="exit"
                            className="flex"
                        >
                            <StripIcon
                                label="Delete the drawing in view"
                                attr="data-board-delete"
                                disabled={inView == null}
                                onClick={() => inView != null && boardCommands(boardId)?.deleteDrawing(inView)}
                            >
                                <Trash2 size={13} strokeWidth={2} aria-hidden />
                            </StripIcon>
                        </motion.span>
                    ) : null}
                </AnimatePresence>
            </MotionConfig>
            <StripIcon
                label="Copy the view as a picture, at its zoom"
                attr="data-board-copy-view"
                onClick={() => copyView(boardId)}
            >
                <Camera size={13} strokeWidth={2} aria-hidden />
            </StripIcon>
            <ExportMenu boardId={boardId} drawingId={inView} />
            <ModelFrameToggle boardId={boardId} drawingId={inView} on={modelInView} />
            <button
                type="button"
                data-board-edit
                aria-pressed={editing}
                title={editing ? "Stop editing" : "Edit the board: draw, move and select shapes"}
                onClick={() => setEditing(!editing)}
                className={cn(
                    "ml-0.5 flex h-[22px] flex-none cursor-pointer items-center gap-1.5 rounded-[6px] px-2 text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    editing
                        ? "bg-surface-selected text-primary"
                        : "text-secondary hover:bg-surface-hover hover:text-primary"
                )}
            >
                <PenLine size={12} strokeWidth={2} aria-hidden />
                Edit
            </button>
        </span>
    );
}

// The strip directly above the canvas: the board's drawings row between its ‹ › steppers, the whole width to itself (the
// tools are in the header, the parts stepper floats on the canvas, boardpager.tsx). It is drawn while the board has no
// drawing too, so the canvas under it does not move when the first one comes.
export function BoardStrip({ project, boardId }: { project: string; boardId: string }) {
    return (
        <div
            data-board-strip
            className="flex h-[34px] flex-none items-center border-b border-edge-mid bg-background px-[6px]"
        >
            <div className="flex min-w-0 items-center gap-0.5">
                <DrawingsRow project={project} boardId={boardId} />
            </div>
        </div>
    );
}

// ‹ or › beside the drawings row: the drawing before or after the one in view (stepDrawing, as ← → on the canvas), off at
// either end. A mouse press leaves focus on the canvas, as a chip's does.
function StepButton({ step, to, onPick }: { step: 1 | -1; to: string | null; onPick: (id: string) => void }) {
    const label = step === 1 ? "Next drawing" : "Previous drawing";
    return (
        <motion.button
            type="button"
            data-board-drawing-step={step === 1 ? "next" : "prev"}
            variants={microFade}
            initial="initial"
            animate="animate"
            exit="exit"
            aria-label={label}
            title={label}
            disabled={to == null}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => to != null && onPick(to)}
            className="flex h-[22px] w-[22px] flex-none cursor-pointer items-center justify-center rounded-[6px] text-secondary hover:bg-surface-hover hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-secondary"
        >
            {step === 1 ? (
                <ChevronRight size={14} strokeWidth={2} aria-hidden />
            ) : (
                <ChevronLeft size={14} strokeWidth={2} aria-hidden />
            )}
        </motion.button>
    );
}

// "1 new →" at the end of the row, while the drawer added or changed a drawing you have not seen yet: a press goes to the
// nearest one (nextUnread), the arrow pointing its way along the row. The chip's own dot is not enough: on a board with
// more drawings than the row has room for, a new one lands past the row's end, dot and all.
function NewDrawingButton({
    next,
    onPick,
}: {
    next: NextUnread<BoardDrawings["drawings"][number]>;
    onPick: (id: string) => void;
}) {
    const { drawing, step, count } = next;
    const Arrow = step === 1 ? ArrowRight : ArrowLeft;
    return (
        <motion.button
            type="button"
            data-board-new-jump={drawing.id}
            variants={microFade}
            initial="initial"
            animate="animate"
            exit="exit"
            aria-label={`${count} new: go to drawing ${drawing.n}, ${drawing.title}`}
            title={`Go to drawing ${drawing.n}, not seen yet: ${drawing.title}`}
            // a mouse press leaves focus on the canvas, as a chip's does
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(drawing.id)}
            className="ml-1 flex h-[22px] flex-none cursor-pointer items-center gap-[5px] whitespace-nowrap rounded-full border border-unread/45 bg-surface-raised px-[9px] text-[11px] font-semibold tabular-nums text-unread hover:border-unread focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        >
            {step === -1 ? <Arrow size={12} strokeWidth={2.2} aria-hidden /> : null}
            {count} new
            {step === 1 ? <Arrow size={12} strokeWidth={2.2} aria-hidden /> : null}
        </motion.button>
    );
}

// the board's drawings by number and title: the one in view is current, a new chip enters and the current marker slides
// between chips, and a drawing the drawer added or changed that you have not seen yet has a dot after its title (the
// board's unread store, boardunreadstore.ts), with "N new" at the row's end to go to it; ‹ › on either side step through
// them while there are two or more; hidden while the board has none
function DrawingsRow({ project, boardId }: { project: string; boardId: string }) {
    const state = useAtomValue(boardDrawingsAtom(boardId));
    const unread = useAtomValue(boardUnreadAtom)[boardKey({ project, boardId })] ?? [];
    const pick = useSetAtom(boardPickAtom(boardId));
    // one board can show in two strips at once, and each strip's marker slides only within itself
    const markerId = useId();
    const navRef = useRef<HTMLElement>(null);
    const inView = state?.inView ?? null;
    const count = state?.drawings.length ?? 0;
    const next = nextUnread(state?.drawings ?? [], unread, inView);
    const hasNew = next != null;

    // the current chip stays in view as the row scrolls sideways, and as "N new" takes room from the row
    useEffect(() => {
        const nav = navRef.current;
        const chip = nav?.querySelector<HTMLElement>('[aria-current="true"]');
        if (nav == null || chip == null) {
            return;
        }
        if (chip.offsetLeft < nav.scrollLeft) {
            nav.scrollLeft = chip.offsetLeft - CHIP_MARGIN_PX;
        } else if (chip.offsetLeft + chip.offsetWidth > nav.scrollLeft + nav.clientWidth) {
            nav.scrollLeft = chip.offsetLeft + chip.offsetWidth - nav.clientWidth + CHIP_MARGIN_PX;
        }
    }, [inView, count, hasNew]);

    if (state == null || count === 0) {
        return null;
    }
    const pickId = (id: string) => pick({ drawingId: id, ts: Date.now() });
    const steppers = count > 1;
    return (
        <MotionConfig reducedMotion="user">
            {/* the steppers fade in as a second drawing lands */}
            <AnimatePresence initial={false}>
                {steppers ? (
                    <StepButton key="prev" step={-1} to={stepDrawing(state.drawings, inView, -1)} onPick={pickId} />
                ) : null}
            </AnimatePresence>
            <nav
                ref={navRef}
                aria-label="Drawings on this board"
                data-board-drawings
                // the drawings framed as one group, so the row reads as the board's pages and not as more buttons
                className="relative flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-[7px] bg-surface-raised p-[2px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
                <AnimatePresence initial={false}>
                    {state.drawings.map((d) => {
                        const current = d.id === inView;
                        return (
                            <motion.button
                                key={d.id}
                                type="button"
                                data-board-drawing={d.id}
                                aria-current={current ? "true" : undefined}
                                title={d.title}
                                variants={cardVariants}
                                initial="initial"
                                animate="animate"
                                exit="exit"
                                // a mouse press leaves focus where it was (the canvas, whose ← → step the parts): a
                                // chip that took it lit its focus ring at the next key, Shift for a sideways scroll too
                                onMouseDown={(e) => e.preventDefault()}
                                // a new ts each press, so picking the drawing already picked fits it again
                                onClick={() => pickId(d.id)}
                                className={cn(
                                    // the ring sits inside: the row scrolls sideways, which clips anything outside it
                                    "relative flex h-[22px] flex-none cursor-pointer items-center gap-1.5 rounded-[6px] px-2 text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                                    current
                                        ? "text-primary"
                                        : "text-secondary hover:bg-surface-hover hover:text-primary"
                                )}
                            >
                                {current ? (
                                    <motion.span
                                        layoutId={markerId}
                                        aria-hidden
                                        transition={indicatorSlide}
                                        className="absolute inset-0 rounded-[6px] bg-surface-selected"
                                    />
                                ) : null}
                                <span data-board-drawing-n className="relative text-[10.5px] tabular-nums text-muted">
                                    {d.n}
                                </span>
                                <span data-board-drawing-title className="relative max-w-[160px] truncate">
                                    {d.title}
                                </span>
                                {unread.includes(d.id) ? (
                                    <span
                                        data-board-drawing-new
                                        role="img"
                                        aria-label="Not seen yet"
                                        className="relative h-[6px] w-[6px] flex-none rounded-full bg-unread"
                                    />
                                ) : null}
                            </motion.button>
                        );
                    })}
                </AnimatePresence>
            </nav>
            <AnimatePresence initial={false}>
                {steppers ? (
                    <StepButton key="next" step={1} to={stepDrawing(state.drawings, inView, 1)} onPick={pickId} />
                ) : null}
            </AnimatePresence>
            <AnimatePresence initial={false}>
                {next != null ? <NewDrawingButton key="new" next={next} onPick={pickId} /> : null}
            </AnimatePresence>
        </MotionConfig>
    );
}
