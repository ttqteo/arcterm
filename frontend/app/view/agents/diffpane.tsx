// frontend/app/view/agents/diffpane.tsx
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The Diff surface's diff, beside the panel. One Monaco diff editor for every state the surface has — the working
// tree, a commit, a comparison — because they differ only in which two refs feed it. Split is gated on the pane's own
// measured width rather than the window's. The header is one line: where the file is, what it is measured against, the
// change walker, File | Review and a ⋯ menu that holds the view options. With the panel folded away the header also
// carries the panel's entry points (the source, the upstream counts, the two tabs) and a file stepper.

import { MOTION } from "@/app/element/motiontokens";
import { SkeletonLine, SkeletonRows } from "@/app/element/skeleton";
import { getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { openInCode } from "@/app/view/code/codestore";
import { toggleWrap, useWrap } from "@/app/view/code/codewrap";
import { formatChordString } from "@/util/keysym";
import { joinRepoPath, splitRepoPath } from "@/util/paths";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import {
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    Ellipsis,
    FileText,
    PanelLeft,
    RotateCw,
} from "lucide-react";
import { motion } from "motion/react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { AgentsViewModel } from "./agents";
import { CommentSendBar } from "./commentsendbar";
import { commitListAtom, commitShownPaths, unversionedOpenAtom } from "./commitstore";
import { DiffCommentZones } from "./diffcommentcard";
import { commentSplitAtom, mountCommentLayer } from "./diffcommentlayer";
import { activeCommentSourceAtom, relocateComments } from "./diffcomments";
import { firstDifferingLine } from "./diffcontent";
import { diffPairAtom, diffPairFailureAtom, retryDiffPair } from "./diffcontentstore";
import { emptyDiffState, type EmptyDiff } from "./diffempty";
import { commitTabCount, panelFoldedAtom, panelTabAtom, sourceTitle, type PanelTab } from "./difflayout";
import { changePosition, clearDiffNav, diffNavPosAtom, gotoChange, setDiffNav } from "./diffnav";
import {
    diffWrapPathAtom,
    ignoreWsAtom,
    isNewFile,
    optionItems,
    paneHeaderLayout,
    paneOptions,
    splitAvailableAtom,
    splitViewAtom,
    type OptionId,
    type OptionItem,
} from "./diffoptions";
import { filesStateAtom } from "./filesstore";
import { fileStepLabel, shownPaths, stepFile } from "./filestep";
import { collapsedDirsAtom, treeModeAtom } from "./filetree";
import { activeChangesStatusAtom, shownChangesAtom } from "./githistorystore";
import { activeReviewKeyAtom, reviewModeAtom } from "./linecommentstore";
import { LineReviewTray } from "./linereviewtray";
import { ReviewList } from "./reviewlistview";
import { activeReviewAtom, markState, noteOpenPair, pairHash, reviewMarksAtom, toggleOpenFile } from "./reviewmarks";
import { fmtBytes } from "./runcompletion";
import { SyncCounts } from "./syncbar";

const MonacoDiffViewer = lazy(() => import("@/app/monaco/monaco-react").then((m) => ({ default: m.MonacoDiffViewer })));

const headerBar =
    "flex h-[40px] flex-none items-center gap-[10px] border-b border-border bg-background pl-[14px] pr-[12px]";
const navBtn =
    "flex h-[24px] w-[24px] flex-none items-center justify-center rounded-[6px] text-ink-mid hover:bg-surface-hover hover:text-ink-hi";
// the header's labelled toggle (Mark reviewed): a 26px pill that fits the 40px bar
const headerBtn =
    "flex h-[26px] flex-none items-center gap-[6px] rounded-[7px] border border-edge-mid px-[9px] text-[11.5px] font-semibold";
const stepBtn =
    "flex h-[24px] w-[24px] flex-none items-center justify-center rounded-[6px] border border-edge-mid text-ink-mid hover:text-ink-hi";

function EmptyState({ empty }: { empty: EmptyDiff }) {
    return (
        <div
            data-diff-empty={empty.kind}
            className="flex flex-1 flex-col items-center justify-center gap-[8px] px-[32px] text-center"
        >
            <span className="flex h-[28px] w-[28px] items-center justify-center rounded-[8px] border border-edge-mid bg-surface text-muted">
                <FileText size={16} />
            </span>
            <div className="text-[13px] font-semibold text-ink-hi">{empty.title}</div>
            {/* a failed read's body is the reader's own message, which can hold a long unbroken path */}
            <div className="max-w-[360px] break-words text-[12px] leading-[1.5] text-ink-mid">{empty.body}</div>
            {empty.kind === "failed" ? (
                <button
                    data-diff-retry
                    onClick={() => fireAndForget(retryDiffPair)}
                    className={cn(headerBtn, "mt-[4px] text-ink-mid hover:text-ink-hi")}
                >
                    <RotateCw size={13} />
                    Retry
                </button>
            ) : null}
        </div>
    );
}

function PaneSkeleton() {
    return (
        <SkeletonRows className="min-h-0 flex-1 px-[20px] py-[14px]">
            {(i) => (
                <div key={i} className="mb-[10px] flex gap-[10px]">
                    <SkeletonLine className="h-[12px] w-[30px]" />
                    <SkeletonLine className="h-[12px] w-[72%]" />
                </div>
            )}
        </SkeletonRows>
    );
}

// With the panel folded away the header starts with the panel's entry points: the source button that unfolds it, the
// upstream counts, the two tabs (each unfolds the panel on its tab) and a stepper through the file list the panel would
// show. Everything it draws is a read of a store, so the pane needs no props for it beyond the select callback.
function FoldedLead({
    model,
    path,
    onStepFile,
}: {
    model: AgentsViewModel;
    path: string | null;
    onStepFile: (path: string) => void;
}) {
    const scope = useAtomValue(model.diffScopeAtom);
    const state = useAtomValue(filesStateAtom);
    const tab = useAtomValue(panelTabAtom);
    const shown = useAtomValue(shownChangesAtom);
    const tree = useAtomValue(treeModeAtom);
    const collapsed = useAtomValue(collapsedDirsAtom);
    const commitLists = useAtomValue(commitListAtom);
    const unversionedOpen = useAtomValue(unversionedOpenAtom);
    const title = sourceTitle(scope, state?.branch ?? "");
    const count = commitTabCount(state);
    // on the Commit tab the file list is the tick list, in the order its open groups draw it
    const commitFiles = tab === "commit" && state?.cwd ? commitLists[state.cwd]?.changes.files : undefined;
    const paths =
        commitFiles != null
            ? commitShownPaths(commitFiles, tree, collapsed, unversionedOpen)
            : shownPaths(shown?.files ?? [], tree, collapsed);
    const unfold = (t?: PanelTab) => {
        if (t != null) {
            globalStore.set(panelTabAtom, t);
        }
        globalStore.set(panelFoldedAtom, false);
    };
    const step = (delta: number) => {
        const next = stepFile(paths, path, delta);
        if (next != null && next !== path) {
            onStepFile(next);
        }
    };
    return (
        <>
            <button
                data-folded-source
                onClick={() => unfold()}
                title={`Open the panel (${formatChordString("Shift:b")})`}
                className="flex h-[28px] min-w-0 flex-none items-center gap-[7px] rounded-[7px] border border-edge-mid px-[8px] text-ink-hi hover:border-edge-strong"
            >
                <PanelLeft size={14} className="flex-none text-ink-mid" />
                <span className="max-w-[160px] truncate text-[12.5px] font-semibold">{title.name}</span>
                {title.branch ? (
                    <span className="max-w-[120px] truncate text-[12px] text-muted">{title.branch}</span>
                ) : null}
            </button>
            {state?.isRepo ? <SyncCounts state={state} /> : null}
            <span className="flex flex-none items-center gap-[2px]">
                {(["commit", "log"] as const).map((t) => (
                    <button
                        key={t}
                        data-folded-tab={t}
                        onClick={() => unfold(t)}
                        title={`${t === "commit" ? "Commit" : "Log"} (${formatChordString(t === "commit" ? "Shift:c" : "Shift:h")})`}
                        className={cn(
                            "h-[26px] rounded-[6px] px-[8px] text-[12px] font-semibold",
                            t === tab ? "bg-surface-raised text-ink-hi" : "text-muted hover:text-ink-hi"
                        )}
                    >
                        {t === "commit" ? "Commit" : "Log"}
                        {t === "commit" && count != null && count > 0 ? (
                            <span className="ml-[6px] text-[10.5px] font-medium tabular-nums text-muted">{count}</span>
                        ) : null}
                    </button>
                ))}
            </span>
            <span className="h-[18px] w-px flex-none bg-edge-mid" />
            <span data-file-step className="flex flex-none items-center gap-[6px]">
                <button
                    onClick={() => step(-1)}
                    aria-label="Previous file"
                    title="Previous file"
                    disabled={paths.length === 0}
                    className={stepBtn}
                >
                    <ChevronLeft size={12} />
                </button>
                <span className="text-[11px] tabular-nums text-muted">{fileStepLabel(paths, path)}</span>
                <button
                    onClick={() => step(1)}
                    aria-label="Next file"
                    title="Next file"
                    disabled={paths.length === 0}
                    className={stepBtn}
                >
                    <ChevronRight size={12} />
                </button>
            </span>
        </>
    );
}

// The header's ⋯ menu: the view options the old header spread over four buttons. While it is open it owns its keys, so
// Escape closes it rather than leaving the surface; closing blurs the button so the surface's keys come back.
function OptionsMenu({ items, onPick }: { items: OptionItem[]; onPick: (id: OptionId) => void }) {
    const [open, setOpen] = useState(false);
    const wrapRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!open) {
            return;
        }
        const onDown = (e: MouseEvent) => {
            if (!wrapRef.current?.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener("mousedown", onDown, true);
        return () => document.removeEventListener("mousedown", onDown, true);
    }, [open]);

    const close = () => {
        setOpen(false);
        triggerRef.current?.blur();
    };

    return (
        <div
            ref={wrapRef}
            data-owns-keys={open ? "" : undefined}
            onKeyDown={(e) => {
                if (open && e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    close();
                }
            }}
            className="relative flex-none"
        >
            <button
                ref={triggerRef}
                data-diff-options
                onClick={() => setOpen(!open)}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label="View options"
                title="Whitespace, wrap, side-by-side"
                className={cn(
                    "flex h-[26px] w-[26px] items-center justify-center rounded-[6px] border border-edge-mid text-ink-mid hover:text-ink-hi",
                    open && "bg-surface-raised text-ink-hi"
                )}
            >
                <Ellipsis size={14} />
            </button>
            {open ? (
                <div
                    role="menu"
                    className="absolute right-0 top-[calc(100%+6px)] z-30 w-[236px] rounded-[10px] border border-edge-mid frost p-[4px] shadow-popover-md"
                >
                    {items.map((i) => (
                        <button
                            key={i.id}
                            role={i.checked === undefined ? "menuitem" : "menuitemcheckbox"}
                            aria-checked={i.checked}
                            data-diff-options-item={i.id}
                            disabled={i.disabled}
                            title={i.reason}
                            onClick={() => {
                                onPick(i.id);
                                // a switch stays open to be read; an action is done
                                if (i.checked === undefined) {
                                    close();
                                }
                            }}
                            className={cn(
                                "flex h-[28px] w-full items-center gap-[8px] rounded-[6px] px-[8px] text-left text-[12px]",
                                i.disabled ? "text-ink-faint" : "text-ink-hi hover:bg-surface-hover"
                            )}
                        >
                            <span className="flex w-[12px] flex-none items-center justify-center text-ink-hi">
                                {i.checked ? <Check size={12} /> : null}
                            </span>
                            <span className="min-w-0 flex-1 truncate">{i.label}</span>
                            {i.chord ? (
                                <span className="flex-none font-mono text-[10.5px] text-muted">
                                    {formatChordString(i.chord)}
                                </span>
                            ) : null}
                        </button>
                    ))}
                </div>
            ) : null}
        </div>
    );
}

export interface ReviewTarget {
    source: string; // "worktree" or a commit hash
    subject?: string; // the commit's subject, kept on each line comment so the message names it later
    base: string; // FilesState.ref: what the Uncommitted row's file list diffs against
    end: string; // FilesState.end: a landed run's tip, the list's bound ("" = the working tree)
    // changes when the working tree does, so Review re-reads it without blanking
    refreshKey: string;
    // the file the commit pane's list was last clicked on; n grows with each click
    scrollTo: { path: string; n: number } | null;
}

export function DiffPane({
    path,
    adds,
    dels,
    editorCwd,
    repoCwd,
    model,
    nothingToCompare = null,
    edits = null,
    review = null,
    against,
    folded,
    onStepFile,
    lineCounts = true,
}: {
    path: string | null;
    adds: number;
    dels: number;
    // false while git could not count the shown list's lines: the header then draws no counts rather than +0 −0
    lineCounts?: boolean;
    editorCwd: string | null;
    repoCwd: string | null;
    model: AgentsViewModel;
    // what the file is measured against, as measuredAgainst words it
    against: string;
    // the panel is folded away, so the header carries its entry points and the file stepper
    folded: boolean;
    // selects a file by path, as a click on the list would; the folded stepper moves with it
    onStepFile: (path: string) => void;
    // compare's aggregate is selected and the two refs list no files
    nothingToCompare?: { base: string; head: string } | null;
    // the list shown is the Agent's edits range's own: an empty one reads as no edits by the agent (its read's reason)
    edits?: { reason: string } | null;
    // what Review would show: the Uncommitted row or one commit, never compare; null hides the File | Review control
    review?: ReviewTarget | null;
}) {
    const pair = useAtomValue(diffPairAtom);
    const failure = useAtomValue(diffPairFailureAtom);
    // the file list this pane picks from: with no path selected, whether it is loading, failed or empty decides the words
    const listStatus = useAtomValue(activeChangesStatusAtom);
    const shownChanges = useAtomValue(shownChangesAtom);
    const split = useAtomValue(splitViewAtom);
    const ignoreWs = useAtomValue(ignoreWsAtom);
    const navPos = useAtomValue(diffNavPosAtom);
    const mode = useAtomValue(reviewModeAtom);
    const active = useAtomValue(activeReviewAtom);
    const reviews = useAtomValue(reviewMarksAtom);
    const hostRef = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    const reviewing = review != null && repoCwd != null && mode === "review";
    const wrapPath = path != null && repoCwd != null && !reviewing ? joinRepoPath(repoCwd, path) : "";
    const wrap = useWrap(wrapPath);

    // the tray and the send key read the comments of the repository this pane shows, in either mode
    useEffect(() => {
        globalStore.set(activeReviewKeyAtom, repoCwd ?? "");
        return () => globalStore.set(activeReviewKeyAtom, "");
    }, [repoCwd]);

    // Alt+Z (bindings.ts files:wrap) toggles the file this pane shows
    useEffect(() => {
        globalStore.set(diffWrapPathAtom, wrapPath);
        return () => globalStore.set(diffWrapPathAtom, "");
    }, [wrapPath]);

    useEffect(() => {
        const el = hostRef.current;
        if (el == null) {
            return;
        }
        const ro = new ResizeObserver(() => setWidth(el.clientWidth));
        ro.observe(el);
        setWidth(el.clientWidth);
        return () => ro.disconnect();
    }, []);

    // every load of the open file's pair, the working-tree poll's refresh included: a changed pair is
    // what turns a mark stale when the file's counts did not move. The subject is a dependency because
    // the surface publishes it in its own effect, after this one has run on mount.
    const reviewSubject = active?.subject;
    const reviewOpen = active?.open;
    useEffect(() => {
        if (pair != null && reviewSubject != null && pair.path === reviewOpen) {
            noteOpenPair(reviewSubject, pair.path, pairHash(pair.original, pair.modified));
        }
    }, [pair, reviewSubject, reviewOpen]);

    // Re-find pending comments on every load of the pair, the poll's included: a deleted, binary or emptied
    // file loads with empty text and its comments go lost until text returns. A tooLarge pair is skipped,
    // since its text was never read rather than gone.
    const commentKey = useAtomValue(activeCommentSourceAtom)?.key;
    useEffect(() => {
        if (pair != null && commentKey != null && !pair.tooLarge) {
            relocateComments(commentKey, pair.path, pair.refs, { original: pair.original, modified: pair.modified });
        }
    }, [pair, commentKey]);

    const openChange = active?.open != null && active.open === path ? active.files.find((c) => c.path === path) : null;
    const reviewed = openChange != null && markState(reviews[active.subject], openChange) === "ok";
    const reviewTitle = reviewed ? "Unmark this file (v)" : "Mark reviewed and open the next file (v)";
    const layout = paneHeaderLayout(width);
    const splitShown = split && layout.split;
    // a new file is drawn as "replace line 1 with everything": its markers and bands say nothing ([data-diff-new-file])
    const newFile = pair != null && pair.path === path && isNewFile(pair.original, pair.modified);
    const options = useMemo(
        () => paneOptions(splitShown, ignoreWs, wrap, newFile),
        [splitShown, ignoreWs, wrap, newFile]
    );
    // the comment layer needs to know whether two editors are drawn: only then can it comment on removed lines
    useEffect(() => {
        globalStore.set(commentSplitAtom, splitShown);
    }, [splitShown]);
    // whether this pane could draw split at all: the removed-lines hint and Shift+D read it from outside the pane
    useEffect(() => {
        globalStore.set(splitAvailableAtom, layout.split);
    }, [layout.split]);
    const empty = emptyDiffState({
        path,
        pair,
        nothingToCompare,
        listStatus,
        fileCount: shownChanges?.files.length ?? null,
        failure,
        edits,
    });

    const body = () => {
        if (reviewing) {
            return (
                <ReviewList
                    // a new repository or selection starts over: its folds, collapsed files and anchor are its own
                    key={`${repoCwd}|${review.source}`}
                    repoKey={repoCwd}
                    source={review.source}
                    subject={review.subject}
                    base={review.base}
                    end={review.end}
                    refreshKey={review.refreshKey}
                    scrollTo={review.scrollTo}
                    loading={<PaneSkeleton />}
                />
            );
        }
        if (empty) {
            return <EmptyState empty={empty} />;
        }
        if (pair == null || pair.path !== path) {
            return <PaneSkeleton />;
        }
        return (
            <Suspense fallback={<PaneSkeleton />}>
                <MonacoDiffViewer
                    fill
                    path={path}
                    original={pair.original}
                    modified={pair.modified}
                    options={options}
                    // publishes the editor so Shift+N / Shift+P can walk its hunks without focusing it,
                    // and mounts the comment layer on it
                    onMount={(diff, monacoApi) => {
                        setDiffNav(diff);
                        const unmountComments = mountCommentLayer(diff, monacoApi);
                        const update = () =>
                            globalStore.set(
                                diffNavPosAtom,
                                changePosition(
                                    (diff.getLineChanges() ?? []).map((c) => ({
                                        start: c.modifiedStartLineNumber,
                                        end: c.modifiedEndLineNumber,
                                    })),
                                    diff.getModifiedEditor().getPosition()?.lineNumber ?? 0
                                )
                            );
                        const subs = [
                            diff.onDidUpdateDiff(update),
                            diff.getModifiedEditor().onDidChangeCursorPosition(update),
                        ];
                        return () => {
                            subs.forEach((s) => s.dispose());
                            unmountComments();
                            clearDiffNav(diff);
                            globalStore.set(diffNavPosAtom, null);
                        };
                    }}
                />
                <DiffCommentZones />
            </Suspense>
        );
    };

    const modeControl = () =>
        review == null ? null : (
            <div
                role="group"
                data-diff-mode={reviewing ? "review" : "file"}
                title="One file, or every changed file to comment on"
                className="flex h-[26px] flex-none gap-[2px] rounded-[7px] border border-edge-mid p-[2px]"
            >
                {(["file", "review"] as const).map((m) => (
                    <button
                        key={m}
                        data-diff-mode-option={m}
                        onClick={() => globalStore.set(reviewModeAtom, m)}
                        aria-pressed={mode === m}
                        className={cn(
                            "rounded-[5px] px-[10px] text-[11px] font-semibold",
                            mode === m ? "bg-surface-raised text-ink-hi" : "text-muted hover:text-ink-hi"
                        )}
                    >
                        {m === "file" ? "File" : "Review"}
                    </button>
                ))}
            </div>
        );

    const lead = () => (folded ? <FoldedLead model={model} path={path} onStepFile={onStepFile} /> : null);

    const reviewHeader = () => (
        <div data-diff-header className={headerBar}>
            {lead()}
            <span className="min-w-0 truncate text-[12.5px] text-ink-mid">
                {review.source === "worktree" ? "Every uncommitted change" : "Every file in this commit"}
            </span>
            <div className="flex-1" />
            {modeControl()}
        </div>
    );

    const onPickOption = (id: OptionId) => {
        switch (id) {
            case "split":
                globalStore.set(splitViewAtom, !split);
                return;
            case "whitespace":
                globalStore.set(ignoreWsAtom, !ignoreWs);
                return;
            case "wrap":
                toggleWrap(wrapPath);
                return;
            case "editor":
                if (editorCwd && path) {
                    getApi().openExternal(joinRepoPath(editorCwd, path));
                }
                return;
            case "code":
                if (repoCwd && path) {
                    fireAndForget(() =>
                        openInCode(model, {
                            projectPath: repoCwd,
                            rel: path,
                            line: pair ? firstDifferingLine(pair.original, pair.modified) : undefined,
                        })
                    );
                }
                return;
        }
    };

    const header = () => {
        // no file yet: the lead keeps its place, and a list still loading says so instead of leaving a bare bar
        if (!path) {
            return (
                <div data-diff-header className={headerBar}>
                    {lead()}
                    {listStatus === "loading" ? <SkeletonLine className="h-[12px] w-[260px] rounded-[6px]" /> : null}
                </div>
            );
        }
        const { dir, file } = splitRepoPath(path);
        return (
            <div data-diff-header className={headerBar}>
                {lead()}
                <span className="flex min-w-0 items-baseline overflow-hidden text-[12.5px]">
                    {/* rtl truncates from the left, but alone it would move the directory's trailing "/"
                        to its front; the bdi keeps the text itself left-to-right */}
                    <span className="min-w-0 truncate text-muted [direction:rtl]">
                        <bdi dir="ltr">{dir}</bdi>
                    </span>
                    {/* never wider than the wrapper, so the directory beside it shrinks to nothing first and the
                        name truncates only once it is gone */}
                    <span
                        data-diff-filename
                        title={file}
                        className="min-w-0 max-w-full flex-none truncate font-semibold text-ink-hi"
                    >
                        {file}
                    </span>
                </span>
                {lineCounts ? (
                    <>
                        <span data-diff-adds className="flex-none text-[11px] font-bold tabular-nums text-diff-added">
                            +{adds}
                        </span>
                        <span data-diff-dels className="flex-none text-[11px] font-bold tabular-nums text-diff-removed">
                            −{dels}
                        </span>
                    </>
                ) : null}
                {empty?.kind === "toolarge" && pair != null ? (
                    <span className="flex-none text-[11px] tabular-nums text-muted">{fmtBytes(pair.size)}</span>
                ) : null}
                <span className="min-w-0 truncate text-[10.5px] text-muted">{against}</span>
                <div className="flex-1" />
                {navPos != null && navPos.total > 0 ? (
                    <div className="flex flex-none items-center gap-[2px]">
                        <button
                            onClick={() => gotoChange("previous")}
                            title={`Previous change (${formatChordString("Shift:p")})`}
                            aria-label={`Previous change (${formatChordString("Shift:p")})`}
                            className={navBtn}
                        >
                            <ChevronUp size={14} />
                        </button>
                        <span className="text-center text-[11px] tabular-nums text-ink-mid">
                            {layout.labelled ? "change " : ""}
                            {navPos.index} / {navPos.total}
                        </span>
                        <button
                            onClick={() => gotoChange("next")}
                            title={`Next change (${formatChordString("Shift:n")})`}
                            aria-label={`Next change (${formatChordString("Shift:n")})`}
                            className={navBtn}
                        >
                            <ChevronDown size={14} />
                        </button>
                    </div>
                ) : null}
                {openChange != null ? (
                    <button
                        onClick={() => toggleOpenFile()}
                        title={reviewTitle}
                        aria-label={reviewTitle}
                        aria-pressed={reviewed}
                        data-review-open
                        className={cn(
                            headerBtn,
                            reviewed ? "border-accent/30 bg-accentbg text-ink-hi" : "text-ink-mid hover:text-ink-hi"
                        )}
                    >
                        <Check size={13} />
                        {layout.labelled ? (
                            <>
                                {reviewed ? "Reviewed" : "Mark reviewed"}
                                <kbd className="font-mono text-[10px] text-ink-faint">v</kbd>
                            </>
                        ) : null}
                    </button>
                ) : null}
                {modeControl()}
                <OptionsMenu
                    items={optionItems({
                        split,
                        splitAllowed: layout.split,
                        ignoreWs,
                        wrap,
                        wrapAllowed: wrapPath !== "" && empty == null,
                        editorAllowed: !!editorCwd,
                        codeAllowed: !!repoCwd,
                    })}
                    onPick={onPickOption}
                />
            </div>
        );
    };

    return (
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
            className="flex min-h-0 min-w-0 flex-1 flex-col"
            ref={hostRef}
            data-diff-pane
            data-diff-panel={folded ? "folded" : undefined}
            data-diff-new-file={newFile && !reviewing ? "" : undefined}
        >
            {reviewing ? reviewHeader() : header()}
            {body()}
            {/* File mode only: Review has its own tray, and its Ctrl+Enter, for the comments it makes */}
            {reviewing ? null : <CommentSendBar model={model} />}
            {repoCwd ? <LineReviewTray repoKey={repoCwd} model={model} /> : null}
        </motion.div>
    );
}
