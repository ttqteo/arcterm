// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { PopoverReveal } from "@/app/element/popoverreveal";
import { cn } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import { Check, ChevronDown, EyeOff } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { treeFoldedAtom } from "../boards/boardsplitstore";
import { autoSortAtom } from "./agentgroupstore";
import type { AgentsViewModel } from "./agents";
import { ALL_PROJECTS, treeFolder } from "./agentsidebarmodel";
import { projectsAtom } from "./projectsstore";
import { hiddenFromTree } from "./servicesmodel";
import { hiddenServicesAtom, servicesAtom, setServiceHidden } from "./servicesstore";
import { TREE_MODES, treeModeButtonCopy } from "./treemodes";
import type { TreeMode } from "./treeorder";
import { treeModeAtom } from "./treeviewstore";

// The right half of the app bar's split button (the left half is the project switcher, projectswitcher.tsx `joined`): how
// the Agent list is laid out. It reads and writes the atom Settings → Appearance → Agent list does (treeviewstore.ts), so
// the two never say different things. It sits in the bar only on the Agent surface (app-bar.tsx); the names are
// treemodes.ts's. The half is two buttons in one box: its panel icon folds the list away and opens it again
// (treeFoldedAtom), and the words and chevron beside it open the menu of modes. The list's own options live here, where
// the list is named, instead of on a strip beside it (agenttreeslot.tsx draws that strip only while the list is folded,
// to list the agents as dots and open the peek card).
//
// In By work the menu carries Auto sort under the modes (autoSortAtom, agentgroupstore.ts): on, the agents with no block
// are filed into blocks by the small model; off (the default), they stay in Other. It is a checkbox, so a press flips it
// and leaves the menu open, the tick showing what the press did.
//
// Under the modes the menu names the apps the person hid from the list (a service row's Hide), each to show again, so a
// Hide is never a dead end. The part is there only while something in the filtered project is hidden, and the button
// carries no badge: the list's foot stays free of a line for them.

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

// one of the box's two buttons: the box draws the border and the corners, each button its own hover and focus ring
const HALF =
    "flex cursor-pointer items-center text-[12.5px] font-medium hover:bg-surface-hover hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent";

const ROW =
    "flex w-full cursor-pointer items-center gap-2 rounded-[5px] px-2.5 py-1.5 text-left text-[12.5px] hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none";

// the hidden apps in the project the list is filtered to (the others are not in view), in the services' order
function useHiddenApps(model: AgentsViewModel): ServiceStatus[] {
    const list = useAtomValue(servicesAtom);
    const hidden = useAtomValue(hiddenServicesAtom);
    const focusId = useAtomValue(model.focusIdAtom);
    const filter = useAtomValue(model.projectFilterAtom);
    const projects = useAtomValue(projectsAtom);
    return useMemo(() => {
        const roots = new Map<string, string>();
        for (const [name, project] of Object.entries(projects ?? {})) {
            if (project?.path) {
                roots.set(name, project.path);
            }
        }
        return hiddenFromTree(list ?? [], focusId, hidden).filter(
            (s) => filter === ALL_PROJECTS || treeFolder(s.project, roots) === filter
        );
    }, [list, hidden, focusId, filter, projects]);
}

export function RailModeButton({ model }: { model: AgentsViewModel }) {
    const [mode, setMode] = useAtom(treeModeAtom);
    const [folded, setFolded] = useAtom(treeFoldedAtom);
    const [autoSort, setAutoSort] = useAtom(autoSortAtom);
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
    const hiddenApps = useHiddenApps(model);
    const show = (apps: ServiceStatus[]) => {
        apps.forEach((s) => setServiceHidden(s.id, false));
        close(true);
    };
    // folding shuts an open menu: the list slides away under it, and a menu left open over the gap reads as though the
    // press had not taken
    const toggleFold = () => {
        setFolded(!folded);
        setOpen(false);
    };
    const foldTitle = folded ? "Show agents" : "Fold agents";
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
            ...e.currentTarget.querySelectorAll<HTMLElement>(
                '[role="menuitemradio"], [role="menuitemcheckbox"], [role="menuitem"]'
            ),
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
            {/* the project switcher's joined half is the left of this box: the divider rule is this box's left border, so
                the pair reads as one. Two buttons share it, each with its own hover, and the width is the content's, so a
                mode with no text is icon and chevron. */}
            <div
                data-rail-mode-box
                // while the menu is open the box stands above its click-away layer, so the icon still folds the list
                // (and shuts the menu) and the words still close it, rather than the first press only dismissing it
                className={cn(
                    "flex h-[26px] items-stretch overflow-hidden rounded-l-none rounded-r-sm border border-edge-mid bg-surface-raised",
                    open && "relative z-[55]"
                )}
            >
                <button
                    type="button"
                    data-rail-fold-button={folded ? "folded" : "open"}
                    title={foldTitle}
                    aria-label={foldTitle}
                    aria-pressed={folded}
                    onClick={toggleFold}
                    className={cn(
                        HALF,
                        // a fixed width with the icon centered, so its focus ring and hover sit evenly around it
                        "w-[26px] flex-none justify-center",
                        folded ? "bg-surface-selected text-primary" : "text-secondary"
                    )}
                >
                    <PanelIcon grouped={copy.grouped} />
                </button>
                <button
                    ref={trigger}
                    type="button"
                    data-rail-mode-button={mode}
                    title={copy.title}
                    aria-label={copy.title}
                    aria-haspopup="menu"
                    aria-expanded={open}
                    onClick={() => setOpen((v) => !v)}
                    className={cn(HALF, "gap-[5px] pl-[2px] pr-2 text-secondary")}
                >
                    {/* below 1200px the words go and the chevron stays, the title and aria-label still naming the mode:
                        at a 1000px window the bar pushed the window's Close past its edge (app-bar-narrow) */}
                    {copy.text != null ? (
                        <span data-rail-mode-text className="max-[1199px]:hidden">
                            {copy.text}
                        </span>
                    ) : null}
                    <ChevronDown size={11} aria-hidden className="flex-none text-muted" />
                </button>
            </div>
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
                    {mode === "work" ? (
                        <>
                            <div role="separator" className="mx-1.5 my-1 h-px bg-edge-mid" />
                            <button
                                type="button"
                                role="menuitemcheckbox"
                                aria-checked={autoSort}
                                data-rail-auto-sort={autoSort ? "on" : "off"}
                                title={
                                    autoSort
                                        ? "Agents with no block are filed into blocks on their own"
                                        : "File agents with no block into blocks on their own"
                                }
                                onClick={() => setAutoSort(!autoSort)}
                                className={cn(ROW, autoSort ? "text-primary" : "text-secondary")}
                            >
                                <span className="flex w-3 flex-none items-center justify-center">
                                    {autoSort ? (
                                        <Check size={12} strokeWidth={2.4} aria-hidden className="text-success" />
                                    ) : null}
                                </span>
                                Auto sort
                            </button>
                        </>
                    ) : null}
                    {hiddenApps.length > 0 ? (
                        <div role="group" aria-label="Hidden apps" data-rail-hidden-apps={hiddenApps.length}>
                            <div role="separator" className="mx-1.5 my-1 h-px bg-edge-mid" />
                            <div
                                aria-hidden
                                className="flex items-center gap-2 px-2.5 pb-0.5 pt-1 text-[11px] text-muted"
                            >
                                <span className="flex w-3 flex-none items-center justify-center">
                                    <EyeOff size={11} />
                                </span>
                                Hidden apps
                            </div>
                            {hiddenApps.map((s) => (
                                <button
                                    key={s.id}
                                    type="button"
                                    role="menuitem"
                                    data-rail-show-app={s.id}
                                    title={`Show ${s.name} in the Agent list`}
                                    onClick={() => show([s])}
                                    className={cn(ROW, "text-secondary")}
                                >
                                    <span className="w-3 flex-none" />
                                    <span className="min-w-0 flex-1 truncate">Show {s.name}</span>
                                </button>
                            ))}
                            {hiddenApps.length > 1 ? (
                                <button
                                    type="button"
                                    role="menuitem"
                                    data-rail-show-app="all"
                                    onClick={() => show(hiddenApps)}
                                    className={cn(ROW, "text-secondary")}
                                >
                                    <span className="w-3 flex-none" />
                                    Show all
                                </button>
                            ) : null}
                        </div>
                    ) : null}
                </div>
            </PopoverReveal>
        </div>
    );
}
