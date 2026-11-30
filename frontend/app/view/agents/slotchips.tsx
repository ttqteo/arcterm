// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The A/B/C chips Arc draws over a clickable prototype's variant slots (docs/superpowers/specs/2026-11-27-prototype-
// feedback-design.md): one segmented chip per slot, just above the slot's top-right corner, like swapping a component instance in
// Figma. The board reports where each slot is (protomodel.ts ProtoReport); a click on a letter only says which one was
// picked, and the letter that stays pressed is the one the board reports showing next (shownLetter), never the click.
// ‹ and › at the chip's ends pick the letter before or after the one shown (steppedLetter), and stand dim at the first
// and the last. Drawn inside a BoardFrameView's frame, in the board's page px times the frame's scale.

import { cn } from "@/util/util";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Fragment, useState } from "react";
import { HIDE_WHILE_CAPTURING, shownLetter, steppedLetter, type ProtoReport, type ProtoSlot } from "./protomodel";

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
            title={to == null ? label : `${label}: ${to}`}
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

// the chip sits just above its slot, its bottom this far over the slot's top edge, in from the slot's right edge: half in
// the slot (board D) it hid the slot's own top-right corner, where a card keeps its actions
const CHIP_GAP = 4;
const CHIP_INSET = 12;
// the chip's height (a 1px border, 2px padding, a 12px letter at 1.4 with 2px padding), to tell whether it fits above
const CHIP_H = 27;
// a slot too near the page's top for the chip above it, where the frame's overflow would clip it, gets it this far down
// inside the frame instead, over the slot's top
const CHIP_MIN_TOP = 2;

export function SlotChips({
    report,
    scale,
    onPick,
}: {
    report: ProtoReport;
    // the frame's scale: the board's page px times this are the frame's px
    scale: number;
    onPick: (slotId: string, letter: string) => void;
}) {
    // the slot whose chip the pointer or the keyboard is on, whose region is outlined
    const [on, setOn] = useState<string | null>(null);
    return (
        <>
            {report.slots.map((slot) => {
                const { x, y, w, h } = slot.rect;
                const shown = shownLetter(slot);
                const hot = on === slot.id;
                const above = y * scale - CHIP_GAP >= CHIP_H + CHIP_MIN_TOP;
                return (
                    <Fragment key={slot.id}>
                        {hot ? (
                            <div
                                data-slot-outline={slot.id}
                                className={cn(
                                    "pointer-events-none absolute z-20 rounded-[8px] border-[1.5px] border-dashed border-accent",
                                    HIDE_WHILE_CAPTURING
                                )}
                                style={{ left: x * scale, top: y * scale, width: w * scale, height: h * scale }}
                            />
                        ) : null}
                        <div
                            role="group"
                            aria-label={`Variant of ${slot.label}`}
                            data-slot-chip={slot.id}
                            data-slot-shown={shown}
                            // a press on a chip is never the start of a mark, and does not move focus off the surface's keys
                            onPointerDown={(e) => e.stopPropagation()}
                            onMouseDown={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                            }}
                            onClick={(e) => e.stopPropagation()}
                            onPointerEnter={() => setOn(slot.id)}
                            onPointerLeave={() => setOn((cur) => (cur === slot.id ? null : cur))}
                            onFocus={() => setOn(slot.id)}
                            onBlur={() => setOn((cur) => (cur === slot.id ? null : cur))}
                            className={cn(
                                "absolute z-20 flex -translate-x-full cursor-default select-none gap-[2px] rounded-[6px] border border-accent bg-surface-raised p-[2px] shadow-popover-sm",
                                above && "-translate-y-full",
                                HIDE_WHILE_CAPTURING
                            )}
                            style={{
                                left: (x + w) * scale - CHIP_INSET,
                                top: above ? y * scale - CHIP_GAP : CHIP_MIN_TOP,
                            }}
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
                    </Fragment>
                );
            })}
        </>
    );
}
