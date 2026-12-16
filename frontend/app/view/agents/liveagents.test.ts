import { createStore, type PrimitiveAtom } from "jotai";
import { describe, expect, it, vi } from "vitest";
import { hiddenTabsAtom } from "./closingstore";
import { liveAgentBaseAtom } from "./liveagents";
import { getAgentStatusAtom, getAgentUsageAtom } from "./session-models/agentstatusstore";
import { sessionSidebarViewModelAtom } from "./session-models/sessionsidebarmodel";
import type { SessionRowVM, SidebarViewModel } from "./session-models/sessionviewmodel";

// The sidebar's own atom reads the workspace and every tab's blocks: the roster under test takes its rows as given.
vi.mock("./session-models/sessionsidebarmodel", async () => {
    const { atom } = await import("jotai");
    return { sessionSidebarViewModelAtom: atom<SidebarViewModel>({ pinned: [], groups: [] }) };
});
// the registered projects come from the app's config atoms, which exist once the app has booted
vi.mock("./projectsstore", async () => {
    const { atom } = await import("jotai");
    return { projectsAtom: atom({}) };
});
// a block is read from the app's object store, which has no server here: every block is one that has not loaded
vi.mock("@/app/store/wos", async (importOriginal) => {
    const { atom } = await import("jotai");
    return { ...(await importOriginal<object>()), getWaveObjectAtom: () => atom(null) };
});

const row = (tabId: string, over: Partial<SessionRowVM> = {}): SessionRowVM => ({
    tabId,
    label: tabId,
    status: "idle",
    active: false,
    blocked: false,
    pinned: false,
    subagents: [],
    subagentsExpanded: false,
    termBlockOref: `block:${tabId}-blk`,
    ...over,
});

// the roster a store gives for a sidebar holding `rows`, each with the agent status that makes a roster row of it
// (`status` adds to it) and, when given, the usage snapshot the mod's usage event left
function rosterOf(
    rows: SessionRowVM[],
    status: Partial<AgentStatusData> = {},
    usage?: AgentUsage,
    closing: string[] = []
) {
    const store = createStore();
    store.set(hiddenTabsAtom, new Set(closing));
    store.set(sessionSidebarViewModelAtom as unknown as PrimitiveAtom<SidebarViewModel>, {
        pinned: [],
        groups: [{ label: "g", sessions: rows, aggregateStatus: "idle" }],
    });
    for (const r of rows) {
        store.set(getAgentStatusAtom(r.termBlockOref!), {
            oref: r.termBlockOref!,
            state: "idle",
            agent: "claude",
            ts: 1,
            ...status,
        });
        if (usage != null) {
            store.set(getAgentUsageAtom(r.termBlockOref!), usage);
        }
    }
    return store.get(liveAgentBaseAtom);
}

describe("liveAgentBaseAtom", () => {
    it("carries a session's conductor flag onto its agent, beside the initiative it names", () => {
        const roster = rosterOf([
            row("tab-c", { conductor: true, effortORef: "effort:e1" }),
            row("tab-w", { effortORef: "effort:e1" }),
        ]);
        expect(roster.map((a) => [a.id, a.conductor, a.effortId])).toEqual([
            ["tab-c", true, "e1"],
            ["tab-w", undefined, "e1"],
        ]);
    });

    it("leaves out a tab being closed, though the workspace still lists it", () => {
        const roster = rosterOf([row("tab-a"), row("tab-b")], {}, undefined, ["tab-a"]);
        expect(roster.map((a) => a.id)).toEqual(["tab-b"]);
    });

    it("reads a compaction's size off the status, over the usage atom's stale measure", () => {
        const usage = { contextpct: 45, contextmax: 1_000_000, costusd: 2.5 };
        const [agent] = rosterOf([row("tab-a")], { compacttokens: 14_000 }, usage);
        expect(agent.usage?.contextpct).toBeCloseTo(1.4);
        // the rest of the usage rides along
        expect(agent.usage?.contextmax).toBe(1_000_000);
        expect(agent.usage?.costusd).toBe(2.5);
    });

    it("keeps the usage atom's reading when the status carries no compaction size", () => {
        const usage = { contextpct: 45, contextmax: 1_000_000 };
        const [agent] = rosterOf([row("tab-a")], {}, usage);
        expect(agent.usage?.contextpct).toBe(45);
    });
});
