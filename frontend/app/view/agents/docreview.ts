// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The lead asks for approval of its spec, and of its round-2 plan, as an ordinary ask under a known header
// (pkg/jarvis/leadprompt.go): one question whose first line is the document's path, before "- " lines that
// each name a decision or finding; a Spec review settled by a mockup names the mockup's .dc.html board instead.
// That ask opens as a review dialog; an ask that misses the convention stays an ordinary question.
//
// A worker agent that finishes a section of a paper (.tex) or a note (.md) asks a `Doc review` under the same
// convention; it opens as the review view that replaces the agent's terminal, never as the dialog.

import { atom, type PrimitiveAtom } from "jotai";
import type { AgentVM } from "./agentsviewmodel";
import { parseDocReview } from "./docreviewparse";

// the parsing is the pure docreviewparse.ts (no jotai, so Chat's model and the phone's bundle reach it); re-exported
// here so every other importer keeps reading it from docreview.ts
export { DOC_REVIEW_HEADERS, parseDocReview } from "./docreviewparse";
export type { DocReview, DocReviewDoc, DocReviewKind } from "./docreviewparse";

const NUMBERED_ITEM = /^(\d+):\s+(\S[\s\S]*)$/;

export interface FocusItem {
    n: number | null;
    text: string;
}

// A focus item that starts `<n>:` is the agent's reply to its own comment n, and renders as a numbered line; any
// other (`§5.2: rewritten`, `5.: tightened`) is a chip.
export function focusItem(item: string): FocusItem {
    const m = NUMBERED_ITEM.exec(item);
    return m ? { n: Number(m[1]), text: m[2].trim() } : { n: null, text: item };
}

// the id of the agent whose doc-review ask the dialog shows; null = closed
export const docReviewAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

// askIds that already auto-opened this session, so closing the dialog keeps it closed
export const autoOpenedAskIdsAtom = atom<Set<string>>(new Set<string>()) as PrimitiveAtom<Set<string>>;

export function shouldAutoOpen(input: {
    surface: string;
    focusedId: string | undefined;
    agent: AgentVM | undefined;
    opened: Set<string>;
    editable: boolean;
}): boolean {
    const { surface, focusedId, agent, opened, editable } = input;
    if (surface !== "agent" || editable || !agent || agent.id !== focusedId) {
        return false;
    }
    const askId = agent.ask?.askId;
    return !!askId && !opened.has(askId) && parseDocReview(agent.ask) != null;
}
