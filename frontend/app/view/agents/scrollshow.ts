// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: where a scroll region that was hidden and is shown again puts its scrollTop. A region under display:none has no
// layout box, and the browser drops its scrollTop with it (the parent's Chat while the subagent interior is open:
// agentsurface.tsx hides the terminal stack). useStickToBottom asks this when its ResizeObserver reports a new height.

/** Pure: the scrollTop to put back when the region goes from `prevHeight` to `height`, or null to leave it. Only a
 *  region that comes back from no height (0 to a real one) and is not stuck to its end goes back to where its reader left
 *  it (`lastTop`); a stuck one pins to the tail as it always does. `top` is its scrollTop now: past 0, its place was already
 *  put back as it was shown (Chat's hold goes by the row, chatwidthhold.ts), and an old px would undo that. */
export function scrollTopOnShow(
    prevHeight: number,
    height: number,
    stuck: boolean,
    lastTop: number,
    top = 0
): number | null {
    return prevHeight === 0 && height > 0 && !stuck && top === 0 ? lastTop : null;
}
