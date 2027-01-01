// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A button that opens the app's context menu under itself (a ⋯ button): a run's menu, a file header's. The menu is the one
// in contextMenuAtom, so it may be another control's; `open` means it holds the items this button showed.

import { closeContextMenu, contextMenuAtom } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import { useAtomValue } from "jotai";
import { useRef, type MouseEvent } from "react";

// the menu dismisses on a press outside it, so a press on the button that closed it is followed by a click that would
// open it again. A click this soon after such a press is the close; a later one is a new open.
const PRESS_TO_CLICK_MS = 1000;

/** `compact`: the shorter rows of a menu opened over text the person is reading (ContextMenuState.compact). */
export function useMenuButton(
    items: ContextMenuItem[],
    compact?: boolean
): {
    open: boolean;
    onClick: (e: MouseEvent<HTMLButtonElement>) => void;
} {
    const shown = useRef<ContextMenuItem[] | null>(null);
    const pressClosedAt = useRef(-Infinity);
    const openMenu = useAtomValue(contextMenuAtom);
    const open = shown.current != null && openMenu?.items === shown.current;
    const onClick = (e: MouseEvent<HTMLButtonElement>) => {
        // a card that selects itself on a click anywhere in it (a lead card) does not take this one
        e.stopPropagation();
        if (performance.now() - pressClosedAt.current < PRESS_TO_CLICK_MS) {
            pressClosedAt.current = -Infinity;
            return;
        }
        // a click with no press before it (the keyboard) while the menu is open
        if (shown.current != null && globalStore.get(contextMenuAtom)?.items === shown.current) {
            closeContextMenu();
            return;
        }
        const button = e.currentTarget;
        const r = button.getBoundingClientRect();
        shown.current = items;
        globalStore.set(contextMenuAtom, { x: r.left, y: r.bottom + 2, items, compact });
        // armed before the menu mounts its own outside-press dismissal, so it sees the press while the menu is open
        document.addEventListener(
            "pointerdown",
            (ev) => {
                if (globalStore.get(contextMenuAtom)?.items === items && button.contains(ev.target as Node)) {
                    pressClosedAt.current = performance.now();
                }
            },
            { capture: true, once: true }
        );
    };
    return { open, onClick };
}
