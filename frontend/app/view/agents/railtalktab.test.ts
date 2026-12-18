// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { pickTalkTab, showTalkQuestion, TALK_TAB_START, talkTabDot, talkTabView } from "./railtalktab";

const P = "/p/.superpowers/brainstorm/t/brainstorm.json";
const OTHER = "/p/.superpowers/brainstorm/u/brainstorm.json";

describe("the talk phase's switch", () => {
    it("starts on Question, with no dot", () => {
        expect(talkTabView(TALK_TAB_START, P)).toBe("question");
        expect(talkTabDot(TALK_TAB_START, P, 3)).toBe(false);
    });

    it("keeps the view the person picks while the question stays the same, with no dot", () => {
        const st = pickTalkTab(TALK_TAB_START, P, "decided", 3);
        expect(talkTabView(st, P)).toBe("decided");
        expect(talkTabDot(st, P, 3)).toBe(false);
    });

    it("does not switch on a new question, and dots Question until the person opens it", () => {
        const st = pickTalkTab(TALK_TAB_START, P, "decided", 3);
        expect(talkTabView(st, P)).toBe("decided");
        expect(talkTabDot(st, P, 4)).toBe(true);
        // to Boards: still not seen
        const boards = pickTalkTab(st, P, "boards", 4);
        expect(talkTabDot(boards, P, 4)).toBe(true);
        // Question opened: seen, and leaving again keeps no dot
        const back = pickTalkTab(boards, P, "question", 4);
        expect(talkTabDot(back, P, 4)).toBe(false);
        expect(talkTabDot(pickTalkTab(back, P, "decided", 4), P, 4)).toBe(false);
    });

    it("dots no question while the agent writes (none is open), and the next one once it lands", () => {
        const st = pickTalkTab(TALK_TAB_START, P, "decided", null);
        expect(talkTabDot(st, P, null)).toBe(false);
        expect(talkTabDot(st, P, 1)).toBe(true);
    });

    it("shows Question when a door asks for it, which clears the dot", () => {
        const st = pickTalkTab(TALK_TAB_START, P, "boards", 3);
        const door = showTalkQuestion(st);
        expect(talkTabView(door, P)).toBe("question");
        expect(talkTabDot(door, P, 4)).toBe(false);
        expect(showTalkQuestion(door)).toBe(door);
    });

    it("starts another brainstorm on the same agent on Question", () => {
        const st = pickTalkTab(TALK_TAB_START, P, "decided", 3);
        expect(talkTabView(st, OTHER)).toBe("question");
        expect(talkTabDot(st, OTHER, 1)).toBe(false);
        // picking in the new one forgets the old one
        const next = pickTalkTab(st, OTHER, "boards", 1);
        expect(next).toEqual({ path: OTHER, view: "boards", seen: 1 });
    });
});
