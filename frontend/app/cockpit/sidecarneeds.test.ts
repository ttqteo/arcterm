// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { IDLE_GRACE_MS, type AgentEntry } from "@/app/view/agents/agentsviewmodel";
import { queueRows, type PeekRow } from "@/app/view/jarvis/petpeekmodel";
import { describe, expect, it } from "vitest";
import {
    endsInQuestion,
    isUrgentKind,
    lastQuestion,
    learnActOf,
    needActsOf,
    needLabel,
    sidecarNeeds,
    type NeedsInput,
} from "./sidecarneeds";
import type { SidecarTile, SidecarTileState } from "./sidecartypes";

const NOW = 1_800_000_000_000;
const MIN = 60_000;

const say = (text: string): AgentEntry => ({ kind: "message", text });
const you = (text: string): AgentEntry => ({ kind: "user", text });
const act = (verb: string, target: string): AgentEntry => ({ kind: "action", verb, target, outcome: "ok" });

function tile(id: string, state: SidecarTileState, over: Partial<SidecarTile> = {}): SidecarTile {
    return { id, name: `agent-${id}`, runtime: "Claude · opus", state, ...over };
}

function item(over: Partial<AttentionItem>): AttentionItem {
    return {
        kind: "dag-gate",
        key: "k",
        source: "ship it",
        text: "approve t-1",
        action: "Review",
        phaseidx: 0,
        waitingsince: NOW - 10 * MIN,
        ...over,
    } as AttentionItem;
}

function input(over: Partial<NeedsInput> = {}): NeedsInput {
    return { tiles: [], entriesById: {}, jarvis: [], now: NOW, ...over };
}

describe("endsInQuestion", () => {
    it("returns the last sentence when the text ends in a question mark", () => {
        expect(endsInQuestion("Done. Bạn chọn (a) hay (b)?")).toBe("Bạn chọn (a) hay (b)?");
    });

    it("counts a full-width question mark", () => {
        expect(endsInQuestion("終わりました。どちらにしますか？")).toBe("どちらにしますか？");
    });

    it("ignores trailing markdown and quotes", () => {
        expect(endsInQuestion("All green. Should I merge it?**")).toBe("Should I merge it?");
        expect(endsInQuestion("All green. Is that ok?`")).toBe("Is that ok?");
        expect(endsInQuestion("All green. (Is that ok?')")).toBe("(Is that ok?");
        expect(endsInQuestion('All green. Is that ok?"')).toBe("Is that ok?");
    });

    it("is null when the text does not end in a question", () => {
        expect(endsInQuestion("Done.")).toBeNull();
        expect(endsInQuestion("Why? Because.")).toBeNull();
    });

    it("is null for a question mark inside a trailing code fence", () => {
        expect(endsInQuestion("```\nx?\n```")).toBeNull();
        expect(endsInQuestion("Look at this.\n```\nwhy?\n```")).toBeNull();
    });

    it("is null for empty text", () => {
        expect(endsInQuestion("")).toBeNull();
    });

    // a stop inside a word is no sentence end: the row read "json` giúp bạn?"
    it("does not cut at a dot inside a file name, a version or a number", () => {
        expect(endsInQuestion("Probe chạy nền. Bạn muốn mình kiểm lại file `controls_probe.json` giúp bạn?")).toBe(
            "Bạn muốn mình kiểm lại file `controls_probe.json` giúp bạn?"
        );
        expect(endsInQuestion("Built. Ship 1.9.0 or wait for 0.5 more?")).toBe("Ship 1.9.0 or wait for 0.5 more?");
        expect(endsInQuestion("Done. Is a?b the right key?")).toBe("Is a?b the right key?");
    });

    it("cuts the sentence at the last full stop, bang, question mark, ideographic stop or newline", () => {
        expect(endsInQuestion("First part! Second part?")).toBe("Second part?");
        expect(endsInQuestion("Is it? Really?")).toBe("Really?");
        expect(endsInQuestion("Line one\nline two ok?")).toBe("line two ok?");
        expect(endsInQuestion("OK。Tiếp tục không?")).toBe("Tiếp tục không?");
    });

    it("keeps the whole text when it has no earlier boundary", () => {
        expect(endsInQuestion("  Want me to continue?  ")).toBe("Want me to continue?");
    });
});

describe("lastQuestion", () => {
    it("reads the last message's question", () => {
        expect(lastQuestion([say("Working on it."), say("Merge now?")])).toBe("Merge now?");
    });

    it("is null when the person wrote after the message", () => {
        expect(lastQuestion([say("Merge now?"), you("yes")])).toBeNull();
    });

    it("is null with no message", () => {
        expect(lastQuestion([])).toBeNull();
        expect(lastQuestion([act("Read", "a.ts")])).toBeNull();
    });

    it("is not cancelled by an action after the message", () => {
        expect(lastQuestion([say("Merge now?"), act("Bash", "git status")])).toBe("Merge now?");
    });

    it("looks only at the last message", () => {
        expect(lastQuestion([say("Merge now?"), say("Merged.")])).toBeNull();
    });
});

describe("sidecarNeeds", () => {
    it("makes an ask row from an asking tile", () => {
        const t = tile("a1", "asking", {
            since: NOW - 3 * MIN,
            sent: true,
            ask: { question: "Which one?", options: ["A", "B"], answerable: true, key: "ask-1" },
        });
        expect(sidecarNeeds(input({ tiles: [t] }))).toEqual([
            {
                key: "ask:a1",
                kind: "ask",
                id: "a1",
                who: "agent-a1",
                label: "Asks you",
                since: NOW - 3 * MIN,
                text: "Which one?",
                options: ["A", "B"],
                answerable: true,
                askKey: "ask-1",
                sent: true,
            },
        ]);
    });

    it("leaves askKey and sent off an ask that has neither", () => {
        const t = tile("a1", "asking", { since: NOW - MIN, ask: { question: "Q?", options: [], answerable: false } });
        const [n] = sidecarNeeds(input({ tiles: [t] }));
        expect(n).not.toHaveProperty("askKey");
        expect(n).not.toHaveProperty("sent");
    });

    it("makes a question row from a review tile whose last message asks", () => {
        const t = tile("r1", "review", { since: NOW - 4 * MIN });
        const needs = sidecarNeeds(input({ tiles: [t], entriesById: { r1: [say("Done. Merge it?")] } }));
        expect(needs).toEqual([
            {
                key: "q:r1",
                kind: "question",
                id: "r1",
                who: "agent-r1",
                label: "Question",
                since: NOW - 4 * MIN,
                text: "Merge it?",
            },
        ]);
    });

    it("gives a review tile with no question no row", () => {
        const t = tile("r1", "review", { since: NOW - MIN });
        expect(sidecarNeeds(input({ tiles: [t], entriesById: { r1: [say("Done.")] } }))).toEqual([]);
        expect(sidecarNeeds(input({ tiles: [t] }))).toEqual([]);
    });

    it("gives an idle tile a question row only within the grace", () => {
        const entries = { i1: [say("Merge it?")] };
        const within = tile("i1", "idle", { since: NOW - IDLE_GRACE_MS });
        const past = tile("i1", "idle", { since: NOW - IDLE_GRACE_MS - 1 });
        expect(sidecarNeeds(input({ tiles: [within], entriesById: entries })).map((n) => n.key)).toEqual(["q:i1"]);
        expect(sidecarNeeds(input({ tiles: [past], entriesById: entries }))).toEqual([]);
        // 6 minutes old: well past the 5-minute grace
        const sixMin = tile("i1", "idle", { since: NOW - 6 * MIN });
        expect(sidecarNeeds(input({ tiles: [sixMin], entriesById: entries }))).toEqual([]);
    });

    it("counts an idle tile with no since as within the grace", () => {
        const t = tile("i1", "idle");
        const needs = sidecarNeeds(input({ tiles: [t], entriesById: { i1: [say("Merge it?")] } }));
        expect(needs).toEqual([
            {
                key: "q:i1",
                kind: "question",
                id: "i1",
                who: "agent-i1",
                label: "Question",
                since: NOW,
                text: "Merge it?",
            },
        ]);
    });

    it("never gives an asking tile a second, question row", () => {
        const t = tile("a1", "asking", {
            since: NOW - MIN,
            ask: { question: "Which?", options: ["A"], answerable: true, key: "k1" },
        });
        const needs = sidecarNeeds(input({ tiles: [t], entriesById: { a1: [say("Merge it?")] } }));
        expect(needs.map((n) => n.key)).toEqual(["ask:a1"]);
    });

    it("never gives an asleep or working tile a row", () => {
        const entries = { s1: [say("Merge it?")], w1: [say("Merge it?")] };
        const tiles = [tile("s1", "asleep", { since: NOW - MIN }), tile("w1", "working", { since: NOW - MIN })];
        expect(sidecarNeeds(input({ tiles, entriesById: entries }))).toEqual([]);
    });

    it("makes a jarvis row from an attention item", () => {
        const n = sidecarNeeds(
            input({
                jarvis: [
                    item({
                        key: "g1",
                        kind: "dag-gate",
                        channelname: "Ship it",
                        source: "fallback",
                        text: "Approve t-2",
                    }),
                ],
            })
        );
        expect(n).toEqual([
            {
                key: "g1",
                kind: "jarvis",
                who: "Ship it",
                since: NOW - 10 * MIN,
                text: "Approve t-2",
                word: "gate",
                label: "Gate to approve",
            },
        ]);
    });

    it("names a jarvis row by its source when it has no channel name", () => {
        const [n] = sidecarNeeds(input({ jarvis: [item({ key: "g1", channelname: "", source: "Release run" })] }));
        expect(n.who).toBe("Release run");
    });

    it("marks failed exactly for a retryable dag-blocked: an unverified run finished", () => {
        const needs = sidecarNeeds(
            input({
                jarvis: [
                    item({ key: "u", kind: "run-unverified", waitingsince: NOW - 9 * MIN }),
                    item({ key: "br", kind: "dag-blocked", retry: true, waitingsince: NOW - 8 * MIN }),
                    item({ key: "b", kind: "dag-blocked", waitingsince: NOW - 7 * MIN }),
                    item({ key: "g", kind: "dag-gate", waitingsince: NOW - 6 * MIN }),
                    item({ key: "h", kind: "run-land-held", waitingsince: NOW - 5 * MIN }),
                    item({ key: "d", kind: "chunk-due", waitingsince: NOW - 4 * MIN }),
                ],
            })
        );
        const by = Object.fromEntries(needs.map((n) => [n.key, n]));
        expect(by.u.failed).toBeUndefined();
        expect(by.br.failed).toBe(true);
        expect(by.b.failed).toBeUndefined();
        expect(by.g.failed).toBeUndefined();
        expect(by.h.failed).toBeUndefined();
        expect(by.d.failed).toBeUndefined();
        expect(by.u.word).toBe("unverified");
        expect(by.br.word).toBe("failed");
        expect(by.b.word).toBe("blocked");
        expect(by.d.word).toBe("due");
        // the kind in words, and a due chunk's age is how late it is
        expect([by.u, by.br, by.b, by.g, by.h, by.d].map((n) => n.label)).toEqual([
            "Run to check",
            "Task failed",
            "Blocked",
            "Gate to approve",
            "Land held",
            "Due",
        ]);
        expect(by.d.late).toBe(true);
        expect(by.u.late).toBeUndefined();
    });

    it("skips items of kind ask", () => {
        const needs = sidecarNeeds(
            input({ jarvis: [item({ key: "x", kind: "ask" }), item({ key: "y", kind: "dag-gate" })] })
        );
        expect(needs.map((n) => n.key)).toEqual(["y"]);
    });

    it("sorts the whole list oldest first", () => {
        const tiles = [
            tile("a1", "asking", { since: NOW - 2 * MIN, ask: { question: "Q?", options: [], answerable: false } }),
            tile("r1", "review", { since: NOW - 30 * MIN }),
        ];
        const needs = sidecarNeeds(
            input({
                tiles,
                entriesById: { r1: [say("Merge it?")] },
                jarvis: [item({ key: "g1", waitingsince: NOW - 10 * MIN })],
            })
        );
        expect(needs.map((n) => n.key)).toEqual(["q:r1", "g1", "ask:a1"]);
    });

    it("keeps source order (asks, questions, jarvis) when ages tie", () => {
        const at = NOW - 5 * MIN;
        const tiles = [
            tile("r1", "review", { since: at }),
            tile("a1", "asking", { since: at, ask: { question: "Q?", options: [], answerable: false } }),
        ];
        const needs = sidecarNeeds(
            input({
                tiles,
                entriesById: { r1: [say("Merge it?")] },
                jarvis: [item({ key: "g1", waitingsince: at })],
            })
        );
        expect(needs.map((n) => n.key)).toEqual(["ask:a1", "q:r1", "g1"]);
    });

    it("gives a tile with no since the current time, so it sorts after those that waited longer", () => {
        const tiles = [
            tile("a1", "asking", { ask: { question: "Q?", options: [], answerable: false } }),
            tile("a2", "asking", { since: NOW - MIN, ask: { question: "Q?", options: [], answerable: false } }),
        ];
        const needs = sidecarNeeds(input({ tiles }));
        expect(needs.map((n) => [n.key, n.since])).toEqual([
            ["ask:a2", NOW - MIN],
            ["ask:a1", NOW],
        ]);
    });
});

describe("needActsOf", () => {
    const open = {
        id: "k:open",
        verb: "open" as const,
        label: "Open",
        target: { kind: "oref" as const, ref: "run:r1" },
    };
    const peek = (over: Partial<PeekRow>): PeekRow => ({
        key: "k",
        kind: "run-unverified",
        source: "Release",
        detail: null,
        waitingsince: NOW,
        primary: null,
        links: [],
        answers: [],
        form: null,
        ...over,
    });
    const learnItem = { kind: "learn-proposal", key: "l1", learnid: "lp-9" } as AttentionItem;

    it("puts the act that settles the row first, filled, then the escort", () => {
        const ack = { id: "k:ack", verb: "ack" as const, label: "Accept", channelId: "c", runId: "r1" };
        expect(needActsOf(peek({ primary: ack, links: [open] }), undefined)).toEqual([
            { id: "k:ack", label: "Accept", strong: true },
            { id: "k:open", label: "Open" },
        ]);
    });

    // the waiting bug reports' one act in the peek is an Open to the Brief: a way to read the row, not one that settles it
    it("draws an Open to the Brief as quiet as any other Open", () => {
        const toBrief = { id: "bug-reports:open-brief", verb: "open-brief" as const, label: "Open" };
        expect(needActsOf(peek({ key: "bug-reports", kind: "bug-reports", primary: toBrief }), undefined)).toEqual([
            { id: "bug-reports:open-brief", label: "Open" },
        ]);
    });

    it("numbers a question's options, and never repeats an act", () => {
        const a = (i: number) => ({
            id: `k:a${i}`,
            verb: "answer" as const,
            label: `opt${i}`,
            agentId: "x",
            option: i,
        });
        expect(needActsOf(peek({ primary: open, answers: [a(0), a(1)], links: [open] }), undefined)).toEqual([
            { id: "k:open", label: "Open" },
            { id: "k:a0", label: "1 opt0", strong: true },
            { id: "k:a1", label: "2 opt1", strong: true },
        ]);
    });

    it("gives a learned rule Accept and Dismiss, and nothing addressable none", () => {
        expect(needActsOf(undefined, learnItem)).toEqual([
            { id: "l1:learn-accept", label: "Accept", strong: true },
            { id: "l1:learn-dismiss", label: "Dismiss" },
        ]);
        expect(learnActOf("l1:learn-accept")).toEqual({ key: "l1", accept: true });
        expect(learnActOf("chunk-due:e:x:2026-11-19:learn-dismiss")).toEqual({
            key: "chunk-due:e:x:2026-11-19",
            accept: false,
        });
        expect(learnActOf("k:ack")).toBeNull();
        expect(needActsOf(undefined, undefined)).toEqual([]);
        expect(needActsOf(peek({}), undefined)).toEqual([]);
    });

    // the ideas' line: Review reads the row and Next week puts it off, so neither is drawn as the act that settles it
    it("draws Review and Next week on the ideas' line quiet", () => {
        const review = { id: "session-ideas:open", verb: "open" as const, label: "Review", target: open.target };
        const nextWeek = { id: "session-ideas:snooze", verb: "snooze-ideas" as const, label: "Next week" };
        expect(
            needActsOf(
                peek({ key: "session-ideas", kind: "session-ideas", primary: review, links: [nextWeek] }),
                undefined
            )
        ).toEqual([
            { id: "session-ideas:open", label: "Review" },
            { id: "session-ideas:snooze", label: "Next week" },
        ]);
    });

    it("names an unknown kind plainly", () => {
        expect(needLabel("learn-proposal")).toBe("Rule to approve");
        expect(needLabel("session-ideas")).toBe("Ideas");
        expect(needLabel("something-new")).toBe("Waiting");
    });
});

// What is urgent (the number on the left) and what can wait (`can wait`): one test per AttentionItem kind of
// pkg/jarvis/attention.go and attentioninitiative.go, so a new kind that is not added there reads slow, not urgent.
describe("isUrgentKind", () => {
    it.each([
        ["ask"],
        ["escalation"],
        ["dag-gate"],
        ["dag-blocked"],
        ["plan-review"],
        ["run-unverified"],
        ["run-land-held"],
        ["run-queue-blocked"],
    ])("%s is urgent: a run or an agent is stopped until you act", (kind) => {
        expect(isUrgentKind(kind)).toBe(true);
    });

    it.each([
        ["chunk-due"],
        ["learn-proposal"],
        ["session-ideas"],
        ["council"],
        ["bug-reports"],
        ["clean-slate"],
        ["worker-orphan"],
        ["initiative-checkin"],
        ["initiative-paused"],
        ["initiative-done"],
        ["initiative-review"],
    ])("%s can wait", (kind) => {
        expect(isUrgentKind(kind)).toBe(false);
    });

    it("reads a kind it does not know, and an initiative kind added later, as slow", () => {
        expect(isUrgentKind("something-new")).toBe(false);
        expect(isUrgentKind("initiative-stalled")).toBe(false);
        expect(isUrgentKind("")).toBe(false);
    });
});

describe("sidecarNeeds: urgent and slow", () => {
    const kinds = [
        "dag-gate",
        "escalation",
        "dag-blocked",
        "plan-review",
        "run-unverified",
        "run-land-held",
        "run-queue-blocked",
        "chunk-due",
        "learn-proposal",
        "session-ideas",
        "council",
        "bug-reports",
        "clean-slate",
        "worker-orphan",
        "initiative-checkin",
        "initiative-paused",
        "initiative-done",
        "initiative-review",
        "something-new",
    ];

    it("marks a Jarvis row slow exactly when its kind can wait, and leaves the field off an urgent one", () => {
        const needs = sidecarNeeds(input({ jarvis: kinds.map((kind) => item({ key: kind, kind })) }));
        for (const n of needs) {
            if (isUrgentKind(n.key)) {
                expect(n, n.key).not.toHaveProperty("slow");
            } else {
                expect(n.slow, n.key).toBe(true);
            }
        }
        expect(needs).toHaveLength(kinds.length);
        expect(needs.filter((n) => n.slow !== true).map((n) => n.key)).toEqual(kinds.filter(isUrgentKind));
    });

    it("never marks an ask or a question slow", () => {
        const tiles = [
            tile("a1", "asking", {
                since: NOW - MIN,
                sent: true,
                ask: { question: "Q?", options: [], answerable: false },
            }),
            tile("r1", "review", { since: NOW - 2 * MIN }),
        ];
        const needs = sidecarNeeds(input({ tiles, entriesById: { r1: [say("Merge it?")] } }));
        expect(needs.map((n) => n.kind).sort()).toEqual(["ask", "question"]);
        expect(needs.some((n) => "slow" in n)).toBe(false);
    });

    it("keeps one list, oldest first, slow rows among the urgent ones: the page splits it", () => {
        const needs = sidecarNeeds(
            input({
                jarvis: [
                    item({ key: "due", kind: "chunk-due", waitingsince: NOW - 30 * MIN }),
                    item({ key: "gate", kind: "dag-gate", waitingsince: NOW - 20 * MIN }),
                ],
            })
        );
        expect(needs.map((n) => [n.key, n.slow === true])).toEqual([
            ["due", true],
            ["gate", false],
        ]);
    });
});

// a conductor's brakes raise three items (pkg/jarvis/attentioninitiative.go): the Sidecar names each in words and draws the
// peek's acts for it, the settling ones filled and the ways to read it quiet
describe("sidecarNeeds: an initiative's conductor", () => {
    const initiative = (kind: string, over: Partial<AttentionItem> = {}): AttentionItem =>
        item({
            kind,
            key: `${kind}:e1`,
            source: "Nav rail",
            text: "4 chunks, twice the 2 planned",
            oref: "effort:e1",
            effortoid: "e1",
            ...over,
        });

    it("labels and words each kind, naming the initiative as who", () => {
        const needs = sidecarNeeds(
            input({
                jarvis: [
                    initiative("initiative-checkin", { waitingsince: NOW - 3 * MIN }),
                    initiative("initiative-paused", { waitingsince: NOW - 2 * MIN }),
                    initiative("initiative-done", { waitingsince: NOW - MIN }),
                ],
            })
        );
        expect(needs.map((n) => [n.key, n.who, n.word, n.label])).toEqual([
            ["initiative-checkin:e1", "Nav rail", "check-in", "Check-in"],
            ["initiative-paused:e1", "Nav rail", "paused", "Initiative paused"],
            ["initiative-done:e1", "Nav rail", "done", "Initiative done"],
        ]);
        expect(needLabel("initiative-checkin")).toBe("Check-in");
        expect(needLabel("initiative-paused")).toBe("Initiative paused");
        expect(needLabel("initiative-done")).toBe("Initiative done");
    });

    it("draws Keep going and Stop filled and Open quiet at the check-in", () => {
        const [row] = queueRows([initiative("initiative-checkin")]);
        expect(needActsOf(row, undefined)).toEqual([
            { id: "initiative-checkin:e1:keep-going", label: "Keep going", strong: true },
            { id: "initiative-checkin:e1:stop", label: "Stop", strong: true },
            { id: "initiative-checkin:e1:open", label: "Open" },
        ]);
    });

    it("draws Acknowledge filled and Report quiet on a finished one", () => {
        const [row] = queueRows([initiative("initiative-done")]);
        expect(needActsOf(row, undefined)).toEqual([
            { id: "initiative-done:e1:ack", label: "Acknowledge", strong: true },
            { id: "initiative-done:e1:report", label: "Report" },
        ]);
    });

    it("draws Resume filled and Open quiet on a paused one", () => {
        const [row] = queueRows([initiative("initiative-paused")]);
        expect(needActsOf(row, undefined)).toEqual([
            { id: "initiative-paused:e1:resume", label: "Resume", strong: true },
            { id: "initiative-paused:e1:open", label: "Open" },
        ]);
    });

    it("labels and words an initiative to review, and draws Merge filled and Report quiet", () => {
        const review = initiative("initiative-review", { text: "wave/init-e1 → main · 3 chunks", action: "Review" });
        const [need] = sidecarNeeds(input({ jarvis: [review] }));
        expect([need.key, need.who, need.word, need.label]).toEqual([
            "initiative-review:e1",
            "Nav rail",
            "review",
            "Initiative to review",
        ]);
        expect(needLabel("initiative-review")).toBe("Initiative to review");
        const [row] = queueRows([review]);
        expect(needActsOf(row, undefined)).toEqual([
            { id: "initiative-review:e1:merge", label: "Merge", strong: true },
            { id: "initiative-review:e1:report", label: "Report" },
        ]);
    });
});
