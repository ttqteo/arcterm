// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New launcher's Tool pick (docs/superpowers/specs/2026-10-13-terminals-and-tools-design.md, "The New dialog"): the
// Tool list is the dialog's third column, where an agent has its sessions, picked by letters; below the columns an About
// card and the command the tool runs. There is no Task, Flag or worktree toggle: a tool is a plain terminal that types
// its command at the first prompt (toolsstore openTool).

import { cn } from "@/util/util";
import { useEffect, type RefObject } from "react";
import { toolAboutLine, toolRowNote } from "./launcher";
import { LAUNCHER_LABEL } from "./launcheragentfields";
import { ColumnLabel, rowTone } from "./launcherrows";
import { toolCommandLine } from "./toolsmodel";

export interface ToolListProps {
    // the tools in pickerOrder; null until the first status read lands
    tools: ToolStatus[] | null;
    // why the status could not be read, while there is nothing to list
    error: string | null;
    // the tool on show
    tool: ToolStatus | null;
    // the list has focus, so its pick is the keyboard's cursor (the dialog's zone)
    focused: boolean;
    listRef: RefObject<HTMLDivElement>;
    onFocus: () => void;
    onBlur: () => void;
    onPick: (id: string) => void;
    // All tools in Setup
    onAll: () => void;
}

// a row's letter; the list can run past z, and a row with no letter is reached by the arrows and the mouse
function letterOf(i: number): string {
    return i < 26 ? String.fromCharCode(97 + i) : "";
}

// The third column: the tools scroll, All tools in Setup stays pinned under them
export function ToolList({ tools, error, tool, focused, listRef, onFocus, onBlur, onPick, onAll }: ToolListProps) {
    useEffect(() => {
        listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
    }, [tool?.id, listRef]);
    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <ColumnLabel label="Tool" hint={focused ? "a–z · ↑↓" : ""} focused={focused} />
            <div
                ref={listRef}
                role="listbox"
                aria-label="Tool"
                tabIndex={0}
                data-launcher-tool-list
                onFocus={onFocus}
                onBlur={onBlur}
                className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto outline-none"
            >
                {tools == null ? (
                    <span
                        data-launcher-tool-status
                        className={cn("px-2 py-[7px] text-[12px]", error != null ? "text-error" : "text-muted")}
                    >
                        {error != null ? `Could not read the tool list: ${error}` : "Reading the tool list…"}
                    </span>
                ) : (
                    tools.map((t, i) => {
                        const selected = t.id === tool?.id;
                        return (
                            <div
                                key={t.id}
                                role="option"
                                aria-selected={selected}
                                data-launcher-tool={t.id}
                                onClick={() => onPick(t.id)}
                                className={cn(rowTone(selected, focused), "shrink-0 gap-[10px] py-2")}
                            >
                                <span
                                    aria-hidden
                                    className={cn(
                                        "w-[18px] shrink-0 text-center font-mono text-[10.5px]",
                                        focused ? "text-ink-hi" : "text-muted"
                                    )}
                                >
                                    {letterOf(i)}
                                </span>
                                <span
                                    className={cn(
                                        "min-w-0 truncate text-[12.5px]",
                                        selected ? "font-semibold text-primary" : "text-muted-foreground"
                                    )}
                                >
                                    {t.name}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-right text-[11px] text-muted">
                                    {toolRowNote(t)}
                                </span>
                            </div>
                        );
                    })
                )}
            </div>
            <div aria-hidden className="mx-2 my-1 h-px shrink-0 bg-border" />
            <button
                type="button"
                data-launcher-tool-all
                onClick={onAll}
                className="flex shrink-0 cursor-pointer items-center rounded-[7px] py-2 pl-[36px] pr-2 text-left text-[12.5px] text-accent-soft hover:bg-surface-hover hover:text-accent"
            >
                All tools in Setup
            </button>
        </div>
    );
}

interface ToolFieldsProps {
    // the tool on show
    tool: ToolStatus | null;
    // Home is picked, so the tool runs in the home folder
    atHome: boolean;
}

// The card's body for a Tool (launchercard.tsx): the list at its left, what the picked tool is and the command it runs at
// its right. The list sits in the dialog's `third` column, where it was; it and its About text and command are the parts
// the columns and ToolFields below hold, side by side.
export function ToolCardBody({ atHome, ...list }: ToolListProps & { atHome: boolean }) {
    return (
        <div className="flex min-h-0 min-w-0 flex-1">
            <div data-launcher-column="third" className="flex min-h-0 w-[232px] shrink-0 flex-col p-2">
                <ToolList {...list} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto py-3 pl-2 pr-4">
                <ToolFields tool={list.tool} atHome={atHome} />
            </div>
        </div>
    );
}

// Below the columns: what the picked tool is, and the command it runs
export function ToolFields({ tool, atHome }: ToolFieldsProps) {
    return (
        <>
            <div className="flex flex-col gap-2">
                <span className={LAUNCHER_LABEL}>About</span>
                <div
                    data-launcher-tool-about
                    className="flex flex-col gap-1.5 rounded-[8px] border border-edge-mid bg-surface px-[14px] py-3"
                >
                    {tool != null ? (
                        <>
                            <span className="text-[13px] font-semibold text-primary">{tool.name}</span>
                            <span className="text-[12.5px] leading-[18px] text-secondary">{tool.purpose}</span>
                            <span className="text-[12px] leading-[17px] text-muted">{toolAboutLine(tool, atHome)}</span>
                        </>
                    ) : (
                        <span className="text-[12px] text-muted">Pick a tool to read what it does.</span>
                    )}
                </div>
            </div>
            <div className="flex flex-col gap-2">
                <span className={LAUNCHER_LABEL}>Command</span>
                <div
                    data-launcher-tool-command
                    className="flex min-h-[36px] items-center gap-2 rounded-[8px] border border-edge-mid bg-surface px-3"
                >
                    <span className="font-mono text-[12.5px] font-semibold text-success">›</span>
                    <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-secondary">
                        {tool != null ? toolCommandLine(tool) : ""}
                    </span>
                </div>
            </div>
        </>
    );
}
