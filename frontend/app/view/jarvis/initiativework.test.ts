import type { AgentVM } from "@/app/view/agents/agentsviewmodel";
import { describe, expect, it } from "vitest";
import {
    canRunAutonomously,
    canStartAutonomously,
    CHECK_PREMISE,
    chunkPrompt,
    dueChunkPrompt,
    holdOrder,
    initiativeLinkText,
    initiativeResume,
    noteStamp,
    openAgentFor,
    orderInitiatives,
    planIdeaPrompt,
    projectPathFor,
    resumeIsBlank,
    shortDate,
    workOnPrompt,
} from "./initiativework";

const agent = (over: Partial<AgentVM>): AgentVM => ({ id: "t", name: "a", task: "", state: "idle", ...over });

describe("workOnPrompt", () => {
    it("asks where we are, naming the initiative by title and id", () => {
        expect(workOnPrompt("Anomaly-driven hypothesis system", "c4157d0e")).toBe(
            "check the initiative Anomaly-driven hypothesis system (effort:c4157d0e), where are we"
        );
    });

    it("points at the newest note when there is one", () => {
        const ts = new Date(2026, 8, 29, 16, 17).getTime();
        expect(workOnPrompt("X", "e1", { ts })).toBe(
            "check the initiative X (effort:e1), where are we. Pick up from the newest note (09-29 16:17)."
        );
    });
});

describe("planIdeaPrompt", () => {
    it("asks for a plan of chunks on the idea, and a stop before any work", () => {
        expect(planIdeaPrompt("Màu mờ khó đọc", "e1")).toBe(
            "plan the idea Màu mờ khó đọc (effort:e1): break it into chunks with `wsh effort chunk add --proposed`, then stop so I can review the plan before any work starts"
        );
    });
});

describe("noteStamp", () => {
    it("reads as month-day hour:minute, the way wsh effort show prints notes", () => {
        expect(noteStamp(new Date(2026, 0, 5, 9, 3).getTime())).toBe("01-05 09:03");
    });
});

describe("shortDate", () => {
    it("reads a day as month and day, so 10-09 is never read as the 10th of September", () => {
        expect(shortDate(new Date(2026, 9, 9, 23, 26).getTime())).toBe("Oct 9");
        expect(shortDate(new Date(2026, 0, 5, 9, 3).getTime())).toBe("Jan 5");
    });
});

describe("openAgentFor", () => {
    it("finds the open agent linked to the initiative", () => {
        const agents = [agent({ id: "a" }), agent({ id: "b", effortId: "e1" })];
        expect(openAgentFor("e1", agents)?.id).toBe("b");
    });

    it("ignores run agents and terminals: their run or shell owns them", () => {
        const agents = [
            agent({ id: "w", effortId: "e1", runId: "r1" }),
            agent({ id: "t", effortId: "e1", kind: "terminal" }),
        ];
        expect(openAgentFor("e1", agents)).toBeUndefined();
    });

    it("prefers the agent that needs you, then the busy one, then the most recently idle", () => {
        const idleOld = agent({ id: "old", effortId: "e1", idleSince: 100 });
        const idleNew = agent({ id: "new", effortId: "e1", idleSince: 200 });
        const working = agent({ id: "work", effortId: "e1", state: "working" });
        const asking = agent({ id: "ask", effortId: "e1", state: "asking" });
        expect(openAgentFor("e1", [idleOld, idleNew])?.id).toBe("new");
        expect(openAgentFor("e1", [idleNew, working])?.id).toBe("work");
        expect(openAgentFor("e1", [working, asking])?.id).toBe("ask");
    });
});

describe("initiativeResume", () => {
    const NOW = 10_000_000;

    it("offers Go to it while a linked agent is open, saying how it is", () => {
        const agents = [agent({ id: "b", effortId: "e1", idleSince: NOW - 22 * 60_000 })];
        expect(initiativeResume("e1", undefined, agents, NOW)).toEqual({
            kind: "go",
            agentId: "b",
            status: "open · idle 22m",
        });
        expect(initiativeResume("e1", undefined, [agent({ id: "b", effortId: "e1", state: "working" })], NOW)).toEqual({
            kind: "go",
            agentId: "b",
            status: "open · working",
        });
    });

    it("otherwise offers Work on, with the newest note as where it was left", () => {
        const ts = new Date(2026, 8, 29, 16, 17).getTime();
        expect(initiativeResume("e1", { ts, text: "merged to LOCAL DEV" }, [], NOW)).toEqual({
            kind: "work",
            status: "last note",
            when: shortDate(ts),
            note: "merged to LOCAL DEV",
        });
    });

    it("says so when the initiative has no notes yet", () => {
        expect(initiativeResume("e1", undefined, [], NOW)).toEqual({
            kind: "work",
            status: "no notes yet",
            when: "",
            note: "",
        });
    });
});

describe("initiativeLinkText", () => {
    const effort = { title: "Anomaly-driven hypothesis system" };

    it("names the initiative", () => {
        expect(initiativeLinkText("some ai title", effort)).toBe("◇ Anomaly-driven hypothesis system");
    });

    it("does not repeat a title the session is already named after", () => {
        expect(initiativeLinkText("Anomaly-driven hypothesis system", effort)).toBe("◇ initiative");
    });

    it("reads as a plain link until the initiative has loaded", () => {
        expect(initiativeLinkText("x", undefined)).toBe("◇ initiative");
    });
});

describe("projectPathFor", () => {
    const registry = { waveterm: { path: "C:/src/waveterm" }, bare: {} };

    it("resolves a registered project's folder", () => {
        expect(projectPathFor("waveterm", registry)).toBe("C:/src/waveterm");
    });

    it("has no folder for an unset, unknown or pathless project", () => {
        expect(projectPathFor(undefined, registry)).toBe("");
        expect(projectPathFor("nope", registry)).toBe("");
        expect(projectPathFor("bare", registry)).toBe("");
    });
});

describe("resumeIsBlank", () => {
    it("is blank with no agent open and no note but the creation stamp", () => {
        expect(resumeIsBlank({ kind: "work", status: "no notes yet", when: "", note: "" })).toBe(true);
        expect(resumeIsBlank({ kind: "work", status: "last note", when: "10-06 14:12", note: "effort created" })).toBe(
            true
        );
    });

    it("has something to say with a real note or an agent open on it", () => {
        expect(resumeIsBlank({ kind: "work", status: "last note", when: "10-06 14:12", note: "spec drafted" })).toBe(
            false
        );
        expect(resumeIsBlank({ kind: "go", agentId: "a1", status: "open · working" })).toBe(false);
    });
});

describe("dueChunkPrompt", () => {
    it("names the chunk and the initiative, and how to close the loop", () => {
        const p = dueChunkPrompt("Nav rail", "e1", "re-measure");
        expect(p).toContain('the chunk "re-measure" of the initiative Nav rail (effort:e1) has come due');
        expect(p).toContain("mark the chunk done");
        expect(p).toContain("wsh effort chunk due");
    });
});

describe("chunkPrompt", () => {
    it("names the chunk and closes the loop on it", () => {
        const p = chunkPrompt("Diff redesign", "e1", "Commit tab");
        expect(p).toContain('the chunk "Commit tab"');
        expect(p).toContain("(effort:e1)");
        expect(p).toContain("add the result as a chunk note");
        expect(p).toContain("mark it done");
    });

    it("has the agent check the chunk still holds before following it", () => {
        expect(chunkPrompt("D", "e1", "C")).toContain(CHECK_PREMISE);
        expect(dueChunkPrompt("D", "e1", "C")).toContain(CHECK_PREMISE);
        expect(CHECK_PREMISE).toContain("wsh effort chunk recheck");
    });
});

describe("orderInitiatives", () => {
    const card = (oref: string, o: Partial<{ status: string; blockedChunks: string[]; updatedts: number }> = {}) => ({
        oref,
        status: o.status ?? "active",
        blockedChunks: o.blockedChunks ?? [],
        updatedts: o.updatedts ?? 0,
    });
    it("puts blocked first, then those with an agent open, then the freshest, and paused last", () => {
        const cards = [
            card("effort:old", { updatedts: 1 }),
            card("effort:paused", { status: "paused", updatedts: 9 }),
            card("effort:new", { updatedts: 5 }),
            card("effort:open", { updatedts: 2 }),
            card("effort:blocked", { blockedChunks: ["Phase 5"], updatedts: 0 }),
        ];
        const agents = [agent({ id: "a1", effortId: "open", state: "working" })];
        expect(orderInitiatives(cards, agents).map((c) => c.oref)).toEqual([
            "effort:blocked",
            "effort:open",
            "effort:new",
            "effort:old",
            "effort:paused",
        ]);
    });
});

describe("holdOrder", () => {
    const rows = (...ids: string[]) => ids.map((oref) => ({ oref }));
    const ids = (r: { rows: { oref: string }[] }) => r.rows.map((c) => c.oref);

    it("takes the order given when nothing is held yet", () => {
        const r = holdOrder([], rows("b", "a", "c"));
        expect([ids(r), r.held]).toEqual([
            ["b", "a", "c"],
            ["b", "a", "c"],
        ]);
    });

    it("keeps every row's place when the order under it changes", () => {
        expect(ids(holdOrder(["b", "a", "c"], rows("c", "a", "b")))).toEqual(["b", "a", "c"]);
    });

    it("puts a new one first and drops one that went away", () => {
        const r = holdOrder(["b", "a", "c"], rows("a", "n", "c"));
        expect([ids(r), r.held]).toEqual([
            ["n", "a", "c"],
            ["n", "a", "c"],
        ]);
    });
});

// what Run autonomously reads of an initiative: its status, its project, and the conductor record with the tab in it
describe("canStartAutonomously", () => {
    it("holds for an initiative with a project that is neither done nor archived", () => {
        expect(canStartAutonomously({ status: "active", project: "arcterm" })).toBe(true);
        expect(canStartAutonomously({ status: "paused", project: "arcterm" })).toBe(true);
    });

    it("refuses a finished initiative", () => {
        expect(canStartAutonomously({ status: "done", project: "arcterm" })).toBe(false);
        expect(canStartAutonomously({ status: "archived", project: "arcterm" })).toBe(false);
    });

    it("refuses an initiative with no project: the conductor has no folder to work in", () => {
        expect(canStartAutonomously({ status: "active" })).toBe(false);
        expect(canStartAutonomously({ status: "active", project: "" })).toBe(false);
    });
});

describe("canRunAutonomously", () => {
    const base = { status: "active", project: "arcterm" };
    const live = [agent({ id: "t-live" }), agent({ id: "t-other" })];

    it("holds when the initiative has no conductor", () => {
        expect(canRunAutonomously(base, live)).toBe(true);
        expect(canRunAutonomously({ ...base, conductor: undefined }, live)).toBe(true);
        expect(canRunAutonomously({ ...base, conductor: null }, [])).toBe(true);
    });

    it("refuses while the conductor's tab is on the roster", () => {
        expect(canRunAutonomously({ ...base, conductor: { tab: "t-live" } }, live)).toBe(false);
    });

    it("holds again once the conductor's tab is gone: the person closed it, and running again reopens it", () => {
        expect(canRunAutonomously({ ...base, conductor: { tab: "t-closed" } }, live)).toBe(true);
    });

    it("holds for a conductor that finished, whatever its tab", () => {
        expect(canRunAutonomously({ ...base, conductor: { tab: "t-live", finished: true } }, live)).toBe(true);
    });

    it("holds for a conductor whose start died before its tab was stored", () => {
        expect(canRunAutonomously({ ...base, conductor: { tab: "" } }, live)).toBe(true);
    });

    it("still refuses what canStartAutonomously refuses, whatever the conductor", () => {
        expect(canRunAutonomously({ status: "done", project: "arcterm" }, live)).toBe(false);
        expect(canRunAutonomously({ status: "active" }, live)).toBe(false);
    });
});
