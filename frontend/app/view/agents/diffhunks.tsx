// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A file's diff hunks as the rail's Changes tab draws them: each hunk a `⋯` label row
// (the function git names) over its numbered rows.

import { cn } from "@/util/util";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { DiffRow } from "./diffrow";
import { isCitedRow, type ChangesHunk } from "./railchangesmodel";
import { clampRow, rowAnchor } from "./railcomments";

// as the transcript's inline panels: a long line wraps inside its row rather than scrolling sideways
const ROW_WRAP = "whitespace-pre-wrap break-words";

export const DIFF_NOTES: Record<"binary" | "whitespace" | "toolarge" | "empty", string> = {
    binary: "Binary file",
    whitespace: "Only whitespace changed",
    toolarge: "Too large to show here",
    empty: "No line changes",
};

// What the rail's comment layer hangs on the hunks. Without it the hunks are read-only, as they always were.
export interface HunksCommenting {
    // a + was clicked (from === to), or a drag over rows ended: the rows from..to of one hunk
    onRange: (hunk: number, from: number, to: number) => void;
    // rows a note or the open draft covers, which draw a bar at their edge
    marked?: (hunk: number, row: number) => boolean;
    // what hangs under a row: cards, the draft
    under?: (hunk: number, row: number) => ReactNode;
}

interface Drag {
    hunk: number;
    from: number;
    to: number;
}

// cited: the new-side line a citation names, whose row's number draws bold; hunkClassName sets each hunk's scroll margin
export function DiffHunks({
    hunks,
    cited,
    hunkClassName,
    commenting,
}: {
    hunks: ChangesHunk[];
    cited?: number | null;
    hunkClassName?: string;
    commenting?: HunksCommenting;
}) {
    // A drag starts on a row's + and follows the pointer over the rows of that hunk; it ends wherever the button comes
    // up, and a drag that never left its row is the + click, which comments on that row alone.
    const [drag, setDrag] = useState<Drag | null>(null);
    const dragRef = useRef(drag);
    dragRef.current = drag;
    const commentingRef = useRef(commenting);
    commentingRef.current = commenting;
    const dragging = drag != null;
    useEffect(() => {
        if (!dragging) {
            return;
        }
        const end = () => {
            const d = dragRef.current;
            setDrag(null);
            if (d != null && d.to !== d.from) {
                commentingRef.current?.onRange(d.hunk, d.from, d.to);
            }
        };
        const cancel = () => setDrag(null);
        window.addEventListener("pointerup", end);
        window.addEventListener("pointercancel", cancel);
        return () => {
            window.removeEventListener("pointerup", end);
            window.removeEventListener("pointercancel", cancel);
        };
    }, [dragging]);

    return (
        <>
            {hunks.map((h, i) => (
                <div key={i} data-changes-hunk={i} className={hunkClassName}>
                    {h.label != null ? (
                        <div
                            data-changes-hunk-label
                            className={cn(
                                "flex h-[24px] items-center pl-[3px] font-mono text-[11px] text-muted",
                                i > 0 && "mt-[6px]"
                            )}
                        >
                            <span className="w-[42px] flex-none pr-[14px] text-right text-ink-faint">⋯</span>
                            <span className="min-w-0 truncate">{h.label}</span>
                        </div>
                    ) : null}
                    {h.rows.map((row, k) => {
                        const anchor = commenting == null ? null : rowAnchor(row);
                        const inDrag =
                            drag != null &&
                            drag.hunk === i &&
                            k >= Math.min(drag.from, drag.to) &&
                            k <= Math.max(drag.from, drag.to);
                        return (
                            <Fragment key={k}>
                                <DiffRow
                                    line={row}
                                    numbered
                                    wrap={ROW_WRAP}
                                    cited={isCitedRow(row, cited)}
                                    commenting={
                                        commenting == null || anchor == null
                                            ? undefined
                                            : {
                                                  hunk: i,
                                                  row: k,
                                                  ...anchor,
                                                  marked: inDrag || (commenting.marked?.(i, k) ?? false),
                                                  onAdd: () => commenting.onRange(i, k, k),
                                                  onDragStart: () => setDrag({ hunk: i, from: k, to: k }),
                                                  onDragEnter: () =>
                                                      setDrag((d) =>
                                                          d == null
                                                              ? d
                                                              : {
                                                                    ...d,
                                                                    to: clampRow(
                                                                        hunks,
                                                                        { hunk: d.hunk, row: d.from },
                                                                        { hunk: i, row: k }
                                                                    ),
                                                                }
                                                      ),
                                              }
                                    }
                                />
                                {commenting?.under?.(i, k)}
                            </Fragment>
                        );
                    })}
                </div>
            ))}
        </>
    );
}
