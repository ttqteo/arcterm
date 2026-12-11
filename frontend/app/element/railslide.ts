// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// When CollapsibleRail animates its width: opening and collapsing slide; any other change of the open width (a switch to
// a tab of another width, a drag of the edge, the window clamping it) snaps. Each frame of a slide gives the centre a new
// width, and a Chat in the centre wraps its whole conversation again on each one: beside a long Chat, a slide from
// Overview to File drew 5-6 frames of 50-150 ms, a snap one frame (2026-12-11). A slide still costs the centre's
// terminal one PTY resize: termwrap.ts debounces its refit until the width stops.

export interface RailMode {
    open: boolean;
    forceCollapsed: boolean;
}

export function railSlides(prev: RailMode, next: RailMode): boolean {
    return prev.open !== next.open || prev.forceCollapsed !== next.forceCollapsed;
}
