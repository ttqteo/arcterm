// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { buildLaunchMeta, splitCommandLine } from "./launch";
import {
    applyLaunchModel,
    LAUNCH_MODELS,
    launchModelLabel,
    launchModelOf,
    nextLaunchModel,
    type LaunchModel,
} from "./launchermodel";

describe("nextLaunchModel", () => {
    it("cycles Default → Opus → Sonnet → Haiku → Fable and wraps to Default", () => {
        const seen: LaunchModel[] = [];
        let m: LaunchModel = "default";
        for (let i = 0; i < LAUNCH_MODELS.length + 1; i++) {
            seen.push(m);
            m = nextLaunchModel(m);
        }
        expect(seen).toEqual(["default", "opus", "sonnet", "haiku", "fable", "default"]);
    });
});

describe("launchModelLabel", () => {
    it("names each pick", () => {
        expect(LAUNCH_MODELS.map(launchModelLabel)).toEqual(["Default", "Opus", "Sonnet", "Haiku", "Fable"]);
    });
});

describe("launchModelOf", () => {
    it("reads the pick a command's --model names back", () => {
        expect(launchModelOf("claude --model opus")).toBe("opus");
        expect(launchModelOf("claude --resume abc --model=haiku")).toBe("haiku");
        expect(launchModelOf(applyLaunchModel("claude", "fable", "keep"))).toBe("fable");
    });
    it("is Default with no --model, or one the menu does not offer", () => {
        expect(launchModelOf("claude")).toBe("default");
        expect(launchModelOf("claude --model claude-opus-5-5")).toBe("default");
        expect(launchModelOf("claude --model")).toBe("default");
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
