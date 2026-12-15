// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentPart, ChatItem } from "../agents/chatmodel";
import {
    ASK_AFTER_MS,
    askDecision,
    FRESH_MS,
    isFresh,
    LONG_REPLY_WORDS,
    markArrivals,
    markLabel,
    markSentence,
    matchStudy,
    noteDraw,
    OWED_REPLY_MS,
    PENDING_LIFE_MS,
    replyWorthStudy,
    sameTargets,
    studyTargets,
    turnToolSteps,
    wakeAt,
    WORK_TURN_TOOLS,
} from "./chatstudy";
import { tipById } from "./studytips";

const you = (key: string, text: string): ChatItem => ({ kind: "you", key, text });
const agent = (key: string, ...texts: string[]): ChatItem => ({
    kind: "agent",
    key,
    parts: texts.map((text) => ({ kind: "prose" as const, text })),
});
const note = (over: Partial<StudyNote> & Pick<StudyNote, "key" | "kind">): StudyNote => ({
    session: "s1",
    ts: 1_000_000,
    state: "done",
    ...over,
});
// a stand-in for studyKey, which is async: what matters here is that one text has one key
const keyOf = (text: string) => `k:${text}`;

describe("studyTargets", () => {
    it("names a message you typed by its text, and a reply by its last prose", () => {
        const items = [you("you:0", "can you check this"), agent("agent:1", "First I looked.", "It is fixed.")];
        expect(studyTargets(items)).toEqual([
            { itemKey: "you:0", role: "you", text: "can you check this" },
            { itemKey: "agent:1", role: "reply", text: "It is fixed." },
        ]);
    });

    it("leaves out a command, arcterm's own note and a blank message", () => {
        const items: ChatItem[] = [
            { kind: "you", key: "you:0", command: "/compact" },
            { kind: "you", key: "you:1", text: "switch", switchNote: true },
            you("you:2", "   "),
        ];
        expect(studyTargets(items)).toEqual([]);
    });

    it("leaves out a reply still being written and one with no prose", () => {
        const live: ChatItem = { kind: "agent", key: "agent:1", parts: [{ kind: "prose", text: "wait", live: true }] };
        const quiet: ChatItem = {
            kind: "agent",
            key: "agent:3",
            parts: [{ kind: "work", work: {} as never }],
        };
        expect(studyTargets([live, quiet])).toEqual([]);
    });

    it("takes the last prose even when work follows it", () => {
        const item: ChatItem = {
            kind: "agent",
            key: "agent:1",
            parts: [
                { kind: "prose", text: "early" },
                { kind: "prose", text: "final answer" },
                { kind: "work", work: { actions: [] } as never },
            ],
        };
        expect(studyTargets([item])).toEqual([{ itemKey: "agent:1", role: "reply", text: "final answer" }]);
    });

    // a turn whose work stretches hold `steps` tool steps in all, split over two stretches, ending in `reply`
    const turn = (steps: number, reply: string): ChatItem => {
        const first = Math.floor(steps / 2);
        const stretch = (n: number) => ({ kind: "work" as const, work: { actions: Array(n).fill({}) } as never });
        return {
            kind: "agent",
            key: "agent:1",
            parts: [
                stretch(first),
                { kind: "prose", text: "between" },
                stretch(steps - first),
                { kind: "prose", text: reply },
            ],
        };
    };

    it(`keeps the reply of an answer, a turn of fewer than ${WORK_TURN_TOOLS} tool steps`, () => {
        const answer = turn(WORK_TURN_TOOLS - 1, "It is fixed.") as { parts: AgentPart[] };
        expect(turnToolSteps(answer.parts)).toBe(WORK_TURN_TOOLS - 1);
        expect(studyTargets([answer as ChatItem])).toHaveLength(1);
    });

    it(`leaves out a work turn's short reply (${WORK_TURN_TOOLS} tool steps or more, ${LONG_REPLY_WORDS} words or fewer)`, () => {
        expect(studyTargets([turn(WORK_TURN_TOOLS, "Done. The build is green.")])).toEqual([]);
        expect(studyTargets([turn(30, Array(LONG_REPLY_WORDS).fill("word").join(" "))])).toEqual([]);
    });

    it(`keeps a work turn's reply of more than ${LONG_REPLY_WORDS} words`, () => {
        const long = Array(LONG_REPLY_WORDS + 1)
            .fill("word")
            .join(" ");
        expect(studyTargets([turn(30, long)])).toEqual([{ itemKey: "agent:1", role: "reply", text: long }]);
    });
});

describe("replyWorthStudy", () => {
    it("counts words as runs of non-space, across lines", () => {
        const words = (n: number) => Array(n).fill("w").join("\n ");
        expect(replyWorthStudy(WORK_TURN_TOOLS, words(LONG_REPLY_WORDS))).toBe(false);
        expect(replyWorthStudy(WORK_TURN_TOOLS, words(LONG_REPLY_WORDS + 1))).toBe(true);
        expect(replyWorthStudy(0, "")).toBe(true);
    });
});

describe("isFresh", () => {
    it("is a note that arrived while Chat was open, and not one read back with the session", () => {
        expect(isFresh(100_000, 100_000 + FRESH_MS - 1)).toBe(true);
        expect(isFresh(100_000, 100_000 + FRESH_MS)).toBe(false);
        // a clock a little behind the note's own is fresh as well
        expect(isFresh(100_000, 99_000)).toBe(true);
    });
});

describe("markArrivals", () => {
    it("calls every reply of the first match history, and only a new last reply after it an arrival", () => {
        const seen = new Map<string, boolean>();
        markArrivals(seen, true, ["agent:1", "agent:3"], "agent:3");
        expect([...seen]).toEqual([
            ["agent:1", false],
            ["agent:3", false],
        ]);
        // a reply that ends while Chat is open is the new last one
        markArrivals(seen, false, ["agent:1", "agent:3", "agent:5"], "agent:5");
        expect(seen.get("agent:5")).toBe(true);
        // history read in later is not an arrival, and a reply keeps the verdict it got first
        markArrivals(seen, false, ["agent:0", "agent:1", "agent:3", "agent:5", "agent:7"], "agent:7");
        expect(seen.get("agent:0")).toBe(false);
        expect(seen.get("agent:5")).toBe(true);
        expect(seen.get("agent:7")).toBe(true);
    });

    it("reads the same when run twice over one match, as a render run twice does", () => {
        const seen = new Map<string, boolean>();
        markArrivals(seen, true, ["agent:1"], "agent:1");
        markArrivals(seen, false, ["agent:1", "agent:3"], "agent:3");
        markArrivals(seen, false, ["agent:1", "agent:3"], "agent:3");
        expect([...seen]).toEqual([
            ["agent:1", false],
            ["agent:3", true],
        ]);
    });
});

describe("sameTargets", () => {
    it("holds while the same messages are there with the same text, and not when one changed or came", () => {
        const a = studyTargets([you("you:0", "hello there friend"), agent("agent:1", "Hi.")]);
        const b = studyTargets([you("you:0", "hello there friend"), agent("agent:1", "Hi.")]);
        expect(sameTargets(a, b)).toBe(true);
        expect(sameTargets(a, studyTargets([you("you:0", "hello there friend"), agent("agent:1", "Hi!")]))).toBe(false);
        expect(sameTargets(a, studyTargets([you("you:0", "hello there friend")]))).toBe(false);
    });
});

describe("matchStudy", () => {
    const items = [
        you("you:0", "ok merge vào main đi"),
        agent("agent:1", "Merged."),
        you("you:2", "what happen if we keep it"),
        agent("agent:3", "Nothing breaks."),
    ];
    const match = (notes: StudyNote[], list: ChatItem[] = items) => matchStudy(studyTargets(list), keyOf, notes);

    it("matches your messages to notes by key and kind, and gives Listen to a reply that has a note", () => {
        const a = note({ key: "k:ok merge vào main đi", kind: "user", verdict: "vi" });
        const b = note({ key: "k:Nothing breaks.", kind: "reply", ts: 3_000 });
        const m = match([a, b]);
        expect(m.you.get("you:0")).toBe(a);
        // agent:1 follows the study message you:0, agent:3 has a reply note of its own
        expect([...m.replies]).toEqual([
            ["agent:1", 1_000_000],
            ["agent:3", 3_000],
        ]);
        // a reply's note is not drawn under a message that happens to share its key
        expect(m.you.has("you:2")).toBe(false);
    });

    it("gives Listen to a reply that follows a study message, whatever state its note is in", () => {
        const mine = note({ key: "k:what happen if we keep it", kind: "user", state: "pending", ts: 5_000 });
        const failed = note({ key: "k:Nothing breaks.", kind: "reply", state: "failed", ts: 6_000 });
        expect([...match([mine]).replies]).toEqual([["agent:3", 5_000]]);
        expect([...match([mine, failed]).replies]).toEqual([["agent:3", 6_000]]);
    });

    it("gives no Listen to a reply after a message sent with the toggle off", () => {
        const off = note({ key: "k:what happen if we keep it", kind: "mark", mark: "off" });
        expect(match([off]).replies.size).toBe(0);
    });

    it("matches a Reading note to your message like any other note of it", () => {
        const r = note({ key: "k:ok merge vào main đi", kind: "reading" });
        expect(match([r]).you.get("you:0")).toBe(r);
    });

    it("draws a mark over the message its note rides on, and not under a message with no note", () => {
        const on = note({ key: "k:ok merge vào main đi", kind: "user", mark: "on:Easy" });
        const m = match([on]);
        expect([...m.marks]).toEqual([["you:0", { label: "English only on · Easy", ts: 1_000_000 }]]);
    });

    it("draws the off mark from a note of kind mark, which holds no correction", () => {
        const off = note({ key: "k:what happen if we keep it", kind: "mark", mark: "off" });
        const m = match([off]);
        expect([...m.marks]).toEqual([["you:2", { label: "English only off", ts: 1_000_000 }]]);
        expect(m.you.size).toBe(0);
    });

    it("puts a mark over the first message that has its key, not over a repeat of it", () => {
        const twice = [you("you:0", "ok"), agent("agent:1", "yes"), you("you:2", "ok")];
        const on = note({ key: "k:ok", kind: "user", mark: "on:Medium" });
        expect([...match([on], twice).marks.keys()]).toEqual(["you:0"]);
    });

    it("draws the mark whatever the note's state, since it says what the toggle did, not what the correction did", () => {
        const failed = note({ key: "k:ok merge vào main đi", kind: "user", mark: "on:Easy", state: "failed" });
        expect(match([failed]).marks.get("you:0")?.label).toBe("English only on · Easy");
    });

    it("lets a note for a message that is not among the items draw nothing", () => {
        const gone = note({ key: "k:something older", kind: "user", mark: "on:Easy", verdict: "good" });
        const m = match([gone]);
        expect(m.you.size + m.replies.size + m.marks.size).toBe(0);
    });

    it("keeps the newest note when two share a key and a slot", () => {
        const old = note({ key: "k:ok merge vào main đi", kind: "user", ts: 10, verdict: "good" });
        const fresh = note({ key: "k:ok merge vào main đi", kind: "user", ts: 20, verdict: "vi" });
        expect(match([fresh, old]).you.get("you:0")).toBe(fresh);
    });

    describe("what is waited on", () => {
        it("wants a pending note of your message", () => {
            const p = note({ key: "k:ok merge vào main đi", kind: "user", state: "pending" });
            const m = match([p]);
            expect(m.wants).toEqual([
                {
                    id: "s1:k:ok merge vào main đi:user",
                    itemKey: "you:0",
                    kind: "user",
                    text: "ok merge vào main đi",
                    since: 1_000_000,
                    limit: PENDING_LIFE_MS,
                },
            ]);
        });

        it("wants nothing of a note that is done or failed", () => {
            const done = note({ key: "k:ok merge vào main đi", kind: "user", verdict: "good" });
            const failed = note({ key: "k:what happen if we keep it", kind: "user", state: "failed" });
            // the last reply is still owed its own note after a study message, failed or not: that is the next test
            expect(match([done, failed]).wants.filter((w) => w.kind === "user")).toEqual([]);
        });

        it("wants the last reply when your message before it was a study message and the reply has no note", () => {
            const mine = note({ key: "k:what happen if we keep it", kind: "user", verdict: "good", ts: 5_000 });
            const m = matchStudy(studyTargets(items), keyOf, [mine]);
            expect(m.wants).toEqual([
                {
                    id: "s1:k:Nothing breaks.:reply",
                    itemKey: "agent:3",
                    kind: "reply",
                    text: "Nothing breaks.",
                    since: 5_000,
                    limit: OWED_REPLY_MS,
                },
            ]);
        });

        it("wants no note of a reply that follows a message sent with the toggle off", () => {
            const off = note({ key: "k:what happen if we keep it", kind: "mark", mark: "off" });
            expect(match([off]).wants).toEqual([]);
            expect(match([]).wants).toEqual([]);
        });

        it("wants a pending reply note, and an older reply with no note is left alone", () => {
            const p = note({ key: "k:Nothing breaks.", kind: "reply", state: "pending", ts: 7_000 });
            const first = note({ key: "k:ok merge vào main đi", kind: "user", verdict: "good", ts: 1_000 });
            const second = note({ key: "k:what happen if we keep it", kind: "user", verdict: "good", ts: 6_000 });
            const m = matchStudy(studyTargets(items), keyOf, [first, second, p]);
            expect(m.wants.map((w) => w.id)).toEqual(["s1:k:Nothing breaks.:reply"]);
            expect(m.wants[0].since).toBe(7_000);
        });

        it("wants nothing of a reply that has its note", () => {
            const mine = note({ key: "k:what happen if we keep it", kind: "user", verdict: "good" });
            const done = note({ key: "k:Nothing breaks.", kind: "reply" });
            expect(match([mine, done]).wants).toEqual([]);
        });
    });
});

describe("askDecision", () => {
    const pending = (since: number) => ({
        id: "x",
        itemKey: "you:0",
        kind: "user" as const,
        text: "t",
        since,
        limit: PENDING_LIFE_MS,
    });

    it("waits for the mod, then asks once six seconds after the note was first drawn", () => {
        const w = pending(1_000);
        expect(askDecision(w, undefined, 1_100)).toBe("wait");
        expect(askDecision(w, 1_100, 1_100 + ASK_AFTER_MS - 1)).toBe("wait");
        expect(askDecision(w, 1_100, 1_100 + ASK_AFTER_MS)).toBe("ask");
    });

    it("counts the six seconds from when it was drawn, not from when it was made", () => {
        // a note made 50 s ago and drawn only now (the app was closed) still waits for the mod
        const w = pending(1_000);
        expect(askDecision(w, 51_000, 52_000)).toBe("wait");
        expect(askDecision(w, 51_000, 57_000)).toBe("ask");
    });

    it("gives up on a pending note that has outlived any call", () => {
        const w = pending(1_000);
        expect(askDecision(w, 1_000, 1_000 + PENDING_LIFE_MS)).toBe("ask");
        expect(askDecision(w, 1_000, 1_000 + PENDING_LIFE_MS + 1)).toBe("stale");
    });

    it("asks for a reply with no note only while its message is recent", () => {
        const w = { ...pending(1_000), kind: "reply" as const, limit: OWED_REPLY_MS };
        expect(askDecision(w, 100_000, 106_000)).toBe("ask");
        expect(askDecision(w, 100_000, 1_000 + OWED_REPLY_MS + 1)).toBe("stale");
    });
});

describe("wakeAt", () => {
    const want = (since: number) => ({
        id: "x",
        itemKey: "you:0",
        kind: "user" as const,
        text: "t",
        since,
        limit: PENDING_LIFE_MS,
    });

    it("is the next moment something changes: the ask, or the checking line giving up", () => {
        expect(wakeAt([want(1_000)], new Map([["x", 2_000]]), 3_000)).toBe(2_000 + ASK_AFTER_MS);
        // already asked: only the give-up is left
        expect(wakeAt([want(1_000)], new Map([["x", 2_000]]), 2_000 + ASK_AFTER_MS + 10, new Set(["x"]))).toBe(
            1_000 + PENDING_LIFE_MS + 1
        );
    });

    it("is null with nothing to wait on", () => {
        expect(wakeAt([], new Map(), 1)).toBeNull();
    });

    it("lets a want not yet drawn wait for the draw", () => {
        expect(wakeAt([want(1_000)], new Map(), 3_000)).toBe(1_000 + PENDING_LIFE_MS + 1);
    });
});

describe("noteDraw", () => {
    const NOW = 1_000_500;

    it("is nothing without a note, and nothing for a mark's own note", () => {
        expect(noteDraw(undefined, NOW)).toBeNull();
        expect(noteDraw(note({ key: "a", kind: "mark", mark: "off" }), NOW)).toBeNull();
    });

    it("says Checking your English while a note is pending, and stops when it has outlived a call", () => {
        const p = note({ key: "a", kind: "user", state: "pending", ts: NOW - 1_000 });
        expect(noteDraw(p, NOW)).toEqual({ kind: "checking" });
        expect(noteDraw({ ...p, ts: NOW - PENDING_LIFE_MS - 1 }, NOW)).toBeNull();
    });

    it("draws nothing for a failed note", () => {
        expect(
            noteDraw(note({ key: "a", kind: "user", state: "failed", verdict: "fix", better: "x" }), NOW)
        ).toBeNull();
        expect(noteDraw(note({ key: "a", kind: "reading", state: "failed" }), NOW)).toBeNull();
    });

    it("gives English with mistakes Better, Fix and Also, in that order", () => {
        const n = note({
            key: "a",
            kind: "user",
            verdict: "fix",
            better: "Can you check why the Windows build is failing?",
            fixes: [
                { wrong: "is fail", right: "is failing", why: "Sau is dùng V-ing", kind: "is + verb" },
                { wrong: "zig is not found", right: "it can't find zig" },
            ],
            also: "Any idea why the build keeps failing?",
        });
        expect(noteDraw(n, NOW)).toEqual({
            kind: "box",
            rows: [
                { label: "Better", text: "Can you check why the Windows build is failing?" },
                {
                    label: "Fix",
                    fixes: [
                        { wrong: "is fail", right: "is failing", why: "Sau is dùng V-ing", tip: null },
                        { wrong: "zig is not found", right: "it can't find zig", why: null, tip: null },
                    ],
                },
                { label: "Also", text: "Any idea why the build keeps failing?" },
            ],
        });
    });

    describe("the tip under a fix", () => {
        const fixNote = (fix: StudyFix) =>
            note({ key: "a", kind: "user", verdict: "fix", better: "Better text", fixes: [fix] });
        const fixesOf = (n: StudyNote) => {
            const draw = noteDraw(n, NOW);
            const row = draw?.kind === "box" ? draw.rows.find((r) => r.label === "Fix") : undefined;
            return row?.label === "Fix" ? row.fixes : [];
        };
        const article = tipById("mistake-article")!;

        it("is the whole line for a fix whose wire tip is full, named by the kind's label", () => {
            const [fix] = fixesOf(
                fixNote({ wrong: "fixed bug", right: "fixed a bug", why: "Thiếu a", kind: "article", tip: "full" })
            );
            expect(fix.tip).toEqual({
                id: "mistake-article",
                kind: "Articles (a/the)",
                summary: article.summary,
                chip: false,
            });
        });

        it("is a chip for a fix whose wire tip is chip, which unfolds the same line", () => {
            const [fix] = fixesOf(fixNote({ wrong: "two test", right: "two tests", kind: "plural", tip: "chip" }));
            expect(fix.tip).toEqual({
                id: "mistake-plural",
                kind: "Plurals",
                summary: tipById("mistake-plural")!.summary,
                chip: true,
            });
        });

        it("is nothing for a fix of the other kind, whatever its wire tip says", () => {
            expect(fixesOf(fixNote({ wrong: "a", right: "b", kind: "other", tip: "full" }))[0].tip).toBeNull();
        });

        it("is nothing for an old note, whose fixes have no tip, even when the kind has one", () => {
            expect(fixesOf(fixNote({ wrong: "a", right: "b", kind: "article" }))[0].tip).toBeNull();
            expect(fixesOf(fixNote({ wrong: "a", right: "b", kind: "article", tip: "" }))[0].tip).toBeNull();
        });

        it("is nothing for a kind of free text, a fix with no kind, or a tip mode it does not know", () => {
            expect(fixesOf(fixNote({ wrong: "a", right: "b", kind: "is + verb", tip: "full" }))[0].tip).toBeNull();
            expect(fixesOf(fixNote({ wrong: "a", right: "b", tip: "full" }))[0].tip).toBeNull();
            expect(fixesOf(fixNote({ wrong: "a", right: "b", kind: "article", tip: "loud" }))[0].tip).toBeNull();
        });

        it("goes with its own fix: one fix of a message can have the line and the next a chip", () => {
            const n = note({
                key: "a",
                kind: "user",
                verdict: "fix",
                better: "b",
                fixes: [
                    { wrong: "x", right: "y", kind: "article", tip: "full" },
                    { wrong: "p", right: "q", kind: "tense", tip: "chip" },
                    { wrong: "m", right: "n", kind: "other" },
                ],
            });
            expect(fixesOf(n).map((f) => f.tip?.chip ?? null)).toEqual([false, true, null]);
        });
    });

    describe("the Say rows", () => {
        it("go under Better, before Fix and Also", () => {
            const n = note({
                key: "a",
                kind: "user",
                verdict: "fix",
                better: "Please clean up this function: merge the two functions.",
                says: [{ vi: "gộp 2 hàm lại", en: "merge the two functions" }],
                fixes: [{ wrong: "clean up this function", right: "clean up this function", why: "x" }],
                also: "Please merge the two functions.",
            });
            expect(noteDraw(n, NOW)).toMatchObject({
                kind: "box",
                rows: [
                    { label: "Better" },
                    { label: "Say", says: [{ vi: "gộp 2 hàm lại", en: "merge the two functions" }] },
                    { label: "Fix" },
                    { label: "Also" },
                ],
            });
        });

        it("hold one entry per phrase, and leave out one with nothing on a side", () => {
            const n = note({
                key: "a",
                kind: "user",
                verdict: "fix",
                better: "Better text",
                says: [
                    { vi: "gộp 2 hàm lại", en: "merge the two functions" },
                    { vi: "chạy lại", en: "" },
                    { vi: "  ", en: "rerun it" },
                    { en: "no Vietnamese" },
                    { vi: "bỏ cache", en: "drop the cache" },
                ],
            });
            expect(noteDraw(n, NOW)).toEqual({
                kind: "box",
                rows: [
                    { label: "Better", text: "Better text" },
                    {
                        label: "Say",
                        says: [
                            { vi: "gộp 2 hàm lại", en: "merge the two functions" },
                            { vi: "bỏ cache", en: "drop the cache" },
                        ],
                    },
                ],
            });
        });

        it("are no row for a note with none, or with none that is whole", () => {
            const base = { key: "a", kind: "user", verdict: "fix", better: "Better text" } as const;
            expect(noteDraw(note({ ...base }), NOW)).toEqual({
                kind: "box",
                rows: [{ label: "Better", text: "Better text" }],
            });
            expect(noteDraw(note({ ...base, says: [] }), NOW)).toEqual({
                kind: "box",
                rows: [{ label: "Better", text: "Better text" }],
            });
            expect(noteDraw(note({ ...base, says: [{ vi: "x" }] }), NOW)).toEqual({
                kind: "box",
                rows: [{ label: "Better", text: "Better text" }],
            });
        });

        it("make a box of a fix note whose only row is Say", () => {
            const n = note({ key: "a", kind: "user", verdict: "fix", says: [{ vi: "gộp", en: "merge" }] });
            expect(noteDraw(n, NOW)).toEqual({
                kind: "box",
                rows: [{ label: "Say", says: [{ vi: "gộp", en: "merge" }] }],
            });
        });
    });

    it("drops the rows a fix note has nothing for, and a fix with no span to show", () => {
        const n = note({
            key: "a",
            kind: "user",
            verdict: "fix",
            better: "Better text",
            fixes: [{ wrong: "", right: "x" }],
        });
        expect(noteDraw(n, NOW)).toEqual({ kind: "box", rows: [{ label: "Better", text: "Better text" }] });
    });

    it("gives English that is fine Good and Also", () => {
        const n = note({
            key: "a",
            kind: "user",
            verdict: "good",
            good: "Roll back is the right phrase.",
            also: "Revert it.",
        });
        expect(noteDraw(n, NOW)).toEqual({
            kind: "box",
            rows: [
                { label: "Good", text: "Roll back is the right phrase." },
                { label: "Also", text: "Revert it." },
            ],
        });
    });

    it("gives Vietnamese In EN and Also", () => {
        const n = note({ key: "a", kind: "user", verdict: "vi", inen: "OK, go ahead and merge it.", also: "Ship it." });
        expect(noteDraw(n, NOW)).toEqual({
            kind: "box",
            rows: [
                { label: "In EN", text: "OK, go ahead and merge it." },
                { label: "Also", text: "Ship it." },
            ],
        });
    });

    it("draws nothing for a done note with no verdict or no row to show", () => {
        expect(noteDraw(note({ key: "a", kind: "user" }), NOW)).toBeNull();
        expect(noteDraw(note({ key: "a", kind: "user", verdict: "fix" }), NOW)).toBeNull();
    });

    it("gives a Reading note its corrected text, its words and the two folded summaries", () => {
        const n = note({
            key: "a",
            kind: "reading",
            own: "Read this and tell me if we need to change how we cache.",
            words: [{ word: "invalidation" }, { word: "stale", vi: "cũ" }, { word: "" }],
            short: "Caches go stale.",
            vi: "Cache có thể cũ.",
        });
        expect(noteDraw(n, NOW)).toEqual({
            kind: "reading",
            own: "Read this and tell me if we need to change how we cache.",
            words: ["invalidation", "stale"],
            short: "Caches go stale.",
            vi: "Cache có thể cũ.",
            tip: null,
        });
    });

    it("gives a Reading note whose typed part was Vietnamese the English of it", () => {
        const n = note({ key: "a", kind: "reading", inen: "Read this article.", short: "s" });
        expect(noteDraw(n, NOW)).toMatchObject({ kind: "reading", own: "Read this article." });
    });

    describe("the tip on a Reading card", () => {
        const reading = (over: Partial<StudyNote>) => note({ key: "a", kind: "reading", short: "s", ...over });
        const LONG =
            "A write-through cache avoids this by updating the cache and the store together, at the cost of slower writes.";

        it("is the skim tip's text from the catalogue, with no sentence", () => {
            const draw = noteDraw(reading({ tip: { id: "read-skim" } }), NOW);
            expect(draw).toMatchObject({
                kind: "reading",
                tip: { id: "read-skim", summary: tipById("read-skim")!.summary, sentence: null },
            });
        });

        it("is the long-sentence tip's text and the sentence with its subject and verb marked bold", () => {
            const draw = noteDraw(
                reading({
                    tip: { id: "read-long-sentence", sentence: LONG, subject: "A write-through cache", verb: "avoids" },
                }),
                NOW
            );
            expect(draw).toMatchObject({
                kind: "reading",
                tip: {
                    id: "read-long-sentence",
                    summary: tipById("read-long-sentence")!.summary,
                    sentence: [
                        { text: "A write-through cache", bold: true },
                        { text: " ", bold: false },
                        { text: "avoids", bold: true },
                        {
                            text: " this by updating the cache and the store together, at the cost of slower writes.",
                            bold: false,
                        },
                    ],
                },
            });
        });

        it("keeps the long-sentence tip's text when the sentence is missing, and draws no sentence", () => {
            const draw = noteDraw(
                reading({ tip: { id: "read-long-sentence", subject: "cache", verb: "avoids" } }),
                NOW
            );
            expect(draw).toMatchObject({ tip: { id: "read-long-sentence", sentence: null } });
        });

        it("is absent for a note with no tip, an unknown id and an id that is not a Reading tip", () => {
            expect(noteDraw(reading({}), NOW)).toMatchObject({ tip: null });
            expect(noteDraw(reading({ tip: {} }), NOW)).toMatchObject({ tip: null });
            expect(noteDraw(reading({ tip: { id: "read-vanished" } }), NOW)).toMatchObject({ tip: null });
            expect(noteDraw(reading({ tip: { id: "words-chunks" } }), NOW)).toMatchObject({ tip: null });
        });

        it("makes a card of a note whose only content is the tip", () => {
            const n = note({ key: "a", kind: "reading", tip: { id: "read-skim" } });
            expect(noteDraw(n, NOW)).toMatchObject({ kind: "reading", own: null, words: [], tip: { id: "read-skim" } });
        });
    });

    it("draws nothing for a reply's note, in any state, even an old one that holds a summary", () => {
        expect(
            noteDraw(note({ key: "a", kind: "reply", short: "Zig was missing.", vi: "Thiếu zig." }), NOW)
        ).toBeNull();
        expect(noteDraw(note({ key: "a", kind: "reply", state: "pending" }), NOW)).toBeNull();
        expect(noteDraw(note({ key: "a", kind: "reply", state: "failed" }), NOW)).toBeNull();
    });
});

describe("markSentence", () => {
    const joined = (parts: { text: string }[]) => parts.map((p) => p.text).join("");
    const bold = (parts: { text: string; bold: boolean }[]) => parts.filter((p) => p.bold).map((p) => p.text);

    it("marks the subject and the verb and keeps every character of the sentence", () => {
        const s = "The engineer who fixed the bug deployed the patch.";
        const parts = markSentence(s, "The engineer", "deployed");
        expect(joined(parts)).toBe(s);
        expect(bold(parts)).toEqual(["The engineer", "deployed"]);
    });

    it("finds them whatever the case, and keeps the sentence's own spelling", () => {
        const parts = markSentence("The Cache avoids this.", "the cache", "AVOIDS");
        expect(bold(parts)).toEqual(["The Cache", "avoids"]);
    });

    it("takes the verb after the subject, and a whole word only", () => {
        // `runs` inside `prunes` is not the verb; the second `run` after the subject is
        const parts = markSentence("The job prunes, and the hook run first.", "the hook", "run");
        expect(bold(parts)).toEqual(["the hook", "run"]);
        expect(joined(parts)).toBe("The job prunes, and the hook run first.");
        expect(bold(markSentence("It prunes old entries.", "It", "run"))).toEqual(["It"]);
    });

    it("marks what it finds when the other is not in the sentence, and nothing for neither", () => {
        expect(bold(markSentence("The cache avoids this.", "The cache", "deployed"))).toEqual(["The cache"]);
        expect(bold(markSentence("The cache avoids this.", "the build", "avoids"))).toEqual(["avoids"]);
        expect(markSentence("The cache avoids this.", "", "")).toEqual([
            { text: "The cache avoids this.", bold: false },
        ]);
        expect(markSentence("The cache avoids this.", "build", "ran")).toEqual([
            { text: "The cache avoids this.", bold: false },
        ]);
    });

    it("does not read regex characters in the subject as a pattern", () => {
        const parts = markSentence("Use (a|b)+ here and it matches.", "(a|b)+", "matches");
        expect(bold(parts)).toEqual(["(a|b)+", "matches"]);
    });

    it("does not mark the same words twice when the subject and the verb are one word", () => {
        const parts = markSentence("Tests fail.", "Tests", "Tests");
        expect(joined(parts)).toBe("Tests fail.");
        expect(bold(parts)).toEqual(["Tests"]);
    });
});

describe("markLabel", () => {
    it("words the toggle going on with its level, and off", () => {
        expect(markLabel("on:Easy")).toBe("English only on · Easy");
        expect(markLabel("on:Native")).toBe("English only on · Native");
        expect(markLabel("off")).toBe("English only off");
    });

    it("is nothing for no mark, and does not break on an on with no level", () => {
        expect(markLabel(undefined)).toBeNull();
        expect(markLabel("")).toBeNull();
        expect(markLabel("on:")).toBe("English only on");
        expect(markLabel("maybe")).toBeNull();
    });
});
