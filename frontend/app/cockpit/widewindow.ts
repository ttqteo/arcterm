// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The shell's two breakpoints, in CSS px.
// WIDE_WINDOW_PX (spec 2026-12-16-compact-cockpit-2-design.md, "Amended", and 2026-12-17-agent-header-compact): from 1536 the
// footer is mounted (the key hints, servers, version: footerstatus.tsx), and the app bar's quota shows every plan window
// (usagemeters.tsx). Below it there is no footer, and the bar keeps the 5h figure and one warning chip.
// FIGURES_BAR_PX: from 1200 the Jobs chip and the machine's CPU and RAM stand on the app bar, left of the quota, wide window
// or not. They were the footer's, which a 1680 px Mac screen never reaches (at zoom 1.1 it is 1527). Below it the folded
// agent rail draws the CPU and RAM (railmeters.tsx), and the warning chip says when the RAM runs low or the queue is stuck.
// Hooks rather than CSS pairs: the side that is not shown is not mounted, so a narrow window pays nothing for the footer's
// listeners, and the warning chip leaves at once instead of folding while the window is being resized.

import { useSyncExternalStore } from "react";

export const WIDE_WINDOW_PX = 1536;
export const FIGURES_BAR_PX = 1200;

/** Whether a window this wide, in CSS px, has the footer: "footer" from WIDE_WINDOW_PX, "bar" below it, where the app bar is
 *  the only status there is. The quota is the bar's at every width, in full from WIDE_WINDOW_PX. The one rule the bar and the
 *  shell's footer mount follow. */
export function statusPlace(widthPx: number): "bar" | "footer" {
    return widthPx >= WIDE_WINDOW_PX ? "footer" : "bar";
}

/** Whether the app bar draws the Jobs chip and the machine's CPU and RAM at a window width in CSS px. What else draws them
 *  (the folded agent rail, the warning chip's low RAM and queue) leaves them out then, so each figure shows once. */
export function figuresInBar(widthPx: number): boolean {
    return widthPx >= FIGURES_BAR_PX;
}

// The answer is the rule's, read from the window's width. The media query fires as the width crosses the breakpoint, and
// a resize re-reads it too, so a width that rounds the other way at the very edge never leaves the hook one step behind.
function subscribeAt(px: number): (onChange: () => void) => () => void {
    return (onChange) => {
        const q = window.matchMedia(`(min-width: ${px}px)`);
        q.addEventListener("change", onChange);
        window.addEventListener("resize", onChange);
        return () => {
            q.removeEventListener("change", onChange);
            window.removeEventListener("resize", onChange);
        };
    };
}
const subscribeWide = subscribeAt(WIDE_WINDOW_PX);
const subscribeFigures = subscribeAt(FIGURES_BAR_PX);

/** Whether the window is at least WIDE_WINDOW_PX wide, in CSS px (the app's zoom counts: at 1.1 that is 1690 real px). */
export function useWideWindow(): boolean {
    return useSyncExternalStore(subscribeWide, () => statusPlace(window.innerWidth) === "footer");
}

/** figuresInBar for this window, live. */
export function useFiguresInBar(): boolean {
    return useSyncExternalStore(subscribeFigures, () => figuresInBar(window.innerWidth));
}
