// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Focus handoff for ModalShell. A modal that never takes focus is not keyboard-operable: the close-agent
// confirm dialog opened over a focused xterm (double Ctrl+C), and xterm's own keydown handler calls
// stopPropagation() on Enter and Escape, so the dialog's window-level listeners never ran — and the
// keystroke was forwarded to the live agent shell instead. Taking focus fixes both halves.
//
// It must not steal focus from a child that already claimed it (an autoFocus'd input), and it must hand
// focus back on close so the terminal is live again without a click.

// Node.DOCUMENT_POSITION_PRECEDING and _FOLLOWING, spelled out: the unit tests run with no DOM
const POSITION_PRECEDING = 2;
const POSITION_FOLLOWING = 4;

// With focus on something that is no stop (a column Tab passes over, focused by a click): the first stop after it in the
// page, or the last before it for Shift+Tab, so Tab carries on from where focus is instead of going back to the first
// stop. Null when there is none that side (focus past the last stop), and the caller wraps.
function stopNear(focusables: HTMLElement[], active: Element | null, reverse: boolean): HTMLElement | null {
    if (typeof active?.compareDocumentPosition !== "function") {
        return null;
    }
    let near: HTMLElement | null = null;
    for (const f of focusables) {
        const position = active.compareDocumentPosition(f);
        if (reverse && position & POSITION_PRECEDING) {
            near = f;
        } else if (!reverse && position & POSITION_FOLLOWING) {
            return f;
        }
    }
    return near;
}

export function focusTrapTarget(
    focusables: HTMLElement[],
    active: Element | null,
    reverse: boolean
): HTMLElement | null {
    if (focusables.length === 0) {
        return null;
    }
    const index = active == null ? -1 : focusables.indexOf(active as HTMLElement);
    if (index < 0) {
        return stopNear(focusables, active, reverse) ?? (reverse ? focusables[focusables.length - 1] : focusables[0]);
    }
    const next = reverse ? index - 1 : index + 1;
    return focusables[(next + focusables.length) % focusables.length];
}

// Set while a closing shell hands focus back, so a focus handler can tell that hand-back from a pick: the Agent
// surface's cells read it (agentsurface.tsx focusCell). Focus events fire inside focus(), so the flag covers them.
let restoring = false;

export function restoringModalFocus(): boolean {
    return restoring;
}

function handBack(el: HTMLElement, options?: FocusOptions): void {
    restoring = true;
    try {
        el.focus(options);
    } finally {
        restoring = false;
    }
}

type FocusFallback = (previous: HTMLElement | null) => HTMLElement | null;
let fallback: FocusFallback | null = null;

/** Where focus goes when a closing shell cannot hand it back and nothing else took it, instead of <body>. One at a
 *  time: the always-mounted Agent surface sets it. Returns the unset. */
export function setModalFocusFallback(f: FocusFallback): () => void {
    fallback = f;
    return () => {
        if (fallback === f) {
            fallback = null;
        }
    };
}

/** The element a surface marks with data-focus-home as the owner of its keyboard (the Cockpit container: its j/k/Enter
 *  are its own onKeyDown; the Code surface's file tree, whose keys need the tree focused). Only a showing one counts:
 *  an off-screen surface that stays mounted keeps its node in the DOM. */
export function visibleFocusHome(): HTMLElement | null {
    for (const el of document.querySelectorAll<HTMLElement>("[data-focus-home]")) {
        if (el.checkVisibility()) {
            return el;
        }
    }
    return null;
}

// Where the caret was in a contenteditable (Chat's message box is one) when a modal opened over it. A text field keeps
// its own selection through a blur, but focus() on an editable root while the selection sits elsewhere (the palette's
// input) puts the caret at the start of the text, and Chat's `/` menu reads the caret: with it before the `/` the menu
// stays shut after the dialog closes. `text` tells a hand-back whose content changed meanwhile (a row that filled the
// box): that caret is the action's, not ours.
interface SavedCaret {
    anchorNode: Node;
    anchorOffset: number;
    focusNode: Node;
    focusOffset: number;
    text: string | null;
}

function saveCaret(previous: HTMLElement | null): SavedCaret | null {
    if (previous == null || !previous.isContentEditable) {
        return null;
    }
    const sel = document.getSelection?.();
    if (sel?.anchorNode == null || sel.focusNode == null) {
        return null;
    }
    if (!previous.contains(sel.anchorNode) || !previous.contains(sel.focusNode)) {
        return null;
    }
    return {
        anchorNode: sel.anchorNode,
        anchorOffset: sel.anchorOffset,
        focusNode: sel.focusNode,
        focusOffset: sel.focusOffset,
        text: previous.textContent,
    };
}

function restoreCaret(saved: SavedCaret | null, previous: HTMLElement): void {
    if (saved == null || previous.textContent !== saved.text) {
        return;
    }
    if (!saved.anchorNode.isConnected || !saved.focusNode.isConnected) {
        return;
    }
    try {
        document
            .getSelection()
            ?.setBaseAndExtent(saved.anchorNode, saved.anchorOffset, saved.focusNode, saved.focusOffset);
    } catch {
        // an offset past the end of a node the editor redrew: the caret stays where focus() put it
    }
}

export function takeModalFocus(panel: HTMLElement | null, previous: HTMLElement | null): () => void {
    const caret = saveCaret(previous);
    if (panel != null && !panel.contains(previous)) {
        panel.focus();
    }
    return () => {
        // A close hands focus to the first of these that takes it: the element it was taken from, the registered
        // fallback (setModalFocusFallback), then the visible [data-focus-home] element.
        //
        // A confirmed close tears down what had focus; refocusing a detached node would silently
        // land focus on <body> instead of leaving it where the browser already put it. A hidden one
        // (the Agent surface's xterm after a palette pick navigated away) cannot take focus either. <body> (what was
        // "focused" when the modal opened over nothing) passes both checks but ignores focus(), which would leave
        // focus in this panel until it unmounted and dropped it to <body>: so the hand-back counts only when it took.
        if (previous?.isConnected && previous.checkVisibility()) {
            handBack(previous);
            if (document.activeElement === previous) {
                restoreCaret(caret, previous);
                return;
            }
        }
        // with nowhere to hand focus back, don't leave it in this panel: it outlives the close through
        // the exit animation, and a surface mounting in the same commit cannot claim focus past it
        const active = document.activeElement as HTMLElement | null;
        if (panel?.contains(active)) {
            active.blur();
        } else if (active != null && active !== document.body) {
            return;
        }
        const next = fallback?.(previous) ?? visibleFocusHome();
        if (next != null) {
            handBack(next, { preventScroll: true });
        }
    };
}

// a popover that closes itself on Escape: floating-ui's portal (the pickers' menus) or a menu or list portaled on its own
const POPOVER = '[data-floating-ui-portal], [role="menu"], [role="listbox"]';

// Whether an Escape is the shell's to act on. A popover portaled out of the panel (a route picker's menu, with focus
// in its search box) closes itself on Escape, and the dialog under it must stay. Any other Escape is the shell's: from
// the panel, with nothing focused (<body>), dispatched on document or window (no element at all, as the CDP scenarios
// close dialogs), or from the cockpit's chrome behind a sheet (the Brief's), which a click there left focused.
export function shellOwnsEscape(
    panel: { contains(node: Node | null): boolean } | null,
    target: EventTarget | null,
    body: EventTarget | null
): boolean {
    if (panel == null || target == null || target === body || (target as Partial<Node>).nodeType !== 1) {
        return true;
    }
    if (panel.contains(target as Node)) {
        return true;
    }
    return (target as Partial<Element>).closest?.(POPOVER) == null;
}
