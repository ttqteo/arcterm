// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { buildLaunchMeta, splitCommandLine } from "./launch";
import {
    applyLaunchEffort,
    applyLaunchModel,
    effortChoices,
    launchCommand,
    launchEffort,
    launchEffortOf,
    launchLabel,
    launchModelOf,
    modelRows,
    moreModelRows,
    nextLaunchModel,
    ownEffort,
    type LaunchBasis,
    type LaunchModel,
} from "./launchermodel";
import type { ClaudeSettings } from "./launcherstore";

const NONE: ClaudeSettings = { model: "", effortLevel: "", modelEfforts: {} };
// settings like the person's: Opus 5.6 as the model, a top-level xhigh, and a saved level for two models
const MINE: ClaudeSettings = {
    model: "claude-opus-5-6",
    effortLevel: "xhigh",
    modelEfforts: { "claude-opus-5-6": "high", "claude-sonnet-5-6": "xhigh" },
};
const NEW: LaunchBasis = { settings: MINE };
const withSettings = (s: Partial<ClaudeSettings>): LaunchBasis => ({ settings: { ...NONE, ...s } });

describe("launchLabel", () => {
    it("with no pick names the model settings.json gives and the effort saved for it", () => {
        expect(launchLabel("default", "default", NEW)).toEqual({ model: "Opus 5.6", effort: "High" });
    });
    it("names a picked model with its own effort", () => {
        expect(launchLabel("claude-sonnet-5-6", "default", NEW)).toEqual({ model: "Sonnet 5.6", effort: "Extra high" });
    });
    it("takes a current model's effort from its saved level, else its own default, never the top-level key", () => {
        expect(launchLabel("claude-fable-5-2", "default", NEW).effort).toBe("Medium");
        expect(launchLabel("claude-haiku-5-5", "default", NEW).effort).toBe("Medium");
    });
    it("takes an older model's effort from the top-level key when it has no saved level", () => {
        expect(launchLabel("claude-opus-5", "default", NEW)).toEqual({ model: "Opus 5", effort: "Extra high" });
    });
    it("prefers a saved level to the top-level key for an older model", () => {
        const b = withSettings({ effortLevel: "xhigh", modelEfforts: { "claude-opus-5": "low" } });
        expect(launchLabel("claude-opus-5", "default", b).effort).toBe("Low");
    });
    it("falls back to the older model's own default with no saved level and no top-level key", () => {
        expect(launchLabel("claude-opus-4-8", "default", withSettings({})).effort).toBe("High");
        expect(launchLabel("claude-opus-4-7", "default", withSettings({})).effort).toBe("Extra high");
    });
    it("keeps a picked level through a model change", () => {
        expect(launchLabel("claude-opus-5-6", "high", NEW).effort).toBe("High");
        expect(launchLabel("claude-fable-5-2", "high", NEW).effort).toBe("High");
        expect(launchLabel("claude-sonnet-5-6", "high", NEW).effort).toBe("High");
    });
    it("shows the highest level below a picked one that the model takes, and the pick again on another model", () => {
        expect(launchLabel("claude-opus-4-6", "xhigh", NEW).effort).toBe("High");
        expect(launchLabel("claude-sonnet-4-6", "xhigh", NEW).effort).toBe("High");
        expect(launchLabel("claude-opus-5-6", "xhigh", NEW).effort).toBe("Extra high");
    });
    it("lowers a saved or top-level Extra high the same way", () => {
        const saved = withSettings({ model: "claude-opus-4-6", modelEfforts: { "claude-opus-4-6": "xhigh" } });
        expect(launchLabel("default", "default", saved).effort).toBe("High");
        const top = withSettings({ model: "claude-sonnet-4-6", effortLevel: "xhigh" });
        expect(launchLabel("default", "default", top).effort).toBe("High");
    });
    it("shows no effort for Haiku 4.5, whatever is picked", () => {
        expect(launchLabel("claude-haiku-4-5", "default", NEW)).toEqual({ model: "Haiku 4.5", effort: "" });
        expect(launchLabel("claude-haiku-4-5", "high", NEW).effort).toBe("");
    });
    it("shows a model with no known default only its saved level", () => {
        expect(launchLabel("claude-mythos-5-2", "default", NEW).effort).toBe("");
        const saved = withSettings({ modelEfforts: { "claude-mythos-5-2": "high" } });
        expect(launchLabel("claude-mythos-5-2", "default", saved).effort).toBe("High");
    });
    it("names a model outside every list as written", () => {
        expect(launchLabel("default", "default", withSettings({ model: "my-proxy-model" }))).toEqual({
            model: "my-proxy-model",
            effort: "",
        });
    });
    it("with no model at all says Claude Code decides, with no effort until one is picked", () => {
        expect(launchLabel("default", "default", withSettings({ effortLevel: "high" }))).toEqual({
            model: "Claude Code decides",
            effort: "",
        });
        expect(launchLabel("default", "high", withSettings({}))).toEqual({
            model: "Claude Code decides",
            effort: "High",
        });
    });
    it("on a resume with no pick names the session's model and that model's effort", () => {
        expect(launchLabel("default", "default", { settings: MINE, session: "claude-sonnet-5-6" })).toEqual({
            model: "Sonnet 5.6",
            effort: "Extra high",
        });
    });
    it("on a resume whose session names no model shows what a new launch would", () => {
        expect(launchLabel("default", "default", { settings: MINE, session: "" })).toEqual({
            model: "Opus 5.6",
            effort: "High",
        });
    });
    it("never says Default", () => {
        const labels = [
            launchLabel("default", "default", NEW),
            launchLabel("default", "default", withSettings({})),
            launchLabel("claude-opus-4-8", "default", NEW),
        ];
        for (const l of labels) {
            expect(`${l.model} ${l.effort}`).not.toMatch(/default/i);
        }
    });
});

describe("model ids in settings and sessions", () => {
    it("finds an alias, a [1m] id and a dated id in model, in modelSettings and in session", () => {
        expect(launchLabel("default", "default", withSettings({ model: "opus" })).model).toBe("Opus 5.6");
        expect(launchLabel("default", "default", withSettings({ model: "claude-opus-5-6[1m]" })).model).toBe(
            "Opus 5.6"
        );
        expect(launchLabel("default", "default", { settings: MINE, session: "claude-haiku-4-5-20251001" }).model).toBe(
            "Haiku 4.5"
        );
        for (const key of ["opus", "claude-opus-5-6[1m]", "Opus 5.6"]) {
            const b = withSettings({ model: "claude-opus-5-6", modelEfforts: { [key]: "low" } });
            expect(launchLabel("default", "default", b).effort).toBe("Low");
        }
        const dated = withSettings({ model: "claude-haiku-4-5", modelEfforts: { "claude-haiku-4-5-20251001": "low" } });
        expect(ownEffort("default", dated)).toBeNull();
        const datedOpus = withSettings({
            model: "claude-opus-5-6-20260301",
            modelEfforts: { "claude-opus-5-6": "low" },
        });
        expect(launchLabel("default", "default", datedOpus)).toEqual({ model: "Opus 5.6", effort: "Low" });
    });
    it("with two keys for one model in modelSettings, the exact id wins", () => {
        const b = withSettings({
            model: "claude-opus-5-6",
            modelEfforts: { opus: "low", "claude-opus-5-6[1m]": "medium", "claude-opus-5-6": "max" },
        });
        expect(ownEffort("default", b)).toBe("max");
        const reversed = withSettings({
            model: "claude-opus-5-6",
            modelEfforts: { "claude-opus-5-6": "max", opus: "low" },
        });
        expect(ownEffort("default", reversed)).toBe("max");
    });
    it("reads a key outside every list only as written", () => {
        const b = withSettings({ model: "my-proxy-model", modelEfforts: { "my-proxy-model": "high", other: "low" } });
        expect(ownEffort("default", b)).toBe("high");
    });
});

describe("ownEffort", () => {
    it("is null for no model, and for a model that takes no levels", () => {
        expect(ownEffort("default", withSettings({ effortLevel: "high" }))).toBeNull();
        expect(ownEffort("claude-haiku-4-5", NEW)).toBeNull();
    });
    it("is the picked model's level, else the basis model's", () => {
        expect(ownEffort("default", NEW)).toBe("high");
        expect(ownEffort("claude-sonnet-5-6", NEW)).toBe("xhigh");
        expect(ownEffort("claude-fable-5-2", NEW)).toBe("medium");
    });
    it("on a resume is the session model's level", () => {
        expect(ownEffort("default", { settings: MINE, session: "claude-fable-5-2" })).toBe("medium");
    });
});

describe("launchEffort", () => {
    it("is the pick, else the model's own level", () => {
        expect(launchEffort("low", "default", NEW)).toBe("low");
        expect(launchEffort("default", "default", NEW)).toBe("high");
    });
    it("lowers a pick to what the model takes, and is null for a model that takes none", () => {
        expect(launchEffort("xhigh", "claude-opus-4-6", NEW)).toBe("high");
        expect(launchEffort("max", "claude-opus-4-6", NEW)).toBe("max");
        expect(launchEffort("high", "claude-haiku-4-5", NEW)).toBeNull();
    });
    it("takes a pick as it is when the model is not known", () => {
        expect(launchEffort("xhigh", "default", withSettings({}))).toBe("xhigh");
        expect(launchEffort("xhigh", "default", withSettings({ model: "my-proxy-model" }))).toBe("xhigh");
        expect(launchEffort("default", "default", withSettings({}))).toBeNull();
    });
});

describe("modelRows", () => {
    it("lists the four models with the digits 1 to 4, and checks the one settings.json names", () => {
        const rows = modelRows("default", NEW);
        expect(rows.map((r) => [r.id, r.label, r.digit, r.note, r.on])).toEqual([
            ["claude-fable-5-2", "Fable 5.2", 1, "", false],
            ["claude-opus-5-6", "Opus 5.6", 2, "settings.json", true],
            ["claude-sonnet-5-6", "Sonnet 5.6", 3, "", false],
            ["claude-haiku-5-5", "Haiku 5.5", 4, "", false],
        ]);
    });
    it("finds the model settings.json names through an alias", () => {
        const rows = modelRows("default", withSettings({ model: "sonnet" }));
        expect(rows.find((r) => r.on)?.id).toBe("claude-sonnet-5-6");
        expect(rows.find((r) => r.on)?.note).toBe("settings.json");
        expect(rows).toHaveLength(4);
    });
    it("checks the pick instead, which keeps the note on settings.json's model", () => {
        const rows = modelRows("claude-sonnet-5-6", NEW);
        expect(rows.filter((r) => r.on).map((r) => r.id)).toEqual(["claude-sonnet-5-6"]);
        expect(rows.find((r) => r.id === "claude-opus-5-6")?.note).toBe("settings.json");
    });
    it("gives a model outside the four a first row of its own, with no digit", () => {
        const rows = modelRows("default", withSettings({ model: "claude-opus-4-8" }));
        expect(rows).toHaveLength(5);
        expect(rows[0]).toEqual({ id: "claude-opus-4-8", label: "Opus 4.8", note: "settings.json", on: true });
        expect(rows.slice(1).some((r) => r.on)).toBe(false);
        expect(rows.slice(1).map((r) => r.digit)).toEqual([1, 2, 3, 4]);
    });
    it("names a model no list has by its id as written", () => {
        const rows = modelRows("default", withSettings({ model: " my-proxy-model " }));
        expect(rows[0]).toEqual({ id: "my-proxy-model", label: "my-proxy-model", note: "settings.json", on: true });
    });
    it("with no model at all gives a first row Claude Code decides, whose id is default", () => {
        const rows = modelRows("default", NONE_BASIS());
        expect(rows[0]).toEqual({ id: "default", label: "Claude Code decides", note: "", on: true });
        expect(rows).toHaveLength(5);
        expect(rows[0].digit).toBeUndefined();
        expect(modelRows("claude-opus-5-6", NONE_BASIS())[0].on).toBe(false);
    });
    it("holds no row or note with the word Default", () => {
        for (const b of [NEW, NONE_BASIS(), withSettings({ model: "claude-opus-4-8" })]) {
            for (const r of modelRows("default", b)) {
                expect(`${r.label} ${r.note}`).not.toMatch(/default/i);
            }
        }
    });
    it("on a resume checks the session's model, noted this session, and no row is noted settings.json", () => {
        const rows = modelRows("default", { settings: MINE, session: "claude-sonnet-5-6" });
        expect(rows.find((r) => r.on)).toMatchObject({ id: "claude-sonnet-5-6", note: "this session" });
        expect(rows.some((r) => r.note === "settings.json")).toBe(false);
    });
    it("on a resume gives a session model outside the four a row of its own, a dated id found", () => {
        const rows = modelRows("default", { settings: MINE, session: "claude-haiku-4-5-20251001" });
        expect(rows[0]).toEqual({ id: "claude-haiku-4-5", label: "Haiku 4.5", note: "this session", on: true });
        expect(rows.some((r) => r.note === "settings.json")).toBe(false);
    });
    it("on a resume whose session names no model shows what a new launch would", () => {
        const rows = modelRows("default", { settings: MINE, session: "" });
        expect(rows.find((r) => r.on)).toMatchObject({ id: "claude-opus-5-6", note: "settings.json" });
    });
});

// settings that name no model
function NONE_BASIS(): LaunchBasis {
    return { settings: NONE };
}

describe("moreModelRows", () => {
    it("lists the earlier models with no digit, and checks the pick", () => {
        const rows = moreModelRows("claude-opus-4-8", NEW);
        expect(rows.map((r) => r.label)).toEqual([
            "Fable 5.1",
            "Fable 5",
            "Opus 5.5",
            "Opus 5",
            "Opus 4.8",
            "Opus 4.7",
            "Opus 4.6",
            "Sonnet 5.5",
            "Sonnet 5",
            "Sonnet 4.6",
            "Haiku 4.5",
            "Mythos 5.2",
            "Mythos 5.1",
        ]);
        expect(rows.every((r) => r.digit === undefined)).toBe(true);
        expect(rows.filter((r) => r.on).map((r) => r.id)).toEqual(["claude-opus-4-8"]);
    });
    it("notes the one settings.json names, when it is among them", () => {
        const rows = moreModelRows("default", withSettings({ model: "claude-opus-4-8" }));
        expect(rows.find((r) => r.id === "claude-opus-4-8")).toMatchObject({ note: "settings.json", on: true });
    });
    it("checks nothing with no pick, when settings.json names one of the four", () => {
        expect(moreModelRows("default", NEW).some((r) => r.on)).toBe(false);
    });
});

describe("nextLaunchModel", () => {
    const walk = (start: LaunchModel, b: LaunchBasis, n: number) => {
        const seen: LaunchModel[] = [];
        let m = start;
        for (let i = 0; i < n; i++) {
            seen.push(m);
            m = nextLaunchModel(m, b);
        }
        return seen;
    };
    it("walks the rows of the menu from the checked one and wraps", () => {
        // the checked row is Opus 5.6, which settings.json names
        expect(walk("default", NEW, 5)).toEqual([
            "default",
            "claude-sonnet-5-6",
            "claude-haiku-5-5",
            "claude-fable-5-2",
            "claude-opus-5-6",
        ]);
    });
    it("with no model starts at Claude Code decides, and wraps back to it", () => {
        expect(walk("default", NONE_BASIS(), 6)).toEqual([
            "default",
            "claude-fable-5-2",
            "claude-opus-5-6",
            "claude-sonnet-5-6",
            "claude-haiku-5-5",
            "default",
        ]);
    });
    it("takes the row of its own first, then the four", () => {
        const b = withSettings({ model: "claude-opus-4-8" });
        expect(walk("default", b, 6)).toEqual([
            "default",
            "claude-fable-5-2",
            "claude-opus-5-6",
            "claude-sonnet-5-6",
            "claude-haiku-5-5",
            "claude-opus-4-8",
        ]);
    });
    it("goes from a More models pick to the first row", () => {
        expect(nextLaunchModel("claude-opus-4-8", NEW)).toBe("claude-fable-5-2");
        expect(nextLaunchModel("claude-opus-4-8", NONE_BASIS())).toBe("default");
    });
    it("with an empty settings.json walks from Claude Code decides, and back to it", () => {
        expect(nextLaunchModel("default", NONE_BASIS())).toBe("claude-fable-5-2");
        expect(nextLaunchModel("claude-haiku-5-5", NONE_BASIS())).toBe("default");
    });
});

describe("effortChoices", () => {
    it("lists the five levels, short, with the full name and the note in the title", () => {
        const rows = effortChoices("default", "default", NEW);
        expect(rows.map((r) => r.label)).toEqual(["Low", "Med", "High", "Extra", "Max"]);
        expect(rows.map((r) => r.level)).toEqual(["low", "medium", "high", "xhigh", "max"]);
        expect(rows[1].title).toContain("Medium");
        expect(rows[1].title).toContain("Balanced speed and depth");
        expect(rows[3].title).toContain("Extra high");
    });
    it("checks the level the launch runs at: the model's own, else the pick", () => {
        expect(
            effortChoices("default", "default", NEW)
                .filter((r) => r.on)
                .map((r) => r.level)
        ).toEqual(["high"]);
        expect(
            effortChoices("default", "low", NEW)
                .filter((r) => r.on)
                .map((r) => r.level)
        ).toEqual(["low"]);
        expect(
            effortChoices("claude-sonnet-5-6", "default", NEW)
                .filter((r) => r.on)
                .map((r) => r.level)
        ).toEqual(["xhigh"]);
    });
    it("leaves Extra out for Opus 4.6 and Sonnet 4.6, and checks High for a picked Extra high", () => {
        const rows = effortChoices("claude-opus-4-6", "xhigh", NEW);
        expect(rows.map((r) => r.level)).toEqual(["low", "medium", "high", "max"]);
        expect(rows.filter((r) => r.on).map((r) => r.level)).toEqual(["high"]);
    });
    it("is empty for a model that takes no levels", () => {
        expect(effortChoices("claude-haiku-4-5", "default", NEW)).toEqual([]);
    });
    it("checks nothing for a model with no known level, until one is picked", () => {
        expect(effortChoices("claude-mythos-5-2", "default", NEW).some((r) => r.on)).toBe(false);
        expect(effortChoices("default", "default", NONE_BASIS()).some((r) => r.on)).toBe(false);
        expect(
            effortChoices("default", "max", NONE_BASIS())
                .filter((r) => r.on)
                .map((r) => r.level)
        ).toEqual(["max"]);
    });
});

describe("launchCommand, a new launch", () => {
    it("adds nothing for no pick", () => {
        expect(launchCommand("claude --x", "default", "default", NEW)).toBe("claude --x");
        expect(launchCommand("  claude ", "default", "default", NEW)).toBe("claude");
    });
    it("adds no --model for the model settings.json names, an alias there included", () => {
        expect(launchCommand("claude", "claude-opus-5-6", "default", NEW)).toBe("claude");
        expect(launchCommand("claude", "claude-opus-5-6", "default", withSettings({ model: "opus" }))).toBe("claude");
        expect(
            launchCommand("claude", "claude-opus-5-6", "default", withSettings({ model: "claude-opus-5-6[1m]" }))
        ).toBe("claude");
    });
    it("adds --model for any other pick, and no --effort for that model's own level", () => {
        expect(launchCommand("claude", "claude-sonnet-5-6", "default", NEW)).toBe("claude --model claude-sonnet-5-6");
        expect(launchCommand("claude", "claude-fable-5-2", "default", NEW)).toBe("claude --model claude-fable-5-2");
        expect(launchCommand("claude", "claude-opus-4-8", "default", NEW)).toBe("claude --model claude-opus-4-8");
    });
    it("adds --model when settings.json names none", () => {
        expect(launchCommand("claude", "claude-opus-5-6", "default", NONE_BASIS())).toBe(
            "claude --model claude-opus-5-6"
        );
    });
    it("adds no --effort for a level equal to the model's own, and --effort for any other", () => {
        expect(launchCommand("claude", "default", "high", NEW)).toBe("claude");
        expect(launchCommand("claude", "default", "low", NEW)).toBe("claude --effort low");
        expect(launchCommand("claude", "claude-sonnet-5-6", "xhigh", NEW)).toBe("claude --model claude-sonnet-5-6");
        expect(launchCommand("claude", "claude-sonnet-5-6", "low", NEW)).toBe(
            "claude --model claude-sonnet-5-6 --effort low"
        );
    });
    it("keeps a picked level through a model change: it is a flag only when it differs from the new model's own", () => {
        expect(launchCommand("claude", "claude-fable-5-2", "high", NEW)).toBe(
            "claude --model claude-fable-5-2 --effort high"
        );
        expect(launchCommand("claude", "claude-fable-5-2", "medium", NEW)).toBe("claude --model claude-fable-5-2");
    });
    it("sends a lowered level, and none when the lowered level is the model's own", () => {
        // Opus 4.6 runs Extra high as High, which is also its own level
        expect(launchCommand("claude", "claude-opus-4-6", "xhigh", NEW)).toBe("claude --model claude-opus-4-6");
        expect(launchCommand("claude", "claude-opus-4-6", "low", NEW)).toBe(
            "claude --model claude-opus-4-6 --effort low"
        );
        const own = withSettings({ model: "claude-opus-4-6", modelEfforts: { "claude-opus-4-6": "low" } });
        expect(launchCommand("claude", "default", "xhigh", own)).toBe("claude --effort high");
    });
    it("never adds --effort for a model that takes no levels", () => {
        expect(launchCommand("claude", "claude-haiku-4-5", "high", NEW)).toBe("claude --model claude-haiku-4-5");
    });
    it("adds --effort when settings.json names no model, as picked", () => {
        expect(launchCommand("claude", "default", "high", NONE_BASIS())).toBe("claude --effort high");
    });
    it("lets a flag already in the command win", () => {
        expect(launchCommand("claude --model haiku", "claude-sonnet-5-6", "default", NEW)).toBe("claude --model haiku");
        expect(launchCommand("claude --effort low", "default", "max", NEW)).toBe("claude --effort low");
    });
    it("with a --model of its own in the command always adds a picked level, as picked", () => {
        expect(launchCommand("claude --model haiku", "default", "high", NEW)).toBe(
            "claude --model haiku --effort high"
        );
        expect(launchCommand("claude --model=haiku", "claude-sonnet-5-6", "xhigh", NEW)).toBe(
            "claude --model=haiku --effort xhigh"
        );
        expect(launchCommand("claude --model haiku", "default", "default", NEW)).toBe("claude --model haiku");
    });
});

describe("launchCommand, a resume", () => {
    const RESUMED: LaunchBasis = { settings: MINE, session: "claude-sonnet-5-6" };
    it("adds nothing for no pick", () => {
        expect(launchCommand("claude --resume abc", "default", "default", RESUMED)).toBe("claude --resume abc");
    });
    it("sends every model pick, the settings.json model and the session's own included", () => {
        expect(launchCommand("claude --resume abc", "claude-opus-5-6", "default", RESUMED)).toBe(
            "claude --resume abc --model claude-opus-5-6"
        );
        expect(launchCommand("claude --resume abc", "claude-sonnet-5-6", "default", RESUMED)).toBe(
            "claude --resume abc --model claude-sonnet-5-6"
        );
    });
    it("sends every level pick, the model's own included, in place of the command's", () => {
        expect(launchCommand("claude --resume abc", "default", "xhigh", RESUMED)).toBe(
            "claude --resume abc --effort xhigh"
        );
        expect(
            launchCommand("claude --resume abc --model haiku --effort low", "claude-opus-5-6", "high", RESUMED)
        ).toBe("claude --resume abc --model claude-opus-5-6 --effort high");
    });
    it("lowers a level to what the model takes, and sends none to a model that takes none", () => {
        const opus46: LaunchBasis = { settings: MINE, session: "claude-opus-4-6" };
        expect(launchCommand("claude --resume abc", "default", "xhigh", opus46)).toBe(
            "claude --resume abc --effort high"
        );
        expect(launchCommand("claude --resume abc", "claude-haiku-4-5", "high", RESUMED)).toBe(
            "claude --resume abc --model claude-haiku-4-5"
        );
    });
    it("a session that names no model resumes like a new launch for the words, but sends every pick", () => {
        const none: LaunchBasis = { settings: MINE, session: "" };
        expect(launchCommand("claude --resume abc", "claude-opus-5-6", "high", none)).toBe(
            "claude --resume abc --model claude-opus-5-6 --effort high"
        );
        expect(launchCommand("claude --resume abc", "default", "default", none)).toBe("claude --resume abc");
    });
});

describe("launchModelOf", () => {
    it("reads the pick a command's --model names back", () => {
        expect(launchModelOf("claude --model claude-opus-5-6")).toBe("claude-opus-5-6");
        expect(launchModelOf("claude --resume abc --model=claude-opus-4-8")).toBe("claude-opus-4-8");
        expect(launchModelOf(applyLaunchModel("claude", "claude-fable-5-2", "keep"))).toBe("claude-fable-5-2");
    });
    it("reads a family alias, as an earlier dialog held it, as that family's current model", () => {
        expect(launchModelOf("claude --model opus")).toBe("claude-opus-5-6");
        expect(launchModelOf("claude --model=haiku")).toBe("claude-haiku-5-5");
    });
    it("is Default with no --model, or one the menu does not offer", () => {
        expect(launchModelOf("claude")).toBe("default");
        expect(launchModelOf("claude --model gpt-5")).toBe("default");
        expect(launchModelOf("claude --model")).toBe("default");
    });
});

describe("launchEffortOf", () => {
    it("reads a command's --effort back, Default with none or an unknown level", () => {
        expect(launchEffortOf("claude --model opus --effort high")).toBe("high");
        expect(launchEffortOf("claude --effort=xhigh")).toBe("xhigh");
        expect(launchEffortOf("claude")).toBe("default");
        expect(launchEffortOf("claude --effort huge")).toBe("default");
    });
});

describe("applyLaunchEffort", () => {
    it("adds --effort <level> after the model, and nothing for Default", () => {
        const withModel = applyLaunchModel("claude", "claude-opus-5-6", "keep");
        expect(applyLaunchEffort(withModel, "high", "keep")).toBe("claude --model claude-opus-5-6 --effort high");
        expect(applyLaunchEffort("claude", "default", "keep")).toBe("claude");
    });
    it("keeps a typed --effort on a new launch and replaces a resumed session's own", () => {
        expect(applyLaunchEffort("claude --effort low", "max", "keep")).toBe("claude --effort low");
        expect(applyLaunchEffort("claude --resume abc --effort low", "max", "replace")).toBe(
            "claude --resume abc --effort max"
        );
    });
});

describe("applyLaunchModel", () => {
    it("adds no flag for Default", () => {
        expect(applyLaunchModel("claude", "default", "keep")).toBe("claude");
        expect(applyLaunchModel("claude --resume abc --model haiku", "default", "replace")).toBe(
            "claude --resume abc --model haiku"
        );
    });

    it("adds --model <alias>, which lands in agent:baseargs before the task", () => {
        const startupCommand = applyLaunchModel("claude --dangerously-skip-permissions", "opus", "keep");
        expect(startupCommand).toBe("claude --dangerously-skip-permissions --model opus");
        const meta = buildLaunchMeta({ runtime: "claude", startupCommand, task: "fix it", cwd: "/p" });
        expect(meta["agent:baseargs"]).toEqual(["--dangerously-skip-permissions", "--model", "opus"]);
        expect(meta["cmd:args"]).toEqual(["--dangerously-skip-permissions", "--model", "opus", "fix it"]);
    });

    it("keeps a --model the person typed and does not double it", () => {
        expect(applyLaunchModel("claude --model haiku", "opus", "keep")).toBe("claude --model haiku");
        expect(applyLaunchModel("claude --model=haiku", "opus", "keep")).toBe("claude --model=haiku");
    });

    it("replaces a resumed session's own --model", () => {
        expect(applyLaunchModel("claude --resume abc --model haiku", "sonnet", "replace")).toBe(
            "claude --resume abc --model sonnet"
        );
        expect(applyLaunchModel("claude --model=haiku --resume abc", "fable", "replace")).toBe(
            "claude --resume abc --model fable"
        );
    });

    it("appends to a resume that carries no --model", () => {
        expect(applyLaunchModel("claude --resume abc", "opus", "replace")).toBe("claude --resume abc --model opus");
    });

    it("keeps a quoted argument whole when it rebuilds the command", () => {
        const out = applyLaunchModel('claude --resume abc --add-dir "C:\\my dir" --model haiku', "opus", "replace");
        expect(splitCommandLine(out)).toEqual([
            "claude",
            "--resume",
            "abc",
            "--add-dir",
            "C:\\my dir",
            "--model",
            "opus",
        ]);
    });
});
