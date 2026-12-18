// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { machineMeters, meterLevel, quotaMeters } from "./railmetersmodel";
import type { WorkerCapacity } from "./workercapacity";

const GIB = 1024 ** 3;

function cap(over: Partial<WorkerCapacity>): WorkerCapacity {
    return {
        totalbytes: 16 * GIB,
        availablebytes: 6.2 * GIB,
        perworkerbytes: 0,
        heavybytes: 0,
        measured: true,
        liveworkers: 0,
        reservebytes: 0,
        moreworkers: 0,
        ...over,
    };
}

describe("meterLevel", () => {
    it("is grey below 80, amber from 80, red from 95", () => {
        expect(meterLevel(79)).toBe("ok");
        expect(meterLevel(80)).toBe("warn");
        expect(meterLevel(94)).toBe("warn");
        expect(meterLevel(95)).toBe("hot");
    });
});

describe("machineMeters", () => {
    it("reads CPU and the RAM in use, with the GB in the tip", () => {
        const [cpu, ram] = machineMeters(cap({ cpupct: 33.6 }));
        expect(cpu).toEqual({ key: "cpu", label: "CPU", pct: 34, level: "ok", tip: "CPU 34%" });
        expect(ram).toEqual({ key: "ram", label: "RAM", pct: 61, level: "ok", tip: "RAM 61% · 9.8 of 16 GB" });
    });

    it("leaves CPU out before wavesrv's first CPU reading, and both out without a reading", () => {
        expect(machineMeters(cap({})).map((m) => m.key)).toEqual(["ram"]);
        expect(machineMeters(null)).toEqual([]);
    });

    it("colours a nearly full machine", () => {
        const [cpu, ram] = machineMeters(cap({ cpupct: 97, availablebytes: 2 * GIB }));
        expect(cpu.level).toBe("hot");
        expect(ram.level).toBe("warn"); // 87.5% in use
    });
});

describe("quotaMeters", () => {
    // Fri 2026-12-18 12:00 local; the week resets Sun 20:00, the 5-hour window at 14:30 today
    const now = new Date(2026, 11, 18, 12, 0).getTime();
    const weekReset = new Date(2026, 11, 20, 20, 0).getTime() / 1000;
    const fiveReset = new Date(2026, 11, 18, 14, 30).getTime() / 1000;

    it("reads the 5-hour and weekly windows as 5h and 7d, with the reset in the tip", () => {
        const meters = quotaMeters(
            { provider: "claude", fivehour: { pct: 9, reset: fiveReset }, week: { pct: 98, reset: weekReset } },
            now
        );
        expect(meters).toEqual([
            { key: "5h", label: "5h", pct: 9, level: "ok", tip: "5-hour 9% · resets at 14:30" },
            { key: "7d", label: "7d", pct: 98, level: "hot", tip: "Weekly 98% · resets Sun 20:00" },
        ]);
    });

    it("draws only the windows with a reading, and says a saved one is the last reading", () => {
        const meters = quotaMeters(
            { provider: "claude", fivehour: {}, week: { pct: 40, reset: weekReset }, stale: { capturedAt: now } },
            now
        );
        expect(meters.map((m) => m.tip)).toEqual(["Weekly 40% · resets Sun 20:00 · last reading"]);
        expect(quotaMeters(undefined, now)).toEqual([]);
    });
});
