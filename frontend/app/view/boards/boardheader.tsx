// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The board cell's header, the first of its two rows: what the board is, what you do with it and where it lives. The
// board's name (a switcher while its chat has more than one board) and its facts, then the drawing tools
// (boardstrip.tsx BoardTools), History (the board's turns, boardhistory.tsx), the chat the board reads (a picker of the
// project's live Claude chats, which moves the board to another), and Close. The second row is the strip
// (boardstrip.tsx), the drawings row alone; the parts stepper floats on the canvas (boardpager.tsx).

import { cn } from "@/util/util";
import { Check, ChevronDown, MessageSquare, Shapes, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { boardFacts } from "./boardtalkmodel";

export interface BoardHeaderProps {
    board: BoardInfo | undefined; // null-ish until the list has been read
    boards: readonly BoardInfo[]; // every board of its chat: what the switcher lists
    onSwitch: (boardId: string) => void;
    // the chat the board reads: its title, and whether it still runs
    chat?: { id: string; title: string; alive: boolean };
    chats?: readonly { id: string; name: string }[]; // the live Claude chats of the board's project, to move it to
    onChat?: (tabId: string) => void;
    tools?: ReactNode; // the drawing tools (boardstrip.tsx BoardTools), before History
    history?: ReactNode; // the History menu (boardhistory.tsx), before the chat picker
    onClose: () => void;
}

function HeaderButton({
    label,
    onClick,
    children,
    attr,
}: {
    label: string;
    onClick: () => void;
    children: ReactNode;
    attr: string;
}) {
    return (
        <button
            type="button"
            {...{ [attr]: "" }}
            aria-label={label}
            title={label}
            onClick={onClick}
            className="flex h-[22px] w-[22px] flex-none cursor-pointer items-center justify-center rounded-[6px] text-muted hover:bg-surface-hover hover:text-primary"
        >
            {children}
        </button>
    );
}

// a menu's open state, closed by a press outside `root`
export function useMenu(): [boolean, (open: boolean) => void, RefObject<HTMLDivElement>] {
    const [open, setOpen] = useState(false);
    const root = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) {
            return;
        }
        const onDown = (e: PointerEvent) => {
            if (!root.current?.contains(e.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener("pointerdown", onDown, true);
        return () => document.removeEventListener("pointerdown", onDown, true);
    }, [open]);
    return [open, setOpen, root as RefObject<HTMLDivElement>];
}

// The chat the board reads, as a menu of the project's live Claude chats: picking one moves the board to it. A running
// chat is the icon alone (its name in the title); an ended chat reads as such, and the menu is how the board gets a chat
// again.
function ChatPicker({ chat, chats, onChat }: Required<Pick<BoardHeaderProps, "chat" | "chats" | "onChat">>) {
    const [open, setOpen, root] = useMenu();
    const label = chat.alive ? chat.title : chat.title !== "" ? `${chat.title} (ended)` : "No chat";
    return (
        <div
            ref={root}
            className="relative min-w-0 flex-none"
            onKeyDown={(e) => {
                if (open && e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen(false);
                }
            }}
        >
            <button
                type="button"
                data-board-chat={chat.id}
                data-board-chat-ended={chat.alive ? undefined : ""}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label={`Reads ${label}. Move the board to another chat`}
                title={`Reads ${label}. Pick another chat to move the board to it`}
                onClick={() => setOpen(!open)}
                className={cn(
                    "flex max-w-[180px] cursor-pointer items-center gap-1 rounded-[6px] py-0.5 hover:bg-surface-hover",
                    chat.alive ? "px-[5px] text-muted hover:text-primary" : "px-1.5 text-warning"
                )}
            >
                <MessageSquare size={13} strokeWidth={2} aria-hidden className="flex-none" />
                {/* a running chat is an icon: its name is the agent's, said in its own cell; an ended one (or none)
                    says so in words, the one thing here that asks for a pick */}
                {chat.alive ? null : <span className="truncate">{label}</span>}
                {chat.alive ? null : (
                    <ChevronDown size={12} strokeWidth={2} aria-hidden className="flex-none text-muted" />
                )}
            </button>
            {open ? (
                <div
                    role="menu"
                    aria-label="Move the board to a chat"
                    className="absolute right-0 top-full z-30 mt-1 flex min-w-[220px] flex-col rounded-[8px] border border-edge-mid bg-surface-raised py-1 shadow-popover-sm"
                >
                    <div className="px-3 py-1 text-[11.5px] text-muted">Reads the chat</div>
                    {chats.length === 0 ? (
                        <div data-board-chat-none className="px-3 py-1.5 text-[12px] text-muted">
                            No Claude chat of this project is running
                        </div>
                    ) : (
                        chats.map((c) => (
                            <button
                                key={c.id}
                                type="button"
                                role="menuitem"
                                data-board-chat-item={c.id}
                                aria-current={c.id === chat.id ? "true" : undefined}
                                onClick={() => {
                                    setOpen(false);
                                    if (c.id !== chat.id) {
                                        onChat(c.id);
                                    }
                                }}
                                className={cn(
                                    "flex cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-[12px] hover:bg-surface-hover",
                                    c.id === chat.id ? "text-primary" : "text-secondary"
                                )}
                            >
                                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                                {c.id === chat.id ? (
                                    <Check size={12} strokeWidth={2} aria-hidden className="flex-none" />
                                ) : null}
                            </button>
                        ))
                    )}
                </div>
            ) : null}
        </div>
    );
}

// the name; with other boards of the same chat it opens a list to switch to one
function BoardSwitcher({ board, boards, onSwitch }: Pick<BoardHeaderProps, "board" | "boards" | "onSwitch">) {
    const [open, setOpen, root] = useMenu();
    const name = board?.name ?? "Board";
    if (boards.length < 2) {
        return (
            <span data-board-name className="min-w-0 flex-none truncate text-primary">
                {name}
            </span>
        );
    }
    const now = Date.now();
    return (
        <div
            ref={root}
            className="relative min-w-0 flex-none"
            onKeyDown={(e) => {
                if (open && e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen(false);
                }
            }}
        >
            <button
                type="button"
                data-board-switcher
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="flex min-w-0 cursor-pointer items-center gap-1 rounded-[6px] px-1 py-0.5 text-primary hover:bg-surface-hover"
            >
                <span data-board-name className="truncate">
                    {name}
                </span>
                <ChevronDown size={12} strokeWidth={2} aria-hidden className="flex-none text-muted" />
            </button>
            {open ? (
                <div
                    role="menu"
                    aria-label="Boards of this chat"
                    className="absolute left-0 top-full z-30 mt-1 flex min-w-[220px] flex-col rounded-[8px] border border-edge-mid bg-surface-raised py-1 shadow-popover-sm"
                >
                    {boards.map((b) => (
                        <button
                            key={b.id}
                            type="button"
                            role="menuitem"
                            data-board-switch-item={b.id}
                            aria-current={b.id === board?.id ? "true" : undefined}
                            onClick={() => {
                                setOpen(false);
                                if (b.id !== board?.id) {
                                    onSwitch(b.id);
                                }
                            }}
                            className={cn(
                                "flex cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-[12px] hover:bg-surface-hover",
                                b.id === board?.id ? "text-primary" : "text-secondary"
                            )}
                        >
                            <span className="min-w-0 flex-1 truncate">{b.name}</span>
                            <span className="flex-none text-[11.5px] text-muted">{boardFacts(b, now)}</span>
                            {b.id === board?.id ? (
                                <Check size={12} strokeWidth={2} aria-hidden className="flex-none" />
                            ) : null}
                        </button>
                    ))}
                </div>
            ) : null}
        </div>
    );
}

export function BoardHeader({
    board,
    boards,
    onSwitch,
    onClose,
    chat,
    chats,
    onChat,
    tools,
    history,
}: BoardHeaderProps) {
    return (
        <div
            data-board-header
            // the board's own row, on the surface tone; the strip under it (the drawings) is on the canvas's. A
            // @container: the tools drop their words when it is narrow
            className="@container flex h-9 flex-none select-none items-center gap-2 bg-surface px-3 text-[12px] text-muted"
        >
            <Shapes size={14} strokeWidth={2} aria-hidden className="flex-none" />
            <BoardSwitcher board={board} boards={boards} onSwitch={onSwitch} />
            {board != null ? (
                <>
                    <span aria-hidden className="flex-none">
                        ·
                    </span>
                    <span data-board-facts className="min-w-0 truncate">
                        {boardFacts(board, Date.now())}
                    </span>
                </>
            ) : null}
            <div className="flex-1" />
            {tools != null ? (
                <>
                    {tools}
                    <span aria-hidden className="h-3.5 w-px flex-none bg-edge-mid" />
                </>
            ) : null}
            {history}
            {chat != null && chats != null && onChat != null ? (
                <ChatPicker chat={chat} chats={chats} onChat={onChat} />
            ) : null}
            <HeaderButton label="Close" attr="data-board-close" onClick={onClose}>
                <X size={14} strokeWidth={2} />
            </HeaderButton>
        </div>
    );
}
