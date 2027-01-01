// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    formatResetClock,
    formatResetShort,
    meterDetail,
    meterTip,
    meterTitle,
    providerDot,
    providerLabel,
    usageBarVisible,
    windowElapsed,
    windowUsedTokens,
} from "./cockpitrailmodel";
import type { WindowTokens } from "./windowtokenstore";

describe("providerLabel", () => {
    it("maps known providers to display names", () => {
        expect(providerLabel("claude")).toBe("Claude");
        expect(providerLabel("codex")).toBe("Codex");
        expect(providerLabel("opencode")).toBe("OpenCode");
        expect(providerLabel("agy")).toBe("Antigravity");
        expect(providerLabel("pi")).toBe("Pi");
    });
    it("falls back to the raw provider id when unknown", () => {
        expect(providerLabel("gemini")).toBe("gemini");
    });
});

describe("providerDot", () => {
    it("maps known providers to their brand dot class", () => {
        expect(providerDot("claude")).toBe("bg-provider-claude");
        expect(providerDot("codex")).toBe("bg-provider-codex");
        expect(providerDot("opencode")).toBe("bg-provider-opencode");
        expect(providerDot("agy")).toBe("bg-provider-agy");
        expect(providerDot("pi")).toBe("bg-provider-pi");
    });
    it("falls back to bg-muted when unknown", () => {
        expect(providerDot("gemini")).toBe("bg-muted");
    });
});

describe("windowUsedTokens", () => {
    const wt: WindowTokens = { fivehour: 1200, week: 34000 };
    it("returns the window's claude token sum for the claude provider", () => {
        expect(windowUsedTokens("claude", wt, "fivehour")).toBe(1200);
        expect(windowUsedTokens("claude", wt, "week")).toBe(34000);
    });
    it("is undefined for non-claude providers (token sums are claude-only)", () => {
        expect(windowUsedTokens("codex", wt, "fivehour")).toBeUndefined();
    });
    it("is undefined when windowTokens is null", () => {
        expect(windowUsedTokens("claude", null, "fivehour")).toBeUndefined();
    });
});

describe("usageBarVisible", () => {
    const RESET = 1_700_000_000;
    it("is false when pct is null/undefined (api-key auth or unreported)", () => {
        expect(usageBarVisible(undefined, false, RESET)).toBe(false);
        expect(usageBarVisible(null as unknown as undefined, false, RESET)).toBe(false);
    });
    it("is true for any live numeric pct including 0", () => {
        expect(usageBarVisible(0, false, RESET)).toBe(true);
        expect(usageBarVisible(0, false, undefined)).toBe(true);
        expect(usageBarVisible(73, false, RESET)).toBe(true);
    });
    it("hides a saved 0% that rolled over (no reset left) but keeps a saved nonzero reading", () => {
        expect(usageBarVisible(0, true, undefined)).toBe(false);
        expect(usageBarVisible(42, true, undefined)).toBe(true);
    });
    it("shows a saved 0% that still names its reset: the usage endpoint's reading of an unused window", () => {
        expect(usageBarVisible(0, true, RESET)).toBe(true);
    });
});

describe("meterTitle", () => {
    // local time, so the clock reads the same in any timezone: Mon 2026-10-12 10:00
    const NOW = new Date(2026, 9, 12, 10, 0).getTime();
    it("spells out the window, its use, its tokens and the time it resets", () => {
        expect(meterTitle("5-hour window", 74.4, 175_700_000, NOW / 1000 + 4.5 * 3600, NOW)).toBe(
            "5-hour window · 74% · 175.7M tok · resets at 14:30"
        );
    });
    it("leaves out tokens and reset when unknown", () => {
        expect(meterTitle("Weekly", 38, undefined, undefined, NOW)).toBe("Weekly · 38%");
    });
});

describe("meterTip", () => {
    const NOW = new Date(2026, 9, 12, 10, 0).getTime();
    it("puts the window in one column and its use, toned by level, in the other", () => {
        expect(meterTip("5-hour window", 74.4, "warn", 175_700_000, NOW / 1000 + 4.5 * 3600, NOW)).toBe(
            "5-hour window\t{warn:74%} · 175.7M tok · resets at 14:30"
        );
        expect(meterTip("Weekly", 38, "ok", undefined, undefined, NOW)).toBe("Weekly\t{ok:38%}");
    });
});

describe("meterDetail", () => {
    const NOW = new Date(2026, 9, 12, 10, 0).getTime();
    it("counts down to a reset within the day, and names the clock of a later one", () => {
        expect(meterDetail(2_100_000, NOW / 1000 + 101 * 60, NOW)).toBe("2.1M tok · resets in 1h41");
        expect(meterDetail(1_181_000_000, NOW / 1000 + 47 * 3600, NOW)).toBe("1.18B tok · resets Wed 09:00");
    });
    it("is empty with neither", () => {
        expect(meterDetail(undefined, undefined, NOW)).toBe("");
    });
});

describe("formatResetClock", () => {
    const NOW = new Date(2026, 9, 12, 22, 0).getTime(); // Mon 22:00
    const at = (d: Date) => d.getTime() / 1000;
    it("is the time alone when it resets today", () => {
        expect(formatResetClock(at(new Date(2026, 9, 12, 23, 5)), NOW)).toBe("at 23:05");
    });
    it("names the weekday when it resets on another day this week", () => {
        expect(formatResetClock(at(new Date(2026, 9, 13, 2, 0)), NOW)).toBe("Tue 02:00");
        expect(formatResetClock(at(new Date(2026, 9, 17, 9, 30)), NOW)).toBe("Sat 09:30");
    });
    it("names the date a week or more out", () => {
        expect(formatResetClock(at(new Date(2026, 9, 19, 9, 0)), NOW)).toBe("Oct 19 09:00");
    });
});

describe("windowElapsed", () => {
    const NOW = 1_700_000_000_000;
    const FIVE_H = 5 * 60 * 60 * 1000;
    it("is the share of the window already passed", () => {
        // 3h left of 5h: 2h passed
        expect(windowElapsed(NOW / 1000 + 3 * 3600, FIVE_H, NOW)).toBeCloseTo(0.4);
    });
    it("is unknown without a reset", () => {
        expect(windowElapsed(undefined, FIVE_H, NOW)).toBeUndefined();
    });
    it("stays inside 0..1 when the reset is past or further out than the window", () => {
        expect(windowElapsed(NOW / 1000 - 60, FIVE_H, NOW)).toBe(1);
        expect(windowElapsed(NOW / 1000 + 6 * 3600, FIVE_H, NOW)).toBe(0);
    });
});

describe("formatResetShort", () => {
    const NOW = 1_700_000_000_000;
    const at = (mins: number) => NOW / 1000 + mins * 60;
    it("drops the space and the trailing m", () => {
        expect(formatResetShort(at(115), NOW)).toBe("1h55");
        expect(formatResetShort(at(180), NOW)).toBe("3h");
        expect(formatResetShort(at(42), NOW)).toBe("42m");
        expect(formatResetShort(at(76 * 60), NOW)).toBe("3d4h");
        expect(formatResetShort(at(72 * 60), NOW)).toBe("3d");
    });
    it("says now once the reset has passed", () => {
        expect(formatResetShort(at(-1), NOW)).toBe("now");
    });
});
