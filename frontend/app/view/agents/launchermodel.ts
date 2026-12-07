// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New agent dialog's Claude model and effort pick (docs/superpowers/specs/2026-12-01-launcher-model-pick-design.md).
// The menu is the chat footer's (chatfootermodel.ts): the four current models, then Effort and More models. The pick is
// for one launch: it adds `--model <id>` and `--effort <level>` to the startup command, so they land in
// agent:baseargs and a reopen keeps them, and never touches ~/.claude/settings.json. Pure; launchermodel.test.ts covers
// it.

import { currentModelId, EFFORT_CHOICES, MODEL_CHOICES, MORE_MODEL_CHOICES } from "./chatfootermodel";
import { splitCommandLine } from "./launch";
import type { EffortLevel } from "./tuiscreen";

// "default" adds no flag: Claude Code picks the model (or the effort) itself. Any other model pick is a full model id
// from the chat footer's lists.
export type LaunchModel = "default" | (string & {});
export type LaunchEffort = "default" | EffortLevel;

// the picks Alt+M steps through: Default, then the four current models
export const LAUNCH_MODELS: LaunchModel[] = ["default", ...MODEL_CHOICES.map((c) => c.id)];

export function launchModelLabel(model: LaunchModel): string {
    if (model === "default") {
        return "Default";
    }
    return [...MODEL_CHOICES, ...MORE_MODEL_CHOICES].find((c) => c.id === model)?.label ?? model;
}

export function launchEffortLabel(effort: LaunchEffort): string {
    return effort === "default" ? "" : (EFFORT_CHOICES.find((c) => c.level === effort)?.label ?? effort);
}

// Alt+M: Default → Fable 5.2 → Opus 5.5 → Sonnet 5.5 → Haiku 5.5 → Default; a pick from More models goes back to Default
export function nextLaunchModel(model: LaunchModel): LaunchModel {
    const i = LAUNCH_MODELS.indexOf(model);
    return LAUNCH_MODELS[(i + 1) % LAUNCH_MODELS.length];
}

function isFlag(token: string, flag: string): boolean {
    return token === flag || token.startsWith(`${flag}=`);
}

// a token as splitCommandLine reads it back: quoted only when it has to be
function quoteToken(token: string): string {
    if (token !== "" && !/[\s'"]/.test(token)) {
        return token;
    }
    return `"${token.replace(/[\\"]/g, (c) => `\\${c}`)}"`;
}

// the value a command's own `<flag>` names, the last one winning, or undefined with none
function flagValue(command: string, flag: string): string | undefined {
    const tokens = splitCommandLine(command);
    let value: string | undefined;
    tokens.forEach((t, i) => {
        if (t === flag) {
            value = tokens[i + 1];
        } else if (t.startsWith(`${flag}=`)) {
            value = t.slice(flag.length + 1);
        }
    });
    return value;
}

// The pick a command's own `--model` names (Edit in New… on a held agent picks it again): a model id of either list,
// a family alias as that family's current model, Default when it names none of them.
export function launchModelOf(command: string): LaunchModel {
    const value = flagValue(command, "--model");
    return (value != null && value !== "" && currentModelId(value)) || "default";
}

// The effort a command's own `--effort` names, Default when it names none of Claude Code's levels.
export function launchEffortOf(command: string): LaunchEffort {
    const value = (flagValue(command, "--effort") ?? "").toLowerCase();
    return EFFORT_CHOICES.find((c) => c.level === value)?.level ?? "default";
}

// The startup command with `<flag> <value>` applied. A new launch keeps the flag the person typed in the Command field
// ("keep"): theirs wins and the pick adds nothing. A resume ("replace") swaps the session's own for the pick. Default
// leaves the command as it is either way.
function applyLaunchFlag(command: string, flag: string, value: string, mode: "keep" | "replace"): string {
    const trimmed = command.trim();
    if (value === "default") {
        return trimmed;
    }
    const tokens = splitCommandLine(trimmed);
    if (!tokens.some((t) => isFlag(t, flag))) {
        return `${trimmed} ${flag} ${value}`;
    }
    if (mode === "keep") {
        return trimmed;
    }
    const kept: string[] = [];
    for (let i = 0; i < tokens.length; i++) {
        if (tokens[i] === flag) {
            // its value goes with it, unless what follows is the next flag
            if (i + 1 < tokens.length && !tokens[i + 1].startsWith("-")) {
                i++;
            }
            continue;
        }
        if (!isFlag(tokens[i], flag)) {
            kept.push(tokens[i]);
        }
    }
    return [...kept.map(quoteToken), flag, value].join(" ");
}

export function applyLaunchModel(command: string, model: LaunchModel, mode: "keep" | "replace"): string {
    return applyLaunchFlag(command, "--model", model, mode);
}

export function applyLaunchEffort(command: string, effort: LaunchEffort, mode: "keep" | "replace"): string {
    return applyLaunchFlag(command, "--effort", effort, mode);
}
