// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Chat's jump to latest from outside the pane: the `agent:chat-jump-latest` key presses the round ↓ that chatpane.tsx
// draws above the box while the reader is scrolled up. Each ChatPane registers its jump under its agent id; this module
// has no imports, so no import cycle can run through it (chatinsert.ts does the same for the box).

// the binding's keys, here so the ↓'s tooltip names them without importing the bindings
export const CHAT_JUMP_KEYS = "Mod:ArrowDown";

// false when there is nothing to jump to: the conversation already shows its end
type ChatJump = () => boolean;

// a registered Chat and whether it is seen now: a bubble's Chat stays mounted, hidden under its board, until it opens
type Registered = { jump: ChatJump; seen: () => boolean };

const jumps = new Map<string, Registered>();

// returns the unregister; a remount that registered the agent again first is left alone. `seen`: whether the Chat has
// a box on screen now (one hidden under a board has none)
export function registerChatJump(agentId: string, jump: ChatJump, seen: () => boolean = () => true): () => void {
    const entry = { jump, seen };
    jumps.set(agentId, entry);
    return () => {
        if (jumps.get(agentId) === entry) {
            jumps.delete(agentId);
        }
    };
}

// false when the agent shows no Chat, or its Chat is at the end already
export function jumpChatToLatest(agentId: string): boolean {
    return jumps.get(agentId)?.jump() ?? false;
}

// A double-click on the agent's row in the tree: its Chat goes to the end. A Chat seen showing that agent jumps now;
// otherwise the one the click opens or shows (a bubble's, shown alone over its board) takes the jump once it is seen
// with its conversation (takePendingChatJump), over the place it would reopen at (the reader's kept place, the first
// unread turn). One kept this long and not taken lapses.
export const PENDING_JUMP_MS = 5000;
const pending = new Map<string, number>();

export function requestChatJump(agentId: string, now = Date.now()): void {
    const chat = jumps.get(agentId);
    if (chat != null && chat.seen()) {
        chat.jump();
        return;
    }
    pending.set(agentId, now);
}

export function takePendingChatJump(agentId: string, now = Date.now()): boolean {
    const at = pending.get(agentId);
    if (at == null) {
        return false;
    }
    pending.delete(agentId);
    return now - at <= PENDING_JUMP_MS;
}
