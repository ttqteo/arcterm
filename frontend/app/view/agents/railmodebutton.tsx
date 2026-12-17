// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { springFoldHeight } from "@/app/element/motiontokens";
import { PopoverReveal } from "@/app/element/popoverreveal";
import { usePartMotion } from "@/app/element/springbatch";
import { useBindingKeys } from "@/app/store/keybindings/store";
import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import { PanelLeft, SlidersHorizontal, SquareCheckBig } from "lucide-react";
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
import { sidebarButtonTitle, TREE_MODES } from "./treemodes";
import { treeModeAtom } from "./treeviewstore";

// The right half of the app bar's split button (the left half is the project switcher, projectswitcher.tsx `joined`), on the
// Agent surface only (app-bar.tsx). The half is two icon buttons in one box, a rule between them: the panel icon folds the list
// away and opens it again (treeFoldedAtom, also Mod+\), and the sliders open the Sidebar panel. Until 2026-12-17 the second
// was the mode's words and a chevron; the mode is in its tooltip now, and the panel's Group by says it.
//
// The Sidebar panel is the list's settings in one place, drawn the way the Settings surface draws them (a small head over
// each part, its segmented pick, its switch): Group by (treeviewstore.ts, the atom Settings → Appearance → Agent list
// writes, so the two never say different things; the words are treemodes.ts's), Auto sort under it in By work
// (autoSortAtom, agentgroupstore.ts), Row shows (rowfieldsstore.ts, Settings → Appearance → Agent sidebar's switches), Also in
// the list (a switch for each other machine's block at the list's foot, peerblockview.tsx, and for each app the person hid
// from the list, so a Hide is never a dead end; only while there is a row for it), and Review the sidebar as the panel's one
// action at its foot (reviewpage.tsx). A pick applies at once and leaves the panel open, as a Settings row does; a click away,
// Escape or the sliders close it.
//
// Review lived beside the split button as a button of its own until 2026-12-17, when the person folded it in here. What that
// button said at rest the trigger now says: while the review page shows it carries data-rail-review="shown", and while a review
// waits behind an agent the person opened, "waiting" and a dot, and the panel's foot reads Back to review.

// one of the box's two buttons: the box draws the border and the corners, each button its own hover and focus ring
const HALF =
    "flex w-[28px] flex-none cursor-pointer items-center justify-center hover:bg-surface-hover hover:text-primary focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent";

const FOCUS = "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent";

// a pick-one or a pick-many option: the selected one is a grey fill, never an accent tint (settingsui.tsx Segmented)
const OPTION = "cursor-pointer whitespace-nowrap rounded-[4px] text-[12px] font-semibold transition-colors";
const optionTone = (on: boolean) => (on ? "bg-surface-selected text-primary" : "text-muted hover:text-primary");

const NO_APPS: ReadonlySet<string> = new Set();

// the panel's apps in the project the list is filtered to (the others are not in view), in the services' order: the hidden
// ones, and `kept`, the ones switched on since the panel opened, whose row stays so the switch can go back
function usePanelApps(model: AgentsViewModel, kept: ReadonlySet<string>): { app: ServiceStatus; on: boolean }[] {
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
        return hiddenFromTree(list ?? [], focusId, new Set([...hidden, ...kept]))
            .filter((s) => filter === ALL_PROJECTS || treeFolder(s.project, roots) === filter)
            .map((app) => ({ app, on: !hidden.has(app.id) }));
    }, [list, hidden, kept, focusId, filter, projects]);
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

// one row of Also in the list: what it is and its switch
function ListSwitch({
    name,
    title,
    on,
    onToggle,
    ...data
}: { name: string; title: string; on: boolean; onToggle: () => void } & { [K in `data-${string}`]?: string }) {
    return (
        <div className="flex items-center gap-2 py-[3px] text-[12.5px] text-secondary">
            <span className="min-w-0 flex-1 truncate" title={title}>
                {name}
            </span>
            <Toggle
                on={on}
                onToggle={onToggle}
                label={`Show ${title}`}
                title={`${on ? "Hide" : "Show"} ${title} in the Agent list`}
                {...data}
            />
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
    const foldKeys = useBindingKeys("agent:fold-list");
    // Auto sort comes and goes with By work inside the open panel: it folds on the spring, so the panel's height follows
    // instead of jumping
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
    const [keptApps, setKeptApps] = useState(NO_APPS);
    const apps = usePanelApps(model, keptApps);
    const toggleApp = (id: string, on: boolean) => {
        setKeptApps((kept) => new Set([...kept, id]));
        setServiceHidden(id, on);
    };
    // the next opening lists only what is hidden then
    const toggleOpen = () => {
        setKeptApps(NO_APPS);
        setOpen((v) => !v);
    };
    const review = () => {
        close(false);
        if (reviewShown) {
            cancelReview();
        } else {
            openReview(model);
        }
    };
    // folding shuts an open panel: the list goes from under it, and a panel left open over the gap reads as though the
    // press had not taken
    const toggleFold = () => {
        setFolded(!folded);
        setOpen(false);
    };
    const foldTitle = folded ? "Show agents" : "Fold agents";
    const modeTitle = sidebarButtonTitle(mode);
    const triggerTitle = reviewWaiting ? `${modeTitle} · a review is waiting` : modeTitle;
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
                the pair reads as one. Two icon buttons share it, each with its own hover and a rule between them. */}
            <div
                data-rail-mode-box
                // while the panel is open the box stands above its click-away layer, so the icon still folds the list
                // (and shuts the panel) and the sliders still close it, rather than the first press only dismissing it
                className={cn(
                    "flex h-[26px] items-stretch overflow-hidden rounded-l-none rounded-r-sm border border-edge-mid bg-surface-raised",
                    open && "relative z-[55]"
                )}
            >
                <button
                    type="button"
                    data-rail-fold-button={folded ? "folded" : "open"}
                    title={foldKeys ? `${foldTitle} (${formatChordString(foldKeys)})` : foldTitle}
                    aria-label={foldTitle}
                    aria-pressed={folded}
                    onClick={toggleFold}
                    className={cn(HALF, folded ? "bg-surface-selected text-primary" : "text-secondary")}
                >
                    <PanelLeft size={14} strokeWidth={1.9} aria-hidden />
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
                    onClick={toggleOpen}
                    className={cn(
                        HALF,
                        "relative border-l border-edge-mid",
                        open ? "bg-surface-selected text-primary" : "text-secondary"
                    )}
                >
                    <SlidersHorizontal size={14} strokeWidth={1.9} aria-hidden />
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
                <div role="dialog" aria-label="Sidebar" data-rail-mode-menu onKeyDown={onPanelKey}>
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
                    {machines.length + apps.length > 0 ? (
                        <Part label="Also in the list" data-rail-also-listed={String(machines.length + apps.length)}>
                            {machines.map((m) => {
                                const on = !hiddenMachines.includes(m);
                                return (
                                    <ListSwitch
                                        key={`machine:${m}`}
                                        name={machineShort(m)}
                                        title={m}
                                        on={on}
                                        onToggle={() => setPeerHidden(m, on)}
                                        data-rail-machine={m}
                                    />
                                );
                            })}
                            {apps.map(({ app, on }) => (
                                <ListSwitch
                                    key={`app:${app.id}`}
                                    name={app.name}
                                    title={app.name}
                                    on={on}
                                    onToggle={() => toggleApp(app.id, on)}
                                    data-rail-app={app.id}
                                />
                            ))}
                        </Part>
                    ) : null}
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
