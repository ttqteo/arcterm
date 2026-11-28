// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    composerTarget,
    hiddenJudgesOf,
    liveName,
    newCount,
    pairButtonLabel,
    pairOf,
    pairsOfTab,
    parseSeen,
    pausedStateText,
    relaySeenThrough,
    restsUnder,
    resumableJudgeOf,
    timelineRows,
    waitingOnJudge,
    withDraft,
} from "./pairmodel";

const WORKER = "61483cd6-5c1e-4b2a-9d3f-1a2b3c4d5e6f";
const JUDGE = "4c6ba858-0d7e-4f31-8a90-b1c2d3e4f5a6";
const JUDGE2 = "9e0f1a2b-3c4d-4e5f-8a6b-7c8d9e0f1a2b";

const msg = (extra: Partial<PairMessage> & Pick<PairMessage, "id" | "from">): PairMessage => ({
    tab: "",
    ts: 1000,
    text: "",
    quote: "",
    replyto: "",
    to: "",
    held: [],
    ...extra,
});

function view(extra: Partial<PairView> = {}, judges: string[] = [JUDGE]): PairView {
    return {
        id: "p1",
        project: "mit-thesis",
        worker: { tab: WORKER, name: "Plan oracle-tightening", harness: "claude" },
        judges: judges.map((tab) => ({ tab, name: "Judge " + tab.slice(0, 4), harness: "claude" })),
        state: "relaying",
        stopreason: "",
        owed: false,
        messagecount: 0,
        lastts: 0,
        updatedts: 0,
        holdheavy: true,
        tokencap: 3_000_000,
        tokens: 0,
        note: "",
        createdts: 0,
        messages: [],
        decided: { asks: [], agreed: [], open: [] },
        ...extra,
    };
}

const conversation = (judges: string[] = [JUDGE]): PairView =>
    view(
        {
            messages: [
                msg({ id: "m1", from: "worker", tab: WORKER, ts: 1, text: "Plan v1" }),
                msg({
                    id: "m2",
                    from: "judge",
                    tab: JUDGE,
                    ts: 2,
                    text: "Finding one",
                    quote: "Plan v1",
                    replyto: "m1",
                }),
                msg({ id: "m3", from: "person", ts: 3, text: "Go on", to: "both" }),
                msg({ id: "m4", from: "system", ts: 4, text: "Paused: both agree" }),
            ],
        },
        judges
    );

describe("timelineRows", () => {
    it("gives one row per message, the worker on the left, the judge on the right, the person wide, a system line alone", () => {
        const rows = timelineRows(conversation());
        expect(rows.map((r) => [r.id, r.side])).toEqual([
            ["m1", "left"],
            ["m2", "right"],
            ["m3", "wide"],
            ["m4", "system"],
        ]);
    });

    it("heads each row with who spoke: the worker's name, Judge, You, and no one for a system line", () => {
        expect(timelineRows(conversation()).map((r) => r.who)).toEqual(["Plan oracle-tightening", "Judge", "You", ""]);
    });

    it("heads the worker's rows with the name it is given, its name as it shows now", () => {
        expect(timelineRows(conversation(), "Renamed")[0].who).toBe("Renamed");
    });

    it("names the judge on a right-side message only when there are several judges", () => {
        expect(timelineRows(conversation())[1].judge).toBeNull();
        const two = timelineRows(
            view(
                {
                    messages: [
                        msg({ id: "a", from: "judge", tab: JUDGE }),
                        msg({ id: "b", from: "judge", tab: JUDGE2 }),
                        msg({ id: "c", from: "worker", tab: WORKER }),
                    ],
                },
                [JUDGE, JUDGE2]
            )
        );
        expect(two.map((r) => r.judge)).toEqual(["4c6ba858", "9e0f1a2b", null]);
    });

    it("carries the quoted line and the id of the message it answers", () => {
        const [first, second] = timelineRows(conversation());
        expect(first.quote).toBeNull();
        expect(first.quoteId).toBeNull();
        expect(second.quote).toBe("Plan v1");
        expect(second.quoteId).toBe("m1");
    });

    it("links no quote to a message that is not in the conversation", () => {
        const rows = timelineRows(
            view({
                messages: [msg({ id: "x", from: "judge", tab: JUDGE, quote: "Gone", replyto: "missing" })],
            })
        );
        expect(rows[0].quote).toBe("Gone");
        expect(rows[0].quoteId).toBeNull();
    });

    it("says whom the person's message went to, and nothing on any other row", () => {
        const toLabels = (to: string) =>
            timelineRows(view({ messages: [msg({ id: "p", from: "person", to })] }))[0].toLabel;
        expect(toLabels("both")).toBe("both");
        expect(toLabels("")).toBe("both");
        expect(toLabels("worker")).toBe("worker");
        expect(toLabels("judge")).toBe("judge");
        expect(toLabels(JUDGE)).toBe("judge 4c6ba858");
        expect(timelineRows(conversation()).map((r) => r.toLabel)).toEqual(["", "", "both", ""]);
    });

    it("keeps the held commands of a message, let through or not", () => {
        const held = [
            { command: "python study_pilot.py --tag benigngate_probe", ts: 5 },
            { command: "make all", ts: 6, runts: 7 },
        ];
        const rows = timelineRows(view({ messages: [msg({ id: "h", from: "worker", tab: WORKER, held })] }));
        expect(rows[0].held).toEqual(held);
    });

    it("reads null lists the wire may send as none", () => {
        const bad = view({
            messages: [{ ...msg({ id: "n", from: "worker", tab: WORKER }), held: null as unknown as PairHeld[] }],
        });
        expect(timelineRows(bad)[0].held).toEqual([]);
    });

    it("carries the pause snapshot of a system row that has one, and none on every other row", () => {
        const pause: PairPause = {
            reason: "no-new-points",
            summary: "Both agree on the amendment.",
            decided: { asks: [], agreed: [], open: [] },
        };
        const rows = timelineRows(
            view({
                messages: [
                    msg({ id: "w", from: "worker", tab: WORKER }),
                    msg({ id: "old", from: "system", text: "Paused: both agree" }),
                    msg({ id: "new", from: "system", text: "Paused: the judge has no new points", pause }),
                ],
            })
        );
        expect(rows.map((r) => r.pause)).toEqual([null, null, pause]);
        // a pause message from before the snapshot stays the system line it was
        expect(rows[1].side).toBe("system");
        expect(rows[2].side).toBe("system");
        expect(rows[2].text).toBe("Paused: the judge has no new points");
    });
});

describe("liveName", () => {
    const side = { tab: WORKER, name: "mit-thesis", harness: "claude" };

    it("takes the roster's name, the agent's title, over the one stored when it joined", () => {
        expect(liveName(side, [{ id: WORKER, name: "Plan oracle-tightening" }])).toBe("Plan oracle-tightening");
    });

    it("keeps the stored name when the agent is not in the roster or has no name there", () => {
        expect(liveName(side, [])).toBe("mit-thesis");
        expect(liveName(side, [{ id: WORKER, name: "" }])).toBe("mit-thesis");
    });
});

describe("composerTarget", () => {
    const v = view({}, [JUDGE, JUDGE2]);

    it("sends to both when no @ starts the text", () => {
        expect(composerTarget("  keep going  ", v)).toEqual({ to: "both", text: "keep going" });
        expect(composerTarget("ask @worker later", v)).toEqual({ to: "both", text: "ask @worker later" });
    });

    it("reads @worker and @judge at the start", () => {
        expect(composerTarget("@worker run it", v)).toEqual({ to: "worker", text: "run it" });
        expect(composerTarget("@judge is 50% ok?", v)).toEqual({ to: "judge", text: "is 50% ok?" });
        expect(composerTarget("@WORKER hi", v)).toEqual({ to: "worker", text: "hi" });
    });

    it("reads @<judge short id> as that judge's tab", () => {
        expect(composerTarget("@9e0f1a2b look again", v)).toEqual({ to: JUDGE2, text: "look again" });
        expect(composerTarget("@4c6ba858\nand here", v)).toEqual({ to: JUDGE, text: "and here" });
    });

    it("leaves an @ it does not know in the text, for both", () => {
        expect(composerTarget("@nobody hi", v)).toEqual({ to: "both", text: "@nobody hi" });
        expect(composerTarget("@judges hi", v)).toEqual({ to: "both", text: "@judges hi" });
    });

    it("leaves no text after a bare target", () => {
        expect(composerTarget("@worker", v)).toEqual({ to: "worker", text: "" });
    });
});

describe("newCount", () => {
    const v = conversation();

    it("counts the messages past the ones the person saw, not their own nor the working agent's", () => {
        expect(newCount(v, 0)).toBe(2);
        expect(newCount(v, 1)).toBe(2);
        expect(newCount(v, 2)).toBe(1);
        expect(newCount(v, 3)).toBe(1);
        expect(newCount(v, 4)).toBe(0);
    });

    it("is zero when the person has seen more than there is", () => {
        expect(newCount(v, 9)).toBe(0);
    });
});

describe("pairButtonLabel", () => {
    const v = conversation();

    it("names the judge and the new messages on the working agent's button", () => {
        expect(pairButtonLabel(v, "worker", 2)).toBe("Paired with judge 4c6ba858 · 1 new");
        expect(pairButtonLabel(v, "worker", 0)).toBe("Paired with judge 4c6ba858 · 2 new");
    });

    it("leaves the count off when nothing is new", () => {
        expect(pairButtonLabel(v, "worker", 4)).toBe("Paired with judge 4c6ba858");
    });

    it("counts the judges when there are several", () => {
        expect(pairButtonLabel(conversation([JUDGE, JUDGE2]), "worker", 4)).toBe("Paired with 2 judges");
    });

    it("names the working agent on a judge's button, with no count", () => {
        expect(pairButtonLabel(v, "judge", 0)).toBe("Judging 61483cd6");
    });
});

describe("waitingOnJudge", () => {
    const info = (extra: Partial<PairInfo>): PairInfo => view(extra);

    it("is true while a judge owes an answer on a relaying pair", () => {
        expect(waitingOnJudge(info({ owed: true }))).toBe(true);
    });

    it("is false on a stopped pair, whatever the reason: nobody is working on the answer until it resumes", () => {
        for (const stopreason of ["no-new-points", "settled", "token-cap", "judges-gone"]) {
            expect(waitingOnJudge(info({ owed: true, state: "stopped", stopreason }))).toBe(false);
        }
    });

    it("is false when no judge owes, or the pair has ended", () => {
        expect(waitingOnJudge(info({ owed: false }))).toBe(false);
        expect(waitingOnJudge(info({ owed: false, state: "stopped", stopreason: "settled" }))).toBe(false);
        expect(waitingOnJudge(info({ owed: true, state: "ended" }))).toBe(false);
    });
});

describe("pausedStateText", () => {
    const info = (extra: Partial<PairInfo>): PairInfo => view(extra);

    it("reads the pause card's head words, in English and with no cap, for each stop reason", () => {
        const words = (stopreason: string) => pausedStateText(info({ state: "stopped", stopreason }));
        expect(words("no-new-points")).toBe("Paused: the judge has no new points");
        expect(words("settled")).toBe("Paused: both agree");
        expect(words("token-cap")).toBe("Paused: judge token cap reached");
        expect(words("judges-gone")).toBe("Paused: no judge is left");
    });

    it("says only that the pair paused for a reason it does not know", () => {
        expect(pausedStateText(info({ state: "stopped", stopreason: "" }))).toBe("Paused");
    });

    it("is null on a pair that is not stopped", () => {
        expect(pausedStateText(info({ state: "relaying", owed: true }))).toBeNull();
        expect(pausedStateText(info({ state: "ended" }))).toBeNull();
    });
});

describe("withDraft", () => {
    it("types the draft into an empty composer", () => {
        expect(withDraft("", "@judge ")).toBe("@judge ");
        expect(withDraft("  \n", "@judge ")).toBe("@judge ");
    });

    it("keeps what the person already wrote, after the draft", () => {
        expect(withDraft("look at §16.8 again", "@judge ")).toBe("@judge look at §16.8 again");
    });

    it("turns another @ target into the draft's", () => {
        expect(withDraft("@worker run it", "@judge ")).toBe("@judge run it");
        expect(withDraft("@worker", "@judge ")).toBe("@judge ");
    });

    it("leaves a composer that already starts with the draft as it is", () => {
        expect(withDraft("@judge is 50% safe?", "@judge ")).toBe("@judge is 50% safe?");
    });
});

describe("parseSeen", () => {
    it("keeps the counts that are whole numbers", () => {
        expect(parseSeen({ p1: 3, p2: 0 })).toEqual({ p1: 3, p2: 0 });
    });

    it("drops anything else, and reads a value that is no object as nothing seen", () => {
        expect(parseSeen({ p1: 3, p2: -1, p3: 1.5, p4: "2", p5: null })).toEqual({ p1: 3 });
        expect(parseSeen(null)).toEqual({});
        expect(parseSeen([4])).toEqual({});
        expect(parseSeen("p1")).toEqual({});
    });
});

describe("pairOf", () => {
    const pairs: PairInfo[] = [view({ id: "ended", state: "ended" }, [JUDGE]), view({ id: "live" }, [JUDGE, JUDGE2])];

    it("finds the pair a tab works in, with its role", () => {
        expect(pairOf(pairs, WORKER)).toEqual({ pair: pairs[1], role: "worker" });
    });

    it("finds the pair a tab judges in, with its role", () => {
        expect(pairOf(pairs, JUDGE2)).toEqual({ pair: pairs[1], role: "judge" });
    });

    it("skips an ended pair, and finds none for a tab in no pair or no tab", () => {
        expect(pairOf([pairs[0]], WORKER)).toBeNull();
        expect(pairOf(pairs, "somebody")).toBeNull();
        expect(pairOf(pairs, null)).toBeNull();
        expect(pairOf(pairs, "")).toBeNull();
    });
});

describe("pairsOfTab", () => {
    const pairs: PairInfo[] = [
        view({ id: "old", state: "ended", updatedts: 1 }, [JUDGE]),
        view({ id: "new", state: "ended", updatedts: 3 }, [JUDGE2]),
        view({ id: "live", updatedts: 2 }, [JUDGE]),
    ];

    it("lists every pair a tab was in, on either side and in any state, newest first", () => {
        expect(pairsOfTab(pairs, WORKER).map((p) => p.id)).toEqual(["new", "live", "old"]);
        expect(pairsOfTab(pairs, JUDGE2).map((p) => p.id)).toEqual(["new"]);
        expect(pairsOfTab(pairs, "somebody")).toEqual([]);
        expect(pairsOfTab(pairs, null)).toEqual([]);
    });
});

describe("hiddenJudgesOf", () => {
    const resting = (tab: string, workertab: string, more: Partial<PairResting> = {}): PairResting => ({
        tab,
        name: "Judge: " + tab.slice(0, 4),
        workertab,
        pairid: "ended-" + tab.slice(0, 4),
        ts: 1,
        ...more,
    });
    const asleep = { since: 1, freedBytes: 0 };
    const row = (id: string, sleeping?: { since: number; freedBytes: number }, transcriptPath?: string) => ({
        id,
        sleeping,
        transcriptPath,
    });

    it("is the worker's resting judges that are on the roster and asleep, in the list's order", () => {
        const list = [resting(JUDGE, WORKER), resting(JUDGE2, WORKER)];
        const roster = [row(WORKER), row(JUDGE, asleep), row(JUDGE2, asleep)];
        expect(hiddenJudgesOf(WORKER, list, roster)).toEqual([list[0], list[1]]);
    });

    it("puts the judge of the newest round first", () => {
        const list = [resting(JUDGE, WORKER, { ts: 5 }), resting(JUDGE2, WORKER, { ts: 9 })];
        const roster = [row(WORKER), row(JUDGE, asleep), row(JUDGE2, asleep)];
        expect(hiddenJudgesOf(WORKER, list, roster)).toEqual([list[1], list[0]]);
    });

    it("leaves out a judge something woke: it shows as a plain row", () => {
        const list = [resting(JUDGE, WORKER), resting(JUDGE2, WORKER)];
        const roster = [row(WORKER), row(JUDGE), row(JUDGE2, asleep)];
        expect(hiddenJudgesOf(WORKER, list, roster)).toEqual([list[1]]);
    });

    it("leaves out a resting judge that is off the roster: there is no tab to wake", () => {
        const list = [resting(JUDGE, WORKER)];
        expect(hiddenJudgesOf(WORKER, list, [row(WORKER)])).toEqual([]);
    });

    it("leaves out another worker's resting judge", () => {
        const list = [resting(JUDGE, "someone-else"), resting(JUDGE2, WORKER)];
        const roster = [row(WORKER), row(JUDGE, asleep), row(JUDGE2, asleep)];
        expect(hiddenJudgesOf(WORKER, list, roster)).toEqual([list[1]]);
    });

    it("finds the judge of a worker resumed in a new tab by its session", () => {
        const list = [resting(JUDGE, "old-tab", { workersession: "sess-w" })];
        const roster = [row(WORKER, undefined, "/p/sess-w.jsonl"), row(JUDGE, asleep)];
        expect(hiddenJudgesOf(WORKER, list, roster)).toEqual([list[0]]);
        // another session's worker does not take it
        expect(hiddenJudgesOf(WORKER, list, [row(WORKER, undefined, "/p/other.jsonl"), row(JUDGE, asleep)])).toEqual(
            []
        );
    });

    it("is empty with no resting judge at all", () => {
        expect(hiddenJudgesOf(WORKER, [], [row(WORKER)])).toEqual([]);
    });
});

describe("restsUnder", () => {
    const r: PairResting = { tab: JUDGE, name: "j", workertab: "old-tab", pairid: "p", ts: 1, workersession: "sess-w" };

    it("is the worker by its tab, or by its session in another tab", () => {
        expect(restsUnder(r, { id: "old-tab", transcriptPath: undefined })).toBe(true);
        expect(restsUnder(r, { id: WORKER, transcriptPath: "/p/sess-w.jsonl" })).toBe(true);
        expect(restsUnder(r, { id: WORKER, transcriptPath: "/p/other.jsonl" })).toBe(false);
        expect(restsUnder(r, { id: WORKER, transcriptPath: undefined })).toBe(false);
    });

    it("never matches on a session the pair never took", () => {
        expect(restsUnder({ ...r, workersession: undefined }, { id: WORKER, transcriptPath: "/p/.jsonl" })).toBe(false);
    });
});

describe("resumableJudgeOf", () => {
    const resting = (tab: string, more: Partial<PairResting> = {}): PairResting => ({
        tab,
        name: "Judge: w",
        workertab: "old-tab",
        pairid: "ended-" + tab.slice(0, 4),
        ts: 1,
        session: "sess-" + tab.slice(0, 4),
        workersession: "sess-w",
        ...more,
    });
    const worker = { id: WORKER, transcriptPath: "/p/sess-w.jsonl" };

    it("is the newest judge of the resumed worker's session whose tab is gone", () => {
        const older = resting(JUDGE, { ts: 3 });
        const newer = resting(JUDGE2, { ts: 7 });
        expect(resumableJudgeOf([older, newer], [worker], WORKER)).toEqual(newer);
    });

    it("is none while the judge's tab is on the roster: that one is woken or picked", () => {
        expect(resumableJudgeOf([resting(JUDGE)], [worker, { id: JUDGE, transcriptPath: "/p/x.jsonl" }], WORKER)).toBe(
            null
        );
    });

    it("is none when another tab holds the judge's session already", () => {
        const live = { id: "elsewhere", transcriptPath: "/p/sess-4c6b.jsonl" };
        expect(resumableJudgeOf([resting(JUDGE)], [worker, live], WORKER)).toBeNull();
    });

    it("is none for a judge closed while this same worker tab stayed: the person closed it", () => {
        expect(resumableJudgeOf([resting(JUDGE, { workertab: WORKER })], [worker], WORKER)).toBeNull();
    });

    it("is none for a judge with no session, another session's judge, or a worker with no transcript", () => {
        expect(resumableJudgeOf([resting(JUDGE, { session: undefined })], [worker], WORKER)).toBeNull();
        expect(resumableJudgeOf([resting(JUDGE, { workersession: "other" })], [worker], WORKER)).toBeNull();
        expect(resumableJudgeOf([resting(JUDGE)], [{ id: WORKER, transcriptPath: undefined }], WORKER)).toBeNull();
    });
});

describe("relaySeenThrough", () => {
    const at = (h: number, m: number) => new Date(2026, 10, 27, h, m, 20).getTime();
    const v = view({
        messages: [
            msg({ id: "w1", from: "worker", tab: WORKER, ts: at(23, 0), text: "Plan v1" }),
            msg({ id: "j1", from: "judge", tab: JUDGE, ts: at(23, 0), text: "First point\nmore" }),
            msg({ id: "j2", from: "judge", tab: JUDGE, ts: at(23, 0), text: "Second point" }),
            msg({ id: "w2", from: "worker", tab: WORKER, ts: at(23, 2), text: "Plan v2" }),
            msg({ id: "j3", from: "judge", tab: JUDGE, ts: at(23, 3), text: "Third point" }),
        ],
    });

    it("counts through the judge message the relayed card is, matched by its time and first line", () => {
        expect(relaySeenThrough(v, JUDGE, "23:00", 'From the judge "x", 23:00:\n> Plan v1\nSecond point')).toBe(3);
        expect(relaySeenThrough(v, JUDGE, "23:03", 'From the judge "x", 23:03:\nThird point')).toBe(5);
    });

    it("takes the earliest of that judge's messages at that time when no first line matches", () => {
        expect(relaySeenThrough(v, JUDGE, "23:00", "reworded")).toBe(2);
    });

    it("is null for another judge, a time with no message of it, or an empty pair", () => {
        expect(relaySeenThrough(v, JUDGE2, "23:00", "First point")).toBeNull();
        expect(relaySeenThrough(v, JUDGE, "22:59", "First point")).toBeNull();
        expect(relaySeenThrough(view({ messages: [] }), JUDGE, null, "x")).toBeNull();
    });
});
