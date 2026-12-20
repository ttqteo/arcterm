// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A Needs you card's head and its buttons, shared by the dashboard's two forms (sidecardashboard.tsx): what kind of thing
// waits, in words, with its age, then what can be done about it from here (needButtons: Accept, Approve, Retry, Work on,
// an ask's options, Open). The head takes its size from the row it stands in (the dashboard sets the font size there); the
// buttons are the board's own: 44 px tall at the full form's 18 px type, small ones in the small form. It runs on the slim
// page: the types, the pure models and React.

import { cn } from "@/util/util";
import type { MouseEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import { needAge, needButtons, needHow } from "./sidecarpagemodel";
import type { SidecarAct, SidecarNeed } from "./sidecartypes";

// a press on a button is the button's: the card under it selects on a click and opens on a double click, and the
// dashboard hears Enter and 1-9 on the window
const own = (e: MouseEvent | ReactKeyboardEvent) => e.stopPropagation();

/** The card's first line: its kind in words in the card's tone, the source, and how long it has waited (or how late). */
export function NeedHead(props: { need: SidecarNeed; age: string }) {
    const { need } = props;
    const failed = need.failed === true;
    return (
        <div className="flex items-baseline gap-[0.5em]">
            <span data-need-label className={cn("shrink-0 font-semibold", failed ? "text-error" : "text-warning")}>
                {need.label ?? (failed ? "Failed" : "Waiting")}
            </span>
            <span className="shrink-0 text-muted">·</span>
            <span className="min-w-0 flex-1 truncate text-foreground" title={need.who}>
                {need.who}
            </span>
            <span
                className={cn(
                    "shrink-0 whitespace-nowrap tabular-nums",
                    need.late === true ? "text-warning" : "text-muted"
                )}
            >
                {needAge(need, props.age)}
            </span>
        </div>
    );
}

// the full form's button: 44 px tall on 18 px type, 20 px across (em of its own size); the small form's is the board's
// 12.5 px with 3 px and 9 px of padding
const BUTTON_SIZE = {
    full: "min-h-[2.4444em] px-[1.1111em] text-[1.125em]",
    small: "px-[9px] py-[3px] text-[12.5px]",
} as const;

/**
 * The card's buttons, then the note an act left when it did not settle the card. A card with none (a sent ask) says how
 * it stands instead (needHow).
 */
export function NeedButtons(props: { need: SidecarNeed; send: (act: SidecarAct) => void; small?: boolean }) {
    const { need, send } = props;
    const form = props.small === true ? "small" : "full";
    const buttons = needButtons(need);
    return (
        <>
            {buttons.length === 0 ? (
                <span className={cn("text-muted", form === "small" ? "text-[12px]" : "text-[0.9375em]")}>
                    {needHow(need)}
                </span>
            ) : (
                <div data-need-buttons className={cn("flex flex-wrap", form === "small" ? "gap-1.5" : "gap-[0.625em]")}>
                    {buttons.map((b) => (
                        <button
                            key={b.key}
                            type="button"
                            data-need-act={b.key}
                            title={b.label}
                            onClick={(e) => {
                                own(e);
                                send(b.act);
                            }}
                            onDoubleClick={own}
                            onKeyDown={own}
                            className={cn(
                                "flex max-w-full items-center rounded-[4px] font-medium",
                                BUTTON_SIZE[form],
                                b.strong
                                    ? "bg-accent text-background hover:opacity-90"
                                    : "border border-border text-foreground hover:border-accent hover:text-accent"
                            )}
                        >
                            <span className="min-w-0 truncate">{b.label}</span>
                        </button>
                    ))}
                </div>
            )}
            {need.note != null && (
                <span
                    data-need-note
                    className={cn("truncate text-error", form === "small" ? "text-[11px]" : "text-[0.875em]")}
                    title={need.note}
                >
                    {need.note}
                </span>
            )}
        </>
    );
}
