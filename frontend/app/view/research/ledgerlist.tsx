// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { cn } from "@/util/util";
import { TriangleAlert } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";
import { gapText, moveSelection, rowStatus, type Row, type Selection, type Tone } from "./ledgermodel";
import { dayMonth } from "./ledgertime";

const TONE_TEXT: Record<Tone, string> = {
    success: "text-success",
    error: "text-error-soft",
    muted: "text-muted",
    warning: "text-warning-soft",
};

export function WarningLine({ children, ...hooks }: { children: React.ReactNode } & Record<`data-${string}`, string>) {
    return (
        <div {...hooks} className="flex items-start gap-[7px] text-[12px] leading-[1.4] text-warning-soft">
            <TriangleAlert size={13} aria-hidden="true" className="mt-[2px] flex-none text-warning" />
            <span className="min-w-0">{children}</span>
        </div>
    );
}

/** a register's headings with no entry, and the registers that cannot be read */
export function Troubles({ gaps, problems }: { gaps: ResearchGap[]; problems: string[] }) {
    return (
        <div className="flex flex-col gap-[8px]">
            {gaps.map((gap) => (
                <WarningLine key={`${gap.file}:${gap.id}`} data-ledger-gap={gap.id}>
                    {gapText(gap)}
                </WarningLine>
            ))}
            {problems.map((problem) => (
                <WarningLine key={problem} data-ledger-problem="">
                    {problem}
                </WarningLine>
            ))}
        </div>
    );
}

export type LedgerListProps = {
    rows: Row[];
    gaps: ResearchGap[];
    problems: string[];
    selected: string | null;
    onSelect: (selection: Selection) => void;
};

export function LedgerList({ rows, gaps, problems, selected, onSelect }: LedgerListProps) {
    const listRef = useRef<HTMLDivElement>(null);
    const keys = rows.map((r) => r.key);

    const onKeyDown = (event: KeyboardEvent) => {
        const next = moveSelection(keys, selected ?? "", event.key);
        if (next == null || event.ctrlKey || event.altKey || event.metaKey) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        onSelect(next);
        listRef.current?.children[next.index]?.scrollIntoView({ block: "nearest" });
    };

    return (
        <div className="flex w-[196px] flex-none flex-col gap-[4px] overflow-y-auto border-r border-border px-[8px] py-[10px] @max-[560px]:w-full @max-[560px]:overflow-visible @max-[560px]:border-r-0 @max-[560px]:border-b">
            <div
                ref={listRef}
                role="listbox"
                aria-label="Experiments"
                aria-activedescendant={selected == null ? undefined : `ledger-row-${selected}`}
                tabIndex={0}
                data-owns-keys
                onKeyDown={onKeyDown}
                className="group/list flex flex-col gap-[2px] focus-visible:outline-none"
            >
                {rows.map(({ key, experiment }, index) => {
                    const status = rowStatus(experiment);
                    const on = key === selected;
                    return (
                        <div
                            key={key}
                            id={`ledger-row-${key}`}
                            role="option"
                            aria-selected={on}
                            data-ledger-row={experiment.id}
                            data-ledger-row-state={status.state}
                            onClick={() => onSelect({ id: key, index })}
                            className={cn(
                                "flex cursor-pointer flex-col gap-[3px] rounded-[8px] px-[10px] py-[8px]",
                                on
                                    ? "bg-surface-selected group-focus-visible/list:ring-2 group-focus-visible/list:ring-accent group-focus-visible/list:ring-inset"
                                    : "hover:bg-surface-hover"
                            )}
                        >
                            <div className="flex items-baseline gap-[8px] tabular-nums">
                                <span className="min-w-0 text-[13px] font-semibold">{experiment.id}</span>
                                {!!experiment.dayts && (
                                    <span className="ml-auto flex-none text-[11.5px] text-muted">
                                        {dayMonth(experiment.dayts)}
                                    </span>
                                )}
                            </div>
                            <span className="text-[12.5px] leading-[1.35] text-secondary">{experiment.title}</span>
                            <span data-ledger-row-status className={cn("text-[12px]", TONE_TEXT[status.tone])}>
                                {status.text}
                            </span>
                        </div>
                    );
                })}
            </div>
            {(gaps.length > 0 || problems.length > 0) && (
                <div className="mt-[4px] border-t border-border px-[10px] py-[9px]">
                    <Troubles gaps={gaps} problems={problems} />
                </div>
            )}
        </div>
    );
}
