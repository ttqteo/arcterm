// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New launcher's project list (docs/superpowers/specs/2026-12-17-new-agent-task-card-design.md, section 2): the dialog's
// right column, 226px wide. One project per row, its digit, its name (the path in the tooltip), a green dot and the count of
// awake agents; the picked row is grey. "N more" is the last of the rows and opens the search, as the magnifier and / do. No
// folder (0) stands alone at the column's foot under a thin rule. With no project the column says so and offers Register a
// project. The list scrolls inside the column; the picked row stays in view (the dialog scrolls it). While the agent has
// past sessions in the picked project, its row ends in a › that opens the resume step there, as → does.
//
// The column is one radio group with a roving focus (the dialog's zone "project"): its own focus is the keyboard's, and
// the picked row of a focused list shows it with an inset ring. Which projects show (projectChips), the filter and the
// digits are the dialog's (launcher.ts); this file draws them.

import { cn } from "@/util/util";
import { ChevronRight, FolderMinus, Search } from "lucide-react";
import type { FocusEvent, RefObject } from "react";
import { CHIP_PROJECTS, HOME_PICK, NO_FOLDER_LABEL } from "./launcher";
import { ChipDigit, ColumnLabel, digitOf, FilterLine } from "./launcherrows";
import type { ProjectRow } from "./projectsstore";

interface LauncherProjectsProps {
    // the projects on show (projectChips) and how many the search holds besides
    shown: ProjectRow[];
    more: number;
    // the picked row's key: a project's name, or HOME_PICK
    pickKey: string;
    // No folder is picked
    atHome: boolean;
    // No folder is offered and matches the filter
    homeShown: boolean;
    // the No folder path, for its tooltip
    noFolder: string;
    // awake agents per project name
    live: ReadonlyMap<string, number>;
    // the list holds the keyboard (the dialog's zone), so its picked row is the cursor and the digits light
    focused: boolean;
    // the registered projects the filter runs over, and how many it leaves
    total: number;
    matching: number;
    filter: string;
    // the search box is open
    searching: boolean;
    // a tool that runs in its own folder uses no project: the list dims and says so
    ownFolderTool: string | null;
    listRef: RefObject<HTMLDivElement>;
    onPick: (key: string) => void;
    // the agent has past sessions in the picked project: its row offers the resume step (›)
    resumeOffered: boolean;
    onResume: () => void;
    onFocus: () => void;
    // focus left the column for good
    onLeave: () => void;
    onFilter: (query: string) => void;
    onOpenSearch: () => void;
    onCloseSearch: () => void;
    onRegister: () => void;
}

// the column's rows, one look: the board's 32px row, its digit at the left and what the row ends in at the right
function rowTone(selected: boolean, focused: boolean): string {
    return cn(
        "flex h-8 w-full min-w-0 shrink-0 cursor-pointer items-center gap-2.5 rounded-[7px] px-2.5 text-left text-[13px]",
        selected
            ? "bg-surface-selected font-semibold text-primary"
            : "text-secondary hover:bg-surface-hover hover:text-primary",
        // the picked row of the focused list is the keyboard's cursor
        selected && focused && "ring-1 ring-inset ring-accent-700"
    );
}

export function LauncherProjects({
    shown,
    more,
    pickKey,
    atHome,
    homeShown,
    noFolder,
    live,
    focused,
    total,
    matching,
    filter,
    searching,
    ownFolderTool,
    listRef,
    onPick,
    resumeOffered,
    onResume,
    onFocus,
    onLeave,
    onFilter,
    onOpenSearch,
    onCloseSearch,
    onRegister,
}: LauncherProjectsProps) {
    const ownFolder = ownFolderTool != null;
    const searchOpen = searching && !ownFolder;
    return (
        <div
            ref={listRef}
            role="radiogroup"
            aria-label="Project"
            tabIndex={0}
            data-launcher-column="project"
            onFocus={onFocus}
            onBlur={(e: FocusEvent<HTMLDivElement>) => {
                // focus moving inside the group (onto its search box, off it, onto a row's click) keeps the filter: the
                // box is the group's own
                if (e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    return;
                }
                onLeave();
            }}
            className="flex min-h-0 flex-1 flex-col gap-1.5 px-2 pb-3 outline-none"
        >
            {searchOpen ? (
                <ColumnLabel
                    label="Project"
                    focused={focused}
                    search={{
                        column: "project",
                        open: true,
                        query: filter,
                        hint: `${matching} of ${total}`,
                        label: "Search projects",
                        onOpen: onOpenSearch,
                        onChange: onFilter,
                        onClose: onCloseSearch,
                        // the group itself has focus; its picked row is the cursor
                        onDown: () => listRef.current?.focus(),
                    }}
                />
            ) : (
                <div className="flex h-7 shrink-0 items-center pl-2.5 pr-0.5 text-[12.5px] text-muted">
                    <span className={cn("flex-1", focused && "text-secondary")}>Project</span>
                    {ownFolder ? null : (
                        // no Tab stop: the keyboard has /
                        <button
                            type="button"
                            tabIndex={-1}
                            aria-label="Search projects"
                            title="Search projects (/)"
                            data-launcher-search-open="project"
                            onClick={onOpenSearch}
                            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-[7px] text-ink-mid hover:bg-surface-hover hover:text-primary"
                        >
                            <Search size={14} strokeWidth={1.9} />
                        </button>
                    )}
                </div>
            )}
            {!searchOpen && filter !== "" ? (
                <FilterLine query={filter} shown={matching} total={total} attr="data-launcher-filter" />
            ) : null}
            {ownFolder ? (
                <div data-launcher-project-unused className="px-2.5 pb-1 text-[11.5px] leading-normal text-muted">
                    Not used: {ownFolderTool} runs in its own folder.
                </div>
            ) : null}
            {total === 0 ? (
                <div className="flex flex-col items-start gap-2.5 px-2.5 py-1">
                    <span data-launcher-empty className="text-[12.5px] leading-normal text-ink-mid">
                        No projects yet. Agents and runs start in a project folder.
                    </span>
                    <button
                        type="button"
                        onClick={onRegister}
                        className="h-7 cursor-pointer rounded-[7px] border border-accent/30 bg-accentbg px-2.5 text-[12.5px] font-semibold text-accent-soft hover:bg-accent/20"
                    >
                        Register a project
                    </button>
                </div>
            ) : (
                // the rows scroll inside the column, so a long list never makes the dialog taller than the window
                <div className={cn("flex min-h-0 flex-col gap-px overflow-y-auto", ownFolder && "opacity-40")}>
                    {shown.map((p, i) => {
                        const selected = p.name === pickKey;
                        const count = live.get(p.name) ?? 0;
                        return (
                            <div
                                key={p.name}
                                role="radio"
                                aria-checked={selected}
                                data-project-row={p.name}
                                title={p.path}
                                onClick={() => onPick(p.name)}
                                className={rowTone(selected, focused)}
                            >
                                <ChipDigit k={i < CHIP_PROJECTS ? digitOf(i) : ""} lit={focused} />
                                <span className="min-w-0 flex-1 truncate">{p.label || p.name}</span>
                                {count > 0 ? (
                                    <span
                                        data-launcher-live={count}
                                        title={`${count} agent${count === 1 ? "" : "s"} running here`}
                                        className="flex shrink-0 items-center gap-[5px] text-[11.5px] font-medium tabular-nums text-success"
                                    >
                                        <span className="h-1.5 w-1.5 rounded-full bg-success" />
                                        {count}
                                    </span>
                                ) : null}
                                {selected && resumeOffered && !ownFolder ? (
                                    // no Tab stop: the keyboard has →
                                    <button
                                        type="button"
                                        tabIndex={-1}
                                        aria-label="Resume a past session here"
                                        title="Resume a past session here (→)"
                                        data-launcher-project-resume={p.name}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onResume();
                                        }}
                                        className="-mr-1.5 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-ink-mid hover:bg-surface-hover hover:text-primary"
                                    >
                                        <ChevronRight size={14} strokeWidth={1.9} />
                                    </button>
                                ) : null}
                            </div>
                        );
                    })}
                    {more > 0 ? (
                        <button
                            type="button"
                            tabIndex={-1}
                            data-launcher-more-projects={more}
                            title="Search every project (/)"
                            onClick={onOpenSearch}
                            className={cn(rowTone(false, false), "font-normal text-muted")}
                        >
                            <span aria-hidden className="w-2 shrink-0 font-mono text-[10px] text-ink-faint">
                                /
                            </span>
                            {more} more
                        </button>
                    ) : null}
                    {shown.length === 0 && filter !== "" ? (
                        <span data-launcher-nomatch className="px-2.5 py-1.5 text-[12px] text-muted">
                            No project matches “{filter}”. Esc clears the filter.
                        </span>
                    ) : null}
                </div>
            )}
            <div className="min-h-0 flex-1" />
            {homeShown ? (
                // No folder is no project: it stands alone at the foot, under a rule. 0 in place of a digit, so a project
                // added never moves it; its own data attribute, since No folder is no registered project. Its folder is in
                // the tooltip, as a project's path is
                <div className="shrink-0 border-t border-border pt-1.5">
                    <div
                        role="radio"
                        aria-checked={atHome}
                        data-launcher-home
                        title={`${noFolder}: no project, an empty folder of its own`}
                        onClick={() => onPick(HOME_PICK)}
                        className={rowTone(atHome, focused)}
                    >
                        <ChipDigit k="0" lit={focused} />
                        <span className="min-w-0 flex-1 truncate">{NO_FOLDER_LABEL}</span>
                        <FolderMinus size={14} strokeWidth={1.9} className="shrink-0" />
                    </div>
                </div>
            ) : null}
        </div>
    );
}
