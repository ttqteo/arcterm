// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Reaches a mounted terminal by its block id, so the cockpit can put text into an agent's terminal the way a paste
// does: through xterm's own paste(), which brackets the text when the program asked for bracketed paste (Claude
// Code does) and sends it as typed text when it did not, and never presses Enter. Each TermWrap registers itself;
// the callers (uploadsingest.ts) never import termwrap.ts or the cockpit, so this module has no imports and no
// import cycle can run through it.

export interface TermHandle {
    // false when the terminal cannot take input yet (nothing was pasted)
    paste: (text: string) => boolean;
    focus: () => void;
    // the bottom `count` rows of the terminal's buffer as text, where a TUI draws its prompt and dialogs: one per screen
    // row, a row xterm marks as wrapped included (termutil.ts bufferRowsToText)
    lines: (count: number) => string[];
    // false until the terminal has loaded its first data (its rows are not the program's screen yet); a handle that
    // leaves it out is always ready
    ready?: () => boolean;
    // the terminal's size and where its buffer stands, for a log line about what `lines` read (screendialog.ts)
    shape?: () => TermShape;
}

export interface TermShape {
    rows: number;
    cols: number;
    // the alternate screen is up (a full-screen TUI)
    alt: boolean;
    // the active buffer's line count, its top-of-screen line and the line the viewport shows first
    length: number;
    baseY: number;
    viewportY: number;
    hidden: boolean;
    // the PTY bytes this terminal has written into xterm
    bytes: number;
}

/** The shape of every terminal mounted on the block, oldest first (lines and pastes go to the last); [] with none. */
export function readTermShapes(blockId: string): (TermShape | null)[] {
    return (handles.get(blockId) ?? []).map((h) => h.shape?.() ?? null);
}

// by block, the terminals mounted on it, newest last: a remount registers before the old one unregisters, and two cells
// can show one block (a DEV fixture agent over a real block), where the newer one unmounting left the other with none
const handles = new Map<string, TermHandle[]>();

function handleOf(blockId: string): TermHandle | undefined {
    return handles.get(blockId)?.at(-1);
}

// returns the unregister, which takes this handle alone off the block: the newest of the others answers from then on
export function registerTermHandle(blockId: string, handle: TermHandle): () => void {
    handles.set(blockId, [...(handles.get(blockId) ?? []), handle]);
    return () => {
        const left = (handles.get(blockId) ?? []).filter((h) => h !== handle);
        if (left.length > 0) {
            handles.set(blockId, left);
        } else {
            handles.delete(blockId);
        }
    };
}

// false when the block has no mounted terminal, or one that is not ready for input
export function pasteIntoTerm(blockId: string, text: string): boolean {
    return handleOf(blockId)?.paste(text) ?? false;
}

// The bottom `count` rows of the block's terminal, or null when the block has no mounted terminal or one that has not
// loaded yet. The cockpit reads Claude Code's footer and dialogs off these rows (tuiscreen.ts).
export function readTermLines(blockId: string, count: number): string[] | null {
    const handle = handleOf(blockId);
    if (!handle || handle.ready?.() === false) {
        return null;
    }
    return handle.lines(count);
}

export function focusTerm(blockId: string): void {
    handleOf(blockId)?.focus();
}
