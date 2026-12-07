// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { safeguardNote } from "./safeguardmark";

describe("safeguardNote", () => {
    it("names both models by their menu names and the local time of the switch", () => {
        const ts = new Date(2026, 11, 7, 5, 43, 42).getTime();
        expect(safeguardNote({ from: "claude-opus-5-5", to: "claude-opus-4-8", ts })).toBe(
            "Claude's safeguards flagged this session and moved it from Opus 5.5 to Opus 4.8 at 05:43. Every turn since runs on Opus 4.8."
        );
    });

    it("leaves out what the record did not say", () => {
        expect(safeguardNote({ from: "", to: "claude-opus-4-8", ts: 0 })).toBe(
            "Claude's safeguards flagged this session and moved it from its model to Opus 4.8. Every turn since runs on Opus 4.8."
        );
    });
});
