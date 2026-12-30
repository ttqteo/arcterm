// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Everything the ledger view decides: order, status, headings and what shows. The .tsx files only draw it.

import { dayMonthTime, readOnDayTime } from "./ledgertime";

export type ViewState = "loading" | "failed" | "gone" | "broken" | "empty" | "shown";

/** what stands in the view; a failed read over a ledger already held leaves it "shown" */
export function viewState(ledger: ResearchLedger | null, error: string | null): ViewState {
    if (ledger == null) {
        return error == null ? "loading" : "failed";
    }
    if (ledger.missing) {
        return "gone";
    }
    if (ledger.error) {
        return "broken";
    }
    return ledger.experiments.length === 0 ? "empty" : "shown";
}

/** newest day first; those with no day after them, in file order */
export function sortExperiments(list: ResearchExperiment[]): ResearchExperiment[] {
    return [...list].sort((a, b) => (b.dayts ?? 0) - (a.dayts ?? 0));
}

export type Row = { key: string; experiment: ResearchExperiment };

/** the list's rows in its order. A key is the entry's id; an id used twice (an error of the second) gets one of its own. */
export function rowsOf(list: ResearchExperiment[]): Row[] {
    const seen = new Map<string, number>();
    const keyed = list.map((experiment) => {
        const n = (seen.get(experiment.id) ?? 0) + 1;
        seen.set(experiment.id, n);
        return { key: n === 1 ? experiment.id : `${experiment.id}#${n}`, experiment };
    });
    const order = sortExperiments(list);
    return keyed.sort((a, b) => order.indexOf(a.experiment) - order.indexOf(b.experiment));
}

export type Tone = "success" | "error" | "muted" | "warning";
export type RowStatus = { text: string; tone: Tone; state: "done" | "pending" | "error" };

const RESULTS: { result: string; word: string; tone: Tone }[] = [
    { result: "met", word: "Met", tone: "success" },
    { result: "not_met", word: "Not met", tone: "error" },
    { result: "described", word: "Described only", tone: "muted" },
    { result: "pending", word: "No result yet", tone: "muted" },
];

/** a question's result in words; one the file gets wrong is shown as written */
export function resultLabel(result: string): { text: string; tone: Tone } {
    const known = RESULTS.find((r) => r.result === result);
    return known ? { text: known.word, tone: known.tone } : { text: result, tone: "muted" };
}

function passagesOf(e: ResearchExperiment): ResearchPassage[] {
    return [...e.conclusion, ...e.rule, ...e.forbidden];
}

export function hasError(e: ResearchExperiment): boolean {
    return e.errors.length > 0 || e.questions.some((q) => q.errors.length > 0) || passagesOf(e).some((p) => p.error);
}

/** "1 met, 2 described" */
function countResults(questions: ResearchQuestion[]): string {
    const words: Record<string, string> = {
        met: "met",
        not_met: "not met",
        described: "described",
        pending: "pending",
    };
    return Object.entries(words)
        .map(([result, word]) => [questions.filter((q) => q.result === result).length, word] as const)
        .filter(([count]) => count > 0)
        .map(([count, word]) => `${count} ${word}`)
        .join(", ");
}

export function rowStatus(e: ResearchExperiment): RowStatus {
    if (hasError(e)) {
        return { text: "Has an error", tone: "warning", state: "error" };
    }
    if (e.pending) {
        const text = e.signed ? "Signed, no result yet" : "Draft, no result yet";
        return { text, tone: "muted", state: "pending" };
    }
    if (new Set(e.questions.map((q) => q.result)).size > 1) {
        return { text: countResults(e.questions), tone: "muted", state: "done" };
    }
    return { ...resultLabel(e.questions[0]?.result ?? ""), state: "done" };
}

export type RuleCheck = "unchanged" | "changed" | "unknown" | "unsigned" | "draft";

const CHECK_TEXT: Record<RuleCheck, string> = {
    unchanged: "Rule unchanged since signing",
    changed: "Rule changed since signing",
    unknown: "The signed rule could not be compared",
    unsigned: "Limits written after the result was seen",
    draft: "Draft, no result yet",
};

export type EntryLines = {
    signed?: string;
    read?: string;
    check: RuleCheck;
    checkText: string;
    /** a signed entry that has no result yet */
    pending?: string;
};

/** the lines under an experiment's title. An entry with `signed` is always shown as signed. */
export function entryLines(e: ResearchExperiment, now = Date.now()): EntryLines {
    const check: RuleCheck = e.signed
        ? e.rulecheck === "unchanged" || e.rulecheck === "changed"
            ? e.rulecheck
            : "unknown"
        : e.pending
          ? "draft"
          : "unsigned";
    return {
        ...(e.signed && {
            signed: `Signed ${e.signed.ts ? dayMonthTime(e.signed.ts, now) : e.signed.hash}`,
        }),
        ...(e.readon && { read: `Read ${readOnDayTime(e.readon, now)}` }),
        check,
        checkText: CHECK_TEXT[check],
        ...(e.signed && e.pending && { pending: "Signed, no result yet" }),
    };
}

export type Selection = { id: string; index: number };

/** the row held by id; when it is gone, the one now at its place; the first at open */
export function resolveSelection(ids: string[], held: Selection | null): Selection | null {
    if (ids.length === 0) {
        return null;
    }
    const found = held ? ids.indexOf(held.id) : 0;
    const index = found >= 0 ? found : Math.min(held.index, ids.length - 1);
    return { id: ids[index], index };
}

/** where a key takes the selection, null for a key the list does not use */
export function moveSelection(ids: string[], current: string, key: string): Selection | null {
    const at = ids.indexOf(current);
    const to: Record<string, number> = {
        ArrowUp: at - 1,
        ArrowDown: at + 1,
        Home: 0,
        End: ids.length - 1,
    };
    if (!(key in to) || ids.length === 0) {
        return null;
    }
    const index = Math.max(0, Math.min(to[key], ids.length - 1));
    return { id: ids[index], index };
}

/** the rule column's heading, null when no question quotes a rule */
export function ruleHeading(e: ResearchExperiment): string | null {
    if (!e.questions.some((q) => q.rule)) {
        return null;
    }
    return e.signed ? "Rule, signed before the run" : "Rule";
}

/** a quote that was not found is never shown as the rule, and which of the two failed is not said */
export function showsQuotes(q: ResearchQuestion): boolean {
    return q.errors.length === 0;
}

export type RuleKind = "signed" | "now";
export type RuleVersion = { kind: RuleKind; label: string; passages: ResearchPassage[] };

/** passages holding the text of one version */
export function passageBlocks(passages: ResearchPassage[], kind: RuleKind): ResearchPassage[] {
    return kind === "signed" ? passages.map((p) => ({ ...p, text: p.signedtext ?? p.text })) : passages;
}

/** the rule's whole text: as signed and as it is now when it changed, else the one there is */
export function ruleVersions(e: ResearchExperiment): RuleVersion[] {
    if (e.rule.length === 0) {
        return [];
    }
    const version = (kind: RuleKind, label: string): RuleVersion => ({
        kind,
        label,
        passages: passageBlocks(e.rule, kind),
    });
    if (e.signed && e.rulecheck === "changed") {
        return [version("signed", "As signed"), version("now", "As it is now")];
    }
    return [e.signed && e.rulecheck === "unchanged" ? version("signed", "The rule") : version("now", "The rule")];
}

/** the entry's errors, with a rule passage's added when nothing else says it: the rule's text is folded away */
export function entryErrors(e: ResearchExperiment): string[] {
    const extra = e.rule.map((p) => p.error).filter((m) => m && !e.errors.some((said) => said.includes(m)));
    return [...e.errors, ...new Set(extra)];
}

const FOLD_LINES = 8;
const FOLD_CHARS = 600;

/**
 * a long text as what stays on show and what opens under it, cut at a line end so no line or table row is split:
 * head + "\n" + tail is the text; the first line always shows; tail is null for a short text
 */
export function foldText(text: string): { head: string; tail: string | null } {
    const lines = text.split("\n");
    let shown = 1;
    let length = lines[0].length;
    while (shown < Math.min(FOLD_LINES, lines.length) && length + 1 + lines[shown].length <= FOLD_CHARS) {
        length += 1 + lines[shown].length;
        shown++;
    }
    if (shown === lines.length) {
        return { head: text, tail: null };
    }
    return { head: lines.slice(0, shown).join("\n"), tail: lines.slice(shown).join("\n") };
}

/** a passage as prose and tables, so a table's columns can be set apart and scroll on their own */
export function textBlocks(text: string): { table: boolean; text: string }[] {
    const blocks: { table: boolean; lines: string[] }[] = [];
    for (const line of text.split("\n")) {
        const table = line.trimStart().startsWith("|");
        const last = blocks[blocks.length - 1];
        if (last?.table === table) {
            last.lines.push(line);
        } else {
            blocks.push({ table, lines: [line] });
        }
    }
    return blocks.map((b) => {
        const text = b.lines.join("\n");
        // a pre-wrap box does not draw its last newline, so a blank last line of prose needs one more
        return { table: b.table, text: !b.table && b.lines[b.lines.length - 1] === "" ? `${text}\n` : text };
    });
}

/** a file the ledger names, relative to its root or absolute */
export function absPath(root: string, file: string): string {
    return /^([\\/]|[A-Za-z]:)/.test(file) ? file : `${root.replace(/[\\/]+$/, "")}/${file}`;
}

export function gapText(gap: ResearchGap): string {
    const name = gap.file.split(/[\\/]/).pop();
    return `${gap.id} is in ${name} but not in the ledger`;
}
