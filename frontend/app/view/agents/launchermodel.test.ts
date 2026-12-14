// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { buildLaunchMeta, splitCommandLine } from "./launch";
import {
    applyLaunchEffort,
    applyLaunchModel,
    defaultModelNote,
    LAUNCH_MODELS,
    launchEffortLabel,
    launchEffortOf,
    launchModelLabel,
    launchModelOf,
    nextLaunchModel,
    type LaunchModel,
} from "./launchermodel";

describe("nextLaunchModel", () => {
    it("cycles Default and the four current models, and wraps to Default", () => {
        const seen: LaunchModel[] = [];
        let m: LaunchModel = "default";
        for (let i = 0; i < LAUNCH_MODELS.length + 1; i++) {
            seen.push(m);
            m = nextLaunchModel(m);
        }
        expect(seen).toEqual([
            "default",
            "claude-fable-5-2",
            "claude-opus-5-5",
            "claude-sonnet-5-5",
            "claude-haiku-5-5",
            "default",
        ]);
    });
    it("goes from a More models pick back to Default", () => {
        expect(nextLaunchModel("claude-opus-4-8")).toBe("default");
    });
});

describe("launchModelLabel", () => {
    it("names each pick as the chat footer's menu does", () => {
        expect(LAUNCH_MODELS.map((m) => launchModelLabel(m))).toEqual([
            "Default",
            "Fable 5.2",
            "Opus 5.5",
            "Sonnet 5.5",
            "Haiku 5.5",
        ]);
        expect(launchModelLabel("claude-opus-4-8")).toBe("Opus 4.8");
    });
    it("names the model settings.json gives Default, and only Default", () => {
        expect(launchModelLabel("default", "claude-opus-5-5")).toBe("Default · Opus 5.5");
        expect(launchModelLabel("default", "sonnet")).toBe("Default · Sonnet 5.5");
        expect(launchModelLabel("default", "claude-opus-4-8")).toBe("Default · Opus 4.8");
        expect(launchModelLabel("default", "my-proxy-model")).toBe("Default · my-proxy-model");
        expect(launchModelLabel("claude-haiku-5-5", "claude-opus-5-5")).toBe("Haiku 5.5");
    });
    it("leaves Default bare when settings.json names no model", () => {
        expect(launchModelLabel("default", "")).toBe("Default");
        expect(launchModelLabel("default", "  ")).toBe("Default");
        expect(launchModelLabel("default")).toBe("Default");
    });
    it("notes where Default's model comes from, else that Claude Code decides", () => {
        expect(defaultModelNote("claude-opus-5-5")).toBe("Opus 5.5 · settings.json");
        expect(defaultModelNote("")).toBe("Claude Code decides");
    });
    it("names an effort, and none for Default", () => {
        expect(launchEffortLabel("xhigh")).toBe("Extra high");
        expect(launchEffortLabel("default")).toBe("");
    });
});

describe("launchModelOf", () => {
    it("reads the pick a command's --model names back", () => {
        expect(launchModelOf("claude --model claude-opus-5-5")).toBe("claude-opus-5-5");
        expect(launchModelOf("claude --resume abc --model=claude-opus-4-8")).toBe("claude-opus-4-8");
        expect(launchModelOf(applyLaunchModel("claude", "claude-fable-5-2", "keep"))).toBe("claude-fable-5-2");
    });
    it("reads a family alias, as an earlier dialog held it, as that family's current model", () => {
        expect(launchModelOf("claude --model opus")).toBe("claude-opus-5-5");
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
        const withModel = applyLaunchModel("claude", "claude-opus-5-5", "keep");
        expect(applyLaunchEffort(withModel, "high", "keep")).toBe("claude --model claude-opus-5-5 --effort high");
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
