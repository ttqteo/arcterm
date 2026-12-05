// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The parts pager (boardparts.ts) of the drawing in view, floating at the foot of the canvas. On the whole drawing it is
// ‹ N parts ›, which starts the reading; while a part is read it is Whole drawing, ‹, a dot per part, the part's name
// (a menu of every part), n/N, › and, in Edit, Delete. It stands centred in the stretch of the canvas's foot left clear
// (boardcover.ts pagerPlace): a chat window floating over the board's right side, or the bubble stack in its corner,
// pushes it left, as the view itself is centred beside the window, and Excalidraw's zoom controls in the lower left hold
// it off, or lift it over them when the stretch is too narrow. A press on it leaves focus on the canvas, whose ← → step
// the parts.

import { microFade, MOTION, popoverReveal } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Maximize2, Trash2 } from "lucide-react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { bubbleOpenAtom, bubbleSplitAtom } from "../agents/chatbubblestore";
import { pagerPlace, seenWidth, type CoverRect } from "./boardcover";
import { useMenu } from "./boardheader";
import { stepPart, type BoardPart } from "./boardparts";

// what can stand over the canvas's right side: the floating chat window and the bubble stack in its corner
const COVERS = ['[data-cell-look="window"]', "[data-chat-bubbles]"];

// an element's box as laid out, without the transform of an entrance still playing (the window scales in)
function layoutRect(el: HTMLElement): CoverRect {
    const parent = el.offsetParent as HTMLElement | null;
    if (parent == null) {
        return el.getBoundingClientRect();
    }
    const p = parent.getBoundingClientRect();
    const left = p.left + parent.clientLeft + el.offsetLeft;
    const top = p.top + parent.clientTop + el.offsetTop;
    return { left, top, right: left + el.offsetWidth, bottom: top + el.offsetHeight };
}

// Excalidraw's controls at the canvas's foot, on its left: zoom, and undo and redo in Edit
const FOOT_LEFT = ".layer-ui__wrapper__footer-left";

// the box the controls in `foot` take, the union of its children drawn (the row itself may stretch wider than them)
function footRect(foot: HTMLElement): CoverRect | null {
    let r: CoverRect | null = null;
    for (const c of Array.from(foot.children)) {
        const b = c.getBoundingClientRect();
        if (b.width === 0 || b.height === 0) {
            continue;
        }
        r =
            r == null
                ? { left: b.left, top: b.top, right: b.right, bottom: b.bottom }
                : {
                      left: Math.min(r.left, b.left),
                      top: Math.min(r.top, b.top),
                      right: Math.max(r.right, b.right),
                      bottom: Math.max(r.bottom, b.bottom),
                  };
    }
    return r;
}

// The canvas's foot as the pager sees it: its width, the stretch clear of covers (`from` right of the zoom controls,
// `to` left of a chat window or the bubble stack, in px from its left edge; any stretch counts, no MIN_SEEN_W, as the
// pager fits beside a window where a drawing would not) and `lift`, the bottom that clears the zoom controls. Measured
// again as the area or the controls resize, as a chat window opens, shuts or docks, and as `again` changes (the canvas
// draws its controls after it mounts).
interface Foot {
    width: number;
    from: number;
    to: number;
    lift: number;
}

function useFoot(area: RefObject<HTMLElement | null>, again: unknown): Foot | null {
    const open = useAtomValue(bubbleOpenAtom);
    const split = useAtomValue(bubbleSplitAtom);
    const [foot, setFoot] = useState<Foot | null>(null);
    useLayoutEffect(() => {
        const el = area.current;
        if (el == null) {
            return;
        }
        const controls = el.parentElement?.querySelector<HTMLElement>(FOOT_LEFT) ?? null;
        const measure = () => {
            const canvas = el.getBoundingClientRect();
            let to = canvas.width;
            for (const sel of COVERS) {
                const cover = document.querySelector<HTMLElement>(sel);
                if (cover != null) {
                    to = Math.min(to, seenWidth(canvas, layoutRect(cover), 0));
                }
            }
            const zoom = controls != null ? footRect(controls) : null;
            const onCanvas = zoom != null && zoom.right > canvas.left && zoom.left < canvas.left + canvas.width / 2;
            setFoot({
                width: canvas.width,
                from: onCanvas ? zoom.right - canvas.left : 0,
                to,
                lift: onCanvas ? canvas.bottom - zoom.top + 8 : 0,
            });
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        if (controls != null) {
            ro.observe(controls);
        }
        return () => ro.disconnect();
    }, [area, open, split, again]);
    return foot;
}

// an element's laid-out width, kept up to date
function useWidth(el: HTMLElement | null): number {
    const [w, setW] = useState(0);
    useLayoutEffect(() => {
        if (el == null) {
            return;
        }
        setW(el.offsetWidth);
        const ro = new ResizeObserver(() => setW(el.offsetWidth));
        ro.observe(el);
        return () => ro.disconnect();
    }, [el]);
    return w;
}

function PagerButton({
    label,
    attr,
    onClick,
    children,
    className,
}: {
    label: string;
    attr: string;
    onClick: () => void;
    children: ReactNode;
    className?: string;
}) {
    return (
        <button
            type="button"
            {...{ [attr]: "" }}
            aria-label={label}
            title={label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClick}
            className={cn(
                "flex h-[24px] min-w-[24px] flex-none cursor-pointer items-center justify-center rounded-[6px] text-secondary hover:bg-surface-hover hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                className
            )}
        >
            {children}
        </button>
    );
}

// the part being read, by name: a menu of every part opens above it
function PartMenu({
    parts,
    part,
    onPart,
}: {
    parts: readonly BoardPart[];
    part: number;
    onPart: (part: number) => void;
}) {
    const [open, setOpen, root] = useMenu();
    const reading = parts[part];
    return (
        <div
            ref={root}
            className="relative min-w-0"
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
                data-board-part-menu
                aria-haspopup="menu"
                aria-expanded={open}
                title={reading.label}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setOpen(!open)}
                className={cn(
                    "flex h-[24px] min-w-0 cursor-pointer items-center gap-1 rounded-[6px] px-1.5 text-primary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    open && "bg-surface-hover"
                )}
            >
                <span data-board-part-name className="max-w-[140px] truncate @[560px]:max-w-[220px]">
                    {reading.label}
                </span>
                <ChevronDown size={12} strokeWidth={2} aria-hidden className="flex-none text-muted" />
            </button>
            <MotionConfig reducedMotion="user">
                <AnimatePresence>
                    {open ? (
                        <motion.div
                            key="part-menu"
                            role="menu"
                            aria-label="Parts of this drawing"
                            variants={popoverReveal}
                            initial="initial"
                            animate="animate"
                            exit="exit"
                            style={{ transformOrigin: "bottom center" }}
                            className="absolute bottom-full left-1/2 z-30 mb-2 flex max-h-[320px] min-w-[220px] -translate-x-1/2 flex-col overflow-y-auto rounded-[8px] border border-edge-mid bg-surface-raised py-1 shadow-popover-sm"
                        >
                            {parts.map((p, i) => (
                                <button
                                    key={p.id}
                                    type="button"
                                    role="menuitem"
                                    data-board-part-pick={i}
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => {
                                        setOpen(false);
                                        onPart(i);
                                    }}
                                    className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-[12px] text-secondary hover:bg-surface-hover hover:text-primary"
                                >
                                    <span className="w-[18px] flex-none text-right tabular-nums text-muted">
                                        {i + 1}
                                    </span>
                                    <span className={cn("min-w-0 flex-1 truncate", i === part && "text-primary")}>
                                        {p.label}
                                    </span>
                                    {i === part ? (
                                        <Check size={12} strokeWidth={2} aria-hidden className="flex-none" />
                                    ) : null}
                                </button>
                            ))}
                        </motion.div>
                    ) : null}
                </AnimatePresence>
            </MotionConfig>
        </div>
    );
}

export function PartsPager({
    parts,
    part,
    onPart,
    onDeletePart,
}: {
    parts: readonly BoardPart[];
    part: number | null;
    onPart: (part: number | null) => void;
    // while a part is read in Edit: takes its shapes off the board (a part drawn by mistake); the toast holds an Undo.
    // Left out in view mode, where the pager only reads.
    onDeletePart?: (part: BoardPart) => void;
}) {
    const area = useRef<HTMLDivElement>(null);
    // the controls are drawn once the canvas is, which is when it first publishes parts; Edit widens them
    const foot = useFoot(area, `${parts.length > 0}:${onDeletePart != null}:${part != null}`);
    // a callback ref: the pill mounts and unmounts with the pager, and its width is measured each time
    const [pill, setPill] = useState<HTMLDivElement | null>(null);
    const pillW = useWidth(pill);
    const place = foot != null ? pagerPlace(foot.width, foot.from, foot.to, pillW) : null;
    const reading = part != null ? parts[part] : undefined;
    const shown = reading != null || parts.length >= 2;
    return (
        // the canvas area's foot, a layer that takes no press: only the pill does. A @container: on a narrow canvas the
        // dots go and the name is shorter
        <div ref={area} className="@container pointer-events-none absolute inset-0">
            <MotionConfig reducedMotion="user">
                <AnimatePresence initial={false}>
                    {shown && foot != null ? (
                        // centred on the canvas in sight; it slides when a chat window opens or shuts beside it
                        <motion.div
                            key="pager"
                            ref={setPill}
                            data-board-pager
                            variants={microFade}
                            initial="initial"
                            animate="animate"
                            exit="exit"
                            style={{ left: place?.centre, bottom: place?.lift && foot != null ? foot.lift : 16 }}
                            className="pointer-events-auto absolute z-10 -translate-x-1/2 transition-[left,bottom] duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                        >
                            {/* the pill's width rides the spring as the whole drawing's count trades for a part's row */}
                            <motion.div
                                data-board-pager-pill
                                layout
                                transition={{ layout: MOTION.spring }}
                                style={{ borderRadius: 10 }}
                                className="relative flex items-center overflow-hidden whitespace-nowrap border border-edge-mid bg-surface-raised p-1 text-[12px] text-secondary shadow-popover-sm"
                            >
                                <AnimatePresence mode="popLayout" initial={false}>
                                    <motion.div
                                        key={reading != null ? "part" : "whole"}
                                        layout="position"
                                        variants={microFade}
                                        initial="initial"
                                        animate="animate"
                                        exit="exit"
                                        className="flex items-center gap-0.5"
                                    >
                                        {reading != null && part != null ? (
                                            <>
                                                {onDeletePart != null ? (
                                                    <PagerButton
                                                        label="Delete this part (Undo on its toast)"
                                                        attr="data-board-part-delete"
                                                        onClick={() => onDeletePart(reading)}
                                                    >
                                                        <Trash2 size={13} strokeWidth={2} aria-hidden />
                                                    </PagerButton>
                                                ) : null}
                                                <PagerButton
                                                    label="Whole drawing (Esc)"
                                                    attr="data-board-part-whole"
                                                    onClick={() => onPart(null)}
                                                >
                                                    <Maximize2 size={13} strokeWidth={2} aria-hidden />
                                                    <span className="sr-only">Whole drawing</span>
                                                </PagerButton>
                                                <span aria-hidden className="mx-0.5 h-3.5 w-px flex-none bg-edge-mid" />
                                                <PagerButton
                                                    label="Previous part (←)"
                                                    attr="data-board-part-prev"
                                                    onClick={() => onPart(stepPart(parts.length, part, -1))}
                                                >
                                                    <ChevronLeft size={14} strokeWidth={2} aria-hidden />
                                                </PagerButton>
                                                <span
                                                    data-board-part-dots
                                                    className="hidden flex-none items-center @[560px]:flex"
                                                >
                                                    {parts.map((p, i) => (
                                                        <button
                                                            key={p.id}
                                                            type="button"
                                                            aria-label={`Part ${i + 1}: ${p.label}`}
                                                            title={p.label}
                                                            aria-current={i === part ? "true" : undefined}
                                                            onMouseDown={(e) => e.preventDefault()}
                                                            onClick={() => onPart(i)}
                                                            className="group flex h-[24px] w-[10px] cursor-pointer items-center justify-center focus-visible:outline-none"
                                                        >
                                                            <span
                                                                className={cn(
                                                                    "h-[5px] w-[5px] rounded-full transition-colors duration-150 motion-reduce:transition-none",
                                                                    i === part
                                                                        ? "bg-accent"
                                                                        : "bg-edge-strong group-hover:bg-ink-mid"
                                                                )}
                                                            />
                                                        </button>
                                                    ))}
                                                </span>
                                                <PartMenu parts={parts} part={part} onPart={onPart} />
                                                <span
                                                    data-board-part-index
                                                    className="flex-none px-1 tabular-nums text-muted"
                                                >
                                                    {part + 1}/{parts.length}
                                                </span>
                                                <PagerButton
                                                    label="Next part (→)"
                                                    attr="data-board-part-next"
                                                    onClick={() => onPart(stepPart(parts.length, part, 1))}
                                                >
                                                    <ChevronRight size={14} strokeWidth={2} aria-hidden />
                                                </PagerButton>
                                            </>
                                        ) : (
                                            <>
                                                <PagerButton
                                                    label="Last part (←)"
                                                    attr="data-board-parts-prev"
                                                    onClick={() => onPart(stepPart(parts.length, part, -1))}
                                                >
                                                    <ChevronLeft size={14} strokeWidth={2} aria-hidden />
                                                </PagerButton>
                                                <PagerButton
                                                    label="Read the drawing part by part (→)"
                                                    attr="data-board-parts-count"
                                                    onClick={() => onPart(0)}
                                                    className="px-1.5 tabular-nums"
                                                >
                                                    {parts.length} parts
                                                </PagerButton>
                                                <PagerButton
                                                    label="First part (→)"
                                                    attr="data-board-parts-next"
                                                    onClick={() => onPart(stepPart(parts.length, part, 1))}
                                                >
                                                    <ChevronRight size={14} strokeWidth={2} aria-hidden />
                                                </PagerButton>
                                            </>
                                        )}
                                    </motion.div>
                                </AnimatePresence>
                            </motion.div>
                        </motion.div>
                    ) : null}
                </AnimatePresence>
            </MotionConfig>
        </div>
    );
}
