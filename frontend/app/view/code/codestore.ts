// frontend/app/view/code/codestore.ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Code-surface state + loaders. Every atom is module-scoped for the same reason filesstore.ts does
// it: the surface unmounts on nav switch, so component state would silently drop the whole session
// (selected project, expanded tree, history) every time you looked at something else.

import { globalStore } from "@/app/store/jotaiStore";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { parseGitChanges } from "@/app/view/agents/gitstatus";
import { buildProjectList, projectsAtom } from "@/app/view/agents/projectsstore";
import { landOn } from "@/app/view/jarvis/returnsurface";
import { isLedgerPath } from "@/app/view/research/ledgerpath";
import { joinRepoPath, repoBasename, sameRepoPath } from "@/util/paths";
import { base64ToString, fireAndForget, stringToBase64 } from "@/util/util";
import { atom, type Getter, type PrimitiveAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { debounce } from "throttle-debounce";
import {
    classifyFile,
    hasNulByte,
    hasPreview,
    HEAD_BINARY,
    HEAD_TOOLARGE,
    isTexPath,
    MAX_VIEW_BYTES,
    type ViewMode,
} from "./codeclassify";
import { diffBaseOf, nextDiffStep, type DiffBase, type DiffStep, type DiffTarget } from "./codedifftarget";
import {
    conflictMessage,
    conflictOf,
    nextDrafts,
    parseStoredDrafts,
    renameDraftKeys,
    storedDraftsJson,
    withoutDraft,
    type Draft,
    type FileBase,
} from "./codedraft";
import {
    back,
    canBack,
    canForward,
    currentEntry,
    EMPTY_HISTORY,
    forward,
    push,
    withLine,
    withoutLine,
    withView,
    type History,
} from "./codehistory";
import { langGlobs, langOf, type Lang } from "./codelang";
import { deleteWarning, renamedPath, targetDir } from "./codemutate";
import { outlineOf } from "./codeoutline";
import { cleanPathInput, pathErrorMessage, statPathError, validatePathInput } from "./codepathinput";
import type { PendingJump } from "./codependingjump";
import { renamePins, togglePin, unpinUnder } from "./codepins";
import { updateCodePins } from "./codepinsstore";
import { pruneRecent, pushRecent } from "./coderecents";
import { DEFAULT_SEARCH_OPTS, type SearchOpts } from "./codesearchopts";
import {
    codeSearchModeAtom,
    codeSearchOptsAtom,
    codeSearchQueryAtom,
    grepProject,
    resetSearch,
    runSearch,
    showSearch,
    type SearchState,
} from "./codesearchstore";
import { changedDirs, statusByPath, type CodeStatus } from "./codestatus";
import { definitionPattern, rankDefinitions } from "./codesymbolquery";
import { ancestorsOf, buildTree, dirsToList, lazyDirs, visibleRows } from "./codetree";
import { worktreeFolders, type WorktreeFolder } from "./codeworktrees";

export interface CodeProject {
    name: string;
    path: string;
}

export interface CodeIndex {
    paths: string[];
    // what .gitignore excludes, shown dimmed in the tree only (the finder and search skip it); a
    // directory ignored as a whole is one entry ending in "/" (codetree.ts lazyDirs)
    ignored: string[];
    isRepo: boolean;
    truncated: boolean;
}

// One union rather than parallel loading/error/tooLarge booleans, so the viewer renders an
// exhaustive switch and cannot land in a contradictory pair of states. Only the text variant is
// editable, and it carries the size/modtime it was read at so a save can detect a disk change.
export type CodeFile =
    | { kind: "none" }
    | { kind: "loading"; path: string }
    | { kind: "text"; path: string; text: string; size: number; modtime: number }
    | { kind: "pdf"; path: string; size: number; modtime: number } // streamed into a viewer, never read here
    | { kind: "image"; path: string; size: number; modtime: number } // streamed into an <img>, never read here
    | { kind: "pptx"; path: string; size: number; modtime: number } // fetched and drawn by PptxFrame, never read here
    | { kind: "docx"; path: string; size: number; modtime: number } // fetched and drawn by DocxFrame, never read here
    | { kind: "binary"; path: string; size: number }
    | { kind: "toolarge"; path: string; size: number }
    | { kind: "missing"; path: string }
    | { kind: "error"; path: string; message: string };

// Save is a separate axis from CodeFile: the file can be a perfectly good text buffer while the last
// write is still in flight, or refused, or failed.
export type SaveState =
    | { kind: "idle" }
    | { kind: "saving"; path: string }
    | { kind: "saved"; path: string }
    | { kind: "conflict"; path: string; message: string }
    | { kind: "error"; path: string; message: string };

export const codeProjectAtom = atom<CodeProject | null>(null) as PrimitiveAtom<CodeProject | null>;
// The last browsed project, persisted across launches so a restart lands on the same repo the way a
// nav switch already does. getOnInit: without it the stored value arrives one render after the first
// read, so the surface flashes "No project selected" before the restore lands. Only a real selection
// writes it — never the null reset.
export const lastCodeProjectAtom = atomWithStorage<CodeProject | null>("code.project.last", null, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<CodeProject | null>;
export const codeIndexAtom = atom<CodeIndex | null>(null) as PrimitiveAtom<CodeIndex | null>;
export const codeIndexErrorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
// A directory that is not a repository: browsable, but with no change tracking. Derived from the one
// index so nothing else has to be told; false while the index loads.
export const codePlainAtom = atom((get) => get(codeIndexAtom)?.isRepo === false);
// the reason a git-only affordance gives for being disabled in a plain directory (worded once, in codeclassify.ts, so
// the terminal peek says it the same way without importing this store)
export { NOT_TRACKED } from "./codeclassify";
export const codeExpandedAtom = atom<Set<string>>(new Set<string>()) as PrimitiveAtom<Set<string>>;
// an ignored directory's entries once it has been opened, keyed by the directory (see listIgnoredDirs)
export const codeIgnoredListedAtom = atom<Map<string, string[]>>(new Map()) as PrimitiveAtom<Map<string, string[]>>;
export const codeFileAtom = atom<CodeFile>({ kind: "none" }) as PrimitiveAtom<CodeFile>;
export const codeHistoryAtom = atom<History>(EMPTY_HISTORY) as PrimitiveAtom<History>;
// every checkout of the selected project's repository, main first; empty until loaded
export const codeWorktreesAtom = atom<GitWorktree[]>([]) as PrimitiveAtom<GitWorktree[]>;
// the browsed folder's counterpart in each of those checkouts, only where it exists as a directory
export const codeWorktreeFoldersAtom = atom<WorktreeFolder[]>([]) as PrimitiveAtom<WorktreeFolder[]>;
// persisted, so a worktree or a directory reached by path stays one click away after a restart
export const codeRecentsAtom = atomWithStorage<CodeProject[]>("code.project.recents", [], undefined, {
    getOnInit: true,
}) as PrimitiveAtom<CodeProject[]>;
export const codePickerErrorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
const DRAFTS_STORAGE_KEY = "code.drafts";
// JSON characters: a conservative slice of the origin's localStorage quota, which the rest of the app
// shares. A draft that does not fit stays in memory only.
const DRAFTS_STORAGE_BUDGET = 2_000_000;
// a keystroke must not re-serialize every draft, so the write trails the typing
const DRAFTS_PERSIST_MS = 500;

function readStoredDrafts(): Map<string, Draft> {
    try {
        return parseStoredDrafts(window.localStorage.getItem(DRAFTS_STORAGE_KEY));
    } catch {
        return new Map<string, Draft>(); // no localStorage: a restricted webview, or vitest's node
    }
}

function writeStoredDrafts(drafts: Map<string, Draft>): void {
    try {
        window.localStorage.setItem(DRAFTS_STORAGE_KEY, storedDraftsJson(drafts, DRAFTS_STORAGE_BUDGET));
    } catch (e) {
        console.warn("[code] unsaved drafts were not persisted", e);
        // an older copy left behind would resurrect edits that have since been saved or reverted
        try {
            window.localStorage.removeItem(DRAFTS_STORAGE_KEY);
        } catch {
            // no storage at all, so there is no stale copy either
        }
    }
}

// Unsaved edits, keyed by ABSOLUTE path so two projects cannot collide, and deliberately not cleared
// on project switch — losing typed-but-unsaved work to a nav click would be the worst kind of bug.
// Persisted for the same reason, since a reload lost them just as surely. A restored draft keeps its
// pinned base, so a file that changed on disk in the meantime still refuses to save over.
export const codeDraftsAtom = atom<Map<string, Draft>>(readStoredDrafts()) as PrimitiveAtom<Map<string, Draft>>;
const persistDraftsSoon = debounce(DRAFTS_PERSIST_MS, () => writeStoredDrafts(globalStore.get(codeDraftsAtom)));
globalStore.sub(codeDraftsAtom, persistDraftsSoon);
// a reload inside the debounce window would otherwise drop the last burst of typing
if (typeof window !== "undefined") {
    window.addEventListener("pagehide", () => {
        persistDraftsSoon.cancel();
        writeStoredDrafts(globalStore.get(codeDraftsAtom));
    });
}
export const codeSaveAtom = atom<SaveState>({ kind: "idle" }) as PrimitiveAtom<SaveState>;

// The tree's highlighted row — a file OR a directory. Deliberately separate from codeFileAtom: the
// cursor used to BE the open file, which is why the cursor could never rest on a directory.
export const codeCursorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
// A line or heading a jump wants revealed once its file's text is in place. The store never touches
// Monaco; codeviewer.tsx resolves this against the file showing (resolvePendingJump) and clears it. It
// carries its path: the file showing stays up while the next one is read (openPath), so a bare line would
// land on whichever file happened to be showing.
export const codePendingJumpAtom = atom<PendingJump | null>(null) as PrimitiveAtom<PendingJump | null>;

function pendingLineOf(p: PendingJump | null): number | null {
    return p != null && "line" in p ? p.line : null;
}

// The pending jump's line, as callers that only know a line read and write it: a line written here is meant for
// the file showing (a palette `:line`, a TeX preview's double-click), and one written just before an openPath that
// passes the same line is re-aimed at that path by openPath.
export const codePendingLineAtom = atom(
    (get) => pendingLineOf(get(codePendingJumpAtom)),
    (get, set, action: number | null | ((prev: number | null) => number | null)) => {
        const line = typeof action === "function" ? action(pendingLineOf(get(codePendingJumpAtom))) : action;
        const file = get(codeFileAtom);
        set(codePendingJumpAtom, line == null ? null : { path: file.kind === "none" ? "" : file.path, line });
    }
) as PrimitiveAtom<number | null>;
// The viewer lends the store a reader for the caret's line, which history records as an entry is left.
// A reader rather than an atom: the caret moves on every keystroke and nothing needs to re-render.
let readCaretLine: () => number | null = () => null;
export function setCaretLineReader(read: () => number | null): void {
    readCaretLine = read;
}
/** The caret's 1-based line in the editor now, null with no editor. Read when it is needed (a click), never in a render. */
export function caretLine(): number | null {
    return readCaretLine();
}
// The same seam for the identifier under the caret, with the open file's language, for F12.
export interface CaretWord {
    word: string;
    lang: Lang;
}
let readCaretWord: () => CaretWord | null = () => null;
export function setCaretWordReader(read: () => CaretWord | null): void {
    readCaretWord = read;
}
export function caretWord(): CaretWord | null {
    return readCaretWord();
}
// Whether the tree pane holds focus. An atom rather than a document.activeElement query because the
// keybinding `when` predicates are evaluated by store.test.ts in vitest's node environment, where
// there is no document — and because this codebase keeps DOM reads in `run`, never in `when`.
export const codeTreeFocusedAtom = atom<boolean>(false) as PrimitiveAtom<boolean>;

// Markdown files render as documents by default; Source switches to the editable Monaco view, and
// Diff shows the file against HEAD without leaving the editor. Ignored for non-markdown files,
// which are never Preview. Reset on project switch, but not on file switch — a reader who prefers
// source stays in source across files. Back and Forward are the exception: a history entry of a file that offers a
// Preview holds the view it was left in (leavingEntry).
// A .tex file reads as a document too, and has a PDF mode while a built PDF exists; a file shows the mode it
// does not offer as its Preview, else its Source (codeclassify.ts resolveViewMode).
export const codeViewModeAtom = atom<ViewMode>("preview") as PrimitiveAtom<ViewMode>;

// The built PDF of the open .tex file's root, found without compiling (DocPdfFindCommand). Keyed by the file's
// absolute path so a lookup that lands after another file opened is not mistaken for that file's.
export const codeTexPdfAtom = atom<{ abs: string; found: CommandDocPdfFindRtnData | null } | null>(
    null
) as PrimitiveAtom<{ abs: string; found: CommandDocPdfFindRtnData | null } | null>;

// the open .tex file's PDF when it has one, else null
export function texPdfFor(state: { abs: string; found: CommandDocPdfFindRtnData | null } | null, abs: string) {
    return state != null && state.abs === abs && state.found?.pdfpath ? state.found : null;
}

export async function refreshTexPdf(abs: string): Promise<void> {
    let found: CommandDocPdfFindRtnData | null = null;
    try {
        found = await RpcApi.DocPdfFindCommand(TabRpcClient, { path: abs });
    } catch {
        found = null; // an unreadable file just has no PDF mode
    }
    const project = globalStore.get(codeProjectAtom);
    const file = globalStore.get(codeFileAtom);
    if (project == null || file.kind === "none" || draftKey(project, file.path) !== abs) {
        return;
    }
    globalStore.set(codeTexPdfAtom, { abs, found });
}

// The left-hand side of the diff. One union rather than parallel booleans, for the same reason
// CodeFile is one: the pane renders an exhaustive switch and cannot land in a contradictory pair.
// `ref` is what the copy was read at ("HEAD" or the base's sha), so a read for the other target
// never renders under this one's header.
export type HeadText =
    | { kind: "idle" }
    | { kind: "loading"; path: string; ref: string }
    | { kind: "text"; path: string; ref: string; text: string }
    | { kind: "absent"; path: string; ref: string } // the file is new since ref, so the whole file reads as added
    | { kind: "error"; path: string; ref: string; message: string };

export const codeHeadAtom = atom<HeadText>({ kind: "idle" }) as PrimitiveAtom<HeadText>;

// Which commit Diff compares against. Only meaningful while codeViewModeAtom is "diff"; entering diff
// always starts on HEAD.
// A "disk" target is entered only by the stale bar's Compare with disk.
export const codeDiffTargetAtom = atom<DiffTarget>("head") as PrimitiveAtom<DiffTarget>;
// The base last resolved, by a step to it or by the header asking whether to offer it. The target is
// never "base" on a skip: a skip only disables the header's Branch base.
export const codeDiffBaseAtom = atom<DiffBase | null>(null) as PrimitiveAtom<DiffBase | null>;
// the `ref` a HeadText carries when it was read from the file on disk rather than from a commit
export const DISK_REF = "disk";

// Set when the open file's bytes moved on disk since we read them. Never auto-reloads: the caret,
// the scroll offset and the selection would jump under a reader's eyes with no action of theirs.
export const codeStaleAtom = atom<{ path: string } | null>(null) as PrimitiveAtom<{ path: string } | null>;

// A mutation is a user-initiated action, so its failure gets a banner rather than a silent no-op.
export const codeMutateErrorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

// The inline name input's whole state. There is no modal for create or rename: a modal to type
// eleven characters is friction, and the inline row shows WHERE the thing will land.
export type CodeEdit = { kind: "rename"; path: string } | { kind: "create"; dir: string; isDir: boolean } | null;
export const codeEditAtom = atom<CodeEdit>(null) as PrimitiveAtom<CodeEdit>;
// Folders created this session (repo-relative) that no file sits under yet: `git ls-files` lists files
// only, so without this a new folder has no row until something lands in it.
export const codeSessionDirsAtom = atom<Set<string>>(new Set<string>()) as PrimitiveAtom<Set<string>>;

// Working-tree status, keyed by repo-relative path. null = not loaded yet, which is a different
// thing from an empty map (a clean tree) and different again from a failed read.
export const codeStatusAtom = atom<Map<string, CodeStatus> | null>(null) as PrimitiveAtom<Map<
    string,
    CodeStatus
> | null>;
export const codeStatusErrorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;
// the collapsed-row marker: does anything under this directory have a status
export const codeStatusDirsAtom = atom((get) => changedDirs(get(codeStatusAtom)?.keys() ?? []));

// The rendered row list. Derived rather than memoized inside the pane, because the keyboard bindings
// have to agree with the pane about which rows exist and cannot see a component's useMemo.
export const codeRowsAtom = atom((get) =>
    visibleRows(
        buildTree(get(codeIndexAtom)?.paths ?? [], codeIgnoredEntries(get), get(codeSessionDirsAtom)),
        get(codeExpandedAtom)
    )
);

// the index's ignored entries plus what the opened ignored directories hold
function codeIgnoredEntries(get: Getter): string[] {
    const listed = get(codeIgnoredListedAtom);
    const top = get(codeIndexAtom)?.ignored ?? [];
    return listed.size === 0 ? top : [...top, ...[...listed.values()].flat()];
}

// The open file's declarations, derived from the buffer with the draft overlaid, so the outline
// follows typing with nothing to invalidate. A file that is not text has no symbols.
export const codeOutlineAtom = atom((get) => {
    const file = get(codeFileAtom);
    const project = get(codeProjectAtom);
    if (file.kind !== "text" || project == null) {
        return [];
    }
    const text = get(codeDraftsAtom).get(draftKey(project, file.path))?.text ?? file.text;
    return outlineOf(text, langOf(file.path));
});

// Lists the expanded ignored directories nobody has listed yet. The tree pane runs it whenever the
// expanded set or the index changes, so every way a directory opens (click, keys, a reveal) is covered.
const listingIgnored = new Set<string>();
export async function listIgnoredDirs(): Promise<void> {
    const project = globalStore.get(codeProjectAtom);
    if (project == null) {
        return;
    }
    const listed = globalStore.get(codeIgnoredListedAtom);
    const lazy = lazyDirs(codeIgnoredEntries(globalStore.get));
    const todo = dirsToList(globalStore.get(codeExpandedAtom), lazy, new Set(listed.keys())).filter(
        (d) => !listingIgnored.has(d)
    );
    await Promise.all(
        todo.map(async (dir) => {
            listingIgnored.add(dir);
            try {
                const res = await RpcApi.GitListIgnoredDirCommand(TabRpcClient, { cwd: project.path, dir });
                // a project switch while the listing ran makes it someone else's directory
                if (globalStore.get(codeProjectAtom)?.path !== project.path) {
                    return;
                }
                globalStore.set(codeIgnoredListedAtom, (m) => new Map(m).set(dir, res.entries ?? []));
            } catch {
                // an unreadable directory opens empty rather than retrying on every render
                globalStore.set(codeIgnoredListedAtom, (m) => new Map(m).set(dir, []));
            } finally {
                listingIgnored.delete(dir);
            }
        })
    );
}

// the absolute path is the draft key; every draft-facing helper goes through this
export function draftKey(project: CodeProject, rel: string): string {
    return joinRepoPath(project.path, rel);
}

// Returning to a project you already browsed should not re-shell out to git. Cleared per project
// by refreshIndex, which is the only way a new file appears (there is no watcher, by design).
const indexCache = new Map<string, CodeIndex>();

// guards a slow load against a newer one, same pattern as filesstore.ts
const current = { indexToken: "", fileToken: "", statusToken: "", headToken: "", worktreesToken: "" };
// numbers each openPath, so two opens of one path at once are two tokens: with the path alone, the first to land showed its
// text and the other's pending placeholder timer then put Opening… over it
let fileOpenSeq = 0;

export async function selectProject(p: CodeProject | null): Promise<void> {
    globalStore.set(codeProjectAtom, p);
    // only a real selection is worth remembering; the null reset must not clobber the last good one
    if (p != null) {
        globalStore.set(lastCodeProjectAtom, p);
    }
    globalStore.set(codeExpandedAtom, new Set<string>());
    globalStore.set(codeIgnoredListedAtom, new Map());
    globalStore.set(codeHistoryAtom, EMPTY_HISTORY);
    globalStore.set(codeFileAtom, { kind: "none" });
    globalStore.set(codeIndexErrorAtom, null);
    globalStore.set(codeIndexAtom, null);
    globalStore.set(codeSaveAtom, { kind: "idle" });
    globalStore.set(codeCursorAtom, null);
    globalStore.set(codePendingLineAtom, null);
    globalStore.set(codeViewModeAtom, "preview");
    globalStore.set(codeTexPdfAtom, null);
    globalStore.set(codeStatusAtom, null);
    globalStore.set(codeStatusErrorAtom, null);
    globalStore.set(codeHeadAtom, { kind: "idle" });
    globalStore.set(codeDiffTargetAtom, "head");
    globalStore.set(codeDiffBaseAtom, null);
    globalStore.set(codeStaleAtom, null);
    globalStore.set(codeWorktreesAtom, []);
    globalStore.set(codeWorktreeFoldersAtom, []);
    globalStore.set(codeEditAtom, null);
    globalStore.set(codeSessionDirsAtom, new Set<string>());
    resetSearch(); // results belong to the repository they were found in
    // drafts survive on purpose — they are keyed by absolute path, so coming back to this project
    // brings your unsaved edits back with it
    if (p == null) {
        current.indexToken = "";
        return;
    }
    globalStore.set(codeRecentsAtom, pushRecent(globalStore.get(codeRecentsAtom), p));
    await loadIndex(p);
}

// A stored selection restores only while the registry still knows its path — a project that was
// renamed or removed must not silently reopen under a stale path (same rule as jarvis.subject.last).
export function canRestoreProject(stored: CodeProject | null, registry: Record<string, ProjectKeywords>): boolean {
    if (stored == null) {
        return false;
    }
    for (const v of Object.values(registry ?? {})) {
        if (v?.path != null && sameRepoPath(v.path, stored.path)) {
            return true;
        }
    }
    return false;
}

// picking what is already shown only closes the picker; a reselect would reset the whole session
export function isCurrentPick(current: CodeProject | null, path: string): boolean {
    return current != null && sameRepoPath(current.path, path);
}

export type CodeBodyPhase = "no-projects" | "no-project" | "error" | "loading" | "ready";

// What CodeBody shows. A stored project the restore effect is about to reopen is "loading": that effect
// runs after the first paint, and "No project selected" there is a false claim. More states than LoadPhase
// has, so this is Code's own union. A jump (openInCode) can select a repository the registry does not hold,
// so an empty registry is only the answer when nothing is selected.
export function codeBodyPhase(p: {
    registry: Record<string, ProjectKeywords> | undefined;
    project: CodeProject | null;
    stored: CodeProject | null;
    index: CodeIndex | null;
    indexError: string | null;
}): CodeBodyPhase {
    if (p.project == null) {
        if (Object.keys(p.registry ?? {}).length === 0) {
            return "no-projects";
        }
        return canRestoreProject(p.stored, p.registry ?? {}) ? "loading" : "no-project";
    }
    if (p.indexError != null) {
        return "error";
    }
    return p.index == null ? "loading" : "ready";
}

// Code's view of the one project list: name and path only, because a pick is persisted (lastCodeProjectAtom)
export function registeredProjects(registry: Record<string, ProjectKeywords> | undefined): CodeProject[] {
    return buildProjectList(registry, null).map(({ name, path }) => ({ name, path }));
}

// The RPC layer's DefaultTimeoutMs (5s) binds the SERVER-side context, and a cold first walk of a big
// working tree outlasts it: git is killed, which Windows reports as "exit status 1". gitinfo bounds the
// listing itself (listFilesTimeout); this ceiling sits above it so that limit is the one that decides.
const LIST_RPC_TIMEOUT_MS = 60_000;

// Any project's file list, through the same cache Code browses with: the universal search's Files scope
// lists the active project's files off Code, and a later visit to Code then starts warm.
export async function loadFileIndex(path: string): Promise<CodeIndex> {
    const cached = indexCache.get(path);
    if (cached != null) {
        return cached;
    }
    const res = await RpcApi.GitListFilesCommand(
        TabRpcClient,
        { cwd: path, allowplain: true },
        { timeout: LIST_RPC_TIMEOUT_MS }
    );
    const idx: CodeIndex = {
        paths: res.files ?? [],
        ignored: res.ignored ?? [],
        isRepo: res.isrepo,
        truncated: res.truncated ?? false,
    };
    indexCache.set(path, idx);
    return idx;
}

// The same listing past the cache. The universal search's Files scope re-reads on every open: there is no watcher,
// and an agent creates files while the palette is closed. When it is the project Code has open, Code takes the
// fresh list too (and its git status, which badges a new file), so the tree and the search agree on what exists.
export async function reloadFileIndex(path: string): Promise<CodeIndex> {
    indexCache.delete(path);
    const idx = await loadFileIndex(path);
    const p = globalStore.get(codeProjectAtom);
    // a null index is Code loading a project, whose own listing is about to land
    if (p != null && sameRepoPath(p.path, path) && globalStore.get(codeIndexAtom) != null) {
        globalStore.set(codeIndexAtom, idx);
        void loadStatus();
    }
    return idx;
}

// A cold walk takes seconds, so while it runs the tree shows the listing wavesrv kept from the last one (no git run),
// until git's own lands. It stays out of indexCache: it is only a stand-in.
async function showKeptIndex(path: string, token: string): Promise<void> {
    let res: CommandGitListFilesRtnData;
    try {
        res = await RpcApi.GitListFilesCommand(TabRpcClient, { cwd: path, cached: true });
    } catch {
        return;
    }
    if (res.cached && current.indexToken === token && globalStore.get(codeIndexAtom) == null) {
        globalStore.set(codeIndexAtom, {
            paths: res.files ?? [],
            ignored: res.ignored ?? [],
            isRepo: true,
            truncated: res.truncated ?? false,
        });
    }
}

// the ls-files in flight, so ensureIndex can tell "loading" from "nobody asked"
let indexInFlight: { path: string; seq: number } | null = null;
let indexSeq = 0;

function setIndex(idx: CodeIndex): void {
    globalStore.set(codeIndexAtom, idx);
    // a session folder that now holds a file has a real row; keeping it would outlive a later delete
    const dirs = globalStore.get(codeSessionDirsAtom);
    const kept = [...dirs].filter((d) => !idx.paths.some((p) => p.startsWith(`${d}/`)));
    if (kept.length !== dirs.size) {
        globalStore.set(codeSessionDirsAtom, new Set(kept));
    }
}

async function loadIndex(p: CodeProject): Promise<void> {
    const token = `index:${p.path}`;
    current.indexToken = token;
    void loadStatus(); // independent of ls-files, so it runs alongside rather than after
    void loadWorktrees();
    const cached = indexCache.get(p.path);
    if (cached != null) {
        setIndex(cached);
        return;
    }
    void showKeptIndex(p.path, token);
    const flight = { path: p.path, seq: ++indexSeq };
    indexInFlight = flight;
    try {
        const idx = await loadFileIndex(p.path);
        if (current.indexToken !== token) {
            return;
        }
        setIndex(idx);
    } catch (e) {
        if (current.indexToken !== token) {
            return;
        }
        // a failed RPC is an error, not an empty repo — the Diff surface once conflated these
        globalStore.set(codeIndexErrorAtom, e instanceof Error ? e.message : String(e));
    } finally {
        if (indexInFlight === flight) {
            indexInFlight = null;
        }
    }
}

export async function refreshIndex(): Promise<void> {
    if (globalStore.get(codeProjectAtom) == null) {
        return;
    }
    globalStore.set(codeIndexAtom, null);
    await refetchIndex();
}

// After a create, rename or delete: the same refetch, but the tree on screen stays until the new one lands. Blanking
// it dropped the body to its skeleton, and the surface's mount effect read the empty index as a project never loaded
// and selected it again, which closed the open file and collapsed every folder: the whole view seemed to reload.
async function refetchIndex(): Promise<void> {
    const p = globalStore.get(codeProjectAtom);
    if (p == null) {
        return;
    }
    indexCache.delete(p.path);
    globalStore.set(codeIndexErrorAtom, null);
    // the open ignored directories are listed again, through listIgnoredDirs, once the index lands
    globalStore.set(codeIgnoredListedAtom, new Map());
    await loadIndex(p);
}

// Returning to the surface is the other moment the cache is stale — an agent wrote while Code was
// off-screen — but unlike the explicit refresh this one must not blank the tree: the index already on
// screen stays until the refetch lands. Guarded against pile-up, since nav switching is a keystroke.
let revalidating = false;

export async function revalidateIndex(): Promise<void> {
    const p = globalStore.get(codeProjectAtom);
    if (p == null || revalidating) {
        return;
    }
    revalidating = true;
    try {
        indexCache.delete(p.path);
        globalStore.set(codeIndexErrorAtom, null);
        await loadIndex(p); // refetches ls-files and, alongside it, git status
    } finally {
        revalidating = false;
    }
}

// The current project's index when none is on screen, without the reset selectProject does. A no-op
// while a load for this project is already running, which is the usual case right after a selection.
export async function ensureIndex(): Promise<void> {
    const p = globalStore.get(codeProjectAtom);
    if (p == null || (indexInFlight != null && sameRepoPath(indexInFlight.path, p.path))) {
        return;
    }
    await loadIndex(p);
}

// Status is decoration over the rows, so a failure degrades rather than blocks: the tree still
// renders, the Changed column says why it is empty, and the retry is one click.
export async function loadStatus(): Promise<void> {
    const p = globalStore.get(codeProjectAtom);
    if (p == null) {
        return;
    }
    const token = `status:${p.path}`;
    current.statusToken = token;
    try {
        const res = await RpcApi.GitChangesCommand(TabRpcClient, { cwd: p.path });
        if (current.statusToken !== token) {
            return;
        }
        globalStore.set(codeStatusAtom, statusByPath(parseGitChanges(res?.statusz ?? "", res?.numstat ?? "")));
        globalStore.set(codeStatusErrorAtom, null);
    } catch (e) {
        if (current.statusToken !== token) {
            return;
        }
        globalStore.set(codeStatusAtom, null);
        globalStore.set(codeStatusErrorAtom, e instanceof Error ? e.message : String(e));
    }
}

// The picker lists these. It is not something the surface depends on, so a failure leaves the list
// empty instead of raising a banner.
async function loadWorktrees(): Promise<void> {
    const p = globalStore.get(codeProjectAtom);
    if (p == null) {
        return;
    }
    const token = `worktrees:${p.path}`;
    current.worktreesToken = token;
    let worktrees: GitWorktree[] = [];
    try {
        const res = await RpcApi.GitListWorktreesCommand(TabRpcClient, { cwd: p.path });
        worktrees = res?.worktrees ?? [];
    } catch (e) {
        console.error("listing worktrees failed", p.path, e);
    }
    if (current.worktreesToken !== token) {
        return;
    }
    globalStore.set(codeWorktreesAtom, worktrees);
    const folders = await existingFolders(worktreeFolders(p.path, worktrees));
    if (current.worktreesToken === token) {
        globalStore.set(codeWorktreeFoldersAtom, folders);
    }
}

// a subfolder project may not exist in every checkout (another branch, or not created there yet)
async function existingFolders(folders: WorktreeFolder[]): Promise<WorktreeFolder[]> {
    const stats = await Promise.all(
        folders.map(async (f) => {
            try {
                return statPathError(await RpcApi.FileInfoCommand(TabRpcClient, { info: { path: f.path } })) == null;
            } catch (e) {
                console.error("stat of worktree folder failed", f.path, e);
                return false;
            }
        })
    );
    return folders.filter((_, i) => stats[i]);
}

// Binary and too-large are answers rather than failures, but from the diff's point of view both
// mean the same thing — there is nothing to render on the left — so they land in `error` with an
// honest message rather than earning their own variants.
export async function loadCommitted(rel: string, ref: string): Promise<void> {
    const project = globalStore.get(codeProjectAtom);
    if (project == null) {
        return;
    }
    const token = `head:${rel}:${ref}`;
    current.headToken = token;
    globalStore.set(codeHeadAtom, { kind: "loading", path: rel, ref });
    try {
        const res = await RpcApi.GitFileAtRefCommand(TabRpcClient, {
            cwd: project.path,
            ref,
            path: rel,
            maxbytes: MAX_VIEW_BYTES,
        });
        if (current.headToken !== token) {
            return;
        }
        if (res?.missing) {
            globalStore.set(codeHeadAtom, { kind: "absent", path: rel, ref });
            return;
        }
        if (res?.binary) {
            globalStore.set(codeHeadAtom, {
                kind: "error",
                path: rel,
                ref,
                message: HEAD_BINARY,
            });
            return;
        }
        if (res?.toolarge) {
            globalStore.set(codeHeadAtom, {
                kind: "error",
                path: rel,
                ref,
                message: HEAD_TOOLARGE,
            });
            return;
        }
        globalStore.set(codeHeadAtom, { kind: "text", path: rel, ref, text: res?.content ?? "" });
    } catch (e) {
        if (current.headToken !== token) {
            return;
        }
        globalStore.set(codeHeadAtom, {
            kind: "error",
            path: rel,
            ref,
            message: e instanceof Error ? e.message : String(e),
        });
    }
}

// The disk side of a Compare with disk: read fresh on every entry, since the point is what is there now.
export async function loadDisk(rel: string): Promise<void> {
    const project = globalStore.get(codeProjectAtom);
    if (project == null) {
        return;
    }
    const token = `head:${rel}:${DISK_REF}`;
    current.headToken = token;
    globalStore.set(codeHeadAtom, { kind: "loading", path: rel, ref: DISK_REF });
    try {
        const data = await RpcApi.FileReadCommand(TabRpcClient, { info: { path: draftKey(project, rel) } });
        if (current.headToken === token) {
            const text = base64ToString(data?.data64 ?? "");
            globalStore.set(codeHeadAtom, { kind: "text", path: rel, ref: DISK_REF, text });
        }
    } catch (e) {
        if (current.headToken === token) {
            globalStore.set(codeHeadAtom, { kind: "error", path: rel, ref: DISK_REF, message: errorText(e) });
        }
    }
}

// The merge-base of HEAD with the default branch ListBranches resolves. Resolved on every head→base
// step rather than cached: a commit or a branch switch moves it, and two git calls are cheap. A failed
// RPC is an error the base step shows, never a silent skip.
export async function resolveDiffBase(): Promise<DiffBase> {
    const project = globalStore.get(codeProjectAtom);
    if (project == null) {
        return { kind: "skip" };
    }
    let def = "";
    try {
        const branches = await RpcApi.ListBranchesCommand(TabRpcClient, { projectpath: project.path });
        def = branches?.default ?? "";
        if (def === "") {
            return diffBaseOf(def, null);
        }
        const div = await RpcApi.GitDivergenceCommand(TabRpcClient, { cwd: project.path, base: def, head: "HEAD" });
        return diffBaseOf(def, div);
    } catch (e) {
        const what = def === "" ? "Could not list branches" : `Could not compare HEAD with ${def}`;
        return { kind: "error", message: `${what}: ${errorText(e)}` };
    }
}

export function enterDiff(): void {
    globalStore.set(codeDiffTargetAtom, "head");
    globalStore.set(codeViewModeAtom, "diff");
}

// The `d` cycle: off → HEAD → base → off, skipping a base that does not apply. Leaving diff returns
// to source, as the toggle always did.
export async function cycleDiff(): Promise<void> {
    const step = (): DiffStep =>
        globalStore.get(codeViewModeAtom) === "diff" ? globalStore.get(codeDiffTargetAtom) : "off";
    const cur = step();
    let base: DiffBase | null = null;
    if (cur === "head") {
        base = await resolveDiffBase();
        if (step() !== cur) {
            return; // the view moved while the base resolved; a late answer must not yank it
        }
    }
    // an error lands on the base step so it is seen; only a skip passes over it
    const next = nextDiffStep(cur, base != null && base.kind !== "skip");
    if (next === "off") {
        globalStore.set(codeViewModeAtom, "source");
        return;
    }
    if (next === "head") {
        enterDiff();
        return;
    }
    globalStore.set(codeDiffBaseAtom, base);
    globalStore.set(codeDiffTargetAtom, "base");
}

// The diff header's HEAD / Branch base pick. The base is resolved on the click, as the `d` step does;
// a skip stays where it is (the header then shows Branch base disabled), an error lands so it is seen.
export async function showDiffTarget(t: "head" | "base"): Promise<void> {
    if (t === "head") {
        globalStore.set(codeDiffTargetAtom, "head");
        return;
    }
    const base = await resolveDiffBase();
    globalStore.set(codeDiffBaseAtom, base);
    if (base.kind !== "skip" && globalStore.get(codeViewModeAtom) === "diff") {
        globalStore.set(codeDiffTargetAtom, "base");
    }
}

// Whether the header offers Branch base, answered before any click.
export async function probeDiffBase(): Promise<void> {
    globalStore.set(codeDiffBaseAtom, await resolveDiffBase());
}

// The stale bar's way to see what a refused save would overwrite: the draft against the disk copy.
export function compareWithDisk(): void {
    globalStore.set(codeDiffTargetAtom, "disk");
    globalStore.set(codeViewModeAtom, "diff");
}

// A re-stat of the ONE open file, on window focus and on tree focus. No watcher, by design: a
// watcher means a backend subscription, debouncing, and reconciling against expand state, to catch
// the same case this catches — an agent wrote while you were looking at another window.
export async function checkStale(): Promise<void> {
    const project = globalStore.get(codeProjectAtom);
    const file = globalStore.get(codeFileAtom);
    if (project == null || file.kind !== "text") {
        return;
    }
    const abs = draftKey(project, file.path);
    const draft = globalStore.get(codeDraftsAtom).get(abs);
    // with a draft, the pinned base is the truth about what we last read; without one, the buffer's
    // own size/modtime is
    const base: FileBase = draft?.base ?? { text: file.text, size: file.size, modtime: file.modtime };
    try {
        const latest = await RpcApi.FileInfoCommand(TabRpcClient, { info: { path: abs } });
        const now = globalStore.get(codeFileAtom);
        if (now.kind !== "text" || now.path !== file.path) {
            return; // the open file changed under a slow stat; only speak for the file we statted
        }
        globalStore.set(codeStaleAtom, conflictOf(base, latest) === "none" ? null : { path: file.path });
    } catch {
        // a failed stat is not evidence of a change, and crying wolf is worse than staying quiet
    }
}

export function startCreate(isDir: boolean): void {
    const dir = targetDir(globalStore.get(codeCursorAtom), globalStore.get(codeRowsAtom));
    if (dir !== "") {
        // the provisional row is the target directory's first child, so that directory has to be open
        const expanded = new Set(globalStore.get(codeExpandedAtom));
        for (const a of ancestorsOf(`${dir}/x`)) {
            expanded.add(a);
        }
        expanded.add(dir);
        globalStore.set(codeExpandedAtom, expanded);
    }
    globalStore.set(codeEditAtom, { kind: "create", dir, isDir });
}

export function startRename(path: string): void {
    globalStore.set(codeEditAtom, { kind: "rename", path });
}

export function cancelEdit(): void {
    globalStore.set(codeEditAtom, null);
}

function errorText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

// Every mutation is RPC -> refetchIndex(), which reloads status too (see loadIndex).
// Nothing optimistically patches the tree: splicing a path into a cached array and hoping git
// agrees is exactly the drift the single-row-list rule exists to prevent. The index is refreshed
// even when the RPC failed, so the tree shows what is actually there rather than what we intended.
export async function createEntry(dir: string, name: string, isDir: boolean): Promise<void> {
    const project = globalStore.get(codeProjectAtom);
    if (project == null) {
        return;
    }
    const rel = dir === "" ? name : `${dir}/${name}`;
    const abs = joinRepoPath(project.path, rel);
    globalStore.set(codeMutateErrorAtom, null);
    globalStore.set(codeEditAtom, null);
    let ok = true;
    try {
        if (isDir) {
            await RpcApi.FileMkdirCommand(TabRpcClient, { info: { path: abs } });
        } else {
            await RpcApi.FileCreateCommand(TabRpcClient, { info: { path: abs } });
        }
    } catch (e) {
        ok = false;
        globalStore.set(codeMutateErrorAtom, `Could not create ${rel}: ${errorText(e)}`);
    }
    if (ok && isDir) {
        // an empty directory is not in `git ls-files` output at all; the session set gives it its row
        globalStore.set(codeSessionDirsAtom, (d) => new Set(d).add(rel));
    }
    await refetchIndex();
    if (!ok) {
        return;
    }
    revealPath(rel);
    globalStore.set(codeCursorAtom, rel);
    if (isDir) {
        globalStore.set(codeExpandedAtom, (e) => new Set(e).add(rel));
    } else {
        await openPath(rel);
    }
}

// Renaming the file you are reading and landing on a `missing` empty state would be a bug wearing a
// feature's clothes, so the open buffer, the cursor, the drafts and the history all come along.
export async function renamePath(rel: string, newName: string): Promise<void> {
    const project = globalStore.get(codeProjectAtom);
    if (project == null) {
        return;
    }
    const cut = rel.lastIndexOf("/");
    const next = cut === -1 ? newName : `${rel.slice(0, cut)}/${newName}`;
    globalStore.set(codeEditAtom, null);
    if (next === rel) {
        return;
    }
    globalStore.set(codeMutateErrorAtom, null);
    let ok = true;
    try {
        await RpcApi.FileMoveCommand(TabRpcClient, {
            srcuri: joinRepoPath(project.path, rel),
            desturi: joinRepoPath(project.path, next),
            opts: { recursive: true },
        });
    } catch (e) {
        ok = false;
        globalStore.set(codeMutateErrorAtom, `Could not rename ${rel}: ${errorText(e)}`);
    }
    if (ok) {
        carryRename(project, rel, next);
    }
    await refetchIndex();
}

// a move made outside this tree (the Agent panel's Files tab) carries the pins on what it moved, a folder's included
export function renameCodePinsIn(projectPath: string, rel: string, next: string): void {
    updateCodePins((pins) => renamePins(pins, projectPath, rel, next));
}

// a delete made outside this tree (the Agent panel's Files tab) drops the pins on what it deleted, a folder's included
export function unpinCodeUnderIn(projectPath: string, rel: string): void {
    updateCodePins((pins) => unpinUnder(pins, projectPath, rel));
}

function carryRename(project: CodeProject, rel: string, next: string): void {
    globalStore.set(codeDraftsAtom, (d) => renameDraftKeys(d, draftKey(project, rel), draftKey(project, next)));
    updateCodePins((pins) => renamePins(pins, project.path, rel, next));

    const file = globalStore.get(codeFileAtom);
    if (file.kind !== "none") {
        const p = renamedPath(file.path, rel, next);
        if (p !== file.path) {
            globalStore.set(codeFileAtom, { ...file, path: p });
        }
    }
    const cursor = globalStore.get(codeCursorAtom);
    if (cursor != null) {
        globalStore.set(codeCursorAtom, renamedPath(cursor, rel, next));
    }
    globalStore.set(codeHistoryAtom, (h) => ({
        stack: h.stack.map((e) => ({ ...e, path: renamedPath(e.path, rel, next) })),
        idx: h.idx,
    }));
    globalStore.set(codeSessionDirsAtom, (d) => new Set([...d].map((p) => renamedPath(p, rel, next))));
    revealPath(next);
}

// FileDeleteCommand is a hard delete — no recycle bin, no trash, and deliberately no undo stack
// (holding deleted bytes in memory would be a second source of truth for a file's content). The
// confirm carries the recoverability instead; see confirmDelete.
export async function deletePath(rel: string, isDir: boolean): Promise<void> {
    const project = globalStore.get(codeProjectAtom);
    if (project == null) {
        return;
    }
    globalStore.set(codeMutateErrorAtom, null);
    try {
        await RpcApi.FileDeleteCommand(TabRpcClient, {
            path: joinRepoPath(project.path, rel),
            recursive: isDir,
        });
        updateCodePins((pins) => unpinUnder(pins, project.path, rel));
    } catch (e) {
        // nothing was deleted, so the open file stays open
        globalStore.set(codeMutateErrorAtom, `Could not delete ${rel}: ${errorText(e)}`);
        await refetchIndex();
        return;
    }
    const file = globalStore.get(codeFileAtom);
    if (file.kind !== "none" && underOrEqual(file.path, rel)) {
        // the buffer's file is gone; the DRAFT is not touched — it is keyed by absolute path and
        // throwing typed text away is never automatic here
        globalStore.set(codeFileAtom, { kind: "none" });
        globalStore.set(codeCursorAtom, null);
    }
    globalStore.set(codeSessionDirsAtom, (d) => new Set([...d].filter((p) => !underOrEqual(p, rel))));
    await refetchIndex();
}

function underOrEqual(path: string, dir: string): boolean {
    return path === dir || path.startsWith(`${dir}/`);
}

// Shared by the tree context menu and the Delete keybinding, the way memstore's confirmDeleteNote
// is shared by its list menu and its detail pane.
export function confirmDelete(rel: string, isDir: boolean): void {
    const paths = globalStore.get(codeIndexAtom)?.paths ?? [];
    const status = globalStore.get(codeStatusAtom);
    const under = isDir ? paths.filter((p) => p.startsWith(`${rel}/`)) : [rel];
    modalsModel.pushModal("ConfirmModal", {
        title: isDir ? "Delete folder" : "Delete file",
        message: deleteWarning(
            rel,
            under.map((p) => status?.get(p)),
            isDir
        ),
        confirmLabel: "Delete",
        destructive: true,
        onConfirm: () => fireAndForget(() => deletePath(rel, isDir)),
    });
}

// pins or unpins a file of the open project
export function toggleCodePin(rel: string): void {
    const project = globalStore.get(codeProjectAtom);
    if (project != null) {
        toggleCodePinIn(project.path, rel);
    }
}

// the same for any folder: the Agent panel's Files tab pins in the agent's worktree, which need not be open in Code
export function toggleCodePinIn(projectPath: string, rel: string): void {
    updateCodePins((pins) => togglePin(pins, projectPath, rel));
}

export function toggleDir(path: string): void {
    const next = new Set(globalStore.get(codeExpandedAtom));
    if (next.has(path)) {
        next.delete(path);
    } else {
        next.add(path);
    }
    globalStore.set(codeExpandedAtom, next);
}

// expand everything above `path` so a finder jump into a collapsed subtree shows where you landed
export function revealPath(path: string): void {
    const next = new Set(globalStore.get(codeExpandedAtom));
    for (const dir of ancestorsOf(path)) {
        next.add(dir);
    }
    globalStore.set(codeExpandedAtom, next);
}

// A folder reached by a link or a path: shown and selected in the tree, with the open file and history
// left as they were, since a folder is not something the viewer can show.
export function revealFolder(rel: string): void {
    revealPath(rel);
    globalStore.set(codeExpandedAtom, (e) => new Set(e).add(rel));
    globalStore.set(codeCursorAtom, rel);
    globalStore.set(codeSearchModeAtom, "files");
}

// how long a read may take before the pane swaps to the Opening… placeholder
const OPENING_PLACEHOLDER_DELAY_MS = 150;

// What the history entry being left records, read now and applied to the history later: a ledger showing as Ledger keeps
// no line, so Back returns to Ledger; anything else keeps the caret's line, or the one it has when there is no caret.
// A file that offers a Preview also keeps the view, only on its own entry: an open overtaken before its file landed
// leaves another file on screen. A ledger left on Ledger holds no view, its missing line already says so
function leavingEntry(): (h: History) => History {
    const file = globalStore.get(codeFileAtom);
    const view = globalStore.get(codeViewModeAtom);
    const onLedger = file.kind !== "none" && isLedgerPath(file.path) && view === "preview";
    const line = onLedger ? null : readCaretLine();
    return (h) => {
        const left = onLedger ? withoutLine(h) : withLine(h, line);
        if (file.kind === "none" || file.kind === "loading" || file.path !== currentEntry(left)?.path) {
            return left;
        }
        return hasPreview(file.path) || isTexPath(file.path) ? withView(left, onLedger ? undefined : view) : left;
    };
}

export async function openPath(
    rel: string,
    opts?: { pushHistory?: boolean; line?: number | null; view?: ViewMode }
): Promise<void> {
    const project = globalStore.get(codeProjectAtom);
    if (project == null) {
        return;
    }
    const leave = leavingEntry();
    const shown = globalStore.get(codeFileAtom);
    const showing = shown.kind !== "none" && shown.path === rel;
    // The view asked for: the caller's, else Source for a ledger at a line, which a walk brings as a pending jump.
    // The file already showing takes it at once, before the jump: the viewer drops a line meant for a rendered page.
    // Another file takes it as it lands, so the one still showing does not change its view
    const pending = globalStore.get(codePendingJumpAtom);
    const atLine = opts?.line ?? (pending?.path === rel ? pendingLineOf(pending) : null);
    const asked = opts?.view ?? (isLedgerPath(rel) && atLine != null ? "source" : null);
    if (showing && asked != null) {
        globalStore.set(codeViewModeAtom, asked);
    }
    // a line asked for here is this path's; a jump aimed at another file must not fire on this one
    if (opts?.line != null) {
        globalStore.set(codePendingJumpAtom, { path: rel, line: opts.line });
    } else if (globalStore.get(codePendingJumpAtom)?.path !== rel) {
        globalStore.set(codePendingJumpAtom, null);
    }
    const token = `file:${rel}:${++fileOpenSeq}`;
    current.fileToken = token;
    const abs = joinRepoPath(project.path, rel);
    const reread = opts?.pushHistory === false && showing;
    // deferred until the path is known to be a file, so a folder leaves history and the save state alone
    let begun = false;
    const begin = () => {
        if (begun) {
            return;
        }
        begun = true;
        if (opts?.pushHistory !== false) {
            globalStore.set(codeHistoryAtom, (h) => push(leave(h), rel, opts?.line ?? null));
        }
        globalStore.set(codeSaveAtom, { kind: "idle" });
        globalStore.set(codeStaleAtom, null);
    };
    // the PDF lookup runs beside the read: it needs only the path, and the PDF mode appears when it lands
    if (isTexPath(rel)) {
        fireAndForget(() => refreshTexPdf(abs));
    }

    // A ledger opens on Ledger whatever view another file was left in, unless another view was asked for; reading the
    // open one again (a reload) leaves the view as it is
    const land = (file: CodeFile) => {
        const view = asked ?? (isLedgerPath(rel) && !reread ? "preview" : null);
        if (view != null) {
            globalStore.set(codeViewModeAtom, view);
        }
        globalStore.set(codeFileAtom, file);
    };

    // A file you have unsaved edits in is restored from its pinned base rather than re-read. Re-reading
    // would silently re-point the base at whatever is on disk NOW, which is exactly the state the
    // conflict guard exists to notice — a reopen would launder someone else's write into "no conflict".
    const draft = globalStore.get(codeDraftsAtom).get(abs);
    if (draft != null) {
        begin();
        land({
            kind: "text",
            path: rel,
            text: draft.base.text,
            size: draft.base.size,
            modtime: draft.base.modtime,
        });
        return;
    }

    // The previous file stays up until this one is ready: swapping to the placeholder first left it on
    // screen for the whole synchronous render of a large markdown document, a visible flash. The
    // placeholder only appears for a read slow enough to need one.
    const before = globalStore.get(codeFileAtom);
    const placeholder = setTimeout(() => {
        if (current.fileToken === token) {
            globalStore.set(codeFileAtom, { kind: "loading", path: rel });
        }
    }, OPENING_PLACEHOLDER_DELAY_MS);
    try {
        const info = await RpcApi.FileInfoCommand(TabRpcClient, { info: { path: abs } });
        if (current.fileToken !== token) {
            return;
        }
        if (info?.isdir) {
            // a slow stat may already have put the placeholder up over the file that was open
            if (globalStore.get(codeFileAtom) !== before) {
                globalStore.set(codeFileAtom, before);
            }
            globalStore.set(codePendingJumpAtom, null);
            revealFolder(rel);
            return;
        }
        begin();
        if (info?.notfound) {
            // the index is a snapshot; this is the visible consequence of having no watcher
            land({ kind: "missing", path: rel });
            return;
        }
        const size = info?.size ?? 0;
        const klass = classifyFile(size, info?.mimetype ?? "");
        if (klass === "pdf" || klass === "image" || klass === "pptx" || klass === "docx") {
            land({ kind: klass, path: rel, size, modtime: info?.modtime ?? 0 });
            return;
        }
        if (klass === "toolarge") {
            land({ kind: "toolarge", path: rel, size });
            return;
        }
        if (klass === "binary") {
            land({ kind: "binary", path: rel, size });
            return;
        }
        const data = await RpcApi.FileReadCommand(TabRpcClient, { info: { path: abs } });
        if (current.fileToken !== token) {
            return;
        }
        const text = base64ToString(data?.data64 ?? "");
        if (hasNulByte(text)) {
            land({ kind: "binary", path: rel, size });
            return;
        }
        land({ kind: "text", path: rel, text, size, modtime: info?.modtime ?? 0 });
    } catch (e) {
        if (current.fileToken !== token) {
            return;
        }
        begin(); // a failed read still shows under this path, so it is a place Back returns to
        land({
            kind: "error",
            path: rel,
            message: e instanceof Error ? e.message : String(e),
        });
    } finally {
        clearTimeout(placeholder);
    }
}

export function editDraft(text: string): void {
    const project = globalStore.get(codeProjectAtom);
    const file = globalStore.get(codeFileAtom);
    if (project == null || file.kind !== "text") {
        return; // binary/toolarge/missing are not editable, so there is nothing to draft
    }
    const key = draftKey(project, file.path);
    const base: FileBase = { text: file.text, size: file.size, modtime: file.modtime };
    globalStore.set(codeDraftsAtom, (d) => nextDrafts(d, key, base, text));
    // a fresh keystroke invalidates whatever the last save attempt said
    const save = globalStore.get(codeSaveAtom);
    if (save.kind !== "idle" && save.path === file.path) {
        globalStore.set(codeSaveAtom, { kind: "idle" });
    }
}

export function revertDraft(): void {
    const project = globalStore.get(codeProjectAtom);
    const file = globalStore.get(codeFileAtom);
    if (project == null || file.kind !== "text") {
        return;
    }
    globalStore.set(codeDraftsAtom, (d) => withoutDraft(d, draftKey(project, file.path)));
    globalStore.set(codeSaveAtom, { kind: "idle" });
}

// Stat, compare against the base the draft pinned, and only then write. The stat is not belt-and-
// braces: agents run against this same working tree, so "changed since you opened it" is the normal
// case, not the exotic one. On conflict we refuse and keep the draft — the user's text is never the
// thing we throw away.
export async function saveCurrent(): Promise<void> {
    const project = globalStore.get(codeProjectAtom);
    const file = globalStore.get(codeFileAtom);
    if (project == null || file.kind !== "text") {
        return;
    }
    const rel = file.path;
    const abs = draftKey(project, rel);
    const draft = globalStore.get(codeDraftsAtom).get(abs);
    if (draft == null) {
        return; // nothing unsaved
    }
    globalStore.set(codeSaveAtom, { kind: "saving", path: rel });
    try {
        const latest = await RpcApi.FileInfoCommand(TabRpcClient, { info: { path: abs } });
        const conflict = conflictOf(draft.base, latest);
        if (conflict !== "none") {
            globalStore.set(codeSaveAtom, { kind: "conflict", path: rel, message: conflictMessage(conflict) });
            return;
        }
        await RpcApi.FileWriteCommand(TabRpcClient, { info: { path: abs }, data64: stringToBase64(draft.text) });
        // re-stat so a second save compares against what we just wrote rather than the pre-save state
        const after = await RpcApi.FileInfoCommand(TabRpcClient, { info: { path: abs } });
        globalStore.set(codeFileAtom, {
            kind: "text",
            path: rel,
            text: draft.text,
            size: after?.size ?? draft.text.length,
            modtime: after?.modtime ?? 0,
        });
        globalStore.set(codeDraftsAtom, (d) => withoutDraft(d, abs));
        globalStore.set(codeSaveAtom, { kind: "saved", path: rel });
        void loadStatus(); // a write is exactly what turns an unchanged file into a modified one
        globalStore.set(codeStaleAtom, null); // we just wrote it, so the disk copy is ours again
    } catch (e) {
        globalStore.set(codeSaveAtom, {
            kind: "error",
            path: rel,
            message: e instanceof Error ? e.message : String(e),
        });
    }
}

// Discard the pinned base and take what is on disk now, abandoning the draft. The escape hatch from a
// conflict, and the only path that intentionally destroys typed text — so it is never automatic.
export async function reloadFromDisk(): Promise<void> {
    const project = globalStore.get(codeProjectAtom);
    const file = globalStore.get(codeFileAtom);
    if (project == null || file.kind !== "text") {
        return;
    }
    globalStore.set(codeDraftsAtom, (d) => withoutDraft(d, draftKey(project, file.path)));
    globalStore.set(codeSaveAtom, { kind: "idle" });
    await openPath(file.path, { pushHistory: false });
}

// A jump to a line of the file already open: no read, but a history move, so Back returns to where
// the caret was. A symbol row and an @ pick both land here.
export function goToLine(line: number): void {
    const file = globalStore.get(codeFileAtom);
    if (file.kind !== "text") {
        return;
    }
    globalStore.set(codeHistoryAtom, (h) => push(leavingEntry()(h), file.path, line));
    globalStore.set(codePendingJumpAtom, { path: file.path, line });
}

// back/forward re-read from disk rather than replaying cached text: simpler, and it shows the file
// as it is now rather than as it was when you first opened it. The entry's line rides the same
// pending-line reveal a jump uses.
export async function goBack(): Promise<void> {
    const h = globalStore.get(codeHistoryAtom);
    if (canBack(h)) {
        await walkTo(back(leavingEntry()(h)));
    }
}

export async function goForward(): Promise<void> {
    const h = globalStore.get(codeHistoryAtom);
    if (canForward(h)) {
        await walkTo(forward(leavingEntry()(h)));
    }
}

async function walkTo(h: History): Promise<void> {
    globalStore.set(codeHistoryAtom, h);
    const entry = currentEntry(h);
    if (entry == null) {
        return;
    }
    globalStore.set(codePendingJumpAtom, entry.line != null ? { path: entry.path, line: entry.line } : null);
    // a ledger entry with no view and no line is one to show as Ledger
    const view = entry.view ?? (isLedgerPath(entry.path) && entry.line == null ? "preview" : undefined);
    await openPath(entry.path, { pushHistory: false, view });
}

// The one way into this surface from anywhere else: a content-search hit, a diff row,
// a finder query with a line. Takes the view model because surfaceAtom lives on the
// AgentsViewModel instance rather than in a module — the same type-only seam bindings.ts uses.
// reach a directory by path, under its registered name when it has one
export async function selectPath(path: string): Promise<void> {
    await selectProject(resolveJumpProject(path));
}

// A typed path or a Recent row: either can name something that is not a directory (or no longer
// exists), so it is checked before the selection changes. Resolves false with the reason in
// codePickerErrorAtom; a gone directory also leaves the Recent list here.
export async function openPickedPath(raw: string): Promise<boolean> {
    const path = cleanPathInput(raw);
    if (isCurrentPick(globalStore.get(codeProjectAtom), path)) {
        globalStore.set(codePickerErrorAtom, null);
        return true;
    }
    let error = validatePathInput(path);
    if (error == null) {
        try {
            error = statPathError(await RpcApi.FileInfoCommand(TabRpcClient, { info: { path } }));
        } catch (e) {
            globalStore.set(
                codePickerErrorAtom,
                `Could not read ${path}: ${e instanceof Error ? e.message : String(e)}`
            );
            return false;
        }
    }
    if (error != null) {
        if (error === "notfound") {
            globalStore.set(codeRecentsAtom, pruneRecent(globalStore.get(codeRecentsAtom), path));
        }
        globalStore.set(codePickerErrorAtom, pathErrorMessage(error, path));
        return false;
    }
    globalStore.set(codePickerErrorAtom, null);
    await selectPath(path);
    return true;
}

export async function openInCode(
    model: AgentsViewModel,
    target: { projectPath: string; rel: string; line?: number; anchor?: string }
): Promise<void> {
    const project = resolveJumpProject(target.projectPath);
    const cur = globalStore.get(codeProjectAtom);
    // switching resets expand state, history and the file; a jump within the repository you are
    // already reading must not throw that away
    // selectProject sets the project before it awaits the index, so the surface switches at once rather than
    // after a git ls-files, and Code mounts on the new project instead of restoring the last one
    const selecting = cur == null || !sameRepoPath(cur.path, project.path) ? selectProject(project) : null;
    landOn(model.surfaceAtom, "code");
    await selecting;
    revealPath(target.rel);
    globalStore.set(codeCursorAtom, target.rel);
    // set before the read: the viewer honors this once this path's text is the file showing
    globalStore.set(
        codePendingJumpAtom,
        target.anchor != null
            ? { path: target.rel, anchor: target.anchor }
            : target.line != null
              ? { path: target.rel, line: target.line }
              : null
    );
    await openPath(target.rel, { line: target.line ?? null });
}

// Ctrl+Shift+F from the Agent surface: the Code surface's Search on the agent's folder. From the panel's Files tab it
// holds the Files filter's text, run at once when it has some; from anywhere else (query null) it keeps the search Code
// already holds for that folder, as Code's own Ctrl+Shift+F does. A project switch clears the search (selectProject's
// resetSearch, before its first await), so the query is set after that synchronous part; the index load goes on meanwhile.
export function searchInCode(model: AgentsViewModel, projectPath: string, query: string | null): void {
    const project = resolveJumpProject(projectPath);
    const cur = globalStore.get(codeProjectAtom);
    if (cur == null || !sameRepoPath(cur.path, project.path)) {
        fireAndForget(() => selectProject(project));
    }
    if (query != null) {
        globalStore.set(codeSearchQueryAtom, query);
    }
    globalStore.set(codeSearchModeAtom, "search");
    landOn(model.surfaceAtom, "code");
    if (query != null && query.trim() !== "") {
        fireAndForget(() => runSearch(project, query, globalStore.get(codeSearchOptsAtom)));
    }
    // a collapsed sidebar opens (as code:search does), and the pane focuses its input on mount; one already showing
    // needs it here
    window.requestAnimationFrame(() => {
        const opener = document.querySelector<HTMLButtonElement>('button[aria-label^="Expand Code sidebar"]');
        if (opener != null && !opener.classList.contains("hidden")) {
            opener.click();
        }
        const input = document.querySelector<HTMLInputElement>("[data-code-search-input]");
        input?.focus();
        input?.select();
    });
}

function resolveJumpProject(projectPath: string): CodeProject {
    const registry = globalStore.get(projectsAtom) ?? {};
    for (const [name, v] of Object.entries(registry)) {
        if (v?.path && sameRepoPath(v.path, projectPath)) {
            return { name, path: v.path };
        }
    }
    // launchAgent creates worktrees, so a diff's cwd is frequently a repository the registry does
    // not know. git ls-files needs only a path, so browse it under its directory name rather than
    // refusing the jump — the header shows the full path, so nothing is hidden.
    return { name: repoBasename(projectPath), path: projectPath };
}

// Go to definition is a grep for the name's declaration forms in files of the caller's language. One
// hit jumps there; none or several fill the search pane under "Definitions of <name>", with the
// pattern left in the input to loosen by hand. Resolves true when it listed rather than jumped, so
// the caller can bring the sidebar into view.
export async function goToDefinition(model: AgentsViewModel, name: string, lang: Lang): Promise<boolean> {
    const project = globalStore.get(codeProjectAtom);
    if (project == null) {
        return false;
    }
    const pattern = definitionPattern(name, lang);
    if (pattern == null) {
        // no declaration forms for this language: the honest answer is where the name appears
        await findReferences(name);
        return true;
    }
    const file = globalStore.get(codeFileAtom);
    const from = file.kind === "none" ? "" : file.path;
    const opts: SearchOpts = {
        ...DEFAULT_SEARCH_OPTS,
        regex: true,
        caseSensitive: true,
        include: langGlobs(lang).join(", "),
    };
    const show = (state: SearchState) => showSearch({ query: pattern, opts, title: `Definitions of ${name}`, state });
    try {
        const res = await grepProject(project.path, pattern, opts);
        if (globalStore.get(codeProjectAtom)?.path !== project.path) {
            return false; // the project changed under the lookup; its answer is for a repository not shown
        }
        if (res.invalidpattern) {
            // the pattern is built here, so this is a bug in codesymbolquery, never the user's typo
            show({ kind: "error", query: pattern, message: "the definition pattern was rejected as invalid" });
            return true;
        }
        const ranked = rankDefinitions(res.matches ?? [], name, lang, from);
        if (ranked.length === 1 && !res.truncated) {
            await openInCode(model, { projectPath: project.path, rel: ranked[0].path, line: ranked[0].line });
            return false;
        }
        show({
            kind: "done",
            query: pattern,
            matches: ranked.map(({ path, line, text }) => ({ path, line, text })),
            truncated: res.truncated ?? false,
        });
        return true;
    } catch (e) {
        show({ kind: "error", query: pattern, message: errorText(e) });
        return true;
    }
}

// Without a type system, find references is what it honestly is: the name as a whole, case-sensitive
// word across the repository, through the ordinary search with its query filled in.
export async function findReferences(name: string): Promise<void> {
    const project = globalStore.get(codeProjectAtom);
    if (project == null) {
        return;
    }
    const opts: SearchOpts = { ...DEFAULT_SEARCH_OPTS, wholeWord: true, caseSensitive: true };
    globalStore.set(codeSearchQueryAtom, name);
    globalStore.set(codeSearchOptsAtom, opts);
    globalStore.set(codeSearchModeAtom, "search");
    await runSearch(project, name, opts, `References to ${name}`);
}
