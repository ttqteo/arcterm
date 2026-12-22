// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { CacheMiss } from "../../../../claude/arc-mod/hooks/cache-core";
import { cacheMissStripText } from "./chatcachemisswords";

const SUBSCRIPTION = "On a subscription it costs no money; it uses part of your 5-hour limit.";

const miss = (over: Partial<CacheMiss> = {}): CacheMiss => ({
    missedTokens: 751_000,
    cause: "idle",
    idleMs: 111 * 60_000,
    cacheLife: "1h",
    model: "claude-opus-5-5",
    ...over,
});

describe("cacheMissStripText", () => {
    it("says an expired cache's idle time, cost and tip", () => {
        expect(cacheMissStripText([miss()])).toEqual({
            line: "Cache expired after 1 h 51 min idle. 751k tokens billed again, about $5.86 at API prices.",
            tip: "Tip: after a long break, start a new session for new work.",
            title: `Claude keeps the conversation in a prompt cache for 1 hour. After that, the next message sends it all again at the full write price. At API prices this cost about $5.86. ${SUBSCRIPTION}`,
        });
    });

    it("prices and names the 5-minute cache", () => {
        const text = cacheMissStripText([miss({ cacheLife: "5m" })]);
        // 751k x ($5 - $0.20) / 1M
        expect(text.line).toContain("about $3.60 at API prices.");
        expect(text.title).toContain("in a prompt cache for 5 minutes.");
    });

    it("says a model switch, priced by the model that missed", () => {
        const text = cacheMissStripText([miss({ cause: "model", missedTokens: 212_000, model: "claude-sonnet-5-5" })]);
        // 212k x ($4 - $0.10) / 1M
        expect(text).toEqual({
            line: "Cache started over after a model switch. 212k tokens billed again, about $0.83 at API prices.",
            tip: "Tip: switching models in a session starts the cache over.",
            title: `Claude keeps the conversation in a prompt cache for each model. A new model starts its own cache, so the next message sends it all again at the full write price. At API prices this cost about $0.83. ${SUBSCRIPTION}`,
        });
    });

    it("gives no tip and blames no expiry when the cause is not known", () => {
        const text = cacheMissStripText([miss({ cause: "unknown", missedTokens: 31_000 })]);
        expect(text).toEqual({
            line: "Cache missed. 31k tokens billed again, about $0.24 at API prices.",
            tip: null,
            title: `Claude's prompt cache did not have this part of the conversation, so the next message sent it again at the full write price. At API prices this cost about $0.24. ${SUBSCRIPTION}`,
        });
    });

    it("sums several misses, each at its own model and cache life", () => {
        const misses = [
            miss({ missedTokens: 100_000 }),
            miss({ missedTokens: 40_000, cause: "model", cacheLife: "5m", model: "claude-sonnet-5-5" }),
        ];
        // $0.78 + 40k x ($2.50 - $0.10) / 1M
        expect(cacheMissStripText(misses)).toEqual({
            line: "2 cache misses this turn. 140k tokens billed again, about $0.88 at API prices.",
            tip: null,
            title: `Claude's prompt cache missed 2 times this turn, so those parts were sent again at the full write price. At API prices this cost about $0.88. ${SUBSCRIPTION}`,
        });
    });

    it("leaves the cost out when a model has no price or no cache-write price", () => {
        for (const model of ["some-new-model", "", "glm-5.2"]) {
            const text = cacheMissStripText([miss({ model })]);
            expect(text.line).toBe("Cache expired after 1 h 51 min idle. 751k tokens billed again.");
            expect(text.title).not.toContain("At API prices");
            expect(text.title).toContain(SUBSCRIPTION);
        }
    });

    it("leaves the cost out when only one of several misses has no price", () => {
        const text = cacheMissStripText([miss({ missedTokens: 100_000 }), miss({ missedTokens: 40_000, model: "x" })]);
        expect(text.line).toBe("2 cache misses this turn. 140k tokens billed again.");
        expect(text.title).not.toContain("At API prices");
    });
});
