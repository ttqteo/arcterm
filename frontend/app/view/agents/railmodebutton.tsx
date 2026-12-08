// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { PopoverReveal } from "@/app/element/popoverreveal";
import { cn } from "@/util/util";
import { useAtom } from "jotai";
import { Check, ChevronDown } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { treeFoldedAtom } from "../boards/boardsplitstore";
import { TREE_MODES, treeModeButtonCopy } from "./treemodes";
import type { TreeMode } from "./treeorder";
import { treeModeAtom } from "./treeviewstore";

// The right half of the app bar's split button (the left half is the project switcher, projectswitcher.tsx `joined`): how
// the Agent list is laid out. It reads and writes the atom Settings → Appearance → Agent list does (treeviewstore.ts), so
// the two never say different things. It sits in the bar only on the Agent surface (app-bar.tsx); the names are
// treemodes.ts's. Under the modes it also folds the list away (treeFoldedAtom): the list's own options live here, where
// the list is named, instead of on a strip beside it (agenttreeslot.tsx draws that strip only while the list is folded,
// to list the agents as dots and open the peek card).

// A sidebar panel: a frame with a column at its left, the glyph VS Code and Edge use for their side bar. When the list is
// grouped the column carries two short strokes, one per group; with no grouping it is bare, so the drawing itself says
// nothing is grouped.
function PanelIcon({ grouped }: { grouped: boolean }) {
    return (
        <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            data-rail-mode-icon={grouped ? "grouped" : "bare"}
            className="flex-none"
        >
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <path d="M11 4v16" />
            {grouped ? (
                <>
                    <path d="M5.5 9.5h3" />
                    <path d="M5.5 14.5h3" />
                </>
            ) : null}
        </svg>
    );
}

const ROW =
    "flex w-full cursor-pointer items-center gap-2 rounded-[5px] px-2.5 py-1.5 text-left text-[12.5px] hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none";

export function RailModeButton() {
    const [mode, setMode] = useAtom(treeModeAtom);
    const [folded, setFolded] = useAtom(treeFoldedAtom);
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const copy = treeModeButtonCopy(mode);
    // a pick or Escape hands focus back to the button; a click away leaves it where the person clicked
    const close = (refocus: boolean) => {
        setOpen(false);
        if (refocus) {
            trigger.current?.focus();
        }
    };
    const pick = (next: TreeMode) => {
        setMode(next);
        close(true);
    };
    // folding shuts the menu as a pick does: the list slides away under it, and leaving the menu open over the gap reads
    // as though the choice had not taken
    const toggleFold = () => {
        setFolded(!folded);
        close(true);
    };
    const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            close(true);
            return;
        }
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") {
            return;
        }
        const rows = [
            ...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"],[role="menuitemcheckbox"]'),
        ];
        const at = rows.indexOf(document.activeElement as HTMLElement);
        const step = e.key === "ArrowDown" ? 1 : -1;
        e.preventDefault();
        rows[(at + step + rows.length) % rows.length]?.focus();
    };
    return (
        // data-owns-keys while open: the key dispatcher runs on window in the capture phase, ahead of onMenuKey, so without it
        // Escape would also take the Agent surface back to the Cockpit, with the menu closing under it (see ChipMenu in
        // chatfooter.tsx and chatplusmenu.tsx)
        <div className="relative" data-owns-keys={open ? "" : undefined}>
            <button
                ref={trigger}
                type="button"
                data-rail-mode-button={mode}
                title={copy.title}
                aria-label={copy.title}
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                // the project switcher's joined half is the left of this one: the divider rule is this half's left border,
                // so the pair reads as one box. The width is the content's, so a mode with no text is icon and chevron.
                className="flex h-[26px] cursor-pointer items-center gap-[5px] rounded-l-none rounded-r-sm border border-edge-mid bg-surface-raised px-2 text-[12.5px] font-medium text-secondary hover:bg-surface-hover hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent"
            >
                <PanelIcon grouped={copy.grouped} />
                {copy.text != null ? <span data-rail-mode-text>{copy.text}</span> : null}
                <ChevronDown size={11} aria-hidden className="flex-none text-muted" />
            </button>
            {open ? <div className="fixed inset-0 z-50" onClick={() => close(false)} /> : null}
            <PopoverReveal
                open={open}
                origin="top left"
                className="absolute left-0 top-[calc(100%+7px)] z-[60] w-[206px] overflow-hidden rounded-lg border border-edge-strong p-[5px] frost shadow-popover"
            >
                <div role="menu" aria-label="Agent list" data-rail-mode-menu onKeyDown={onMenuKey}>
                    {TREE_MODES.map((m) => (
                        <button
                            key={m.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={m.id === mode}
                            data-rail-mode-option={m.id}
                            // the menu opens with the current mode focused, so the arrows move from where the person is
                            autoFocus={m.id === mode}
                            onClick={() => pick(m.id)}
                            className={cn(ROW, m.id === mode ? "bg-surface-selected text-primary" : "text-secondary")}
                        >
                            <span className="flex w-3 flex-none items-center justify-center">
                                {m.id === mode ? (
                                    <Check size={12} strokeWidth={2.4} aria-hidden className="text-success" />
                                ) : null}
                            </span>
                            {m.label}
                        </button>
                    ))}
                    <div aria-hidden className="mx-2 my-[5px] h-px bg-edge-mid" />
                    <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={folded}
                        data-rail-fold-option={folded ? "folded" : "open"}
                        onClick={toggleFold}
                        className={cn(ROW, "text-secondary")}
                    >
                        <span className="flex w-3 flex-none items-center justify-center">
                            {folded ? <Check size={12} strokeWidth={2.4} aria-hidden className="text-success" /> : null}
                        </span>
                        Fold agents
                    </button>
                </div>
            </PopoverReveal>
        </div>
    );
}
