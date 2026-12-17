// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The view switch of the agent header and of a split cell's bar: icon buttons for what can stand in the terminal's
// place, Chat and Terminal always, Brainstorm, Canvas and Review when the agent has them. Each keeps its dot, its tooltip
// and its name (the `aria-label`, since there are no words). The selected one is on a grey fill that slides to the one
// picked (indicatorSlide; reduced motion snaps it). One component, so the header (agentheader.tsx) and ChatSwitch
// (chatswitch.tsx) cannot drift apart.

import { indicatorSlide, MOTION } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import { FileCheck, LayoutGrid, Lightbulb, MessageSquare, SquareTerminal, type LucideIcon } from "lucide-react";
import { motion, MotionConfig } from "motion/react";
import { useId, useRef } from "react";
import type { CellView } from "./chatmode";

const ICONS: Record<CellView, LucideIcon> = {
    chat: MessageSquare,
    terminal: SquareTerminal,
    brainstorm: Lightbulb,
    canvas: LayoutGrid,
    review: FileCheck,
};

// each view's name: the button's accessible name, with the icon as its only face
export const VIEW_NAME: Record<CellView, string> = {
    chat: "Chat",
    terminal: "Terminal",
    brainstorm: "Brainstorm",
    canvas: "Canvas",
    review: "Review",
};

// The small dot on a button's corner: "asking" is the amber of a question, "accent" a board or canvas that is new. `label`
// is its accessible name; `attr` an attribute a scenario finds it by.
export type ViewDot = { tone: "asking" | "accent"; label: string; attr?: `data-${string}` };

export type ViewOption = {
    key: CellView;
    title: string;
    // drawn dimmed, taking no press (its `title` says why)
    disabled?: boolean;
    dot?: ViewDot | null;
    // extra data attributes on the option's button, for a caller that has to find it
    dataAttrs?: Record<`data-${string}`, string>;
};

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function ViewSwitch({
    options,
    value,
    onChange,
    ariaLabel,
    dimmed,
    groupAttrs,
}: {
    options: ViewOption[];
    // null: none is chosen and none is filled (the agent's pair conversation stands in the place of its view)
    value: CellView | null;
    onChange: (v: CellView) => void;
    ariaLabel: string;
    // the whole switch drawn dimmed (a sleeping cell's Chat | Terminal)
    dimmed?: boolean;
    groupAttrs?: Record<`data-${string}`, string | undefined>;
}) {
    // unique per switch, so two cells' switches never share a fill
    const fillId = useId();
    // with no option chosen (null), the fill stays under the last one and fades out, and fades back in where it was,
    // instead of vanishing in one frame
    const lastValue = useRef(value);
    if (value != null) {
        lastValue.current = value;
    }
    const filled = value ?? lastValue.current;
    return (
        <div
            role="group"
            aria-label={ariaLabel}
            {...groupAttrs}
            // a bar can be a drag handle (a split cell's): a press on the switch is a click, never the start of a drag
            draggable={false}
            onDragStart={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
            className={cn("flex flex-none cursor-default gap-[2px]", dimmed && "opacity-40")}
        >
            <MotionConfig reducedMotion="user">
                {options.map((o) => {
                    const Icon = ICONS[o.key];
                    const on = value === o.key;
                    return (
                        <button
                            key={o.key}
                            type="button"
                            data-view-option={o.key}
                            aria-pressed={on}
                            aria-label={VIEW_NAME[o.key]}
                            title={o.title}
                            disabled={o.disabled}
                            onClick={() => onChange(o.key)}
                            {...o.dataAttrs}
                            className={cn(
                                "relative flex h-[26px] w-[26px] flex-none items-center justify-center rounded-[6px] border-0 bg-transparent p-0",
                                FOCUS_RING,
                                o.disabled || dimmed ? "cursor-default" : "cursor-pointer",
                                // a disabled option is drawn dimmed; in a dimmed switch the group's opacity is the only one,
                                // so a disabled option there is not dimmed a second time
                                o.disabled && !dimmed && "disabled:opacity-40",
                                on ? "text-primary" : cn("text-muted", !o.disabled && !dimmed && "hover:text-primary"),
                                !on && !o.disabled && !dimmed && "hover:bg-surface-hover"
                            )}
                        >
                            {filled === o.key ? (
                                <motion.span
                                    layoutId={fillId}
                                    data-slide-fill
                                    aria-hidden
                                    initial={false}
                                    animate={{ opacity: value == null ? 0 : 1 }}
                                    transition={{
                                        ...indicatorSlide,
                                        opacity: { duration: MOTION.durMicro, ease: MOTION.easeFluid },
                                    }}
                                    className="absolute inset-0 rounded-[inherit] bg-surface-hover"
                                />
                            ) : null}
                            <Icon size={15} strokeWidth={1.8} aria-hidden className="relative" />
                            {o.dot != null ? (
                                <span
                                    role="img"
                                    aria-label={o.dot.label}
                                    {...(o.dot.attr != null ? { [o.dot.attr]: "" } : {})}
                                    className={cn(
                                        "absolute right-[3px] top-[3px] h-[6px] w-[6px] rounded-full",
                                        o.dot.tone === "asking" ? "bg-warning" : "bg-accent"
                                    )}
                                />
                            ) : null}
                        </button>
                    );
                })}
            </MotionConfig>
        </div>
    );
}
