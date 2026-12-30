// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { dayMonth, dayMonthTime, readOnDay, readOnDayTime } from "./ledgertime";

// local time, as the app draws it
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const now = at(2026, 12, 30, 12);

describe("a time of this year", () => {
    it("is its day and month, with the time when asked", () => {
        expect(dayMonth(at(2026, 12, 26, 9, 33), now)).toBe("26/12");
        expect(dayMonthTime(at(2026, 12, 26, 9, 33), now)).toBe("26/12, 09:33");
        expect(dayMonthTime(at(2026, 1, 5), now)).toBe("05/01, 00:00");
    });
});

describe("a time of another year", () => {
    it("says the year", () => {
        expect(dayMonth(at(2025, 12, 26, 9, 33), now)).toBe("26/12/2025");
        expect(dayMonthTime(at(2027, 1, 5, 23, 5), now)).toBe("05/01/2027, 23:05");
    });
});

describe("a read_on string", () => {
    it("reads like a time", () => {
        expect(readOnDay("2026-12-26 09:33", now)).toBe("26/12");
        expect(readOnDayTime("2026-12-26 09:33", now)).toBe("26/12, 09:33");
        expect(readOnDay("2025-03-04", now)).toBe("04/03/2025");
        expect(readOnDayTime("2025-03-04 7:05", now)).toBe("04/03/2025, 07:05");
    });

    it("gets no time it does not have", () => {
        expect(readOnDayTime("2026-12-26", now)).toBe("26/12");
    });

    it("that is not a date is shown as written", () => {
        expect(readOnDay("last week", now)).toBe("last week");
        expect(readOnDayTime("", now)).toBe("");
    });
});
