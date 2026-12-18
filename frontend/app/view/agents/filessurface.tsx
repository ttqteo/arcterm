// frontend/app/view/agents/filessurface.tsx
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Diff surface: one left panel (diffpanel.tsx — a source dropdown over Commit | Log tabs) beside a wide diff
// (diffpane.tsx). Uncommitted work is row zero of the history, not a separate mode. The surface owns what to load and
// what the diff pane shows; the panel and the pane are views over the stores it feeds.

import { useSyncMonacoTheme } from "@/app/monaco/monacotheme";
import { getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { buildFilesBindings } from "@/app/store/keybindings/bindings";
import { useSurfaceListNav, type ListNavController } from "@/app/store/keybindings/listnav";
import { useKeybindings } from "@/app/store/keybindings/store";
import { joinRepoPath, sameRepoPath } from "@/util/paths";
import { fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { RotateCcw, RotateCw } from "lucide-react";
import { MotionConfig } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { agentDiffScope, projectDiffScope } from "./agentdiffnav";
import type { AgentsViewModel } from "./agents";
import { CommentSendBar } from "./commentsendbar";
import {
    commitListAtom,
    commitSelectedAtom,
    commitShownPaths,
    selectCommitTabFile,
    unversionedOpenAtom,
} from "./commitstore";
import { AGGREGATE, buildCompareRows, compareNavIds } from "./comparerows";
import {
    compareActiveChangesAtom,
    compareAggregateAtom,
    compareOnAtom,
    compareRefsAtom,
    compareSelectedFileAtom,
    compareSelectionAtom,
    compareSidesAtom,
    dismissFetchFailure,
    fetchStateOf,
    fetchStatesAtom,
    runFetch,
    selectCompareFile,
    selectCompareRow,
} from "./comparestore";
import { activeCommentSourceAtom, batchSourceFor } from "./diffcomments";
import type { CompareForm, DiffSelection } from "./diffcontent";
import { clearDiffPair, loadDiffPair } from "./diffcontentstore";
import { diffBody, panelAppliedKeyAtom, panelDirtyCount, panelTabAtom, panelTabToApply } from "./difflayout";
import { DiffPane } from "./diffpane";
import { DiffPanel } from "./diffpanel";
import {
    defaultRangeFor,
    historyOptsFor,
    measuredAgainst,
    originCwd,
    rangeKey,
    scopeKey,
    type DiffOrigin,
} from "./diffscope";
import { defaultFocusId, endedAgentScope, focusFollowAgent, subjectState } from "./diffsource";
import {
    agentCwdOf,
    filesErrorAtom,
    filesRefreshFailedAtom,
    filesStateAtom,
    lineCountsKnown,
    loadFilesForScope,
    reloadChanges,
    startChangesPoll,
    type FilesProject,
} from "./filesstore";
import { shownList } from "./filestep";
import { collapsedDirsAtom, treeModeAtom } from "./filetree";
import { activeReviewAtom, reviewSubjectFor } from "./reviewmarks";
import {
    activeChangesAtom,
    dismissRestoreNotice,
    historyFailureAtom,
    historyRowsAtom,
    loadHistory,
    noteSubject,
    noteSurfaceLeft,
    refreshHistoryIfMoved,
    resetHistory,
    restoreNoticeAtom,
    retryHistory,
    selectCommit,
    selectCommitFile,
    selectedCommitAtom,
    selectedFileAtom,
    setHistoryOpts,
    startFromTop,
} from "./githistorystore";
import { GitFailureNotice, GitFailurePanel, NotARepoPanel, SurfaceBanner } from "./gitstatepanels";
import type { GitChange } from "./gitstatus";
import { RESTORE_DISMISS_MS } from "./historyquery";
import { WORKING_TREE } from "./historyrows";
import { openLauncher } from "./launcherstore";
import { projectListAtom } from "./projectsstore";
import { revealSourcePicker } from "./sourcepicker";
import { SurfaceEmptyState, SurfaceError } from "./surfacescaffold";
import { worktreeLabel } from "./worktreesidebar";
import { diffSurfaceWidthAtom, panelShownFoldedAtom } from "./worktreesidebarstore";

// What the change poll saw, as one string: Review re-reads the whole patch only when this moves, not on
// every tick the way the single-file diff does (that one reads a single file).
function liveChangesKey(head: string, files: GitChange[] | undefined): string {
    return `${head}|${(files ?? []).map((f) => `${f.path}:${f.status}:${f.adds}:${f.dels}`).join(",")}`;
}

export function FilesSurface({ model }: { model: AgentsViewModel }) {
    const focusId = useAtomValue(model.focusIdAtom);
    const agents = useAtomValue(model.agentsAtom);
    const projects: FilesProject[] = useAtomValue(projectListAtom);
    const state = useAtomValue(filesStateAtom);
    const loadError = useAtomValue(filesErrorAtom);
    const refreshFailed = useAtomValue(filesRefreshFailedAtom);
    const historyRows = useAtomValue(historyRowsAtom);
    const historyFailure = useAtomValue(historyFailureAtom);
    const fetchStates = useAtomValue(fetchStatesAtom);
    const fetchState = fetchStateOf(fetchStates, state?.cwd);
    const restoreMsg = useAtomValue(restoreNoticeAtom);
    const selectedCommit = useAtomValue(selectedCommitAtom);
    const selectedFile = useAtomValue(selectedFileAtom);
    const activeChanges = useAtomValue(activeChangesAtom);
    const compareOn = useAtomValue(compareOnAtom);
    const compareRefs = useAtomValue(compareRefsAtom);
    const compareSides = useAtomValue(compareSidesAtom);
    const compareAggregate = useAtomValue(compareAggregateAtom);
    const compareSelection = useAtomValue(compareSelectionAtom);
    const compareFile = useAtomValue(compareSelectedFileAtom);
    const compareChanges = useAtomValue(compareActiveChangesAtom);
    const panelFolded = useAtomValue(panelShownFoldedAtom);
    const panelTab = useAtomValue(panelTabAtom);
    const commitLists = useAtomValue(commitListAtom);
    const commitSelecteds = useAtomValue(commitSelectedAtom);
    // what the Commit tab's list draws, so j/k walk its files in the same order
    const treeMode = useAtomValue(treeModeAtom);
    const collapsedDirs = useAtomValue(collapsedDirsAtom);
    const unversionedOpen = useAtomValue(unversionedOpenAtom);
    // a file clicked in a list, for Review to scroll to; n tells two clicks on one file apart
    const [reviewScroll, setReviewScroll] = useState<{ path: string; n: number } | null>(null);

    // The whole surface, panel included: the panel's fold is judged by it, so folding never moves it. Held as state, not
    // a ref: a first render of the empty state mounts no root, and an effect run once on mount never measured the one
    // that came later, so the width (and the panel's auto-fold under 1000px) waited for a remount.
    const [root, setRoot] = useState<HTMLDivElement | null>(null);
    const surfaceRef = useRef<HTMLDivElement>(null);

    // Rebuilt from the raw divergence on every render: buildCompareRows is pure and the input is at
    // most a few hundred commits, the same reasoning the history rows use.
    const compareRows = useMemo(
        () =>
            compareRefs == null
                ? []
                : buildCompareRows({
                      base: compareRefs.base,
                      head: compareRefs.head,
                      ahead: compareSides?.ahead ?? [],
                      behind: compareSides?.behind ?? [],
                      aggregate: compareAggregate,
                      now: Date.now(),
                  }),
        [compareRefs, compareSides, compareAggregate]
    );

    // The surface's stored subject: which repository, and which range within it.
    const scope = useAtomValue(model.diffScopeAtom);
    const origin = scope?.repo.origin;
    const agent = origin?.kind === "agent" ? agents.find((a) => a.id === origin.id) : undefined;

    const pickAgent = (id: string) => {
        const a = agents.find((x) => x.id === id);
        globalStore.set(model.diffScopeAtom, agentDiffScope(id, a?.name ?? id, a?.agent));
        globalStore.set(model.focusIdAtom, id);
    };
    const pickProject = (p: FilesProject) => {
        globalStore.set(model.diffScopeAtom, projectDiffScope(p.name, p.path));
    };
    const pickWorktree = (project: string, wt: GitWorktree) => {
        const origin: DiffOrigin = { kind: "worktree", path: wt.path, project };
        globalStore.set(model.diffScopeAtom, {
            repo: { origin, label: worktreeLabel(wt) },
            range: defaultRangeFor(origin),
        });
    };

    // Both rules live in diffsource.ts: whether focus may move the surface, and what to show when
    // nothing has been picked yet. The effects are the only part that has to be an effect.
    useEffect(() => {
        const a = focusFollowAgent(scope, focusId, agents);
        if (a != null) {
            globalStore.set(model.diffScopeAtom, agentDiffScope(a.id, a.name, a.agent));
        }
    }, [focusId, scope, agents]);

    useEffect(() => {
        const id = defaultFocusId(scope, focusId, agents);
        if (id != null) {
            globalStore.set(model.focusIdAtom, id);
        }
    }, [scope, focusId, agents]);

    // The surface unmounts on every nav switch; stamping the time on the way out is all it has to do.
    // The next history load decides whether anything is worth announcing (historyquery.restoreNotice).
    useEffect(() => () => noteSurfaceLeft(), []);

    // Keeps the change list from going stale while this surface is on screen; stops the moment it isn't.
    useEffect(() => startChangesPoll(), []);

    useEffect(() => {
        if (root == null) {
            return;
        }
        const measure = () => globalStore.set(diffSurfaceWidthAtom, root.clientWidth);
        const ro = new ResizeObserver(measure);
        ro.observe(root);
        measure();
        return () => ro.disconnect();
    }, [root]);

    useEffect(() => {
        if (restoreMsg == null) {
            return;
        }
        const t = setTimeout(() => dismissRestoreNotice(), RESTORE_DISMISS_MS);
        return () => clearTimeout(t);
    }, [restoreMsg]);

    // Which subject the surface is scoped to, in the same vocabulary filesstore's loader uses as its
    // guard token. Both the change-list load and the history load are keyed off this, so a deep link
    // built for one of them is claimable by the other.
    const loadScope = scope ? scopeKey(scope) : undefined;

    // The reader's own move to another subject is noted when the key changes, ahead of the load effects below and with
    // or without a change list: the history load waits for one, so a second switch made while the first subject's list
    // was still loading would reach the store only at its late read, after a click made in between (githistorystore.ts
    // noteSubject). A subject a caller named (openDiff) is already noted, and this is then a no-op.
    useEffect(() => {
        if (loadScope) {
            noteSubject(loadScope);
        }
    }, [loadScope]);

    useEffect(() => {
        if (scope == null) {
            return;
        }
        fireAndForget(() =>
            loadFilesForScope(scope, { transcriptPath: agent?.transcriptPath, blockId: agent?.blockId })
        );
    }, [loadScope, agent?.transcriptPath, agent?.blockId]);

    // The panel opens on the tab the subject calls for (difflayout.ts defaultPanelTab), once per subject and only when
    // its change list has arrived: a dirty project opens Commit, never Log off a list that has not landed. A comparison
    // is Log's own mode, so the key is the scope it interrupted: entering and leaving one never re-picks the tab.
    // Held in an atom, not a ref, so a return from another surface keeps the tab the person chose; openDiff clears it
    // when something else (the agent rail's View diff) sends them here.
    const tabScope =
        scope == null ? null : scope.range.kind === "compare" ? { ...scope, range: scope.range.from } : scope;
    const tabKey = tabScope ? scopeKey(tabScope) : "";
    const knownCwd = tabScope ? originCwd(tabScope.repo.origin) : null;
    // A working scope waits for a working-tree read: the agent's session-anchored one is still in the store just after a
    // project is picked, and it counts as dirty (panelDirtyCount).
    const workingCount = tabScope ? panelDirtyCount(tabScope.range.kind, state) : null;
    const listLoaded =
        workingCount != null && (knownCwd == null || (state?.cwd != null && sameRepoPath(state.cwd, knownCwd)));
    const dirtyCount = workingCount ?? 0;
    useEffect(() => {
        if (scope == null || tabScope == null) {
            return;
        }
        const next = panelTabToApply(
            globalStore.get(panelAppliedKeyAtom),
            tabKey,
            listLoaded,
            tabScope.repo.origin.kind,
            scope.range.kind,
            dirtyCount
        );
        if (next != null) {
            globalStore.set(panelAppliedKeyAtom, tabKey);
            globalStore.set(panelTabAtom, next);
        }
    }, [tabKey, listLoaded, dirtyCount]);

    // the comparison lives in the Log tab, whichever way it was entered (`c`, the button, a branch's View diff)
    useEffect(() => {
        if (compareOn) {
            globalStore.set(panelTabAtom, "log");
        }
    }, [compareOn]);

    // History follows whatever directory the change-list load resolved. The anchor and its labels are
    // derived from the range, and are pushed separately so switching range relabels without a re-read.
    useEffect(() => {
        // A null state means the change list is still loading, not that there is no repository here:
        // beginLoad() nulls it at the start of every load, including the one this surface fires on
        // every mount. Resetting on that transient would wipe the scroll offset, the filters and the
        // selection on every return to the surface — the exact state this surface exists to keep.
        if (state == null || scope == null) {
            return;
        }
        // A failed change-list read also lands here as isRepo:false, but a repository git cannot read
        // is not an absent one. Ask git for the history anyway: its refusal is what carries the real
        // message the failure panel shows.
        if (!state.cwd || (!state.isRepo && !loadError)) {
            resetHistory();
            return;
        }
        // loadScope names the subject this load is for, so it can claim a file an evidence card or an
        // agent's file rail asked for, once that scope's change set is in.
        fireAndForget(() => loadHistory(state.cwd, historyOptsFor(scope.range, state.ref), loadScope));
    }, [state?.cwd, state?.isRepo, state?.ref, loadScope, loadError]);

    useEffect(() => {
        if (scope == null || state == null) {
            return;
        }
        setHistoryOpts(historyOptsFor(scope.range, state.ref));
    }, [scope && rangeKey(scope.range), state?.ref]);

    // A commit landing under the open surface — an agent committing in the worktree this is scoped to,
    // or a commit made in another window — has to reach the commit column. The change-list poll above
    // is the only thing reading the repository on a timer, so HEAD rides along with it and this keys on
    // the sha: one log re-read per actual commit, nothing at all on a quiet tick. The store decides
    // whether the sha really moved, so the first value after a load is not a second read.
    useEffect(() => {
        refreshHistoryIfMoved(state?.head ?? "");
    }, [state?.head]);

    // Which range form the comparison is asking about. The scope is the one place that says so, which
    // is what keeps the file list and the diff pane from answering two different questions.
    const compareForm: CompareForm = scope?.range.kind === "compare" ? scope.range.form : "mergebase";

    // What the diff pane is showing. The header's +/- come from the row that is already loaded, so
    // opening a file costs no extra read.
    // The Commit tab owns the diff while it is open: the working tree against HEAD, whichever file its list has selected.
    // Its list is its own read (commitstore.ts), since an agent scope's change list is anchored at the session start.
    const list = shownList(panelTab, compareOn);
    const commitMode = list === "commit";
    const commitCwd = state?.cwd ?? null;
    const commitEntry = commitMode && commitCwd ? commitLists[commitCwd] : undefined;
    const shownPath = commitMode
        ? commitCwd
            ? (commitSelecteds[commitCwd] ?? null)
            : null
        : compareOn
          ? compareFile
          : selectedFile;
    const shownChanges = commitMode ? (commitEntry?.changes ?? null) : compareOn ? compareChanges : activeChanges;
    const selectedChange = shownChanges?.files.find((f) => f.path === shownPath) ?? null;
    // The working-tree side is live — an agent editing under this surface must not leave a stale diff
    // on screen. The change poll replaces filesStateAtom on every tick, so its identity IS the tick;
    // a commit or a comparison is immutable and stays out of the dep so it is read exactly once.
    const liveTick = !commitMode && !compareOn && selectedCommit === WORKING_TREE ? state : null;

    // A file clicked in a list (or stepped to from the folded header) opens in the diff, and Review scrolls to it.
    const revealFile = (path: string) => setReviewScroll((prev) => ({ path, n: (prev?.n ?? 0) + 1 }));
    const selectShownFile = (path: string) => {
        if (commitMode) {
            if (commitCwd) {
                selectCommitTabFile(commitCwd, path);
            }
            revealFile(path);
            return;
        }
        if (compareOn) {
            selectCompareFile(path);
            return;
        }
        if (selectedCommit != null) {
            selectCommitFile(selectedCommit, path);
        }
        revealFile(path);
    };

    // which commit the list is showing: null for the working-tree row and compare's aggregate row
    const shownCommit = compareOn
        ? compareSelection === AGGREGATE
            ? null
            : compareSelection
        : selectedCommit === WORKING_TREE
          ? null
          : selectedCommit;
    // the Commit tab's list picks what the next commit takes, so it carries no review checks
    const review = commitMode ? null : reviewSubjectFor(state?.cwd, scope?.range, shownCommit);

    // the `v` binding and the diff header act on the open file through this, not through the surface
    useEffect(() => {
        globalStore.set(
            activeReviewAtom,
            review == null || shownChanges == null
                ? null
                : { subject: review, files: shownChanges.files, open: shownPath, select: selectShownFile }
        );
        // selectShownFile is rebuilt each render; what it does follows the deps below
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [review, shownChanges, shownPath, compareOn, selectedCommit]);
    useEffect(() => () => globalStore.set(activeReviewAtom, null), []);

    // the pane and the send bar comment on this source without reaching into the surface; an ended agent
    // still publishes its key (cwd "") so its stored batch stays reachable. Keyed on the two roster
    // fields the source copies: any other roster tick must not republish it.
    const agentRunId = agent?.runId;
    const agentProject = agent?.project;
    const commentSource = useMemo(
        () => batchSourceFor(scope, state?.cwd, agent),
        [scope, state?.cwd, agent?.id, agentRunId, agentProject]
    );
    useEffect(() => {
        globalStore.set(activeCommentSourceAtom, commentSource);
    }, [commentSource]);
    useEffect(() => () => globalStore.set(activeCommentSourceAtom, null), []);

    // publish the visible column's rows for global j/k list-nav. cursor == selection: moving selects,
    // which loads that row's files and first diff. On the Commit tab the rows are its files as the list draws them
    // (the folded stepper's order), so the keys never move the Log's history out of sight. Must run before the early
    // return (hooks rules).
    const navIds =
        list === "commit"
            ? commitShownPaths(commitEntry?.changes.files ?? [], treeMode, collapsedDirs, unversionedOpen)
            : list === "compare"
              ? compareNavIds(compareRows)
              : (historyRows ?? []).map((r) => r.hash);
    const navCursor =
        list === "commit"
            ? (shownPath ?? undefined)
            : list === "compare"
              ? compareSelection
              : (selectedCommit ?? undefined);
    const navFile = shownPath;
    const listNav = useMemo<ListNavController | null>(
        () =>
            state?.cwd && navIds.length > 0
                ? {
                      surface: "files",
                      navigableIds: navIds,
                      cursorId: navCursor,
                      setCursor: (id) => {
                          if (list === "commit") {
                              selectCommitTabFile(state.cwd!, id);
                              revealFile(id);
                              return;
                          }
                          fireAndForget(() =>
                              list === "compare" ? selectCompareRow(state.cwd!, id) : selectCommit(state.cwd!, id)
                          );
                      },
                      activate:
                          navFile && state.cwd
                              ? () => getApi().openExternal(joinRepoPath(state.cwd!, navFile))
                              : undefined,
                      // Tab needs to know which side a row belongs to, which an id list cannot say.
                      rows: list === "compare" ? compareRows : undefined,
                  }
                : null,
        [state?.cwd, list, navIds.join("\n"), navCursor, navFile, compareRows]
    );
    useSurfaceListNav(listNav);

    // stable array: every run() reads live atoms, so it never needs rebuilding
    const filesBindings = useMemo(() => buildFilesBindings(), []);
    useKeybindings(filesBindings);

    // the diff pane is Monaco, which reads the same theme tokens the Code surface syncs
    useSyncMonacoTheme();

    // One place decides which two refs the pane reads; the three selection states differ only in
    // what they name, which is diffcontent.ts's whole job.
    useEffect(() => {
        const cwd = state?.cwd;
        if (!cwd || !shownPath) {
            clearDiffPair();
            return;
        }
        // In compare mode only the aggregate row means "the whole comparison"; a commit row there is
        // still one commit against its parent, exactly as in history.
        // a working-tree side carries the sha HEAD pointed at, so a comment made on it keeps naming that commit
        const sel: DiffSelection = commitMode
            ? { kind: "worktree", anchorRef: "", head: commitEntry?.head || state?.head || "" }
            : compareOn
              ? compareSelection === AGGREGATE
                  ? {
                        kind: "compare",
                        base: compareRefs?.base ?? "",
                        head: compareRefs?.head ?? "",
                        mergeBase: compareSides?.mergeBase ?? "",
                        form: compareForm,
                    }
                  : { kind: "commit", hash: compareSelection ?? "" }
              : selectedCommit === WORKING_TREE
                ? // a landed run's row reads base vs the run's own tip, not whatever is on disk now
                  {
                      kind: "worktree",
                      anchorRef: state?.ref ?? "",
                      head: state?.head ?? "",
                      ...(state?.end ? { end: state.end } : {}),
                  }
                : { kind: "commit", hash: selectedCommit ?? "" };
        fireAndForget(() => loadDiffPair(cwd, shownPath, sel, selectedChange?.from));
    }, [
        state?.cwd,
        state?.ref,
        state?.head,
        state?.end,
        shownPath,
        compareOn,
        compareRefs?.base,
        compareRefs?.head,
        compareSides?.mergeBase,
        compareSelection,
        compareForm,
        selectedCommit,
        liveTick,
        commitMode,
        commitEntry,
        selectedChange?.from,
    ]);

    // a scope set by a link (a run's evidence) names its own repo, so it shows even with no agent or project
    if (scope == null && agents.length === 0 && projects.length === 0) {
        return (
            <SurfaceEmptyState
                title="No changes to show"
                body="Start an agent or pick a project to see its changed files here."
                action={{ label: "New agent", onClick: () => openLauncher(model, "agent") }}
            />
        );
    }

    // what the body says for its subject: nothing picked yet, or an agent that has left the roster
    const subject = subjectState(scope, agents, projects);
    const endedScope =
        subject === "ended" && origin?.kind === "agent" ? endedAgentScope(agentCwdOf(origin.id), projects) : null;
    const endedPath = endedScope?.repo.origin.kind === "project" ? endedScope.repo.origin.path : "";
    // a broken read is checked first (diffBody): it also reports isRepo:false, and showing it as an absent repository
    // would hide the reason behind a screen that reads like normality. A history failure over a good change list stays
    // in the panel's Log tab, so the working tree, its list and the diff stay usable; compare reads no history, so a
    // history failure has nothing to replace there.
    const body = diffBody(historyFailure != null, state, loadError);
    const historyFailedInPanel = body === "history-failure-in-panel" && !compareOn;
    const wholeBodyFailure = body === "whole-body-failure" && historyFailure != null;
    const notARepo = body === "not-a-repo";
    const unreadable = wholeBodyFailure || notARepo || subject === "pick" || subject === "ended";
    // the panel holds the source dropdown, so a screen that says "pick another source" keeps it on show
    const showPanel = !panelFolded || unreadable;
    const commitShown = compareOn
        ? compareSelection === AGGREGATE
            ? null
            : compareSelection
        : selectedCommit === WORKING_TREE
          ? null
          : selectedCommit;

    return (
        <MotionConfig reducedMotion="user">
            <div ref={setRoot} className="absolute inset-0 flex min-h-0">
                {showPanel ? (
                    <DiffPanel
                        model={model}
                        agents={agents}
                        projects={projects}
                        scope={scope}
                        focusId={focusId}
                        state={state}
                        compareRows={compareRows}
                        onPickAgent={pickAgent}
                        onPickProject={pickProject}
                        onPickWorktree={pickWorktree}
                        onRevealFile={revealFile}
                        unreadable={unreadable}
                        historyFailure={historyFailedInPanel ? historyFailure : null}
                        review={review}
                    />
                ) : null}
                <div ref={surfaceRef} className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <div className="flex-none pt-[10px] empty:hidden">
                        {restoreMsg ? (
                            <SurfaceBanner
                                data-restore-notice
                                tone="neutral"
                                icon={<RotateCcw size={14} />}
                                action={{ label: "Start from the top", onClick: startFromTop }}
                                onDismiss={dismissRestoreNotice}
                            >
                                <span className="min-w-0 flex-1 truncate text-ink-hi">{restoreMsg}</span>
                            </SurfaceBanner>
                        ) : null}

                        {fetchState.failure ? (
                            <GitFailureNotice
                                failure={fetchState.failure}
                                onRetry={() => state?.cwd && fireAndForget(() => runFetch(state.cwd!))}
                                onDismiss={() => state?.cwd && dismissFetchFailure(state.cwd)}
                            />
                        ) : null}

                        {/* one failed poll tick keeps the last good read on screen; this says it is stale, and stays
                            until a read succeeds */}
                        {refreshFailed && subject === "ready" ? (
                            <SurfaceBanner
                                data-refresh-failed
                                tone="neutral"
                                icon={<RotateCw size={14} />}
                                action={{
                                    label: "Retry",
                                    onClick: () => fireAndForget(() => reloadChanges(state?.cwd ?? null)),
                                }}
                            >
                                <span className="min-w-0 flex-1 truncate text-ink-hi">
                                    Couldn’t refresh · showing the last read
                                </span>
                            </SurfaceBanner>
                        ) : null}

                        {/* git listed the working tree's files but one it could not read failed every line count; the
                            exit status is already inside git's text */}
                        {state?.numstatError && subject === "ready" ? (
                            <GitFailureNotice
                                title="Line counts unavailable"
                                note="the changed files are still listed"
                                failure={{ command: "git diff --numstat", exitcode: -1, stderr: state.numstatError }}
                                onRetry={() => fireAndForget(() => reloadChanges(state.cwd))}
                            />
                        ) : null}
                    </div>

                    {/* the detailed panel below says the same thing with git's own words behind it */}
                    {loadError && historyFailure == null ? (
                        <SurfaceError message="Couldn’t read this repository." />
                    ) : null}

                    {subject === "pick" ? (
                        <SurfaceEmptyState
                            title="Pick something to review"
                            body="Choose an agent or a project to see its changes."
                            action={{ label: "Choose a source", onClick: revealSourcePicker }}
                        />
                    ) : subject === "ended" ? (
                        <div data-subject-ended className="flex min-h-0 flex-1 flex-col">
                            <div className="min-h-0 flex-1">
                                {endedScope ? (
                                    <SurfaceEmptyState
                                        title="This agent has ended"
                                        body={`Its changes are in ${endedPath}.`}
                                        action={{
                                            label: "Open its folder",
                                            onClick: () => globalStore.set(model.diffScopeAtom, endedScope),
                                        }}
                                    />
                                ) : (
                                    <SurfaceEmptyState
                                        title="This agent has ended"
                                        body="Its folder was never read. Choose an agent or a project to see its changes."
                                        action={{ label: "Choose a source", onClick: revealSourcePicker }}
                                    />
                                )}
                            </div>
                            {/* an ended agent's pending comments are still its batch to send */}
                            <CommentSendBar model={model} />
                        </div>
                    ) : wholeBodyFailure && historyFailure ? (
                        <GitFailurePanel failure={historyFailure} onRetry={() => retryHistory()} />
                    ) : notARepo && state?.cwd ? (
                        <NotARepoPanel path={state.cwd} onChooseSource={revealSourcePicker} />
                    ) : (
                        <DiffPane
                            path={shownPath}
                            adds={selectedChange?.adds ?? 0}
                            dels={selectedChange?.dels ?? 0}
                            // "Open in editor" only makes sense for a path that exists in the working tree
                            editorCwd={
                                commitMode || (!compareOn && selectedCommit === WORKING_TREE)
                                    ? (state?.cwd ?? null)
                                    : null
                            }
                            // "Open in Code" wants only the repository: the Code surface always shows the
                            // working-tree file, and says so itself when the path is gone
                            repoCwd={state?.cwd ?? null}
                            nothingToCompare={
                                compareOn &&
                                compareSelection === AGGREGATE &&
                                compareChanges != null &&
                                compareChanges.files.length === 0
                                    ? { base: compareRefs?.base ?? "", head: compareRefs?.head ?? "" }
                                    : null
                            }
                            // the scope's own row of the Agent's edits range is the list shown; a commit row of it, the
                            // Commit tab and a comparison keep the commit words. `state.edits` is set only by that range's
                            // own load, so a frame still holding another range's read does not count
                            edits={
                                !commitMode &&
                                !compareOn &&
                                selectedCommit === WORKING_TREE &&
                                scope?.range.kind === "edits"
                                    ? (state?.edits ?? null)
                                    : null
                            }
                            model={model}
                            against={
                                commitMode
                                    ? selectedChange?.status === "?"
                                        ? "new file"
                                        : "vs HEAD"
                                    : scope
                                      ? measuredAgainst({ range: scope.range, commit: commitShown })
                                      : ""
                            }
                            folded={panelFolded}
                            onStepFile={selectShownFile}
                            lineCounts={lineCountsKnown(
                                state,
                                !commitMode && !compareOn && selectedCommit === WORKING_TREE
                            )}
                            review={
                                commitMode
                                    ? {
                                          source: "worktree",
                                          base: "",
                                          end: "",
                                          refreshKey: liveChangesKey(
                                              commitEntry?.head ?? "",
                                              commitEntry?.changes.files
                                          ),
                                          scrollTo: reviewScroll,
                                      }
                                    : compareOn || selectedCommit == null
                                      ? null
                                      : {
                                            source: selectedCommit === WORKING_TREE ? "worktree" : selectedCommit,
                                            subject: (historyRows ?? []).find((r) => r.hash === selectedCommit)?.subject,
                                            // the file list's own base, so Review shows what the list shows
                                            base: state?.ref ?? "",
                                            // a landed run is read up to its own tip, as its file list is
                                            end: state?.end ?? "",
                                            refreshKey:
                                                liveTick == null
                                                    ? ""
                                                    : liveChangesKey(liveTick.head, liveTick.changes?.files),
                                            scrollTo: reviewScroll,
                                        }
                            }
                        />
                    )}
                </div>
            </div>
        </MotionConfig>
    );
}
