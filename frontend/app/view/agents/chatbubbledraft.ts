// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The draft behind a board's + (docs/superpowers/specs/2026-12-09-board-draft-agent-design.md): + opens a chat window
// with an empty conversation and a composer, and no agent starts until the first message is sent. Each board keeps its
// own draft (its text and its Model/Effort pick for this one launch) while the window is folded; a draft with nothing in
// it is not kept, so the next + opens on New agent's defaults again.
//
// The draft's window takes part in the one-window-at-a-time rule as one more id in the open set (chatbubblestore.ts
// bubbleOpenAtom): `draft:<board key>`, which no agent id can be. Pure; chatbubbledraft.test.ts covers it.

import type { LaunchEffort, LaunchModel } from "./launchermodel";

export interface BoardDraft {
    text: string;
    model: LaunchModel;
    effort: LaunchEffort;
}

export type BoardDrafts = ReadonlyMap<string, BoardDraft>;

// a new draft: no text, Model and Effort at Default (Claude Code decides, as New agent's own default does)
export const NEW_DRAFT: BoardDraft = { text: "", model: "default", effort: "default" };

const DRAFT_PREFIX = "draft:";

/** Pure: the id of a board's draft window in the open set. */
export function draftWindowId(board: string): string {
    return DRAFT_PREFIX + board;
}

/** Pure: the board a draft window's id names, or null for an agent's id. */
export function draftBoardOf(id: string): string | null {
    return id.startsWith(DRAFT_PREFIX) ? id.slice(DRAFT_PREFIX.length) : null;
}

/** Pure: the key a board's draft keeps its attached files under (composerattachments.ts attachmentDraftsAtom). */
export function draftAttachKey(board: string): string {
    return "board-draft:" + board;
}

/** Pure: the board's draft, or a new one. */
export function draftOf(drafts: BoardDrafts, board: string): BoardDraft {
    return drafts.get(board) ?? NEW_DRAFT;
}

/** Pure: the drafts with `patch` applied to the board's. */
export function withDraft(drafts: BoardDrafts, board: string, patch: Partial<BoardDraft>): BoardDrafts {
    const next = new Map(drafts);
    next.set(board, { ...draftOf(drafts, board), ...patch });
    return next;
}

/** Pure: whether a draft holds something to send: text, or a file attached. A Model/Effort pick alone is no draft. */
export function draftHasContent(draft: BoardDraft | undefined, attachments: number): boolean {
    return attachments > 0 || (draft != null && draft.text.trim() !== "");
}

/** Pure: the drafts once the board's window folds: its draft goes when it holds nothing (its text was cleared), so the
 *  + wears no dot and the next opening starts on the defaults. The same map when nothing changes. */
export function foldedDrafts(drafts: BoardDrafts, board: string, attachments: number): BoardDrafts {
    if (!drafts.has(board) || draftHasContent(drafts.get(board), attachments)) {
        return drafts;
    }
    const next = new Map(drafts);
    next.delete(board);
    return next;
}

/** Pure: the drafts with the board's taken out (it was sent). */
export function withoutDraft(drafts: BoardDrafts, board: string): BoardDrafts {
    if (!drafts.has(board)) {
        return drafts;
    }
    const next = new Map(drafts);
    next.delete(board);
    return next;
}
