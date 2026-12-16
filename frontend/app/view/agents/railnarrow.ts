// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: whether the window is too narrow for Chat and the details rail side by side. Below that width the rail has a
// choice of its own (railstore.ts railVisibleAtom), folded until the person opens it there.

import { RAIL_OVERVIEW_PX } from "./agentrailtabs";
import { AGENT_TREE_PX } from "./rowfields";

// the Chat width worth folding the rail for: under it the conversation, the warning line and the footer are cut
export const CHAT_COMFORT_PX = 700;

// The tree counts at its full width even while it is folded: folding it is how the person gives Chat room, and a rail
// that opened into that room would take it back. The rail counts at Overview's width, so a wide tab never folds it.
export function railNarrow(windowWidth: number, navWidth: number): boolean {
    // a width of 0 is a window not measured yet, not the narrowest one
    return windowWidth > 0 && windowWidth < navWidth + AGENT_TREE_PX + RAIL_OVERVIEW_PX + CHAT_COMFORT_PX;
}
