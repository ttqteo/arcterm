// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from "vitest";
import { chatTypingAgent } from "./chattypingtarget";

// the page as chatTypingAgent reads it: the Agent surface's wrap, the focused element, and the agent's chat box in the
// wrap. A node-only run has no DOM, so each is the few members the function calls.
interface FakeEl {
    tagName: string;
    isContentEditable?: boolean;
    closest: (sel: string) => unknown;
}

const el = (tagName: string, closestMatches: string[] = []): FakeEl => ({
    tagName,
    closest: (sel) => (closestMatches.includes(sel) ? {} : null),
});

function stubPage({
    active,
    inSurface,
    chatBox = true,
}: {
    active: FakeEl | null;
    inSurface: boolean;
    chatBox?: boolean;
}) {
    const box = {
        checkVisibility: () => true,
        closest: (sel: string) => (sel === "[data-agent-chat-composer]" ? {} : null),
    };
    const wrap = {
        contains: (x: unknown) => inSurface && x === active,
        querySelector: (sel: string) => (chatBox && sel.includes("[data-chat-input]") ? box : null),
    };
    vi.stubGlobal("document", {
        activeElement: active,
        body: { tag: "body" },
        querySelector: (sel: string) => (sel === "[data-cockpit-surface-wrap]" ? wrap : null),
    });
}

afterEach(() => vi.unstubAllGlobals());

describe("chatTypingAgent", () => {
    it("takes focus on the Agent surface off every field", () => {
        stubPage({ active: el("DIV"), inSurface: true });
        expect(chatTypingAgent("a1")).toBe("a1");
    });

    it("takes focus on nothing", () => {
        stubPage({ active: null, inSurface: false });
        expect(chatTypingAgent("a1")).toBe("a1");
    });

    it("takes focus on a button of the bar's header as focus on the surface", () => {
        // the header is drawn into the app bar's slot, outside the surface's wrap
        stubPage({ active: el("BUTTON", ["[data-bar-header-slot]"]), inSurface: false });
        expect(chatTypingAgent("a1")).toBe("a1");
    });

    it("gives null for focus on any other part of the bar", () => {
        stubPage({ active: el("BUTTON"), inSurface: false });
        expect(chatTypingAgent("a1")).toBeNull();
    });

    it("still gives null when the header's agent shows no chat box", () => {
        stubPage({ active: el("BUTTON", ["[data-bar-header-slot]"]), inSurface: false, chatBox: false });
        expect(chatTypingAgent("a1")).toBeNull();
    });

    it("gives null for a field, in the header or not", () => {
        stubPage({ active: el("INPUT", ["[data-bar-header-slot]"]), inSurface: false });
        expect(chatTypingAgent("a1")).toBeNull();
        stubPage({ active: el("INPUT"), inSurface: true });
        expect(chatTypingAgent("a1")).toBeNull();
    });

    it("gives null with no focused agent", () => {
        stubPage({ active: el("DIV"), inSurface: true });
        expect(chatTypingAgent(null)).toBeNull();
    });
});
