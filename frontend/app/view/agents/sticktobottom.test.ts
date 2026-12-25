// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/store/global", () => ({ getApi: () => ({ sendLog: () => {} }) }));

import { FOLLOW_TAIL_EVENT, RELEASE_TAIL_EVENT, tailEventAfterJump } from "./sticktobottom";

describe("tailEventAfterJump", () => {
    it("follows the tail when the turn jumped to fits above the end", () => {
        // agent c26a34ea, 2026-12-25 15:29: scroll 13232+1025 of 14256
        expect(tailEventAfterJump({ scrollTop: 13232, clientHeight: 1025, scrollHeight: 14256 })).toBe(
            FOLLOW_TAIL_EVENT
        );
    });

    it("lets go of the tail when the turn is longer than the view", () => {
        expect(tailEventAfterJump({ scrollTop: 11437, clientHeight: 1025, scrollHeight: 16238 })).toBe(
            RELEASE_TAIL_EVENT
        );
    });
});
