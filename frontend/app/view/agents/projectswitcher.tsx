// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { PopoverReveal } from "@/app/element/popoverreveal";
import { globalStore } from "@/app/store/jotaiStore";
import { REGION_LABEL } from "@/app/view/jarvis/briefstyle";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { ChevronDown, LayoutDashboard, Pencil, Plus } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { useRef, useState } from "react";
import { showProjectOverview } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import { projectsFromAgents } from "./agentsviewmodel";
import { draftFor, ProjectEditFold, ProjectEditLine, type ProjectDraft } from "./projectdisplayedit";
import {
    groupSwitcherProjects,
    knownGroups,
    projectDisplayName,
    projectListAtom,
    removeProject,
    setProjectDisplay,
    switcherProjects,
    type SwitcherProject,
} from "./projectsstore";
import { projectControlCopy } from "./surfacecontext";

// a row's hover actions (Edit, Overview, Remove: three 20px buttons, 10px apart); the All projects row and a group's
// heading leave this much room so their counts line up with the project rows' counts
const ACTIONS_WIDTH = "w-[80px]";
const ACTION_BUTTON =
    "flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-muted opacity-0 focus-visible:opacity-100 group-hover:opacity-100";

// Project scope dropdown bound to projectFilterAtom. "bar" = the app-bar `/ name ▾` trigger;
// "header" = the cockpit-header bordered button. Both share one atom (spec D3).
// `joined` (bar only): the trigger is the left half of the app bar's split button, whose right half is the Agent list's
// mode (railmodebutton.tsx), drawn only on the Agent surface: rounded on its left side, boxed, the right half's border its
// divider rule. Without it the trigger stands alone, as it does on every other surface.
// A project shows by its label and sits under its group (projects.json `label`, `group`); the Edit button sets both.
export function ProjectSwitcher({
    model,
    variant,
    joined = false,
}: {
    model: AgentsViewModel;
    variant: "bar" | "header";
    joined?: boolean;
}) {
    const agents = useAtomValue(model.agentsAtom);
    const filter = useAtomValue(model.projectFilterAtom);
    const surface = useAtomValue(model.surfaceAtom);
    const [open, setOpen] = useState(false);
    const [confirming, setConfirming] = useState<string | null>(null);
    // the open edit form's draft, one row at a time; null when no row is being edited
    const [draft, setDraft] = useState<ProjectDraft | null>(null);
    const saving = useRef(false);
    const rows = useAtomValue(projectListAtom);
    const sections = groupSwitcherProjects(switcherProjects(rows, projectsFromAgents(agents)));
    const groups = knownGroups(rows);
    const projectLabel = filter === "all" ? "All projects" : projectDisplayName(rows, filter);
    const copy = projectControlCopy(variant === "header" ? "cockpit" : surface, projectLabel, variant === "bar");
    const close = () => {
        setConfirming(null);
        setDraft(null);
        setOpen(false);
    };
    const edit = (p: SwitcherProject) => {
        setConfirming(null);
        setDraft(draftFor(p));
    };
    // the row re-sorts under its new name and group once the config comes back; a refused save keeps the form open
    const save = async () => {
        if (draft == null || saving.current) {
            return;
        }
        saving.current = true;
        try {
            await setProjectDisplay(draft.name, draft.label, draft.group);
            setDraft(null);
        } catch (e) {
            setDraft({ ...draft, error: String((e as Error)?.message ?? e) });
        } finally {
            saving.current = false;
        }
    };
    const cancelEdit = () => setDraft(null);
    const select = (v: string) => {
        globalStore.set(model.projectFilterAtom, v);
        close();
    };
    // a row's Overview, from whichever surface the switcher is on: it lands on Agent
    const overview = (name: string) => {
        showProjectOverview(name, model);
        close();
    };
    const remove = async (name: string) => {
        await removeProject(model, name);
        setConfirming(null);
    };
    // A grouped row sits 10px in from its heading. Editing swaps the row for the name box at the same height and folds
    // the rest of the form open under it.
    const renderRow = (p: SwitcherProject, grouped: boolean) => {
        const isEditing = draft?.name === p.name;
        return (
            <div key={p.name} className={grouped ? "pl-[10px]" : undefined}>
                <div className={cn("rounded", isEditing && "bg-surface-hover")}>
                    {isEditing ? (
                        <ProjectEditLine
                            project={p}
                            draft={draft}
                            setDraft={setDraft}
                            onSave={() => void save()}
                            onCancel={cancelEdit}
                        />
                    ) : (
                        renderLine(p)
                    )}
                    <AnimatePresence initial={false}>
                        {isEditing ? (
                            <ProjectEditFold
                                key="fold"
                                draft={draft}
                                setDraft={setDraft}
                                groups={groups}
                                onSave={() => void save()}
                                onCancel={cancelEdit}
                            />
                        ) : null}
                    </AnimatePresence>
                </div>
            </div>
        );
    };
    const renderLine = (p: SwitcherProject) => {
        return (
            <div
                className={cn(
                    "group flex items-center gap-2.5 rounded px-2 hover:bg-surface-hover",
                    filter === p.name && "bg-accent/10"
                )}
            >
                <button
                    type="button"
                    data-project-option={p.name}
                    onClick={() => select(p.name)}
                    title={p.label !== p.name ? p.name : undefined}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 py-2 text-left"
                >
                    <span
                        className={cn(
                            "h-2 w-2 shrink-0 rounded-[3px]",
                            p.askingCount > 0 ? "bg-warning" : "bg-success"
                        )}
                    />
                    <span className="flex-1 truncate text-[13px] font-medium text-secondary">{p.label}</span>
                    {p.askingCount > 0 ? (
                        <span className="text-[10.5px] font-semibold tabular-nums text-warning">{p.askingCount}</span>
                    ) : null}
                    <span className="text-[11px] tabular-nums text-muted">{p.agentCount}</span>
                </button>
                {confirming === p.name ? (
                    <span className="flex shrink-0 items-center gap-1">
                        <span className="text-[10.5px] font-medium text-muted">Remove?</span>
                        <button
                            type="button"
                            title="Confirm remove"
                            onClick={() => void remove(p.name)}
                            className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] text-error hover:bg-error/15"
                        >
                            <svg
                                width="13"
                                height="13"
                                viewBox="0 0 20 20"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            >
                                <polyline points="4 10 8 14 16 5" />
                            </svg>
                        </button>
                        <button
                            type="button"
                            title="Cancel"
                            onClick={() => setConfirming(null)}
                            className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[5px] text-muted hover:bg-surface-hover hover:text-primary"
                        >
                            <svg
                                width="13"
                                height="13"
                                viewBox="0 0 20 20"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.7"
                                strokeLinecap="round"
                            >
                                <line x1="5" y1="5" x2="15" y2="15" />
                                <line x1="15" y1="5" x2="5" y2="15" />
                            </svg>
                        </button>
                    </span>
                ) : (
                    <>
                        <button
                            type="button"
                            data-project-edit-open={p.name}
                            title="Rename or group"
                            aria-label={`Rename or group ${p.label}`}
                            onClick={() => edit(p)}
                            className={cn(ACTION_BUTTON, "hover:bg-surface-hover hover:text-primary")}
                        >
                            <Pencil size={12} strokeWidth={1.8} aria-hidden />
                        </button>
                        <button
                            type="button"
                            data-project-overview={p.name}
                            title="Open overview"
                            aria-label={`Open ${p.label} overview`}
                            onClick={() => overview(p.name)}
                            className={cn(ACTION_BUTTON, "hover:bg-surface-hover hover:text-primary")}
                        >
                            <LayoutDashboard size={13} strokeWidth={1.8} aria-hidden />
                        </button>
                        <button
                            type="button"
                            title="Remove project"
                            onClick={() => setConfirming(p.name)}
                            className={cn(ACTION_BUTTON, "hover:bg-error/15 hover:text-error")}
                        >
                            <svg
                                width="13"
                                height="13"
                                viewBox="0 0 20 20"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            >
                                <line x1="3.5" y1="5.5" x2="16.5" y2="5.5" />
                                <path d="M6 5.5V4h8v1.5" />
                                <path d="M5 5.5l0.8 10.5h8.4L15 5.5" />
                                <line x1="8.5" y1="8.5" x2="8.5" y2="13.5" />
                                <line x1="11.5" y1="8.5" x2="11.5" y2="13.5" />
                            </svg>
                        </button>
                    </>
                )}
            </div>
        );
    };
    // min-w-0 down the chain (this box, the button, its label): in the app bar's left part, which is the sidebar's width
    // while the sidebar shows, a long project name ends in an ellipsis and the buttons after it stay whole. Only the label
    // clips; the list below hangs from this box and is never inside an overflow
    return (
        <div className="relative min-w-0">
            <button
                type="button"
                data-project-switcher={variant}
                data-project-switcher-joined={joined ? "" : undefined}
                title={copy.title}
                aria-label={`${copy.title}: ${projectLabel}`}
                aria-haspopup="dialog"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className={cn(
                    "flex min-w-0 max-w-full cursor-pointer items-center gap-1.5",
                    variant === "bar"
                        ? joined
                            ? "h-[26px] rounded-l-sm rounded-r-none border border-r-0 border-edge-mid bg-surface-raised px-[7px] text-[13px] font-medium text-secondary hover:bg-surface-hover hover:text-primary"
                            : "rounded-sm px-[7px] py-1 text-[13px] font-medium text-secondary hover:bg-surface-hover hover:text-primary"
                        : "rounded border border-edge-mid bg-surface-raised px-2.5 py-1.5 text-[12px] font-medium text-muted-foreground hover:border-edge-strong"
                )}
            >
                <span className="min-w-0 truncate">{copy.label}</span>
                <ChevronDown size={12} aria-hidden className="shrink-0 text-muted" />
            </button>
            {open ? <div className="fixed inset-0 z-50" onClick={close} /> : null}
            <PopoverReveal
                open={open}
                origin="top left"
                className="absolute left-0 top-[calc(100%+7px)] z-[60] w-[296px] overflow-hidden rounded-lg border border-edge-strong frost shadow-popover"
            >
                <div className="px-3 pb-1.5 pt-[9px]">
                    <span className={cn(REGION_LABEL, "text-muted")}>Switch project</span>
                </div>
                <div data-project-switcher-list className="max-h-[46vh] overflow-y-auto px-1.5 pb-1.5">
                    <button
                        type="button"
                        data-project-option="all"
                        onClick={() => select("all")}
                        className={cn(
                            "flex w-full cursor-pointer items-center gap-2.5 rounded px-2 py-2 text-left hover:bg-surface-hover",
                            filter === "all" && "bg-accent/10"
                        )}
                    >
                        <span className="h-2 w-2 shrink-0 rounded-[3px] bg-muted" />
                        <span className="flex-1 truncate text-[13px] font-medium text-secondary">All projects</span>
                        <span className="text-[11px] tabular-nums text-muted">{agents.length}</span>
                        <span className={cn(ACTIONS_WIDTH, "shrink-0")} />
                    </button>
                    {sections.map((s) =>
                        s.group ? (
                            <div key={`group:${s.group}`} data-project-group={s.group} className="pt-1">
                                <div className="flex items-center gap-2.5 px-2 pb-0.5 pt-1.5">
                                    <span
                                        title={s.group}
                                        className="flex-1 truncate text-[11px] font-semibold text-muted"
                                    >
                                        {s.group}
                                    </span>
                                    <span className="text-[11px] tabular-nums text-muted">
                                        {s.projects.reduce((n, p) => n + p.agentCount, 0)}
                                    </span>
                                    <span className={cn(ACTIONS_WIDTH, "shrink-0")} />
                                </div>
                                {s.projects.map((p) => renderRow(p, true))}
                            </div>
                        ) : (
                            renderRow(s.projects[0], false)
                        )
                    )}
                </div>
                <button
                    type="button"
                    onClick={() => {
                        setOpen(false);
                        globalStore.set(model.newProjectOpenAtom, true);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 border-t border-border px-[15px] py-[11px] text-left text-accent-soft hover:bg-surface-hover"
                >
                    <Plus size={14} aria-hidden />
                    <span className="text-[12.5px] font-semibold">New project</span>
                </button>
            </PopoverReveal>
        </div>
    );
}
