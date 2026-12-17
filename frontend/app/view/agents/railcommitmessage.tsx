// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The selected commit's whole message on the rail's Changes tab: its row cuts the subject and has no room for the body.

import { useClamped } from "@/app/element/useclamped";
import { cn } from "@/util/util";
import { useRef, useState } from "react";

// four lines, then Show more. The caller keys it by sha, so another commit starts folded
export function RailCommitMessage({ subject, body }: { subject: string; body?: string }) {
    const [open, setOpen] = useState(false);
    const textRef = useRef<HTMLDivElement>(null);
    const clamped = useClamped(textRef, !open);
    return (
        <div
            data-rail-commit-text
            className="mb-[8px] rounded-[8px] border border-border bg-surface px-[10px] py-[7px] text-[11.5px] leading-[1.5]"
        >
            <div
                ref={textRef}
                className={cn("whitespace-pre-wrap text-secondary [overflow-wrap:anywhere]", !open && "line-clamp-4")}
            >
                <span className="font-semibold text-ink-hi">{subject}</span>
                {body ? `\n${body}` : null}
            </div>
            {clamped ? (
                <button
                    type="button"
                    data-rail-commit-text-toggle
                    aria-expanded={open}
                    onClick={() => setOpen(!open)}
                    className="-ml-[6px] mt-[2px] cursor-pointer rounded-[6px] px-[6px] py-[2px] text-[11px] font-semibold text-accent-soft hover:bg-surface-hover"
                >
                    {open ? "Show less" : "Show more"}
                </button>
            ) : null}
        </div>
    );
}
