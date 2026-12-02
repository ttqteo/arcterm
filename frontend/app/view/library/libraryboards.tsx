// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Library → Boards: every board agents drew, as an overview. A list of the app bar's project (every project when none is
// picked), newest first, a thumbnail on each row; a click on any row shows that board's overview beside the list, never
// leaving Library: a large preview of the drawing, who drew it and whether that agent runs, its counts, History and Open
// conversation. The canvas is the Agent surface's alone: Open on Agent, in the overview's header, puts the board
// on the stage (boardsplitstore.ts openBoard), with its agent as a bubble while it runs, else over the agent in focus, where
// the board header's chat picker hands it to a chat. Delete board (the header, a row's hover) moves it to ~/.arc/trash
// (boarddelete.ts). The model is libraryboardsmodel.ts.

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { ArrowUpRight, RefreshCw, Search, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentsViewModel } from "../agents/agents";
import { sessionKey } from "../agents/sessionsruns";
import { BoardHistory } from "../boards/boardhistory";
import { parseBoardFile } from "../boards/boardmodel";
import { openBoard } from "../boards/boardsplitstore";
import { loadBoardConvert, loadBoardList, useBoardList, useBoardTalk } from "../boards/boardstore";
import { confirmDeleteBoard, DELETE_BOARD_LABEL } from "./boarddelete";
import { boardRows, boardsEmptyText, boardsScope, boardsSelectionIn, type BoardRow } from "./libraryboardsmodel";
import { libraryBoardSelAtom, showLibraryBoard, showLibrarySession } from "./librarystore";

// --- thumbnails: Excalidraw's SVG export of the board's file, drawn once per rev and only for rows on screen

const thumbs = new Map<string, { rev: string; url: string }>();

// the board file's drawing, as an image url; the file is read each time (that is how the rev is known) but the export, the
// costly part, runs only when the rev is not the cached one
async function thumbnailOf(project: string, boardId: string): Promise<string> {
    const read = await RpcApi.BoardReadCommand(TabRpcClient, { project, boardid: boardId });
    const key = `${project}/${boardId}`;
    const hit = thumbs.get(key);
    if (hit != null && hit.rev === read.rev) {
        return hit.url;
    }
    const scene = parseBoardFile(read.data);
    const { sceneThumbnail } = await loadBoardConvert();
    const url = await sceneThumbnail(scene);
    thumbs.set(key, { rev: read.rev, url });
    return url;
}

// the drawing as an image: a row's small one, or the overview's large one (the same cached export, drawn bigger)
function Thumb({ row, large = false }: { row: BoardRow; large?: boolean }) {
    const box = useRef<HTMLDivElement>(null);
    const [onScreen, setOnScreen] = useState(false);
    const [src, setSrc] = useState<string | null>(() => thumbs.get(row.key)?.url ?? null);

    useEffect(() => {
        const el = box.current;
        if (el == null) {
            return;
        }
        const seen = new IntersectionObserver((entries) => setOnScreen(entries.some((e) => e.isIntersecting)), {
            rootMargin: "120px",
        });
        seen.observe(el);
        return () => seen.disconnect();
    }, []);

    // read again when the board moved on (a turn drew, a hand edit saved): its activity time and facts say so
    const stamp = `${row.activets}|${row.summary}`;
    useEffect(() => {
        if (!onScreen || row.shapes === 0 || row.loaderror !== "") {
            return;
        }
        let cancelled = false;
        thumbnailOf(row.project, row.id).then(
            (url) => {
                if (!cancelled) {
                    setSrc(url);
                }
            },
            (e) => console.warn("boards: the thumbnail of", row.key, "failed", e)
        );
        return () => {
            cancelled = true;
        };
    }, [onScreen, row.project, row.id, row.key, row.shapes, row.loaderror, stamp]);

    return (
        <div
            ref={box}
            {...{ [large ? "data-library-board-preview" : "data-library-board-thumb"]: src != null ? "ready" : "none" }}
            className={cn(
                "overflow-hidden border border-edge-strong bg-background",
                large ? "h-full w-full rounded-[8px] p-4" : "h-[44px] w-[64px] flex-none rounded-[4px]"
            )}
        >
            {src != null ? <img src={src} alt="" draggable={false} className="h-full w-full object-contain" /> : null}
        </div>
    );
}

// --- the list

// Open on Agent: the board on the Agent surface's stage (openBoard), its agent (the tie) a bubble while it runs, and a row
// of its own in the Agent tree while it stays open. In the overview's header; disabled with no live agent to hold the stage.
function OpenButton({ model, row }: { model: AgentsViewModel; row: BoardRow }) {
    const roster = useAtomValue(model.agentsAtom);
    const canOpen = roster.some((a) => a.blockId != null);
    const title = !canOpen
        ? "Start an agent first: the board opens on the Agent surface"
        : row.alive
          ? "Open on the Agent surface, with its agent as a bubble"
          : "Open on the Agent surface (pick a chat in the board's header to ask)";
    const open = () => openBoard(model, row.agentTabId !== "" ? row.agentTabId : undefined, row.project, row.id);
    return (
        <button
            type="button"
            data-library-board-open-stage
            onClick={open}
            disabled={!canOpen}
            title={title}
            className="flex h-7 flex-none cursor-pointer items-center gap-1 rounded-[7px] bg-accent px-2.5 text-[12px] font-medium text-background hover:bg-accenthover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 disabled:cursor-default disabled:bg-surface-raised disabled:text-muted"
        >
            Open on Agent
            <ArrowUpRight size={12} strokeWidth={2} aria-hidden />
        </button>
    );
}

// Delete board: the confirm, then the trash. A row's copy shows on hover or focus; the overview's sits in its header.
function DeleteBoardButton({ model, row, className }: { model: AgentsViewModel; row: BoardRow; className?: string }) {
    return (
        <button
            type="button"
            data-library-board-delete={row.id}
            onClick={() => confirmDeleteBoard(model, { project: row.project, boardId: row.id }, row.name)}
            title={DELETE_BOARD_LABEL}
            aria-label={`${DELETE_BOARD_LABEL} ${row.name}`}
            className={cn(
                "flex h-7 w-7 flex-none cursor-pointer items-center justify-center rounded-[7px] border border-edge-strong bg-surface-raised text-muted hover:border-error hover:text-error focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                className
            )}
        >
            <Trash2 size={13} aria-hidden />
        </button>
    );
}

function BoardListRow({
    model,
    row,
    selected,
    showProject,
    onSelect,
}: {
    model: AgentsViewModel;
    row: BoardRow;
    selected: boolean;
    showProject: boolean;
    onSelect: () => void;
}) {
    return (
        <div className="group relative">
            <button
                type="button"
                data-library-board={row.id}
                data-library-board-project={row.project}
                data-library-board-agent={row.agentState}
                aria-current={selected ? "true" : undefined}
                onClick={onSelect}
                className={cn(
                    "flex w-full cursor-pointer gap-2.5 border-0 px-3.5 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                    selected ? "bg-surface-selected" : "bg-transparent hover:bg-surface-hover"
                )}
            >
                <Thumb row={row} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span
                        data-library-board-name
                        className={cn("truncate text-[13px] text-primary", selected && "font-semibold")}
                    >
                        {row.name}
                    </span>
                    {showProject ? (
                        <span data-library-board-project-name className="truncate text-[11.5px] text-muted">
                            {row.project}
                        </span>
                    ) : null}
                    <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-muted">
                        {row.alive ? (
                            <span aria-hidden className="h-[6px] w-[6px] flex-none rounded-full bg-success" />
                        ) : null}
                        <span data-library-board-agent-line className="truncate">
                            {row.agent || "no agent"} · {row.agentState}
                        </span>
                    </span>
                    <span data-library-board-summary className="truncate text-[12px] text-muted">
                        {row.summary}
                    </span>
                </span>
            </button>
            <div className="absolute right-3 top-2.5 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                <DeleteBoardButton model={model} row={row} />
            </div>
        </div>
    );
}

// --- the overview

// what the preview's place says when there is no drawing to show: the file that won't open, or a board nothing was drawn on
function previewText(row: BoardRow): string | null {
    if (row.loaderror !== "") {
        return `This board's file does not open: ${row.loaderror}`;
    }
    return row.shapes === 0 ? "Nothing drawn yet. Open it on Agent to ask with @board or draw." : null;
}

function BoardOverview({ model, row }: { model: AgentsViewModel; row: BoardRow }) {
    const talk = useBoardTalk(row.project, row.id);
    const sessionId = talk?.agent?.sessionid;
    const missing = previewText(row);
    return (
        <div data-library-board-open={row.id} className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex h-12 flex-none items-center gap-3 border-b border-edge-mid px-4 text-[12px]">
                <span className="flex min-w-0 flex-col">
                    <span data-library-board-title className="truncate text-[13px] font-semibold text-primary">
                        {row.name}
                    </span>
                    <span data-library-board-state className="flex min-w-0 items-center gap-1.5 text-muted">
                        {row.alive ? (
                            <span aria-hidden className="h-[6px] w-[6px] flex-none rounded-full bg-success" />
                        ) : null}
                        <span className="truncate">
                            {row.agent || "no agent"} · {row.agentState} · {row.summary}
                        </span>
                    </span>
                </span>
                <div className="flex-1" />
                <BoardHistory boardId={row.id} talk={talk} />
                {sessionId ? (
                    <button
                        type="button"
                        data-library-board-conversation
                        onClick={() => showLibrarySession(model, sessionKey({ runtime: "claude", id: sessionId }))}
                        className="flex-none cursor-pointer text-[12px] text-accent hover:text-accenthover"
                    >
                        Open conversation
                    </button>
                ) : null}
                <OpenButton model={model} row={row} />
                <DeleteBoardButton model={model} row={row} />
            </div>
            <div className="min-h-0 min-w-0 flex-1 p-5">
                {missing != null ? (
                    <div
                        data-library-board-preview-missing
                        className="flex h-full items-center justify-center rounded-[8px] border border-dashed border-edge-strong px-6 text-center text-[13px] leading-[1.5] text-muted"
                    >
                        {missing}
                    </div>
                ) : (
                    <Thumb row={row} large />
                )}
            </div>
        </div>
    );
}

// --- the tab

export function LibraryBoards({ model }: { model: AgentsViewModel }) {
    const filter = useAtomValue(model.projectFilterAtom);
    const scope = boardsScope(filter);
    const sel = useAtomValue(libraryBoardSelAtom);
    const roster = useAtomValue(model.agentsAtom);
    const list = useBoardList(scope);
    // the open board may be of a project the app bar is not on (opened from outside): its own project's list names it
    const openList = useBoardList(sel?.project ?? scope);
    const [query, setQuery] = useState("");
    const [reloading, setReloading] = useState(false);

    // the list is kept current by board:update, which only a write through wavesrv sends: a board file copied into the
    // folder by hand (an import) shows when the tab opens, or on the Reload button
    function reloadList(): void {
        setReloading(true);
        loadBoardList(scope)
            .catch((e) => console.warn("boards: reloading the list failed", e))
            .finally(() => setReloading(false));
    }
    useEffect(() => {
        loadBoardList(scope).catch((e) => console.warn("boards: reading the list failed", e));
    }, [scope]);

    const rows = useMemo(() => boardRows(list, { query, roster, now: Date.now() }), [list, query, roster]);
    const open = useMemo(
        () => boardsSelectionIn(boardRows(openList, { query: "", roster, now: Date.now() }), sel),
        [openList, sel, roster]
    );

    // a click shows the board's overview here, whether its agent runs or not; Open on Agent is the way to its canvas
    function select(row: BoardRow): void {
        showLibraryBoard(model, row.project, row.id);
    }

    if (list != null && list.length === 0) {
        return (
            <div
                data-library-boards-empty
                className="flex min-h-0 flex-1 items-center justify-center px-6 text-center text-[13px] text-muted"
            >
                {boardsEmptyText(scope, "")}
            </div>
        );
    }
    return (
        <div data-library-boards className="flex min-h-0 min-w-0 flex-1">
            <div className="flex w-[360px] flex-none flex-col overflow-hidden border-r border-edge-mid">
                <div className="m-3 flex flex-none items-center gap-1.5">
                    <label className="flex h-[32px] min-w-0 flex-1 items-center gap-2 rounded-[8px] border border-edge-strong bg-surface-raised pl-[10px] pr-2 focus-within:border-ink-faint">
                        <Search size={13} strokeWidth={1.8} className="flex-none text-muted" aria-hidden />
                        <input
                            data-library-boards-search
                            aria-label="Search boards"
                            placeholder="Search boards"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            className="min-w-0 flex-1 bg-transparent text-[13px] text-primary outline-none placeholder:text-muted"
                        />
                    </label>
                    <button
                        type="button"
                        data-library-boards-reload
                        aria-label="Reload boards"
                        title="Reload boards"
                        onClick={reloadList}
                        disabled={reloading}
                        className="flex h-[32px] w-[32px] flex-none cursor-pointer items-center justify-center rounded-[8px] border-0 bg-transparent text-muted hover:bg-surface-hover hover:text-secondary disabled:cursor-default"
                    >
                        <RefreshCw
                            size={13}
                            aria-hidden
                            className={reloading ? "animate-spin motion-reduce:animate-none" : undefined}
                        />
                    </button>
                </div>
                <div data-library-boards-list className="min-h-0 flex-1 overflow-y-auto pb-2">
                    {list == null ? (
                        <div className="px-4 py-3 text-[12px] text-muted">Reading boards…</div>
                    ) : rows.length === 0 ? (
                        <div data-library-boards-none className="px-4 py-3 text-[12px] text-muted">
                            {boardsEmptyText(scope, query)}
                        </div>
                    ) : (
                        rows.map((row) => (
                            <BoardListRow
                                key={row.key}
                                model={model}
                                row={row}
                                selected={open?.key === row.key}
                                showProject={scope === ""}
                                onSelect={() => select(row)}
                            />
                        ))
                    )}
                </div>
            </div>
            {open != null ? (
                <BoardOverview key={open.key} model={model} row={open} />
            ) : (
                <div className="flex min-w-0 flex-1 items-center justify-center px-6 text-center text-[13px] text-muted">
                    Pick a board to see it here.
                </div>
            )}
        </div>
    );
}
