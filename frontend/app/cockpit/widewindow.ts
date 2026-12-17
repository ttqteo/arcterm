// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The shell's one breakpoint (spec 2026-12-16-compact-cockpit-2-design.md, "Amended", and 2026-12-17-agent-header-compact):
// from 1536 CSS px the window has room for its status at rest, so the footer is mounted and draws the free RAM, the CPU
// and the Jobs chip (footerstatus.tsx), and the app bar's quota shows every plan window (usagemeters.tsx). Below it there is
// no footer, and the bar keeps the 5h figure and one warning chip. A hook rather than a CSS pair: the side that is not shown is not
// mounted, so a narrow window pays nothing for the footer's listeners, and the warning chip leaves at once instead of
// folding while the window is being resized.

import { useSyncExternalStore } from "react";

export const WIDE_WINDOW_PX = 1536;

/** Where the status at rest is drawn at a window width in CSS px: the footer from WIDE_WINDOW_PX, the app bar below it. The
 *  quota is the bar's at every width, in full from WIDE_WINDOW_PX. The one rule the bar, the footer and the shell's footer mount all follow. */
export function statusPlace(widthPx: number): "bar" | "footer" {
    return widthPx >= WIDE_WINDOW_PX ? "footer" : "bar";
}

// The answer is statusPlace's, read from the window's width. The media query fires as the width crosses the breakpoint, and
// a resize re-reads it too, so a width that rounds the other way at the very edge never leaves the hook one step behind.
const query = (): MediaQueryList => window.matchMedia(`(min-width: ${WIDE_WINDOW_PX}px)`);

function subscribe(onChange: () => void): () => void {
    const q = query();
    q.addEventListener("change", onChange);
    window.addEventListener("resize", onChange);
    return () => {
        q.removeEventListener("change", onChange);
        window.removeEventListener("resize", onChange);
    };
}

/** Whether the window is at least WIDE_WINDOW_PX wide, in CSS px (the app's zoom counts: at 1.1 that is 1690 real px). */
export function useWideWindow(): boolean {
    return useSyncExternalStore(subscribe, () => statusPlace(window.innerWidth) === "footer");
}
