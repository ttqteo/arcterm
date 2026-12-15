// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentVM } from "./agentsviewmodel";
import { dismissKey } from "./cockpitsurfacemodel";
import {
    buildReview,
    closeOutcome,
    reviewFacts,
    reviewHarness,
    reviewItems,
    reviewRoster,
    ruleSuggestion,
} from "./reviewmodel";

const NOW = 1_800_000_000_000;
const MIN = 60_000;

function agent(id: string, over: Partial<AgentVM> = {}): AgentVM {
    return {
        id,
        name: `agent ${id}`,
        task: "",
        state: "idle",
        agent: "claude",
        project: "arcterm",
        transcriptPath: `/t/${id}.jsonl`,
        idleSince: NOW - 12 * MIN,
        ...over,
    };
}

const noSets = { projectFilter: "all", dismissed: new Set<string>(), pendingIds: new Set<string>() };

function read(id: string, over: Partial<SidebarReviewResult> = {}): SidebarReviewResult {
    return { id, status: "read", summary: `did ${id}`, suggest: "keep", ...over };
}

type Input = Parameters<typeof buildReview>[0];

function build(agents: AgentVM[], over: Partial<Input> = {}) {
    return buildReview({ agents, reads: {}, rules: {}, flips: {}, closeErrors: {}, now: NOW, ...over });
}

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

describe("reviewRoster", () => {
    it("keeps plain agents, asleep ones included", () => {
        const asleep = agent("zz", { sleeping: { since: NOW - 5 * MIN, freedBytes: 1 } });
        const out = reviewRoster([agent("a1"), asleep], noSets);
        expect(ids(out)).toEqual(["a1", "zz"]);
    });

    it("keeps an agent sent to the Background lane (a plain agent), not a detached job", () => {
        // the lane is a cockpit setting, not a field of the agent: nothing on the VM sets it apart
        expect(ids(reviewRoster([agent("a1")], noSets))).toEqual(["a1"]);
        expect(ids(reviewRoster([agent("job", { kind: "background" })], noSets))).toEqual([]);
    });

    it("leaves out terminals and detached background jobs", () => {
        const out = reviewRoster(
            [agent("a1"), agent("t1", { kind: "terminal" }), agent("b1", { kind: "background" })],
            noSets
        );
        expect(ids(out)).toEqual(["a1"]);
    });

    it("keeps an explicit kind: agent", () => {
        expect(ids(reviewRoster([agent("a1", { kind: "agent" })], noSets))).toEqual(["a1"]);
    });

    it("leaves out engine sessions: a run's agent, an ended worker, a final stage", () => {
        const out = reviewRoster(
            [agent("a1"), agent("w1", { runId: "run-1" }), agent("ended:run-1:t2"), agent("final:run-1")],
            noSets
        );
        expect(ids(out)).toEqual(["a1"]);
    });

    it("leaves out launches still pending", () => {
        const out = reviewRoster([agent("a1"), agent("p1")], { ...noSets, pendingIds: new Set(["p1"]) });
        expect(ids(out)).toEqual(["a1"]);
    });

    it("leaves out dismissed agents, by dismiss key", () => {
        const a2 = agent("a2");
        const out = reviewRoster([agent("a1"), a2], { ...noSets, dismissed: new Set([dismissKey(a2)]) });
        expect(ids(out)).toEqual(["a1"]);
    });

    it("a dismissal belongs to its idle episode: a later idle episode is back in", () => {
        const before = agent("a2", { idleSince: NOW - 30 * MIN });
        const again = agent("a2", { idleSince: NOW - MIN });
        const out = reviewRoster([again], { ...noSets, dismissed: new Set([dismissKey(before)]) });
        expect(ids(out)).toEqual(["a2"]);
    });

    it("follows the project filter", () => {
        const agents = [agent("a1", { project: "arcterm" }), agent("a2", { project: "other" })];
        expect(ids(reviewRoster(agents, { ...noSets, projectFilter: "other" }))).toEqual(["a2"]);
        expect(ids(reviewRoster(agents, { ...noSets, projectFilter: "all" }))).toEqual(["a1", "a2"]);
    });

    it("never hides idle agents the way the live-only filter does", () => {
        expect(ids(reviewRoster([agent("a1", { state: "idle" })], noSets))).toEqual(["a1"]);
    });
});

describe("ruleSuggestion", () => {
    it("asking → keep", () => {
        expect(ruleSuggestion(agent("a", { state: "asking" }), false)).toBe("keep");
    });

    it("working → keep", () => {
        expect(ruleSuggestion(agent("a", { state: "working" }), false)).toBe("keep");
    });

    it("asleep while asking → keep", () => {
        const a = agent("a", { sleeping: { since: NOW, freedBytes: 1, asking: true } });
        expect(ruleSuggestion(a, false)).toBe("keep");
    });

    it("idle and done → close", () => {
        expect(ruleSuggestion(agent("a"), true)).toBe("close");
    });

    it("idle and not done → no rule", () => {
        expect(ruleSuggestion(agent("a"), false)).toBeNull();
    });

    it("asleep → no rule, even when done", () => {
        const a = agent("a", { sleeping: { since: NOW, freedBytes: 1 } });
        expect(ruleSuggestion(a, false)).toBeNull();
        expect(ruleSuggestion(a, true)).toBeNull();
    });

    it("done does not make a working agent close", () => {
        expect(ruleSuggestion(agent("a", { state: "working" }), true)).toBe("keep");
    });
});

describe("reviewHarness", () => {
    it("reads the harness lower case, claude when unset", () => {
        expect(reviewHarness(agent("a", { agent: undefined }))).toBe("claude");
        expect(reviewHarness(agent("a", { agent: "" }))).toBe("claude");
        expect(reviewHarness(agent("a", { agent: "Codex" }))).toBe("codex");
        expect(reviewHarness(agent("a", { agent: "pi" }))).toBe("pi");
    });
});

describe("reviewFacts", () => {
    it("carries the wire fields of an idle agent, its age since it went idle", () => {
        const a = agent("a1", { name: "loom", task: "Fix the race", committed: true });
        expect(reviewFacts(a, 2, NOW)).toEqual({
            id: "a1",
            transcriptpath: "/t/a1.jsonl",
            harness: "claude",
            title: "loom: Fix the race",
            project: "arcterm",
            state: "idle",
            agems: 12 * MIN,
            committed: true,
            unread: 2,
        });
    });

    it("gives state asleep when sleeping, and the age since it fell asleep", () => {
        const a = agent("a1", { sleeping: { since: NOW - 3 * 60 * MIN, freedBytes: 1 } });
        const f = reviewFacts(a, 0, NOW);
        expect(f.state).toBe("asleep");
        expect(f.agems).toBe(3 * 60 * MIN);
    });

    it("a working agent's age runs from stateSince", () => {
        const a = agent("a1", { state: "working", stateSince: NOW - 5 * MIN, idleSince: undefined });
        const f = reviewFacts(a, 0, NOW);
        expect(f.state).toBe("working");
        expect(f.agems).toBe(5 * MIN);
    });

    it("an asking agent without stateSince falls back to blockedMs", () => {
        const a = agent("a1", { state: "asking", blockedMs: 90_000, idleSince: undefined });
        expect(reviewFacts(a, 0, NOW).agems).toBe(90_000);
    });

    it("sends whole milliseconds and a name alone, with optional fields left off", () => {
        const a = agent("a1", { name: "loom", task: "", project: undefined, transcriptPath: undefined });
        const f = reviewFacts(a, 0, NOW);
        expect(Number.isInteger(f.agems)).toBe(true);
        expect(f.title).toBe("loom");
        expect(f.transcriptpath).toBe("");
        expect(f.committed).toBeUndefined();
        expect(f.unread).toBeUndefined();
    });

    it("rounds a fractional age to a whole number of ms", () => {
        const a = agent("a1", { state: "working", blockedMs: undefined, activeMs: 1234.6, idleSince: undefined });
        expect(reviewFacts(a, 0, NOW).agems).toBe(1235);
    });

    it("never sends a negative age", () => {
        const a = agent("a1", { idleSince: NOW + 5000 });
        expect(reviewFacts(a, 0, NOW).agems).toBe(0);
    });
});

describe("buildReview: placement", () => {
    it("puts an answered row in the group of haiku's suggestion", () => {
        const view = build([agent("a1"), agent("a2")], {
            reads: { a1: read("a1", { suggest: "close" }), a2: read("a2", { suggest: "keep" }) },
        });
        expect(ids(view.groups.close)).toEqual(["a1"]);
        expect(ids(view.groups.keep)).toEqual(["a2"]);
        expect(view.groups.reading).toEqual([]);
        expect(view.groups.kept).toEqual([]);
    });

    it("a rule beats haiku's suggestion, but the summary is haiku's", () => {
        const view = build([agent("a1", { state: "working" })], {
            reads: { a1: read("a1", { suggest: "close", summary: "Almost done." }) },
            rules: { a1: "keep" },
        });
        expect(ids(view.groups.keep)).toEqual(["a1"]);
        expect(view.groups.keep[0].summary).toBe("Almost done.");
        expect(view.groups.keep[0].suggestion).toBe("keep");
    });

    it("an answer with no suggestion and no rule is Keep", () => {
        const view = build([agent("a1")], { reads: { a1: read("a1", { suggest: undefined }) } });
        expect(ids(view.groups.keep)).toEqual(["a1"]);
    });

    it("a row with no answer and no rule sits in Still reading", () => {
        const view = build([agent("a1")]);
        expect(ids(view.groups.reading)).toEqual(["a1"]);
        expect(view.groups.reading[0].summary).toBe("Reading…");
        expect(view.groups.reading[0].pick).toBe("keep");
    });

    it("a rule-decided row with no answer yet is in its rule's group, still Reading…", () => {
        const view = build([agent("a1"), agent("a2", { state: "working" })], { rules: { a1: "close", a2: "keep" } });
        expect(ids(view.groups.close)).toEqual(["a1"]);
        expect(ids(view.groups.keep)).toEqual(["a2"]);
        expect(view.groups.close[0].summary).toBe("Reading…");
        expect(view.groups.keep[0].summary).toBe("Reading…");
        expect(view.groups.reading).toEqual([]);
    });

    it("a codex row never sits in Still reading, with or without an answer", () => {
        const codex = agent("c1", { agent: "codex" });
        const bare = build([codex]);
        expect(ids(bare.groups.reading)).toEqual([]);
        expect(ids(bare.groups.keep)).toEqual(["c1"]);
        expect(bare.groups.keep[0].summary).toBe("No summary: only Claude agents are read for now.");
        expect(bare.groups.keep[0].summaryFaint).toBe(true);

        const answered = build([codex], { reads: { c1: { id: "c1", status: "skipped", suggest: "keep" } } });
        expect(ids(answered.groups.keep)).toEqual(["c1"]);
        expect(answered.groups.keep[0].summary).toBe("No summary: only Claude agents are read for now.");
        expect(answered.groups.keep[0].summaryFaint).toBe(true);
    });

    it("a codex row takes its rule's suggestion", () => {
        const view = build([agent("c1", { agent: "codex" })], { rules: { c1: "close" } });
        expect(ids(view.groups.close)).toEqual(["c1"]);
    });

    it("a row with no conversation yet reads No conversation yet., faint", () => {
        const view = build([agent("e1", { transcriptPath: undefined })], {
            reads: { e1: { id: "e1", status: "empty", suggest: "keep" } },
        });
        expect(ids(view.groups.keep)).toEqual(["e1"]);
        expect(view.groups.keep[0].summary).toBe("No conversation yet.");
        expect(view.groups.keep[0].summaryFaint).toBe(true);
    });

    it("an empty row takes its rule's group", () => {
        const view = build([agent("e1")], {
            reads: { e1: { id: "e1", status: "empty", suggest: "keep" } },
            rules: { e1: "close" },
        });
        expect(ids(view.groups.close)).toEqual(["e1"]);
    });

    it("a failed read says so, with the rule's suggestion else Keep, and is not faint", () => {
        const view = build([agent("f1"), agent("f2")], {
            reads: {
                f1: { id: "f1", status: "failed", error: "timed out" },
                f2: { id: "f2", status: "failed", error: "boom" },
            },
            rules: { f2: "close" },
        });
        expect(ids(view.groups.keep)).toEqual(["f1"]);
        expect(ids(view.groups.close)).toEqual(["f2"]);
        expect(view.groups.keep[0].summary).toBe("Could not read this agent.");
        expect(view.groups.keep[0].summaryFaint).toBe(false);
    });

    it("a kept row goes to Kept earlier with its cached summary, not faint", () => {
        const view = build([agent("k1")], { reads: { k1: { id: "k1", status: "kept", summary: "Fixed the race." } } });
        expect(ids(view.groups.kept)).toEqual(["k1"]);
        expect(view.groups.kept[0].summary).toBe("Fixed the race.");
        expect(view.groups.kept[0].summaryFaint).toBe(false);
        expect(view.groups.kept[0].pick).toBe("keep");
    });

    it("a kept row with no cached summary reads Kept earlier., faint", () => {
        const view = build([agent("k1")], { reads: { k1: { id: "k1", status: "kept" } } });
        expect(view.groups.kept[0].summary).toBe("Kept earlier.");
        expect(view.groups.kept[0].summaryFaint).toBe(true);
    });

    it("a kept row beats the rule: it stays in Kept earlier", () => {
        const view = build([agent("k1")], {
            reads: { k1: { id: "k1", status: "kept" } },
            rules: { k1: "close" },
        });
        expect(ids(view.groups.kept)).toEqual(["k1"]);
        expect(view.groups.close).toEqual([]);
    });

    it("a kept row flipped to Close stays in Kept earlier and is in closeIds", () => {
        const view = build([agent("k1")], {
            reads: { k1: { id: "k1", status: "kept" } },
            flips: { k1: "close" },
        });
        expect(ids(view.groups.kept)).toEqual(["k1"]);
        expect(view.groups.kept[0].pick).toBe("close");
        expect(view.closeIds).toEqual(["k1"]);
    });

    it("keeps input order inside a group", () => {
        const view = build([agent("a3"), agent("a1"), agent("a2")], {
            reads: { a1: read("a1"), a2: read("a2"), a3: read("a3") },
        });
        expect(ids(view.groups.keep)).toEqual(["a3", "a1", "a2"]);
    });

    it("row facts: title, meta, glyph", () => {
        const view = build(
            [
                agent("i", { name: "loom" }),
                agent("w", { state: "working", stateSince: NOW - 3 * MIN, idleSince: undefined }),
                agent("q", { state: "asking", stateSince: NOW - 2 * 60 * MIN, idleSince: undefined }),
                agent("z", { sleeping: { since: NOW - 3 * 24 * 60 * MIN, freedBytes: 1 } }),
            ],
            { reads: { i: read("i"), w: read("w"), q: read("q"), z: read("z") } }
        );
        const rows = Object.fromEntries(view.groups.keep.map((r) => [r.id, r]));
        expect(rows.i.title).toBe("loom");
        expect(rows.i.meta).toBe("arcterm · idle · 12m");
        expect(rows.i.glyph).toBe("idle");
        expect(rows.w.meta).toBe("arcterm · working · 3m");
        expect(rows.w.glyph).toBe("working");
        expect(rows.q.meta).toBe("arcterm · asking · 2h");
        expect(rows.q.glyph).toBe("asking");
        expect(rows.z.meta).toBe("arcterm · asleep · 3d");
        expect(rows.z.glyph).toBe("idle");
    });

    it("an agent asleep while asking shows the asking glyph and says asleep", () => {
        const a = agent("z", { sleeping: { since: NOW - 10 * MIN, freedBytes: 1, asking: true } });
        const view = build([a], { reads: { z: read("z") }, rules: { z: "keep" } });
        expect(view.groups.keep[0].glyph).toBe("asking");
        expect(view.groups.keep[0].meta).toContain("asleep");
    });

    it("leaves the project out of the meta when the agent has none", () => {
        const view = build([agent("a1", { project: undefined, transcriptPath: undefined })], {
            reads: { a1: { id: "a1", status: "empty" } },
        });
        expect(view.groups.keep[0].meta).toBe("idle · 12m");
    });

    it("carries a close error on its row", () => {
        const view = build([agent("a1")], {
            reads: { a1: read("a1", { suggest: "close" }) },
            closeErrors: { a1: "tab not found" },
        });
        expect(view.groups.close[0].error).toBe("tab not found");
        expect(view.groups.close[0].id).toBe("a1");
    });

    it("a row with no error has none", () => {
        const view = build([agent("a1")], { reads: { a1: read("a1") } });
        expect(view.groups.keep[0].error).toBeUndefined();
    });
});

describe("buildReview: picks", () => {
    it("an untouched row's pick is its suggestion", () => {
        const view = build([agent("a1"), agent("a2")], {
            reads: { a1: read("a1", { suggest: "close" }), a2: read("a2") },
        });
        expect(view.groups.close[0].pick).toBe("close");
        expect(view.groups.keep[0].pick).toBe("keep");
    });

    it("a flip overrides the suggestion and the row stays in its suggestion's group", () => {
        const view = build([agent("a1"), agent("a2")], {
            reads: { a1: read("a1", { suggest: "close" }), a2: read("a2", { suggest: "keep" }) },
            flips: { a1: "keep", a2: "close" },
        });
        expect(ids(view.groups.close)).toEqual(["a1"]);
        expect(view.groups.close[0].pick).toBe("keep");
        expect(view.groups.close[0].suggestion).toBe("close");
        expect(ids(view.groups.keep)).toEqual(["a2"]);
        expect(view.groups.keep[0].pick).toBe("close");
        expect(view.closeIds).toEqual(["a2"]);
    });

    it("an untouched row follows a suggestion that changed", () => {
        const agents = [agent("a1")];
        const reads = { a1: read("a1", { suggest: "close" }) };
        const before = build(agents, { reads });
        expect(before.groups.close[0].pick).toBe("close");
        expect(before.closeIds).toEqual(["a1"]);

        // the agent started working: its rule now says keep
        const after = build([agent("a1", { state: "working" })], { reads, rules: { a1: "keep" } });
        expect(ids(after.groups.keep)).toEqual(["a1"]);
        expect(after.groups.keep[0].pick).toBe("keep");
        expect(after.closeIds).toEqual([]);
    });

    it("a flipped row stays as flipped when its suggestion changes", () => {
        const reads = { a1: read("a1", { suggest: "close" }) };
        const view = build([agent("a1", { state: "working" })], {
            reads,
            rules: { a1: "keep" },
            flips: { a1: "close" },
        });
        expect(view.groups.keep[0].pick).toBe("close");
        expect(view.closeIds).toEqual(["a1"]);
    });

    it("closeIds holds only Close rows, across groups", () => {
        const view = build([agent("a1"), agent("a2"), agent("a3"), agent("a4")], {
            reads: { a1: read("a1", { suggest: "close" }), a2: read("a2"), a4: { id: "a4", status: "kept" } },
            flips: { a2: "close" },
        });
        // a1 suggested close, a2 flipped to close, a3 still reading on keep, a4 kept
        expect(view.closeIds).toEqual(["a1", "a2"]);
    });
});

describe("buildReview: header", () => {
    it("reads <read> of <to read> read without kept rows", () => {
        const agents = [agent("a1"), agent("a2"), agent("a3")];
        const view = build(agents, { reads: { a1: read("a1"), a2: read("a2") } });
        expect(view.header).toBe("2 of 3 read");
    });

    // 7 Claude rows with a transcript, 2 kept earlier, a codex row and a no-transcript row
    function elevenAgents() {
        const agents = [
            ...Array.from({ length: 7 }, (_, i) => agent(`r${i}`)),
            agent("k1"),
            agent("k2"),
            agent("cx", { agent: "codex" }),
            agent("nt", { transcriptPath: undefined }),
        ];
        const reads: Record<string, SidebarReviewResult> = {
            k1: { id: "k1", status: "kept" },
            k2: { id: "k2", status: "kept", summary: "x" },
            cx: { id: "cx", status: "skipped" },
            nt: { id: "nt", status: "empty" },
        };
        return { agents, reads };
    }

    it("counts kept rows only in k: 6 of 7 read · 2 skipped, kept earlier", () => {
        const { agents, reads } = elevenAgents();
        for (let i = 0; i < 6; i++) {
            reads[`r${i}`] = read(`r${i}`);
        }
        expect(build(agents, { reads }).header).toBe("6 of 7 read · 2 skipped, kept earlier");
    });

    it("once every row is read: 7 of 7 read · 2 skipped, kept earlier", () => {
        const { agents, reads } = elevenAgents();
        for (let i = 0; i < 7; i++) {
            reads[`r${i}`] = read(`r${i}`);
        }
        expect(build(agents, { reads }).header).toBe("7 of 7 read · 2 skipped, kept earlier");
    });

    it("a codex row and a no-transcript row are in neither count", () => {
        const agents = [agent("cx", { agent: "codex" }), agent("nt", { transcriptPath: undefined })];
        expect(build(agents).header).toBe("0 of 0 read");
    });

    it("an empty answer for an agent that has a transcript path is not counted to read either", () => {
        const view = build([agent("a1"), agent("a2")], {
            reads: { a1: read("a1"), a2: { id: "a2", status: "empty" } },
        });
        expect(view.header).toBe("1 of 1 read");
    });

    it("a failed read is to read but not read", () => {
        const view = build([agent("a1"), agent("a2")], {
            reads: { a1: read("a1"), a2: { id: "a2", status: "failed", error: "x" } },
        });
        expect(view.header).toBe("1 of 2 read");
    });

    it("has no skipped part when nothing is kept earlier", () => {
        const view = build([agent("a1")], { reads: { a1: read("a1") } });
        expect(view.header).not.toContain("skipped");
    });
});

describe("buildReview: footer", () => {
    const closing = (n: number) => {
        const agents = Array.from({ length: n }, (_, i) => agent(`a${i}`));
        const reads = Object.fromEntries(agents.map((a) => [a.id, read(a.id, { suggest: "close" })]));
        return build(agents, { reads });
    };

    it("for none: Nothing will be archived. / Archive nothing", () => {
        const view = closing(0);
        expect(view.footer).toEqual({ count: 0, text: "Nothing will be archived.", button: "Archive nothing" });
    });

    it("for none, with rows all on Keep", () => {
        const view = build([agent("a1")], { reads: { a1: read("a1") } });
        expect(view.footer.count).toBe(0);
        expect(view.footer.button).toBe("Archive nothing");
    });

    it("for one: singular sentence and button", () => {
        expect(closing(1).footer).toEqual({
            count: 1,
            text: "1 agent will be archived. Its conversation stays in History.",
            button: "Archive 1 agent",
        });
    });

    it("for four: plural sentence and button", () => {
        expect(closing(4).footer).toEqual({
            count: 4,
            text: "4 agents will be archived. Their conversations stay in History.",
            button: "Archive 4 agents",
        });
    });

    it("counts a flipped row, and drops one flipped back to Keep", () => {
        const agents = [agent("a1"), agent("a2")];
        const reads = { a1: read("a1", { suggest: "close" }), a2: read("a2") };
        const view = build(agents, { reads, flips: { a1: "keep", a2: "close" } });
        expect(view.footer.count).toBe(1);
        expect(view.closeIds).toEqual(["a2"]);
    });
});

describe("buildReview: warnings", () => {
    it("warns when a working agent is set to Close", () => {
        const a = agent("w1", { name: "loom", state: "working", stateSince: NOW - MIN, idleSince: undefined });
        const view = build([a], { reads: { w1: read("w1") }, rules: { w1: "keep" }, flips: { w1: "close" } });
        expect(view.warnings).toEqual(["loom is still working and will be stopped."]);
    });

    it("warns when an asking agent is set to Close", () => {
        const a = agent("q1", { name: "fern", state: "asking", stateSince: NOW - MIN, idleSince: undefined });
        const view = build([a], { reads: { q1: read("q1") }, rules: { q1: "keep" }, flips: { q1: "close" } });
        expect(view.warnings).toEqual(["fern is asking you; its question will be dropped."]);
    });

    it("warns for an agent asleep while asking", () => {
        const a = agent("z1", { name: "moss", sleeping: { since: NOW - MIN, freedBytes: 1, asking: true } });
        const view = build([a], { reads: { z1: read("z1") }, rules: { z1: "keep" }, flips: { z1: "close" } });
        expect(view.warnings).toEqual(["moss is asking you; its question will be dropped."]);
    });

    it("says nothing for a busy agent left on Keep", () => {
        const a = agent("w1", { state: "working", stateSince: NOW - MIN, idleSince: undefined });
        const view = build([a], { reads: { w1: read("w1") }, rules: { w1: "keep" } });
        expect(view.warnings).toEqual([]);
    });

    it("says nothing for an idle agent set to Close", () => {
        const view = build([agent("a1")], { reads: { a1: read("a1", { suggest: "close" }) } });
        expect(view.warnings).toEqual([]);
    });

    it("gives one line per busy pick, in closeIds order", () => {
        const w = agent("w1", { name: "loom", state: "working", stateSince: NOW - MIN, idleSince: undefined });
        const q = agent("q1", { name: "fern", state: "asking", stateSince: NOW - MIN, idleSince: undefined });
        const view = build([q, w], {
            reads: { w1: read("w1"), q1: read("q1") },
            rules: { w1: "keep", q1: "keep" },
            flips: { w1: "close", q1: "close" },
        });
        expect(view.closeIds).toEqual(["q1", "w1"]);
        expect(view.warnings).toEqual([
            "fern is asking you; its question will be dropped.",
            "loom is still working and will be stopped.",
        ]);
    });
});

describe("buildReview: keepPaths", () => {
    it("holds read, kept and skipped Keep rows", () => {
        const view = build([agent("r1"), agent("k1"), agent("s1", { agent: "codex" })], {
            reads: {
                r1: read("r1"),
                k1: { id: "k1", status: "kept" },
                s1: { id: "s1", status: "skipped" },
            },
        });
        // in the order the page lists the rows: Suggested to keep (r1, s1) above Kept earlier (k1)
        expect(view.keepPaths).toEqual(["/t/r1.jsonl", "/t/s1.jsonl", "/t/k1.jsonl"]);
    });

    it("treats a codex row with no answer yet as skipped", () => {
        const view = build([agent("s1", { agent: "codex" })]);
        expect(view.keepPaths).toEqual(["/t/s1.jsonl"]);
    });

    it("leaves out a row still reading, and one whose read failed", () => {
        const view = build([agent("p1"), agent("f1")], { reads: { f1: { id: "f1", status: "failed", error: "x" } } });
        expect(view.keepPaths).toEqual([]);
    });

    it("leaves out a rule-decided Keep row that has no answer yet", () => {
        const view = build([agent("w1", { state: "working" })], { rules: { w1: "keep" } });
        expect(view.keepPaths).toEqual([]);
    });

    it("includes a still-reading or failed row the person flipped to Keep", () => {
        const view = build([agent("p1"), agent("f1"), agent("c1")], {
            reads: { f1: { id: "f1", status: "failed", error: "x" } },
            rules: { c1: "close" },
            flips: { p1: "keep", f1: "keep", c1: "keep" },
        });
        expect(new Set(view.keepPaths)).toEqual(new Set(["/t/p1.jsonl", "/t/f1.jsonl", "/t/c1.jsonl"]));
    });

    it("leaves out a row with no transcript path, flipped or not", () => {
        const view = build([agent("e1", { transcriptPath: undefined }), agent("e2", { transcriptPath: "" })], {
            reads: { e1: { id: "e1", status: "empty" }, e2: { id: "e2", status: "empty" } },
            flips: { e1: "keep", e2: "keep" },
        });
        expect(view.keepPaths).toEqual([]);
    });

    it("leaves out a row set to Close, read or not", () => {
        const view = build([agent("r1"), agent("k1")], {
            reads: { r1: read("r1", { suggest: "close" }), k1: { id: "k1", status: "kept" } },
            flips: { k1: "close" },
        });
        expect(view.keepPaths).toEqual([]);
        expect(view.closeIds).toEqual(["r1", "k1"]);
    });

    it("includes a read row flipped to Keep, and a kept row left on Keep", () => {
        const view = build([agent("r1"), agent("k1")], {
            reads: { r1: read("r1", { suggest: "close" }), k1: { id: "k1", status: "kept" } },
            flips: { r1: "keep" },
        });
        expect(new Set(view.keepPaths)).toEqual(new Set(["/t/r1.jsonl", "/t/k1.jsonl"]));
    });

    it("lists a path once", () => {
        const view = build(
            [agent("a1", { transcriptPath: "/t/same.jsonl" }), agent("a2", { transcriptPath: "/t/same.jsonl" })],
            {
                reads: { a1: read("a1"), a2: read("a2") },
            }
        );
        expect(view.keepPaths).toEqual(["/t/same.jsonl"]);
    });

    it("an empty answer with a path is not marked unless flipped", () => {
        const reads = { e1: { id: "e1", status: "empty" } };
        expect(build([agent("e1")], { reads }).keepPaths).toEqual([]);
        expect(build([agent("e1")], { reads, flips: { e1: "keep" } }).keepPaths).toEqual(["/t/e1.jsonl"]);
    });
});

describe("closeOutcome", () => {
    it("with no error, every id is closed and the page leaves", () => {
        expect(closeOutcome(["a1", "a2"], new Map())).toEqual({ closed: ["a1", "a2"], failed: {}, leave: true });
    });

    it("with one error, that id is failed with its message and the page stays", () => {
        const out = closeOutcome(["a1", "a2", "a3"], new Map([["a2", "tab not found"]]));
        expect(out).toEqual({ closed: ["a1", "a3"], failed: { a2: "tab not found" }, leave: false });
    });

    it("with nothing to close, the page leaves", () => {
        expect(closeOutcome([], new Map())).toEqual({ closed: [], failed: {}, leave: true });
    });

    it("an error for an id that was not closed does not hold the page", () => {
        expect(closeOutcome(["a1"], new Map([["zz", "x"]]))).toEqual({ closed: ["a1"], failed: {}, leave: true });
    });
});

describe("reviewItems", () => {
    // the list as [kind, group, id or count], so an assertion reads like the page top to bottom
    const lines = (items: ReturnType<typeof reviewItems>) =>
        items.map((it) => (it.kind === "head" ? ["head", it.group, it.count] : ["row", it.group, it.row.id]));
    const rowIds = (items: ReturnType<typeof reviewItems>) =>
        items.flatMap((it) => (it.kind === "row" ? [it.row.id] : []));

    const roster = [agent("c1"), agent("k1"), agent("r1"), agent("e1"), agent("e2")];
    const reads = {
        c1: read("c1", { suggest: "close" }),
        k1: read("k1", { suggest: "keep" }),
        e1: { id: "e1", status: "kept" as const },
        e2: { id: "e2", status: "kept" as const },
    };

    it("lists each group that holds rows as its head and then its rows, in the page's order", () => {
        const view = build(roster, { reads });
        expect(lines(reviewItems(view.groups, true))).toEqual([
            ["head", "close", 1],
            ["row", "close", "c1"],
            ["head", "keep", 1],
            ["row", "keep", "k1"],
            ["head", "reading", 1],
            ["row", "reading", "r1"],
            ["head", "kept", 2],
            ["row", "kept", "e1"],
            ["row", "kept", "e2"],
        ]);
    });

    it("folded Kept earlier keeps its head and count but lists no row", () => {
        const view = build(roster, { reads });
        expect(lines(reviewItems(view.groups, false)).slice(-1)).toEqual([["head", "kept", 2]]);
        expect(rowIds(reviewItems(view.groups, false))).toEqual(["c1", "k1", "r1"]);
    });

    it("a group with no row has no head", () => {
        const view = build([agent("k1")], { reads: { k1: read("k1") } });
        expect(lines(reviewItems(view.groups, true))).toEqual([
            ["head", "keep", 1],
            ["row", "keep", "k1"],
        ]);
    });

    it("a row whose answer arrives is listed once, in its new group, before and after", () => {
        const before = reviewItems(build(roster, { reads }).groups, true);
        const after = reviewItems(
            build(roster, { reads: { ...reads, r1: read("r1", { suggest: "close" }) } }).groups,
            true
        );
        for (const items of [before, after]) {
            expect(new Set(rowIds(items)).size).toBe(rowIds(items).length);
        }
        expect(before.find((it) => it.kind === "row" && it.row.id === "r1")?.group).toBe("reading");
        expect(after.find((it) => it.kind === "row" && it.row.id === "r1")?.group).toBe("close");
        expect(lines(after).filter(([kind]) => kind === "head")).toEqual([
            ["head", "close", 2],
            ["head", "keep", 1],
            ["head", "kept", 2],
        ]);
    });

    it("an empty review lists nothing", () => {
        expect(reviewItems(build([]).groups, true)).toEqual([]);
    });
});
