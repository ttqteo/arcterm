// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The A/B/C chips Arc draws over a clickable prototype's variant slots (docs/superpowers/specs/2026-11-27-prototype-
// feedback-design.md): one segmented chip per slot, just above the slot's top-right corner, like swapping a component
// instance in Figma; a slot at the page's top has its chip in the label row over the frame instead (chipSpot). The board
// reports where each slot is (protomodel.ts ProtoReport); a click on a letter only says which one was picked, and the
// letter that stays pressed is the one the board reports showing next (shownLetter), never the click. ‹ and › at the
// chip's ends pick the letter before or after the one shown (steppedLetter), and stand dim at the first and the last;
// ← and → do the same for the active slot, which Tab moves from slot to slot: its region is outlined solid and its chip
// ringed, and the other chips step back to a plain border (BoardFrameView, protomodel.ts chipKey).
// Drawn by a BoardFrameView, in the board's page px times the frame's scale.

import { cn } from "@/util/util";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Fragment } from "react";
import {
    chipLeft,
    chipSpot,
    HIDE_WHILE_CAPTURING,
    shownLetter,
    steppedLetter,
    type ProtoReport,
    type ProtoSlot,
} from "./protomodel";

// ‹ or › on a slot's chip: the letter before or after the one the board shows, disabled past the first or the last
function StepLetter({
    slot,
    delta,
    onPick,
}: {
    slot: ProtoSlot;
    delta: -1 | 1;
    onPick: (slotId: string, letter: string) => void;
}) {
    const to = steppedLetter(slot, delta);
    const prev = delta < 0;
    const label = `${prev ? "Previous" : "Next"} variant of ${slot.label}`;
    return (
        <button
            type="button"
            data-slot-step={prev ? "prev" : "next"}
            aria-label={label}
            title={`${to == null ? label : `${label}: ${to}`} (${prev ? "←" : "→"}; Tab picks the slot)`}
            disabled={to == null}
            onClick={() => to != null && onPick(slot.id, to)}
            className="flex cursor-pointer items-center rounded-[4px] border-0 bg-transparent px-[3px] text-secondary outline-none hover:bg-surface-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:text-ink-faint disabled:hover:bg-transparent"
        >
            {prev ? (
                <ChevronLeft size={13} strokeWidth={2} aria-hidden />
            ) : (
                <ChevronRight size={13} strokeWidth={2} aria-hidden />
            )}
        </button>
    );
}

// One layer of a frame's chips. "frame" is drawn inside the board's frame: the outline of the active slot (solid) and of
// the slot whose chip the pointer or the keyboard is on (dashed), and the chips that sit above their slot (chipSpot). "label" is drawn beside the frame, in its
// parent's px with the frame's corner at (left, top): the chips of slots at the page's top, centred on the label row
// over the frame, where they cover none of the board and are never in its picture. The two layers share `hot` and
// `active`, so a label-row chip still outlines its slot.
export function SlotChips({
    report,
    scale,
    labelRight,
    layer,
    origin,
    owner,
    hot,
    active,
    onHot,
    onPick,
}: {
    report: ProtoReport;
    // the frame's scale: the board's page px times this are the frame's px
    scale: number;
    // a label-row chip's right edge stays left of this, in the frame's px (the room the Copy button keeps)
    labelRight: number;
    layer: "frame" | "label";
    // the frame's corner in the label layer's px
    origin?: { left: number; top: number };
    // the frame's id, on every chip, so the frame tells a press on its own chips from one elsewhere
    owner: string;
    hot: string | null;
    // the slot the keys drive
    active: string | null;
    onHot: (update: (cur: string | null) => string | null) => void;
    onPick: (slotId: string, letter: string) => void;
}) {
    const ox = origin?.left ?? 0;
    const oy = origin?.top ?? 0;
    return (
        <>
            {report.slots.map((slot) => {
                const { x, y, w, h } = slot.rect;
                const shown = shownLetter(slot);
                const spot = chipSpot(slot.rect, scale, labelRight);
                const drawn = layer === "frame" ? spot.place === "above" : spot.place === "label";
                const on = active === slot.id;
                return (
                    <Fragment key={slot.id}>
                        {layer === "frame" && (on || hot === slot.id) ? (
                            <div
                                data-slot-outline={slot.id}
                                data-slot-active={on ? "" : undefined}
                                className={cn(
                                    "pointer-events-none absolute z-20 rounded-[8px] border-accent",
                                    on ? "border-2" : "border-[1.5px] border-dashed",
                                    HIDE_WHILE_CAPTURING
                                )}
                                style={{ left: x * scale, top: y * scale, width: w * scale, height: h * scale }}
                            />
                        ) : null}
                        {drawn ? (
                            <div
                                role="group"
                                aria-label={`Variant of ${slot.label}`}
                                data-slot-chip={slot.id}
                                data-slot-shown={shown}
                                data-slot-place={spot.place}
                                data-slot-owner={owner}
                                data-slot-active={on ? "" : undefined}
                                // a press on a chip is never the start of a mark, and does not move focus off the surface's keys
                                onPointerDown={(e) => e.stopPropagation()}
                                onMouseDown={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                }}
                                onClick={(e) => e.stopPropagation()}
                                onPointerEnter={() => onHot(() => slot.id)}
                                onPointerLeave={() => onHot((cur) => (cur === slot.id ? null : cur))}
                                onFocus={() => onHot(() => slot.id)}
                                onBlur={() => onHot((cur) => (cur === slot.id ? null : cur))}
                                className={cn(
                                    "absolute z-20 flex -translate-x-full cursor-default select-none gap-[2px] rounded-[6px] border bg-surface-raised p-[2px] shadow-popover-sm",
                                    spot.place === "above" ? "-translate-y-full" : "-translate-y-1/2",
                                    // the active slot's chip is ringed; while one is active the others step back
                                    on
                                        ? "border-accent ring-2 ring-accent"
                                        : active != null
                                          ? "border-edge-mid"
                                          : "border-accent",
                                    HIDE_WHILE_CAPTURING
                                )}
                                style={
                                    spot.place === "above"
                                        ? { left: spot.right, top: spot.bottom }
                                        : { left: ox + spot.right, top: oy - LABEL_ROW_MID }
                                }
                            >
                                <StepLetter slot={slot} delta={-1} onPick={onPick} />
                                {slot.letters.map((letter) => (
                                    <button
                                        key={letter}
                                        type="button"
                                        data-slot-letter={letter}
                                        aria-pressed={letter === shown}
                                        title={`${slot.label}: ${letter}`}
                                        onClick={() => onPick(slot.id, letter)}
                                        className={cn(
                                            "min-w-[24px] cursor-pointer rounded-[4px] border-0 px-[9px] py-[2px] text-[12px] font-semibold leading-[1.4] outline-none focus-visible:ring-2 focus-visible:ring-accent",
                                            letter === shown
                                                ? "bg-accent text-background"
                                                : "bg-transparent text-secondary hover:bg-surface-hover hover:text-primary"
                                        )}
                                    >
                                        {letter}
                                    </button>
                                ))}
                                <StepLetter slot={slot} delta={1} onPick={onPick} />
                            </div>
                        ) : null}
                    </Fragment>
                );
            })}
        </>
    );
}

// the label row's middle, this far over the frame's top (the label sits LABEL_OFFSET = 22 over it, an 11px line)
const LABEL_ROW_MID = 14;

// Where the board's label must stop so it runs under no label-row chip, in the frame's px: the left of the leftmost
// one, less a gap; undefined when the report puts no chip in the label row
export function labelStop(report: ProtoReport | null, scale: number, labelRight: number): number | undefined {
    let stop: number | undefined;
    for (const slot of report?.slots ?? []) {
        const spot = chipSpot(slot.rect, scale, labelRight);
        if (spot.place === "label") {
            const left = chipLeft(spot.right, slot.letters.length) - 8;
            stop = stop == null ? left : Math.min(stop, left);
        }
    }
    return stop;
}
