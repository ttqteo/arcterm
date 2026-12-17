// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// One open file's commenting body in the rail's Changes tab: the notes the rows no longer show (a short list at the top),
// then the hunks with a + on each line number, the pending cards and the rail's own draft under their rows. The store,
// the cards and the batch are the Diff surface's (diffcomments.ts, diffcommentcard.tsx); where a note sits is
// railcomments.ts's. The tab mounts one of these per open file with that file's pair (DiffPairRefs) and the batch source
// of the agent, and never writes activeCommentSourceAtom: that atom is the Diff surface's.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, useAtomValue, type PrimitiveAtom } from "jotai";
import { selectAtom } from "jotai/utils";
import { MessageSquare, Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { CommentEditor, draftForComment, PendingCard } from "./diffcommentcard";
import { rangeLabel } from "./diffcommentmodel";
import {
    commentDraftAtom,
    commentStoreAtom,
    deleteComment,
    pairKey,
    type BatchSource,
    type CommentDraft,
    type PendingComment,
} from "./diffcomments";
import type { DiffPairRefs } from "./diffcontent";
import { DiffHunks, type HunksCommenting, type HunksFolds } from "./diffhunks";
import type { ChangesFile } from "./railchangesmodel";
import {
    coveredRows,
    draftSpot,
    placeNotes,
    railDraftId,
    railNoteCount,
    railNotes,
    rangeBetween,
} from "./railcomments";

// The key (railDraftId) of the draft the rail opened. commentDraftAtom is one draft for the whole app and the rail stays
// mounted under the Diff surface, so the rail draws only its own: two editors (one textarea id, focus on mount) are
// never drawn at once, and a draft begun on the Diff surface never takes the terminal's focus when the Agent surface
// comes back.
const railDraftKeyAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

function openRailDraft(draft: CommentDraft): void {
    // the key first: the draft's own change below checks it
    globalStore.set(railDraftKeyAtom, railDraftId(draft));
    globalStore.set(commentDraftAtom, draft);
}

// A draft that closes, or that something else replaces with other lines, is no longer the rail's.
globalStore.sub(commentDraftAtom, () => {
    const key = globalStore.get(railDraftKeyAtom);
    const draft = globalStore.get(commentDraftAtom);
    if (key != null && (draft == null || railDraftId(draft) !== key)) {
        globalStore.set(railDraftKeyAtom, null);
    }
});

// The draft as the layout reads it: its lines and file, not its note, so typing in the card does not redraw the rows.
const draftShapeAtom = selectAtom(
    commentDraftAtom,
    (d) => d,
    (a, b) =>
        a === b || (a != null && b != null && railDraftId(a) === railDraftId(b) && pairKey(a.refs) === pairKey(b.refs))
);

// the open files by path, so `m` finds the file whose rows the selection is in
interface LayerState {
    file: ChangesFile;
    refs: DiffPairRefs;
}
const layers = new Map<string, { current: LayerState }>();

// The notes this view holds for a file (drawn under a row or listed outside), for the file header's badge.
export function useRailNoteCount(
    source: BatchSource | null | undefined,
    path: string,
    refs: DiffPairRefs | null | undefined
): number {
    const store = useAtomValue(commentStoreAtom);
    return source == null || refs == null ? 0 : railNoteCount(store[source.key], path, refs);
}

// Whether the selection reaches into the row's text: one that only touches the row's start (a triple-click's end, in
// the next row) does not.
function touchesText(selection: Range, text: Element): boolean {
    const inner = document.createRange();
    inner.selectNodeContents(text);
    if (
        selection.compareBoundaryPoints(Range.END_TO_START, inner) >= 0 ||
        selection.compareBoundaryPoints(Range.START_TO_END, inner) <= 0
    ) {
        return false;
    }
    const startsInside = selection.compareBoundaryPoints(Range.START_TO_START, inner) > 0;
    const endsInside = selection.compareBoundaryPoints(Range.END_TO_END, inner) < 0;
    if (text.textContent === "") {
        // a blank line holds no text to reach: a selection runs across it, or it does not touch it
        return !startsInside && !endsInside;
    }
    const clipped = inner.cloneRange();
    if (startsInside) {
        clipped.setStart(selection.startContainer, selection.startOffset);
    }
    if (endsInside) {
        clipped.setEnd(selection.endContainer, selection.endOffset);
    }
    return clipped.toString() !== "";
}

// `m` with rows of the tab selected: opens a draft for them, on the side of the first row and inside its hunk. false =
// no rows selected, or none of the open files is the rail's, so the key can pass.
export function commentOnRailSelection(): boolean {
    const sel = window.getSelection();
    if (sel == null || sel.rangeCount === 0 || sel.isCollapsed) {
        return false;
    }
    const selection = sel.getRangeAt(0);
    const rows = [...document.querySelectorAll<HTMLElement>("[data-rail-changes-hunks] [data-diff-code]")]
        .filter((text) => touchesText(selection, text))
        .map((text) => text.closest<HTMLElement>("[data-line-side]"))
        .filter((row): row is HTMLElement => row != null);
    const first = rows[0];
    const hunkEl = first?.closest<HTMLElement>("[data-changes-hunk]");
    const path = first?.closest<HTMLElement>("[data-changes-file]")?.dataset.changesFile;
    const layer = path == null ? undefined : layers.get(path);
    if (first == null || hunkEl == null || layer == null) {
        return false;
    }
    const last = rows.filter((r) => r.closest("[data-changes-hunk]") === hunkEl).at(-1) ?? first;
    const hunk = Number(hunkEl.dataset.changesHunk);
    const range = rangeBetween(
        layer.current.file.hunks,
        { hunk, row: Number(first.dataset.row) },
        { hunk, row: Number(last.dataset.row) }
    );
    if (range == null) {
        return false;
    }
    openRailDraft({
        path: layer.current.file.change.path,
        side: range.side,
        start: range.start,
        end: range.end,
        quote: range.quote,
        refs: layer.current.refs,
        note: "",
    });
    return true;
}

// the cards sit in the rail's own scroll box, where keys are the tab's: what is typed into a card stays in it
function Slot({ children }: { children: ReactNode }) {
    return (
        <div
            data-rail-comment-slot
            onKeyDown={(e) => e.stopPropagation()}
            className="flex cursor-default flex-col gap-[6px] whitespace-normal px-[8px] py-[6px] font-sans"
        >
            {children}
        </div>
    );
}

// the draft, with its note read here: the layout above it does not redraw per key
function RailEditor({ source }: { source: BatchSource }) {
    const draft = useAtomValue(commentDraftAtom);
    return draft == null ? null : (
        <CommentEditor key={railDraftId(draft)} draft={draft} source={source} scrollIntoView />
    );
}

const iconBtn = "flex h-[26px] w-[26px] items-center justify-center rounded-[6px] text-muted hover:text-ink-hi";

function editNote(c: PendingComment): void {
    openRailDraft(draftForComment(c));
}

// a note the rows do not show: the lines are not in the patch, or the agent has changed them since
function OutsideEntry({ comment: c, sourceKey }: { comment: PendingComment; sourceKey: string }) {
    const remove = () => {
        if (globalStore.get(commentDraftAtom)?.editingId === c.id) {
            globalStore.set(commentDraftAtom, null);
        }
        deleteComment(sourceKey, c.id);
    };
    const quoted = c.quote.find((l) => l.trim() !== "")?.trimEnd();
    return (
        <div
            data-rail-comment-outside={c.id}
            data-comment-state="pending"
            className="rounded-[8px] border border-edge-mid bg-surface-raised"
        >
            <div className="flex h-[30px] items-center gap-[8px] border-b border-edge-faint pl-[10px] pr-[6px]">
                <MessageSquare size={13} className="flex-none text-accent-soft" />
                <span data-diff-comment-label className="min-w-0 truncate text-[11.5px] font-semibold text-secondary">
                    {rangeLabel(c.side, c.start, c.end)}
                </span>
                {c.lost ? (
                    <span data-comment-lost className="flex-none text-[11.5px] text-warning">
                        lost
                    </span>
                ) : null}
                <span className="flex-1" />
                <button
                    type="button"
                    onClick={() => editNote(c)}
                    title="Edit comment"
                    aria-label="Edit comment"
                    data-diff-comment-edit
                    className={iconBtn}
                >
                    <Pencil size={13} />
                </button>
                <button
                    type="button"
                    onClick={remove}
                    title="Delete comment"
                    aria-label="Delete comment"
                    data-diff-comment-delete
                    className={iconBtn}
                >
                    <Trash2 size={13} />
                </button>
            </div>
            {quoted != null ? (
                <div
                    data-rail-comment-quote
                    className="truncate px-[10px] pt-[6px] font-mono text-[11px] text-muted"
                    title={quoted}
                >
                    {quoted}
                </div>
            ) : null}
            <div
                data-diff-comment-note
                className="select-text whitespace-pre-wrap px-[10px] pb-[9px] pt-[6px] text-[12.5px] leading-[1.5] text-ink-hi"
            >
                {c.note}
            </div>
        </div>
    );
}

function OutsideNotes({
    notes,
    source,
    editing,
}: {
    notes: PendingComment[];
    source: BatchSource;
    // the note whose editor takes its entry's place
    editing: string | null;
}) {
    return (
        <div
            data-rail-comments-outside
            onKeyDown={(e) => e.stopPropagation()}
            className="flex flex-col gap-[6px] border-b border-edge-faint px-[8px] py-[8px] font-sans"
        >
            <div data-rail-comments-outside-head className="px-[2px] text-[11.5px] text-muted">
                {notes.length} {notes.length === 1 ? "note" : "notes"} outside the shown lines
            </div>
            {notes.map((c) =>
                editing === c.id ? (
                    <RailEditor key={c.id} source={source} />
                ) : (
                    <OutsideEntry key={c.id} comment={c} sourceKey={source.key} />
                )
            )}
        </div>
    );
}

// source: the agent's batch (the Diff surface's key for it). reading: the Agent surface is on screen, which is the only
// time the rail draws a draft. hunkClassName: each hunk's scroll margin, as DiffHunks takes it. Draws nothing while the
// file's patch is still loading: where its notes sit is not known yet.
export function RailCommentBody({
    file,
    refs,
    source,
    reading,
    folds,
    hunkClassName,
}: {
    file: ChangesFile;
    refs: DiffPairRefs;
    source: BatchSource;
    reading: boolean;
    folds?: HunksFolds;
    hunkClassName?: string;
}) {
    const store = useAtomValue(commentStoreAtom);
    const draft = useAtomValue(draftShapeAtom);
    const opened = useAtomValue(railDraftKeyAtom);
    const path = file.change.path;
    const { hunks } = file;

    const state = useRef<LayerState>({ file, refs });
    state.current = { file, refs };
    useEffect(() => {
        layers.set(path, state);
        return () => {
            if (layers.get(path) === state) {
                layers.delete(path);
            }
        };
    }, [path]);

    if (file.body === "loading") {
        return null;
    }

    const placed = placeNotes(hunks, railNotes(store[source.key], path, refs));
    const spot = draftSpot({ draft, opened, reading, path, refs, hunks, placed });
    const here = spot?.kind === "under" ? spot : null;

    // the rows a note, or the draft being made, covers
    const marked = new Set<string>();
    const mark = (hunk: number, c: { side: PendingComment["side"]; start: number; end: number }) =>
        coveredRows(hunks[hunk], c.side, c.start, c.end).forEach((row) => marked.add(`${hunk}:${row}`));
    placed.under.forEach((p) => mark(p.hunk, p.comment));
    if (here != null && here.replaces == null && draft != null) {
        mark(here.hunk, draft);
    }

    const commenting: HunksCommenting = {
        onRange: (hunk, from, to) => {
            const r = rangeBetween(hunks, { hunk, row: from }, { hunk, row: to });
            if (r != null) {
                openRailDraft({ path, side: r.side, start: r.start, end: r.end, quote: r.quote, refs, note: "" });
            }
        },
        marked: (hunk, row) => marked.has(`${hunk}:${row}`),
        under: (hunk, row) => {
            const notes = placed.under.filter((p) => p.hunk === hunk && p.row === row);
            const draftHere = here != null && here.hunk === hunk && here.row === row && here.replaces == null;
            if (notes.length === 0 && !draftHere) {
                return null;
            }
            return (
                <Slot>
                    {notes.map((p) =>
                        here?.replaces === p.comment.id ? (
                            <RailEditor key={p.comment.id} source={source} />
                        ) : (
                            <PendingCard
                                key={p.comment.id}
                                comment={p.comment}
                                sourceKey={source.key}
                                onEdit={editNote}
                            />
                        )
                    )}
                    {draftHere ? <RailEditor source={source} /> : null}
                </Slot>
            );
        },
    };

    return (
        <>
            {placed.outside.length > 0 ? (
                <OutsideNotes
                    notes={placed.outside}
                    source={source}
                    editing={spot?.kind === "outside" ? spot.id : null}
                />
            ) : null}
            {file.body === "hunks" ? (
                <DiffHunks
                    path={path}
                    hunks={hunks}
                    folds={folds}
                    hunkClassName={hunkClassName}
                    commenting={commenting}
                />
            ) : null}
        </>
    );
}
