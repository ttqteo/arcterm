// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    BAR_NAME_GAP_PX,
    barSidebarPx,
    headerInBar,
    headerLightsAnchors,
    NAV_RAIL_NARROW_PX,
    NAV_RAIL_WIDE_PX,
    type BarSidebarFacts,
    type HeaderInBarFacts,
} from "./barheader";
import { AGENT_TREE_PX } from "./rowfields";

// an agent shown alone on the Agent surface: the one case that draws its header in the bar
const ALONE: HeaderInBarFacts = {
    onAgentSurface: true,
    subject: "agent",
    floating: false,
    inCell: false,
    noLiveBubble: false,
    dockMax: false,
    stackHidden: false,
    pairInStack: false,
};

describe("headerInBar (spec section 1)", () => {
    it("is true for an agent shown alone on the Agent surface", () => {
        expect(headerInBar(ALONE)).toBe(true);
    });

    it("is false on another surface", () => {
        expect(headerInBar({ ...ALONE, onAgentSurface: false })).toBe(false);
    });

    it("is false in Float, which draws no agent header", () => {
        expect(headerInBar({ ...ALONE, floating: true })).toBe(false);
    });

    it("is false for a split cell's header, which stays in its cell", () => {
        expect(headerInBar({ ...ALONE, inCell: true })).toBe(false);
    });

    it("is false over a board with no live bubble in focus, which names nothing on screen", () => {
        expect(headerInBar({ ...ALONE, noLiveBubble: true })).toBe(false);
    });

    it("is false while a maximized dock covers the agent", () => {
        expect(headerInBar({ ...ALONE, dockMax: true })).toBe(false);
    });

    it("is false while the stack is hidden: an Overview, a council, a subagent's interior", () => {
        expect(headerInBar({ ...ALONE, stackHidden: true })).toBe(false);
    });

    it("stays true over a pair's conversation, whose column keeps the header", () => {
        expect(headerInBar({ ...ALONE, stackHidden: true, pairInStack: true })).toBe(true);
    });

    it("is false for a plain terminal, which keeps its own row", () => {
        expect(headerInBar({ ...ALONE, subject: "terminal" })).toBe(false);
    });

    it("is false with no agent", () => {
        expect(headerInBar({ ...ALONE, subject: null })).toBe(false);
    });
});

const OPEN: BarSidebarFacts = { onAgentSurface: true, folded: false, fullscreenAtRest: false, railNarrow: false };

describe("barSidebarPx", () => {
    it("is the labelled rail (78) and the Agent list while the sidebar shows", () => {
        expect(barSidebarPx(OPEN)).toBe(NAV_RAIL_WIDE_PX + AGENT_TREE_PX);
        expect(barSidebarPx(OPEN)).toBe(358);
    });

    it("is the icon rail (56) and the Agent list on a narrow rail", () => {
        expect(barSidebarPx({ ...OPEN, railNarrow: true })).toBe(NAV_RAIL_NARROW_PX + AGENT_TREE_PX);
        expect(barSidebarPx({ ...OPEN, railNarrow: true })).toBe(336);
    });

    it("is null while the list is folded to its strip", () => {
        expect(barSidebarPx({ ...OPEN, folded: true })).toBeNull();
    });

    it("is null while the terminal's fullscreen is at rest and the tree is not drawn", () => {
        expect(barSidebarPx({ ...OPEN, fullscreenAtRest: true })).toBeNull();
    });

    it("is null on another surface, where the bar is as it always was", () => {
        expect(barSidebarPx({ ...OPEN, onAgentSurface: false })).toBeNull();
    });
});

describe("the bar's measures", () => {
    it("the name starts 20px after the sidebar's border", () => {
        expect(BAR_NAME_GAP_PX).toBe(20);
    });
});

describe("headerLightsAnchors", () => {
    const title = { left: 20, right: 180, top: 0 };
    const side = { left: 400, right: 900, top: 0 };

    it("hangs the first swag from the title's right edge to the side's left", () => {
        const a = headerLightsAnchors(title, side)!;
        expect(a.start).toBe(180);
        expect(a.post.left).toBe(400);
        expect(a.post.right).toBe(900);
    });

    it("keeps the hook below the bar's top edge, as a full-height box has its top at 0", () => {
        expect(headerLightsAnchors(title, side)!.post.top).toBeGreaterThanOrEqual(1);
    });

    it("is null without either part, so the bar's own start stands", () => {
        expect(headerLightsAnchors(null, side)).toBeNull();
        expect(headerLightsAnchors(title, null)).toBeNull();
        expect(headerLightsAnchors(null, null)).toBeNull();
    });
});
