// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The pure half of docreview.ts: how an ask is read as a review (the convention is described there). No jotai and no
// store, so the Chat model (chatdocreview.ts) and the phone's bundle (remoteprojectors.ts) reach it without them;
// docreview.ts re-exports all of it, so its other importers do not change.

import type { AgentAskQuestion } from "./agentsviewmodel";

export const DOC_REVIEW_HEADERS = { spec: "Spec review", plan: "Plan review", doc: "Doc review" } as const;

export type DocReviewKind = keyof typeof DOC_REVIEW_HEADERS;

// what the path names: a markdown document, a design-local canvas board (.dc.html), or a LaTeX source
export type DocReviewDoc = "markdown" | "canvas" | "latex";

export interface DocReview {
    kind: DocReviewKind;
    path: string;
    doc: DocReviewDoc;
    intro: string[];
    items: string[];
    approveIndex: number;
    requestIndex: number;
    // a Doc review's `Pages: N` line: the page count the PDF tab warns past
    pageLimit?: number;
}

const ITEM_PREFIX = "- ";
const REQUEST_LABEL = "request changes";
const RECOMMENDED = /\s*\(recommended\)\s*/i;
const PAGES_LINE = /^pages:\s*([1-9]\d*)$/i;
const MARKDOWN: [RegExp, DocReviewDoc] = [/\.md$/i, "markdown"];
// which files each header may name: a Doc review reads papers and notes, the other two read specs and mockups
const DOC_PATH: Record<DocReviewKind, [RegExp, DocReviewDoc][]> = {
    spec: [MARKDOWN, [/\.dc\.html$/i, "canvas"]],
    plan: [MARKDOWN, [/\.dc\.html$/i, "canvas"]],
    doc: [MARKDOWN, [/\.tex$/i, "latex"]],
};

const kindOf = (header: string | undefined): DocReviewKind | null => {
    const h = header?.trim().toLowerCase();
    return (
        (Object.keys(DOC_REVIEW_HEADERS) as DocReviewKind[]).find((k) => DOC_REVIEW_HEADERS[k].toLowerCase() === h) ??
        null
    );
};

// Takes the questions alone, readonly, so the live ask (an `AgentAsk`) and an answered ask in the transcript (its
// `AskQuestionDetail[]`) both pass.
export function parseDocReview(ask: { questions: readonly AgentAskQuestion[] } | undefined): DocReview | null {
    const qs = ask?.questions ?? [];
    if (qs.length !== 1) {
        return null;
    }
    const kind = kindOf(qs[0].header);
    if (!kind) {
        return null;
    }
    const lines = qs[0].question
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
    const path = (lines[0] ?? "").replace(/^`|`$/g, "");
    const doc = DOC_PATH[kind].find(([re]) => re.test(path))?.[1];
    if (!doc) {
        return null;
    }
    const all = lines.slice(1);
    // the page limit is a line of its own, kept out of the intro; only a Doc review has one
    const pagesAt = kind === "doc" ? all.findIndex((l) => !l.startsWith(ITEM_PREFIX) && PAGES_LINE.test(l)) : -1;
    const pageLimit = pagesAt < 0 ? undefined : Number(PAGES_LINE.exec(all[pagesAt])?.[1]);
    const rest = pagesAt < 0 ? all : all.filter((_, i) => i !== pagesAt);
    const firstItem = rest.findIndex((l) => l.startsWith(ITEM_PREFIX));
    const introLines = firstItem < 0 ? rest : rest.slice(0, firstItem);
    const items = rest.filter((l) => l.startsWith(ITEM_PREFIX)).map((l) => l.slice(ITEM_PREFIX.length).trim());
    const labels = (qs[0].options ?? []).map((o) => o.label.replace(RECOMMENDED, " ").trim().toLowerCase());
    const requestIndex = labels.findIndex((l) => l.startsWith(REQUEST_LABEL));
    const approveIndex = labels.findIndex((_, i) => i !== requestIndex);
    const review: DocReview = { kind, path, doc, intro: introLines, items, approveIndex, requestIndex };
    if (pageLimit != null) {
        review.pageLimit = pageLimit;
    }
    return review;
}
