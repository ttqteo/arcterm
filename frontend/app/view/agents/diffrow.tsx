// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// One numbered diff row, as the rail's Changes tab draws it (diffhunks.tsx), with its line number on each side where the
// card is wide enough for two. Ported from the kaeltran16 fork, where it lives in tooldetailbody.tsx beside the transcript's
// own diffs.

import { cn } from "@/util/util";
import { Plus } from "lucide-react";
import { memo, useState } from "react";
import type { DiffLine } from "./agentsviewmodel";
import type { CommentSide } from "./diffcomments";
import type { CodeToken } from "./highlight";

export const CODE_TEXT = "text-[12.5px]";

// the tokens of a line do not change with the row's hover, so a row that redraws for one does not tokenize again
const HighlightedCode = memo(function HighlightedCode({ tokens }: { tokens: CodeToken[] }) {
    return (
        <>
            {tokens.map((tk, k) => (
                <span key={k} className={tk.cls}>
                    {tk.t}
                </span>
            ))}
        </>
    );
});

// What makes a row commentable (the rail's comment layer): the line it anchors a comment to, and how the + on its
// number and a drag over numbers reach the layer.
export interface RowCommenting {
    // the row's place: the hunk it is in and its index there
    hunk: number;
    row: number;
    side: CommentSide;
    line: number;
    // a note or the open draft covers this row
    marked: boolean;
    // the + was clicked: comment on this row alone
    onAdd: () => void;
    // the pointer went down on the +: a drag over other rows may follow
    onDragStart: () => void;
    // the pointer reached this row, which a drag in progress extends to
    onDragEnter: () => void;
}

// The shared diff look (tailwindsetup.css) marks the side. The gutter holds the line's number: the new side's, and in a
// narrow card a removed line's old one. A wide card (its container, 460px) has the old side's in a column of its own.
export function DiffRow({
    line,
    tokens,
    twoNumbers,
    wrap,
    cited,
    commenting,
}: {
    line: DiffLine;
    // its text in colour (highlight.ts highlightRows)
    tokens: CodeToken[];
    // the file has an old side: a new file's rows keep the one column at any width
    twoNumbers: boolean;
    wrap: string;
    // the row of the line a citation names: its number draws bold in accent-soft, the band is the diff's own
    cited?: boolean;
    // with it the row carries its side and line, draws a + on its number under the pointer, and a mark at its edge
    // while a note covers it; without it the row is as it always was
    commenting?: RowCommenting;
}) {
    const [hovered, setHovered] = useState(false);
    const tint = line.sign === "+" ? "diff-line-added" : line.sign === "-" ? "diff-line-removed" : undefined;
    return (
        <div
            data-diff-line={line.sign}
            data-diff-cited={cited || undefined}
            data-line-side={commenting?.side}
            data-line-no={commenting?.line}
            data-row={commenting?.row}
            data-comment-marked={commenting?.marked || undefined}
            onPointerEnter={
                commenting == null
                    ? undefined
                    : () => {
                          setHovered(true);
                          commenting.onDragEnter();
                      }
            }
            onPointerLeave={commenting == null ? undefined : () => setHovered(false)}
            className={cn("flex pl-[3px] font-mono leading-[1.6]", CODE_TEXT, tint, commenting != null && "relative")}
        >
            {/* a bar over the row's edge, as the Diff surface marks a commented range: the added and removed rows draw
                their own edge with an unlayered box-shadow, which a utility cannot override */}
            {commenting?.marked ? (
                <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-accent" />
            ) : null}
            {twoNumbers ? (
                <span
                    data-diff-old-no
                    className="hidden w-[40px] shrink-0 select-none pr-2 text-right text-ink-faint @[460px]:block"
                >
                    {line.oldNo}
                </span>
            ) : null}
            <span
                data-diff-no
                className={cn(
                    "w-[42px] shrink-0 select-none pr-3.5 text-right",
                    cited ? "font-bold text-accent-soft" : "text-ink-faint",
                    commenting != null && "relative"
                )}
            >
                {line.newNo ?? <span className={cn(twoNumbers && "@[460px]:hidden")}>{line.oldNo}</span>}
                {commenting != null && hovered ? (
                    <button
                        type="button"
                        data-rail-comment-add={commenting.line}
                        // a drag over other rows ends elsewhere and fires no click here; one that ends on this row is
                        // this click. Never a tab stop: the keyboard comments with `m` on selected rows
                        tabIndex={-1}
                        title={`Comment on line ${commenting.line}`}
                        aria-label={`Comment on line ${commenting.line}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onPointerDown={(e) => {
                            if (e.button === 0) {
                                commenting.onDragStart();
                            }
                        }}
                        onClick={commenting.onAdd}
                        className="absolute left-[2px] top-1/2 flex h-[16px] w-[16px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-[4px] bg-accent text-background hover:bg-accenthover"
                    >
                        <Plus size={12} strokeWidth={3} aria-hidden />
                    </button>
                ) : null}
            </span>
            {/* the gutter stays put, so a wrapped line hangs under its own text */}
            <span data-diff-code={commenting != null ? "" : undefined} className={cn("min-w-0 pr-3.5", wrap)}>
                <HighlightedCode tokens={tokens} />
            </span>
        </div>
    );
}
