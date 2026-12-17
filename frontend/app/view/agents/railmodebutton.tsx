// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { springFoldHeight } from "@/app/element/motiontokens";
import { PopoverReveal } from "@/app/element/popoverreveal";
import { usePartMotion } from "@/app/element/springbatch";
import { cn } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import { ChevronDown, SquareCheckBig } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { treeFoldedAtom } from "../boards/boardsplitstore";
import { centerModeAtom } from "./agentcenter";
import { autoSortAtom } from "./agentgroupstore";
import type { AgentsViewModel } from "./agents";
import { ALL_PROJECTS, treeFolder } from "./agentsidebarmodel";
import { machineShort } from "./peerblock";
import { loadPeerMachines, peerHiddenAtom, peerMachinesAtom, setPeerHidden } from "./peerblockstore";
import { projectsAtom } from "./projectsstore";
import { cancelReview, openReview, reviewSessionAtom } from "./reviewstore";
import { ROW_FIELD_ROWS } from "./rowfields";
import { rowFieldsAtom } from "./rowfieldsstore";
import { hiddenFromTree } from "./servicesmodel";
import { hiddenServicesAtom, servicesAtom, setServiceHidden } from "./servicesstore";
import { openSettingsSection } from "./settingsstore";
import { Toggle } from "./settingsui";
import { TREE_MODES, treeModeButtonCopy } from "./treemodes";
import { treeModeAtom } from "./treeviewstore";

// The right half of the app bar's split button (the left half is the project switcher, projectswitcher.tsx `joined`), on the
// Agent surface only (app-bar.tsx). The half is two buttons in one box: its panel icon folds the list away and opens it again
// (treeFoldedAtom), and the words and chevron beside it open the Sidebar panel.
//
// The Sidebar panel is the list's settings in one place, drawn the way the Settings surface draws them (a small head over
// each part, its segmented pick, its switch): Group by (treeviewstore.ts, the atom Settings → Appearance → Agent list
// writes, so the two never say different things; the words are treemodes.ts's), Auto sort under it in By work
// (autoSortAtom, agentgroupstore.ts), Row shows (rowfieldsstore.ts, Settings → Appearance → Agent sidebar's switches), Other
// machines (a switch for each machine's block at the list's foot, peerblockview.tsx; only while one is known), the apps the person hid from the list each with its Show (only while something in the filtered project is hidden, so a Hide is
// never a dead end), and Review the sidebar as the panel's one action at its foot (reviewpage.tsx). A pick applies at once and
// leaves the panel open, as a Settings row does; a click away, Escape or the words close it.
//
// Review lived beside the split button as a button of its own until 2026-12-17, when the person folded it in here. What that
// button said at rest the trigger now says: while the review page shows it carries data-rail-review="shown", and while a review
// waits behind an agent the person opened, "waiting" and a dot, and the panel's foot reads Back to review.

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

const FOCUS = "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent";

// a pick-one or a pick-many option: the selected one is a grey fill, never an accent tint (settingsui.tsx Segmented)
const OPTION = "cursor-pointer whitespace-nowrap rounded-[4px] text-[12px] font-semibold transition-colors";
const optionTone = (on: boolean) => (on ? "bg-surface-selected text-primary" : "text-muted hover:text-primary");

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

// one part of the panel: its head in the Settings card label's voice, a size down
function Part({
    label,
    children,
    ...data
}: { label: string; children: ReactNode } & { [K in `data-${string}`]?: string }) {
    return (
        <div role="group" aria-label={label} className="px-3 pb-2.5" {...data}>
            <div aria-hidden className="pb-1.5 text-[11px] font-semibold text-muted">
                {label}
            </div>
            {children}
        </div>
    );
}

export function RailModeButton({ model }: { model: AgentsViewModel }) {
    const [mode, setMode] = useAtom(treeModeAtom);
    const [folded, setFolded] = useAtom(treeFoldedAtom);
    const [autoSort, setAutoSort] = useAtom(autoSortAtom);
    const [fields, setField] = useAtom(rowFieldsAtom);
    const session = useAtomValue(reviewSessionAtom);
    const centre = useAtomValue(centerModeAtom);
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const copy = treeModeButtonCopy(mode);
    // what comes and goes inside the open panel (Auto sort with By work, the Hidden apps part and each of its rows) folds on
    // the spring, so the panel's height follows instead of jumping
    const fold = usePartMotion(springFoldHeight);
    const reviewShown = session != null && centre === "review";
    const reviewWaiting = session != null && !reviewShown;
    // Escape hands focus back to the button; a click away leaves it where the person clicked, and Review or All settings
    // leave it on what they open
    const close = (refocus: boolean) => {
        setOpen(false);
        if (refocus) {
            trigger.current?.focus();
        }
    };
    const machines = useAtomValue(peerMachinesAtom) ?? [];
    const hiddenMachines = useAtomValue(peerHiddenAtom);
    // the list reads the machines when it mounts; with the list folded since launch, the panel is the first to need them
    useEffect(() => {
        if (open) {
            loadPeerMachines();
        }
    }, [open]);
    const hiddenApps = useHiddenApps(model);
    const show = (apps: ServiceStatus[]) => {
        apps.forEach((s) => setServiceHidden(s.id, false));
        // the row (or the whole part) goes from under the focus: it lands on the mode picked, the panel's first stop
        panel.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus();
    };
    const review = () => {
        close(false);
        if (reviewShown) {
            cancelReview();
        } else {
            openReview(model);
        }
    };
    // folding shuts an open panel: the list slides away under it, and a panel left open over the gap reads as though the
    // press had not taken
    const toggleFold = () => {
        setFolded(!folded);
        setOpen(false);
    };
    const foldTitle = folded ? "Show agents" : "Fold agents";
    const triggerTitle = reviewWaiting ? `${copy.title} · a review is waiting` : copy.title;
    const onPanelKey = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            close(true);
            return;
        }
        const at = document.activeElement as HTMLElement | null;
        // the Group by segments are one radio group: the arrows move the pick along it, Tab steps past it
        if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && at?.getAttribute("role") === "radio") {
            e.preventDefault();
            const i = TREE_MODES.findIndex((m) => m.id === at.getAttribute("data-rail-mode-option"));
            const next = TREE_MODES[(i + (e.key === "ArrowRight" ? 1 : -1) + TREE_MODES.length) % TREE_MODES.length];
            setMode(next.id);
            e.currentTarget.querySelector<HTMLElement>(`[data-rail-mode-option="${next.id}"]`)?.focus();
            return;
        }
        // Tab stays inside the panel while it is open: past its last stop it comes round to the first
        if (e.key === "Tab") {
            const stops = [...e.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled])")].filter(
                (b) => b.tabIndex >= 0
            );
            const first = stops[0];
            const last = stops[stops.length - 1];
            if (!e.shiftKey && at === last) {
                e.preventDefault();
                first?.focus();
            } else if (e.shiftKey && at === first) {
                e.preventDefault();
                last?.focus();
            }
        }
    };
    return (
        // data-owns-keys while open: the key dispatcher runs on window in the capture phase, ahead of onPanelKey, so without it
        // Escape would also take the Agent surface back to the Cockpit, with the panel closing under it (see ChipMenu in
        // chatfooter.tsx and chatplusmenu.tsx)
        <div className="relative" data-owns-keys={open ? "" : undefined}>
            {/* the project switcher's joined half is the left of this box: the divider rule is this box's left border, so
                the pair reads as one. Two buttons share it, each with its own hover, and the width is the content's, so a
                mode with no text is icon and chevron. */}
            <div
                data-rail-mode-box
                // while the panel is open the box stands above its click-away layer, so the icon still folds the list
                // (and shuts the panel) and the words still close it, rather than the first press only dismissing it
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
                    data-rail-review={reviewShown ? "shown" : reviewWaiting ? "waiting" : undefined}
                    title={triggerTitle}
                    aria-label={triggerTitle}
                    aria-haspopup="dialog"
                    aria-expanded={open}
                    onClick={() => setOpen((v) => !v)}
                    className={cn(HALF, "relative gap-[5px] pl-[2px] pr-2 text-secondary")}
                >
                    {/* below 1200px the words go and the chevron stays, the title and aria-label still naming the mode:
                        at a 1000px window the bar pushed the window's Close past its edge (app-bar-narrow) */}
                    {copy.text != null ? (
                        <span data-rail-mode-text className="max-[1199px]:hidden">
                            {copy.text}
                        </span>
                    ) : null}
                    <ChevronDown size={11} aria-hidden className="flex-none text-muted" />
                    {/* a review waits behind an agent: the dot says so at rest, the panel's foot says Back to review */}
                    {reviewWaiting ? (
                        <span
                            aria-hidden
                            data-rail-review-dot
                            className="absolute right-[3px] top-[3px] h-[5px] w-[5px] rounded-full bg-accent"
                        />
                    ) : null}
                </button>
            </div>
            {open ? <div className="fixed inset-0 z-50" onClick={() => close(false)} /> : null}
            <PopoverReveal
                open={open}
                origin="top left"
                className="absolute left-0 top-[calc(100%+7px)] z-[60] w-[300px] overflow-hidden rounded-lg border border-edge-strong frost shadow-popover"
            >
                <div ref={panel} role="dialog" aria-label="Sidebar" data-rail-mode-menu onKeyDown={onPanelKey}>
                    <div className="flex items-center px-3 pb-1.5 pt-2.5">
                        <span className="text-[12.5px] font-semibold text-primary">Sidebar</span>
                        <button
                            type="button"
                            data-rail-settings-link
                            title="Open Settings → Appearance"
                            onClick={() => {
                                close(false);
                                openSettingsSection(model, "appearance");
                            }}
                            className={cn(
                                "ml-auto cursor-pointer rounded-[4px] px-1 text-[11.5px] text-accent hover:underline",
                                FOCUS
                            )}
                        >
                            All settings →
                        </button>
                    </div>
                    <Part label="Group by">
                        <div
                            role="radiogroup"
                            aria-label="Group by"
                            className="flex gap-0.5 rounded-sm border border-edge-mid p-0.5"
                        >
                            {TREE_MODES.map((m) => (
                                <button
                                    key={m.id}
                                    type="button"
                                    role="radio"
                                    aria-checked={m.id === mode}
                                    aria-label={m.label}
                                    title={m.label}
                                    data-rail-mode-option={m.id}
                                    // one stop for the group: Tab lands on the pick, the arrows move it
                                    tabIndex={m.id === mode ? 0 : -1}
                                    // the panel opens with the current mode focused
                                    autoFocus={m.id === mode}
                                    onClick={() => setMode(m.id)}
                                    className={cn(OPTION, "flex-1 py-1", optionTone(m.id === mode), FOCUS)}
                                >
                                    {m.short}
                                </button>
                            ))}
                        </div>
                        <AnimatePresence initial={false}>
                            {mode === "work" ? (
                                <motion.div key="auto-sort" {...fold}>
                                    <div className="flex items-center gap-2 pt-2 text-[12.5px] text-secondary">
                                        <span className="min-w-0 flex-1">Auto sort</span>
                                        <Toggle
                                            on={autoSort}
                                            onToggle={() => setAutoSort(!autoSort)}
                                            label="Auto sort"
                                            title={
                                                autoSort
                                                    ? "Agents with no block are filed into blocks on their own"
                                                    : "File agents with no block into blocks on their own"
                                            }
                                            data-rail-auto-sort={autoSort ? "on" : "off"}
                                        />
                                    </div>
                                </motion.div>
                            ) : null}
                        </AnimatePresence>
                    </Part>
                    <Part label="Row shows">
                        {/* five equal cells on one line: as flowing chips Age wrapped onto a line of its own */}
                        <div className="grid grid-cols-5 gap-1">
                            {ROW_FIELD_ROWS.map((r) => (
                                <button
                                    key={r.field}
                                    type="button"
                                    aria-pressed={fields[r.field]}
                                    data-rail-row-field={r.field}
                                    title={r.desc}
                                    onClick={() => setField(r.field, !fields[r.field])}
                                    className={cn(
                                        OPTION,
                                        "border border-edge-mid px-0 py-[3px] text-center",
                                        optionTone(fields[r.field]),
                                        FOCUS
                                    )}
                                >
                                    {r.title}
                                </button>
                            ))}
                        </div>
                    </Part>
                    {machines.length > 0 ? (
                        <Part label="Other machines" data-rail-machines={String(machines.length)}>
                            {machines.map((m) => {
                                const on = !hiddenMachines.includes(m);
                                return (
                                    <div
                                        key={m}
                                        className="flex items-center gap-2 py-[3px] text-[12.5px] text-secondary"
                                    >
                                        <span className="min-w-0 flex-1 truncate" title={m}>
                                            {machineShort(m)}
                                        </span>
                                        <Toggle
                                            on={on}
                                            onToggle={() => setPeerHidden(m, on)}
                                            label={`Show ${m}`}
                                            title={`${on ? "Hide" : "Show"} ${m}'s agents in the Agent list`}
                                            data-rail-machine={m}
                                        />
                                    </div>
                                );
                            })}
                        </Part>
                    ) : null}
                    <AnimatePresence initial={false}>
                        {hiddenApps.length > 0 ? (
                            <motion.div key="hidden-apps" {...fold}>
                                <Part label="Hidden apps" data-rail-hidden-apps={String(hiddenApps.length)}>
                                    <AnimatePresence initial={false}>
                                        {hiddenApps.map((s) => (
                                            <motion.div key={s.id} {...fold}>
                                                <div className="flex items-center gap-2 py-[3px] text-[12.5px]">
                                                    <span
                                                        className="min-w-0 flex-1 truncate text-secondary"
                                                        title={s.name}
                                                    >
                                                        {s.name}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        data-rail-show-app={s.id}
                                                        title={`Show ${s.name} in the Agent list`}
                                                        aria-label={`Show ${s.name}`}
                                                        onClick={() => show([s])}
                                                        className={cn(
                                                            "flex-none cursor-pointer rounded-[5px] border border-edge-mid px-2 py-px text-[11.5px] text-secondary hover:bg-surface-hover hover:text-primary",
                                                            FOCUS
                                                        )}
                                                    >
                                                        Show
                                                    </button>
                                                </div>
                                            </motion.div>
                                        ))}
                                    </AnimatePresence>
                                    {hiddenApps.length > 1 ? (
                                        <button
                                            type="button"
                                            data-rail-show-app="all"
                                            onClick={() => show(hiddenApps)}
                                            className={cn(
                                                "mt-1 cursor-pointer rounded-[4px] text-[11.5px] text-accent hover:underline",
                                                FOCUS
                                            )}
                                        >
                                            Show all
                                        </button>
                                    ) : null}
                                </Part>
                            </motion.div>
                        ) : null}
                    </AnimatePresence>
                    <div className="border-t border-edge-mid p-2">
                        <button
                            type="button"
                            data-review-button
                            aria-pressed={reviewShown}
                            title={
                                reviewShown
                                    ? "Close the review"
                                    : reviewWaiting
                                      ? "Back to the review of the sidebar, with your picks"
                                      : "Review the sidebar: close or keep each agent"
                            }
                            onClick={review}
                            className={cn(
                                "flex h-[28px] w-full cursor-pointer items-center justify-center gap-[6px] rounded-[7px] border border-edge-mid text-[12.5px] font-medium hover:bg-surface-hover hover:text-primary",
                                FOCUS,
                                reviewShown ? "bg-surface-selected text-primary" : "text-primary"
                            )}
                        >
                            <SquareCheckBig size={13} strokeWidth={1.9} aria-hidden className="flex-none" />
                            {reviewShown ? "Close review" : reviewWaiting ? "Back to review" : "Review sidebar"}
                        </button>
                    </div>
                </div>
            </PopoverReveal>
        </div>
    );
}
