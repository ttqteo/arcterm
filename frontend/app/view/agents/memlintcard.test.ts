// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { cardState, FOLD_LINES, foldLines, memlintTitle, SENT_LABEL, snoozeLabel, snoozeUntil } from "./memlintcard";

const NOW = new Date(2026, 11, 2, 14, 5).getTime(); // Dec 2 2026, 14:05 local
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe("cardState", () => {
    const base = { actionable: true, sentKey: null as string | null, itemKey: "marker:0", snoozed: false };

    it("is full for the newest notice of a live agent that nothing has been pressed on", () => {
        expect(cardState(base)).toBe("full");
    });

    it("is readonly where the card cannot act: an older notice, an exited or sleeping agent, a transcript with no agent", () => {
        expect(cardState({ ...base, actionable: false })).toBe("readonly");
    });

    it("is sent once Fix was pressed on this very notice", () => {
        expect(cardState({ ...base, sentKey: "marker:0" })).toBe("sent");
    });

    it("is not sent for a Fix pressed on another notice (a reload or resume appended a newer one)", () => {
        expect(cardState({ ...base, sentKey: "marker:3" })).toBe("full");
        expect(cardState({ ...base, sentKey: "marker:3", actionable: false })).toBe("readonly");
    });

    it("is snoozed when a live record holds the card, whether or not the card can act", () => {
        expect(cardState({ ...base, snoozed: true })).toBe("snoozed");
        expect(cardState({ ...base, snoozed: true, actionable: false })).toBe("snoozed");
    });

    it("lets a snooze win over a Fix, and a Fix over the full card", () => {
        expect(cardState({ ...base, snoozed: true, sentKey: "marker:0" })).toBe("snoozed");
        expect(cardState({ ...base, actionable: false, sentKey: "marker:0" })).toBe("sent");
    });
});

describe("foldLines", () => {
    const list = (n: number) => Array.from({ length: n }, (_, i) => `problem ${i + 1}`);

    it("shows every problem up to the fold, with nothing to toggle", () => {
        const f = foldLines(list(FOLD_LINES), false);
        expect(f.visible).toEqual(list(FOLD_LINES));
        expect(f.hidden).toBe(0);
        expect(f.toggle).toBeNull();
    });

    it("cuts a longer list to the first 5 and says how many it hides", () => {
        const f = foldLines(list(7), false);
        expect(f.visible).toEqual(list(5));
        expect(f.hidden).toBe(2);
        expect(f.toggle).toBe("Show 2 more");
    });

    it("shows all of it once open, with a toggle that folds it again", () => {
        const f = foldLines(list(7), true);
        expect(f.visible).toEqual(list(7));
        expect(f.hidden).toBe(2);
        expect(f.toggle).toBe("Show less");
    });

    it("has no toggle for a list that fits, open or not", () => {
        expect(foldLines(list(3), true).toggle).toBeNull();
        expect(foldLines([], false).visible).toEqual([]);
    });
});

describe("memlintTitle", () => {
    it("counts the issues, one in the singular", () => {
        expect(memlintTitle(7)).toBe("Memory lint · 7 issues");
        expect(memlintTitle(2)).toBe("Memory lint · 2 issues");
        expect(memlintTitle(1)).toBe("Memory lint · 1 issue");
    });
});

describe("snoozeUntil", () => {
    it("is a day or a week from now, or null for Don't remind again", () => {
        expect(snoozeUntil("day", NOW)).toBe(NOW + DAY);
        expect(snoozeUntil("week", NOW)).toBe(NOW + 7 * DAY);
        expect(snoozeUntil("forever", NOW)).toBeNull();
    });
});

describe("snoozeLabel", () => {
    it("names the day and the hour a week-long snooze lapses on", () => {
        expect(snoozeLabel(NOW + 7 * DAY, NOW)).toBe("Snoozed until Dec 9, 14:05");
    });

    it("says tomorrow for a day-long snooze", () => {
        expect(snoozeLabel(NOW + DAY, NOW)).toBe("Snoozed until tomorrow, 14:05");
    });

    it("gives only the hour for a snooze that lapses today", () => {
        expect(snoozeLabel(new Date(2026, 11, 2, 18, 30).getTime(), NOW)).toBe("Snoozed until 18:30");
    });

    it("pads minutes and names the year when it is not this one", () => {
        expect(snoozeLabel(new Date(2027, 0, 3, 9, 7).getTime(), NOW)).toBe("Snoozed until Jan 3, 2027, 09:07");
    });

    it("reads a forever snooze, null or absent, as Silenced for good", () => {
        expect(snoozeLabel(null, NOW)).toBe("Silenced for good");
        expect(snoozeLabel(undefined, NOW)).toBe("Silenced for good");
    });
});

it("words the sent row", () => {
    expect(SENT_LABEL).toBe("Sent to Claude");
});
