// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { formatSidecarCensus } from "./sidecarcensus";
import type { SidecarSnapshot } from "./sidecartypes";

describe("formatSidecarCensus", () => {
    it("says so when no snapshot has arrived", () => {
        expect(formatSidecarCensus(10, 120, 0, 0, null)).toBe(
            "[census sidecar] at 10m: dom 120 nodes, 0 snapshots heard, last 0.0 KB"
        );
    });

    it("counts what the last snapshot carries, resources included", () => {
        const snap = {
            now: 0,
            counts: { asking: 0, working: 1, idle: 0 },
            tiles: [{}, {}] as SidecarSnapshot["tiles"],
            needs: [{}] as SidecarSnapshot["needs"],
            resources: { state: "ready", rows: [{}], others: [{}, {}], history: [{}, {}, {}] },
        } as SidecarSnapshot;
        expect(formatSidecarCensus(20, 300, 41, 2048, snap)).toBe(
            "[census sidecar] at 20m: dom 300 nodes, 41 snapshots heard, last 2.0 KB, tiles 2 needs 1 runs 0 resources rows 1 others 2 history 3"
        );
    });
});
