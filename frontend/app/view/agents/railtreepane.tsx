// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent panel's Files tab body: the agent's worktree, or the root of the project of a board that owns the panel
// (railowner.ts), as a tree whose rows drag onto a terminal
// (docs/superpowers/specs/2026-10-08-rail-worktree-files-design.md). The pane is one focus owner (role="tree", tabIndex,
// data-owns-keys), like the Code surface's tree, so the arrow keys and Enter are its own while it holds focus. What is
// open, selected and under the cursor lives in an atom per owner (railtreestore.ts): the pane unmounts when the tab or
// the surface changes. The files pinned in Code for this folder list above the tree, and pin from here too: one list
// (codepins.ts), so a pin on either side shows on the other. Files and folders dropped from the OS (Finder, Explorer)
// are copied into the folder under the pointer (railfiledrop.ts); the originals stay where they are. The tree's own rows
// dropped on one of its folders move there (railmove.ts). New File and New Folder (the row menu, a right-click on the
// tree's blank space for the root, n and Shift+N) make an entry in the folder pointed at, named in a row typed in place.
// Rename (F2) names a row again in place; Delete (the Delete key) removes the rows selected, after a confirm. Send to
// Agent types the rows' paths at the agent's prompt, as a drag onto its terminal does.

import { isUnderRoot, toRel } from "@/app/cockpit/openfileroute";
import { FileIcon } from "@/app/element/fileicon";
import { SkeletonLine } from "@/app/element/skeleton";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { modalsModel } from "@/app/store/modalmodel";
import { provisionalIndex } from "@/app/view/code/codemutate";
import { pinsFor } from "@/app/view/code/codepins";
import { codePinsAtom } from "@/app/view/code/codepinsstore";
import { toggleCodePinIn } from "@/app/view/code/codestore";
import { visibleRows, type TreeRow } from "@/app/view/code/codetree";
import { treeKeyAction, type TreeKey } from "@/app/view/code/codetreekeys";
import { NameInput } from "@/app/view/code/nameinput";
import { pathMenuItemsGrouped } from "@/app/view/code/pathmenu";
import { revealInList } from "@/app/view/code/treescroll";
import { joinRepoPath, repoBasename } from "@/util/paths";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import {
    ChevronDown,
    ChevronRight,
    ChevronsDownUp,
    Code,
    ExternalLink,
    FilePlus,
    FolderPlus,
    Pencil,
    Pin,
    PinOff,
    RefreshCw,
    Search,
    SendHorizontal,
    TextSearch,
    Trash2,
    X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import {
    openFileInPanel,
    openRefInCode,
    previewFileInPanel,
    railFilterFocusAtom,
    railPanelsAtom,
} from "./agentrailstore";
import { activeFile } from "./agentrailtabs";
import type { AgentsViewModel } from "./agents";
import { canOpenInOsApp } from "./filetabload";
import { encodePathsDrag, isPathsDrag, setDraggedPathsCount } from "./pathdrop";
import { searchFolderInCode } from "./pathlinkroute";
import { dropDirFor, dropHintLabel, type DropEntryLike } from "./railfiledrop";
import {
    copyDropInto,
    deleteRailEntries,
    moveRowsInto,
    railDropProgressAtom,
    renameRailEntry,
} from "./railfiledropstore";
import { filterRows, isPathQuery, rowMatchSpan } from "./railfilter";
import { moveHintLabel, planMove, setTreeDrag, treeDrag } from "./railmove";
import { deleteConfirm, deleteLabel, parentDir, railTargets, type RailTarget } from "./railmutate";
import {
    clickRow,
    collapseAll,
    dragPaths,
    followShown,
    moveCursorTo,
    openToDir,
    revealRow,
    shouldReloadTree,
    toggleExpanded,
    type ClickMod,
    type RailTreeState,
    type TreeReloadObservation,
} from "./railtree";
import {
    createRailEntry,
    listIgnoredDirs,
    railExistingPaths,
    railListedAtom,
    railListingAtom,
    railMadeDirsForAtom,
    railTree,
    railTreeRevealAtom,
    railTreeStateAtom,
    reloadTree,
} from "./railtreestore";
import { typePaths } from "./typepaths";
import { isFileDrag } from "./uploadfile";

const KEYS: Record<string, TreeKey> = {
    ArrowDown: "next",
    ArrowUp: "prev",
    ArrowLeft: "collapse",
    ArrowRight: "expand",
    Enter: "activate",
};

const BTN =
    "flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-[6px] border border-edge-mid bg-transparent px-2 text-[11.5px] font-medium text-secondary hover:border-edge-strong";
const ICON_BTN =
    "flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-muted hover:bg-surface-hover hover:text-secondary disabled:cursor-default disabled:text-edge-strong disabled:hover:bg-transparent";

function clickMod(ev: MouseEvent): ClickMod {
    return ev.shiftKey ? "range" : ev.ctrlKey || ev.metaKey ? "toggle" : "none";
}

// The terminal Send to Agent types into: the panel's agent's block, `agent` false for a plain shell (the menu then says
// Terminal). Null for a board's panel, which has no terminal.
export interface RailSendTarget {
    blockId: string;
    agent: boolean;
}

export function RailTreePane({
    model,
    owner,
    cwd,
    agentState,
    sendTo = null,
}: {
    model: AgentsViewModel;
    owner: string;
    cwd: string;
    agentState: string | null | undefined;
    sendTo?: RailSendTarget | null;
}) {
    const listing = useAtomValue(railListingAtom(cwd));
    const listed = useAtomValue(railListedAtom(cwd));
    const madeDirs = useAtomValue(railMadeDirsForAtom(cwd));
    const stateAtom = railTreeStateAtom(owner);
    const state = useAtomValue(stateAtom);
    const pinned = pinsFor(useAtomValue(codePinsAtom), cwd);
    // the file the panel shows, which the tree follows: its path in this tree, null when it is outside the worktree
    const shownPanel = useAtomValue(railPanelsAtom)[owner];
    const shownFile = shownPanel != null ? activeFile(shownPanel)?.current : null;
    const fileOpen = shownFile != null;
    const shownRel = shownFile != null && isUnderRoot(cwd, shownFile.abs) ? toRel(cwd, shownFile.abs) : null;
    // bumped to scroll the cursor's row into view when the cursor did not move (Esc from the filter)
    const [jump, setJump] = useState(0);
    // the row of a followed file, until it is scrolled to: it may not be a row yet (the listing still loading, an ignored
    // folder still to be listed, the filter hiding it)
    const followedRow = useRef<string | null>(null);
    const rowRefs = useRef(new Map<string, HTMLDivElement>());
    const treeRef = useRef<HTMLDivElement>(null);
    const seen = useRef<TreeReloadObservation | null>(null);
    // the folder (repo-relative, "" the root) OS files over the tree would be copied into
    const [dropDir, setDropDir] = useState<string | null>(null);
    // whether what is over the tree is its own rows, which move, rather than OS files, which copy
    const [dropMoves, setDropMoves] = useState(false);
    const copying = useAtomValue(railDropProgressAtom)[cwd];
    // the filter box: while it holds text the tree lists only the files whose name has it (whose path, once it holds a
    // "/"), their folders open
    const [query, setQuery] = useState("");
    const filtering = query.trim() !== "";
    const filterRef = useRef<HTMLInputElement>(null);
    // Mod+Shift+F on the Agent surface (agent:files-filter, openRailFiles) asks for the caret in the filter box: on mount
    // when the key opened the tab, at once when the tab already showed
    const filterFocusFor = useAtomValue(railFilterFocusAtom);
    useEffect(() => {
        if (filterFocusFor !== owner) {
            return;
        }
        globalStore.set(railFilterFocusAtom, null);
        filterRef.current?.focus();
        filterRef.current?.select();
    }, [filterFocusFor, owner]);
    // New File / New Folder waiting on its name: the folder it goes in ("" the root)
    const [creating, setCreating] = useState<{ dir: string; isDir: boolean } | null>(null);
    // the row Rename is naming again, shown as a name box in its place
    const [renaming, setRenaming] = useState<string | null>(null);

    // The pane only exists while the Files tab shows, so mounting is the tab being shown, and a later change of the
    // agent's state is one while it shows (a turn ending may have created files; a board's panel has no agent, so its
    // tree reads again only as the tab shows). The caller keys the pane by owner and cwd, so `seen` is always one
    // owner's.
    useEffect(() => {
        const next: TreeReloadObservation = { state: agentState, tabShown: true };
        if (shouldReloadTree(seen.current, next)) {
            fireAndForget(() => reloadTree(cwd, owner));
        }
        seen.current = next;
    }, [agentState, cwd, owner]);

    const tree = useMemo(() => railTree(listing, listed, madeDirs), [listing, listed, madeDirs]);
    const existing = useMemo(() => railExistingPaths(listing, listed, madeDirs), [listing, listed, madeDirs]);
    const filtered = useMemo(
        () => (filtering ? filterRows(listing?.files ?? [], query) : null),
        [filtering, listing?.files, query]
    );
    const treeRows = useMemo(() => visibleRows(tree, new Set(state.expanded)), [tree, state.expanded]);
    const rows = filtered?.rows ?? treeRows;

    // an ignored directory git reported as one entry shows its contents once listed: this covers every way a directory
    // opens, and an opened one that a listing nested further
    useEffect(() => {
        fireAndForget(() => listIgnoredDirs(cwd, state.expanded));
    }, [cwd, state.expanded, listing, listed]);

    // The tree follows the tab: when the file the panel shows changes, and when the pane mounts with one, that file's row is
    // selected and its folders opened (followShown); a file outside the worktree leaves no row selected. With no file open
    // the tree's own selection stays. The caller mounts the pane while the Files view shows it, so a tree shown again
    // finds the open file's row too.
    useEffect(() => {
        if (!fileOpen) {
            return;
        }
        globalStore.set(stateAtom, followShown(globalStore.get(stateAtom), shownRel));
        followedRow.current = shownRel;
    }, [fileOpen, shownRel, stateAtom]);

    // A folder a path link asked for (openFolderInPanel): opened, its row under the cursor and scrolled to as a followed
    // file's is. After the follow above, so a pane mounting with a file open lands on the folder, not the file.
    const revealAbs = useAtomValue(railTreeRevealAtom(owner));
    useEffect(() => {
        if (revealAbs == null) {
            return;
        }
        globalStore.set(railTreeRevealAtom(owner), null);
        if (!isUnderRoot(cwd, revealAbs)) {
            return;
        }
        const rel = toRel(cwd, revealAbs).replace(/\/+$/, "");
        if (rel === "") {
            return;
        }
        setQuery("");
        globalStore.set(stateAtom, openToDir(revealRow(globalStore.get(stateAtom), rel), rel));
        followedRow.current = rel;
    }, [revealAbs, owner, cwd, stateAtom]);

    // the keys move the cursor, which may be off-screen; a pinned file or the filter's Esc jumps it, to the middle
    // (treescroll.ts)
    useEffect(() => {
        if (state.cursor != null) {
            revealInList(treeRef.current, rowRefs.current.get(state.cursor));
        }
    }, [state.cursor, jump]);

    // A followed file's row is scrolled into view once, as soon as it is a row: the effect above has already done it when
    // the row was there as the cursor moved to it. It stops waiting when the cursor moves off the row. After the follow
    // effect, so the same commit's scroll finds what it set; it reads the store, as that effect has just written it.
    useEffect(() => {
        const path = followedRow.current;
        if (path == null) {
            return;
        }
        if (globalStore.get(stateAtom).cursor !== path) {
            followedRow.current = null;
            return;
        }
        const row = rowRefs.current.get(path);
        if (row != null) {
            revealInList(treeRef.current, row);
            followedRow.current = null;
        }
    });

    // A handler reads the state from the store, not from this render: a click and the drag or key right after it can
    // beat a re-render. The rows are recomputed from it, since a plain click on a directory flips `expanded` itself.
    const current = (): { s: RailTreeState; rows: TreeRow[] } => {
        const s = globalStore.get(stateAtom);
        return { s, rows: filtered?.rows ?? visibleRows(tree, new Set(s.expanded)) };
    };
    // A file opens in the panel in one of two ways. A click on a row or Enter in the tree or the filter is a glance: the
    // preview tab, which the next such click replaces. A double click, a pinned file and a new file are ones the person
    // chose: a real tab of their own.
    const refOf = (path: string) => ({ abs: joinRepoPath(cwd, path), root: cwd });
    const previewFile = (path: string) => previewFileInPanel(model, owner, refOf(path));
    const openFile = (path: string) => openFileInPanel(model, owner, refOf(path));
    const reload = () => fireAndForget(() => reloadTree(cwd, owner));
    const openPinned = (rel: string) => {
        globalStore.set(stateAtom, revealRow(globalStore.get(stateAtom), rel));
        openFile(rel);
    };

    // the name row shows as the folder's first child, so the filter, which would hide it, is cleared and the folder opened
    const startCreate = (dir: string, isDir: boolean) => {
        setQuery("");
        globalStore.set(stateAtom, openToDir(globalStore.get(stateAtom), dir));
        setCreating({ dir, isDir });
    };
    const commitCreate = (name: string) => {
        if (creating == null) {
            return;
        }
        const { dir, isDir } = creating;
        setCreating(null);
        treeRef.current?.focus();
        fireAndForget(async () => {
            const rel = await createRailEntry(cwd, owner, dir, name, isDir);
            if (rel != null && !isDir) {
                openFile(rel);
            }
        });
    };
    const createItems = (dir: string) => [
        {
            label: "New File",
            icon: <FilePlus size={13} strokeWidth={1.8} />,
            accel: "n",
            click: () => startCreate(dir, false),
        },
        {
            label: "New Folder",
            icon: <FolderPlus size={13} strokeWidth={1.8} />,
            accel: "Shift:n",
            click: () => startCreate(dir, true),
        },
    ];

    const startRename = (path: string) => {
        setCreating(null);
        setRenaming(path);
    };
    const commitRename = (rel: string, name: string) => {
        setRenaming(null);
        treeRef.current?.focus();
        fireAndForget(() => renameRailEntry(cwd, owner, rel, name));
    };
    const confirmDelete = (targets: RailTarget[]) => {
        if (targets.length === 0) {
            return;
        }
        const { title, message } = deleteConfirm(targets, listing?.plain === true);
        modalsModel.pushModal("ConfirmModal", {
            title,
            message,
            confirmLabel: "Delete",
            destructive: true,
            onConfirm: () => fireAndForget(() => deleteRailEntries(cwd, owner, targets)),
        });
    };
    const sendPaths = (targets: RailTarget[]) => {
        if (sendTo == null) {
            return;
        }
        // a folder keeps a trailing "/", so the typed text shows it is one
        const paths = targets.map((t) => joinRepoPath(cwd, t.rel) + (t.isDir ? "/" : ""));
        fireAndForget(() => typePaths(sendTo.blockId, paths));
    };

    // A row's menu. What it acts on (Send, Delete) is the selection when the row is in it, as a drag carries; Rename,
    // Pin and the opens are the row's own.
    const rowMenu = (row: TreeRow): ContextMenuItem[] => {
        const { s, rows: now } = current();
        const targets = railTargets(s, now, row.path);
        const many = targets.length > 1;
        const abs = joinRepoPath(cwd, row.path);
        const on = pinned.includes(row.path);
        const items: ContextMenuItem[] = [];
        if (sendTo != null) {
            items.push(
                {
                    label: sendTo.agent ? "Send to Agent" : "Send to Terminal",
                    sublabel: many ? `${targets.length} items` : undefined,
                    icon: <SendHorizontal size={13} strokeWidth={1.8} />,
                    attrs: { "data-rail-tree-send": "" },
                    click: () => sendPaths(targets),
                },
                { type: "separator" }
            );
        }
        if (row.kind === "file") {
            // a folder has no pin: pins are files
            items.push(
                {
                    label: on ? "Unpin" : "Pin",
                    icon: on ? <PinOff size={13} strokeWidth={1.8} /> : <Pin size={13} strokeWidth={1.8} />,
                    click: () => toggleCodePinIn(cwd, row.path),
                },
                { type: "separator" }
            );
        }
        items.push(
            ...createItems(dropDirFor(row)),
            { type: "separator" },
            {
                label: "Rename",
                icon: <Pencil size={13} strokeWidth={1.8} />,
                accel: "F2",
                enabled: !many,
                attrs: { "data-rail-tree-rename": "" },
                click: () => startRename(row.path),
            },
            {
                label: deleteLabel(targets.length),
                icon: <Trash2 size={13} strokeWidth={1.8} />,
                accel: "Delete",
                danger: true,
                attrs: { "data-rail-tree-delete": "" },
                click: () => confirmDelete(targets),
            }
        );
        if (row.kind === "file") {
            items.push(
                { type: "separator" },
                {
                    label: "Open in Code",
                    icon: <Code size={13} strokeWidth={1.8} />,
                    click: () => fireAndForget(() => openRefInCode(model, refOf(row.path))),
                }
            );
            // only a document or media file: the OS's default app for a script would run it
            if (canOpenInOsApp(row.path)) {
                items.push({
                    label: "Open in Default App",
                    icon: <ExternalLink size={13} strokeWidth={1.8} />,
                    click: () => getApi().openPath(abs),
                });
            }
        }
        items.push({ type: "separator" }, ...pathMenuItemsGrouped(abs, row.path));
        return items;
    };

    // Esc leaves the filter with the cursor where it was, revealed in the whole tree
    const clearFilter = () => {
        setQuery("");
        const s = globalStore.get(stateAtom);
        if (s.cursor != null) {
            globalStore.set(stateAtom, revealRow(s, s.cursor));
            setJump((n) => n + 1);
        }
        treeRef.current?.focus();
    };
    const onFilterKeyDown = (ev: React.KeyboardEvent) => {
        if (ev.key === "Escape") {
            ev.preventDefault();
            ev.stopPropagation();
            if (filtering) {
                clearFilter();
            } else {
                treeRef.current?.focus();
            }
            return;
        }
        if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp" && ev.key !== "Enter") {
            return;
        }
        ev.preventDefault();
        const { s, rows: now } = current();
        if (ev.key === "Enter") {
            const file =
                now.find((r) => r.path === s.cursor && r.kind === "file") ?? now.find((r) => r.kind === "file");
            if (file != null) {
                globalStore.set(stateAtom, moveCursorTo(s, file.path));
                previewFile(file.path);
            }
            return;
        }
        const action = treeKeyAction(now, s.cursor, ev.key === "ArrowDown" ? "next" : "prev");
        if (action.kind === "move") {
            globalStore.set(stateAtom, moveCursorTo(s, action.path));
        }
    };

    const onKeyDown = (ev: React.KeyboardEvent) => {
        if (ev.key === "/" && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
            ev.preventDefault();
            filterRef.current?.focus();
            return;
        }
        if (ev.key === "Escape" && filtering) {
            ev.preventDefault();
            ev.stopPropagation();
            clearFilter();
            return;
        }
        if ((ev.key === "F2" || ev.key === "Delete") && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.shiftKey) {
            const { s, rows: now } = current();
            if (s.cursor == null || !now.some((r) => r.path === s.cursor)) {
                return;
            }
            ev.preventDefault();
            if (ev.key === "F2") {
                startRename(s.cursor);
            } else {
                confirmDelete(railTargets(s, now, s.cursor));
            }
            return;
        }
        if ((ev.key === "n" || ev.key === "N") && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
            ev.preventDefault();
            const { s, rows: now } = current();
            startCreate(dropDirFor(now.find((r) => r.path === s.cursor) ?? null), ev.shiftKey);
            return;
        }
        const key = KEYS[ev.key];
        if (key == null || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) {
            return;
        }
        ev.preventDefault(); // the arrows would scroll the list under the cursor
        const { s, rows: now } = current();
        const action = treeKeyAction(now, s.cursor, key);
        if (action.kind === "move") {
            globalStore.set(stateAtom, moveCursorTo(s, action.path));
        } else if (action.kind === "toggle") {
            globalStore.set(stateAtom, toggleExpanded(s, action.path));
        } else if (action.kind === "open") {
            previewFile(action.path);
        }
    };

    // A drag over the tree: the row under the pointer names the folder, the root when there is none. OS files ("Files")
    // are copied in; the tree's own rows move, and only when the drop would move something. A drag of paths from
    // anywhere else is not the tree's to take.
    const rowAt = (target: EventTarget | null): TreeRow | null => {
        const path = (target as Element | null)?.closest?.("[data-rail-tree-row]")?.getAttribute("data-rail-tree-row");
        return path == null ? null : (rows.find((r) => r.path === path) ?? null);
    };
    const ownDrag = (types: readonly string[]) => {
        const drag = treeDrag();
        return isPathsDrag(types) && drag?.cwd === cwd ? drag : null;
    };
    const onFilesOver = (ev: React.DragEvent<HTMLDivElement>) => {
        const own = ownDrag(ev.dataTransfer.types);
        if (own != null) {
            const dir = dropDirFor(rowAt(ev.target));
            if (planMove(own.rels, dir).moves.length === 0) {
                setDropDir(null); // no default prevented: the pointer says it cannot drop here
                return;
            }
            ev.preventDefault();
            ev.dataTransfer.dropEffect = "move";
            setDropMoves(true);
            setDropDir(dir);
            return;
        }
        if (!isFileDrag(ev.dataTransfer.types)) {
            return;
        }
        ev.preventDefault();
        ev.dataTransfer.dropEffect = "copy";
        setDropMoves(false);
        setDropDir(dropDirFor(rowAt(ev.target)));
    };
    const onFilesLeave = (ev: React.DragEvent<HTMLDivElement>) => {
        if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) {
            setDropDir(null);
        }
    };
    const onFilesDrop = (ev: React.DragEvent<HTMLDivElement>) => {
        const own = ownDrag(ev.dataTransfer.types);
        if (own != null) {
            ev.preventDefault();
            ev.stopPropagation();
            setDropDir(null);
            setTreeDrag(null);
            fireAndForget(() => moveRowsInto(cwd, owner, own.rels, dropDirFor(rowAt(ev.target))));
            return;
        }
        if (!isFileDrag(ev.dataTransfer.types)) {
            return;
        }
        ev.preventDefault();
        ev.stopPropagation();
        setDropDir(null);
        // read now: a drop's items are unreadable once this event returns; the entries they give stay readable
        const entries = Array.from(ev.dataTransfer.items ?? [])
            .filter((i) => i.kind === "file")
            .map((i) => (i.webkitGetAsEntry?.() ?? null) as DropEntryLike | null);
        const files = Array.from(ev.dataTransfer.files ?? []);
        fireAndForget(() => copyDropInto(cwd, owner, dropDirFor(rowAt(ev.target)), entries, files));
    };

    const renderRow = (row: TreeRow) => {
        if (row.path === renaming) {
            return (
                <NameInput
                    key={row.path}
                    initial={row.name}
                    dir={parentDir(row.path)}
                    depth={row.depth}
                    existing={existing}
                    onCommit={(name) => commitRename(row.path, name)}
                    onCancel={() => {
                        setRenaming(null);
                        treeRef.current?.focus();
                    }}
                />
            );
        }
        const selected = state.selected.includes(row.path);
        const isCursor = row.path === state.cursor;
        const dropInto = dropDir != null && dropDir !== "" && row.kind === "dir" && row.path === dropDir;
        return (
            <div
                key={row.path}
                ref={(el) => {
                    if (el == null) {
                        rowRefs.current.delete(row.path);
                    } else {
                        rowRefs.current.set(row.path, el);
                    }
                }}
                role="treeitem"
                title={row.path}
                data-rail-tree-row={row.path}
                data-ignored={row.ignored ? true : undefined}
                data-cursor={isCursor ? true : undefined}
                data-drop-target={dropInto ? true : undefined}
                aria-selected={selected}
                aria-expanded={row.kind === "dir" ? row.expanded : undefined}
                draggable
                onClick={(ev) => {
                    const mod = clickMod(ev);
                    const { s, rows: now } = current();
                    globalStore.set(stateAtom, clickRow(s, now, row.path, mod));
                    // a plain click on a file opens it in the preview tab; Ctrl/Cmd and Shift only select
                    if (mod === "none" && row.kind === "file") {
                        previewFile(row.path);
                    }
                }}
                onDoubleClick={() => {
                    if (row.kind === "file") {
                        openFile(row.path);
                    }
                }}
                onDragStart={(ev) => {
                    const { s, rows: now } = current();
                    const rels = dragPaths(s, now, row.path);
                    const paths = rels.map((p) => joinRepoPath(cwd, p));
                    for (const { mime, data } of encodePathsDrag(paths)) {
                        ev.dataTransfer.setData(mime, data);
                    }
                    // copy for a terminal, which types the paths; move for a folder of this tree
                    ev.dataTransfer.effectAllowed = "copyMove";
                    setDraggedPathsCount(paths.length);
                    setTreeDrag({ cwd, rels });
                }}
                onDragEnd={() => {
                    setDraggedPathsCount(0);
                    setTreeDrag(null);
                    setDropDir(null);
                }}
                onContextMenu={(ev) => ContextMenuModel.getInstance().showContextMenu(rowMenu(row), ev)}
                style={{ paddingLeft: 8 + row.depth * 12 }}
                className={cn(
                    "flex w-full cursor-pointer items-center gap-1.5 py-[3px] pr-2 text-left text-[12.5px]",
                    selected ? "bg-accent/15 text-primary hover:bg-accent/20" : "text-secondary hover:bg-surface-hover",
                    // dimmed like the Code tree: there, but outside what git tracks
                    row.ignored && "text-muted",
                    isCursor && "ring-1 ring-inset ring-accent/40",
                    dropInto && "bg-accent/15 text-primary ring-1 ring-inset ring-accent"
                )}
            >
                {row.kind === "dir" ? (
                    row.expanded ? (
                        <ChevronDown size={13} strokeWidth={1.8} aria-hidden className="flex-none" />
                    ) : (
                        <ChevronRight size={13} strokeWidth={1.8} aria-hidden className="flex-none" />
                    )
                ) : (
                    // the chevron's width, so a file's icon lines up with its sibling folders' icons
                    <span className="w-[13px] flex-none" />
                )}
                <FileIcon
                    path={row.path}
                    dir={row.kind === "dir"}
                    expanded={row.kind === "dir" && row.expanded}
                    className={row.ignored ? "opacity-50" : undefined}
                />
                <span className="min-w-0 truncate">
                    {filtering ? <Highlighted row={row} query={query} /> : row.name}
                </span>
                {row.kind === "file" && pinned.includes(row.path) ? (
                    <span aria-label="Pinned" title="Pinned" className="ml-auto flex flex-none text-muted">
                        <Pin size={10} strokeWidth={1.8} />
                    </span>
                ) : null}
            </div>
        );
    };

    const provisional = creating != null && !filtering ? provisionalIndex(rows, creating.dir) : -1;
    const nameRow =
        creating != null ? (
            <NameInput
                key="__new"
                initial=""
                dir={creating.dir}
                depth={creating.dir === "" ? 0 : (rows.find((r) => r.path === creating.dir)?.depth ?? -1) + 1}
                existing={existing}
                onCommit={commitCreate}
                onCancel={() => setCreating(null)}
            />
        ) : null;

    const status = listing?.status ?? "loading"; // before the first load has started, it is about to
    // the tree's own rows, not the filter's: a filter nothing matches during a reload is not a first load
    const firstLoad = status === "loading" && treeRows.length === 0;
    let body: React.ReactNode;
    if (status === "error") {
        body = (
            <div className="flex flex-col items-start gap-2 px-3 py-3">
                <div className="text-[12px] font-semibold text-ink-hi">Could not list the files</div>
                <div data-rail-tree-error className="break-words text-[11.5px] leading-[1.5] text-ink-mid">
                    {listing?.error}
                </div>
                <button type="button" data-rail-tree-retry onClick={reload} className={BTN}>
                    Retry
                </button>
            </div>
        );
    } else if (firstLoad) {
        body = (
            <div aria-hidden="true" className="flex flex-col gap-2 px-3 py-3">
                {["w-[55%]", "w-[40%]", "w-[65%]", "w-[50%]"].map((w, i) => (
                    <SkeletonLine key={i} className={cn("h-[10px]", w)} />
                ))}
            </div>
        );
    } else {
        body = (
            <>
                {listing?.truncated ? (
                    <div
                        data-rail-tree-truncated
                        className="flex-none border-b border-border px-3 py-1.5 text-[11px] text-muted"
                    >
                        Showing the first {listing.files.length.toLocaleString("en-US")} files
                    </div>
                ) : null}
                {/* The filter lists at most FILTER_ROW_CAP files, so a one-letter query does not lay out a repo. The
                    strip appears and goes without motion, like the listing's own above it: it turns on and off between
                    one keystroke and the next, and a reveal there would be a flicker, not a reveal. */}
                {filtered != null && filtered.count > filtered.shown ? (
                    <div
                        data-rail-filter-capped
                        className="flex-none border-b border-border px-3 py-1.5 text-[11px] leading-[1.5] text-muted"
                    >
                        Showing the first {filtered.shown.toLocaleString("en-US")} of{" "}
                        {filtered.count.toLocaleString("en-US")} — type more to narrow it
                    </div>
                ) : null}
                {pinned.length > 0 && !filtering ? (
                    <PinnedFiles
                        pinned={pinned}
                        cwd={cwd}
                        onOpen={openPinned}
                        onUnpin={(rel) => toggleCodePinIn(cwd, rel)}
                    />
                ) : null}
                <div
                    ref={treeRef}
                    role="tree"
                    aria-label="Worktree files"
                    aria-multiselectable
                    tabIndex={0}
                    data-owns-keys
                    data-drop-target={dropDir === "" ? true : undefined}
                    onKeyDown={onKeyDown}
                    onDragOver={onFilesOver}
                    onDragLeave={onFilesLeave}
                    onDrop={onFilesDrop}
                    onContextMenu={(ev) => {
                        if (rowAt(ev.target) != null) {
                            return; // the row's own menu
                        }
                        ContextMenuModel.getInstance().showContextMenu(
                            [...createItems(""), { type: "separator" }, ...pathMenuItemsGrouped(cwd, null)],
                            ev
                        );
                    }}
                    className={cn(
                        "min-h-0 flex-1 select-none overflow-y-auto py-1.5 outline-none",
                        dropDir === "" && "bg-accent/5 ring-1 ring-inset ring-accent"
                    )}
                >
                    {rows.flatMap((row, i) => (i === provisional ? [nameRow, renderRow(row)] : [renderRow(row)]))}
                    {provisional >= rows.length ? nameRow : null}
                    {rows.length === 0 && creating == null ? (
                        <div data-rail-filter-empty className="px-3 py-2 text-[11.5px] text-muted">
                            {filtering
                                ? (isPathQuery(query)
                                      ? `No file path has “${query.trim()}”`
                                      : `No file name has “${query.trim()}”`) +
                                  (listing?.truncated
                                      ? ` among the first ${listing.files.length.toLocaleString("en-US")} files`
                                      : "")
                                : "No files"}
                            {filtering ? (
                                <button
                                    type="button"
                                    data-rail-filter-content-hint
                                    onClick={() => searchFolderInCode(model, cwd, query.trim())}
                                    className="mt-1 block text-left text-ink-faint hover:text-ink-mid"
                                >
                                    Search inside the files in Code
                                </button>
                            ) : null}
                        </div>
                    ) : null}
                </div>
                {dropDir != null || copying != null ? (
                    <div
                        data-rail-drop-strip
                        className="flex-none truncate border-t border-border px-3 py-1.5 text-[11px] text-accent-soft"
                    >
                        {dropDir != null
                            ? dropMoves
                                ? moveHintLabel(dropDir)
                                : dropHintLabel(dropDir)
                            : copying?.label}
                    </div>
                ) : null}
                {/* no .gitignore to honor here, so the walk's fixed skip set is stated, as under the Code tree */}
                {listing?.plain ? (
                    <div
                        data-rail-tree-plain
                        className="flex-none border-t border-border px-3 py-1.5 text-[11px] leading-[1.5] text-muted"
                    >
                        Not a git repository. Skipping node_modules, dist, target, dot-folders and other build output.
                    </div>
                ) : null}
            </>
        );
    }

    return (
        <div
            data-rail-tree
            data-rail-tree-state={status}
            // Mod+Shift+F from the filter or the tree: the caret back in the filter box, its text selected, as the key
            // does from anywhere else on the Agent surface (agent:files-filter lets the key through while focus is in here)
            onKeyDown={(ev) => {
                if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === "f") {
                    ev.preventDefault();
                    ev.stopPropagation();
                    filterRef.current?.focus();
                    filterRef.current?.select();
                }
            }}
            className="flex min-h-0 flex-1 flex-col"
        >
            <div className="flex h-10 shrink-0 items-center gap-1.5 border-b border-border px-2.5">
                <span title={cwd} className="min-w-0 flex-1 truncate text-[11.5px] font-medium text-ink-hi">
                    {repoBasename(cwd)}
                </span>
                {/* Code's Search on this folder, with the filter's text */}
                <button
                    type="button"
                    data-rail-tree-search
                    aria-label="Search inside the files"
                    title="Search inside the files in Code"
                    onClick={() => searchFolderInCode(model, cwd, query.trim())}
                    className={ICON_BTN}
                >
                    <TextSearch size={13} aria-hidden />
                </button>
                <button
                    type="button"
                    data-rail-tree-collapse
                    aria-label="Collapse all folders"
                    title="Collapse all folders"
                    onClick={() => globalStore.set(stateAtom, collapseAll(globalStore.get(stateAtom)))}
                    className={ICON_BTN}
                >
                    <ChevronsDownUp size={13} aria-hidden />
                </button>
                <button
                    type="button"
                    data-rail-tree-refresh
                    aria-label="Refresh"
                    title="Refresh"
                    onClick={reload}
                    className={ICON_BTN}
                >
                    <RefreshCw
                        size={13}
                        aria-hidden
                        className={status === "loading" ? "animate-spin motion-reduce:animate-none" : undefined}
                    />
                </button>
            </div>
            <div className="flex-none border-b border-border px-2.5 py-2">
                <label
                    className={cn(
                        "flex h-7 items-center gap-1.5 rounded-[6px] border bg-background px-2",
                        filtering ? "border-accent" : "border-edge-mid focus-within:border-edge-strong"
                    )}
                >
                    <Search size={13} aria-hidden className="flex-none text-muted" />
                    <input
                        ref={filterRef}
                        data-rail-filter
                        aria-label="Filter files"
                        placeholder="Filter files"
                        value={query}
                        onChange={(ev) => setQuery(ev.target.value)}
                        onKeyDown={onFilterKeyDown}
                        spellCheck={false}
                        className="min-w-0 flex-1 border-0 bg-transparent text-[12.5px] text-primary outline-none placeholder:text-ink-faint"
                    />
                    {filtering ? (
                        <>
                            <span data-rail-filter-count className="flex-none text-[11px] tabular-nums text-muted">
                                {filtered?.count === 1
                                    ? "1 match"
                                    : `${(filtered?.count ?? 0).toLocaleString("en-US")} matches`}
                            </span>
                            <button
                                type="button"
                                aria-label="Clear the filter"
                                title="Clear the filter (Esc)"
                                onClick={clearFilter}
                                className="flex size-4 flex-none cursor-pointer items-center justify-center border-0 bg-transparent p-0 text-muted hover:text-primary"
                            >
                                <X size={12} aria-hidden />
                            </button>
                        </>
                    ) : (
                        <kbd className="flex-none rounded-[4px] border border-edge-mid px-1 font-mono text-[10.5px] leading-4 text-muted">
                            /
                        </kbd>
                    )}
                </label>
            </div>
            {body}
        </div>
    );
}

function Highlighted({ row, query }: { row: TreeRow; query: string }) {
    const name = row.name;
    const span = rowMatchSpan(row, query);
    if (span == null) {
        return <>{name}</>;
    }
    return (
        <>
            {name.slice(0, span[0])}
            <span className="font-semibold text-primary">{name.slice(span[0], span[1])}</span>
            {name.slice(span[1])}
        </>
    );
}

// The Code surface's Pinned list (codetreepane.tsx PinnedFiles) for this folder: a click opens the file in the panel and
// reveals it in the tree for Back, and a row drags onto a terminal like a tree row.
function PinnedFiles({
    pinned,
    cwd,
    onOpen,
    onUnpin,
}: {
    pinned: readonly string[];
    cwd: string;
    onOpen: (rel: string) => void;
    onUnpin: (rel: string) => void;
}) {
    return (
        <div data-rail-pinned className="flex max-h-[40%] flex-none flex-col border-b border-border">
            <div className="flex-none px-3 pb-1 pt-2 text-[10.5px] text-muted">Pinned</div>
            <div className="min-h-0 overflow-y-auto pb-1.5">
                {pinned.map((rel) => {
                    const cut = rel.lastIndexOf("/");
                    const dir = cut === -1 ? "" : rel.slice(0, cut);
                    const name = cut === -1 ? rel : rel.slice(cut + 1);
                    return (
                        <div
                            key={rel}
                            data-rail-pinned-row={rel}
                            title={rel}
                            draggable
                            onClick={() => onOpen(rel)}
                            onDragStart={(ev) => {
                                for (const { mime, data } of encodePathsDrag([joinRepoPath(cwd, rel)])) {
                                    ev.dataTransfer.setData(mime, data);
                                }
                                ev.dataTransfer.effectAllowed = "copy";
                                setDraggedPathsCount(1);
                            }}
                            onDragEnd={() => setDraggedPathsCount(0)}
                            onContextMenu={(ev) =>
                                ContextMenuModel.getInstance().showContextMenu(
                                    [
                                        {
                                            label: "Unpin",
                                            icon: <PinOff size={13} strokeWidth={1.8} />,
                                            click: () => onUnpin(rel),
                                        },
                                        { type: "separator" },
                                        ...pathMenuItemsGrouped(joinRepoPath(cwd, rel), rel),
                                    ],
                                    ev
                                )
                            }
                            className="group flex w-full cursor-pointer items-center gap-1.5 py-[3px] pl-3 pr-1.5 text-left text-[12.5px] text-secondary hover:bg-surface-hover"
                        >
                            <FileIcon path={rel} />
                            <span className="min-w-0 flex-1 truncate">
                                {name}
                                {dir !== "" ? <span className="ml-1.5 text-[11px] text-muted">{dir}</span> : null}
                            </span>
                            <button
                                type="button"
                                data-rail-unpin={rel}
                                aria-label={`Unpin ${name}`}
                                title="Unpin"
                                onClick={(ev) => {
                                    ev.stopPropagation();
                                    onUnpin(rel);
                                }}
                                className="flex size-4 flex-none cursor-pointer items-center justify-center rounded-[4px] text-muted opacity-0 hover:text-primary focus-visible:opacity-100 group-hover:opacity-100"
                            >
                                <X size={11} strokeWidth={1.8} />
                            </button>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}
