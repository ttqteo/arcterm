// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New agent dialog's Claude model and effort pick (docs/superpowers/specs/2026-12-17-new-agent-task-card-design.md,
// section 4; it changes 2026-12-01-launcher-model-pick-design.md). The label and the menu say what the launch will really
// use: with no pick, the model ~/.claude/settings.json names (on a resume, the model the session was saved on) and the
// effort Claude Code would give that model. The pick is for one launch: it adds `--model <id>` and `--effort <level>` to
// the startup command, so they land in agent:baseargs and a reopen keeps them, and never touches
// ~/.claude/settings.json. Pure; launchermodel.test.ts covers it.

import {
    currentModelId,
    EFFORT_CHOICES,
    MODEL_CHOICES,
    modelDefaultEffort,
    modelEffortLevels,
    modelReadsTopLevelEffort,
    MORE_MODEL_CHOICES,
} from "./chatfootermodel";
import { splitCommandLine } from "./launch";
import type { ClaudeSettings } from "./launcherstore";
import type { EffortLevel } from "./tuiscreen";

// "default" is no pick: the launch runs on what the basis names. Any other model pick is a full model id from the chat
// footer's lists, the one settings.json names included (whether it becomes a flag is launchCommand's call).
export type LaunchModel = "default" | (string & {});
export type LaunchEffort = "default" | EffortLevel;

// What a launch runs on when nothing is picked: what ~/.claude/settings.json says and, on a resume, the model the
// session was saved on (SessionInfo.model; "" when its transcript names none). `session` is left out for a new launch.
export interface LaunchBasis {
    settings: ClaudeSettings;
    session?: string;
}

const NO_SETTINGS: ClaudeSettings = { model: "", effortLevel: "", modelEfforts: {} };

const CLAUDE_DECIDES = "Claude Code decides";
const NOTE_SETTINGS = "settings.json";
const NOTE_SESSION = "this session";

const ALL_MODELS = [...MODEL_CHOICES, ...MORE_MODEL_CHOICES];
const ALL_LEVELS: EffortLevel[] = EFFORT_CHOICES.map((c) => c.level);
// the effort row's short words; the full name and the note are the button's title
const SHORT_EFFORT: Record<EffortLevel, string> = {
    low: "Low",
    medium: "Med",
    high: "High",
    xhigh: "Extra",
    max: "Max",
};

// a model id as the menu keys it: an alias, a [1m] id or a dated id is its model, a name no list has stays as written
function modelId(written: string): string {
    return currentModelId(written) ?? written.trim();
}

function listLabel(id: string): string | undefined {
    return ALL_MODELS.find((c) => c.id === id)?.label;
}

function asLevel(raw: string | undefined): EffortLevel | null {
    return ALL_LEVELS.find((l) => l === raw) ?? null;
}

interface BasisModel {
    id: string;
    label: string;
    note: string;
}

// The model a launch with no pick runs on: the session's on a resume (when it names one), else settings.json's. null when
// neither names one: Claude Code decides.
function basisModel(b: LaunchBasis): BasisModel | null {
    const session = (b.session ?? "").trim();
    const written = session !== "" ? session : b.settings.model.trim();
    if (written === "") {
        return null;
    }
    const id = modelId(written);
    return { id, label: listLabel(id) ?? written, note: session !== "" ? NOTE_SESSION : NOTE_SETTINGS };
}

// the model the launch runs on: the pick, else the basis; null when Claude Code decides
function runModel(pick: LaunchModel, b: LaunchBasis): string | null {
    return pick !== "default" ? modelId(pick) : (basisModel(b)?.id ?? null);
}

// the level the file saved for the model: the key that is its id exactly, else any key that reads as the same model (an
// alias, a [1m] id, a dated id), the first in the file's order
function savedEffort(s: ClaudeSettings, id: string): EffortLevel | null {
    const saved = Object.entries(s.modelEfforts).flatMap(([key, raw]) => {
        const level = asLevel(raw);
        return level == null ? [] : [[key, level] as const];
    });
    return (saved.find(([key]) => key === id) ?? saved.find(([key]) => modelId(key) === id))?.[1] ?? null;
}

// The highest level at or below `level` that the model takes: Extra high on Opus 4.6 and Sonnet 4.6 runs as High, as
// Claude Code itself runs it. `levels` null is a model whose levels are not known: every one is taken.
function lowerTo(level: EffortLevel, levels: EffortLevel[] | null): EffortLevel {
    if (levels == null || levels.includes(level)) {
        return level;
    }
    const below = ALL_LEVELS.slice(0, ALL_LEVELS.indexOf(level)).filter((l) => levels.includes(l));
    return below[below.length - 1] ?? levels[0] ?? level;
}

// the levels the run model takes: [] none (Haiku 4.5), null when it is not known or Claude Code decides
function runLevels(pick: LaunchModel, b: LaunchBasis): EffortLevel[] | null {
    const id = runModel(pick, b);
    return id == null ? null : modelEffortLevels(id);
}

/**
 * The effort Claude Code gives the model with nothing picked: the first of the level saved for it (`modelSettings`, which
 * /effort writes), the file's top-level `effortLevel` (an older model only: Claude Code ignores it for the newest) and
 * the model's own default, lowered to what the model takes. The picked model's, else the basis model's. null when the
 * model takes none, or none is known (Mythos with none saved, a model no table has, Claude Code deciding).
 */
export function ownEffort(pick: LaunchModel, b: LaunchBasis): EffortLevel | null {
    const id = runModel(pick, b);
    if (id == null) {
        return null;
    }
    const levels = modelEffortLevels(id);
    if (levels != null && levels.length === 0) {
        return null;
    }
    const level =
        savedEffort(b.settings, id) ??
        (modelReadsTopLevelEffort(id) ? asLevel(b.settings.effortLevel) : null) ??
        modelDefaultEffort(id);
    return level == null ? null : lowerTo(level, levels);
}

/** The level the launch runs at: the pick, else the model's own (ownEffort), lowered to what the model takes. null when the
 *  model takes none, or no level is known. */
export function launchEffort(effort: LaunchEffort, pick: LaunchModel, b: LaunchBasis): EffortLevel | null {
    const levels = runLevels(pick, b);
    if (levels != null && levels.length === 0) {
        return null;
    }
    return effort === "default" ? ownEffort(pick, b) : lowerTo(effort, levels);
}

/** The label's two words: the model (the menu's name for it, else the id as written, else that Claude Code decides) and
 *  the effort the launch runs at in full ("Extra high"), "" for none. */
export function launchLabel(
    pick: LaunchModel,
    effort: LaunchEffort,
    b: LaunchBasis
): { model: string; effort: string } {
    const model = pick !== "default" ? (listLabel(modelId(pick)) ?? pick) : (basisModel(b)?.label ?? CLAUDE_DECIDES);
    const level = launchEffort(effort, pick, b);
    return { model, effort: level == null ? "" : (EFFORT_CHOICES.find((c) => c.level === level)?.label ?? level) };
}

/** The effort row of the menu: one small button for each level the model takes (none for a model that takes none), the one
 *  the launch runs at checked. */
export function effortChoices(
    pick: LaunchModel,
    effort: LaunchEffort,
    b: LaunchBasis
): { level: EffortLevel; label: string; title: string; on: boolean }[] {
    const levels = runLevels(pick, b) ?? ALL_LEVELS;
    const running = launchEffort(effort, pick, b);
    return EFFORT_CHOICES.filter((c) => levels.includes(c.level)).map((c) => ({
        level: c.level,
        label: SHORT_EFFORT[c.level],
        title: `${c.label}: ${c.note}`,
        on: c.level === running,
    }));
}

export interface ModelRowModel {
    id: LaunchModel; // "default" only on "Claude Code decides"
    label: string;
    note: string;
    on: boolean;
    digit?: number;
}

// the model the menu checks: the pick, else the one the launch runs on ("default" when Claude Code decides)
function checkedModel(pick: LaunchModel, b: LaunchBasis): string {
    return runModel(pick, b) ?? "default";
}

/**
 * The menu's model rows, in order. The four current models with the digits 1 to 4, the one the basis names noted
 * `settings.json` (`this session` on a resume). A basis model outside the four gets a row of its own before them, with no
 * digit; no model at all gives a first row "Claude Code decides", whose id is "default". The checked row is the pick,
 * else the basis one.
 */
export function modelRows(pick: LaunchModel, b: LaunchBasis): ModelRowModel[] {
    const basis = basisModel(b);
    const checked = checkedModel(pick, b);
    const rows: ModelRowModel[] = [];
    if (basis == null) {
        rows.push({ id: "default", label: CLAUDE_DECIDES, note: "", on: checked === "default" });
    } else if (!MODEL_CHOICES.some((c) => c.id === basis.id)) {
        rows.push({ id: basis.id, label: basis.label, note: basis.note, on: checked === basis.id });
    }
    MODEL_CHOICES.forEach((c, i) =>
        rows.push({
            id: c.id,
            label: c.label,
            note: basis?.id === c.id ? basis.note : "",
            on: checked === c.id,
            digit: i + 1,
        })
    );
    return rows;
}

/** The More models submenu's rows: the earlier models, no digits, the pick checked. */
export function moreModelRows(pick: LaunchModel, b: LaunchBasis): ModelRowModel[] {
    const basis = basisModel(b);
    const checked = checkedModel(pick, b);
    return MORE_MODEL_CHOICES.map((c) => ({
        id: c.id,
        label: c.label,
        note: basis?.id === c.id ? basis.note : "",
        on: checked === c.id,
    }));
}

/** Alt+M: the next row of the menu, wrapping. It starts from the checked row; a pick from More models goes to the first. */
export function nextLaunchModel(pick: LaunchModel, b: LaunchBasis = { settings: NO_SETTINGS }): LaunchModel {
    const rows = modelRows(pick, b);
    const i = rows.findIndex((r) => r.on);
    return rows[(i + 1) % rows.length].id;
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

/**
 * The startup command with the flags the picks add.
 *
 * A new launch adds only what differs from what Claude Code would do on its own: no `--model` for the model settings.json
 * names (an alias there included), no `--effort` for the level the model already has; any other pick adds its flag, and a
 * flag the command already holds wins. A model that takes no levels never gets `--effort`. When the command has a `--model`
 * of its own, the model the launch runs on is not the basis's, so a picked level is always added, as picked.
 *
 * A resume runs on the model its session was saved on, so no pick adds nothing and every pick adds its flag, in place of the
 * command's: the settings.json model, the session's own model and the model's own level included.
 */
export function launchCommand(command: string, pick: LaunchModel, effort: LaunchEffort, b: LaunchBasis): string {
    const trimmed = command.trim();
    if (b.session !== undefined) {
        const withModel = applyLaunchModel(trimmed, pick, "replace");
        const level = effort === "default" ? null : launchEffort(effort, pick, b);
        return level == null ? withModel : applyLaunchEffort(withModel, level, "replace");
    }
    let out = trimmed;
    const basis = basisModel(b);
    if (pick !== "default" && (basis == null || modelId(pick) !== basis.id)) {
        out = applyLaunchModel(out, pick, "keep");
    }
    if (effort === "default") {
        return out;
    }
    if (splitCommandLine(trimmed).some((t) => isFlag(t, "--model"))) {
        return applyLaunchEffort(out, effort, "keep");
    }
    const level = launchEffort(effort, pick, b);
    return level == null || level === ownEffort(pick, b) ? out : applyLaunchEffort(out, level, "keep");
}
