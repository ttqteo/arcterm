// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    endedBody,
    endedNotice,
    markRead,
    markUnread,
    noticeNeedsWhole,
    noticeRoute,
    viewingCouncil,
} from "./councilnotify";

const council = (over: Partial<Council> = {}): Council => ({
    id: "c1",
    project: "/p",
    feature: "Pick a cache",
    experts: [],
    state: "running",
    round: 2,
    tokens: 0,
    calls: 0,
    created: 1,
    updated: 2,
    ...over,
});
const summary = (over: Partial<CouncilSummary> = {}): CouncilSummary => ({
    text: "Use Redis. It is faster.",
    directions: [],
    outcomes: {},
    at: 3,
    ...over,
});

describe("endedNotice", () => {
    it("fires once on running → done, with the answer as its body", () => {
        const next = council({ state: "done", summary: summary({ answer: "Use Redis for the cache." }) });
        expect(endedNotice(council(), next, false)).toEqual({
            title: "Council done",
            body: "Use Redis for the cache.",
        });
        expect(endedNotice(next, next, false)).toBeNull();
    });

    it("fires from waiting on you, and names stopped", () => {
        const next = council({ state: "stopped" });
        expect(endedNotice(council({ state: "awaiting-you" }), next, false)?.title).toBe("Council stopped");
    });

    it("falls back to the summary's first sentence when there is no answer", () => {
        const next = council({ state: "done", summary: summary() });
        expect(endedNotice(council(), next, false)?.body).toBe("Use Redis.");
    });

    it("falls back to the error, and says Council failed", () => {
        const next = council({ state: "failed", error: "the coordinator timed out" });
        expect(endedNotice(council(), next, false)).toEqual({
            title: "Council failed",
            body: "the coordinator timed out",
        });
    });

    it("keeps a body when there is neither a summary nor an error", () => {
        expect(endedNotice(council(), council({ state: "done" }), false)?.body).toBe("Pick a cache");
    });

    it("says nothing on the first load, while the person is looking, or for a state that is not an end", () => {
        const done = council({ state: "done" });
        expect(endedNotice(undefined, done, false)).toBeNull();
        expect(endedNotice(council(), done, true)).toBeNull();
        expect(endedNotice(council(), council({ state: "awaiting-you" }), false)).toBeNull();
        expect(endedNotice(council({ state: "not-run" }), council(), false)).toBeNull();
    });
});

// The council list is brief: council.Brief (pkg/council/brief.go) keeps a summary's answer whole and cuts its text to the
// first 1,000 runes. councilnotifysync.tsx reads useCouncils("") and takes the body from that row, unless the row has no
// answer and a text (noticeNeedsWhole), when it reads the whole council. Same rule here.
const BRIEF_TEXT_RUNES = 1000;
const briefOf = (c: Council): Council =>
    c.summary == null
        ? c
        : { ...c, summary: { ...c.summary, text: [...c.summary.text].slice(0, BRIEF_TEXT_RUNES).join("") } };

describe("endedNotice on a brief council", () => {
    const ended = (text: string, answer?: string) => council({ state: "done", summary: summary({ text, answer }) });

    // title and body of the same ending, read from the whole council and from its brief row
    const both = (next: Council) => ({
        whole: endedNotice(council(), next, false),
        brief: endedNotice(council(), briefOf(next), false),
    });

    it("gives the answer whole, whatever the text", () => {
        const answer = "Use Redis for the cache, and keep the keys short. ".repeat(40); // far over the cut
        const { whole, brief } = both(ended("x".repeat(5000), answer));
        expect(whole?.body).toBe(answer.trim());
        expect(brief).toEqual(whole);
    });

    it("reads the first line of the text when there is no answer, past a fence or a heading", () => {
        for (const text of [
            "Use Redis. It is faster.",
            "```ts\nconst cache = redis();\n```\n\nUse Redis. It is faster than the rest.",
            "# Verdict\n\n## Cache\n\n> Use Redis for the cache. It is faster.",
            "- **Use Redis** for the cache. More below.",
        ]) {
            const { whole, brief } = both(ended(text));
            expect(whole?.body).not.toBe("Pick a cache");
            expect(brief).toEqual(whole);
        }
    });

    it("reads the same line when the text is longer than the cut", () => {
        const text =
            "```\nnotes\n```\n\nUse Redis for the cache. " + "It is faster, and the keys stay short. ".repeat(200);
        expect([...text].length).toBeGreaterThan(BRIEF_TEXT_RUNES);
        expect(briefOf(ended(text)).summary?.text).toHaveLength(BRIEF_TEXT_RUNES);
        const { whole, brief } = both(ended(text));
        expect(whole?.body).toBe("notes"); // a fence's lines are skipped only by their ``` rows
        expect(brief).toEqual(whole);
        const plain = "Use Redis for the cache. " + "It is faster, and the keys stay short. ".repeat(200);
        expect(both(ended(plain)).whole?.body).toBe("Use Redis for the cache.");
        expect(both(ended(plain)).brief).toEqual(both(ended(plain)).whole);

        // one long line with no end of sentence: both cut it to a short line the same way
        const run = "word ".repeat(600);
        expect(both(ended(run)).brief).toEqual(both(ended(run)).whole);
    });

    it("cuts by character, never in the middle of one", () => {
        const text = "Dùng Redis cho bộ nhớ đệm. " + "Nhanh hơn hẳn. ".repeat(200);
        const cut = briefOf(ended(text)).summary?.text ?? "";
        expect([...cut]).toHaveLength(BRIEF_TEXT_RUNES);
        expect(both(ended(text)).brief).toEqual(both(ended(text)).whole);
    });

    it("falls back to the error and the feature as it does for a whole council", () => {
        const failed = council({ state: "failed", error: "the coordinator timed out" });
        expect(endedNotice(council(), briefOf(failed), false)).toEqual(endedNotice(council(), failed, false));
        const bare = council({ state: "done" });
        expect(endedNotice(council(), briefOf(bare), false)).toEqual(endedNotice(council(), bare, false));
    });
});

// The toast's line can lie past the brief row's cut (spec 2026-12-10-large-answers-fixups, decision 4): the row then says
// "no line", and the sync reads the whole council for the body.
describe("a brief row whose toast line lies past the cut", () => {
    const sentence = "Use Redis for the cache. It is faster.";
    // 1,800 runes of lines that strip to nothing, then the sentence: the cut keeps only the lines that say nothing
    const quotes = "> \n".repeat(600);
    const ended = (text: string, answer?: string) => council({ state: "done", summary: summary({ text, answer }) });

    it("needs the whole council, and the whole council's body is that sentence", () => {
        const whole = ended(quotes + sentence);
        const row = briefOf(whole);
        expect([...whole.summary!.text].length).toBeGreaterThan(BRIEF_TEXT_RUNES);
        expect(noticeNeedsWhole(row)).toBe(true);
        expect(endedBody(whole)).toBe("Use Redis for the cache.");
        // the rule is the notice's own: the whole council's notice reads the same body
        expect(endedNotice(council(), whole, false)?.body).toBe(endedBody(whole));
        // the cut row alone falls to the feature, which is what the toast showed before the whole read
        expect(endedNotice(council(), row, false)?.body).toBe("Pick a cache");
    });

    it("needs it when the cut leaves nothing but white space", () => {
        const row = briefOf(ended("\n".repeat(BRIEF_TEXT_RUNES + 100) + sentence));
        expect(row.summary?.text.trim()).toBe("");
        expect(noticeNeedsWhole(row)).toBe(true);
    });

    it("needs it for any row with text and no answer, a whole one too", () => {
        expect(noticeNeedsWhole(ended(sentence))).toBe(true);
        expect(noticeNeedsWhole(ended(sentence, "   "))).toBe(true);
    });

    it("does not need it with an answer, which a brief row keeps whole", () => {
        expect(noticeNeedsWhole(briefOf(ended(quotes + sentence, "Use Redis for the cache.")))).toBe(false);
    });

    it("does not need it with no summary or no text, where the whole council says nothing more", () => {
        expect(noticeNeedsWhole(council({ state: "failed", error: "the coordinator timed out" }))).toBe(false);
        expect(noticeNeedsWhole(ended(""))).toBe(false);
    });
});

describe("noticeRoute", () => {
    const notice = { title: "Council done", body: "Use Redis." };

    it("toasts and marks unread with toasts on", () => {
        expect(noticeRoute(notice, true)).toEqual({ toast: true, unread: true });
    });

    it("keeps the unread dot but no toast with toasts off", () => {
        expect(noticeRoute(notice, false)).toEqual({ toast: false, unread: true });
    });

    it("does nothing without a notice", () => {
        expect(noticeRoute(null, true)).toEqual({ toast: false, unread: false });
        expect(noticeRoute(null, false)).toEqual({ toast: false, unread: false });
    });
});

describe("viewingCouncil", () => {
    it("is the Agent surface on that council's Discussion or Summary, and not on Setup", () => {
        expect(viewingCouncil("agent", "council", "discussion", "c1", "c1")).toBe(true);
        expect(viewingCouncil("agent", "council", "summary", "c1", "c1")).toBe(true);
        expect(viewingCouncil("agent", "council", "setup", "c1", "c1")).toBe(false);
        expect(viewingCouncil("agent", "council", "summary", "c2", "c1")).toBe(false);
        expect(viewingCouncil("agent", "terminal", "summary", "c1", "c1")).toBe(false);
        expect(viewingCouncil("cockpit", "council", "summary", "c1", "c1")).toBe(false);
    });

    it("is Conversations' council view on Library with that council open, on any of its views", () => {
        const council = { tab: "conversations", conv: "council", selected: "c1" };
        expect(viewingCouncil("library", "terminal", "discussion", null, "c1", council)).toBe(true);
        expect(viewingCouncil("library", "terminal", "map", null, "c1", council)).toBe(true);
        // Agent's own selection does not make Library's council seen, nor the other way round
        expect(viewingCouncil("library", "council", "summary", "c1", "c2", council)).toBe(false);
        expect(viewingCouncil("agent", "council", "summary", null, "c1", council)).toBe(false);
    });

    it("is not Library on another tab, on the list or another view, or with no Library state given", () => {
        const at = (tab: string, conv: string, selected: string | null) =>
            viewingCouncil("library", "terminal", "summary", null, "c1", { tab, conv, selected });
        expect(at("canvases", "council", "c1")).toBe(false);
        expect(at("boards", "council", "c1")).toBe(false);
        // the list, a session, a run or a pair showing, whatever council was left selected
        for (const conv of ["list", "session", "run", "pair"]) {
            expect(at("conversations", conv, "c1")).toBe(false);
        }
        expect(at("conversations", "council", null)).toBe(false);
        expect(viewingCouncil("library", "terminal", "summary", null, "c1")).toBe(false);
    });

    it("is not a council open in Library while another surface shows", () => {
        expect(
            viewingCouncil("jarvis", "terminal", "summary", null, "c1", {
                tab: "conversations",
                conv: "council",
                selected: "c1",
            })
        ).toBe(false);
    });
});

describe("markUnread and markRead", () => {
    it("add and remove an id without changing the set they were given", () => {
        const empty: ReadonlySet<string> = new Set();
        const one = markUnread(empty, "a");
        expect([...empty]).toEqual([]);
        expect([...one]).toEqual(["a"]);
        const none = markRead(one, "a");
        expect([...one]).toEqual(["a"]);
        expect([...none]).toEqual([]);
    });

    it("hand back the same set when there is nothing to change", () => {
        const one: ReadonlySet<string> = new Set(["a"]);
        expect(markUnread(one, "a")).toBe(one);
        expect(markRead(one, "b")).toBe(one);
    });
});
