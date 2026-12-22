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
    MODEL_CHOICES,
    modelChipLabel,
    modelCommand,
    modelDefaultEffort,
    modelEffortLevels,
    modelReadsTopLevelEffort,
    MORE_MODEL_CHOICES,
    reportedEffort,
    ringDash,
} from "./chatfootermodel";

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
        expect(currentModelId("Opus 5.6")).toBe("claude-opus-5-6");
        expect(currentModelId("claude-sonnet-5-6")).toBe("claude-sonnet-5-6");
        expect(currentModelId("opus 4.8")).toBe("claude-opus-4-8");
        expect(currentModelId("claude-haiku-4-5")).toBe("claude-haiku-4-5");
    });
    it("never takes a version for a longer one", () => {
        expect(currentModelId("fable 5")).toBe("claude-fable-5");
        expect(currentModelId("opus 5")).toBe("claude-opus-5");
        expect(currentModelId("fable 5.2")).toBe("claude-fable-5-2");
    });
    it("reads a bare family as its newest, and is null for anything else", () => {
        expect(currentModelId("sonnet")).toBe("claude-sonnet-5-6");
        expect(currentModelId("opus")).toBe("claude-opus-5-6");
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
    it("finds a dated id, as a transcript writes it, through its undated model", () => {
        expect(currentModelId("claude-haiku-4-5-20251001")).toBe("claude-haiku-4-5");
        expect(currentModelId("claude-opus-5-5-20260301")).toBe("claude-opus-5-5");
        expect(currentModelId("claude-sonnet-5-5-20260301[1m]")).toBe("claude-sonnet-5-5");
        expect(modelChipLabel("claude-haiku-4-5-20251001")).toBe("Haiku 4.5");
        // a date is not a version: a model no list has stays unknown
        expect(currentModelId("claude-opus-3-20240229")).toBeNull();
    });
});

describe("modelEffortLevels", () => {
    const ALL = ["low", "medium", "high", "xhigh", "max"];
    it("is all five levels for a model that takes them", () => {
        for (const id of [
            "claude-fable-5-2",
            "claude-opus-5-5",
            "claude-sonnet-5-5",
            "claude-haiku-5-5",
            "claude-opus-4-7",
        ]) {
            expect(modelEffortLevels(id)).toEqual(ALL);
        }
    });
    it("leaves Extra high out for Opus 4.6 and Sonnet 4.6", () => {
        expect(modelEffortLevels("claude-opus-4-6")).toEqual(["low", "medium", "high", "max"]);
        expect(modelEffortLevels("claude-sonnet-4-6")).toEqual(["low", "medium", "high", "max"]);
    });
    it("is empty for Haiku 4.5, which takes none", () => {
        expect(modelEffortLevels("claude-haiku-4-5")).toEqual([]);
    });
    it("is null for a model the table does not know", () => {
        expect(modelEffortLevels("my-proxy-model")).toBeNull();
        expect(modelEffortLevels("")).toBeNull();
    });
    it("reads an alias or a dated id as its model", () => {
        expect(modelEffortLevels("opus")).toEqual(ALL);
        expect(modelEffortLevels("claude-haiku-4-5-20251001")).toEqual([]);
        expect(modelEffortLevels("claude-sonnet-4-6[1m]")).toEqual(["low", "medium", "high", "max"]);
    });
    it("knows every model the menu offers", () => {
        for (const c of [...MODEL_CHOICES, ...MORE_MODEL_CHOICES]) {
            expect(modelEffortLevels(c.id)).not.toBeNull();
        }
    });
});

describe("modelDefaultEffort", () => {
    it("is medium for the four current models", () => {
        for (const c of MODEL_CHOICES) {
            expect(modelDefaultEffort(c.id)).toBe("medium");
        }
    });
    it("is extra high for Opus 4.7 and high for the other models that take levels", () => {
        expect(modelDefaultEffort("claude-opus-4-7")).toBe("xhigh");
        for (const id of [
            "claude-fable-5-1",
            "claude-fable-5",
            "claude-opus-5",
            "claude-opus-4-8",
            "claude-opus-4-6",
            "claude-sonnet-5",
            "claude-sonnet-4-6",
        ]) {
            expect(modelDefaultEffort(id)).toBe("high");
        }
    });
    it("is null for Haiku 4.5, Mythos and a model the table does not know", () => {
        expect(modelDefaultEffort("claude-haiku-4-5")).toBeNull();
        expect(modelDefaultEffort("claude-mythos-5-2")).toBeNull();
        expect(modelDefaultEffort("claude-mythos-5-1")).toBeNull();
        expect(modelDefaultEffort("my-proxy-model")).toBeNull();
    });
    it("reads an alias as its model", () => {
        expect(modelDefaultEffort("sonnet")).toBe("medium");
    });
});

describe("modelReadsTopLevelEffort", () => {
    it("is false for the four current models, which Claude Code ignores the file's top-level effort for", () => {
        for (const c of MODEL_CHOICES) {
            expect(modelReadsTopLevelEffort(c.id)).toBe(false);
        }
    });
    it("is true for an older model", () => {
        for (const id of ["claude-opus-5", "claude-fable-5-1", "claude-opus-4-7", "claude-sonnet-4-6"]) {
            expect(modelReadsTopLevelEffort(id)).toBe(true);
        }
    });
    it("is false for Mythos and a model the table does not know", () => {
        expect(modelReadsTopLevelEffort("claude-mythos-5-2")).toBe(false);
        expect(modelReadsTopLevelEffort("my-proxy-model")).toBe(false);
    });
});

describe("effort choices", () => {
    it("lists Claude Code's five levels in order", () => {
        expect(EFFORT_CHOICES.map((c) => c.level)).toEqual(["low", "medium", "high", "xhigh", "max"]);
        expect(effortChoice("xhigh").glyph).toBe("◉");
        // the footer chip shows the short word, the menus the full one
        expect(effortChoice("xhigh").short).toBe("xHigh");
        expect(effortChoice("xhigh").label).toBe("Extra high");
    });
    it("types /effort with the level", () => {
        expect(effortCommand("high")).toBe("/effort high");
        expect(effortCommand("auto")).toBe("/effort auto");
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
