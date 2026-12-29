// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentActionEntry } from "./agentsviewmodel";
import { foldsDrawn, foldStateOf, foldStoreKey, foldTurns, LONG_REPLY_CHARS, withoutLifted } from "./chatfold";
import type { AgentPart, ChatItem } from "./chatmodel";
import type { PlacedSteps } from "./chatsteplist";

const T0 = 1_700_000_000_000;

const you = (n: number, at?: number): ChatItem => ({
    kind: "you",
    key: `you:${n}`,
    text: "do it",
    ...(at != null ? { at } : {}),
});
const sent = (n: number): ChatItem => ({
    kind: "sent",
    key: `sent:${n}`,
    from: "run",
    header: "run prompt",
    lines: [],
});
const btw = (n: number): ChatItem => ({
    kind: "you",
    key: `you:${n}`,
    command: "/btw hi",
    btw: { answer: "hi" },
});
const sideChat = (n: number): ChatItem => ({
    kind: "you",
    key: `you:${n}`,
    command: "/btw hi",
    sideChat: { chatId: "c", question: "hi" },
});
const compaction = (n: number): ChatItem => ({
    kind: "marker",
    key: `marker:${n}`,
    item: { kind: "compaction", index: n } as any,
});
const interrupted = (n: number): ChatItem => ({
    kind: "marker",
    key: `marker:${n}`,
    item: { kind: "interrupted", index: n } as any,
});
const notification = (n: number): ChatItem => ({
    kind: "marker",
    key: `marker:${n}`,
    item: { kind: "notification", index: n, summary: "done" } as any,
});
const agent = (n: number, ...parts: AgentPart[]): ChatItem => ({ kind: "agent", key: `agent:${n}`, parts });

const prose = (text: string, at?: number): AgentPart => ({ kind: "prose", text, ...(at != null ? { at } : {}) });
const call = (verb: string, extra: Partial<AgentActionEntry> = {}): AgentActionEntry => ({
    kind: "action",
    verb,
    target: `${verb}-target`,
    outcome: "ok",
    ...extra,
});
const edit = (path: string, adds: number, dels: number, extra: Partial<AgentActionEntry> = {}): AgentActionEntry =>
    call("edited", {
        path,
        detail: { kind: "edit", files: [{ path, badge: "M", adds, dels, lines: [] }] },
        ...extra,
    });
const work = (actions: AgentActionEntry[] = [call("read")], durationMs = 0): AgentPart => ({
    kind: "work",
    work: { kind: "work", startIndex: 0, actions, durationMs, failed: 0, files: [], adds: 0, dels: 0 },
});
const card = (kind: string, n: number): AgentPart => ({ kind, key: `${kind}:${n}` }) as unknown as AgentPart;

describe("foldTurns: what folds", () => {
    it("folds the first four parts of a finished turn into one fold, the last prose is the answer", () => {
        const items = [you(1), agent(2, prose("a"), work(), prose("b"), work(), prose("answer"))];
        const t = foldTurns(items, { live: false });
        expect(t.folds).toHaveLength(1);
        const f = t.folds[0];
        expect(f.key).toBe("you:1");
        expect(f.turn).toBe("you:1");
        expect(f.side).toBe(0);
        expect(f.line).toBe("agent:2#0");
        expect(f.parts).toEqual(["agent:2#0", "agent:2#1", "agent:2#2", "agent:2#3"]);
        expect(f.items).toEqual([]);
        expect(t.byPart.get("agent:2#3")).toBe(f);
        expect(t.byPart.has("agent:2#4")).toBe(false);
        expect(t.lineAt.get("agent:2#0")).toBe(f);
        expect(t.lineAt.size).toBe(1);
    });

    it("makes no fold of a prose-only turn; a turn ending on a work part folds everything and has no answer", () => {
        const proseOnly = foldTurns([you(1), agent(2, prose("a"), prose("b"))], { live: false });
        expect(proseOnly.folds).toEqual([]);
        // the turn is still known, for its files and boards
        expect(proseOnly.turns.get("agent:2")?.parts).toHaveLength(2);

        const ends = foldTurns([you(1), agent(2, prose("a"), work(), prose("b"), work())], { live: false });
        expect(ends.folds).toHaveLength(1);
        expect(ends.folds[0].parts).toEqual(["agent:2#0", "agent:2#1", "agent:2#2", "agent:2#3"]);
    });

    it("folds nothing of the live turn and marks its entry live; the same turn folds once it is over", () => {
        const items = [you(1), agent(2, prose("a"), work(), prose("b"))];
        const live = foldTurns(items, { live: true });
        expect(live.folds).toEqual([]);
        expect(live.turns.get("agent:2")?.live).toBe(true);
        const over = foldTurns(items, { live: false });
        expect(over.folds).toHaveLength(1);
        expect(over.turns.get("agent:2")?.live).toBe(false);
    });

    it("keeps the turns before the live one folded", () => {
        const items = [you(1), agent(2, work(), prose("done")), you(3), agent(4, prose("a"), work())];
        const t = foldTurns(items, { live: true });
        expect(t.folds.map((f) => f.key)).toEqual(["you:1"]);
        expect(t.turns.get("agent:2")?.live).toBe(false);
        expect(t.turns.get("agent:4")?.live).toBe(true);
        // a message of yours queued mid-work with nothing after it yet: the work before it is finished
        const queued = foldTurns([you(1), agent(2, work(), prose("done")), you(3)], { live: true });
        expect(queued.folds).toHaveLength(1);
        expect(queued.turns.get("agent:2")?.live).toBe(false);
    });

    it("folds nothing of a last turn held open, which is over all the same; the turns before it fold", () => {
        const items = [you(1), agent(2, work(), prose("done")), you(3), agent(4, prose("a"), work(), prose("b"))];
        const t = foldTurns(items, { live: false, heldOpen: true });
        expect(t.folds.map((f) => f.key)).toEqual(["you:1"]);
        // over, so its files card shows
        expect(t.turns.get("agent:4")?.live).toBe(false);
        expect(t.turns.get("agent:4")?.parts).toHaveLength(3);
    });

    it("folds the turn that was held open once a background task's notice opens the next one", () => {
        const items = [you(1), agent(2, work(), prose("waiting")), notification(3), agent(4, prose("passed"))];
        const t = foldTurns(items, { live: false, heldOpen: true });
        expect(t.folds.map((f) => f.key)).toEqual(["you:1"]);
    });

    it("splits a turn at a card that stays out, the second side keyed `.1`", () => {
        for (const kind of ["ask", "verdict", "handoff", "docreview", "runstart"]) {
            const items = [you(1), agent(2, work(), card(kind, 3), work(), prose("answer"))];
            const t = foldTurns(items, { live: false });
            expect(t.folds.map((f) => [f.key, f.side, f.parts, f.line])).toEqual([
                ["you:1", 0, ["agent:2#0"], "agent:2#0"],
                ["you:1.1", 1, ["agent:2#2"], "agent:2#2"],
            ]);
            expect(t.byPart.has("agent:2#1")).toBe(false);
        }
    });

    it("keeps one fold when staysOut says a runstart draws no card; a councilstart or a boarddraw never splits", () => {
        const runstart = [you(1), agent(2, work(), card("runstart", 3), work(), prose("answer"))];
        const staysOut = (part: AgentPart) => part.kind === "ask";
        const one = foldTurns(runstart, { live: false, staysOut });
        expect(one.folds).toHaveLength(1);
        expect(one.folds[0].parts).toEqual(["agent:2#0", "agent:2#1", "agent:2#2"]);

        for (const kind of ["councilstart", "boarddraw"]) {
            const t = foldTurns([you(1), agent(2, work(), card(kind, 3), work(), prose("answer"))], { live: false });
            expect(t.folds).toHaveLength(1);
            expect(t.folds[0].parts).toEqual(["agent:2#0", "agent:2#1", "agent:2#2"]);
        }
    });

    it("folds a side only when it holds a work part", () => {
        // the first side is prose only: it stays in view, and the second side keeps its `.1` key
        const t = foldTurns([you(1), agent(2, prose("which?"), card("ask", 3), work(), prose("answer"))], {
            live: false,
        });
        expect(t.folds.map((f) => f.key)).toEqual(["you:1.1"]);
        expect(t.byPart.has("agent:2#0")).toBe(false);
        // a turn of a question and an answer, no work at all
        expect(foldTurns([you(1), agent(2, card("ask", 3), prose("ok"))], { live: false }).folds).toEqual([]);
    });

    it("keeps every part after the last work part out, cards between them too", () => {
        const items = [
            you(1),
            agent(2, work(), prose("a"), card("verdict", 3), prose("b"), card("agentsend", 4), prose("c")),
        ];
        const t = foldTurns(items, { live: false });
        expect(t.folds).toHaveLength(1);
        expect(t.folds[0].parts).toEqual(["agent:2#0"]);
        for (const p of [1, 2, 3, 4, 5]) {
            expect(t.byPart.has(`agent:2#${p}`)).toBe(false);
        }
    });

    it("folds an agent card that comes straight after the last work part, as it folds mid-turn", () => {
        const t = foldTurns([you(1), agent(2, work(), card("agentsend", 3), card("agentanswer", 4), prose("done"))], {
            live: false,
        });
        expect(t.folds[0].parts).toEqual(["agent:2#0", "agent:2#1", "agent:2#2"]);
    });

    it("draws the line at the first part that draws, past a boarddraw before the work", () => {
        const t = foldTurns([you(1), agent(2, card("boarddraw", 3), work(), prose("answer"))], { live: false });
        expect(t.folds[0].parts).toEqual(["agent:2#0", "agent:2#1"]);
        expect(t.folds[0].line).toBe("agent:2#1");
    });
});

describe("foldTurns: a long reply that opens the turn", () => {
    const long = "x".repeat(LONG_REPLY_CHARS);
    const short = "x".repeat(LONG_REPLY_CHARS - 1);

    it("stays in view above the line, the turn ending on a tool or on an answer", () => {
        const ends = foldTurns([you(1), agent(2, prose(long), work(), prose("b"), work())], { live: false });
        expect(ends.folds).toHaveLength(1);
        expect(ends.folds[0].key).toBe("you:1");
        expect(ends.folds[0].line).toBe("agent:2#1");
        expect(ends.folds[0].parts).toEqual(["agent:2#1", "agent:2#2", "agent:2#3"]);

        const answered = foldTurns([you(1), agent(2, prose(long), work(), prose("answer"))], { live: false });
        expect(answered.folds[0].parts).toEqual(["agent:2#1"]);
    });

    it("folds when it is short, and when it comes after a tool", () => {
        const opening = foldTurns([you(1), agent(2, prose(short), work())], { live: false });
        expect(opening.folds[0].parts).toEqual(["agent:2#0", "agent:2#1"]);
        const middle = foldTurns([you(1), agent(2, work(), prose(long), work())], { live: false });
        expect(middle.folds[0].parts).toEqual(["agent:2#0", "agent:2#1", "agent:2#2"]);
    });

    it("reads replies in a row as one, and does not count a step list", () => {
        const half = "x".repeat(LONG_REPLY_CHARS / 2);
        const two = foldTurns([you(1), agent(2, prose(half), prose(half), work())], { live: false });
        expect(two.folds[0].parts).toEqual(["agent:2#2"]);
        const steps = `Starting.\n\n\`\`\`arc-steps\n[>] ${long}\n\`\`\``;
        const listed = foldTurns([you(1), agent(2, prose(steps), work())], { live: false });
        expect(listed.folds[0].parts).toEqual(["agent:2#0", "agent:2#1"]);
    });

    it("stays only as a reply to a message of yours", () => {
        for (const opener of [sent(1), notification(1)]) {
            const t = foldTurns([opener, agent(2, prose(long), work())], { live: false });
            expect(t.folds[0].parts).toEqual(["agent:2#0", "agent:2#1"]);
        }
    });

    it("still counts the time from your message", () => {
        const items = [
            you(1, T0),
            agent(2, prose(long, T0 + 5_000), work([call("read", { startedAt: T0 + 9_000, durationMs: 1_000 })])),
        ];
        expect(foldTurns(items, { live: false }).folds[0].time).toBe("Worked for 10s");
    });

    it("keeps its row in view when the work is in a later row", () => {
        const items = [you(1), agent(2, prose(long)), compaction(3), agent(4, work(), prose("answer"))];
        const f = foldTurns(items, { live: false }).folds[0];
        expect(f.line).toBe("agent:4#0");
        expect(f.items).toEqual([]);
    });

    it("leaves its step list where it is", () => {
        const placed = new Map<string, PlacedSteps | null>([["agent:2#0", { anchor: "a", steps: [], phase: "over" }]]);
        const t = foldTurns([you(1), agent(2, prose(long), work())], { live: false, placed });
        expect(t.folds[0].steps).toBeNull();
    });
});

describe("foldTurns: turns spanning rows", () => {
    it("folds a turn over several agent items as one, with the rows inside it", () => {
        const items = [
            you(1),
            agent(2, prose("a"), work()),
            compaction(3),
            agent(4, work()),
            btw(5),
            agent(6, work(), prose("answer")),
            interrupted(7),
        ];
        const t = foldTurns(items, { live: false });
        expect(t.folds).toHaveLength(1);
        const f = t.folds[0];
        expect(f.line).toBe("agent:2#0");
        expect(f.parts).toEqual(["agent:2#0", "agent:2#1", "agent:4#0", "agent:6#0"]);
        // the marker, the /btw and the middle agent item whose every part folds; never the line's own item, the item with the
        // answer, or the interruption that ends the turn
        expect(f.items).toEqual(["marker:3", "agent:4", "you:5"]);
        expect([...t.byItem.keys()].sort()).toEqual(["agent:4", "marker:3", "you:5"]);
        expect(t.byItem.get("marker:3")).toBe(f);
        expect(t.byItem.has("marker:7")).toBe(false);
        expect(t.endOf.get("agent:2")).toBe("agent:6");
        expect(t.endOf.get("agent:4")).toBe("agent:6");
        expect(t.endOf.get("agent:6")).toBe("agent:6");
        expect([...t.turns.keys()]).toEqual(["agent:6"]);
        expect(t.turns.get("agent:6")?.parts).toHaveLength(5);
    });

    it("folds a turn that starts on an agent item, and leaves a marker before the fold in view", () => {
        const items = [compaction(1), agent(2, work(), prose("a"), work()), btw(3), agent(4, work())];
        const t = foldTurns(items, { live: false });
        expect(t.folds[0].turn).toBe("marker:1");
        expect(t.folds[0].key).toBe("marker:1");
        // the /btw inside; the compaction before the first part stays, and so does the last item, which holds work alone
        // but carries the turn's files and boards
        expect(t.folds[0].items).toEqual(["you:3"]);
        expect(t.byItem.has("marker:1")).toBe(false);
        expect(t.byItem.has("agent:4")).toBe(false);
        expect(t.byPart.get("agent:4#0")).toBe(t.folds[0]);
    });

    it("folds the turn's last agent row whole when nothing is drawn under it, the turn still ending there", () => {
        const items = [you(1), agent(2, prose("a"), work()), compaction(3), agent(4, work())];
        const none = foldTurns(items, { live: false, drawsUnder: () => false });
        const f = none.folds[0];
        expect(f.items).toEqual(["marker:3", "agent:4"]);
        expect(none.byItem.get("agent:4")).toBe(f);
        expect(none.byPart.get("agent:4#0")).toBe(f);
        // the turn's files, boards and canvas peek are still read at the last row, and it is still where the turn ends
        expect([...none.turns.keys()]).toEqual(["agent:4"]);
        expect(none.turns.get("agent:4")?.parts).toHaveLength(3);
        expect(none.endOf.get("agent:2")).toBe("agent:4");
        expect(none.endOf.get("agent:4")).toBe("agent:4");
        // something drawn under it, or nobody asked: the row stays
        for (const opts of [{ live: false, drawsUnder: () => true }, { live: false }]) {
            const stays = foldTurns(items, opts);
            expect(stays.folds[0].items).toEqual(["marker:3"]);
            expect(stays.byItem.has("agent:4")).toBe(false);
        }
    });

    it("never folds the last row whole when it holds the line or a part that stays, and does not ask", () => {
        const asked: number[] = [];
        const drawsUnder = () => {
            asked.push(1);
            return false;
        };
        // the line's own row is the turn's last: its parts fold, the row stays
        const one = foldTurns([you(1), agent(2, work())], { live: false, drawsUnder });
        expect(one.folds[0].items).toEqual([]);
        expect(one.byItem.has("agent:2")).toBe(false);
        // the answer is in the last row
        const answer = foldTurns([you(1), agent(2, work()), compaction(3), agent(4, work(), prose("answer"))], {
            live: false,
            drawsUnder,
        });
        expect(answer.folds[0].items).toEqual(["marker:3"]);
        expect(answer.byItem.has("agent:4")).toBe(false);
        // a card that stays out is in the last row: it splits the turn and the row keeps it
        const card1 = foldTurns([you(1), agent(2, work()), compaction(3), agent(4, work(), card("ask", 5))], {
            live: false,
            drawsUnder,
        });
        expect(card1.byItem.has("agent:4")).toBe(false);
        expect(card1.byPart.get("agent:4#0")).toBe(card1.folds[0]);
        expect(card1.byPart.has("agent:4#1")).toBe(false);
        expect(asked).toEqual([]);
    });

    it("asks drawsUnder with the parts of every agent item of the turn, an edit before the compaction included", () => {
        const given: (readonly AgentPart[])[] = [];
        const edited = work([edit("/r/a.ts", 3, 1)]);
        const items = [you(1), agent(2, prose("a"), edited), compaction(3), agent(4, work())];
        const t = foldTurns(items, {
            live: false,
            drawsUnder: (parts) => {
                given.push(parts);
                return parts.some((part) => part.kind === "work" && part.work.actions.some((a) => a.path != null));
            },
        });
        expect(given).toHaveLength(1);
        expect(given[0]).toEqual(t.turns.get("agent:4")?.parts);
        expect(given[0]).toContain(edited);
        // it holds an edit, so the files line hangs under the last row, which stays
        expect(t.byItem.has("agent:4")).toBe(false);
    });

    it("starts a new turn at a notification marker, not at a side-chat link", () => {
        const two = foldTurns([you(1), agent(2, work(), prose("a")), notification(3), agent(4, work(), prose("b"))], {
            live: false,
        });
        expect(two.folds.map((f) => f.key)).toEqual(["you:1", "marker:3"]);
        expect(two.folds.map((f) => f.turn)).toEqual(["you:1", "marker:3"]);
        expect([...two.turns.keys()]).toEqual(["agent:2", "agent:4"]);
        // the notification is the opener of the second turn, so it is not inside the first
        expect(two.byItem.has("marker:3")).toBe(false);

        const one = foldTurns([you(1), agent(2, work(), prose("a")), sideChat(3), agent(4, work(), prose("b"))], {
            live: false,
        });
        expect(one.folds).toHaveLength(1);
        expect(one.folds[0].items).toEqual(["you:3"]);
        expect(one.turns.size).toBe(1);
    });

    it("starts a turn at a sent card and at a command of yours", () => {
        const t = foldTurns([sent(1), agent(2, work(), prose("a")), you(3), agent(4, work(), prose("b"))], {
            live: false,
        });
        expect(t.folds.map((f) => f.key)).toEqual(["sent:1", "you:3"]);
    });
});

describe("foldTurns: the line's text", () => {
    it("reads the wall clock from the message of yours to the answer", () => {
        const items = [
            you(1, T0),
            agent(
                2,
                prose("a", T0 + 5_000),
                work([call("read", { startedAt: T0 + 6_000, durationMs: 4_000 })]),
                prose("answer", T0 + 192_000)
            ),
        ];
        expect(foldTurns(items, { live: false }).folds[0].time).toBe("Worked for 3m 12s");
    });

    it("measures a split fold on its own side", () => {
        const items = [
            you(1, T0),
            agent(
                2,
                prose("a", T0 + 5_000),
                work([call("read", { startedAt: T0 + 6_000, durationMs: 4_000 })]),
                card("ask", 3),
                work([call("read", { startedAt: T0 + 60_000, durationMs: 10_000 })]),
                prose("answer", T0 + 75_000)
            ),
        ];
        const t = foldTurns(items, { live: false });
        // the first side, from the message to its last call's end; the second, from its first call to the answer
        expect(t.folds.map((f) => f.time)).toEqual(["Worked for 10s", "Worked for 15s"]);
    });

    it("starts at the first member when the turn's opener has no time", () => {
        const items = [
            sent(1),
            agent(
                2,
                work([
                    call("read", { startedAt: T0, durationMs: 2_000 }),
                    call("read", { startedAt: T0 + 8_000, durationMs: 2_000 }),
                ]),
                prose("answer", T0 + 30_000)
            ),
        ];
        expect(foldTurns(items, { live: false }).folds[0].time).toBe("Worked for 30s");
    });

    it("falls back to the summed tool time without timestamps, and reads plain Worked with none", () => {
        const some = foldTurns(
            [you(1), agent(2, work([call("read")], 3_000), work([call("read")], 4_000), prose("answer"))],
            { live: false }
        );
        expect(some.folds[0].time).toBe("Worked for 7s");
        const none = foldTurns([you(1), agent(2, work(), prose("answer"))], { live: false });
        expect(none.folds[0].time).toBe("Worked");
        // an end that is not after the start counts as no clock at all
        const flat = foldTurns([you(1, T0 + 9_000), agent(2, work([call("read")], 2_000), prose("answer", T0))], {
            live: false,
        });
        expect(flat.folds[0].time).toBe("Worked for 2s");
    });
});

describe("foldTurns: the line's counts", () => {
    it("sums only the edits that succeeded, and counts the calls that failed", () => {
        const items = [
            you(1),
            agent(
                2,
                work([
                    edit("/r/a.ts", 3, 1),
                    edit("/r/b.ts", 100, 100, { outcome: "fail" }),
                    edit("/r/c.ts", 50, 50, { outcome: "blocked" }),
                    call("ran", { outcome: "fail" }),
                ]),
                prose("mid"),
                work([edit("/r/a.ts", 2, 0)]),
                prose("answer")
            ),
        ];
        const f = foldTurns(items, { live: false }).folds[0];
        expect(f.edits).toEqual({ adds: 5, dels: 1 });
        expect(f.failed).toBe(2);
    });

    it("has no edits when nothing it holds edited, and a clean line when nothing failed", () => {
        const f = foldTurns(
            [you(1), agent(2, work([call("read"), edit("/r/a.ts", 4, 4, { outcome: "fail" })]), prose("a"))],
            {
                live: false,
            }
        ).folds[0];
        expect(f.edits).toBeNull();
        expect(f.failed).toBe(1);
        const clean = foldTurns([you(1), agent(2, work([call("read")]), prose("a"))], { live: false }).folds[0];
        expect(clean.edits).toBeNull();
        expect(clean.failed).toBe(0);
    });

    it("counts a fold's own side only", () => {
        const items = [
            you(1),
            agent(2, work([edit("/r/a.ts", 1, 0)]), card("ask", 3), work([edit("/r/b.ts", 7, 2)]), prose("answer")),
        ];
        const t = foldTurns(items, { live: false });
        expect(t.folds.map((f) => f.edits)).toEqual([
            { adds: 1, dels: 0 },
            { adds: 7, dels: 2 },
        ]);
    });
});

describe("foldTurns: the lifted step list", () => {
    const list = (anchor: string): PlacedSteps => ({ anchor, steps: [{ text: "a", state: "done" }], phase: "over" });

    it("names the first folded prose part whose step list is drawn there, and withoutLifted nulls exactly it", () => {
        const items = [you(1), agent(2, prose("plan"), work(), prose("update"), work(), prose("answer with a list"))];
        const placed = new Map<string, PlacedSteps | null>([
            ["agent:2#0", list("x")],
            ["agent:2#2", null],
            // a list in the answer is not folded away: it is not lifted
            ["agent:2#4", null],
        ]);
        const t = foldTurns(items, { live: false, placed });
        expect(t.folds[0].steps).toBe("agent:2#0");
        const lifted = withoutLifted(placed, t);
        expect(lifted.get("agent:2#0")).toBeNull();
        expect(lifted.get("agent:2#2")).toBeNull();
        expect([...lifted.keys()].sort()).toEqual(["agent:2#0", "agent:2#2", "agent:2#4"]);
        // the input is left as it was
        expect(placed.get("agent:2#0")).not.toBeNull();
    });

    it("skips a list that is in the answer, and has none with no placed map", () => {
        const items = [you(1), agent(2, prose("a"), work(), prose("answer"))];
        const inAnswer = new Map<string, PlacedSteps | null>([["agent:2#2", list("y")]]);
        const t = foldTurns(items, { live: false, placed: inAnswer });
        expect(t.folds[0].steps).toBeNull();
        expect(withoutLifted(inAnswer, t).get("agent:2#2")).not.toBeNull();
        expect(foldTurns(items, { live: false }).folds[0].steps).toBeNull();
    });

    it("lifts the list of the side that holds it", () => {
        const items = [you(1), agent(2, work(), card("ask", 3), prose("plan"), work(), prose("answer"))];
        const placed = new Map<string, PlacedSteps | null>([["agent:2#2", list("z")]]);
        const t = foldTurns(items, { live: false, placed });
        expect(t.folds.map((f) => f.steps)).toEqual([null, "agent:2#2"]);
    });

    it("hands back the very map it was given when no fold lifts a list, so nothing that reads it gets a new one", () => {
        const items = [you(1), agent(2, prose("a"), work(), prose("answer"))];
        const placed = new Map<string, PlacedSteps | null>([["agent:2#2", list("y")]]);
        const t = foldTurns(items, { live: false, placed });
        expect(withoutLifted(placed, t)).toBe(placed);
        // a list of the turn that is already left out is not lifted again
        const gone = new Map<string, PlacedSteps | null>([["agent:2#0", null]]);
        expect(withoutLifted(gone, foldTurns(items, { live: false, placed: gone }))).toBe(gone);
        expect(withoutLifted(new Map(), foldTurns(items, { live: true }))).toEqual(new Map());
    });
});

describe("foldsDrawn", () => {
    // two finished turns; the second spans two agent items, split by a compaction, and its fold's line is in the first
    const items = [
        you(1),
        agent(2, work(), prose("a")),
        you(3),
        agent(4, prose("p"), work(), prose("x")),
        compaction(5),
        agent(6, work(), prose("done")),
    ];
    const all = foldTurns(items, { live: false });

    it("is the folds themselves when every fold a drawn item belongs to has its line", () => {
        expect(all.folds.map((f) => f.line)).toEqual(["agent:2#0", "agent:4#0"]);
        expect(foldsDrawn(all, items)).toBe(all);
        // a window that starts at the item that holds the line, or inside the first turn
        expect(foldsDrawn(all, items.slice(2))).toBe(all);
        expect(foldsDrawn(all, items.slice(3))).toBe(all);
        expect(foldsDrawn(all, items.slice(1))).toBe(all);
    });

    it("leaves a turn above the window alone: none of it is drawn, so nothing drawn reads it", () => {
        const window = items.slice(2);
        expect(foldsDrawn(all, window).folds).toContain(all.folds[0]);
        expect(foldsDrawn(all, window)).toBe(all);
    });

    it("is the folds themselves for a conversation with none, and for no item drawn", () => {
        const none = foldTurns([you(1), agent(2, prose("a"))], { live: false });
        expect(foldsDrawn(none, [you(1), agent(2, prose("a"))])).toBe(none);
        expect(foldsDrawn(all, [])).toBe(all);
    });

    it("leaves out a fold whose line item is not drawn while another of its members is, from every map", () => {
        // a window starting at the compaction: the turn's agent item with the line is above it
        const cut = foldsDrawn(all, items.slice(4));
        expect(cut).not.toBe(all);
        expect(cut.folds).toEqual([all.folds[0]]);
        expect(cut.byPart.has("agent:6#0")).toBe(false);
        expect(cut.byItem.has("marker:5")).toBe(false);
        expect(cut.lineAt.has("agent:4#0")).toBe(false);
        // the turn above the window and the turns' own record are as they were
        expect(cut.byPart.get("agent:2#0")).toBe(all.folds[0]);
        expect(cut.turns).toBe(all.turns);
        expect(cut.endOf).toBe(all.endOf);
        // and the input is left as it was
        expect(all.byPart.has("agent:6#0")).toBe(true);
        expect(all.folds).toHaveLength(2);
        // a window that starts at the last agent item reads the same way
        expect(foldsDrawn(all, items.slice(5)).folds).toEqual([all.folds[0]]);
    });

    it("hands the same object again for the same window and the same cut, a render after a render", () => {
        const first = foldsDrawn(all, items.slice(4));
        expect(foldsDrawn(all, [...items.slice(4)])).toBe(first);
        // another window that cuts the same fold is the same cut
        expect(foldsDrawn(all, items.slice(5))).toBe(first);
        // a cut that differs is a different object, and the same folds rebuilt are not the same `all`
        expect(foldsDrawn(all, items.slice(1))).toBe(all);
        expect(foldsDrawn(foldTurns(items, { live: false }), items.slice(4))).not.toBe(first);
    });
});

describe("foldStateOf: what a landing block changes", () => {
    const view = { open: () => false, steps: new Map<string, PlacedSteps | null>(), keyOffset: 0 };
    // finished turns, then the turn under way, whose last agent item gains a prose part with each block that lands; every
    // call builds new objects, as chatItems does for each change to the transcript
    const conversation = (blocks: number): ChatItem[] => [
        you(1, T0),
        agent(2, work([call("read"), edit("a.ts", 3, 1)], 4_000), prose("done", T0 + 5_000)),
        you(3, T0 + 10_000),
        agent(4, prose("looking", T0 + 11_000), work([call("read")], 2_000), prose("answer", T0 + 14_000)),
        you(5, T0 + 20_000),
        agent(
            6,
            prose("starting", T0 + 21_000),
            work([call("read")], 1_000),
            ...Array.from({ length: blocks }, (_, b) => prose(`block ${b}`, T0 + 22_000 + b * 150))
        ),
    ];
    const states = (items: ChatItem[], opts: { live: boolean }) => {
        const t = foldTurns(items, opts);
        return items.map((item) => foldStateOf(item, t, view));
    };

    it("is the folds' value, not their objects: folds rebuilt with the same contents read the same", () => {
        const before = foldTurns(conversation(3), { live: true });
        const after = foldTurns(conversation(4), { live: true });
        // new objects every time, the same contents
        expect(after.folds[0]).not.toBe(before.folds[0]);
        expect(after.folds).toEqual(before.folds);
        const a = states(conversation(3), { live: true });
        // finished turns do read something: a line, its time and its counts
        expect(a[1]).toContain("line:0:you:1:false:Worked for 5s:3:1:0:0:");
        expect(a[3]).toContain("part:0:you:3:false");
        expect(states(conversation(3), { live: true })).toEqual(a);
    });

    it("does not change for any item when a block lands in the turn under way: it folds nothing, so no kept element redraws", () => {
        const before = states(conversation(3), { live: true });
        const after = states(conversation(4), { live: true });
        expect(after).toEqual(before);
        // the turn under way reads that it is, and holds no fold
        expect(before[5]).toBe("turn:true\n");
        // and many blocks more are the same
        expect(states(conversation(30), { live: true })).toEqual(before);
    });

    it("changes only the items of the turn that ends, when it does", () => {
        const live = states(conversation(4), { live: true });
        const over = states(conversation(4), { live: false });
        expect(over.slice(0, 5)).toEqual(live.slice(0, 5));
        expect(over[5]).not.toBe(live[5]);
        expect(over[5]).toContain("turn:false");
        expect(over[5]).toContain("line:0:you:5:false");
    });

    it("reads whether a fold is open, and the window's offset the person's opened folds are kept by", () => {
        const items = conversation(2);
        const t = foldTurns(items, { live: false });
        const closed = foldStateOf(items[3], t, view);
        const opened = foldStateOf(items[3], t, { ...view, open: (f) => f.key === "you:3" });
        expect(opened).not.toBe(closed);
        expect(opened).toContain("part:0:you:3:true");
        expect(foldStateOf(items[3], t, { ...view, keyOffset: 2 })).not.toBe(closed);
    });
});

describe("foldStoreKey", () => {
    it("is the opener's entry index less the offset, with the side after a dot", () => {
        const t = foldTurns([you(12), agent(13, work(), card("ask", 14), work(), prose("answer"))], { live: false });
        expect(foldStoreKey(t.folds[0], 2)).toBe("10");
        expect(foldStoreKey(t.folds[1], 2)).toBe("10.1");
        expect(foldStoreKey(t.folds[0], 0)).toBe("12");
    });

    it("reads past a suffix of the key, and falls back to the whole key for one with no index", () => {
        const t = foldTurns([{ ...(you(5) as any), key: "you:5.ran0" } as ChatItem, agent(6, work(), prose("a"))], {
            live: false,
        });
        expect(foldStoreKey(t.folds[0], 1)).toBe("4");
        expect(foldStoreKey({ ...t.folds[0], turn: "odd", key: "odd" }, 1)).toBe("odd");
    });
});
