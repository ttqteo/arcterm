// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Where a key typed on the Agent surface goes, read from the DOM: the keys' half is chattypeinto.ts. The type-into
// listener (agentsurface.tsx) and the bindings that stand down for it or stand in for them (buildAgentBindings) ask
// the same questions, so a letter is never both a shortcut and typed.

import { isEditableTarget, ownsKeys } from "@/app/store/keybindings/dispatcher";
import { chatInputOf } from "./cellinput";

function surfaceWrap(): HTMLElement | null {
    if (typeof document === "undefined" || typeof document.querySelector !== "function") {
        return null;
    }
    return document.querySelector<HTMLElement>("[data-cockpit-surface-wrap]");
}

// The agent's header, drawn into the app bar's slot (barheaderstore.ts), is outside the surface's DOM: focus on one of its
// buttons (the view switch, ⋯) is still focus on the surface, or a letter typed after a click on Chat would be a shortcut.
// Any other part of the bar is not.
const BAR_HEADER_SLOT = "[data-bar-header-slot]";

function inBarHeader(el: Element): boolean {
    return el.closest?.(BAR_HEADER_SLOT) != null;
}

// The agent whose chat box a character typed now goes into: the focused agent, when its cell shows Chat and the focus
// is on the Agent surface off every field (a row of the tree, the conversation, a button of the bar's header) or on
// nothing. The page of an agent on another machine covers the cells, so its box takes the character then, under the id the
// box names (peerBoxId); none does while that machine is offline. Null otherwise, and then a bare letter is a shortcut
// again (an agent in Terminal, a canvas or review in its place).
export function chatTypingAgent(focusId: string | null | undefined): string | null {
    const wrap = surfaceWrap();
    if (wrap == null) {
        return null;
    }
    const active = document.activeElement;
    if (active != null && active !== document.body && !wrap.contains(active) && !inBarHeader(active)) {
        return null;
    }
    if (isEditableTarget(active) || ownsKeys(active)) {
        return null;
    }
    if (focusId != null && chatInputOf(wrap, focusId) != null) {
        return focusId;
    }
    const peerBox = wrap.querySelector<HTMLTextAreaElement>("[data-peer-send-box]");
    return peerBox != null && !peerBox.disabled && peerBox.checkVisibility()
        ? (peerBox.dataset.peerSendBox ?? null)
        : null;
}

// Whether an ⌥ chord standing in for a bare letter is live where the focus is: off every field, or in a chat box
// (where ⌥+letter would only type a symbol). Never in the terminal or another field, whose ⌥ keys are their own.
export function altChordFocusOk(): boolean {
    if (typeof document === "undefined") {
        return true;
    }
    const active = document.activeElement;
    if (!isEditableTarget(active) && !ownsKeys(active)) {
        return true;
    }
    return active?.closest?.("[data-agent-chat-composer]") != null;
}
