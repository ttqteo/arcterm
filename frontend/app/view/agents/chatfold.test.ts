// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentActionEntry } from "./agentsviewmodel";
import { foldStoreKey, foldTurns, withoutLifted } from "./chatfold";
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
