// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The words of the chat box's footer: the agent's model, how full its context is, and at the left the git branch
// and the session's total tokens. Pure; chatfooter.tsx draws them.

import { formatTokens } from "./agentsviewmodel";
import type { EffortLevel } from "./tuiscreen";

// the context bar turns to a warning from here, as the plan strip's "warn" band
const CONTEXT_WARN_PCT = 80;

export function contextLabel(pct: number | undefined): string | null {
    if (pct == null || !Number.isFinite(pct)) {
        return null;
    }
    return `ctx ${Math.round(pct)}%`;
}

export function contextWarn(pct: number | undefined): boolean {
    return pct != null && Number.isFinite(pct) && pct >= CONTEXT_WARN_PCT;
}

// the model and context texts that exist, in order: an absent one leaves no separator behind
export function footerParts(
    model: string | undefined,
    contextPct: number | undefined
): { text: string; warn: boolean }[] {
    const parts: { text: string; warn: boolean }[] = [];
    if (model != null && model !== "") {
        parts.push({ text: model, warn: false });
    }
    const ctx = contextLabel(contextPct);
    if (ctx != null) {
        parts.push({ text: ctx, warn: contextWarn(contextPct) });
    }
    return parts;
}

export interface FooterLeft {
    /** the git branch the agent works on; absent when none is known */
    branch?: string;
    /** the session's token total, cache reads included; absent when there is none */
    total?: { text: string; title: string };
}

/**
 * The footer's left part: the agent's git branch, then the session's total tokens ("main · 1.6M tokens"). Any branch
 * shows, the default one too. A part with nothing to say is left out, so no branch leaves the total alone (and no
 * `·`), and neither leaves null. `quiet` (asleep, or falling asleep: the line's left holds the moon and its words) and
 * `compact` (a bubble's narrow window) leave the whole part out.
 */
export function footerLeft({
    branch,
    total,
    quiet,
    compact,
}: {
    branch: string | undefined;
    total: number | undefined;
    quiet: boolean;
    compact: boolean;
}): FooterLeft | null {
    if (quiet || compact) {
        return null;
    }
    const left: FooterLeft = {};
    if (branch != null && branch !== "") {
        left.branch = branch;
    }
    if (total != null && Number.isFinite(total) && total > 0) {
        left.total = {
            text: `${formatTokens(total)} tokens`,
            title: `${total.toLocaleString("en-US")} tokens processed this session, cache reads included`,
        };
    }
    return left.branch == null && left.total == null ? null : left;
}

// The model menu's choices, newest family first. A pick types `/model <id>` with the full model id, which Claude Code
// switches to without opening its own menu (a family alias like `fable` may not exist in every Claude Code version).
export type ModelFamily = "fable" | "opus" | "sonnet" | "haiku";

export const MODEL_CHOICES: { alias: ModelFamily; id: string; label: string }[] = [
    { alias: "fable", id: "claude-fable-5-2", label: "Fable 5.2" },
    { alias: "opus", id: "claude-opus-5-6", label: "Opus 5.6" },
    { alias: "sonnet", id: "claude-sonnet-5-6", label: "Sonnet 5.6" },
    { alias: "haiku", id: "claude-haiku-5-5", label: "Haiku 5.5" },
];

// More models: the earlier models Claude Code still takes by id, newest first within each family.
export const MORE_MODEL_CHOICES: { id: string; label: string }[] = [
    { id: "claude-fable-5-1", label: "Fable 5.1" },
    { id: "claude-fable-5", label: "Fable 5" },
    { id: "claude-opus-5-5", label: "Opus 5.5" },
    { id: "claude-opus-5", label: "Opus 5" },
    { id: "claude-opus-4-8", label: "Opus 4.8" },
    { id: "claude-opus-4-7", label: "Opus 4.7" },
    { id: "claude-opus-4-6", label: "Opus 4.6" },
    { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
    { id: "claude-sonnet-5", label: "Sonnet 5" },
    { id: "claude-sonnet-4-6", label: "Sonnet 4.6" },
    { id: "claude-haiku-4-5", label: "Haiku 4.5" },
    // Mythos is invite-only: Claude Code lists it under its own More models only for accounts that have it
    { id: "claude-mythos-5-2", label: "Mythos 5.2" },
    { id: "claude-mythos-5-1", label: "Mythos 5.1" },
];

// a model name or id reduced to its family and version digits: "opus 5.5", "Opus 5.5" and "claude-opus-5-5[1m]" all
// read "opus55", and "Opus 5" reads "opus5", so a version never matches a longer one. A trailing `-YYYYMMDD`, as a
// transcript writes a model ("claude-haiku-4-5-20251001"), is dropped first: a date is no version.
function modelKey(s: string): string {
    return s
        .toLowerCase()
        .replace(/\[[^\]]*\]|\([^)]*\)/g, "")
        .trim()
        .replace(/-\d{8}$/, "")
        .replace(/claude/g, "")
        .replace(/[^a-z0-9]/g, "");
}

/**
 * The id of the exact model the agent runs, from the main list or More models, or null when none matches. A bare
 * family ("opus", Claude Code's alias for its newest) reads as that family's row in the main list.
 */
export function currentModelId(model: string | undefined): string | null {
    const k = modelKey(model ?? "");
    if (k === "") {
        return null;
    }
    const all = [...MODEL_CHOICES, ...MORE_MODEL_CHOICES];
    const exact = all.find((c) => modelKey(c.label) === k || modelKey(c.id) === k);
    return exact?.id ?? MODEL_CHOICES.find((c) => c.alias === k)?.id ?? null;
}

/** The chip's name for the model: the menu's label for a known one ("Opus 5.5"), else the name as the agent gave it. */
export function modelChipLabel(model: string | undefined): string {
    const id = currentModelId(model);
    const known = [...MODEL_CHOICES, ...MORE_MODEL_CHOICES].find((c) => c.id === id);
    return known?.label ?? (model || "Model");
}

/** The family of the model the agent runs, read off its model name, or null when none matches. */
export function currentModelAlias(model: string | undefined): ModelFamily | null {
    const m = (model ?? "").toLowerCase();
    return MODEL_CHOICES.find((c) => m.includes(c.alias))?.alias ?? null;
}

export function modelCommand(id: string): string {
    return `/model ${id}`;
}

// The effort menu's choices, with the glyph Claude Code draws for each. A pick types `/effort <level>`; a level the
// model does not take is answered by Claude Code itself. `short` is the word the footer's model chip shows beside the
// model ("Opus 5.5 xHigh"), the menus keep `label` (the person asked the line shorter, 2026-12-21)
export const EFFORT_CHOICES: { level: EffortLevel; label: string; short: string; glyph: string; note: string }[] = [
    { level: "low", label: "Low", short: "Low", glyph: "○", note: "Quick answers, fewest tokens" },
    { level: "medium", label: "Medium", short: "Medium", glyph: "◐", note: "Balanced speed and depth" },
    { level: "high", label: "High", short: "High", glyph: "●", note: "Thinks longer on hard steps" },
    { level: "xhigh", label: "Extra high", short: "xHigh", glyph: "◉", note: "Deeper reasoning, slower" },
    { level: "max", label: "Max", short: "Max", glyph: "◈", note: "The most thinking it allows" },
];

export function effortChoice(level: EffortLevel) {
    return EFFORT_CHOICES.find((c) => c.level === level)!;
}

// What each model does with an effort level, from Claude Code's model-config page (read 2026-12-22). A new model needs
// its line here; a model missing from the table reads as unknown.
//   levels: the levels it takes ([] takes none)
//   dflt: the level Claude Code runs it at when none is saved (null: arcterm does not know it)
//   topLevel: whether Claude Code still reads `effortLevel` at the top of ~/.claude/settings.json for it (it ignores it
//     there for Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.2 and newer, which keep their level under modelSettings)
interface ModelEffort {
    levels: EffortLevel[];
    dflt: EffortLevel | null;
    topLevel: boolean;
}

const ALL_LEVELS: EffortLevel[] = EFFORT_CHOICES.map((c) => c.level);
const NO_XHIGH: EffortLevel[] = ALL_LEVELS.filter((l) => l !== "xhigh");
const CURRENT: ModelEffort = { levels: ALL_LEVELS, dflt: "medium", topLevel: false };
const OLDER: ModelEffort = { levels: ALL_LEVELS, dflt: "high", topLevel: true };
// Mythos is invite-only and its default is not known here: it shows its saved level, else none
const MYTHOS: ModelEffort = { levels: ALL_LEVELS, dflt: null, topLevel: false };

const MODEL_EFFORT: Record<string, ModelEffort> = {
    "claude-fable-5-2": CURRENT,
    "claude-opus-5-6": CURRENT,
    "claude-sonnet-5-6": CURRENT,
    "claude-opus-5-5": CURRENT,
    "claude-sonnet-5-5": CURRENT,
    "claude-haiku-5-5": CURRENT,
    "claude-fable-5-1": OLDER,
    "claude-fable-5": OLDER,
    "claude-opus-5": OLDER,
    "claude-opus-4-8": OLDER,
    "claude-opus-4-7": { ...OLDER, dflt: "xhigh" },
    "claude-opus-4-6": { ...OLDER, levels: NO_XHIGH },
    "claude-sonnet-5": OLDER,
    "claude-sonnet-4-6": { ...OLDER, levels: NO_XHIGH },
    "claude-haiku-4-5": { levels: [], dflt: null, topLevel: true },
    "claude-mythos-5-2": MYTHOS,
    "claude-mythos-5-1": MYTHOS,
};

function modelEffort(id: string): ModelEffort | undefined {
    const known = currentModelId(id);
    return known == null ? undefined : MODEL_EFFORT[known];
}

/** The levels the model takes ([] when it takes none: Haiku 4.5), or null for a model the table does not know. An alias, a
 *  `[1m]` id and a dated id read as their model. */
export function modelEffortLevels(id: string): EffortLevel[] | null {
    return modelEffort(id)?.levels ?? null;
}

/** The level Claude Code runs the model at when none is saved, or null when it has none (Haiku 4.5) or arcterm does not
 *  know it (Mythos, a model the table lacks). */
export function modelDefaultEffort(id: string): EffortLevel | null {
    return modelEffort(id)?.dflt ?? null;
}

/** Whether Claude Code reads the top-level `effortLevel` of ~/.claude/settings.json for the model: an older model only. */
export function modelReadsTopLevelEffort(id: string): boolean {
    return modelEffort(id)?.topLevel ?? false;
}

// The effort an agent's Claude hooks last reported (AgentStatusData.effort, set inside a turn), as a level the chip
// names, or null when none came or it is none of the five.
export function reportedEffort(raw: string | undefined): EffortLevel | null {
    const level = (raw ?? "").trim().toLowerCase();
    return EFFORT_CHOICES.some((c) => c.level === level) ? (level as EffortLevel) : null;
}

// The effort the chip names: the level read off the screen or just picked, which is the newest word, else the one the
// hooks reported (ChatFooter drops the screen's when a new report comes, so a silent downgrade shows).
export function chipEffort(seen: EffortLevel | null, reported: EffortLevel | null): EffortLevel | null {
    return seen ?? reported;
}

export function effortCommand(level: EffortLevel | "auto"): string {
    return `/effort ${level}`;
}

/** The stroke length of a context ring of circumference `circ` at `pct`, or null with no percent. */
export function ringDash(pct: number | undefined, circ: number): number | null {
    if (pct == null || !Number.isFinite(pct)) {
        return null;
    }
    return Math.round((Math.min(Math.max(pct, 0), 100) / 100) * circ);
}
