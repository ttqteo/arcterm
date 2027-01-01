// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Which agent a transcript belongs to, for its file path links. A transcript with no agent around it (a session read
// from disk on its own) has no provider, and its paths stay plain text.

import { ContextMenuModel } from "@/app/store/contextmenu";
import { getApi } from "@/app/store/global";
import { revealLabel } from "@/app/view/code/pathactions";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue, useSetAtom } from "jotai";
import { Copy, FileText, FolderOpen } from "lucide-react";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { AgentVM } from "./agentsviewmodel";
import { MentionRoots, useAgentMentionRoots } from "./mentionlabel";
import { openAgentPath, revealAgentPath } from "./pathlinkroute";
import { lastOpenedPathAtom, linkLook } from "./pathlinkstate";

export interface PathOpener {
    open: (path: string, line?: number) => void;
    // the file selected in Finder / Explorer; absent for an agent on another machine, whose files are not here
    reveal?: (path: string) => void;
    // whether a path can be opened at all; absent where every path is worth a try
    can?: (path: string) => boolean;
}

export const PathLinkContext = createContext<PathOpener | null>(null);

// the opener a path link calls, or null with no agent around: for a piece that opens a file but is not a link (a file card)
export function usePathOpener(): PathOpener | null {
    return useContext(PathLinkContext);
}

// the same for one path: null where the opener cannot open it, so it draws as text
export function useOpenerOf(path: string): PathOpener | null {
    const opener = useContext(PathLinkContext);
    return opener?.can?.(path) === false ? null : opener;
}

export function AgentPathLinks({ agent, children }: { agent: AgentVM; children: ReactNode }) {
    const opener = useMemo<PathOpener>(
        () => ({
            open: (path, line) => fireAndForget(() => openAgentPath(agent, path, line)),
            reveal: (path) => fireAndForget(() => revealAgentPath(agent, path)),
        }),
        [agent]
    );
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

// how inline code that opens something looks before hover, so it reads apart from code that does not
export const CODE_LINK_AT_REST = "underline decoration-dotted decoration-muted underline-offset-[3px]";

// a path as a link when an agent is in context, else its children as they are. Its right-click menu, in place of the
// message's: open it beside the agent, show it in the file manager, copy the path as written. A span acting as a button,
// not a <button>: WebKit selects no text in a <button>, so a path drawn as one dropped out of every drag-select and copy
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
    const opener = useOpenerOf(path);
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
    const { reveal } = opener;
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
            onContextMenu={(e) =>
                ContextMenuModel.getInstance().showContextMenu(
                    [
                        { label: "Open beside the agent", icon: <FileText size={15} />, click: openPath },
                        ...(reveal != null
                            ? [
                                  {
                                      label: revealLabel(getApi().getPlatform()),
                                      icon: <FolderOpen size={15} />,
                                      click: () => reveal(path),
                                  },
                              ]
                            : []),
                        { type: "separator" },
                        {
                            label: "Copy path",
                            icon: <Copy size={15} />,
                            click: () => void navigator.clipboard?.writeText(path),
                        },
                    ],
                    e
                )
            }
            // inline-block as the <button> was, so `truncate` still cuts a long path to an ellipsis; `wrap` flows it inline
            className={cn(
                wrap ? "inline" : "inline-block min-w-0 truncate",
                "cursor-pointer select-text hover:text-accent-soft",
                showAtRest
                    ? look === "opened"
                        ? "underline decoration-solid decoration-accent underline-offset-[3px]"
                        : CODE_LINK_AT_REST
                    : "hover:underline",
                className
            )}
        >
            {children}
        </span>
    );
}
