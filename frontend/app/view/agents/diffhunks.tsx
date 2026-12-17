// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A file's diff hunks as the rail's Changes tab draws them: numbered rows in the file's own colours, and between the hunks
// a bar for the unmodified lines the patch leaves out ("41 unmodified lines", with the function git names), which opens
// them on a click (railfolds.ts).

import { UnfoldVertical } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { DiffLine } from "./agentsviewmodel";
import { DiffRow } from "./diffrow";
import { highlightRows } from "./highlight";
import { isCitedRow, type ChangesHunk } from "./railchangesmodel";
import { clampRow, rowAnchor } from "./railcomments";
import type { Fold } from "./railfolds";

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

// The file's folds, and what a click on one does.
export interface HunksFolds {
    folds: Fold[];
    onOpen: (fold: Fold) => void;
    // the fold whose lines are being read
    busy: number | null;
    // why the last click opened nothing, under its fold
    failed: { fold: number; message: string } | null;
}

// git's context text for a hunk, which the fold above it carries; "line 41" stands in for none and says nothing there
const contextOf = (h: ChangesHunk | undefined) => (h?.label == null || /^line \d+$/.test(h.label) ? null : h.label);

function FoldBar({ fold, context, folds }: { fold: Fold; context: string | null; folds: HunksFolds }) {
    const lines = fold.end == null ? null : fold.end - fold.start + 1;
    const failed = folds.failed?.fold === fold.id ? folds.failed.message : null;
    return (
        <button
            type="button"
            data-changes-fold={fold.id}
            data-changes-fold-lines={lines ?? undefined}
            disabled={folds.busy === fold.id}
            onClick={() => folds.onOpen(fold)}
            className="my-[4px] flex w-full cursor-pointer items-center gap-[8px] bg-accentbg px-[13px] py-[5px] text-left text-[11.5px] text-ink-mid hover:text-ink-hi disabled:cursor-default"
        >
            <UnfoldVertical size={12} aria-hidden className="flex-none text-muted" />
            <span className="flex-none tabular-nums">
                {lines == null ? "Rest of the file" : `${lines} unmodified ${lines === 1 ? "line" : "lines"}`}
            </span>
            {failed != null ? (
                <span data-changes-fold-failed className="min-w-0 truncate text-error" title={failed}>
                    {failed}
                </span>
            ) : context != null ? (
                <span className="min-w-0 truncate font-mono text-[11px] text-muted">{context}</span>
            ) : null}
        </button>
    );
}

interface Drag {
    hunk: number;
    from: number;
    to: number;
}

// a row by its line, so rows opened above it leave it (and a note being typed under it) mounted
const rowKey = (row: DiffLine) => (row.sign === "-" ? `-${row.oldNo}` : `${row.newNo ?? `old${row.oldNo}`}`);

// cited: the new-side line a citation names, whose row's number draws bold; hunkClassName sets each hunk's scroll margin
export function DiffHunks({
    path,
    hunks,
    folds,
    cited,
    hunkClassName,
    commenting,
}: {
    // the file, whose name says the language of its colours
    path: string;
    hunks: ChangesHunk[];
    folds?: HunksFolds;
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

    const tokens = useMemo(() => hunks.map((h) => highlightRows(h.rows, path)), [hunks, path]);
    const twoNumbers = useMemo(() => hunks.some((h) => h.rows.some((r) => r.oldNo != null)), [hunks]);
    const foldAt = (at: number) => {
        const fold = folds?.folds.find((f) => f.at === at);
        return folds != null && fold != null ? (
            <FoldBar key={`fold:${at}`} fold={fold} context={contextOf(hunks[at])} folds={folds} />
        ) : null;
    };
    // one element per hunk and fold, so a fold that goes leaves the hunks' rows mounted
    return (
        <>
            {hunks.map((h, i) => (
                <Fragment key={i}>
                    {foldAt(i)}
                    <div data-changes-hunk={i} className={hunkClassName}>
                        {h.rows.map((row, k) => {
                            const anchor = commenting == null ? null : rowAnchor(row);
                            const inDrag =
                                drag != null &&
                                drag.hunk === i &&
                                k >= Math.min(drag.from, drag.to) &&
                                k <= Math.max(drag.from, drag.to);
                            return (
                                <Fragment key={rowKey(row)}>
                                    {/* where a step to this change lands, when opened lines stand over it */}
                                    {k > 0 && k === h.lead ? (
                                        <div data-changes-hunk-start aria-hidden className={hunkClassName} />
                                    ) : null}
                                    <DiffRow
                                        line={row}
                                        tokens={tokens[i][k]}
                                        twoNumbers={twoNumbers}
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
                </Fragment>
            ))}
            {foldAt(hunks.length)}
        </>
    );
}
