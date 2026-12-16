// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Focus read's toggle and its buttons, one pill floating in a reading pane's corner: Chat's (chatpane.tsx, each agent's
// own switch, beside Skim or under it on a narrow pane) and the File tab's markdown Preview (mddoc.tsx, one switch for every document). Turning it on
// puts the focus in the pane's scroller, so J/K step at once; while it is on, the toggle grows down into one pill with
// the step buttons, which say their keys on their face. The pane places it (`className`). FocusReadBand is the reading
// band's bar in the gutter, which useFocusRead places and sizes.

import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import { ChevronDown, ChevronUp, TextSearch } from "lucide-react";
import type { RefObject } from "react";
import { FOCUS_READ_KEYS, focusReaderOf, type FocusReader } from "./chatfocusreadstore";
import { FOCUS_BAND_TITLE } from "./chatfocusreadview";

export function FocusReadPill({
    readerId,
    on,
    setOn,
    scrollRef,
    onTitle,
    offTitle,
    className,
}: {
    /** the id the pane's useFocusRead registers its reader under */
    readerId: string;
    on: boolean;
    setOn: (next: boolean) => void;
    scrollRef: RefObject<HTMLElement | null>;
    /** the toggle's tooltip, given the key that toggles it */
    onTitle: (keys: string) => string;
    offTitle: (keys: string) => string;
    className?: string;
}) {
    const keys = formatChordString(FOCUS_READ_KEYS);
    return (
        <div
            data-chat-focus-read-group
            className={cn(
                "absolute z-20 flex w-[26px] flex-col overflow-hidden rounded-[8px] border border-edge-mid bg-surface-raised",
                className
            )}
        >
            <button
                type="button"
                data-chat-focus-read-toggle
                aria-pressed={on}
                aria-label="Focus read"
                title={on ? onTitle(keys) : offTitle(keys)}
                onClick={() => {
                    setOn(!on);
                    if (!on) {
                        scrollRef.current?.focus({ preventScroll: true });
                    }
                }}
                className={cn(
                    "flex h-[24px] w-full cursor-pointer items-center justify-center",
                    on ? "bg-accentbg text-accent" : "text-muted hover:bg-surface-hover"
                )}
            >
                <TextSearch size={13} strokeWidth={2} aria-hidden />
            </button>
            {on ? <FocusReadSteps readerId={readerId} scrollRef={scrollRef} /> : null}
        </div>
    );
}

// Focus read's buttons, the lower part of its pill: the previous and next group, each step with its key on its face so the keys need no tooltip. A click leaves the focus
// in the scroller, so the keys go on from there.
const FOCUS_STEPS = [
    { key: "K", label: "Previous block (K or ↑)", Icon: ChevronUp, act: (r: FocusReader) => r.step(-1) },
    {
        key: "J",
        label: "Next block (J, ↓ or Space)",
        Icon: ChevronDown,
        act: (r: FocusReader) => r.step(1),
    },
] as const;

function FocusReadSteps({ readerId, scrollRef }: { readerId: string; scrollRef: RefObject<HTMLElement | null> }) {
    return (
        <div data-chat-focus-read-steps className="flex flex-col border-t border-edge-mid">
            {FOCUS_STEPS.map(({ key, label, Icon, act }) => (
                <button
                    key={key}
                    type="button"
                    data-chat-focus-read-step={key.toLowerCase()}
                    aria-label={label}
                    title={label}
                    // the scroller keeps the focus: a button that took it would leave J/K with nowhere to act
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                        const reader = focusReaderOf(readerId);
                        if (reader != null) {
                            act(reader);
                        }
                        scrollRef.current?.focus({ preventScroll: true });
                    }}
                    className="group flex h-[30px] cursor-pointer flex-col items-center justify-center gap-[3px] text-secondary hover:bg-surface-hover hover:text-primary"
                >
                    <Icon size={12} strokeWidth={2} aria-hidden />
                    <kbd className="font-mono text-[9px] leading-none text-muted group-hover:text-secondary">{key}</kbd>
                </button>
            ))}
        </div>
    );
}

// The reading band's bar in the gutter: a thin accent bar from the band's top to its bottom, each end a short cap turned
// toward the text. useFocusRead shows it and sets its top, height and left; a drag on a cap (`data-fr-edge`) resizes the
// band, on the bar moves it. Each cap's hit area reaches a few px past it, so a band dragged down to a line keeps both.
export function FocusReadBand({ bandRef }: { bandRef: RefObject<HTMLDivElement | null> }) {
    return (
        <div
            ref={bandRef}
            data-chat-focus-line
            aria-hidden
            title={FOCUS_BAND_TITLE}
            style={{ display: "none" }}
            className="group absolute z-10 w-[12px] cursor-grab touch-none data-[dragging=move]:cursor-grabbing"
        >
            <div className="absolute inset-y-0 left-[3px] w-[3px] rounded-full bg-accent/70 transition-colors group-hover:bg-accent group-data-[dragging]:bg-accent" />
            {(["top", "bottom"] as const).map((edge) => (
                <div
                    key={edge}
                    data-fr-edge={edge}
                    className={cn(
                        "absolute -inset-x-[3px] h-[10px] cursor-ns-resize",
                        edge === "top" ? "-top-[4px]" : "-bottom-[4px]"
                    )}
                >
                    <div
                        className={cn(
                            "absolute left-[6px] h-[3px] w-[9px] rounded-full bg-accent",
                            edge === "top" ? "top-[4px]" : "bottom-[4px]"
                        )}
                    />
                </div>
            ))}
        </div>
    );
}
