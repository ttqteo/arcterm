// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New launcher's Tool pick (docs/superpowers/specs/2026-10-13-terminals-and-tools-design.md, "The New dialog"; the new
// look is docs/superpowers/specs/2026-12-17-new-agent-task-card-design.md, section 8): the tool list stands at the card's
// left, picked by letters with "All tools in Setup" last, and the picked tool's name, what it does, where it runs and the
// command it types are at its right. There is no Task, Flag or worktree toggle: a tool is a plain terminal that types its
// command at the first prompt (toolsstore openTool).

import { cn } from "@/util/util";
import { TriangleAlert } from "lucide-react";
import { useEffect, type RefObject } from "react";
import { toolAboutLine, toolRowNote } from "./launcher";
import { LAUNCHER_LABEL } from "./launcheragentfields";
import { rowTone } from "./launcherrows";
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

// The tool list, as the board `Tool` draws it: one lettered row per tool (name, and its category or why it cannot open at
// the right), with the loading or error text standing in the rows. The tools scroll; All tools in Setup stays pinned
// under them, as the list's last row. The list has no header of its own: the card around it says what it is.
export function ToolList({ tools, error, tool, focused, listRef, onFocus, onBlur, onPick, onAll }: ToolListProps) {
    useEffect(() => {
        listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
    }, [tool?.id, listRef]);
    return (
        <div className="flex min-h-0 flex-1 flex-col gap-px">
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
                    error != null ? (
                        <span
                            role="alert"
                            data-launcher-tool-status
                            className="flex items-start gap-2 px-2.5 py-[7px] text-[12.5px] leading-[1.5] text-error"
                        >
                            <TriangleAlert size={13} strokeWidth={1.9} aria-hidden className="mt-[3px] shrink-0" />
                            <span className="min-w-0 [overflow-wrap:anywhere]">
                                Could not read the tool list: {error}
                            </span>
                        </span>
                    ) : (
                        <span data-launcher-tool-status className="px-2.5 py-[7px] text-[12.5px] text-muted">
                            Reading the tool list…
                        </span>
                    )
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
                                className={cn(rowTone(selected, focused), "h-[30px] shrink-0 gap-[10px] px-2.5")}
                            >
                                {/* the letter, bare as the project list's digit: it brightens while the list has focus */}
                                <span
                                    aria-hidden
                                    className={cn(
                                        "w-2 shrink-0 font-mono text-[10px] font-normal",
                                        focused ? "text-secondary" : "text-muted"
                                    )}
                                >
                                    {letterOf(i)}
                                </span>
                                <span
                                    className={cn(
                                        "min-w-0 flex-1 truncate text-[13px]",
                                        selected ? "font-semibold text-primary" : "text-secondary"
                                    )}
                                >
                                    {t.name}
                                </span>
                                <span className="min-w-0 max-w-[50%] shrink-0 truncate text-[11px] font-normal text-muted">
                                    {toolRowNote(t)}
                                </span>
                            </div>
                        );
                    })
                )}
            </div>
            <button
                type="button"
                data-launcher-tool-all
                onClick={onAll}
                className="flex h-[30px] shrink-0 cursor-pointer items-center gap-[10px] rounded-[7px] px-2.5 text-left text-[13px] text-accent-soft hover:bg-surface-hover hover:text-accent"
            >
                {/* the letters' room, empty, so the name lines up with the tools' */}
                <span aria-hidden className="w-2 shrink-0" />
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

// What the picked tool is, at the card's right: its name, what it does, where it runs, and under them the command it
// types, as a strip at the foot. With no tool on show (the list still reading, or it failed) one muted line says so and
// there is no command.
function ToolDetail({ tool, atHome }: ToolFieldsProps) {
    if (tool == null) {
        return (
            <span data-launcher-tool-about className="text-[12.5px] text-muted">
                Pick a tool to read what it does.
            </span>
        );
    }
    return (
        <>
            <div data-launcher-tool-about className="flex flex-col gap-1.5">
                <span className="text-[15px] font-semibold text-primary">{tool.name}</span>
                <span className="text-[13px] leading-[1.5] text-secondary">{tool.purpose}</span>
                <span className="text-[12px] leading-[1.5] text-muted">{toolAboutLine(tool, atHome)}</span>
            </div>
            <div
                data-launcher-tool-command
                className="mt-auto flex min-h-[34px] shrink-0 items-center gap-2 rounded-[8px] bg-surface-code px-3 font-mono text-[12px] text-secondary"
            >
                <span className="font-semibold text-success">›</span>
                <span className="min-w-0 flex-1 truncate">{toolCommandLine(tool)}</span>
            </div>
        </>
    );
}

// The card's body for a Tool (launchercard.tsx), as the board `Tool` draws it: the list at its left (the dialog's `third`
// column, where the tools were), the picked tool at its right. Each side scrolls on its own, so a short dialog never cuts
// the button row.
export function ToolCardBody({ atHome, ...list }: ToolListProps & { atHome: boolean }) {
    return (
        <div className="flex min-h-0 min-w-0 flex-1">
            <div data-launcher-column="third" className="flex min-h-0 w-[232px] shrink-0 flex-col p-2">
                <ToolList {...list} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5 overflow-y-auto pb-2.5 pl-2 pr-4 pt-3.5">
                <ToolDetail tool={list.tool} atHome={atHome} />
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
