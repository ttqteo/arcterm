// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A Board chip of the brainstorm question card (chatbrainstormcard.tsx) with a peek: resting the pointer on it (or
// tabbing to it) shows the board small above it, so the options can be told apart without opening each one. The card
// itself keeps no thumbnails (brainstormbandview.tsx's reason: they would cost RAM in every cell): the peek's frame is
// mounted only while the peek shows, and goes the moment the pointer leaves, so a card at rest loads no board at all.
// A click still opens the board large over Chat (openChatBoard). A board that cannot be served yet (no design folder or
// canvas) shows no peek, and its click opens the Brainstorm tab as before.

import { tooltipReveal } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import {
    autoUpdate,
    flip,
    FloatingPortal,
    offset,
    shift,
    useDismiss,
    useFloating,
    useFocus,
    useHover,
    useInteractions,
} from "@floating-ui/react";
import { useAtomValue } from "jotai";
import { PanelsTopLeft } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import type { AgentVM } from "./agentsviewmodel";
import { openChatBoard } from "./brainstormbandview";
import { brainstormAtom } from "./brainstormstore";
import { boardUrl } from "./canvasmodel";
import { boardChipLabel, boardPeekBox } from "./chatbrainstorm";
import { FOCUS_RING, SMALL_BTN } from "./chatbrainstormparts";

// long enough that a pointer crossing the card on its way elsewhere loads nothing
const PEEK_OPEN_DELAY_MS = 350;

export function BoardChip({
    agent,
    name,
    label,
    title,
    iconOnlyNarrow,
}: {
    agent: AgentVM;
    name: string;
    label: string;
    title?: string;
    iconOnlyNarrow?: boolean;
}) {
    const s = useAtomValue(brainstormAtom(agent.id));
    const canvas = s?.file?.canvas;
    const src = s?.base != null && canvas != null ? boardUrl(s.base, canvas, name) : null;
    const [open, setOpen] = useState(false);
    const { refs, floatingStyles, context, placement } = useFloating({
        open: open && src != null,
        onOpenChange: setOpen,
        placement: "top-end",
        middleware: [offset(8), flip({ padding: 12 }), shift({ padding: 12 })],
        whileElementsMounted: autoUpdate,
    });
    const { getReferenceProps, getFloatingProps } = useInteractions([
        useHover(context, { enabled: src != null, delay: { open: PEEK_OPEN_DELAY_MS, close: 0 } }),
        useFocus(context, { enabled: src != null }),
        useDismiss(context),
    ]);
    const board = s?.boards.find((b) => b.name === name);
    const box = boardPeekBox(board?.w ?? 0, board?.h ?? 0);
    const tip = title ?? `Look at ${name}`;
    return (
        <>
            <button
                ref={refs.setReference}
                type="button"
                data-chat-bscard-board={name}
                aria-label={tip}
                // the peek is the hint where there is one: a native tip would sit on top of it
                title={src == null ? tip : undefined}
                {...getReferenceProps({
                    onClick: () => {
                        setOpen(false);
                        openChatBoard(agent.id, name);
                    },
                })}
                className={cn(SMALL_BTN, FOCUS_RING, "text-accent-soft")}
            >
                <PanelsTopLeft size={13} strokeWidth={2} aria-hidden />
                {/* an option row's chip keeps only its icon under 440px, so the option's text keeps the room */}
                <span className={iconOnlyNarrow ? "hidden @[440px]:inline" : undefined}>{label}</span>
            </button>
            {context.open && src != null ? (
                <FloatingPortal>
                    <div
                        ref={refs.setFloating}
                        style={floatingStyles}
                        className="pointer-events-none z-50"
                        {...getFloatingProps()}
                    >
                        <motion.div
                            data-chat-bscard-peek={name}
                            variants={tooltipReveal}
                            initial="initial"
                            animate="animate"
                            style={{ transformOrigin: placement.startsWith("top") ? "bottom right" : "top right" }}
                            className="flex flex-col gap-[6px] rounded-[10px] border border-edge-strong bg-surface-raised p-[6px] shadow-popover-md"
                        >
                            <div
                                className="relative overflow-hidden rounded-[6px] border border-edge-mid bg-background"
                                style={{ width: box.width, height: box.height }}
                            >
                                <iframe
                                    src={src}
                                    title={name}
                                    tabIndex={-1}
                                    sandbox="allow-scripts allow-same-origin"
                                    className="absolute left-0 top-0 border-0"
                                    style={{
                                        width: box.width / box.scale,
                                        height: box.height / box.scale,
                                        transform: `scale(${box.scale})`,
                                        transformOrigin: "0 0",
                                    }}
                                />
                            </div>
                            <div className="flex items-baseline gap-[8px] px-[2px] text-[11.5px]">
                                <span className="min-w-0 truncate font-medium text-primary">
                                    {boardChipLabel(name)}
                                </span>
                                <span className="ml-auto flex-none text-muted">Click to open large</span>
                            </div>
                        </motion.div>
                    </div>
                </FloatingPortal>
            ) : null}
        </>
    );
}
