// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    chipEffort,
    contextLabel,
    contextWarn,
    currentModelAlias,
    currentModelId,
    EFFORT_CHOICES,
    effortChoice,
    effortCommand,
    footerLeft,
    footerParts,
    MODE_CHOICES,
    modeChipShown,
    MODEL_CHOICES,
    modeLabel,
    modelChipLabel,
    modelCommand,
    modeStep,
    MORE_MODEL_CHOICES,
    reportedEffort,
    ringDash,
} from "./chatfootermodel";

describe("modeLabel", () => {
    it("names every mode the footer can read", () => {
        expect(modeLabel("default")).toBe("Default");
        expect(modeLabel("acceptEdits")).toBe("Accept edits");
        expect(modeLabel("plan")).toBe("Plan");
        expect(modeLabel("bypassPermissions")).toBe("Bypass permissions");
        expect(modeLabel("auto")).toBe("Auto");
    });
});

describe("modeChipShown", () => {
    it("draws the mode chip for every mode but Bypass permissions, and for no mode read", () => {
        expect(modeChipShown("default")).toBe(true);
        expect(modeChipShown("acceptEdits")).toBe(true);
        expect(modeChipShown("plan")).toBe(true);
        expect(modeChipShown("auto")).toBe(true);
        expect(modeChipShown("bypassPermissions")).toBe(false);
        expect(modeChipShown(null)).toBe(false);
        expect(modeChipShown(undefined)).toBe(false);
    });
});

describe("contextLabel", () => {
    it("rounds the percentage", () => {
        expect(contextLabel(42.6)).toBe("ctx 43%");
        expect(contextLabel(0)).toBe("ctx 0%");
    });
    it("is null when no usage is known", () => {
        expect(contextLabel(undefined)).toBeNull();
        expect(contextLabel(Number.NaN)).toBeNull();
    });
});

describe("contextWarn", () => {
    it("warns from 80%", () => {
        expect(contextWarn(80)).toBe(true);
        expect(contextWarn(95)).toBe(true);
        expect(contextWarn(79.4)).toBe(false);
        expect(contextWarn(undefined)).toBe(false);
    });
});

describe("footerParts", () => {
    it("keeps the parts that exist, in order", () => {
        expect(footerParts("opus 5.5", 42.6)).toEqual([
            { text: "opus 5.5", warn: false },
            { text: "ctx 43%", warn: false },
        ]);
        expect(footerParts(undefined, 42.6)).toEqual([{ text: "ctx 43%", warn: false }]);
        expect(footerParts("opus 5.5", undefined)).toEqual([{ text: "opus 5.5", warn: false }]);
        expect(footerParts("", undefined)).toEqual([]);
    });
    it("marks a full context", () => {
        expect(footerParts("opus 5.5", 85)[1]).toEqual({ text: "ctx 85%", warn: true });
    });
});

describe("footerLeft", () => {
    const awake = { quiet: false, compact: false };
    const total = {
        text: "1.6M tokens",
        title: "1,612,408 tokens processed this session, cache reads included",
    };

    it("is the branch and the total", () => {
        expect(footerLeft({ branch: "feat/chat-context-popover", total: 1_612_408, ...awake })).toEqual({
            branch: "feat/chat-context-popover",
            total,
        });
    });
    it("keeps the word tokens, and the exact count in the title", () => {
        const left = footerLeft({ branch: "main", total: 1_612_408, ...awake });
        expect(left?.total?.text).toBe("1.6M tokens");
        expect(left?.total?.title).toBe("1,612,408 tokens processed this session, cache reads included");
        expect(footerLeft({ branch: undefined, total: 48_200, ...awake })?.total?.text).toBe("48k tokens");
    });
    it("shows the default branch too", () => {
        expect(footerLeft({ branch: "main", total: 1_612_408, ...awake })).toEqual({ branch: "main", total });
    });
    it("with no branch known is the total alone", () => {
        for (const branch of [undefined, ""]) {
            const left = footerLeft({ branch, total: 1_612_408, ...awake });
            expect(left).toEqual({ total });
            expect(left).not.toHaveProperty("branch");
        }
    });
    it("with a total of 0 or none is the branch alone", () => {
        for (const n of [0, undefined, Number.NaN]) {
            const left = footerLeft({ branch: "main", total: n, ...awake });
            expect(left).toEqual({ branch: "main" });
            expect(left).not.toHaveProperty("total");
        }
    });
    it("with neither is null", () => {
        expect(footerLeft({ branch: undefined, total: undefined, ...awake })).toBeNull();
        expect(footerLeft({ branch: "", total: 0, ...awake })).toBeNull();
    });
    it("is null while the agent sleeps or dozes off", () => {
        expect(footerLeft({ branch: "main", total: 1_612_408, quiet: true, compact: false })).toBeNull();
    });
    it("is null in a compact footer (a bubble's window)", () => {
        expect(footerLeft({ branch: "main", total: 1_612_408, quiet: false, compact: true })).toBeNull();
    });
});

describe("model choices", () => {
    it("finds the current alias in the model name", () => {
        expect(currentModelAlias("Opus 5.5")).toBe("opus");
        expect(currentModelAlias("claude-sonnet-5-5")).toBe("sonnet");
        expect(currentModelAlias("Haiku 5.5")).toBe("haiku");
        expect(currentModelAlias("claude-fable-5-2")).toBe("fable");
        expect(currentModelAlias(undefined)).toBeNull();
        expect(currentModelAlias("gpt-6")).toBeNull();
    });
    it("lists the four families, newest first, each with a full model id", () => {
        expect(MODEL_CHOICES.map((c) => c.alias)).toEqual(["fable", "opus", "sonnet", "haiku"]);
        for (const c of MODEL_CHOICES) {
            expect(c.id.startsWith(`claude-${c.alias}-`)).toBe(true);
        }
    });
    it("types /model with the model id", () => {
        expect(modelCommand("claude-sonnet-5-5")).toBe("/model claude-sonnet-5-5");
    });
});

describe("currentModelId", () => {
    it("matches the exact model, in either list, from a label or an id", () => {
        expect(currentModelId("opus 5.5")).toBe("claude-opus-5-5");
        expect(currentModelId("Opus 5.5")).toBe("claude-opus-5-5");
        expect(currentModelId("claude-opus-5-5[1m]")).toBe("claude-opus-5-5");
        expect(currentModelId("opus 4.8")).toBe("claude-opus-4-8");
        expect(currentModelId("claude-haiku-4-5")).toBe("claude-haiku-4-5");
    });
    it("never takes a version for a longer one", () => {
        expect(currentModelId("fable 5")).toBe("claude-fable-5");
        expect(currentModelId("opus 5")).toBe("claude-opus-5");
        expect(currentModelId("fable 5.2")).toBe("claude-fable-5-2");
    });
    it("reads a bare family as its newest, and is null for anything else", () => {
        expect(currentModelId("sonnet")).toBe("claude-sonnet-5-5");
        expect(currentModelId("opus 3")).toBeNull();
        expect(currentModelId("gpt-6")).toBeNull();
        expect(currentModelId(undefined)).toBeNull();
        expect(currentModelId("")).toBeNull();
    });
    it("lists More models with ids none of the main list has", () => {
        const main = new Set(MODEL_CHOICES.map((c) => c.id));
        for (const c of MORE_MODEL_CHOICES) {
            expect(main.has(c.id)).toBe(false);
            expect(currentModelId(c.label)).toBe(c.id);
        }
    });
    it("names the chip by the menu's label, or the name as given", () => {
        expect(modelChipLabel("opus 5.5")).toBe("Opus 5.5");
        expect(modelChipLabel("opus 4.7")).toBe("Opus 4.7");
        expect(modelChipLabel("gpt-6")).toBe("gpt-6");
        expect(modelChipLabel(undefined)).toBe("Model");
    });
});

describe("effort choices", () => {
    it("lists Claude Code's five levels in order", () => {
        expect(EFFORT_CHOICES.map((c) => c.level)).toEqual(["low", "medium", "high", "xhigh", "max"]);
        expect(effortChoice("xhigh").glyph).toBe("◉");
    });
    it("types /effort with the level", () => {
        expect(effortCommand("high")).toBe("/effort high");
        expect(effortCommand("auto")).toBe("/effort auto");
    });
});

describe("modeStep", () => {
    it("stops when the screen shows the target", () => {
        expect(modeStep(["default", "acceptEdits"], "acceptEdits", 1, 2)).toBe("done");
    });
    it("presses again while the target is not reached", () => {
        expect(modeStep(["default"], "plan", 0, 1)).toBe("press");
        expect(modeStep(["default", "acceptEdits"], "plan", 1, 2)).toBe("press");
    });
    it("reads again without pressing while the screen still shows the mode before the press", () => {
        expect(modeStep(["default", "default"], "plan", 1, 2)).toBe("wait");
    });
    it("gives up when an earlier mode comes back before the target", () => {
        expect(modeStep(["default", "acceptEdits", "plan", "default"], "bypassPermissions", 3, 4)).toBe("give-up");
    });
    it("never presses blind: a read that finds no footer stops the loop", () => {
        expect(modeStep([null], "plan", 0, 1)).toBe("no-footer");
        expect(modeStep(["default", null], "plan", 1, 2)).toBe("no-footer");
        // before the caps and the repeat check, too
        expect(modeStep(["default", null], "plan", 6, 12)).toBe("no-footer");
        expect(modeStep([], "plan", 0, 0)).toBe("no-footer");
    });
    it("caps the presses", () => {
        expect(modeStep(["default", "acceptEdits"], "plan", 5, 6)).toBe("press");
        expect(modeStep(["default", "acceptEdits"], "plan", 6, 7)).toBe("give-up");
    });
    it("caps the reads when the screen never redraws", () => {
        expect(modeStep(["default", "default"], "plan", 1, 12)).toBe("give-up");
    });
    it("lists the four modes the menu offers, each with a line", () => {
        expect(MODE_CHOICES.map((m) => m.mode)).toEqual(["default", "acceptEdits", "plan", "auto"]);
        expect(MODE_CHOICES.every((m) => m.note !== "")).toBe(true);
    });
});

describe("ringDash", () => {
    it("is the share of the circle the percent fills", () => {
        expect(ringDash(0, 88)).toBe(0);
        expect(ringDash(50, 88)).toBe(44);
        expect(ringDash(120, 88)).toBe(88);
        expect(ringDash(undefined, 88)).toBeNull();
    });
});

describe("reportedEffort", () => {
    it("takes the five levels, in any case", () => {
        expect(reportedEffort("high")).toBe("high");
        expect(reportedEffort(" XHigh ")).toBe("xhigh");
    });

    it("is null for none or a level the chip cannot name", () => {
        expect(reportedEffort(undefined)).toBeNull();
        expect(reportedEffort("")).toBeNull();
        expect(reportedEffort("turbo")).toBeNull();
    });
});

describe("chipEffort", () => {
    it("names the screen's level first, else the reported one", () => {
        expect(chipEffort("low", "high")).toBe("low");
        expect(chipEffort(null, "high")).toBe("high");
        expect(chipEffort(null, null)).toBeNull();
    });
});
