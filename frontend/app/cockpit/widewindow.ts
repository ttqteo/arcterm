// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The shell's one breakpoint (spec 2026-12-16-compact-cockpit-2-design.md, "Amended"): from 1536 CSS px the window has
// room for its status at rest, so the app bar draws the free RAM, every plan meter and the Jobs chip, and the hints footer
// is mounted. Below it the bar keeps the 5h figure and one warning chip, and there is no footer. A hook rather than a CSS
// pair: the side that is not shown is not mounted, so a narrow window pays nothing for the footer's listeners, and the
// warning chip leaves at once instead of folding while the window is being resized.

import { useSyncExternalStore } from "react";

export const WIDE_WINDOW_PX = 1536;

const query = (): MediaQueryList => window.matchMedia(`(min-width: ${WIDE_WINDOW_PX}px)`);

function subscribe(onChange: () => void): () => void {
    const q = query();
    q.addEventListener("change", onChange);
    return () => q.removeEventListener("change", onChange);
}

/** Whether the window is at least WIDE_WINDOW_PX wide, in CSS px (the app's zoom counts: at 1.1 that is 1690 real px). */
export function useWideWindow(): boolean {
    return useSyncExternalStore(subscribe, () => query().matches);
}
