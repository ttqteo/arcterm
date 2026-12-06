// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The details rail's two label levels, on the Jarvis brief scale: a section heading, and the muted label under it; and
// the session breakdown's part heading with the parts' two small buttons.

import { REGION_LABEL } from "@/app/view/jarvis/briefstyle";
import { cn } from "@/util/util";

export function SectionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
    return <h3 className={cn(REGION_LABEL, "text-ink-mid", className)}>{children}</h3>;
}

export function SubLabel({ children, className }: { children: React.ReactNode; className?: string }) {
    return <span className={cn(REGION_LABEL, "text-muted", className)}>{children}</span>;
}

// a breakdown part's heading: its label, a rule and one figure
export function PartHeading({ label, figure, className }: { label: string; figure: string; className?: string }) {
    return (
        <div data-rail-part-heading={label} className={cn("flex items-center gap-[8px]", className)}>
            <SubLabel>{label}</SubLabel>
            <div className="h-px flex-1 bg-edge-faint" />
            <span className="text-[10.5px] tabular-nums text-muted">{figure}</span>
        </div>
    );
}

// a part's text button (Refresh)
export const PART_BTN =
    "flex-none cursor-pointer rounded-[6px] px-[6px] py-[2px] text-[10.5px] font-semibold text-accent-soft hover:bg-surface-hover disabled:cursor-default disabled:text-muted disabled:hover:bg-transparent";

// DESIGN.md's secondary button
export const PART_SECONDARY_BTN =
    "w-fit cursor-pointer rounded-[6px] border border-edge-mid bg-surface-raised px-[10px] py-[4px] text-[11.5px] font-medium text-muted hover:border-edge-strong hover:bg-surface-hover disabled:cursor-default disabled:hover:border-edge-mid disabled:hover:bg-surface-raised";
