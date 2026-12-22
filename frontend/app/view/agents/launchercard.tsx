// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New launcher's card (docs/superpowers/specs/2026-12-17-new-agent-task-card-design.md, section 3): the box at the right
// of the dialog that every kind fills, with Launch inside it like a chat box. From top to bottom: the body (the task's text,
// or what stands in its place: a goal, a plan, the Tool list, a council's words), the status line when there is one, and the
// button row. The modal builds it once and swaps what it holds, so the Task editor in the body never remounts and its caret
// and draft survive a change of kind.
//
// The body scrolls on its own; the button row never leaves the card. When the row is short of room the muted words beside
// the button (`blocker`) shrink first, then the account in `picker`: the busy words, the model label and the buttons keep
// their size.

import { MOTION, springReveal } from "@/app/element/motiontokens";
import { pageHidden, trackRun } from "@/app/element/pagehidden";
import { PopoverReveal } from "@/app/element/popoverreveal";
import { animateStyle } from "@/app/element/stylerun";
import { cn } from "@/util/util";
import { TriangleAlert } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type CSSProperties,
    type KeyboardEvent,
    type ReactNode,
    type Ref,
    type RefObject,
} from "react";
import { createPortal } from "react-dom";
import type { StatusLine } from "./launcher";
import { besidePlace } from "./launcheraddmenu";
import type { PromptBox } from "./promptbox";

interface LauncherCardProps {
    // the card's own element, for what is drawn over it (a pasted text's preview)
    frameRef?: Ref<HTMLDivElement>;
    // the text, or what stands in its place
    children: ReactNode;
    // the one thing the launch has to say (statusLine); null draws no line
    status: StatusLine | null;
    // left of the button row: the agent's `+`, Orchestrate's goal/plan switch
    tools?: ReactNode;
    // the muted words beside the button: what blocks the start, or what the launch will do
    blocker?: string;
    // a busy machine's amber words beside the button ("CPU busy"), the reason and that Launch still starts in `full`
    busy?: { short: string; full: string } | null;
    // the account and model labels, agents only
    picker?: ReactNode;
    primary: ReactNode;
    // a drag of files over the card makes it the drop zone: the box's own props, and whether a drag is over it
    drop?: PromptBox["dropProps"];
    dragging?: boolean;
}

// What the status line holds: an error wraps to as many lines as it needs, the others are one short line or two. The tone
// is the line's text colour.
const STATUS_TONE: Record<StatusLine["tone"], string> = {
    error: "text-error",
    warning: "text-warning",
};

function StatusRow({ status }: { status: StatusLine }) {
    const error = status.kind === "error";
    return (
        <div
            role={error ? "alert" : "status"}
            data-launcher-status={status.kind}
            data-launcher-footer={status.kind === "ram" ? undefined : status.kind}
            data-ram-warn={status.kind === "ram" ? "" : undefined}
            title={status.title}
            className={cn("flex items-start gap-2 px-4 pb-2.5 text-[12.5px] leading-[1.5]", STATUS_TONE[status.tone])}
        >
            <TriangleAlert size={13} strokeWidth={1.9} aria-hidden className="mt-[3px] shrink-0" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{status.text}</span>
        </div>
    );
}

export function LauncherCard({
    frameRef,
    children,
    status,
    tools,
    blocker,
    busy,
    picker,
    primary,
    drop,
    dragging,
}: LauncherCardProps) {
    const reduce = useReducedMotion();
    return (
        <div
            ref={frameRef}
            data-launcher-task-row
            data-launcher-dragging={dragging ? "" : undefined}
            {...drop}
            className={cn(
                "mx-3 flex min-h-0 min-w-0 flex-1 flex-col rounded-[12px] border bg-surface",
                dragging ? "border-dashed border-accent-700" : "border-edge-strong"
            )}
        >
            <div data-launcher-card-body className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
                {children}
            </div>
            {/* the line opens on the spring and closes on it; under reduced motion it is there at once */}
            <AnimatePresence initial={false}>
                {status != null ? (
                    <motion.div
                        key="status"
                        variants={springReveal}
                        initial={reduce ? false : "initial"}
                        animate="animate"
                        exit="exit"
                        className="shrink-0 overflow-hidden"
                    >
                        <StatusRow status={status} />
                    </motion.div>
                ) : null}
            </AnimatePresence>
            <div data-launcher-card-actions className="flex min-w-0 shrink-0 items-center gap-0.5 px-2 pb-2">
                {tools != null ? <div className="flex shrink-0 items-center gap-0.5">{tools}</div> : null}
                {/* the room between the tools and the buttons: the muted words sit at its right and are the first to
                    shrink, since this part's basis is nothing and the labels and buttons keep theirs */}
                <div className="flex min-w-0 flex-1 items-center justify-end">
                    {blocker ? (
                        <span
                            data-launcher-footer="line"
                            title={blocker}
                            className="min-w-0 truncate px-2.5 text-right text-[12px] text-muted"
                        >
                            {blocker}
                        </span>
                    ) : null}
                </div>
                {busy != null ? (
                    <span
                        role="status"
                        data-launcher-busy
                        title={busy.full}
                        className="flex shrink-0 items-center gap-1 whitespace-nowrap px-2 text-[12px] text-warning"
                    >
                        <TriangleAlert size={12} strokeWidth={1.9} aria-hidden className="shrink-0" />
                        {busy.short}
                    </span>
                ) : null}
                {/* the labels give way after the muted words: the account shrinks (launchermodelpicker.tsx), and what still
                    does not fit is clipped, so they never reach the button */}
                {picker != null ? (
                    <div className="flex min-w-0 shrink items-center overflow-hidden">{picker}</div>
                ) : null}
                <div className={cn("flex shrink-0 items-center", picker != null && "pl-1.5")}>{primary}</div>
            </div>
        </div>
    );
}

// How far a popover keeps from the window's edge and from its button, and the room under the button it would like before
// it flips above it
const POP_GAP = 4;
const POP_PAD = 8;
const POP_ROOM = 220;

// a second panel beside a popover's own, one at a time (the `+` menu's flag list)
interface BesidePanel {
    open: boolean;
    width: number;
    onClose: () => void;
    label: string;
    name: string;
    children: ReactNode;
}

interface CardPopoverProps {
    open: boolean;
    // what the popover hangs from: under it, or over it when the room below is short
    anchorRef: RefObject<HTMLElement>;
    // its width; never narrower than what it hangs from
    width: number;
    onClose: () => void;
    // where focus goes when Escape or Tab shuts it from inside (a checkbox in it had it), so the dialog keeps its keys
    restoreFocus?: () => void;
    label: string;
    // the scenarios' name for it: data-launcher-popover
    name: string;
    role?: "group" | "listbox" | "menu";
    beside?: BesidePanel;
    children: ReactNode;
}

const POP_PANEL = "overflow-y-auto rounded-[10px] border border-edge-mid frost p-1 shadow-popover";

// A list that hangs from one of the card's buttons or fields (the `+` menu, the accounts, the branches). The dialog clips
// what overflows it (ModalShell's overflow-hidden) and the card sits at its foot, so the list is portaled to the body, fixed under its anchor
// or over it when the room below is short, scrolling when the room is short on both sides (the model menu does the same,
// launchermodelpicker.tsx). It reveals from its anchor's corner (PopoverReveal). A press outside shuts it; ModalShell lets a
// popover portaled out of its panel take its own Escape. `beside` stands next to the panel, on the side with room and level
// with the edge that touches the anchor; the two share one box, so a press in either is inside, and Escape shuts it first.
export function CardPopover({
    open,
    anchorRef,
    width,
    onClose,
    restoreFocus,
    label,
    name,
    role = "group",
    beside,
    children,
}: CardPopoverProps) {
    const [at, setAt] = useState<{
        left: number;
        w: number;
        room: number;
        origin: string;
        top?: number;
        bottom?: number;
    } | null>(null);
    const box = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (!open) {
            return;
        }
        const r = anchorRef.current?.getBoundingClientRect();
        if (r == null) {
            return;
        }
        const w = Math.min(Math.max(width, r.width), window.innerWidth - 2 * POP_PAD);
        const left = Math.max(POP_PAD, Math.min(r.left, window.innerWidth - w - POP_PAD));
        const below = window.innerHeight - r.bottom - POP_GAP - POP_PAD;
        const above = r.top - POP_GAP - POP_PAD;
        setAt(
            below >= POP_ROOM || below >= above
                ? { left, w, room: Math.max(0, below), origin: "top left", top: r.bottom + POP_GAP }
                : {
                      left,
                      w,
                      room: Math.max(0, above),
                      origin: "bottom left",
                      bottom: window.innerHeight - r.top + POP_GAP,
                  }
        );
    }, [open, anchorRef, width]);
    useEffect(() => {
        if (!open) {
            return;
        }
        const onDown = (e: PointerEvent) => {
            const t = e.target as Node | null;
            if (t != null && (box.current?.contains(t) || anchorRef.current?.contains(t))) {
                return;
            }
            onClose();
        };
        document.addEventListener("pointerdown", onDown, true);
        return () => document.removeEventListener("pointerdown", onDown, true);
    }, [open, anchorRef, onClose]);
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        // from inside (a ticked box has focus): the dialog's own handler does not see a portaled target
        if (e.key === "Escape" || e.key === "Tab") {
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Escape" && beside?.open) {
                beside.onClose();
            } else {
                onClose();
            }
            restoreFocus?.();
        }
    };
    const fit: CSSProperties | undefined = at == null ? undefined : { maxHeight: at.room };
    const besideAt =
        at == null || beside == null
            ? null
            : besidePlace({ left: at.left, width: at.w }, beside.width, window.innerWidth);
    const up = at?.bottom != null;
    return createPortal(
        <div
            ref={box}
            onKeyDown={onKeyDown}
            className="fixed z-[80]"
            style={
                at == null ? { visibility: "hidden" } : { left: at.left, top: at.top, bottom: at.bottom, width: at.w }
            }
        >
            <PopoverReveal open={open} origin={at?.origin ?? "top left"} className={POP_PANEL} style={fit}>
                <div role={role} aria-label={label} data-launcher-popover={name}>
                    {children}
                </div>
            </PopoverReveal>
            {beside != null && at != null && besideAt != null ? (
                <PopoverReveal
                    open={open && beside.open}
                    origin={`${up ? "bottom" : "top"} ${besideAt.side === "right" ? "left" : "right"}`}
                    className={cn("absolute", up ? "bottom-0" : "top-0", POP_PANEL)}
                    style={{ ...fit, left: besideAt.left - at.left, width: besideAt.width }}
                >
                    <div role="group" aria-label={beside.label} data-launcher-popover={beside.name}>
                        {beside.children}
                    </div>
                </PopoverReveal>
            ) : null}
        </div>,
        document.body
    );
}

// The dialog's height rides the spring when what it shows changes shape (another kind is picked, the resume step opens or
// closes): the new content is laid out at once and the root takes its old height back, then springs to the new one. The
// card's own reveals (the branch row, the command strip, the status line) grow it a frame at a time already, so they are
// not a change of shape. Under reduced motion, and in a window that is hidden (pagehidden.ts), the height is the new one at
// once. `open` is when the root is drawn: the dialog is always mounted, its root is not.
export function useDialogHeight(ref: RefObject<HTMLElement>, shape: string, open: boolean) {
    const reduce = useReducedMotion();
    const seen = useRef<number | null>(null);
    const last = useRef(shape);
    const run = useRef<ReturnType<typeof animateStyle> | null>(null);
    useEffect(() => {
        const el = ref.current;
        if (!open || el == null) {
            return;
        }
        seen.current = el.getBoundingClientRect().height;
        const ro = new ResizeObserver(() => {
            // while a spring runs the element's height is the spring's, not what the content needs
            if (run.current == null) {
                seen.current = el.getBoundingClientRect().height;
            }
        });
        ro.observe(el);
        return () => {
            ro.disconnect();
            // the next opening starts from its own height, never a stale one from this one
            seen.current = null;
        };
    }, [ref, open]);
    useEffect(() => () => run.current?.stop(), []);
    useLayoutEffect(() => {
        if (last.current === shape) {
            return;
        }
        last.current = shape;
        const el = ref.current;
        if (!open || el == null) {
            return;
        }
        const start = run.current != null ? el.getBoundingClientRect().height : seen.current;
        run.current?.stop();
        run.current = null;
        el.style.removeProperty("height");
        el.style.removeProperty("flex");
        const end = el.getBoundingClientRect().height;
        if (reduce || start == null || Math.abs(start - end) < 2 || pageHidden()) {
            return;
        }
        el.style.setProperty("flex", "none");
        el.style.setProperty("height", `${start}px`);
        const playing = trackRun(animateStyle(el, "height", start, end, MOTION.spring));
        run.current = playing;
        // a spring stopped for a newer one must not clear the newer one's styles
        const rest = () => {
            if (run.current === playing) {
                run.current = null;
                el.style.removeProperty("height");
                el.style.removeProperty("flex");
            }
        };
        void playing.finished.then(rest, rest);
    }, [shape, open, reduce, ref]);
}
