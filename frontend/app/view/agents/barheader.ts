// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Where one agent's header is drawn (docs/superpowers/specs/2026-12-17-agent-header-compact-design.md, sections 1 and 2):
// in the window's top bar, through a slot (barheaderstore.ts), instead of over the terminal stack. Two pure rules, so the
// surface, the bar, the rails' top line and the Christmas lights all read the same answer:
//   headerInBar    whether the header is in the bar, the conditions of section 1;
//   barSidebarPx   how wide the bar's left part is, the sidebar's own width, while the sidebar shows.

import { AGENT_TREE_PX } from "./rowfields";

// the nav rail's two widths (navrail.tsx: w-[56px] with its labels off or on a narrow window, w-[78px] with them)
export const NAV_RAIL_NARROW_PX = 56;
export const NAV_RAIL_WIDE_PX = 78;

// the name starts this far in from the sidebar's right border
export const BAR_NAME_GAP_PX = 20;

/** What the header is of: an agent, a plain terminal (whose head is its own row) or nothing. */
export type HeaderSubject = "agent" | "terminal" | null;

export interface HeaderInBarFacts {
    // the Agent surface is on screen (the rest of the app bar's surfaces keep the bar as it was)
    onAgentSurface: boolean;
    subject: HeaderSubject;
    // float mode draws no agent header at all
    floating: boolean;
    // a tiled split: the subject's header is its cell's bar (agentsurface.tsx headInCell)
    inCell: boolean;
    // a board on the stage with the focus on none of its live bubbles (agentsurface.tsx headerHidden)
    noLiveBubble: boolean;
    // a maximized dock covers the agent: the terminal's own bar is the only header
    dockMax: boolean;
    // the centre shows something else (an Overview, a council, a subagent's interior): the column is hidden...
    stackHidden: boolean;
    // ...unless it is a pair's conversation, which stands in the agent's view under its header
    pairInStack: boolean;
}

/** Whether the agent's header is drawn in the app bar: the Agent surface on screen, an agent (a plain terminal keeps its own
 *  row) whose header the stack would draw over itself today (not Float, not a split cell's, not a board with no live bubble
 *  in focus, not under a maximized dock), and the stack itself not hidden. A header drawn in the bar no longer hides with
 *  the stack's `hidden` class, so that is a condition of its own. */
export function headerInBar(f: HeaderInBarFacts): boolean {
    return (
        f.onAgentSurface &&
        f.subject === "agent" &&
        !f.floating &&
        !f.inCell &&
        !f.noLiveBubble &&
        !f.dockMax &&
        !(f.stackHidden && !f.pairInStack)
    );
}

export interface BarSidebarFacts {
    onAgentSurface: boolean;
    // the Agent list is folded to its strip (treeFoldedAtom)
    folded: boolean;
    // the terminal's fullscreen with the terminal in the centre: the surface does not draw the tree (agentsurface.tsx)
    fullscreenAtRest: boolean;
    // the nav rail draws icons only (navrailwidth.ts navRailNarrow)
    railNarrow: boolean;
}

/** The width of the sidebar the bar's left part continues: the nav rail (56, or 78 with its labels) and the Agent list
 *  (AGENT_TREE_PX, a fixed width). Null where the sidebar does not run to the top: folded, not drawn at rest in the
 *  terminal's fullscreen, or on another surface. */
export function barSidebarPx(f: BarSidebarFacts): number | null {
    if (!f.onAgentSurface || f.folded || f.fullscreenAtRest) {
        return null;
    }
    return (f.railNarrow ? NAV_RAIL_NARROW_PX : NAV_RAIL_WIDE_PX) + AGENT_TREE_PX;
}

export interface BarBox {
    left: number;
    right: number;
    top: number;
}

/** Where the Christmas lights' first swag hangs while a header is in the bar: from the right edge of the header's title part
 *  (`[data-header-title]`) to the left edge of its side part (`[data-header-side]`), never over the header's words. The
 *  boxes are in the bar's px; the side part is as high as the bar, so its hook sits 1px under the bar's top edge. Null
 *  without both parts: the bar's own start (the project switcher) stands. */
export function headerLightsAnchors(title: BarBox | null, side: BarBox | null): { start: number; post: BarBox } | null {
    if (title == null || side == null) {
        return null;
    }
    return { start: title.right, post: { left: side.left, right: side.right, top: Math.max(1, side.top) } };
}
