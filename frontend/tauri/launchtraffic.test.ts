// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { trafficLine, wsLabel, type TrafficRecord } from "./launchtraffic";

describe("wsLabel", () => {
    const commandOf = (reqid: string) => (reqid === "r1" ? "getagenttranscript" : undefined);

    it("names an event, a call into the page and an answer by the command it answers", () => {
        expect(wsLabel({ command: "eventrecv", data: { event: "blockfile" } }, commandOf)).toBe("ev:blockfile");
        expect(wsLabel({ command: "routeannounce", reqid: "x" }, commandOf)).toBe("cmd:routeannounce");
        expect(wsLabel({ resid: "r1", data: {} }, commandOf)).toBe("resp:getagenttranscript");
        expect(wsLabel({ resid: "r9" }, commandOf)).toBe("resp:?");
        expect(wsLabel(null, commandOf)).toBe("?");
    });
});

describe("trafficLine", () => {
    const rec = (at: number, kind: "ws" | "service", label: string, bytes: number, ms: number): TrafficRecord => ({
        at,
        kind,
        label,
        bytes,
        ms,
    });

    it("sums each phase's messages and answers and names the costliest labels", () => {
        const records = [
            rec(100, "service", "object.GetObject", 0, 2),
            rec(150, "service", "object.GetObject", 0, 3),
            rec(1000, "ws", "ev:blockfile", 512 * 1024, 4),
            rec(1001, "ws", "ev:blockfile", 512 * 1024, 4),
            rec(1002, "ws", "resp:getagenttranscript", 1024 * 1024, 30),
            rec(2000, "ws", "ev:blockfile", 10, 1), // at the phase's end: the next phase's
        ];
        expect(
            trafficLine(records, [
                ["boot", 0, 500],
                ["raf-frame", 900, 2000],
            ])
        ).toBe(
            "launch traffic: boot (500 ms): ws 0 msgs 0.00 MB 0 ms, service 2 answers 5 ms (top object.GetObject 2x 5ms);" +
                " raf-frame (1100 ms): ws 3 msgs 2.00 MB 38 ms, service 0 answers 0 ms" +
                " (top resp:getagenttranscript 1x 30ms, ev:blockfile 2x 8ms)"
        );
    });

    it("writes an empty phase with no top", () => {
        expect(trafficLine([], [["commit-raf", 0, 10]])).toBe(
            "launch traffic: commit-raf (10 ms): ws 0 msgs 0.00 MB 0 ms, service 0 answers 0 ms"
        );
    });
});
