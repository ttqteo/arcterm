// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The rail's Changes tab file list, as hunks: every changed file in one scroll, by folder, each a block of its hunks
// that opens and closes, with a change counter (Shift+N / Shift+P), Hide whitespace (Shift+W) and Expand all. Ported
// from the kaeltran16 fork's workspace-pane Changes tab (workspacechangestab.tsx there). The rail's own bits above it
// (where line, Session / Branch, Commits, commit mode) stay agentdetailsrail.tsx's.

import { SkeletonLine } from "@/app/element/skeleton";
import { globalStore } from "@/app/store/jotaiStore";
import { openInCode } from "@/app/view/code/codestore";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import {
    ArrowUpRight,
    Check,
    ChevronDown,
    ChevronRight,
    ChevronsDownUp,
    ChevronsUpDown,
    ChevronUp,
    Code,
    Pilcrow,
    RotateCw,
} from "lucide-react";
import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { fileTotals } from "./agentrailmodel";
import type { AgentsViewModel } from "./agents";
import { CommentCountBadge, ReviewBox, reviewTitle } from "./changedfilelist";
import type { BatchSource } from "./diffcomments";
import type { DiffPairRefs } from "./diffcontent";
import { DIFF_NOTES, DiffHunks, type HunksFolds } from "./diffhunks";
import { ignoreWsAtom } from "./diffoptions";
import { statusColor, type GitChange } from "./gitstatus";
import type { Uncounted } from "./railbranchcounts";
import { anyFileOpen, changesSegments, hunkWalk, type ChangesFile } from "./railchangesmodel";
import {
    changesAtAtom,
    changesFoldsAtom,
    changesOpenAtom,
    changesPatchAtom,
    changesScrollAtom,
    changesShownAtom,
    drawnChangesGroups,
    liveFolds,
    loadChangesPatch,
    openChangesFold,
    sourceKey,
    stepChangesHunk,
    toggleAllChangesFiles,
    toggleChangesFile,
    toggleChangesFolder,
    type ChangesSource,
} from "./railchangesstore";
import { viewPairRefs, viewReviewSubject, type RailChangesView } from "./railchangesview";
import { RailCommentBody, useRailNoteCount } from "./railcommentlayer";
import { unfold } from "./railfolds";
import {
    clearReviewed,
    markState,
    reviewMarksAtom,
    reviewProgress,
    setReviewed,
    type ReviewState,
    type ReviewSubject,
} from "./reviewmarks";

const LOADING_ROWS = 3;

// what sticks over the scroll, top down: the bar, a folder's label, an open file's header
const BAR_PX = 36;
const FOLDER_PX = 32;

// the bar's buttons: borderless, one style
const barBtn =
    "inline-flex h-[26px] flex-none cursor-pointer items-center justify-center rounded-[7px] text-ink-mid hover:bg-surface-hover hover:text-ink-hi";

const fileSelector = (path: string) => `[data-changes-file="${CSS.escape(path)}"]`;

// moves only the given scroller (scrollIntoView would also move a clipping ancestor), landing the element under the
// sticky rows its scroll-margin names
function revealAtTop(scroller: HTMLElement | null, el: Element | null | undefined): void {
    if (scroller == null || el == null) {
        return;
    }
    const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
    scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - margin;
}

// files: the list the tab shows (the session's, or the branch view's), read against source. scroller: the rail's own
// scroll box, which this list sits at the foot of. reading: whether the Agent surface is on screen (it stays mounted
// under the others), so an off-screen rail reads nothing
export function RailChangesHunks({
    model,
    agentId,
    files,
    source,
    reading,
    scroller,
    reloadKey,
    onViewDiff,
    view,
    commentSource,
    commit,
    viewDiffLabel = "View diff",
    uncounted,
    onRetryCounts,
}: {
    model: AgentsViewModel;
    agentId: string;
    files: GitChange[];
    source: ChangesSource;
    reading: boolean;
    scroller: RefObject<HTMLDivElement>;
    // changes when the rail's list was read again (a turn's end, the window back), so the patch is read again too
    reloadKey: unknown;
    onViewDiff: () => void;
    // what the live tab reads (railchangesview.ts), of which `source` is viewSource. A finished row passes none and draws
    // no ticks or comments. Its review subject is the one the Reviewed ticks and their count belong to.
    view?: RailChangesView;
    // the agent's comment batch (the Diff surface's key for it): with it and a view, an open file's rows take line
    // comments and its header counts them. A finished row passes none
    commentSource?: BatchSource | null;
    // the rail's Commit… button, while there is something to commit
    commit?: ReactNode;
    // the button's name: a finished row's list opens the Diff surface on its range
    viewDiffLabel?: string;
    // why the list has no line counts to show: they are still being read, or the read failed (railbranchcounts.ts).
    // Left out, the files carry them
    uncounted?: Uncounted;
    onRetryCounts?: () => void;
}) {
    const ignoreWs = useAtomValue(ignoreWsAtom);
    const patch = useAtomValue(changesPatchAtom);
    const openState = useAtomValue(changesOpenAtom(agentId));
    const at = useAtomValue(changesAtAtom(agentId));
    const scroll = useAtomValue(changesScrollAtom(agentId));
    // a step made before this mount was already scrolled to; only a new one scrolls
    const scrolledTo = useRef(scroll?.n);
    const key = sourceKey(source);
    const { groups, hidden } = useMemo(
        () => drawnChangesGroups(agentId, key, files, patch),
        [agentId, key, files, patch]
    );
    const total = useMemo(() => hunkWalk(groups).length, [groups]);
    const listed = useMemo(() => groups.flatMap((g) => g.files.map((f) => f.change.path)), [groups]);
    const anyOpen = anyFileOpen(openState, listed);
    const failure = patch?.agentId === agentId && patch.key === key ? patch.failure : undefined;
    const totals = fileTotals(files);
    // the Reviewed ticks: the view's own subject, which the Diff surface shares for a session or a commit
    const reviewMarks = useAtomValue(reviewMarksAtom);
    // a tick is stamped with the file's counts (reviewmarks.ts): without them every mark would read as changed since
    const subject = view != null && uncounted == null ? viewReviewSubject(view) : null;
    const subjectMarks = subject != null ? reviewMarks[subject] : undefined;
    const progress = subject != null ? reviewProgress(subjectMarks, files) : null;

    // the keys walk what is drawn here, and nothing while it is not
    useEffect(() => {
        globalStore.set(changesShownAtom, { agentId, key, files });
        return () => {
            if (globalStore.get(changesShownAtom)?.agentId === agentId) {
                globalStore.set(changesShownAtom, null);
            }
        };
    }, [agentId, key, files]);

    useEffect(() => {
        if (reading && files.length > 0) {
            fireAndForget(() => loadChangesPatch(agentId, source.cwd, source.ref, source.end));
        }
    }, [reading, key, ignoreWs, agentId, reloadKey]);

    useEffect(() => {
        if (scroll == null || scroll.n === scrolledTo.current) {
            return;
        }
        scrolledTo.current = scroll.n;
        const el = scroller.current?.querySelector(`${fileSelector(scroll.path)} [data-changes-hunk="${scroll.hunk}"]`);
        // past the unmodified lines opened over the change
        revealAtTop(scroller.current, el?.querySelector("[data-changes-hunk-start]") ?? el);
    }, [scroll?.n]);

    const retry = () => fireAndForget(() => loadChangesPatch(agentId, source.cwd, source.ref, source.end));
    // a file's line comments in this view: the agent's batch and the pair its lines are anchored on
    const commentsFor = (f: ChangesFile): FileComments | undefined =>
        view != null && commentSource != null
            ? { source: commentSource, refs: viewPairRefs(view, f.change) }
            : undefined;
    return (
        <div data-rail-changes-hunks className="flex flex-col">
            <div
                data-rail-changes-bar
                className="sticky top-0 z-[4] flex flex-none items-center gap-[2px] bg-surface tabular-nums"
                style={{ height: BAR_PX }}
            >
                <span
                    data-rail-changes-line
                    className="flex min-w-0 flex-1 items-baseline gap-[8px] overflow-hidden whitespace-nowrap text-[11.5px]"
                >
                    {/* the spaces between the spans are for copied text; a flex row draws none of them */}
                    <span className="flex-none text-ink-hi">{totals.count}</span>{" "}
                    {uncounted == null ? (
                        <>
                            <span className="flex-none text-diff-added">+{totals.adds}</span>{" "}
                            <span className="flex-none text-diff-removed">−{totals.dels}</span>
                        </>
                    ) : uncounted.kind === "reading" ? (
                        <span data-rail-changes-counting className="min-w-0 truncate text-muted">
                            counting lines…
                        </span>
                    ) : (
                        <>
                            <span
                                data-rail-changes-count-failed
                                title={uncounted.message}
                                className="min-w-0 truncate text-error"
                            >
                                Couldn’t count the lines
                            </span>{" "}
                            <button
                                type="button"
                                data-rail-changes-count-retry
                                onClick={onRetryCounts}
                                className="flex-none cursor-pointer font-semibold text-accent-soft hover:underline"
                            >
                                Retry
                            </button>
                        </>
                    )}
                </span>
                {total > 0 ? (
                    <>
                        <button
                            type="button"
                            data-changes-prev
                            onClick={() => stepChangesHunk(agentId, "previous")}
                            title="Previous change (⇧P)"
                            aria-label="Previous change (⇧P)"
                            className={cn(barBtn, "w-[24px]")}
                        >
                            <ChevronUp size={14} />
                        </button>
                        <span
                            data-changes-counter
                            aria-label={`Change ${Math.min(at, total)} of ${total}`}
                            className="min-w-[28px] flex-none text-center text-[11px] text-ink-mid"
                        >
                            {Math.min(at, total)}/{total}
                        </span>
                        <button
                            type="button"
                            data-changes-next
                            onClick={() => stepChangesHunk(agentId, "next")}
                            title="Next change (⇧N)"
                            aria-label="Next change (⇧N)"
                            className={cn(barBtn, "w-[24px]")}
                        >
                            <ChevronDown size={14} />
                        </button>
                    </>
                ) : null}
                <button
                    type="button"
                    data-changes-ignore-ws
                    onClick={() => globalStore.set(ignoreWsAtom, !ignoreWs)}
                    title="Hide whitespace (⇧W)"
                    aria-label="Hide whitespace (⇧W)"
                    aria-pressed={ignoreWs}
                    className={cn(barBtn, "ml-[2px] w-[26px]", ignoreWs && "bg-accentbg text-ink-hi")}
                >
                    <Pilcrow size={13} />
                </button>
                <button
                    type="button"
                    data-changes-toggle-all
                    onClick={() => toggleAllChangesFiles(agentId, listed)}
                    title={anyOpen ? "Collapse all" : "Expand all"}
                    aria-label={anyOpen ? "Collapse all" : "Expand all"}
                    className={cn(barBtn, "w-[26px]")}
                >
                    {anyOpen ? <ChevronsDownUp size={13} aria-hidden /> : <ChevronsUpDown size={13} aria-hidden />}
                </button>
            </div>
            <div className="mb-[8px] flex items-center gap-[10px] text-[10.5px]">
                {subject != null && progress != null && progress.total > 0 ? (
                    <ReviewCount subject={subject} done={progress.done} total={progress.total} />
                ) : (
                    <span className="flex-1" />
                )}
                {commit}
                <button
                    type="button"
                    data-rail-changes-view-diff
                    onClick={onViewDiff}
                    className="inline-flex cursor-pointer items-center gap-[3px] rounded-[7px] px-[6px] py-[3px] font-semibold text-accent-soft hover:bg-surface-hover"
                >
                    {viewDiffLabel}
                    <ArrowUpRight size={11} aria-hidden />
                </button>
            </div>
            {failure != null ? (
                <div
                    data-rail-changes-patch-failed
                    className="mb-[8px] flex items-center gap-[10px] rounded-[8px] border border-border bg-surface py-[6px] pl-[12px] pr-[6px] text-[12px]"
                >
                    <span className="min-w-0 flex-1 break-words text-ink-mid">
                        <span className="text-error">Couldn’t read the diff.</span> {failure}
                    </span>
                    <button
                        type="button"
                        data-rail-changes-patch-retry
                        onClick={retry}
                        className={cn(barBtn, "gap-[5px] px-[8px] text-[11.5px] font-semibold")}
                    >
                        <RotateCw size={13} />
                        Retry
                    </button>
                </div>
            ) : null}
            {groups.map((g) => {
                const paths = g.files.map((f) => f.change.path);
                const folderOpen = anyFileOpen(openState, paths);
                const folderLabel = `${folderOpen ? "Collapse" : "Expand"} every file in ${g.dir}/`;
                const foldered = g.dir !== "";
                // a jump lands a file under what sticks over it: the bar, and a folder's label under a folder
                const fileMargin = BAR_PX + (foldered ? FOLDER_PX : 0);
                const head = (f: ChangesFile, open: boolean) => (
                    <FileHeader
                        model={model}
                        agentId={agentId}
                        f={f}
                        open={open}
                        cwd={source.cwd}
                        review={subject != null ? { subject, state: markState(subjectMarks, f.change) } : undefined}
                        comments={commentsFor(f)}
                        counted={uncounted == null}
                    />
                );
                return (
                    <div key={g.dir} data-changes-group={g.dir}>
                        {foldered ? (
                            <button
                                type="button"
                                data-changes-folder
                                onClick={() => toggleChangesFolder(agentId, paths)}
                                aria-expanded={folderOpen}
                                aria-label={folderLabel}
                                title={folderLabel}
                                className="sticky z-[3] flex w-full cursor-pointer items-center gap-[8px] bg-surface px-[2px] text-left text-[11.5px] tabular-nums"
                                style={{ top: BAR_PX, height: FOLDER_PX }}
                            >
                                <ChevronRight
                                    size={12}
                                    aria-hidden
                                    className={cn(
                                        "flex-none text-ink-faint transition-transform motion-reduce:transition-none",
                                        folderOpen && "rotate-90"
                                    )}
                                />
                                <span className="min-w-0 flex-1 truncate text-muted">{g.dir}/</span>
                                <span className="flex-none text-ink-faint">{g.count}</span>
                            </button>
                        ) : null}
                        {changesSegments(g.files, openState).map((seg) =>
                            seg.kind === "list" ? (
                                <div
                                    key={`list:${seg.files[0].change.path}`}
                                    data-changes-list
                                    className="mb-[8px] overflow-clip rounded-[8px] border border-border bg-surface"
                                >
                                    {seg.files.map((f, i) => (
                                        <div
                                            key={f.change.path}
                                            data-changes-file={f.change.path}
                                            className={cn(
                                                "flex items-center gap-[4px] pr-[6px]",
                                                i > 0 && "border-t border-edge-faint"
                                            )}
                                            style={{ scrollMarginTop: fileMargin }}
                                        >
                                            {head(f, false)}
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div
                                    key={seg.file.change.path}
                                    data-changes-file={seg.file.change.path}
                                    data-changes-open
                                    // clip, not hidden: a hidden overflow would make the card the header's sticky
                                    // container
                                    className="mb-[8px] overflow-clip rounded-[8px] border border-border"
                                    style={{ scrollMarginTop: fileMargin }}
                                >
                                    <div
                                        className="sticky z-[2] flex h-[34px] items-center gap-[4px] bg-surface pr-[6px]"
                                        style={{ top: fileMargin }}
                                    >
                                        {head(seg.file, true)}
                                    </div>
                                    <FileBody
                                        agentId={agentId}
                                        source={source}
                                        f={seg.file}
                                        hunkMargin={fileMargin + 34}
                                        failed={failure != null}
                                        comments={commentsFor(seg.file)}
                                        reading={reading}
                                    />
                                </div>
                            )
                        )}
                    </div>
                );
            })}
            {hidden > 0 ? (
                <div
                    data-changes-more
                    className="mb-[8px] flex items-center gap-[10px] rounded-[8px] border border-border bg-surface py-[6px] pl-[12px] pr-[6px] text-[11.5px] tabular-nums"
                >
                    <span className="min-w-0 flex-1 text-ink-mid">
                        {hidden} more {hidden === 1 ? "file" : "files"}
                    </span>
                    <button
                        type="button"
                        onClick={onViewDiff}
                        className="inline-flex flex-none cursor-pointer items-center gap-[3px] rounded-[7px] px-[6px] py-[3px] font-semibold text-accent-soft hover:bg-surface-hover"
                    >
                        {viewDiffLabel}
                        <ArrowUpRight size={11} aria-hidden />
                    </button>
                </div>
            ) : null}
        </div>
    );
}

// "N/M reviewed" (or "all M reviewed") at the left of the row under the bar, with Clear once something is ticked. The
// span carries the numbers for the scenarios; Clear sits beside it, outside its text.
function ReviewCount({ subject, done, total }: { subject: ReviewSubject; done: number; total: number }) {
    const all = done === total;
    return (
        <div className="flex min-w-0 flex-1 items-center gap-[8px] overflow-hidden whitespace-nowrap">
            <span
                data-rail-changes-reviewed
                data-done={done}
                data-total={total}
                className={cn(
                    "flex flex-none items-center gap-[5px] font-semibold tabular-nums",
                    all ? "text-accent-soft" : "text-ink-mid"
                )}
            >
                {all ? <Check size={11} strokeWidth={3} aria-hidden className="flex-none text-accent" /> : null}
                {all ? `all ${total} reviewed` : `${done}/${total} reviewed`}
            </span>
            {done > 0 ? (
                <button
                    type="button"
                    data-rail-review-clear
                    onClick={() => clearReviewed(subject)}
                    title="Clear every review mark on this list"
                    className="flex-none cursor-pointer text-[11px] font-semibold text-muted underline decoration-edge-strong underline-offset-2 hover:text-foreground"
                >
                    Clear
                </button>
            ) : null}
        </div>
    );
}

// what a live tab's file takes line comments by: the agent's batch and the pair the file's lines are anchored on
interface FileComments {
    source: BatchSource;
    refs: DiffPairRefs;
}

// a file's header row: the toggle, the Reviewed tick and the comment count (a live tab's only) and Open in Code, drawn in
// a list box row (closed) and on a card (open)
function FileHeader({
    model,
    agentId,
    f,
    open,
    cwd,
    review,
    comments,
    counted,
}: {
    model: AgentsViewModel;
    agentId: string;
    f: ChangesFile;
    open: boolean;
    counted: boolean; // false leaves the +N −N out: the line counts are not read
    cwd: string;
    // the subject the tick belongs to and the file's mark in it; left out on a finished row, which draws no tick
    review?: { subject: ReviewSubject; state: ReviewState };
    // the notes this view holds for the file are counted in the badge; left out on a finished row, which has none
    comments?: FileComments;
}) {
    const { adds, dels, status, path } = f.change;
    const noteCount = useRailNoteCount(comments?.source, path, comments?.refs);
    // a deleted file has no file on disk to open
    const codable = status !== "D";
    return (
        <>
            <button
                type="button"
                data-changes-toggle
                onClick={() => toggleChangesFile(agentId, path)}
                aria-expanded={open}
                aria-label={`${open ? "Collapse" : "Expand"} ${f.name}`}
                title={path}
                className="flex h-[34px] min-w-0 flex-1 cursor-pointer items-center gap-[8px] px-[10px] text-left tabular-nums"
            >
                <ChevronRight
                    size={12}
                    aria-hidden
                    className={cn(
                        "flex-none text-muted transition-transform motion-reduce:transition-none",
                        open && "rotate-90"
                    )}
                />
                <span className={cn("w-[10px] flex-none text-[11px] font-bold", statusColor(f.letter))}>
                    {f.letter}
                </span>
                <span className="min-w-0 truncate text-[12.5px] font-semibold text-ink-hi">{f.name}</span>
                <CommentCountBadge count={noteCount} />
                <span className="flex-1" />
                {f.isNew && !open ? (
                    <span data-changes-new className="flex-none text-[11px] text-muted">
                        new
                    </span>
                ) : null}
                {counted ? (
                    <>
                        <span className={cn("flex-none text-[11px]", adds > 0 ? "text-diff-added" : "text-muted")}>
                            +{adds}
                        </span>
                        <span
                            className={cn(
                                "min-w-[24px] flex-none text-[11px]",
                                dels > 0 ? "text-diff-removed" : "text-muted"
                            )}
                        >
                            −{dels}
                        </span>
                    </>
                ) : null}
            </button>
            {codable ? (
                <button
                    type="button"
                    data-changes-open-code
                    onClick={() =>
                        fireAndForget(() =>
                            openInCode(model, { projectPath: cwd, rel: path, line: f.hunks[0]?.newStart })
                        )
                    }
                    title="Open in Code"
                    aria-label="Open in Code"
                    className="inline-flex h-[26px] w-[26px] flex-none cursor-pointer items-center justify-center rounded-[6px] text-muted hover:bg-surface-hover hover:text-ink-hi"
                >
                    <Code size={13} />
                </button>
            ) : review != null ? (
                // a deleted file has no Code button: its tick keeps the column of the others
                <span aria-hidden className="w-[26px] flex-none" />
            ) : null}
            {review != null ? (
                // a sibling of the toggle, as a button cannot nest in one. A tick stamps no hash (setReviewed with
                // stamp: false): the hash is the Diff surface's last loaded pair, which may be another subject's file.
                // Not toggleReviewed, which also moves the Diff surface's open file on when it holds this subject.
                <ReviewBox
                    state={review.state}
                    title={reviewTitle(review.state, f.name)}
                    onToggle={() => {
                        const now = markState(globalStore.get(reviewMarksAtom)[review.subject], f.change);
                        setReviewed(review.subject, [f.change], now !== "ok", { stamp: false });
                    }}
                    attrs={{ "data-rail-review-tick": path, "data-state": review.state }}
                />
            ) : null}
        </>
    );
}

// hunkMargin: what sticks over a hunk a step lands on (the bar, a folder's label, the file's header). comments: a live
// tab's comment layer for the file, which draws its rows (with the notes and the + on each line number) in place of
// the plain hunks; reading: the Agent surface is on screen, the only time the layer draws its draft
function FileBody({
    agentId,
    source,
    f,
    hunkMargin,
    failed,
    comments,
    reading,
}: {
    agentId: string;
    // what the patch was read against, which an opened fold reads the file's text at
    source: ChangesSource;
    f: ChangesFile;
    hunkMargin: number;
    failed: boolean;
    comments?: FileComments;
    reading: boolean;
}) {
    const kept = useAtomValue(changesFoldsAtom(agentId))[f.change.path];
    const key = sourceKey(source);
    const live = useMemo(() => liveFolds(kept, key, f.hunks), [kept, key, f.hunks]);
    const shown = useMemo(
        () => unfold(f.hunks, live?.lines ?? null, live?.revealed ?? {}),
        [f.hunks, live?.lines, live?.revealed]
    );
    const file = useMemo(() => ({ ...f, hunks: shown.hunks }), [f, shown.hunks]);
    if (f.body === "loading") {
        // a failed read has no rows to wait for: the band above says so, and the header alone draws
        return failed ? null : (
            <div
                data-changes-loading
                aria-hidden
                className="flex flex-col gap-[8px] border-t border-edge-faint bg-surface-code px-[13px] py-[10px]"
            >
                {Array.from({ length: LOADING_ROWS }, (_, i) => (
                    <div key={i} className="flex gap-[10px]">
                        <SkeletonLine className="h-[12px] w-[28px]" />
                        <SkeletonLine className={cn("h-[12px]", i % 2 ? "w-[54%]" : "w-[72%]")} />
                    </div>
                ))}
            </div>
        );
    }
    if (f.body !== "hunks") {
        return (
            <div
                data-changes-note={f.body}
                className="border-t border-edge-faint bg-surface-code px-[13px] py-[8px] font-mono text-[11.5px] text-muted"
            >
                {DIFF_NOTES[f.body]}
            </div>
        );
    }
    const folds: HunksFolds = {
        folds: shown.folds,
        busy: live?.busy ?? null,
        failed: live?.failed ?? null,
        onOpen: (fold) => fireAndForget(() => openChangesFold(agentId, source, f.change.path, f.hunks, fold)),
    };
    return (
        <div
            // the container its rows measure for a second number column (diffrow.tsx)
            className="@container border-t border-edge-faint bg-surface-code py-[4px]"
            style={{ ["--hunk-mt" as string]: `${hunkMargin}px` }}
        >
            {comments != null ? (
                <RailCommentBody
                    file={file}
                    folds={folds}
                    refs={comments.refs}
                    source={comments.source}
                    reading={reading}
                    hunkClassName="scroll-mt-[var(--hunk-mt)]"
                />
            ) : (
                <DiffHunks
                    path={f.change.path}
                    hunks={file.hunks}
                    folds={folds}
                    hunkClassName="scroll-mt-[var(--hunk-mt)]"
                />
            )}
        </div>
    );
}
