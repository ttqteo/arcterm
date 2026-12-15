// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { sentAgo } from "./chatsentago";

const now = new Date(2026, 11, 15, 18, 0).getTime();
const MIN = 60_000;

describe("sentAgo", () => {
    it("says just now under a minute, and for a record a little ahead of the clock", () => {
        expect(sentAgo(now - 59_000, now)).toBe("just now");
        expect(sentAgo(now + 5_000, now)).toBe("just now");
    });

    it("counts minutes, then hours, one without an s", () => {
        expect(sentAgo(now - MIN, now)).toBe("1 minute ago");
        expect(sentAgo(now - 3 * MIN, now)).toBe("3 minutes ago");
        expect(sentAgo(now - 60 * MIN, now)).toBe("1 hour ago");
        expect(sentAgo(now - 23 * 60 * MIN, now)).toBe("23 hours ago");
    });

    it("says yesterday for one day, then days up to a week", () => {
        expect(sentAgo(now - 24 * 60 * MIN, now)).toBe("yesterday");
        expect(sentAgo(now - 6 * 24 * 60 * MIN, now)).toBe("6 days ago");
    });

    it("gives a date past a week, with the year only when it is another year", () => {
        expect(sentAgo(new Date(2026, 11, 1, 9, 0).getTime(), now)).toBe("Dec 1");
        expect(sentAgo(new Date(2025, 10, 3, 9, 0).getTime(), now)).toBe("Nov 3, 2025");
    });
});
