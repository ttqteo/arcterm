// frontend/app/view/agents/diffpanel.tsx
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The Diff surface's left panel: a top bar with the source dropdown and the sync bar (syncbar.tsx), a Commit | Log tab strip, and the tab's
// body. Log is the history graph over the selected commit, split by a draggable divider; with a comparison on, the
// graph gives way to the branch's own commits under a compare bar. Commit is the tick list, message box and Commit button
// (committab.tsx). The panel is a view over the stores; the surface owns what to load.

import { Segmented } from "@/app/element/segmented";
import { globalStore } from "@/app/store/jotaiStore";
import { formatChordString } from "@/util/keysym";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { X } from "lucide-react";
import { useRef, useState } from "react";
import { editsApply } from "./agentedits";
import type { AgentsViewModel } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import { AggregatePane } from "./aggregatepane";
import { CommitPane } from "./commitpane";
import { CommitTab } from "./committab";
import { CompareColumn } from "./comparecolumn";
import { AGGREGATE, type CompareCommitRow, type CompareRow } from "./comparerows";
import {
    compareActiveChangesAtom,
    compareActiveChangesStatusAtom,
    compareBranchesAtom,
    compareErrorAtom,
    compareOnAtom,
    compareRefsAtom,
    compareSelectedFileAtom,
    compareSelectionAtom,
    compareSidesAtom,
    enterCompare,
    leaveCompare,
    retrySelectedCompareRow,
    selectCompareFile,
    selectCompareRow,
    setCompareForm,
    setCompareRefs,
    swapCompareRefs,
} from "./comparestore";
import type { CompareForm } from "./diffcontent";
import {
    clampLogSplit,
    clampPanelWidth,
    commitTabCount,
    LOG_SPLIT_DEFAULT,
    logSplitAtom,
    PANEL_WIDTH_DEFAULT,
    panelTabAtom,
    panelWidthAtom,
    type PanelTab,
} from "./difflayout";
import { setRangeChoice } from "./diffrangechoice";
import { defaultRangeFor, type DiffScope, type RangeChoice } from "./diffscope";
import { diffScopeAtom } from "./diffscopeatom";
import type { FilesProject, FilesState } from "./filesstore";
import {
    activeChangesAtom,
    activeChangesStatusAtom,
    graphOnAtom,
    historyAppendAtom,
    historyFilteredAtom,
    historyFiltersAtom,
    historyHasMoreAtom,
    historyRowsAtom,
    historyScrollAtom,
    loadMoreHistory,
    retryHistory,
    retrySelectedCommit,
    selectCommitFile,
    selectedCommitAtom,
    selectedFileAtom,
    selectHistoryRow,
} from "./githistorystore";
import { GitFailureColumn } from "./gitstatepanels";
import { HistoryPane } from "./historypane";
import { countLabel } from "./historyquery";
import { commitCount, paneCaption, worktreeHeading } from "./historyrows";
import { logLayout } from "./loglayout";
import { RefPicker } from "./refpicker";
import { SourcePicker } from "./sourcepicker";
import { SyncBar, SyncFailure } from "./syncbar";
import type { ReviewSubject } from "./reviewmarks";

const TAB_BASE = "flex items-center gap-[6px] border-b-2 px-[10px] text-[12px] font-semibold";

function PanelTabButton({ id, count, active }: { id: PanelTab; count?: number | null; active: boolean }) {
    return (
        <button
            role="tab"
            data-panel-tab={id}
            aria-selected={active}
            onClick={() => globalStore.set(panelTabAtom, id)}
            title={
                id === "commit" ? `Commit (${formatChordString("Shift:c")})` : `Log (${formatChordString("Shift:h")})`
            }
            className={cn(
                TAB_BASE,
                active ? "border-foreground text-ink-hi" : "border-transparent text-muted hover:text-ink-hi"
            )}
        >
            {id === "commit" ? "Commit" : "Log"}
            {id === "commit" && count != null && count > 0 ? (
                <span className="text-[10.5px] font-medium tabular-nums text-muted">{count}</span>
            ) : null}
        </button>
    );
}

// A Claude agent's two ranges, as a switch under the panel's header row. Here and not in the scope's own row: that row
// draws only while it is the selected one, so a commit selected under Since session start would hide the way back. The
// choice is kept per agent (diffrangechoice.ts) so a return from another surface opens on it, and the scope is set
// from it at once; filessurface's load effects follow the new range key.
function RangeSwitch({ model, scope }: { model: AgentsViewModel; scope: DiffScope }) {
    const origin = scope.repo.origin;
    if (origin.kind !== "agent" || !editsApply(origin.runtime)) {
        return null;
    }
    if (scope.range.kind !== "edits" && scope.range.kind !== "session") {
        return null;
    }
    const choose = (choice: RangeChoice) => {
        setRangeChoice(origin.id, choice);
        globalStore.set(model.diffScopeAtom, { ...scope, range: defaultRangeFor(origin, choice) });
    };
    return (
        <div data-range-switch className="flex flex-none items-center border-b border-border px-[8px] py-[6px]">
            <Segmented<RangeChoice>
                role="group"
                ariaLabel="What to show"
                value={scope.range.kind}
                onChange={choose}
                options={[
                    {
                        key: "edits",
                        label: "Agent's edits",
                        title: "Only the files this agent changed, rebuilt from its transcript",
                        dataAttrs: { "data-range-choice": "edits" },
                    },
                    {
                        key: "session",
                        label: "Since session start",
                        title: "Everything that changed in the working tree since this session started",
                        dataAttrs: { "data-range-choice": "session" },
                    },
                ]}
            />
        </div>
    );
}

// The compare bar: the two refs, swap and leave, how far apart they are and which range form the file list reads.
function CompareBar({
    state,
    pickerOpen,
    setPickerOpen,
}: {
    state: FilesState | null;
    pickerOpen: boolean;
    setPickerOpen: (v: boolean) => void;
}) {
    const refs = useAtomValue(compareRefsAtom);
    const sides = useAtomValue(compareSidesAtom);
    const branches = useAtomValue(compareBranchesAtom);
    const scope = useAtomValue(diffScopeAtom);
    const form: CompareForm = scope?.range.kind === "compare" ? scope.range.form : "mergebase";
    const cwd = state?.cwd ?? undefined;
    const stop = () => {
        setPickerOpen(false);
        leaveCompare();
    };
    return (
        <div data-compare-bar className="flex flex-none flex-col gap-[6px] border-b border-border p-[8px]">
            <div className="flex items-center gap-[6px]">
                <RefPicker
                    base={refs?.base ?? ""}
                    head={refs?.head ?? ""}
                    branches={branches}
                    editing={pickerOpen}
                    onEdit={() => setPickerOpen(true)}
                    onApply={(b, h) => {
                        setPickerOpen(false);
                        if (cwd) {
                            fireAndForget(() => setCompareRefs(cwd, b, h));
                        }
                    }}
                    onCancel={() => setPickerOpen(false)}
                    onSwap={() => cwd && fireAndForget(() => swapCompareRefs(cwd))}
                />
                <button
                    onClick={stop}
                    aria-label="Leave compare"
                    title="Back to the log (Esc)"
                    className="flex h-[26px] w-[26px] flex-none items-center justify-center rounded-[6px] text-ink-mid hover:bg-surface-hover hover:text-ink-hi"
                >
                    <X size={13} />
                </button>
            </div>
            <div className="flex items-center gap-[8px] text-[11px] text-muted">
                {sides != null ? (
                    <>
                        <span className="tabular-nums text-foreground">{sides.ahead.length} ahead</span>
                        <span>·</span>
                        <span className="tabular-nums">{sides.behind.length} behind</span>
                    </>
                ) : null}
                <span className="flex-1" />
                <span role="group" aria-label="What to compare" className="flex flex-none gap-[4px]">
                    {(["mergebase", "tips"] as const).map((f) => (
                        <button
                            key={f}
                            data-compare-form={f}
                            onClick={() => cwd && fireAndForget(() => setCompareForm(cwd, f))}
                            aria-pressed={form === f}
                            title={
                                f === "mergebase"
                                    ? `Only what ${refs?.head || "the branch"} added since it left ${refs?.base || "the base"} (three dots)`
                                    : "Everything that differs between the two tips (two dots)"
                            }
                            className={cn(
                                "rounded-[5px] border px-[7px] py-[1px] text-[11px]",
                                form === f
                                    ? "border-edge-strong bg-surface-raised text-ink-hi"
                                    : "border-edge-mid text-ink-mid hover:text-ink-hi"
                            )}
                        >
                            {f === "mergebase" ? `since it left ${refs?.base || "base"}` : "tip to tip"}
                        </button>
                    ))}
                </span>
            </div>
        </div>
    );
}

export function DiffPanel({
    model,
    agents,
    projects,
    scope,
    focusId,
    state,
    compareRows,
    onPickAgent,
    onPickProject,
    onPickWorktree,
    onRevealFile,
    unreadable,
    historyFailure = null,
    review,
}: {
    // the sync failure's "Open a terminal here" launches through it
    model: AgentsViewModel;
    agents: AgentVM[];
    projects: FilesProject[];
    scope: DiffScope | null;
    focusId: string | undefined;
    state: FilesState | null;
    compareRows: CompareRow[];
    onPickAgent: (id: string) => void;
    onPickProject: (p: FilesProject) => void;
    onPickWorktree: (project: string, wt: GitWorktree) => void;
    // a file clicked in a list: Review scrolls to it
    onRevealFile: (path: string) => void;
    // the repository cannot be read: the surface says so beside the panel, and the tabs have nothing to list
    unreadable: boolean;
    // the history read failed but the change list is good: the Log tab says so in place of the commit list, and the
    // working tree, its list and the diff stay usable
    historyFailure?: GitFailure | null;
    // the Log tab's lists' review subject (reviewmarks.ts); null draws no checks
    review: ReviewSubject | null;
}) {
    const tab = useAtomValue(panelTabAtom);
    const width = clampPanelWidth(useAtomValue(panelWidthAtom));
    const split = clampLogSplit(useAtomValue(logSplitAtom));
    const compareOn = useAtomValue(compareOnAtom);
    // the ref picker's own open/closed state: `c` and a click on the chip open it, Enter/Escape close it
    const [pickerOpen, setPickerOpen] = useState(false);
    const logRef = useRef<HTMLDivElement>(null);
    const widthDrag = useRef<{ x: number; w: number } | null>(null);
    const splitDrag = useRef<{ y: number; f: number } | null>(null);

    const historyRows = useAtomValue(historyRowsAtom);
    const historyFilters = useAtomValue(historyFiltersAtom);
    const historyFiltered = useAtomValue(historyFilteredAtom);
    const historyScroll = useAtomValue(historyScrollAtom);
    const historyHasMore = useAtomValue(historyHasMoreAtom);
    const historyAppend = useAtomValue(historyAppendAtom);
    const graphOn = useAtomValue(graphOnAtom);
    const selectedCommit = useAtomValue(selectedCommitAtom);
    const selectedFile = useAtomValue(selectedFileAtom);
    const activeChanges = useAtomValue(activeChangesAtom);
    const activeChangesStatus = useAtomValue(activeChangesStatusAtom);
    const compareRefs = useAtomValue(compareRefsAtom);
    const compareSides = useAtomValue(compareSidesAtom);
    const compareSelection = useAtomValue(compareSelectionAtom);
    const compareFile = useAtomValue(compareSelectedFileAtom);
    const compareError = useAtomValue(compareErrorAtom);
    const compareChanges = useAtomValue(compareActiveChangesAtom);
    const compareChangesStatus = useAtomValue(compareActiveChangesStatusAtom);

    const cwd = state?.cwd ?? undefined;
    const compareForm: CompareForm = scope?.range.kind === "compare" ? scope.range.form : "mergebase";
    const selectedRow = (historyRows ?? []).find((r) => r.hash === selectedCommit) ?? null;

    // Entering compare is a repo-scoped two-ref read, so it needs a cwd and a branch to start from.
    const startCompare = () => {
        if (!state?.cwd || !state.isRepo) {
            return;
        }
        setPickerOpen(true);
        fireAndForget(() => enterCompare(state.cwd!, state.branch ?? ""));
    };

    const logBottom = compareOn ? (
        compareSelection === AGGREGATE ? (
            <AggregatePane
                base={compareRefs?.base ?? ""}
                head={compareRefs?.head ?? ""}
                form={compareForm}
                mergeBase={compareSides?.mergeBase ?? ""}
                changes={compareChanges}
                listStatus={compareChangesStatus}
                selectedFile={compareFile}
                onSelectFile={(path) => selectCompareFile(path)}
                review={review}
            />
        ) : (
            // a compare commit row *is* a HistoryRow, so the shipped pane takes it directly
            <CommitPane
                row={
                    (compareRows.find((r) => r.kind === "commit" && r.id === compareSelection) as
                        | CompareCommitRow
                        | undefined) ?? null
                }
                changes={compareChanges}
                listStatus={compareChangesStatus}
                onRetry={retrySelectedCompareRow}
                selectedFile={compareFile}
                onSelectFile={(path) => selectCompareFile(path)}
                review={review}
            />
        )
    ) : (
        <CommitPane
            row={selectedRow}
            listStatus={activeChangesStatus}
            onRetry={retrySelectedCommit}
            caption={scope && state ? paneCaption(scope.range, state) : undefined}
            heading={scope ? worktreeHeading(scope.range) : undefined}
            changes={activeChanges}
            selectedFile={selectedFile}
            onSelectFile={(path) => {
                if (selectedCommit != null) {
                    selectCommitFile(selectedCommit, path);
                }
                onRevealFile(path);
            }}
            review={review}
        />
    );

    return (
        <div
            data-diff-panel="open"
            style={{ width }}
            className="relative flex min-h-0 flex-none flex-col border-r border-border bg-surface"
        >
            <div className="flex h-[40px] flex-none items-center gap-[6px] border-b border-border pl-[6px] pr-[8px]">
                <SourcePicker
                    agents={agents}
                    projects={projects}
                    scope={scope}
                    focusId={focusId}
                    filesState={state}
                    onPickAgent={onPickAgent}
                    onPickProject={onPickProject}
                    onPickWorktree={onPickWorktree}
                />
                <SyncBar agents={agents} state={state} />
            </div>
            {scope && !compareOn ? <RangeSwitch model={model} scope={scope} /> : null}
            <SyncFailure model={model} agents={agents} scope={scope} state={state} />
            <div className="flex h-[34px] flex-none items-stretch gap-[2px] border-b border-border px-[8px]">
                <div role="tablist" className="flex items-stretch gap-[2px]">
                    <PanelTabButton id="commit" count={commitTabCount(state)} active={tab === "commit"} />
                    <PanelTabButton id="log" active={tab === "log"} />
                </div>
                <div className="flex-1" />
                {tab === "log" && !compareOn ? (
                    <button
                        data-compare-button
                        onClick={startCompare}
                        title="Compare two refs (c)"
                        className="h-[24px] flex-none self-center rounded-[6px] border border-edge-mid px-[9px] text-[11px] text-ink-mid hover:border-edge-strong hover:text-ink-hi"
                    >
                        Compare…
                    </button>
                ) : null}
            </div>

            {unreadable ? null : tab === "commit" ? (
                <div role="tabpanel" data-panel-body="commit" className="flex min-h-0 flex-1 flex-col">
                    <CommitTab cwd={cwd} agents={agents} onRevealFile={onRevealFile} />
                </div>
            ) : (
                <>
                    {compareOn ? (
                        <CompareBar state={state} pickerOpen={pickerOpen} setPickerOpen={setPickerOpen} />
                    ) : null}
                    <div ref={logRef} role="tabpanel" data-panel-body="log" className="flex min-h-0 flex-1 flex-col">
                        <div
                            style={{ flexBasis: `${split * 100}%` }}
                            className="flex min-h-0 flex-none flex-col overflow-hidden"
                        >
                            {compareOn ? (
                                <CompareColumn
                                    rows={compareRows}
                                    selected={compareSelection}
                                    mergeBase={compareSides?.mergeBase ?? ""}
                                    mergeBaseTs={compareSides?.mergeBaseTs ?? 0}
                                    error={compareError}
                                    loading={compareSides == null && compareError == null}
                                    onSelect={(id) => cwd && fireAndForget(() => selectCompareRow(cwd, id))}
                                />
                            ) : (
                                // in place of the commit list when its read failed; the working-tree row is the only row
                                // a failed read leaves, and with no row the pane would read "No commits", which is not
                                // what happened
                                <div className="flex min-h-0 flex-1 flex-col">
                                    {historyFailure ? (
                                        <GitFailureColumn failure={historyFailure} onRetry={retryHistory} />
                                    ) : null}
                                    {historyFailure && (historyRows?.length ?? 0) === 0 ? null : (
                                        <HistoryPane
                                            rows={historyRows ?? []}
                                            selected={selectedCommit}
                                            // a filtered set mostly lacks its own parents, so lane assignment would
                                            // sprawl to the fold limit and draw edges to commits that are not there
                                            graphOn={graphOn && !historyFiltered}
                                            layout={logLayout(width)}
                                            loading={historyRows == null}
                                            countLabel={countLabel(
                                                historyFilters,
                                                commitCount(historyRows ?? []),
                                                historyRows == null
                                            )}
                                            filtered={historyFiltered}
                                            initialScroll={historyScroll}
                                            hasMore={historyHasMore}
                                            appendState={historyAppend}
                                            // the rows' own repository: the change list's cwd is null while a range change re-reads it
                                            onSelect={(hash) => fireAndForget(() => selectHistoryRow(hash))}
                                            onScroll={(top) => globalStore.set(historyScrollAtom, top)}
                                            onLoadMore={() => fireAndForget(() => loadMoreHistory())}
                                        />
                                    )}
                                </div>
                            )}
                        </div>
                        <div
                            data-log-split
                            role="separator"
                            aria-orientation="horizontal"
                            aria-valuemin={25}
                            aria-valuemax={80}
                            aria-valuenow={Math.round(split * 100)}
                            onPointerDown={(e) => {
                                e.currentTarget.setPointerCapture(e.pointerId);
                                splitDrag.current = { y: e.clientY, f: split };
                                e.preventDefault();
                            }}
                            onPointerMove={(e) => {
                                const d = splitDrag.current;
                                const h = logRef.current?.getBoundingClientRect().height ?? 0;
                                if (d != null && h > 0) {
                                    globalStore.set(logSplitAtom, clampLogSplit(d.f + (e.clientY - d.y) / h));
                                }
                            }}
                            onPointerUp={(e) => {
                                splitDrag.current = null;
                                e.currentTarget.releasePointerCapture?.(e.pointerId);
                            }}
                            onDoubleClick={() => globalStore.set(logSplitAtom, LOG_SPLIT_DEFAULT)}
                            title="Drag to resize · double-click for the default height"
                            className="h-[5px] flex-none cursor-row-resize border-t border-border hover:bg-surface-hover"
                        />
                        <div className="flex min-h-0 flex-1 flex-col">{logBottom}</div>
                    </div>
                </>
            )}

            <div
                data-panel-resize
                role="separator"
                aria-orientation="vertical"
                aria-valuemin={280}
                aria-valuemax={560}
                aria-valuenow={width}
                onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    widthDrag.current = { x: e.clientX, w: width };
                    e.preventDefault();
                }}
                onPointerMove={(e) => {
                    const d = widthDrag.current;
                    if (d != null) {
                        globalStore.set(panelWidthAtom, clampPanelWidth(d.w + e.clientX - d.x));
                    }
                }}
                onPointerUp={(e) => {
                    widthDrag.current = null;
                    e.currentTarget.releasePointerCapture?.(e.pointerId);
                }}
                onDoubleClick={() => globalStore.set(panelWidthAtom, PANEL_WIDTH_DEFAULT)}
                title="Drag to resize · double-click for the default width"
                className="absolute inset-y-0 -right-[3px] z-20 w-[6px] cursor-col-resize hover:bg-edge-strong/40"
            />
        </div>
    );
}
