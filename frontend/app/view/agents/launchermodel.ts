// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New agent dialog's Claude model pick (docs/superpowers/specs/2026-12-01-launcher-model-pick-design.md). The pick
// is for one launch: it adds `--model <alias>` to the startup command, so it lands in agent:baseargs and a reopen keeps
// it, and never touches ~/.claude/settings.json. Pure; launchermodel.test.ts covers it.

import { splitCommandLine } from "./launch";

// "default" adds no flag: Claude Code picks the model itself
export const LAUNCH_MODELS = ["default", "opus", "sonnet", "haiku", "fable"] as const;
export type LaunchModel = (typeof LAUNCH_MODELS)[number];

export function launchModelLabel(model: LaunchModel): string {
    return model.charAt(0).toUpperCase() + model.slice(1);
}

// Alt+M: Default → Opus → Sonnet → Haiku → Fable → Default
export function nextLaunchModel(model: LaunchModel): LaunchModel {
    const i = LAUNCH_MODELS.indexOf(model);
    return LAUNCH_MODELS[(i + 1) % LAUNCH_MODELS.length];
}

function isModelFlag(token: string): boolean {
    return token === "--model" || token.startsWith("--model=");
}

// a token as splitCommandLine reads it back: quoted only when it has to be
function quoteToken(token: string): string {
    if (token !== "" && !/[\s'"]/.test(token)) {
        return token;
    }
    return `"${token.replace(/[\\"]/g, (c) => `\\${c}`)}"`;
}

// The pick a command's own `--model` names (Edit in New… on a held agent picks it again); Default when it names none of
// the aliases the menu offers.
export function launchModelOf(command: string): LaunchModel {
    const tokens = splitCommandLine(command);
    let value: string | undefined;
    tokens.forEach((t, i) => {
        if (t === "--model") {
            value = tokens[i + 1];
        } else if (t.startsWith("--model=")) {
            value = t.slice("--model=".length);
        }
    });
    return (LAUNCH_MODELS as readonly string[]).includes(value ?? "") ? (value as LaunchModel) : "default";
}

// The startup command with the pick applied. A new launch keeps a `--model` the person typed in the Command field
// ("keep"): theirs wins and the pick adds nothing. A resume ("replace") swaps the session's own `--model` for the pick.
// Default leaves the command as it is either way.
export function applyLaunchModel(command: string, model: LaunchModel, mode: "keep" | "replace"): string {
    const trimmed = command.trim();
    if (model === "default") {
        return trimmed;
    }
    const tokens = splitCommandLine(trimmed);
    if (!tokens.some(isModelFlag)) {
        return `${trimmed} --model ${model}`;
    }
    if (mode === "keep") {
        return trimmed;
    }
    const kept: string[] = [];
    for (let i = 0; i < tokens.length; i++) {
        if (tokens[i] === "--model") {
            // its value goes with it, unless what follows is the next flag
            if (i + 1 < tokens.length && !tokens[i + 1].startsWith("-")) {
                i++;
            }
            continue;
        }
        if (!isModelFlag(tokens[i])) {
            kept.push(tokens[i]);
        }
    }
    return [...kept.map(quoteToken), "--model", model].join(" ");
}
