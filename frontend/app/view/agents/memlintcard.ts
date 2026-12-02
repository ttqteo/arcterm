// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the memory lint card in Chat is doing and what it says (docs/superpowers/specs/2026-12-02-memory-lint-card-design.md).
// The arc mod writes the card's notice at a session's start inside arcterm (memlint-core.ts memlintNotice); the card's
// buttons are Fix (types the list into the session's agent) and three snoozes. Pure; memlintcard.tsx draws it.

import { snoozedBy, type MemlintSnooze } from "../../../../claude/arc-mod/hooks/memlint-core";

/**
 * What a card draws:
 *   full      the newest notice of a live agent: the list, Fix and the three snoozes
 *   sent      Fix was pressed on this notice: one row, no Undo (the prompt has gone)
 *   snoozed   a live snooze record holds the card's problems: one row, with Undo where the card can act
 *   readonly  every other card (an older notice, an ended or sleeping agent, a transcript with no agent): a collapsed row
 *             that opens to its list and has no buttons
 * A snooze wins over a Fix (the file is the truth, whoever pressed it); a Fix over the rest.
 */
export type CardState = "full" | "sent" | "snoozed" | "readonly";

export function cardState(p: {
    // Chat was given a live agent that has neither exited nor gone to sleep, and this is its newest notice
    actionable: boolean;
    // the key of the notice Fix was pressed on in this agent (the "sent" atom), if any
    sentKey: string | null | undefined;
    // this notice's own key (its item key), which a Fix names: a newer notice is not marked sent
    itemKey: string;
    // a live snooze record holds every problem of the card (snoozedBy)
    snoozed: boolean;
}): CardState {
    if (p.snoozed) {
        return "snoozed";
    }
    if (p.sentKey != null && p.sentKey === p.itemKey) {
        return "sent";
    }
    return p.actionable ? "full" : "readonly";
}

/** The snooze record a card collapses to, and the one Undo removes: every problem in one live record (memlint-core's rule). */
export function recordOf(problems: string[], records: MemlintSnooze[], now: number): MemlintSnooze | null {
    return snoozedBy(problems, records, now);
}

/** A list longer than this shows its first FOLD_LINES problems and a `Show N more` toggle. */
export const FOLD_LINES = 5;

/** Pure: the problems the card draws (the fold) and the toggle's words, null when the list fits. */
export function foldLines(
    problems: string[],
    open: boolean
): { visible: string[]; hidden: number; toggle: string | null } {
    const hidden = Math.max(0, problems.length - FOLD_LINES);
    if (hidden === 0) {
        return { visible: problems, hidden: 0, toggle: null };
    }
    return open
        ? { visible: problems, hidden, toggle: "Show less" }
        : { visible: problems.slice(0, FOLD_LINES), hidden, toggle: `Show ${hidden} more` };
}

/** Pure: the card's title. */
export function memlintTitle(n: number): string {
    return `Memory lint · ${n} ${n === 1 ? "issue" : "issues"}`;
}

/** The three snooze buttons, in the order the card draws them. */
export type SnoozeChoice = "day" | "week" | "forever";

export const SNOOZE_CHOICES: { choice: SnoozeChoice; label: string }[] = [
    { choice: "day", label: "1 day" },
    { choice: "week", label: "7 days" },
    { choice: "forever", label: "Don't remind again" },
];

const DAY_MS = 24 * 60 * 60 * 1000;

/** Pure: when a snooze pressed `now` lapses (unix ms), or null for Don't remind again. */
export function snoozeUntil(choice: SnoozeChoice, now: number): number | null {
    switch (choice) {
        case "day":
            return now + DAY_MS;
        case "week":
            return now + 7 * DAY_MS;
        case "forever":
            return null;
    }
}

export const SENT_LABEL = "Sent to Claude";
export const FOREVER_LABEL = "Silenced for good";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function clock(d: Date): string {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function sameDay(a: Date, b: Date): boolean {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/**
 * Pure: the snoozed row's words, in the viewer's local time: `Snoozed until 18:30` for today, `Snoozed until tomorrow,
 * 14:05`, `Snoozed until Dec 9, 14:05` (the year after the month when it is not this one's). A record with no `until`
 * (null from the server, or absent) is Don't remind again: `Silenced for good`, never a date.
 */
export function snoozeLabel(until: number | null | undefined, now: number): string {
    if (until == null) {
        return FOREVER_LABEL;
    }
    const at = new Date(until);
    const today = new Date(now);
    if (sameDay(at, today)) {
        return `Snoozed until ${clock(at)}`;
    }
    const next = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    if (sameDay(at, next)) {
        return `Snoozed until tomorrow, ${clock(at)}`;
    }
    const year = at.getFullYear() === today.getFullYear() ? "" : `, ${at.getFullYear()}`;
    return `Snoozed until ${MONTHS[at.getMonth()]} ${at.getDate()}${year}, ${clock(at)}`;
}
