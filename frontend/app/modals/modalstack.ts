// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Which open modal owns the keyboard. Every ModalShell attaches its own window keydown listener, so
// without this they all fire at once — briefpeekview.tsx documents the consequence: a confirm over a
// peek, and one Escape dismisses both. Last opened wins, which is what "topmost" means for overlays
// that stack in mount order.
//
// The ordering is pure so it is testable; only the holder is module state, and it is read at event
// time rather than captured, so a listener never acts on a stale stack.

export function pushId(stack: string[], id: string): string[] {
    return stack.includes(id) ? stack : [...stack, id];
}

export function popId(stack: string[], id: string): string[] {
    return stack.filter((entry) => entry !== id);
}

export function topId(stack: string[]): string | null {
    return stack.length === 0 ? null : stack[stack.length - 1];
}

let openStack: string[] = [];
const openSheets = new Set<string>();
// the panel each shell draws, so a popover can tell whether it was opened from inside the top one
const openPanels = new Map<string, Element>();
const listeners = new Set<() => void>();
let stackVersion = 0;

function stackChanged() {
    stackVersion++;
    for (const l of listeners) {
        l();
    }
}

/** Registers an open modal and returns its unregister. Call from an effect gated on `open`. `panel` is the element it
 *  draws: a popover anchored inside it stays up while it is the top modal (modalCovers). */
export function registerModal(id: string, variant: "dialog" | "sheet" = "dialog", panel?: Element | null): () => void {
    openStack = pushId(openStack, id);
    if (variant === "sheet") {
        openSheets.add(id);
    }
    if (panel != null) {
        openPanels.set(id, panel);
    }
    stackChanged();
    return () => {
        openStack = popId(openStack, id);
        openSheets.delete(id);
        openPanels.delete(id);
        stackChanged();
    };
}

/** For useSyncExternalStore: called on every open and close. */
export function subscribeModalStack(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/** For useSyncExternalStore: changes on every open and close. */
export function modalStackVersion(): number {
    return stackVersion;
}

/** Pure: whether the top modal covers `node`: one is open and `node` is not inside its panel (a modal that named no
 *  panel covers everything). A popover anchored at `node` (the chat box's `/` and `@` lists, at z-80 so they float
 *  over the launcher's own box) would otherwise draw over a dialog opened above that box. */
export function coversNode(
    stack: string[],
    panelOf: (id: string) => { contains(n: Node | null): boolean } | undefined,
    node: Node | null
): boolean {
    const top = topId(stack);
    if (top == null) {
        return false;
    }
    const panel = panelOf(top);
    return panel == null || !panel.contains(node);
}

/** Whether the top open modal covers `node` (coversNode). */
export function modalCovers(node: Node | null): boolean {
    return coversNode(openStack, (id) => openPanels.get(id), node);
}

/** Pure: whether a shell may take focus on open or restore it on close — only the topmost may. */
export function ownsFocus(stack: string[], id: string): boolean {
    return topId(stack) === id;
}

/** Whether any shell is open: an open shell's own listener closes it on Escape. */
export function anyModalOpen(): boolean {
    return openStack.length > 0;
}

/** Whether a dialog is open. A sheet is scoped to its surface and leaves it switchable (modalshell.tsx), so the
 *  surface's keys stay live under it. */
export function anyDialogOpen(): boolean {
    return openStack.some((id) => !openSheets.has(id));
}

export function isTopModal(id: string): boolean {
    return ownsFocus(openStack, id);
}
