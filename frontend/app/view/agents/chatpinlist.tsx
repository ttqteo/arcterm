// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The messages you pinned in this conversation, at the right of the pinned prompt's band (pinnedpromptbar.tsx `aside`): a
// pin and how many there are, which opens the list of them under the band, in the order the messages were sent. A row goes
// to its message; its × takes the pin out. The band is given it only while something is pinned.

import { springPop } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import {
    autoUpdate,
    flip,
    FloatingPortal,
    size as floatingSize,
    offset,
    shift,
    useDismiss,
    useFloating,
    useInteractions,
} from "@floating-ui/react";
import { Pin, X } from "lucide-react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { ChatPin } from "./chatpins";
import { promptMenuWidth, stepPromptMenu } from "./pinnedprompt";

// the list's height cap, the list of prompts' (pinnedpromptbar.tsx)
const LIST_MAX_H = 380;
const WHO = { you: "You", agent: "Claude" } as const;

export function ChatPinList({
    pins,
    onPick,
    onUnpin,
    className,
}: {
    pins: readonly ChatPin[];
    onPick: (uuid: string) => void;
    onUnpin: (uuid: string) => void;
    className?: string;
}) {
    const [open, setOpen] = useState(false);
    // the floating box is mounted from the opening until the exit has played, as the list of prompts is: mounted all the
    // time, autoUpdate would place it again at every frame of a scroll
    const [up, setUp] = useState(false);
    if (open && !up) {
        setUp(true);
    }
    const chipRef = useRef<HTMLButtonElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const { refs, floatingStyles, context } = useFloating({
        open,
        onOpenChange: setOpen,
        placement: "bottom-end",
        strategy: "fixed",
        middleware: [
            offset(6),
            flip({ padding: 8 }),
            shift({ padding: 8 }),
            floatingSize({
                padding: 8,
                apply({ availableHeight, rects, elements }) {
                    elements.floating.style.setProperty(
                        "--pin-list-max-h",
                        `${Math.min(LIST_MAX_H, availableHeight)}px`
                    );
                    elements.floating.style.setProperty("--pin-list-w", `${promptMenuWidth(rects.reference.width)}px`);
                },
            }),
        ],
        whileElementsMounted: autoUpdate,
    });
    const { getFloatingProps } = useInteractions([useDismiss(context)]);
    // the newest pinned message has the focus as the list opens, so the keys start there and Escape is the list's
    useEffect(() => {
        if (!open) {
            return;
        }
        const frame = requestAnimationFrame(() =>
            [...(listRef.current?.querySelectorAll<HTMLButtonElement>("[data-pin-item]") ?? [])]
                .at(-1)
                ?.focus({ preventScroll: false })
        );
        return () => cancelAnimationFrame(frame);
    }, [open]);
    // the list hangs under the whole band's card, its right edge on the card's, as the list of prompts does
    const setChip = useCallback(
        (el: HTMLButtonElement | null) => {
            chipRef.current = el;
            refs.setReference(el?.closest<HTMLElement>("[data-prompt-card]") ?? el);
        },
        [refs.setReference]
    );
    const onKey = (e: KeyboardEvent) => {
        // the list is portalled, but React still bubbles its keys to the pane, whose own Escape would act too
        if (e.key === "Escape") {
            e.stopPropagation();
            setOpen(false);
            chipRef.current?.focus({ preventScroll: true });
            return;
        }
        const rows = [...(listRef.current?.querySelectorAll<HTMLButtonElement>("[data-pin-item]") ?? [])];
        const at = rows.findIndex((r) => r.parentElement?.contains(document.activeElement));
        const next = stepPromptMenu(at, e.key, rows.length);
        if (next != null) {
            e.preventDefault();
            rows[next].focus();
        }
    };
    return (
        <>
            <span aria-hidden className="my-[5px] w-px flex-none bg-edge-mid" />
            <button
                ref={setChip}
                type="button"
                data-chat-pins={pins.length}
                onClick={() => setOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label={`Pinned messages (${pins.length})`}
                title="Pinned messages"
                className={cn(
                    "flex flex-none cursor-pointer items-center gap-1 px-[9px] text-[11.5px] tabular-nums text-accent hover:bg-surface-hover",
                    open && "bg-surface-hover",
                    className
                )}
            >
                <Pin size={12} strokeWidth={2} fill="currentColor" aria-hidden />
                {pins.length}
            </button>
            {up ? (
                <FloatingPortal>
                    <div ref={refs.setFloating} style={floatingStyles} {...getFloatingProps()} className="z-[80]">
                        <MotionConfig reducedMotion="user">
                            <AnimatePresence onExitComplete={() => setUp(false)}>
                                {open ? (
                                    <motion.div
                                        role="menu"
                                        aria-label="Pinned messages"
                                        variants={springPop}
                                        initial="initial"
                                        animate="animate"
                                        exit="exit"
                                        style={{ transformOrigin: "top right" }}
                                        className="flex max-h-[var(--pin-list-max-h)] w-[var(--pin-list-w)] flex-col overflow-hidden rounded-[12px] border border-edge-mid frost shadow-popover-md"
                                    >
                                        <span className="flex-none px-3 pb-[5px] pt-[9px] text-[11.5px] font-medium text-muted">
                                            Pinned
                                        </span>
                                        {/* data-owns-keys: portalled out of the pane's own key region, as the list of prompts is */}
                                        <div
                                            ref={listRef}
                                            data-pin-list
                                            data-owns-keys
                                            onKeyDown={onKey}
                                            className="sc flex min-h-0 flex-col gap-px overflow-y-auto px-1 pb-1"
                                        >
                                            {pins.map((p) => (
                                                <PinRow
                                                    key={p.uuid}
                                                    pin={p}
                                                    onPick={() => {
                                                        setOpen(false);
                                                        onPick(p.uuid);
                                                    }}
                                                    onUnpin={() => onUnpin(p.uuid)}
                                                />
                                            ))}
                                        </div>
                                    </motion.div>
                                ) : null}
                            </AnimatePresence>
                        </MotionConfig>
                    </div>
                </FloatingPortal>
            ) : null}
        </>
    );
}

// one pinned message: who wrote it and its line, a press away, and × at the end
function PinRow({ pin, onPick, onUnpin }: { pin: ChatPin; onPick: () => void; onUnpin: () => void }) {
    return (
        <div className="flex h-[30px] w-full flex-none items-center rounded-[6px] focus-within:bg-surface-hover hover:bg-surface-hover">
            <button
                type="button"
                role="menuitem"
                data-pin-item={pin.uuid}
                title={pin.text}
                onClick={onPick}
                className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-[6px] px-2 text-left outline-none"
            >
                <span className="w-[40px] flex-none text-[11px] text-muted">{WHO[pin.who]}</span>
                <span className="min-w-0 flex-1 truncate text-[12.5px] text-primary">{pin.text}</span>
            </button>
            <button
                type="button"
                data-pin-remove={pin.uuid}
                title="Unpin"
                aria-label="Unpin"
                onClick={onUnpin}
                className="mr-1 flex size-[22px] flex-none cursor-pointer items-center justify-center rounded-[4px] text-muted outline-none hover:text-primary focus-visible:ring-1 focus-visible:ring-accent"
            >
                <X size={12} strokeWidth={2} aria-hidden />
            </button>
        </div>
    );
}
