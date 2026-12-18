// frontend/app/view/agents/githistorystore.ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Commit-history state for the Diff surface. Mirrors filesstore.ts: module-level atoms written by
// async loaders via globalStore, with a guard token so a stale load cannot clobber a newer one.
// Module scope is deliberate — the surface unmounts on nav switch, so anything held in component
// state would be lost; the selected commit, the open file, the filters, the scroll offset and the
// spot each subject was left on all survive here. Derivation is pure and lives elsewhere: rows in
// historyrows.ts, the query and its labels in historyquery.ts.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type PrimitiveAtom } from "jotai";
import { devCommitFault, type ChangesStatus } from "./changesstatus";
import { compareActiveChangesAtom, compareActiveChangesStatusAtom, compareOnAtom } from "./comparestore";
import { historyKey, type LoadHistoryOpts } from "./diffscope";
import { consumeFileLink, filesHeldCountAtom, filesStateAtom, selectFile, type FilesState } from "./filesstore";
import { firstShownPath } from "./filestep";
import { parseGitChanges, type GitChanges } from "./gitstatus";
import {
    FILTER_DEBOUNCE_MS,
    HISTORY_PAGE_SIZE,
    HISTORY_RPC_TIMEOUT_MS,
    NO_FILTERS,
    anyFilterActive,
    hasMorePages,
    restoreNotice,
    toHistoryQuery,
    type HistoryFilters,
} from "./historyquery";
import { WORKING_TREE, buildRows, keepSelection, keptRowNeedsRead, type HistoryRow } from "./historyrows";

// Raw commits, accumulated across loaded pages. null = nothing read yet (the pane shows a skeleton).
export const historyCommitsAtom = atom<HistoryCommit[] | null>(null) as PrimitiveAtom<HistoryCommit[] | null>;
export const historyHeadAtom = atom<string>("") as PrimitiveAtom<string>;
// A described git failure, deliberately distinct from "this is not a repository" (isrepo:false).
export const historyFailureAtom = atom<GitFailure | null>(null) as PrimitiveAtom<GitFailure | null>;
export const historyFiltersAtom = atom<HistoryFilters>(NO_FILTERS) as PrimitiveAtom<HistoryFilters>;
export const historyHasMoreAtom = atom<boolean>(false) as PrimitiveAtom<boolean>;
export const historyAppendAtom = atom<"idle" | "loading" | "failed">("idle") as PrimitiveAtom<
    "idle" | "loading" | "failed"
>;
export const historyScrollAtom = atom<number>(0) as PrimitiveAtom<number>;
export const restoreNoticeAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
// null = nothing selected yet; WORKING_TREE ("") = the uncommitted row; otherwise a commit hash
export const selectedCommitAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
export const selectedFileAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
export const graphOnAtom = atom<boolean>(true) as PrimitiveAtom<boolean>;
// When the in-flight read started with nothing on screen; null once it settles. Feeds the pane's
// slow-read notice, so only a read the user is actually waiting on sets it.
export const historyLoadStartedAtom = atom<number | null>(null) as PrimitiveAtom<number | null>;

const commitChangesAtom = atom<GitChanges | null>(null) as PrimitiveAtom<GitChanges | null>;
// What the selected commit's read is doing. commitChangesAtom is null both while it loads and after it
// fails, so the file list could not tell "0 files" from "not read yet" without this.
export const commitChangesStatusAtom = atom<ChangesStatus>("ready") as PrimitiveAtom<ChangesStatus>;
// The scope's anchor/labels, held so the debounced filter reload can reissue the same scoped read.
const historyOptsAtom = atom<LoadHistoryOpts>({}) as PrimitiveAtom<LoadHistoryOpts>;
// When the current page was read. Relative ages are computed against this rather than a live clock,
// so the derived rows below are stable between reads instead of changing on every unrelated render.
const historyNowAtom = atom<number>(0) as PrimitiveAtom<number>;
// Stamped when the surface unmounts; read once by the next load to decide whether to announce a
// restore. null = we are not returning from anywhere.
const historyLeftAtAtom = atom<number | null>(null) as PrimitiveAtom<number | null>;

export const historyFilteredAtom = atom((get) => anyFilterActive(get(historyFiltersAtom)));

// Derived, not stored: appending a page must not duplicate the divider / uncommitted-row logic that
// buildRows already owns, so every page lands in historyCommitsAtom and the rows fall out of it.
export const historyRowsAtom = atom<HistoryRow[] | null>((get) => {
    const commits = get(historyCommitsAtom);
    if (commits == null) {
        return null;
    }
    const opts = get(historyOptsAtom);
    return buildRows(commits, {
        head: get(historyHeadAtom),
        // A filter suppresses the synthetic uncommitted row: it is not a commit, so it cannot satisfy
        // an author, path or text filter, and pinning it atop a filtered list would misreport the
        // result. buildRows already omits the row when the count is 0, so nothing else changes.
        dirtyFileCount: get(historyFilteredAtom) ? 0 : dirtyCount(get(filesStateAtom), get(filesHeldCountAtom)),
        rowLabel: opts.rowLabel,
        anchor: opts.anchor,
        anchorLabel: opts.anchorLabel,
        // set when the scope has no commits to list: buildRows then ignores any loaded for the range before it, which
        // a flip between ranges leaves in the store until the next load lands
        noCommits: opts.noCommits,
        now: get(historyNowAtom),
    });
});

// A null change list is one being re-read (a range or scope change): the rows on screen are the last list's until the
// new one lands, so its scope row keeps the count it had rather than vanishing for the length of the read.
function dirtyCount(state: FilesState | null, held: number): number {
    return state == null ? held : (state.changes?.files.length ?? 0);
}

// Panes 2 and 3 read one source regardless of what is selected: the working-tree row reuses the
// scope's already-loaded change set from filesstore, a commit uses its own.
export const activeChangesAtom = atom<GitChanges | null>((get) =>
    get(selectedCommitAtom) === WORKING_TREE ? (get(filesStateAtom)?.changes ?? null) : get(commitChangesAtom)
);

// The status of the list the Diff surface is showing, whichever source feeds it: a compare range reads its
// own, the working-tree row waits for the scope's change list, and a commit reads its own status. Nothing
// selected has no list to be loading.
export const activeChangesStatusAtom = atom<ChangesStatus>((get) => {
    if (get(compareOnAtom)) {
        return get(compareActiveChangesStatusAtom);
    }
    const selected = get(selectedCommitAtom);
    if (selected == null) {
        return "ready";
    }
    if (selected === WORKING_TREE) {
        return get(filesStateAtom) == null ? "loading" : "ready";
    }
    return get(commitChangesStatusAtom);
});

// The list behind activeChangesStatusAtom, compare included: what the diff pane picks its file from.
export const shownChangesAtom = atom<GitChanges | null>((get) =>
    get(compareOnAtom) ? get(compareActiveChangesAtom) : get(activeChangesAtom)
);

// cwd: the repository the rows on screen were read from, which a row click reads its commit from. The change list's
// cwd is null while a range change re-reads it, and the rows stay on screen and clickable through that read.
const current = { token: "", cwd: "" };

// A subject is what the surface is scoped to, named by scopeKey(scope) (diffscope.ts): a project, a worktree, a run, an
// agent with its range. The store keeps one selection, and a spot per subject: the commit and file the reader was on when
// they moved to another one. In memory only, one small entry per subject visited; resetHistory forgets them all.
interface Spot {
    commit: string;
    file: string | null;
}
const spots = new Map<string, Spot>();
// The subject the selection belongs to ("" = none noted since the last reset), and whether it is still opening: noted,
// but no read of it has chosen its row yet. `named` is a subject a caller named (openDiff): it opens as new, on its
// default row, whatever its spot says. A subject still opening has no spot of its own, so leaving it remembers nothing.
const subject: { scope: string; opening: { named: boolean } | null } = { scope: "", opening: null };
let filterTimer: ReturnType<typeof setTimeout> | null = null;

// Owned by diffscope.ts, where it is derived from the range; re-exported for the pane's convenience.
export type { LoadHistoryOpts };

// Relabels the divider and the synthetic top row without touching git. The rows are derived from this
// atom (historyRowsAtom), so a range change costs one change-list read and zero history reads.
export function setHistoryOpts(opts: LoadHistoryOpts): void {
    globalStore.set(historyOptsAtom, opts);
}

// A different repository (or run) is a different subject: filters and scroll offset from the old one
// are meaningless here and a stale path filter would silently produce an empty history that looks
// broken. Surviving a *nav switch* is a different thing: callers must not reach this on remount, and
// the one that did — the surface reading a still-loading change list as "no repository" — is why
// every return to the Diff surface used to land back at the top of an unfiltered list.
export function resetHistory(): void {
    current.token = "";
    current.cwd = "";
    subject.scope = "";
    subject.opening = null;
    spots.clear();
    if (filterTimer != null) {
        clearTimeout(filterTimer);
        filterTimer = null;
    }
    globalStore.set(historyCommitsAtom, null);
    globalStore.set(historyHeadAtom, "");
    globalStore.set(historyFailureAtom, null);
    globalStore.set(historyFiltersAtom, NO_FILTERS);
    globalStore.set(historyHasMoreAtom, false);
    globalStore.set(historyAppendAtom, "idle");
    globalStore.set(historyScrollAtom, 0);
    globalStore.set(restoreNoticeAtom, null);
    globalStore.set(selectedCommitAtom, null);
    globalStore.set(selectedFileAtom, null);
    globalStore.set(commitChangesAtom, null);
    globalStore.set(commitChangesStatusAtom, "ready");
    globalStore.set(historyLoadStartedAtom, null);
}

// The subject being left takes its place in memory: the commit and file the reader is on. Only a settled subject has one;
// one still opening has not chosen a row, and the selection on screen is still the one before it.
function leaveSubject(): void {
    if (!subject.scope || subject.opening != null) {
        return;
    }
    const commit = globalStore.get(selectedCommitAtom);
    if (commit != null) {
        spots.set(subject.scope, { commit, file: globalStore.get(selectedFileAtom) });
    }
}

function enterSubject(scope: string, named: boolean): void {
    if (!scope) {
        return;
    }
    if (named) {
        // opens as new: whatever the subject remembered is gone, and its list starts at the top
        spots.delete(scope);
        globalStore.set(historyScrollAtom, 0);
    }
    if (scope === subject.scope) {
        if (!named) {
            return;
        }
        // the subject already shown opens on its default row at once when its rows are loaded, rather than waiting for a
        // read that may not come (no scope change, so no reload)
        subject.opening = { named: true };
        if (globalStore.get(historyCommitsAtom) != null && current.cwd) {
            settleSelection(current.cwd, scope);
        }
        return;
    }
    // the first subject after a reset takes the selection as it is; any other opens on its spot, or its default row
    const first = !subject.scope;
    leaveSubject();
    subject.scope = scope;
    subject.opening = first && !named ? null : { named };
}

// The reader's own move to another subject (the source dropdown, the range switch, a comparison, focus moving the surface
// to another agent): the surface calls it when its scope key changes, before any load, and loadHistory calls it for a scope
// it is given. Idempotent for one key. The outgoing subject's spot is taken here, not when the first read of the new one
// lands, so a click made while that read is in flight is the new subject's own.
export function noteSubject(scope: string): void {
    enterSubject(scope, false);
}

// A caller elsewhere in the cockpit (openDiff) naming what to see: that subject forgets its spot and opens on its default
// row at the top of its list, unless the caller links a file (requestFileLink, which wins) or then shows a commit
// (showInLog, which wins as any selection made while a subject opens does). Called before the surface mounts.
export function nameSubject(scope: string): void {
    enterSubject(scope, true);
}

// Deliberately excludes the anchor: git answers by cwd, filters and the ref it walks from, so two loads that differ
// only in their divider label are the same read and must not blank the list between them. A list with no commits is a
// different list from any git read, so leaving it starts the next one afresh.
function loadToken(cwd: string, filters: HistoryFilters, opts: LoadHistoryOpts): string {
    const key = historyKey(cwd, filters, opts.ref ?? "");
    return opts.noCommits ? `${key}|nocommits` : key;
}

// The ref the scope walks from (a landed run's tip), as GitHistoryCommand's own field; absent walks every ref.
function refQuery(opts: LoadHistoryOpts): { ref?: string } {
    return opts.ref ? { ref: opts.ref } : {};
}

function synthFailure(command: string, e: unknown): GitFailure {
    // Not an exit status at all (websocket down, timeout, handler panic). -1 renders as "no exit
    // code" rather than a fabricated number the panel would then display as fact.
    return { command, exitcode: -1, stderr: String((e as Error)?.message ?? e) };
}

// scope: which subject this load is for, as scopeKey(scope) from diffscope.ts. Used only to claim a
// pending file deep link — from a sealed run's evidence card, or from an agent's changed-file rail.
// Deliberately not part of opts: opts is stored for the filter reload to reissue, and a one-shot link
// must not be.
export async function loadHistory(
    cwd: string | null,
    opts: LoadHistoryOpts = {},
    scope?: string,
    // How many commits to ask git for. One page by default; a background refresh passes the number
    // already loaded, so a list the reader has paged down through comes back the same length instead
    // of losing rows from under them.
    limit: number = HISTORY_PAGE_SIZE
): Promise<void> {
    if (!cwd) {
        resetHistory();
        return;
    }
    // the surface notes a switch when its scope key changes; a caller that did not (and the first read) is noted here
    if (scope) {
        noteSubject(scope);
    }
    const filters = globalStore.get(historyFiltersAtom);
    const token = loadToken(cwd, filters, opts);
    // Blanking the list to signal "loading" unmounts every row, which collapses the scroll container:
    // the browser then clamps the restored offset to zero, and the pane's one-shot restore is already
    // spent by the time the rows come back. A remount re-runs this load with an identical token, so
    // that path is exactly the return-to-the-surface case. Same subject: leave the rows on screen until
    // their replacement arrives. Different subject: clear them, and start at the top.
    const sameSubject = current.token === token;
    current.token = token;
    current.cwd = cwd;
    globalStore.set(historyOptsAtom, opts);
    if (!sameSubject) {
        globalStore.set(historyCommitsAtom, null);
        globalStore.set(historyScrollAtom, 0);
    }
    // restarted on every read that has nothing to show, so a Retry's notice counts from the Retry
    if (globalStore.get(historyCommitsAtom) == null) {
        globalStore.set(historyLoadStartedAtom, Date.now());
    }
    globalStore.set(historyFailureAtom, null);
    globalStore.set(historyAppendAtom, "idle");
    if (opts.noCommits) {
        // nothing to read: the scope's own row is derived from the change list (historyRowsAtom)
        globalStore.set(historyLoadStartedAtom, null);
        globalStore.set(historyNowAtom, Date.now());
        globalStore.set(historyHeadAtom, globalStore.get(filesStateAtom)?.head ?? "");
        globalStore.set(historyCommitsAtom, []);
        globalStore.set(historyHasMoreAtom, false);
        settleSelection(cwd, scope);
        announceRestore();
        return;
    }
    try {
        const h = await RpcApi.GitHistoryCommand(
            TabRpcClient,
            { cwd, limit, ...refQuery(opts), ...toHistoryQuery(filters) },
            { timeout: HISTORY_RPC_TIMEOUT_MS }
        );
        if (current.token !== token) {
            return;
        }
        globalStore.set(historyLoadStartedAtom, null);
        if (!h.isrepo) {
            globalStore.set(historyCommitsAtom, []);
            globalStore.set(historyHasMoreAtom, false);
            return;
        }
        if (h.failure) {
            globalStore.set(historyFailureAtom, h.failure);
            globalStore.set(historyCommitsAtom, []);
            globalStore.set(historyHasMoreAtom, false);
            return;
        }
        const page = h.commits ?? [];
        globalStore.set(historyNowAtom, Date.now());
        globalStore.set(historyHeadAtom, h.head);
        globalStore.set(historyCommitsAtom, page);
        globalStore.set(historyHasMoreAtom, hasMorePages(page.length, limit));
        settleSelection(cwd, scope);
        announceRestore();
    } catch (e) {
        if (current.token === token) {
            globalStore.set(historyLoadStartedAtom, null);
            globalStore.set(historyFailureAtom, synthFailure("githistory", e));
            globalStore.set(historyCommitsAtom, []);
            globalStore.set(historyHasMoreAtom, false);
        }
    }
}

// Keep the user's place. The surface's load effect re-runs on every mount, so the unconditional
// re-select this replaced is what threw the selection back to row zero (and reopened its first file)
// every time you came back to the Diff surface.
function settleSelection(cwd: string, scope?: string): void {
    // A read for a subject the store has since left decides nothing, and must not claim that subject's file link. A read
    // that names none (Retry, the poll's refresh) is for the subject the store is on.
    if (scope && scope !== subject.scope) {
        return;
    }
    const rows = globalStore.get(historyRowsAtom) ?? [];
    // A deep link names one change, so it outranks both the default pick and the remembered row. It
    // resolves against the scope's own change set — the synthetic top row, whose file list is the run
    // diff under run scope and the since-session-start diff under agent scope — and consumeFileLink
    // only hands the path over once that set really holds it.
    const files = globalStore.get(filesStateAtom)?.changes?.files ?? [];
    const linked = scope ? consumeFileLink(scope, files.map((f) => f.path)) : undefined;
    if (linked) {
        subject.opening = null;
        globalStore.set(selectedCommitAtom, WORKING_TREE);
        selectCommitFile(WORKING_TREE, linked);
        return;
    }
    // No row is chosen without a change list. beginLoad nulls it at the start of every load, and the read the surface
    // fires at a mount lands then: the rows built from it lack the scope's own row (its count is unknown), so a default
    // taken now parks on the tip, and a row kept now would be moved off the uncommitted one. The read that follows the
    // change list decides.
    if (globalStore.get(filesStateAtom) == null) {
        return;
    }
    const opening = subject.opening;
    // An opening subject takes the spot it was left on if that row is still listed, else its default row; a named one
    // always its default. Otherwise the reader is already on it, and keeps the row they are on.
    const spot = opening && !opening.named ? spots.get(subject.scope) : undefined;
    const prev = opening ? (spot?.commit ?? null) : globalStore.get(selectedCommitAtom);
    const pick = keepSelection(rows, prev);
    if (pick == null) {
        return;
    }
    if (opening) {
        subject.opening = null;
        // read even when it is the hash already on screen: that list is the outgoing subject's, and a project in a
        // subfolder lists a commit's files relative to its own folder
        void pickCommit(cwd, pick, pick === spot?.commit ? (spot.file ?? undefined) : undefined);
        return;
    }
    // Re-read when the selection actually moved, or when there is nothing to show for it and no read of it is under way
    // (first load, or a scope whose panes were cleared).
    if (
        pick !== prev ||
        keptRowNeedsRead(pick, globalStore.get(selectedFileAtom), globalStore.get(commitChangesStatusAtom))
    ) {
        void pickCommit(cwd, pick);
    }
}

function announceRestore(): void {
    const leftAt = globalStore.get(historyLeftAtAtom);
    globalStore.set(historyLeftAtAtom, null);
    if (leftAt == null) {
        return;
    }
    const rows = globalStore.get(historyRowsAtom) ?? [];
    globalStore.set(
        restoreNoticeAtom,
        restoreNotice({
            awayMs: Date.now() - leftAt,
            commit: globalStore.get(selectedCommitAtom),
            scroll: globalStore.get(historyScrollAtom),
            filters: globalStore.get(historyFiltersAtom),
            topRowHash: rows[0]?.hash ?? null,
        })
    );
}

// Called from the surface's unmount cleanup. Stamping the time is all the surface has to do; the
// next load decides whether anything is worth announcing.
export function noteSurfaceLeft(): void {
    globalStore.set(historyLeftAtAtom, Date.now());
}

export function dismissRestoreNotice(): void {
    globalStore.set(restoreNoticeAtom, null);
}

// Appends the next page. Reads cwd from the store rather than taking it as an argument, so the pane
// can call it from a scroll handler without threading scope through the component tree.
export async function loadMoreHistory(): Promise<void> {
    const cwd = globalStore.get(filesStateAtom)?.cwd;
    const commits = globalStore.get(historyCommitsAtom);
    if (
        !cwd ||
        commits == null ||
        !globalStore.get(historyHasMoreAtom) ||
        globalStore.get(historyAppendAtom) === "loading"
    ) {
        return;
    }
    const token = current.token;
    globalStore.set(historyAppendAtom, "loading");
    try {
        const h = await RpcApi.GitHistoryCommand(
            TabRpcClient,
            {
                cwd,
                limit: HISTORY_PAGE_SIZE,
                skip: commits.length,
                ...refQuery(globalStore.get(historyOptsAtom)),
                ...toHistoryQuery(globalStore.get(historyFiltersAtom)),
            },
            { timeout: HISTORY_RPC_TIMEOUT_MS }
        );
        if (current.token !== token) {
            return; // scope or filters moved on: this page belongs to a list that no longer exists
        }
        if (h.failure) {
            globalStore.set(historyAppendAtom, "failed");
            return;
        }
        const page = h.commits ?? [];
        // A failed append must never destroy the page being read, which is why this is the one
        // failure that does not take over the surface — it only marks the footer.
        globalStore.set(historyCommitsAtom, [...commits, ...page]);
        globalStore.set(historyHasMoreAtom, hasMorePages(page.length));
        globalStore.set(historyAppendAtom, "idle");
    } catch {
        if (current.token === token) {
            globalStore.set(historyAppendAtom, "failed");
        }
    }
}

// A refresh of the list already on screen, as against reloadFirstPage's "start over". Two things
// differ and both matter to someone mid-read: the scroll offset is left alone (loadHistory keeps it
// whenever the token is unchanged, which it is here), and the read asks for every commit already
// loaded rather than one page, so a reader who has paged down does not watch rows disappear.
//
// No change list means a switch is loading one (beginLoad nulls it), not that there is no repository: a list for a plain
// directory is there, with an empty cwd, and loadHistory starts over for that. Without a list there is nothing to read,
// and loadHistory(null) would reset the store and forget every subject's spot. The read the surface fires once the list
// lands decides, and takes the filters from historyFiltersAtom.
function reloadInPlace(): void {
    const files = globalStore.get(filesStateAtom);
    if (files == null) {
        return;
    }
    const loaded = globalStore.get(historyCommitsAtom)?.length ?? 0;
    void loadHistory(files.cwd, globalStore.get(historyOptsAtom), undefined, Math.max(loaded, HISTORY_PAGE_SIZE));
}

// Pressing r. A decision rather than a tick: it re-reads whether or not HEAD moved, because the
// reason to press it is not trusting what is on screen.
export function refreshHistory(): void {
    reloadInPlace();
}

// The change-list poll's path. HEAD rides along with that read (CommandGitChangesRtnData.head), so a
// commit landing under the open surface is noticed without polling the log: compare the sha this
// column was built from and re-read only when it differs. Before the first load there is nothing to
// refresh — the surface's own load effect owns that read, and jumping in front of it would fire two
// reads for every mount.
export function refreshHistoryIfMoved(head: string): void {
    if (!head || globalStore.get(historyCommitsAtom) == null) {
        return;
    }
    if (head === globalStore.get(historyHeadAtom)) {
        return;
    }
    reloadInPlace();
}

// Same guard as reloadInPlace: while a switch loads the change list, a filter or a Retry reads nothing and resets nothing.
function reloadFirstPage(): void {
    const files = globalStore.get(filesStateAtom);
    globalStore.set(historyScrollAtom, 0);
    if (files == null) {
        return;
    }
    void loadHistory(files.cwd, globalStore.get(historyOptsAtom));
}

// Debounced: one git invocation per settled keystroke, not per keystroke.
export function setHistoryFilter(patch: Partial<HistoryFilters>): void {
    globalStore.set(historyFiltersAtom, { ...globalStore.get(historyFiltersAtom), ...patch });
    if (filterTimer != null) {
        clearTimeout(filterTimer);
    }
    filterTimer = setTimeout(() => {
        filterTimer = null;
        reloadFirstPage();
    }, FILTER_DEBOUNCE_MS);
}

export function clearHistoryFilters(): void {
    if (filterTimer != null) {
        clearTimeout(filterTimer);
        filterTimer = null;
    }
    globalStore.set(historyFiltersAtom, NO_FILTERS);
    reloadFirstPage(); // immediate: clearing is a decision, not typing
}

// The restore banner's way out: the defaults the surface would have opened with. Selection goes
// null first so the reload's settleSelection picks row zero instead of keeping the remembered row.
export function startFromTop(): void {
    // a subject still opening would otherwise take its spot instead of row zero
    subject.opening = null;
    globalStore.set(selectedCommitAtom, null);
    globalStore.set(selectedFileAtom, null);
    dismissRestoreNotice();
    clearHistoryFilters();
}

export function retryHistory(): void {
    globalStore.set(historyFailureAtom, null); // show the skeleton, not stale evidence, while retrying
    reloadFirstPage();
}

// A click on a history row: read from the repository those rows came from. Nothing read yet = nothing to select.
export async function selectHistoryRow(hash: string): Promise<void> {
    if (!current.cwd) {
        return;
    }
    await selectCommit(current.cwd, hash);
}

// A selection made by the reader or a caller: a row click, list navigation, showInLog, Retry. It ends a subject's opening
// (the row it chose is the one the reader is on), so the read that settles the subject keeps it rather than replacing
// it. `file` is the one to open when the commit's list holds it, else its first shown file.
export async function selectCommit(cwd: string, hash: string, file?: string): Promise<void> {
    subject.opening = null;
    await pickCommit(cwd, hash, file);
}

// The selection itself, which settleSelection also makes for its own pick without ending the opening it is settling.
async function pickCommit(cwd: string, hash: string, file?: string): Promise<void> {
    globalStore.set(selectedCommitAtom, hash);
    globalStore.set(selectedFileAtom, null);
    if (hash === WORKING_TREE) {
        // the working tree's file list is already loaded by filesstore for the active scope; just pick
        // its first file so pane 3 is never blank
        const working = globalStore.get(filesStateAtom)?.changes;
        const open = file && working?.files.some((f) => f.path === file) ? file : undefined;
        const first = open ?? (working ? firstShownPath(working.files) : undefined);
        if (first) {
            globalStore.set(selectedFileAtom, first);
            selectFile(first);
        }
        return;
    }
    globalStore.set(commitChangesAtom, null);
    globalStore.set(commitChangesStatusAtom, "loading");
    try {
        await devCommitFault();
        const ch = await RpcApi.GitCommitChangesCommand(TabRpcClient, { cwd, hash });
        if (globalStore.get(selectedCommitAtom) !== hash) {
            return; // selection moved on
        }
        if (!ch.isrepo) {
            globalStore.set(commitChangesStatusAtom, "failed");
            return;
        }
        const changes = parseGitChanges(ch.statusz, ch.numstat);
        globalStore.set(commitChangesAtom, changes);
        globalStore.set(commitChangesStatusAtom, "ready");
        const open = file && changes.files.some((f) => f.path === file) ? file : undefined;
        const first = open ?? firstShownPath(changes.files);
        if (first) {
            selectCommitFile(hash, first);
        }
    } catch {
        if (globalStore.get(selectedCommitAtom) === hash) {
            globalStore.set(commitChangesAtom, null);
            globalStore.set(commitChangesStatusAtom, "failed");
        }
    }
}

// The Retry on a commit whose files failed to read. The working-tree row has no commit read to repeat.
export function retrySelectedCommit(): void {
    const hash = globalStore.get(selectedCommitAtom);
    const cwd = globalStore.get(filesStateAtom)?.cwd;
    if (hash == null || hash === WORKING_TREE || !cwd) {
        return;
    }
    void selectCommit(cwd, hash);
}

// Selection only. The pane reads the commit and its parent itself (diffcontentstore), so there is no
// patch to fetch here; the working-tree row still routes through filesstore because that row's
// selection lives there.
export function selectCommitFile(hash: string, path: string): void {
    globalStore.set(selectedFileAtom, path);
    if (hash === WORKING_TREE) {
        selectFile(path);
    }
}
