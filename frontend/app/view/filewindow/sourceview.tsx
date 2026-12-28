// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The file window's Source: the file as coloured lines with their numbers, drawn here where the File tab loads Monaco
// (this page never does). Every line is in the DOM, so the shared find bar (DocFindBar) finds over it as it does over
// a Preview: the scroller is a [data-md-doc], and the line numbers are `select-none`, which the bar skips and a copy
// leaves out. The line a link named is marked as the File tab marks it (a grey fill, an accent mark at the edge, both
// fading after a moment: linehit.ts) and scrolled to the middle once per open; Back, Forward and the view switch come back
// to where the reader left it instead (filescroll.ts).

import type { FileRef } from "@/app/view/agents/agentrailtabs";
import { keepPlace, restorePlace } from "@/app/view/agents/filescroll";
import { useLineHit } from "@/app/view/agents/linehit";
import { cn } from "@/util/util";
import { useLayoutEffect, useMemo, useRef } from "react";
import { sourceLines } from "./sourcelines";

// the line a link named: a grey fill (selection is grey, DESIGN.md) and an accent mark at the edge
const HIT_LINE = "bg-surface-hover";
const HIT_MARK = "border-accent";
const HIT_FADE = "transition-colors duration-300 motion-reduce:transition-none";

export function SourceView({
    fileRef,
    abs,
    text,
    line,
    wrap,
}: {
    /** this open of the file: its mark is timed once for it */
    fileRef: FileRef;
    abs: string;
    text: string;
    /** the line to mark and centre, 1-based; absent, the top */
    line?: number;
    wrap: boolean;
}) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const lines = useMemo(() => sourceLines(text, abs), [text, abs]);
    const hit = line != null && line >= 1 ? line : null;
    const lit = useLineHit(hit != null ? fileRef : null);
    // once per open: the file read again (the text changing) keeps the reader's place
    useLayoutEffect(() => {
        const scroller = scrollRef.current;
        if (scroller == null || restorePlace(scroller, fileRef, "source")) {
            return;
        }
        const row = hit == null ? null : scroller.querySelector<HTMLElement>("[data-src-hit]");
        if (row == null) {
            return;
        }
        const box = row.getBoundingClientRect();
        const view = scroller.getBoundingClientRect();
        scroller.scrollTop += box.top - view.top - (view.height - box.height) / 2;
    }, [abs, hit, fileRef]);
    // the gutter is as wide as the last number, plus its padding
    const gutter = `${String(lines.length).length + 3}ch`;
    return (
        <div
            ref={scrollRef}
            onScroll={(e) => keepPlace(e.currentTarget, fileRef, "source")}
            data-md-doc
            data-file-source={abs}
            data-wrap={wrap ? "on" : "off"}
            tabIndex={-1}
            className="min-h-0 flex-1 overflow-auto bg-surface-code py-2 font-mono text-[12px] leading-[1.5] text-secondary outline-none"
        >
            {/* no wrap: every row as wide as the longest line, so a marked row's fill runs the whole way */}
            <div className={cn(!wrap && "w-max min-w-full")}>
                {lines.map((tokens, i) => {
                    const n = i + 1;
                    const isHit = n === hit;
                    const marked = isHit && lit;
                    return (
                        <div
                            key={i}
                            data-src-line={n}
                            data-src-hit={isHit ? "" : undefined}
                            className={cn(
                                "flex border-l-2",
                                isHit && HIT_FADE,
                                marked ? cn(HIT_LINE, HIT_MARK) : "border-transparent"
                            )}
                        >
                            <span
                                aria-hidden
                                style={{ minWidth: gutter }}
                                className={cn(
                                    "sticky left-0 flex-none select-none pl-2 pr-3 text-right text-ink-faint",
                                    isHit && HIT_FADE,
                                    marked ? HIT_LINE : "bg-surface-code"
                                )}
                            >
                                {n}
                            </span>
                            <span
                                className={cn(
                                    "min-w-0 flex-1 pr-3.5",
                                    wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre"
                                )}
                            >
                                {tokens.map((tk, k) => (
                                    <span key={k} className={tk.cls}>
                                        {tk.t}
                                    </span>
                                ))}
                            </span>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
