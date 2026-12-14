// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Which agent a transcript belongs to, for its file path links. A transcript with no agent around it (a session read
// from disk on its own) has no provider, and its paths stay plain text.

import { ContextMenuModel, contextMenuAtom } from "@/app/store/contextmenu";
import { getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue, useSetAtom } from "jotai";
import { Copy, FileDiff, FileText, FolderCode, FolderOpen, SquareArrowOutUpRight } from "lucide-react";
import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import type { AgentVM } from "./agentsviewmodel";
import { MentionRoots, useAgentMentionRoots } from "./mentionlabel";
import { pathLinkMenuRows, type PathLinkRow, type ZedWhat } from "./pathlinkmenu";
import { checkInRepo, knownInRepo, openAgentPath, revealAgentPath, zedAgentPath } from "./pathlinkroute";
import { lastOpenedPathAtom, linkLook } from "./pathlinkstate";
import { lookForZed, zedFoundAtom } from "./zedstore";

export interface PathOpener {
    open: (path: string, line?: number) => void;
    // the file selected in Finder / Explorer
    reveal: (path: string) => void;
    // Zed's rows: the file at its line in the window of the agent's folder, that folder, the file's change
    zed: (what: ZedWhat, path: string, line?: number) => void;
    // whether the file a link names is in a git repository: what a check found (null: none has yet), and a check
    knownInRepo: (path: string) => boolean | null;
    checkInRepo: (path: string) => Promise<boolean | null>;
}

const PathLinkContext = createContext<PathOpener | null>(null);

// the opener a path link calls, or null with no agent around: for a piece that opens a file but is not a link (a file card)
export function usePathOpener(): PathOpener | null {
    return useContext(PathLinkContext);
}

export function AgentPathLinks({ agent, children }: { agent: AgentVM; children: ReactNode }) {
    const opener = useMemo<PathOpener>(
        () => ({
            open: (path, line) => fireAndForget(() => openAgentPath(agent, path, line)),
            reveal: (path) => fireAndForget(() => revealAgentPath(agent, path)),
            zed: (what, path, line) => fireAndForget(() => zedAgentPath(agent, what, path, line)),
            knownInRepo: (path) => knownInRepo(agent, path),
            checkInRepo: (path) => checkInRepo(agent, path),
        }),
        [agent]
    );
    // where Zed is, asked once while a transcript shows, so a link's menu has the answer when it opens
    useEffect(lookForZed, []);
    const roots = useAgentMentionRoots(agent);
    return (
        <PathLinkContext.Provider value={opener}>
            <MentionRoots roots={roots}>{children}</MentionRoots>
        </PathLinkContext.Provider>
    );
}

// a drag that ends on the link selects text and also fires a click: a selection reaching into it means the person was
// selecting, not opening
export function selectingInto(el: Element): boolean {
    const sel = window.getSelection();
    return sel != null && !sel.isCollapsed && sel.containsNode(el, true);
}

const ZED_ICONS: Record<ZedWhat, ReactNode> = {
    file: <SquareArrowOutUpRight size={15} />,
    folder: <FolderCode size={15} />,
    change: <FileDiff size={15} />,
};

// a link's menu rows (pathlinkmenu.ts) as menu items
function linkMenuItems(
    rows: PathLinkRow[],
    act: { open: () => void; reveal: () => void; zed: (what: ZedWhat) => void; copy: () => void }
): ContextMenuItem[] {
    return rows.map((row): ContextMenuItem => {
        switch (row.kind) {
            case "open":
                return { label: row.label, icon: <FileText size={15} />, click: act.open };
            case "reveal":
                return { label: row.label, icon: <FolderOpen size={15} />, click: act.reveal };
            case "zed":
                return {
                    label: row.label,
                    icon: ZED_ICONS[row.what],
                    enabled: row.enabled,
                    ...(row.title != null ? { title: row.title } : {}),
                    click: () => act.zed(row.what),
                };
            case "separator":
                return { type: "separator" };
            case "copy":
                return { label: row.label, icon: <Copy size={15} />, click: act.copy };
        }
    });
}

// a path as a link when an agent is in context, else its children as they are. Its right-click menu, in place of the
// message's: open it beside the agent, show it in the file manager, Zed's rows when Zed is found, copy the path as
// written. A span acting as a button, not a <button>: WebKit selects no text in a <button>, so a path drawn as one
// dropped out of every drag-select and copy
export function PathLink({
    path,
    line,
    className,
    wrap,
    showAtRest,
    children,
}: {
    path: string;
    line?: number;
    className?: string;
    // flow inline and wrap with the text around it, in place of one line cut to an ellipsis
    wrap?: boolean;
    // a dotted underline before hover, so inline code that opens a file looks different from code that does not; the
    // path opened last turns solid accent. Only the inline-code links in a message ask for it
    showAtRest?: boolean;
    children: ReactNode;
}) {
    const opener = usePathOpener();
    const lastOpened = useAtomValue(lastOpenedPathAtom);
    const setLastOpened = useSetAtom(lastOpenedPathAtom);
    if (opener == null) {
        return <span className={className}>{children}</span>;
    }
    const openPath = () => {
        setLastOpened(path);
        opener.open(path, line);
    };
    const look = linkLook(path, lastOpened);
    return (
        <span
            role="button"
            tabIndex={0}
            data-path-link={path}
            data-path-link-look={showAtRest ? look : undefined}
            title={`Open ${path}${line != null ? `:${line}` : ""} beside the agent`}
            onClick={(e) => {
                // the row around it opens the tool detail
                e.stopPropagation();
                if (!selectingInto(e.currentTarget)) {
                    openPath();
                }
            }}
            onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    openPath();
                }
            }}
            onContextMenu={(e) => {
                const platform = getApi().getPlatform();
                const zedFound = globalStore.get(zedFoundAtom);
                const inRepo = zedFound ? opener.knownInRepo(path) : null;
                const act = {
                    open: openPath,
                    reveal: () => opener.reveal(path),
                    zed: (what: ZedWhat) => opener.zed(what, path, line),
                    copy: () => void navigator.clipboard?.writeText(path),
                };
                const items = linkMenuItems(pathLinkMenuRows(platform, zedFound, inRepo), act);
                ContextMenuModel.getInstance().showContextMenu(items, e);
                if (zedFound && inRepo == null) {
                    // the check answers after the menu opened: a file outside any repository greys Show change in
                    // the menu still open, and in every menu after
                    fireAndForget(async () => {
                        if ((await opener.checkInRepo(path)) !== false) {
                            return;
                        }
                        const open = globalStore.get(contextMenuAtom);
                        if (open?.items === items) {
                            globalStore.set(contextMenuAtom, {
                                ...open,
                                items: linkMenuItems(pathLinkMenuRows(platform, true, false), act),
                            });
                        }
                    });
                }
            }}
            // inline-block as the <button> was, so `truncate` still cuts a long path to an ellipsis; `wrap` flows it inline
            className={cn(
                wrap ? "inline" : "inline-block min-w-0 truncate",
                "cursor-pointer select-text hover:text-accent-soft",
                showAtRest
                    ? look === "opened"
                        ? "underline decoration-solid decoration-accent underline-offset-[3px]"
                        : "underline decoration-dotted decoration-muted underline-offset-[3px]"
                    : "hover:underline",
                className
            )}
        >
            {children}
        </span>
    );
}
