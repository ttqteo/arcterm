// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { jumpChatToLatest, PENDING_JUMP_MS, registerChatJump, requestChatJump, takePendingChatJump } from "./chatjump";

describe("chat jump registry", () => {
    it("runs the agent's jump and answers what it did", () => {
        let atEnd = false;
        let jumped = 0;
        const off = registerChatJump("a1", () => {
            if (atEnd) {
                return false;
            }
            jumped++;
            atEnd = true;
            return true;
        });
        expect(jumpChatToLatest("a1")).toBe(true);
        expect(jumped).toBe(1);
        // at the end now: nothing to jump to, so the key passes
        expect(jumpChatToLatest("a1")).toBe(false);
        expect(jumped).toBe(1);
        off();
    });

    it("answers false for an agent with no Chat mounted", () => {
        expect(jumpChatToLatest("nobody")).toBe(false);
    });

    it("an old pane's unregister leaves a newer registration alone", () => {
        const offOld = registerChatJump("a2", () => true);
        const offNew = registerChatJump("a2", () => true);
        offOld();
        expect(jumpChatToLatest("a2")).toBe(true);
        offNew();
        expect(jumpChatToLatest("a2")).toBe(false);
    });
});

describe("requestChatJump", () => {
    it("jumps a Chat already showing the agent, and leaves nothing pending", () => {
        let jumped = 0;
        const off = registerChatJump("b1", () => {
            jumped++;
            return true;
        });
        requestChatJump("b1");
        expect(jumped).toBe(1);
        expect(takePendingChatJump("b1")).toBe(false);
        off();
    });

    it("keeps the jump for a Chat that is mounted but not seen (a bubble's, hidden under its board)", () => {
        let jumped = 0;
        let seen = false;
        const off = registerChatJump(
            "b4",
            () => {
                jumped++;
                return true;
            },
            () => seen
        );
        requestChatJump("b4", 1000);
        expect(jumped).toBe(0);
        expect(takePendingChatJump("b4", 1000)).toBe(true);
        seen = true;
        requestChatJump("b4", 1000);
        expect(jumped).toBe(1);
        expect(takePendingChatJump("b4", 1000)).toBe(false);
        off();
    });

    it("keeps the jump for the Chat that opens next, once, until it lapses", () => {
        requestChatJump("b2", 1000);
        expect(takePendingChatJump("b2", 1000 + PENDING_JUMP_MS)).toBe(true);
        expect(takePendingChatJump("b2", 1000 + PENDING_JUMP_MS)).toBe(false);
        requestChatJump("b3", 1000);
        expect(takePendingChatJump("b3", 1001 + PENDING_JUMP_MS)).toBe(false);
    });
});
