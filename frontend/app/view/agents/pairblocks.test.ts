// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { ChatItem } from "./chatmodel";
import { stepsPartKey } from "./chatsteplist";
import {
    allKept,
    claimCountParts,
    claimCounts,
    editStat,
    foldPairChange,
    inServerView,
    itemBadge,
    judgeEditRowsOf,
    judgeHasCard,
    newlyAgreed,
    olderCounts,
    pairBlockKey,
    pairCardOf,
    parseJudgeMarks,
    parsePairChange,
    parsePairDrops,
    parsePairItems,
    placePairLists,
    splitKept,
    waitingCount,
    waitingLabel,
    type PairBlockItem,
} from "./pairblocks";
import { relayPartKey } from "./pairrelay";

const pairBlock = (...lines: string[]) => ["```arc-pair", ...lines, "```"].join("\n");

describe("itemBadge", () => {
    it("names each kind in words with its number", () => {
        expect(itemBadge("A27", "asks")).toEqual({ text: "Ask #27", tone: "ask" });
        expect(itemBadge("O3", "open")).toEqual({ text: "Open #3", tone: "open" });
        expect(itemBadge("D4", "agreed")).toEqual({ text: "Agreed #4", tone: "agreed" });
    });

    it("calls a D item in the open section reopened, and a judge's new point New", () => {
        expect(itemBadge("D4", "open")).toEqual({ text: "Reopened #4", tone: "judge" });
        expect(itemBadge("", "open")).toEqual({ text: "New", tone: "judge" });
    });
});

const agent = (n: number, ...texts: string[]): ChatItem => ({
    kind: "agent",
    key: `agent:${n}`,
    parts: texts.map((text) => ({ kind: "prose", text })),
});

const serverItem = (num: number, kind: string, text: string, over: Partial<PairItem> = {}): PairItem => ({
    num,
    kind,
    text,
    note: "",
    chips: [],
    msgid: "",
    reopenedby: "",
    newby: "",
    answer: "",
    ...over,
});
const decided = (d: Partial<PairDecided> = {}): PairDecided => ({ asks: [], agreed: [], open: [], ...d });
const view = (d: PairDecided, judges = 1): PairView =>
    ({ id: "pair1", decided: d, judges: Array.from({ length: judges }, (_, i) => ({ tab: `judge${i}` })) }) as any;

describe("parsePairItems", () => {
    // the same lines as pkg/agentpair/blocks_test.go TestWorkerBlockEachLineForm
    it("reads each line form as the server does", () => {
        const body = [
            "D1 Lock the threshold before the pilot",
            "O2 Take pilot cases outside the test split — the judge's second point",
            "A3 Is a 50% threshold fine? -- the only decision left [Yes, 50% | No, keep 70%]",
            "D4 Em dash and double dash — first note -- second",
            "- O5 a bullet before the item",
            "d6: lower case and a colon",
            "A7 asks with one chip [Yes]",
            "A8 a bracket that holds no chip [ ]",
            "D9 a trailing bracket on a D item [kept in the text]",
        ].join("\n");
        const it = (num: number, kind: PairBlockItem["kind"], text: string, note = "", chips: string[] = []) => ({
            num,
            kind,
            text,
            note,
            chips,
        });
        expect(parsePairItems(body)).toEqual([
            it(1, "agreed", "Lock the threshold before the pilot"),
            it(2, "open", "Take pilot cases outside the test split", "the judge's second point"),
            it(3, "asks", "Is a 50% threshold fine?", "the only decision left", ["Yes, 50%", "No, keep 70%"]),
            it(4, "agreed", "Em dash and double dash", "first note -- second"),
            it(5, "open", "a bullet before the item"),
            it(6, "agreed", "lower case and a colon"),
            it(7, "asks", "asks with one chip", "", ["Yes"]),
            it(8, "asks", "a bracket that holds no chip [ ]"),
            it(9, "agreed", "a trailing bracket on a D item [kept in the text]"),
        ]);
    });

    it("skips a line that does not parse", () => {
        const body = [
            "D1 first",
            "a line of prose the agent slipped in",
            "D2first with no space",
            "X3 an unknown letter",
            "D0 number zero is not an item",
            "D99999999999999999999999 a number that overflows",
            "D 4 a space inside the label",
            "O5 last",
        ].join("\n");
        expect(parsePairItems(body).map((i) => i.num)).toEqual([1, 5]);
        expect(parsePairItems("just words\r\nmore words")).toEqual([]);
    });
});

describe("parsePairDrops", () => {
    it("reads each drop form as the server does, and nothing else", () => {
        const body = [
            "D1 kept",
            "drop D7: moot once D1 holds",
            "drop 8",
            "- Drop o9",
            "drop A10 -- with a dash",
            "drop the rest",
            "dropD11",
            "drop 12x",
        ].join("\n");
        expect(parsePairDrops(body)).toEqual([7, 8, 9, 10]);
        expect(parsePairChange(body)?.items.map((i) => i.num)).toEqual([1]);
        expect(parsePairChange("drop 2")).toEqual({ items: [], drops: [2] });
        expect(parsePairChange("just words")).toBeNull();
    });
});

describe("foldPairChange", () => {
    it("replaces an item in place, adds a new one at the end, keeps what the change leaves out, and drops", () => {
        const list = parsePairItems("D1 one\nO2 two\nA3 three\nO4 four");
        const folded = foldPairChange(list, parsePairChange("D2 two, settled\nO5 five\ndrop O4: moot")!);
        expect(folded.map((i) => `${i.kind[0]}${i.num} ${i.text}`)).toEqual([
            "a1 one",
            "a2 two, settled",
            "a3 three",
            "o5 five",
        ]);
        expect(list).toHaveLength(4);
    });
});

describe("parseJudgeMarks", () => {
    const empty = { edits: [], claims: [], noNewPoints: false, summary: "" };
    const ed = (kind: string, num: number, ref: string, text: string, note: string, claims: unknown[] = []) => ({
        kind,
        num,
        ref,
        text,
        note,
        claims,
    });

    it("reads the marks before edits, reopen and new, as a change with no words and an add", () => {
        const body = [
            "reopen D2: the pilot split leaks",
            "- REOPEN 4",
            "Reopen d5 :  spaced",
            "new: the oracle needs a second seed",
            "NEW : another",
            "No new points.",
            "reopen D0: zero is no item",
            "a line of prose",
        ].join("\n");
        expect(parseJudgeMarks(body)).toEqual({
            ...empty,
            edits: [
                ed("change", 2, "D2", "", "the pilot split leaks"),
                ed("change", 4, "D4", "", ""),
                ed("change", 5, "D5", "", "spaced"),
                ed("add", 0, "", "the oracle needs a second seed", ""),
                ed("add", 0, "", "another", ""),
            ],
            noNewPoints: true,
        });
        expect(parseJudgeMarks("")).toEqual(empty);
    });

    it("reads edits in order, each with the claims under it, and the claims before any edit as the whole reply's", () => {
        const body = [
            "held: the plan's order is right — plan.md:12",
            "keep D1 — the cache key covers the args",
            "  held: — conn.go:212 readLoop already collects the bytes",
            "change O2: split the parser and the store — they touch disjoint files",
            "  wrong: the parser reuses the store's index — store.go:88 builds its own",
            "  UNVERIFIED -- the timing was not measured",
            "Drop A3: the migration exists already",
            "- drop 4 -- no longer needed",
            "add: a test for the empty case — nothing covers it",
            "  unverified: the empty case reaches the parser",
            "keep D2 because the words run on",
            "held:",
        ].join("\n");
        expect(parseJudgeMarks(body)).toEqual({
            ...empty,
            claims: [{ status: "held", claim: "the plan's order is right", evidence: "plan.md:12" }],
            edits: [
                ed("keep", 1, "D1", "", "the cache key covers the args", [
                    { status: "held", claim: "", evidence: "conn.go:212 readLoop already collects the bytes" },
                ]),
                ed("change", 2, "O2", "split the parser and the store", "they touch disjoint files", [
                    {
                        status: "wrong",
                        claim: "the parser reuses the store's index",
                        evidence: "store.go:88 builds its own",
                    },
                    { status: "unverified", claim: "", evidence: "the timing was not measured" },
                ]),
                ed("drop", 3, "A3", "", "the migration exists already"),
                ed("drop", 4, "4", "", "no longer needed"),
                ed("add", 0, "", "a test for the empty case", "nothing covers it", [
                    { status: "unverified", claim: "the empty case reaches the parser", evidence: "" },
                ]),
            ],
        });
    });

    it("reads the last summary line, in any case, as pkg/agentpair's JudgeMarks does", () => {
        const body = [
            "summary: the first draft",
            "- SUMMARY :   Both agree on D1 and D2; A5 waits on you.   ",
            "no new points",
        ].join("\n");
        expect(parseJudgeMarks(body)).toEqual({
            ...empty,
            noNewPoints: true,
            summary: "Both agree on D1 and D2; A5 waits on you.",
        });
        expect(parseJudgeMarks("a summary line\r\nsummary: with CRLF\r\n").summary).toBe("with CRLF");
    });

    it("skips a line that is no summary", () => {
        for (const line of ["summary:", "summary of the pair", "the summary: not at the start", "my summary: x"]) {
            expect(parseJudgeMarks(line).summary).toBe("");
        }
    });
});

describe("newlyAgreed", () => {
    const prev = parsePairItems("D1 a\nO2 b\nA3 c");
    it("names the D items the previous list did not agree", () => {
        expect(newlyAgreed(prev, parsePairItems("D1 a\nD2 b\nD4 d\nA3 c"))).toEqual(["D2", "D4"]);
        expect(newlyAgreed(prev, prev)).toEqual([]);
    });
    it("is empty with no previous list", () => {
        expect(newlyAgreed(null, prev)).toEqual([]);
    });
});

describe("placePairLists", () => {
    it("keys every list by its part, the last as the newest, each with the list before it", () => {
        const first = pairBlock("D1 a", "O2 b");
        const second = pairBlock("D1 a", "D2 b");
        const items: ChatItem[] = [
            agent(0, `Reply.\n\n${first}`),
            { kind: "you", key: "you:1", text: "go on" },
            agent(2, "prose with no list", `Next.\n\n${second}`),
        ];
        const out = placePairLists(items);
        const k1 = pairBlockKey(stepsPartKey("agent:0", 0), parsePairChange("D1 a\nO2 b")!);
        const k2 = pairBlockKey(stepsPartKey("agent:2", 1), parsePairChange("D1 a\nD2 b")!);
        expect([...out.keys()]).toEqual([k1, k2]);
        expect(out.get(k1)).toEqual({ latest: false, merged: parsePairItems("D1 a\nO2 b"), previous: null });
        expect(out.get(k2)).toEqual({
            latest: true,
            merged: parsePairItems("D1 a\nD2 b"),
            previous: parsePairItems("D1 a\nO2 b"),
        });
    });

    it("folds each list into the ones before it: a change keeps what it leaves out, and a drop-only list counts", () => {
        const items: ChatItem[] = [
            agent(0, pairBlock("D1 a", "O2 b", "O3 c")),
            agent(1, pairBlock("D2 b")),
            agent(2, pairBlock("drop O3: moot")),
        ];
        const out = placePairLists(items);
        const second = out.get(pairBlockKey(stepsPartKey("agent:1", 0), parsePairChange("D2 b")!));
        expect(second?.merged).toEqual(parsePairItems("D1 a\nD2 b\nO3 c"));
        const last = out.get(pairBlockKey(stepsPartKey("agent:2", 0), { items: [], drops: [3] }));
        expect(last).toEqual({
            latest: true,
            merged: parsePairItems("D1 a\nD2 b"),
            previous: parsePairItems("D1 a\nD2 b\nO3 c"),
        });
    });

    it("leaves out a fence still open in a reply being written, and one that lists nothing", () => {
        const items: ChatItem[] = [
            agent(0, pairBlock("D1 a")),
            agent(1, pairBlock("just words")),
            { kind: "agent", key: "agent:2", parts: [{ kind: "prose", text: "```arc-pair\nD1 a\nD2 b", live: true }] },
        ];
        const out = placePairLists(items);
        expect([...out.values()]).toEqual([{ latest: true, merged: parsePairItems("D1 a"), previous: null }]);
    });

    it("places the working agent's list a pair relayed into the judge's Chat, as the newest after the agent's own", () => {
        const relayed = pairBlock("D1 a", "A2 b [Yes | No]");
        const sent: ChatItem = {
            kind: "sent",
            key: "sent:3",
            from: "cockpit",
            header: "pair",
            lines: [],
            relay: {
                kind: "relay",
                brief: null,
                messages: [
                    {
                        from: "worker",
                        name: "w",
                        time: "14:05",
                        quote: null,
                        answers: null,
                        text: `Swapped.\n\n${relayed}`,
                        raw: "",
                    },
                ],
            },
        };
        const out = placePairLists([agent(0, pairBlock("D1 a")), sent]);
        const key = pairBlockKey(relayPartKey("sent:3", 0), parsePairChange("D1 a\nA2 b [Yes | No]")!);
        expect(out.get(key)).toEqual({
            latest: true,
            merged: parsePairItems("D1 a\nA2 b [Yes | No]"),
            previous: parsePairItems("D1 a"),
        });
    });
});

describe("pairCardOf", () => {
    const items = parsePairItems(
        ["D1 one", "D2 two — why", "O3 three", "A4 four [Yes | No]", "A5 five [Go]"].join("\n")
    );
    const all = { items, drops: [] };

    it("is the fence as written with no pair view", () => {
        const card = pairCardOf(items, all, null);
        expect(card.current).toBe(false);
        expect(card.agreed.map((r) => r.label)).toEqual(["D1", "D2"]);
        expect(card.open.map((r) => r.label)).toEqual(["O3"]);
        expect(card.asks.map((r) => [r.label, r.chips, r.item])).toEqual([
            ["A4", ["Yes", "No"], null],
            ["A5", ["Go"], null],
        ]);
        expect(waitingCount(card)).toBe(2);
    });

    it("overlays the server's view on its anchor list: a reopen, a new point and an answer", () => {
        const d = decided({
            agreed: [serverItem(1, "agreed", "one")],
            open: [
                serverItem(2, "open", "two", { note: "why", reopenedby: "abcdef0123456789" }),
                serverItem(3, "open", "three"),
                serverItem(0, "open", "a judge's point", { newby: "judge0" }),
            ],
            asks: [
                serverItem(4, "asks", "four", { chips: ["Yes", "No"], answer: "Yes" }),
                serverItem(5, "asks", "five", { chips: ["Go"] }),
            ],
        });
        expect(inServerView(all, d)).toBe(true);
        const card = pairCardOf(items, all, view(d));
        expect(card.current).toBe(true);
        expect(card.agreed.map((r) => r.label)).toEqual(["D1"]);
        expect(card.open.map((r) => [r.label, r.note])).toEqual([
            ["D2", "reopened by judge abcdef01"],
            ["O3", ""],
            ["", "judge's new point"],
        ]);
        expect(card.asks.map((r) => [r.label, r.answer, r.item?.num])).toEqual([
            ["A4", "Yes", 4],
            ["A5", "", 5],
        ]);
        expect(waitingCount(card)).toBe(1);
    });

    it("is read-only when the server has not read the newest list", () => {
        const older = decided({ agreed: [serverItem(1, "agreed", "one")], asks: [serverItem(4, "asks", "four")] });
        expect(inServerView(all, older)).toBe(false);
        expect(pairCardOf(items, all, view(older)).current).toBe(false);
        // an item the server holds under another kind, or a number the list drops that the server still holds
        const server = decided({ agreed: [serverItem(1, "agreed", "one")], open: [serverItem(2, "open", "two")] });
        expect(inServerView(parsePairChange("D2 two")!, server)).toBe(false);
        expect(inServerView(parsePairChange("drop 2")!, server)).toBe(false);
    });

    it("overlays the server's view on a list that writes only a change the server holds", () => {
        const server = decided({ agreed: [serverItem(1, "agreed", "one"), serverItem(2, "agreed", "two")] });
        const change = parsePairChange("D2 two\ndrop O3")!;
        expect(inServerView(change, server)).toBe(true);
        const card = pairCardOf(parsePairItems("D1 one\nD2 two"), change, view(server));
        expect(card.current).toBe(true);
        expect(card.agreed.map((r) => r.label)).toEqual(["D1", "D2"]);
    });
});

describe("counts", () => {
    it("words the waits and an older list's counts", () => {
        expect(waitingLabel(1)).toBe("1 waits on you");
        expect(waitingLabel(3)).toBe("3 wait on you");
        expect(olderCounts(parsePairItems("D1 a\nO2 b\nA3 c\nA4 d"))).toBe("1 agreed · 1 open · 2 wait on you");
        expect(olderCounts(parsePairItems("D1 a"))).toBe("1 agreed · 0 open");
    });
});

describe("judgeEditRowsOf", () => {
    const marks = parseJudgeMarks(
        [
            "keep D1",
            "change D4: check the cell first — not checked",
            "  held: — a.go:1",
            "  wrong: the cell is set — b.go:2",
            "reopen 9: gone",
            "drop O5 — moot",
            "add: a point — why",
        ].join("\n")
    );

    it("names each item as the pair's newest list has it, with a change's old words, and opens a row a doubt sits under", () => {
        const d = decided({
            agreed: [serverItem(1, "agreed", "lock the threshold")],
            open: [serverItem(4, "open", "the cell is empty", { reopenedby: "j" }), serverItem(5, "open", "estimate")],
        });
        const rows = judgeEditRowsOf(marks, d);
        expect(rows.map((r) => [r.kind, r.label, r.text, r.was, r.note, r.openAtFirst])).toEqual([
            ["keep", "D1", "lock the threshold", "", "", false],
            ["change", "D4", "check the cell first", "the cell is empty", "not checked", true],
            ["change", "D9", "", "", "gone", false],
            ["drop", "O5", "estimate", "", "moot", false],
            ["add", "", "a point", "", "why", false],
        ]);
        // wrong first, then unverified, then held
        expect(rows[1].claims.map((c) => c.status)).toEqual(["wrong", "held"]);
        expect(claimCounts(rows[1].claims)).toBe("1 wrong · 1 held");
    });

    it("folds the keeps under the edits, but not a keep a doubt sits under, and not when every edit keeps", () => {
        const lines = ["keep D1", "keep D2 — fine", "  wrong: x — a.go:1", "change D3: new — why", "keep D4", "add: p"];
        const rows = judgeEditRowsOf(parseJudgeMarks(lines.join("\n")), null);
        const { shown, kept } = splitKept(rows, false);
        expect(shown.map((r) => r.label || r.kind)).toEqual(["D2", "D3", "add"]);
        expect(kept.map((r) => r.label)).toEqual(["D1", "D4"]);
        expect(splitKept(rows, true)).toEqual({ shown: rows, kept: [] });
    });

    it("splits the claim counts by kind, so a wrong can stand out", () => {
        const rows = judgeEditRowsOf(marks, null);
        expect(claimCountParts(rows[1].claims)).toEqual([
            { status: "wrong", text: "1 wrong" },
            { status: "held", text: "1 held" },
        ]);
    });

    it("names an item without a pair view as written, a bare number as #n", () => {
        const rows = judgeEditRowsOf(parseJudgeMarks("keep 3 — fine\ndrop A2 — moot"), null);
        expect(rows.map((r) => [r.label, r.text])).toEqual([
            ["#3", ""],
            ["A2", ""],
        ]);
    });

    it("counts the edits as a stat, and tells all-kept and no-card marks apart", () => {
        expect(editStat(marks)).toEqual([
            { kind: "add", text: "+1" },
            { kind: "drop", text: "−1" },
            { kind: "change", text: "~2" },
        ]);
        const kept = parseJudgeMarks("keep D1\nkeep D2\nno new points");
        expect(editStat(kept)).toEqual([]);
        expect(allKept(kept)).toBe(true);
        expect(allKept(marks)).toBe(false);
        expect(judgeHasCard(kept)).toBe(true);
        expect(judgeHasCard(parseJudgeMarks("no new points"))).toBe(false);
        expect(judgeHasCard(parseJudgeMarks("held: the order is right — plan.md:3"))).toBe(true);
        expect(allKept(parseJudgeMarks("no new points"))).toBe(false);
    });
});
