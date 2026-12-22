// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentEntry } from "./agentsviewmodel";
import { pickOf, standingPicks } from "./chatpicks";

const printed = (name: string, output: string, error = "") => ({ name, shell: { output, error } });
const cmd = (name: string, output: string): AgentEntry => ({ kind: "command", ...printed(name, output) });
const opus = cmd("/model", "Set model to `Opus 5.6` and saved as your default for new sessions");
const high = cmd("/effort", "Set effort level to high (saved as your default for new sessions): Comprehensive");
const you: AgentEntry = { kind: "user", text: "go" };
const reply: AgentEntry = { kind: "message", text: "done" };

describe("pickOf", () => {
    it("reads the model and the effort Claude Code says it set", () => {
        expect(pickOf(opus as never)).toEqual({ kind: "model", value: "Opus 5.6" });
        expect(pickOf(printed("/model", "Set model to Opus 5.5"))).toEqual({ kind: "model", value: "Opus 5.5" });
        expect(pickOf(high as never)).toEqual({ kind: "effort", value: "high" });
        expect(pickOf(printed("/effort", "Set effort level to max (this session only): Most"))?.value).toBe("max");
        expect(pickOf(printed("/effort", "Effort level set to auto"))?.value).toBe("auto");
    });
    it("is null for a failure, a warning under the line, no output yet, and another command", () => {
        expect(pickOf(printed("/model", "Model 'opsu' not found"))).toBeNull();
        expect(pickOf(printed("/model", "Kept model as Opus 5.5"))).toBeNull();
        expect(pickOf(printed("/model", "Set model to Opus 5.6\nWarning: it bills to extra usage"))).toBeNull();
        expect(pickOf(printed("/model", "Set model to Opus 5.6", "failed"))).toBeNull();
        expect(pickOf({ name: "/model" })).toBeNull();
        expect(pickOf(printed("/goal", "Set model to Opus 5.6"))).toBeNull();
    });
});

describe("standingPicks", () => {
    it("holds each kind's newest pick until a reply follows it", () => {
        const sonnet = cmd("/model", "Set model to `Sonnet 5.6`");
        expect(standingPicks([reply, sonnet, high, opus], false)).toEqual({ model: "Opus 5.6", effort: "high" });
        expect(standingPicks([opus, you, reply], false)).toEqual({});
        expect(standingPicks(undefined, false)).toEqual({});
    });
    it("holds a pick through the first turn after it, and not through a later one", () => {
        expect(standingPicks([opus, you], true)).toEqual({ model: "Opus 5.6" });
        expect(standingPicks([opus, you, reply], true)).toEqual({ model: "Opus 5.6" });
        expect(standingPicks([opus, you, reply, you, reply], true)).toEqual({});
    });
});
