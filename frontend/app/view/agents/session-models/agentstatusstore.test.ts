import { describe, expect, it } from "vitest";
import { mergeAgentStatusData, normalizeAgentUsage, seedAgentStatus, statusAfterReconnect } from "./agentstatusstore";

function status(over: Partial<AgentStatusData>): AgentStatusData {
    return { oref: "block:uuid-1", state: "working", ts: 1, ...over };
}

describe("normalizeAgentUsage", () => {
    it("keeps Claude used percentages unchanged", () => {
        expect(normalizeAgentUsage("claude", { contextpct: 30, fivehourpct: 40, weekpct: 50 })).toEqual({
            contextpct: 30,
            fivehourpct: 40,
            weekpct: 50,
        });
    });

    it("converts Codex remaining percentages to used percentages", () => {
        expect(normalizeAgentUsage("codex", { contextpct: 100, fivehourpct: 75, weekpct: 0 })).toEqual({
            contextpct: 0,
            fivehourpct: 25,
            weekpct: 100,
        });
    });
});

describe("mergeAgentStatusData", () => {
    // Chat keys the conversation on the path: a second spelling of the same file read as a new transcript, and the
    // conversation emptied and loaded again whole on every interrupt (the arc mod's idle spelled it with slashes)
    it("keeps the transcript path's spelling when an event names the same file another way", () => {
        const prev = status({ transcriptpath: "C:\\Users\\u\\.claude\\projects\\D--w\\s1.jsonl" });
        for (const other of [
            "C:\\Users\\u/.claude/projects/D--w/s1.jsonl",
            "c:\\users\\u\\.claude\\projects\\d--w\\S1.jsonl",
        ]) {
            const merged = mergeAgentStatusData(prev, status({ state: "idle", ts: 2, transcriptpath: other }));
            expect(merged.transcriptpath).toBe(prev.transcriptpath);
            expect(merged.state).toBe("idle");
        }
    });

    it("takes a transcript path that names another file", () => {
        const prev = status({ transcriptpath: "C:\\Users\\u\\.claude\\projects\\D--w\\s1.jsonl" });
        const next = status({ ts: 2, transcriptpath: "C:\\Users\\u\\.claude\\projects\\D--w\\s2.jsonl" });
        expect(mergeAgentStatusData(prev, next).transcriptpath).toBe(next.transcriptpath);
        // a POSIX path is case-sensitive: another case is another file
        const posix = status({ transcriptpath: "/home/u/.claude/projects/-w/s1.jsonl" });
        const upper = status({ ts: 2, transcriptpath: "/home/u/.claude/projects/-W/s1.jsonl" });
        expect(mergeAgentStatusData(posix, upper).transcriptpath).toBe(upper.transcriptpath);
    });

    it("passes the first event through unchanged", () => {
        const ev = status({ title: "fix the bug", agent: "claude", model: "sonnet" });
        expect(mergeAgentStatusData(null, ev)).toEqual(ev);
    });

    it("retains the title when a state event omits it (the ask/notification flicker)", () => {
        const prev = status({ state: "working", title: "fix the bug", agent: "claude", ts: 1 });
        const asking = status({ state: "asking", ts: 2 }); // AskUserQuestion event: no title
        const merged = mergeAgentStatusData(prev, asking);
        expect(merged.title).toBe("fix the bug");
        expect(merged.state).toBe("asking");
        expect(merged.ts).toBe(2);
    });

    it("a newer explicit title replaces the retained one", () => {
        const prev = status({ title: "old title", ts: 1 });
        const next = status({ title: "new title", ts: 2 });
        expect(mergeAgentStatusData(prev, next).title).toBe("new title");
    });

    it("retains the model across title-less events but clears the transient detail", () => {
        const prev = status({
            title: "t",
            model: "sonnet",
            detail: "editing foo.go",
            transcriptpath: "T",
            sessionid: "s1",
            ts: 1,
        });
        const merged = mergeAgentStatusData(prev, status({ state: "waiting", ts: 2 }));
        expect(merged.model).toBe("sonnet");
        expect(merged.transcriptpath).toBe("T");
        expect(merged.sessionid).toBe("s1");
        expect(merged.detail).toBeUndefined();
    });

    it("a title-less stream never invents a title out of nothing", () => {
        const ev = status({ state: "idle", ts: 9 });
        expect(mergeAgentStatusData(null, ev).title).toBeUndefined();
    });

    it("holds the label steady across a full working→asking→working turn", () => {
        let cur: AgentStatusData | null = null;
        const events = [
            status({ state: "working", title: "fix the bug", agent: "claude", ts: 1 }),
            status({ state: "asking", ts: 2 }),
            status({ state: "working", detail: "editing foo.go", title: "fix the bug", ts: 3 }),
        ];
        for (const ev of events) {
            cur = mergeAgentStatusData(cur, ev);
        }
        expect(cur?.title).toBe("fix the bug");
        expect(cur?.state).toBe("working");
    });
});

describe("seedAgentStatus", () => {
    it("fills an empty atom from the block's retained last event", () => {
        expect(seedAgentStatus(null, status({ state: "working", title: "t" }))).toEqual(
            status({ state: "working", title: "t" })
        );
    });
    it("never replaces a live event that arrived before the read returned", () => {
        const live = status({ state: "asking", ts: 9 });
        expect(seedAgentStatus(live, status({ state: "working", ts: 1 }))).toBe(live);
    });
    it("seeds nothing from a missing or stateless event", () => {
        expect(seedAgentStatus(null, undefined)).toBeNull();
        expect(seedAgentStatus(null, status({ state: "" }))).toBeNull();
    });
});

// 2026-12-06: the socket dropped at 01:07 and came back at 09:27. The "waiting" an AskUserQuestion reported at 01:08
// never arrived, and Chat read "Working" for eight hours while the agent waited on the person
describe("statusAfterReconnect", () => {
    it("takes the newest retained state the socket missed, keeping the fields it omits", () => {
        const stale = status({ state: "working", ts: 1, title: "t", model: "opus" });
        const missed = status({ state: "waiting", ts: 5 });
        expect(statusAfterReconnect(stale, [status({ state: "working", ts: 3 }), missed])).toEqual(
            status({ state: "waiting", ts: 5, title: "t", model: "opus" })
        );
    });
    it("skips stateless deltas at the end of the history", () => {
        const stale = status({ state: "working", ts: 1 });
        const got = statusAfterReconnect(stale, [status({ state: "idle", ts: 4 }), status({ state: "", ts: 6 })]);
        expect(got?.state).toBe("idle");
    });
    it("keeps a live event newer than anything the read found", () => {
        const live = status({ state: "working", ts: 9 });
        expect(statusAfterReconnect(live, [status({ state: "waiting", ts: 5 })])).toBe(live);
    });
    it("keeps the atom as it is when the history holds no state", () => {
        const current = status({ state: "working", ts: 1 });
        expect(statusAfterReconnect(current, [])).toBe(current);
        expect(statusAfterReconnect(null, [undefined])).toBeNull();
    });
    it("fills an empty atom", () => {
        expect(statusAfterReconnect(null, [status({ state: "idle", ts: 2 })])?.state).toBe("idle");
    });
});

describe("mergeAgentStatusData effort", () => {
    it("keeps the last effort through an event that carries none, and takes a new one", () => {
        const first = { oref: "block:1", state: "working", ts: 1, effort: "high" };
        const kept = mergeAgentStatusData(first, { oref: "block:1", state: "idle", ts: 2 });
        expect(kept.effort).toBe("high");
        const moved = mergeAgentStatusData(kept, { oref: "block:1", state: "working", ts: 3, effort: "low" });
        expect(moved.effort).toBe("low");
    });
});

describe("mergeAgentStatusData safeguard", () => {
    const sw = { from: "claude-opus-5-5", to: "claude-opus-4-8", ts: 5 };
    it("keeps the switch through a report that names no model, and drops it on one that names a model without it", () => {
        const moved = { oref: "block:1", state: "working", ts: 1, model: "claude-opus-4-8", safeguard: sw };
        const kept = mergeAgentStatusData(moved, { oref: "block:1", state: "asking", ts: 2 });
        expect(kept.safeguard).toEqual(sw);
        const back = mergeAgentStatusData(kept, { oref: "block:1", state: "working", ts: 3, model: "claude-opus-5-5" });
        expect(back.safeguard).toBeUndefined();
    });
});
