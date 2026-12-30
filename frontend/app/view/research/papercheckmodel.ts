// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the paper check shows: a paper's state, the overclaim count the strip and the Overview card share, the sentences an
// entry lists, which button is the accent one, and the words beside a result.

import { dayMonthTime } from "./ledgertime";

export type CheckState = "never" | "checking" | "clean" | "reported" | "failed" | "stopped" | "unavailable";

export type ListedSentence = { paper: ResearchPaper; sentence: ResearchSentence };

const isReported = (s: ResearchSentence) => !s.fine && !s.ignored;

// one sentence held against two limits is two records
const sentenceId = (s: ResearchSentence) => `${s.line}\n${s.quote}`;

const reportedIn = (paper: ResearchPaper): number =>
    new Set((paper.result?.sentences ?? []).filter(isReported).map(sentenceId)).size;

export function reportedTotal(papers: ResearchPaper[]): number {
    return papers.reduce((sum, p) => sum + reportedIn(p), 0);
}

export function overclaims(n: number): string {
    return `${n} ${n === 1 ? "overclaim" : "overclaims"}`;
}

export function checkState(paper: ResearchPaper): CheckState {
    // before the error: a paper that goes missing while its check runs still has to be stopped
    if (paper.running) {
        return "checking";
    }
    if (paper.error) {
        return "unavailable";
    }
    if (paper.lastend === "failed" || paper.lastend === "stopped") {
        return paper.lastend;
    }
    if (paper.result == null) {
        return "never";
    }
    return reportedIn(paper) > 0 ? "reported" : "clean";
}

export function isStale(paper: ResearchPaper): boolean {
    return (paper.result?.changed.length ?? 0) > 0;
}

/** the one paper whose button is the accent one: the first out of date or never checked that can be started */
export function accentPaper(papers: ResearchPaper[]): string | null {
    const next = papers.find((p) => !p.error && !p.running && (p.result == null || isStale(p)));
    return next?.path ?? null;
}

function listed(parts: string[]): string {
    return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** why a result no longer holds, or null when it does. The time is when the check read the texts. */
export function outOfDate(result: ResearchCheckResult, now = Date.now()): string | null {
    if (result.changed.length === 0) {
        return null;
    }
    return `Out of date: ${listed(result.changed)} changed after ${dayMonthTime(result.startts, now)}`;
}

/** when the oldest out-of-date result was read, or null when none is out of date */
export function staleSince(papers: ResearchPaper[]): number | null {
    const stale = papers.filter(isStale).map((p) => p.result.startts);
    return stale.length > 0 ? Math.min(...stale) : null;
}

/** what a result does not cover */
export function notes(result: ResearchCheckResult): string[] {
    const out: string[] = [];
    if (result.leftout > 0) {
        out.push(`${result.leftout} left out: not found in the paper`);
    }
    if (result.notread.length > 0) {
        out.push(`Not checked: ${result.notread.join(", ")}`);
    }
    if (result.skipped.length > 0) {
        const why = result.skipped.length === 1 ? "it has an error" : "they have errors";
        out.push(`Not checked against ${result.skipped.join(", ")}: ${why}`);
    }
    return out;
}

/** the sentences resting on an entry or breaking its rule or limit: reported ones first, ignored ones apart */
export function sentencesFor(
    papers: ResearchPaper[],
    id: string
): { shown: ListedSentence[]; ignored: ListedSentence[] } {
    const all = papers.flatMap((paper) =>
        (paper.result?.sentences ?? [])
            .filter((s) => s.restson === id || s.breaks === id)
            .map((sentence) => ({ paper, sentence }))
    );
    const open = all.filter((l) => !l.sentence.ignored);
    return {
        shown: [...open.filter((l) => !l.sentence.fine), ...open.filter((l) => l.sentence.fine)],
        ignored: all.filter((l) => l.sentence.ignored),
    };
}

const AGAINST: Record<string, (id: string) => string> = {
    rule: (id) => `Rule of ${id}`,
    allowed: (id) => `Allowed sentence of ${id}`,
    forbidden: (id) => `Must not be written, ${id}`,
    limit: (id) => `Limit of ${id}`,
    pending: (id) => `${id} has no result yet`,
};

export function againstLabel(s: ResearchSentence): string {
    return AGAINST[s.againstkind]?.(s.breaks) ?? s.breaks;
}
