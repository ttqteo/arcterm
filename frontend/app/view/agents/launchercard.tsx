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
// the button (`blocker`) shrink first, then the model label (`picker`): the buttons, Back and Launch keep their size.

import { springReveal } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import { TriangleAlert } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
import type { StatusLine } from "./launcher";
import type { PromptBox } from "./promptbox";

interface LauncherCardProps {
    // the text, or what stands in its place
    children: ReactNode;
    // the one thing the launch has to say (statusLine); null draws no line
    status: StatusLine | null;
    // left of the button row: the agent's icons (attach, flags, worktree, command), Orchestrate's goal/plan switch
    tools?: ReactNode;
    // the muted words beside the button: what blocks the start, or what the launch will do
    blocker?: string;
    // the model label, agents only
    picker?: ReactNode;
    // the resume step's Back
    back?: ReactNode;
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
    children,
    status,
    tools,
    blocker,
    picker,
    back,
    primary,
    drop,
    dragging,
}: LauncherCardProps) {
    const reduce = useReducedMotion();
    return (
        <div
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
                    shrink, since this part's basis is nothing and the label and buttons keep theirs */}
                <div className="flex min-w-0 flex-1 justify-end">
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
                {back != null ? <div className="flex shrink-0 items-center pr-1">{back}</div> : null}
                {/* the label gives way after the muted words: it shrinks, and clips what it cannot fit, so it never
                    reaches the button */}
                {picker != null ? (
                    <div className="flex min-w-0 shrink items-center overflow-hidden [&>*]:min-w-0">{picker}</div>
                ) : null}
                <div className={cn("flex shrink-0 items-center", picker != null && "pl-1.5")}>{primary}</div>
            </div>
        </div>
    );
}
