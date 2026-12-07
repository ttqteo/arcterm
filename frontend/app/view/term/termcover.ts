// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The terminals a Chat covers. An agent's Chat lies over its cell (chatpane.tsx ChatLayer), the terminal mounted under
// it at its size, so to the terminal its pane looks shown. A pane coming on screen loads WebGL again when it was parked
// (TermWrap.unparkWebGl) or rebuilds the shared glyph atlas: on a click to another agent that was about 0.1 s of the main
// thread right after the click (a WebGL context and its shaders; 2026-12-06, headless Chromium), for a terminal nobody
// sees. Under Chat that waits until the switch has drawn (TermWrap.handleResize).

const covered = new Set<string>();
const listeners = new Map<string, () => void>();

/** Whether a Chat covers the terminal of `blockId`. */
export function isTermCovered(blockId: string): boolean {
    return covered.has(blockId);
}

/** Notes whether a Chat covers the terminal of `blockId`, and tells its terminal when that changed. */
export function setTermCovered(blockId: string, on: boolean): void {
    if (covered.has(blockId) === on) {
        return;
    }
    if (on) {
        covered.add(blockId);
    } else {
        covered.delete(blockId);
    }
    listeners.get(blockId)?.();
}

/** Calls `fn` whenever the cover of `blockId`'s terminal changes; returns the call that stops it. */
export function onTermCoverChange(blockId: string, fn: () => void): () => void {
    listeners.set(blockId, fn);
    return () => {
        if (listeners.get(blockId) === fn) {
            listeners.delete(blockId);
        }
    };
}
