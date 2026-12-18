// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The talk phase's switch at the top of the rail's Brainstorm tab: Question · Decided N · Boards N
// (docs/superpowers/specs/2026-12-17-decided-in-rail-design.md). Pure, so the store (agentrailstore.ts) and the pane
// (railbrainstormpane.tsx) read it the same way. No imports, so either may use it without a cycle.

export type TalkTab = "question" | "decided" | "boards";

/** What the switch keeps per agent: the brainstorm it was set for (`path`), the view, and the question the person had in
 *  front of them when they last left Question (`seen`, its number; null for none), which the Question dot compares with. */
export type TalkTabState = { path: string | null; view: TalkTab; seen: number | null };

export const TALK_TAB_START: TalkTabState = { path: null, view: "question", seen: null };

// the state for the brainstorm at `path`: another brainstorm on the same agent starts over on Question
function forPath(st: TalkTabState, path: string): TalkTabState {
    return st.path === path ? st : { ...TALK_TAB_START, path };
}

/** Pure: the view the switch shows for the brainstorm at `path`. */
export function talkTabView(st: TalkTabState, path: string): TalkTab {
    return forPath(st, path).view;
}

/** Pure: whether the switch's Question option carries the dot: another view shows and the question now open (`question`,
 *  its number; null while none is) is not the one the person left. A new question never switches the view; the dot is
 *  how it says one came. */
export function talkTabDot(st: TalkTabState, path: string, question: number | null): boolean {
    const cur = forPath(st, path);
    return cur.view !== "question" && question != null && question !== cur.seen;
}

/** Pure: the state once the person picks `view` with question `question` open. Leaving Question, or coming back to it,
 *  takes that question as seen; going from Decided to Boards leaves `seen` as it was, so the dot stays. */
export function pickTalkTab(st: TalkTabState, path: string, view: TalkTab, question: number | null): TalkTabState {
    const cur = forPath(st, path);
    const seen = view === "question" || cur.view === "question" ? question : cur.seen;
    return { path, view, seen };
}

/** Pure: the state once a door asks for the question (Chat's line, the `b` key, the header, the tree's chip, Jarvis's
 *  links, the rail opening on a first question): Question shows, which clears the dot. The path stays: a door knows the
 *  agent, not its brainstorm, and a brainstorm the state was not set for starts on Question anyway. */
export function showTalkQuestion(st: TalkTabState): TalkTabState {
    return st.view === "question" ? st : { ...st, view: "question" };
}

/** The keys that pick a view while the tab has the keyboard. */
export const TALK_TAB_KEYS: Record<string, TalkTab> = { "1": "question", "2": "decided", "3": "boards" };
