// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The grouping store (agentgroupstore.ts) against a fake RPC: the debounced batch, what it asks and what it sends, what
// it writes back, and the hand moves. The module keeps its pending batch in module state, so each case imports a fresh
// copy; the fake SetMeta applies the write to the workspace atom the way the object store's update would.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    cutBlocks,
    knownLabels,
    type BlockItem,
    type BlockParents,
    type BlockPlace,
    type BlockPlaces,
} from "./agentblocks";

const rpc = vi.hoisted(() => ({
    agentGroup: vi.fn(),
    setMeta: vi.fn(),
}));

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        AgentGroupCommand: (...a: unknown[]) => rpc.agentGroup(...a),
        SetMetaCommand: (...a: unknown[]) => rpc.setMeta(...a),
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/wos", () => ({ makeORef: (otype: string, oid: string) => `${otype}:${oid}` }));
vi.mock("@/app/store/global-atoms", async () => {
    const { atom } = await import("jotai");
    return { atoms: { workspace: atom({ oid: "ws1", meta: {} } as Record<string, unknown>) } };
});
vi.mock("./treeviewstore", async () => {
    const { atom } = await import("jotai");
    return { blockOrderAtom: atom<string[]>([]) };
});

const WINDOW = 3000;

async function fresh(places: BlockPlaces = {}, made: string[] = [], parents: BlockParents = {}) {
    vi.resetModules();
    const { globalStore } = await import("@/app/store/jotaiStore");
    const { atoms } = await import("@/app/store/global-atoms");
    const { blockOrderAtom } = await import("./treeviewstore");
    const mod = await import("./agentgroupstore");
    const meta: Record<string, unknown> = Object.keys(places).length > 0 ? { "session:groups": places } : {};
    if (made.length > 0) {
        meta["session:handblocks"] = made;
    }
    if (Object.keys(parents).length > 0) {
        meta["session:blockparents"] = parents;
    }
    globalStore.set(atoms.workspace as any, { oid: "ws1", meta });
    rpc.setMeta.mockImplementation(async (_client: unknown, data: { meta: Record<string, unknown> }) => {
        const ws = globalStore.get(atoms.workspace as any) as { oid: string; meta: Record<string, unknown> };
        const next = { ...ws.meta };
        for (const [k, v] of Object.entries(data.meta)) {
            if (v == null) {
                delete next[k];
            } else {
                next[k] = v;
            }
        }
        globalStore.set(atoms.workspace as any, { ...ws, meta: next });
    });
    return {
        ...mod,
        globalStore,
        blockOrderAtom,
        places: () => globalStore.get(mod.blockPlacesAtom) as BlockPlaces,
        /** The made list as the rail would read it, in the order the workspace holds it. */
        made: () => [...globalStore.get(mod.madeBlocksAtom)],
        /** The links as the rail would read them. */
        parents: () => globalStore.get(mod.blockParentsAtom) as BlockParents,
    };
}

function item(sessionId: string, extra: Partial<BlockItem> = {}): BlockItem {
    return { key: sessionId, sessionId, agentIds: [sessionId], pinned: false, ...extra };
}

function sess(sessionId: string, title = `title ${sessionId}`, activity = `doing ${sessionId}`) {
    return { item: item(sessionId), title, activity };
}

const model = (block: string, at: number): BlockPlace => ({ block, by: "model", at });
const hand = (block: string, at: number): BlockPlace => ({ block, by: "hand", at });

/** The sessions the nth call to the model carried, by id. */
function askedIds(call: number): string[] {
    return (rpc.agentGroup.mock.calls[call][1].sessions as { sessionid: string }[]).map((s) => s.sessionid);
}

/** The place map the last write to `session:groups` carried. */
function lastWrittenPlaces(): BlockPlaces | null | undefined {
    const writes = rpc.setMeta.mock.calls.filter((c) => "session:groups" in c[1].meta);
    return writes.length > 0 ? writes[writes.length - 1][1].meta["session:groups"] : undefined;
}

/** What the last write that carried the made list put there: the list, null for "clear it", undefined for no write. */
function lastWrittenMade(): string[] | null | undefined {
    const writes = rpc.setMeta.mock.calls.filter((c) => "session:handblocks" in c[1].meta);
    return writes.length > 0 ? writes[writes.length - 1][1].meta["session:handblocks"] : undefined;
}

/** What the last write that carried the links put there: the map, null for "clear it", undefined for no write. */
function lastWrittenParents(): BlockParents | null | undefined {
    const writes = rpc.setMeta.mock.calls.filter((c) => "session:blockparents" in c[1].meta);
    return writes.length > 0 ? writes[writes.length - 1][1].meta["session:blockparents"] : undefined;
}

/** The three keys every write of the blocks carries, in one SetMetaCommand. */
const BLOCK_META_KEYS = ["session:blockparents", "session:groups", "session:handblocks"];

beforeEach(() => {
    vi.useFakeTimers();
    // the store logs a failed call or write; the cases that fail one on purpose need not print it
    vi.spyOn(console, "log").mockImplementation(() => {});
    rpc.agentGroup.mockReset().mockResolvedValue({ labels: {} });
    rpc.setMeta.mockReset();
});

afterEach(() => {
    vi.useRealTimers();
    vi.mocked(console.log).mockRestore();
});

describe("groupingDue and groupingWait", () => {
    it("is due once the oldest waiting session has waited the whole window", async () => {
        const { groupingDue, groupingWait, GROUPING_WINDOW_MS } = await fresh();
        expect(GROUPING_WINDOW_MS).toBe(WINDOW);
        const pending = new Map([
            ["a", { since: 1000 }],
            ["b", { since: 2500 }],
        ]);
        expect(groupingDue(pending, 3999)).toBe(false);
        expect(groupingDue(pending, 4000)).toBe(true);
        expect(groupingWait(pending, 1500)).toBe(2500);
        expect(groupingWait(pending, 9000)).toBe(0);
    });

    it("is never due with nothing waiting", async () => {
        const { groupingDue } = await fresh();
        expect(groupingDue(new Map(), 1e12)).toBe(false);
    });
});

describe("groupingRetryWait", () => {
    it("doubles the base wait with each miss, up to the cap", async () => {
        const { groupingRetryWait, GROUPING_RETRY_MS, GROUPING_RETRY_MAX_MS } = await fresh();
        expect(groupingRetryWait(0)).toBe(GROUPING_RETRY_MS);
        expect(groupingRetryWait(1)).toBe(GROUPING_RETRY_MS);
        expect(groupingRetryWait(2)).toBe(GROUPING_RETRY_MS * 2);
        expect(groupingRetryWait(3)).toBe(GROUPING_RETRY_MS * 4);
        expect(groupingRetryWait(50)).toBe(GROUPING_RETRY_MAX_MS);
        expect(GROUPING_RETRY_MAX_MS).toBe(30 * 60 * 1000);
    });
});

describe("runGroupingTurn: the batch", () => {
    it("makes one call, after the window, for a lone agent", async () => {
        const { runGroupingTurn } = await fresh();
        runGroupingTurn([sess("s1", "Thesis chapter 3", "Editing results.tex")], []);
        await vi.advanceTimersByTimeAsync(WINDOW - 1);
        expect(rpc.agentGroup).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(rpc.agentGroup).toHaveBeenCalledTimes(1);
        expect(rpc.agentGroup.mock.calls[0][1]).toEqual({
            sessions: [{ sessionid: "s1", title: "Thesis chapter 3", activity: "Editing results.tex" }],
            known: [],
        });
    });

    it("gives the call a timeout longer than the model's own 30 s, not the RPC default of 5 s", async () => {
        const { runGroupingTurn, GROUPING_CALL_TIMEOUT_MS } = await fresh();
        runGroupingTurn([sess("s1")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(rpc.agentGroup.mock.calls[0][2]).toEqual({ timeout: GROUPING_CALL_TIMEOUT_MS });
        expect(GROUPING_CALL_TIMEOUT_MS).toBeGreaterThan(30000);
    });

    it("makes one call, not two, for two agents opening within the window, and carries both", async () => {
        const { runGroupingTurn } = await fresh();
        runGroupingTurn([sess("s1")], []);
        await vi.advanceTimersByTimeAsync(1000);
        runGroupingTurn([sess("s2")], []);
        await vi.advanceTimersByTimeAsync(WINDOW - 1000 - 1);
        expect(rpc.agentGroup).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(rpc.agentGroup).toHaveBeenCalledTimes(1);
        expect(askedIds(0)).toEqual(["s1", "s2"]);
    });

    it("counts a session once however often the rail hands it over, and sends its latest title", async () => {
        const { runGroupingTurn } = await fresh();
        runGroupingTurn([sess("s1", "old title")], []);
        await vi.advanceTimersByTimeAsync(500);
        runGroupingTurn([sess("s1", "new title")], []);
        runGroupingTurn([sess("s1", "new title")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(rpc.agentGroup).toHaveBeenCalledTimes(1);
        expect(rpc.agentGroup.mock.calls[0][1].sessions).toEqual([
            { sessionid: "s1", title: "new title", activity: "doing s1" },
        ]);
    });

    it("never asks about an item with no session id yet, or one an initiative anchors", async () => {
        const { runGroupingTurn } = await fresh();
        runGroupingTurn(
            [
                { item: { key: "a", agentIds: ["a"], pinned: false }, title: "no transcript", activity: "" },
                { item: item("s1", { effortId: "e1" }), title: "in an initiative", activity: "" },
            ],
            []
        );
        await vi.advanceTimersByTimeAsync(WINDOW * 2);
        expect(rpc.agentGroup).not.toHaveBeenCalled();
    });
});

describe("runGroupingTurn: what is asked", () => {
    it("sends as Known only the labels the drawn blocks carry, not every stored place", async () => {
        // the store holds four labels; two are of closed sessions, so only "Thesis" is drawn
        const stored: BlockPlaces = {
            a1: model("label:Thesis", 1),
            a2: model("label:Thesis", 2),
            gone1: model("label:Old trip", 3),
            gone2: model("label:Taxes", 4),
            gone3: model("label:Taxes", 5),
        };
        const { runGroupingTurn, places } = await fresh(stored);
        const drawn = cutBlocks([item("a1"), item("a2"), item("c1")], {
            places: places(),
            effortTitles: new Map(),
            order: [],
        });
        expect(knownLabels(drawn)).toEqual(["Thesis"]);
        runGroupingTurn([sess("c1")], knownLabels(drawn));
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(rpc.agentGroup.mock.calls[0][1].known).toEqual(["Thesis"]);
    });

    it("never asks again about a session that has a place, even when its title changes", async () => {
        const { runGroupingTurn } = await fresh({ s1: model("label:Thesis", 1) });
        runGroupingTurn([sess("s1", "Thesis chapter 3")], ["Thesis"]);
        await vi.advanceTimersByTimeAsync(WINDOW * 2);
        runGroupingTurn([sess("s1", "Something else entirely")], ["Thesis"]);
        await vi.advanceTimersByTimeAsync(WINDOW * 2);
        expect(rpc.agentGroup).not.toHaveBeenCalled();
    });

    it("drops a session the person moved by hand during the window from the call", async () => {
        const { runGroupingTurn, moveToBlock } = await fresh();
        runGroupingTurn([sess("s1"), sess("s2")], []);
        await vi.advanceTimersByTimeAsync(1000);
        await moveToBlock("s1", "label:Mine");
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(rpc.agentGroup).toHaveBeenCalledTimes(1);
        expect(askedIds(0)).toEqual(["s2"]);
    });

    it("makes no call at all when the hand moves left nothing to ask about", async () => {
        const { runGroupingTurn, moveToBlock } = await fresh();
        runGroupingTurn([sess("s1")], []);
        await moveToBlock("s1", "label:Mine");
        await vi.advanceTimersByTimeAsync(WINDOW * 2);
        expect(rpc.agentGroup).not.toHaveBeenCalled();
    });
});

describe("runGroupingTurn: the reply", () => {
    it("files each named session under label:<text> as a model place, and leaves the unnamed unplaced", async () => {
        rpc.agentGroup.mockResolvedValue({ labels: { s1: "Luận văn", s2: "Luận văn" } });
        const { runGroupingTurn, places } = await fresh();
        runGroupingTurn([sess("s1"), sess("s2"), sess("s3")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        const placed = places();
        expect(Object.keys(placed).sort()).toEqual(["s1", "s2"]);
        expect(placed.s1).toMatchObject({ block: "label:Luận văn", by: "model" });
        expect(placed.s2).toMatchObject({ block: "label:Luận văn", by: "model" });
        expect(typeof placed.s1.at).toBe("number");
    });

    it("ignores a label for a session it was not asked about, and an empty one", async () => {
        rpc.agentGroup.mockResolvedValue({ labels: { s1: "  ", stranger: "Thesis", s2: " Trip " } });
        const { runGroupingTurn, places } = await fresh();
        runGroupingTurn([sess("s1"), sess("s2")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(Object.keys(places())).toEqual(["s2"]);
        expect(places().s2.block).toBe("label:Trip");
    });

    it("never overwrites a session the person moved by hand while the call was out", async () => {
        let reply!: (v: unknown) => void;
        rpc.agentGroup.mockReturnValue(new Promise((resolve) => (reply = resolve)));
        const { runGroupingTurn, moveToBlock, places } = await fresh();
        runGroupingTurn([sess("s1"), sess("s2")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(rpc.agentGroup).toHaveBeenCalledTimes(1);
        await moveToBlock("s1", "label:Mine");
        reply({ labels: { s1: "Model's idea", s2: "Model's idea" } });
        await vi.advanceTimersByTimeAsync(0);
        expect(places().s1).toMatchObject({ block: "label:Mine", by: "hand" });
        expect(places().s2).toMatchObject({ block: "label:Model's idea", by: "model" });
    });

    it("sets groupingUnavailableAtom on {unavailable: nokey} and writes no place", async () => {
        rpc.agentGroup.mockResolvedValue({ labels: {}, unavailable: "nokey" });
        const { runGroupingTurn, groupingUnavailableAtom, globalStore } = await fresh();
        expect(globalStore.get(groupingUnavailableAtom)).toBe("");
        runGroupingTurn([sess("s1")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(globalStore.get(groupingUnavailableAtom)).toBe("nokey");
        expect(rpc.setMeta).not.toHaveBeenCalled();
    });

    it("clears groupingUnavailableAtom once a turn runs", async () => {
        rpc.agentGroup.mockResolvedValueOnce({ labels: {}, unavailable: "nokey" });
        rpc.agentGroup.mockResolvedValueOnce({ labels: { s1: "Thesis" } });
        const { runGroupingTurn, groupingUnavailableAtom, globalStore, GROUPING_RETRY_MS } = await fresh();
        runGroupingTurn([sess("s1")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(globalStore.get(groupingUnavailableAtom)).toBe("nokey");
        await vi.advanceTimersByTimeAsync(GROUPING_RETRY_MS);
        runGroupingTurn([sess("s1")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(globalStore.get(groupingUnavailableAtom)).toBe("");
    });
});

describe("runGroupingTurn: a failed call", () => {
    it("leaves every session unplaced, writes nothing, and asks about them again on the next turn", async () => {
        rpc.agentGroup.mockRejectedValueOnce(new Error("EC-TIME: timeout waiting for response"));
        rpc.agentGroup.mockResolvedValueOnce({ labels: { s1: "Thesis", s2: "Thesis" } });
        const { runGroupingTurn, places, groupingUnavailableAtom, globalStore, GROUPING_RETRY_MS } = await fresh();
        runGroupingTurn([sess("s1"), sess("s2")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(rpc.agentGroup).toHaveBeenCalledTimes(1);
        expect(rpc.setMeta).not.toHaveBeenCalled();
        expect(places()).toEqual({});
        expect(globalStore.get(groupingUnavailableAtom)).toBe("");

        await vi.advanceTimersByTimeAsync(GROUPING_RETRY_MS);
        runGroupingTurn([sess("s1"), sess("s2")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(rpc.agentGroup).toHaveBeenCalledTimes(2);
        expect(askedIds(1)).toEqual(["s1", "s2"]);
        expect(Object.keys(places()).sort()).toEqual(["s1", "s2"]);
    });

    it("does not ask about a session again right after the last turn, however often the rail hands it over", async () => {
        rpc.agentGroup.mockRejectedValue(new Error("boom"));
        const { runGroupingTurn, GROUPING_RETRY_MS } = await fresh();
        runGroupingTurn([sess("s1")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        for (let i = 0; i < 5; i++) {
            runGroupingTurn([sess("s1")], []);
            await vi.advanceTimersByTimeAsync(WINDOW);
        }
        expect(rpc.agentGroup).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(GROUPING_RETRY_MS);
        runGroupingTurn([sess("s1")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(rpc.agentGroup).toHaveBeenCalledTimes(2);
    });

    it("waits twice as long after each failed ask about the same session", async () => {
        rpc.agentGroup.mockRejectedValue(new Error("EC-TIME: timeout waiting for response"));
        const { runGroupingTurn, GROUPING_RETRY_MS } = await fresh();
        const turn = async () => {
            runGroupingTurn([sess("s1")], []);
            await vi.advanceTimersByTimeAsync(WINDOW);
        };
        await turn();
        expect(rpc.agentGroup).toHaveBeenCalledTimes(1);
        // one miss: asked again once the base wait has passed since the call started
        await vi.advanceTimersByTimeAsync(GROUPING_RETRY_MS);
        await turn();
        expect(rpc.agentGroup).toHaveBeenCalledTimes(2);
        // two misses: the base wait is not enough any more...
        await vi.advanceTimersByTimeAsync(GROUPING_RETRY_MS);
        await turn();
        expect(rpc.agentGroup).toHaveBeenCalledTimes(2);
        // ...twice it is (the turn above already spent one window of it)
        await vi.advanceTimersByTimeAsync(GROUPING_RETRY_MS - WINDOW);
        await turn();
        expect(rpc.agentGroup).toHaveBeenCalledTimes(3);
    });

    it("gives a session the model keeps leaving out up after GROUPING_MAX_ASKS asks, and asks about it no more", async () => {
        // the default reply names nobody: each ask reaches the model and leaves s1 unplaced
        const { runGroupingTurn, GROUPING_MAX_ASKS, GROUPING_RETRY_MAX_MS } = await fresh();
        const turn = async (id = "s1") => {
            runGroupingTurn([sess(id)], []);
            await vi.advanceTimersByTimeAsync(WINDOW);
        };
        for (let i = 0; i < GROUPING_MAX_ASKS; i++) {
            await turn();
            await vi.advanceTimersByTimeAsync(GROUPING_RETRY_MAX_MS);
        }
        expect(rpc.agentGroup).toHaveBeenCalledTimes(GROUPING_MAX_ASKS);
        // a day of re-renders later, every retry wait long over: no further call about it
        for (let i = 0; i < 48; i++) {
            await turn();
            await vi.advanceTimersByTimeAsync(GROUPING_RETRY_MAX_MS);
        }
        expect(rpc.agentGroup).toHaveBeenCalledTimes(GROUPING_MAX_ASKS);
        // another session is still asked about, alone
        await turn("s2");
        expect(rpc.agentGroup).toHaveBeenCalledTimes(GROUPING_MAX_ASKS + 1);
        expect(askedIds(GROUPING_MAX_ASKS)).toEqual(["s2"]);
    });

    it("counts a failed call toward the cap as it counts a reply that left the session out", async () => {
        rpc.agentGroup.mockRejectedValue(new Error("EC-TIME: timeout waiting for response"));
        const { runGroupingTurn, GROUPING_MAX_ASKS, GROUPING_RETRY_MAX_MS } = await fresh();
        for (let i = 0; i < GROUPING_MAX_ASKS + 3; i++) {
            runGroupingTurn([sess("s1")], []);
            await vi.advanceTimersByTimeAsync(WINDOW + GROUPING_RETRY_MAX_MS);
        }
        expect(rpc.agentGroup).toHaveBeenCalledTimes(GROUPING_MAX_ASKS);
    });

    it("does not count a reply that asked no model (no key): once a key is there, the session is asked again", async () => {
        rpc.agentGroup.mockResolvedValue({ unavailable: "nokey" });
        const { runGroupingTurn, places, GROUPING_MAX_ASKS, GROUPING_RETRY_MAX_MS } = await fresh();
        const turn = async () => {
            runGroupingTurn([sess("s1")], []);
            await vi.advanceTimersByTimeAsync(WINDOW + GROUPING_RETRY_MAX_MS);
        };
        for (let i = 0; i < GROUPING_MAX_ASKS + 2; i++) {
            await turn();
        }
        expect(rpc.agentGroup).toHaveBeenCalledTimes(GROUPING_MAX_ASKS + 2);
        rpc.agentGroup.mockResolvedValue({ labels: { s1: "Thesis" } });
        await turn();
        expect(rpc.agentGroup).toHaveBeenCalledTimes(GROUPING_MAX_ASKS + 3);
        expect(places().s1).toMatchObject({ block: "label:Thesis", by: "model" });
    });

    it("leaves a session the reply did not name unplaced and waits before asking about it again", async () => {
        rpc.agentGroup.mockResolvedValue({ labels: { s1: "Thesis" } });
        const { runGroupingTurn, places } = await fresh();
        runGroupingTurn([sess("s1"), sess("s2")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(Object.keys(places())).toEqual(["s1"]);
        runGroupingTurn([sess("s2")], ["Thesis"]);
        await vi.advanceTimersByTimeAsync(WINDOW * 2);
        expect(rpc.agentGroup).toHaveBeenCalledTimes(1);
    });
});

describe("runGroupingTurn: one call at a time", () => {
    it("folds a turn raised while one is in flight into the next one", async () => {
        let reply!: (v: unknown) => void;
        rpc.agentGroup.mockReturnValueOnce(new Promise((resolve) => (reply = resolve)));
        rpc.agentGroup.mockResolvedValue({ labels: {} });
        const { runGroupingTurn } = await fresh();
        runGroupingTurn([sess("s1")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(rpc.agentGroup).toHaveBeenCalledTimes(1);

        // s3 opens while the first call is out, and the rail hands s1 over again: neither starts a second call
        runGroupingTurn([sess("s1"), sess("s3")], []);
        await vi.advanceTimersByTimeAsync(WINDOW * 3);
        expect(rpc.agentGroup).toHaveBeenCalledTimes(1);

        reply({ labels: { s1: "Thesis" } });
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(rpc.agentGroup).toHaveBeenCalledTimes(2);
        expect(askedIds(1)).toEqual(["s3"]);
    });
});

describe("moveToBlock", () => {
    it("files the session under the block, by hand, and writes the whole map", async () => {
        const { moveToBlock, places } = await fresh({ s1: model("label:Thesis", 1), s2: model("label:Trip", 2) });
        await moveToBlock("s2", "effort:e1");
        expect(rpc.setMeta).toHaveBeenCalledTimes(1);
        expect(rpc.setMeta.mock.calls[0][1].oref).toBe("workspace:ws1");
        expect(places().s1).toEqual(model("label:Thesis", 1));
        expect(places().s2).toMatchObject({ block: "effort:e1", by: "hand" });
        expect(lastWrittenPlaces()).toEqual(places());
    });

    it("overrides a place the model gave", async () => {
        const { moveToBlock, places } = await fresh({ s1: model("label:Thesis", 1) });
        await moveToBlock("s1", "label:Trip");
        expect(places().s1).toMatchObject({ block: "label:Trip", by: "hand" });
    });

    it("writes nothing when the session is already placed there by hand", async () => {
        const { moveToBlock } = await fresh({ s1: hand("label:Mine", 1) });
        await moveToBlock("s1", "label:Mine");
        expect(rpc.setMeta).not.toHaveBeenCalled();
    });

    it("stores the 200 newest places by `at` when a write would hold 250", async () => {
        const stored: Record<string, BlockPlace> = {};
        for (let i = 1; i <= 249; i++) {
            stored[`s${i}`] = model("label:A", i);
        }
        const { moveToBlock, places } = await fresh(stored);
        await moveToBlock("fresh", "label:B");
        const written = lastWrittenPlaces() as BlockPlaces;
        expect(Object.keys(written)).toHaveLength(200);
        expect(written.fresh).toMatchObject({ block: "label:B", by: "hand" });
        expect(written.s249).toBeDefined();
        expect(written.s51).toBeDefined();
        expect(written.s50).toBeUndefined();
        expect(written.s1).toBeUndefined();
        expect(Object.keys(places())).toHaveLength(200);
    });

    it("survives a write that fails: no throw, nothing changed", async () => {
        const { moveToBlock, places } = await fresh({ s1: model("label:Thesis", 1) });
        rpc.setMeta.mockRejectedValueOnce(new Error("offline"));
        await expect(moveToBlock("s1", "label:Trip")).resolves.toBeUndefined();
        expect(places().s1).toEqual(model("label:Thesis", 1));
    });
});

describe("renameBlockLabels and mergeBlockLabels", () => {
    it("renames a label across the places, by hand, and in the block order", async () => {
        const { renameBlockLabels, places, globalStore, blockOrderAtom } = await fresh({
            s1: model("label:Old", 1),
            s2: hand("label:Old", 2),
            s3: model("label:Trip", 3),
        });
        globalStore.set(blockOrderAtom, ["effort:e1", "label:Old", "label:Trip"]);
        await renameBlockLabels("label:Old", "label:New");
        expect(places().s1).toMatchObject({ block: "label:New", by: "hand" });
        expect(places().s2).toMatchObject({ block: "label:New", by: "hand" });
        expect(places().s3).toEqual(model("label:Trip", 3));
        expect(globalStore.get(blockOrderAtom)).toEqual(["effort:e1", "label:New", "label:Trip"]);
    });

    it("merges a label into another, which keeps its own place in the order", async () => {
        const { mergeBlockLabels, places, globalStore, blockOrderAtom } = await fresh({
            s1: model("label:From", 1),
            s2: model("label:Into", 2),
        });
        globalStore.set(blockOrderAtom, ["label:From", "effort:e1", "label:Into"]);
        await mergeBlockLabels("label:From", "label:Into");
        expect(places().s1).toMatchObject({ block: "label:Into", by: "hand" });
        expect(places().s2).toEqual(model("label:Into", 2));
        expect(globalStore.get(blockOrderAtom)).toEqual(["effort:e1", "label:Into"]);
    });

    it("can merge into an initiative's block", async () => {
        const { mergeBlockLabels, places } = await fresh({ s1: model("label:From", 1) });
        await mergeBlockLabels("label:From", "effort:e1");
        expect(places().s1).toMatchObject({ block: "effort:e1", by: "hand" });
    });

    it("acts only on a label block: an initiative's or Other's key is left alone", async () => {
        const { renameBlockLabels, mergeBlockLabels, globalStore, blockOrderAtom } = await fresh({
            s1: hand("effort:e1", 1),
            s2: hand("*other", 2),
        });
        globalStore.set(blockOrderAtom, ["effort:e1"]);
        await renameBlockLabels("effort:e1", "label:Renamed");
        await mergeBlockLabels("effort:e1", "label:Into");
        await mergeBlockLabels("*other", "label:Into");
        expect(rpc.setMeta).not.toHaveBeenCalled();
        expect(globalStore.get(blockOrderAtom)).toEqual(["effort:e1"]);
    });

    it("writes nothing and leaves the order when nobody is behind the label, or the name does not change", async () => {
        const { renameBlockLabels, mergeBlockLabels, globalStore, blockOrderAtom } = await fresh({
            s1: model("label:A", 1),
        });
        globalStore.set(blockOrderAtom, ["label:Nobody", "label:A"]);
        await renameBlockLabels("label:Nobody", "label:New");
        await renameBlockLabels("label:A", "label:A");
        await mergeBlockLabels("label:A", "label:A");
        expect(rpc.setMeta).not.toHaveBeenCalled();
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:Nobody", "label:A"]);
    });

    it("refuses a rename to an empty name", async () => {
        const { renameBlockLabels, places } = await fresh({ s1: model("label:A", 1) });
        await renameBlockLabels("label:A", "label:  ");
        await renameBlockLabels("label:A", "");
        expect(rpc.setMeta).not.toHaveBeenCalled();
        expect(places().s1).toEqual(model("label:A", 1));
    });
});

describe("blockPlacesAtom", () => {
    it("reads session:groups off the workspace meta, and an empty map when it has none", async () => {
        const { blockPlacesAtom, globalStore } = await fresh();
        expect(globalStore.get(blockPlacesAtom)).toEqual({});
        const withOne = await fresh({ s1: model("label:Thesis", 1) });
        expect(withOne.globalStore.get(withOne.blockPlacesAtom)).toEqual({ s1: model("label:Thesis", 1) });
    });
});

describe("madeBlocksAtom", () => {
    it("reads session:handblocks off the workspace meta as a set, and an empty one when it has none", async () => {
        const { madeBlocksAtom, globalStore } = await fresh();
        expect(globalStore.get(madeBlocksAtom).size).toBe(0);
        const withTwo = await fresh({}, ["label:A", "label:B"]);
        expect(withTwo.globalStore.get(withTwo.madeBlocksAtom)).toEqual(new Set(["label:A", "label:B"]));
    });

    it("hands back the same set while the list is the same, whatever else the workspace's meta did", async () => {
        const { madeBlocksAtom, globalStore } = await fresh({}, ["label:A"]);
        const { atoms } = await import("@/app/store/global-atoms");
        const before = globalStore.get(madeBlocksAtom);
        const ws = globalStore.get(atoms.workspace as any) as { oid: string; meta: Record<string, unknown> };
        // the object store hands the whole workspace back on any meta write, the list as a fresh array
        globalStore.set(atoms.workspace as any, {
            ...ws,
            meta: { ...ws.meta, "session:handblocks": ["label:A"], x: 1 },
        });
        expect(globalStore.get(madeBlocksAtom)).toBe(before);
        globalStore.set(atoms.workspace as any, { ...ws, meta: { ...ws.meta, "session:handblocks": ["label:B"] } });
        expect(globalStore.get(madeBlocksAtom)).toEqual(new Set(["label:B"]));
    });
});

describe("moveToNewBlock", () => {
    const at = (from: string, shown: string[] = [from]) => ({ from, shown });

    it("files the agent under label:<name> by hand, lists the key, and writes both in one call", async () => {
        const { moveToNewBlock, places, made } = await fresh({
            s1: model("label:Thesis", 1),
            s2: model("label:Thesis", 2),
        });
        await moveToNewBlock("s2", "Release prep", at("label:Thesis"));
        expect(rpc.setMeta).toHaveBeenCalledTimes(1);
        expect(rpc.setMeta.mock.calls[0][1].oref).toBe("workspace:ws1");
        expect(rpc.setMeta.mock.calls[0][1].meta).toEqual({
            "session:groups": places(),
            "session:handblocks": ["label:Release prep"],
            "session:blockparents": null,
        });
        expect(places().s2).toMatchObject({ block: "label:Release prep", by: "hand" });
        expect(places().s1).toEqual(model("label:Thesis", 1));
        expect(made()).toEqual(["label:Release prep"]);
    });

    it("overrides a place the model gave, and adds to a list that is there", async () => {
        const { moveToNewBlock, places, made } = await fresh(
            { s1: model("label:Thesis", 1), s2: hand("label:Mine", 2) },
            ["label:Mine"]
        );
        await moveToNewBlock("s1", "Fresh", at("label:Thesis"));
        expect(places().s1).toMatchObject({ block: "label:Fresh", by: "hand" });
        expect(made()).toEqual(["label:Mine", "label:Fresh"]);
    });

    it("sets the new block right before the block the agent left in the block order", async () => {
        const { moveToNewBlock, globalStore, blockOrderAtom } = await fresh({ s1: model("label:B", 1) });
        globalStore.set(blockOrderAtom, ["label:A", "label:B", "label:C"]);
        await moveToNewBlock("s1", "Mine", at("label:B", ["label:A", "label:B", "label:C"]));
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:A", "label:Mine", "label:B", "label:C"]);
    });

    it("seeds the order from the drawn blocks when none was ever stored, so the block lands where it was meant to", async () => {
        const { moveToNewBlock, globalStore, blockOrderAtom } = await fresh({ s1: model("label:B", 1) });
        await moveToNewBlock("s1", "Mine", at("label:B", ["effort:e1", "label:B", "label:C"]));
        expect(globalStore.get(blockOrderAtom)).toEqual(["effort:e1", "label:Mine", "label:B", "label:C"]);
    });

    it("puts the block right before Other when the agent left Other, wherever Other stands", async () => {
        const { moveToNewBlock, globalStore, blockOrderAtom } = await fresh();
        globalStore.set(blockOrderAtom, ["label:A", "label:B"]);
        await moveToNewBlock("s1", "Mine", at("*other", ["label:A", "label:B", "*other"]));
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:A", "label:B", "label:Mine", "*other"]);
        globalStore.set(blockOrderAtom, ["*other", "label:A", "label:B"]);
        await moveToNewBlock("s2", "Yours", at("*other", ["*other", "label:A", "label:B"]));
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:Yours", "*other", "label:A", "label:B"]);
    });

    it("takes a stale position the order held for the same name away, so the block is where the agent left", async () => {
        const { moveToNewBlock, globalStore, blockOrderAtom } = await fresh();
        globalStore.set(blockOrderAtom, ["label:Mine", "label:A", "label:B"]);
        await moveToNewBlock("s1", "Mine", at("label:B", ["label:A", "label:B"]));
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:A", "label:Mine", "label:B"]);
    });

    it("trims the name", async () => {
        const { moveToNewBlock, places, made } = await fresh();
        await moveToNewBlock("s1", "  Docs  ", at("*other"));
        expect(places().s1.block).toBe("label:Docs");
        expect(made()).toEqual(["label:Docs"]);
    });

    it("refuses an empty name: nothing is written and the order stays", async () => {
        const { moveToNewBlock, globalStore, blockOrderAtom } = await fresh();
        globalStore.set(blockOrderAtom, ["label:A"]);
        await moveToNewBlock("s1", "", at("label:A"));
        await moveToNewBlock("s1", "   ", at("label:A"));
        expect(rpc.setMeta).not.toHaveBeenCalled();
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:A"]);
    });

    it("a name that spells a block already drawn files the agent there, lists the key, and leaves the order alone", async () => {
        const { moveToNewBlock, places, made, globalStore, blockOrderAtom } = await fresh({
            s1: model("label:Docs", 1),
            s2: model("label:Docs", 2),
            s3: model("label:Trip", 3),
        });
        globalStore.set(blockOrderAtom, ["label:Docs", "label:Trip"]);
        await moveToNewBlock("s3", "Docs", at("label:Trip", ["label:Docs", "label:Trip"]));
        expect(places().s3).toMatchObject({ block: "label:Docs", by: "hand" });
        expect(made()).toEqual(["label:Docs"]);
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:Docs", "label:Trip"]);
    });

    it("survives a write that fails: no throw, no key, the order stays", async () => {
        const { moveToNewBlock, places, made, globalStore, blockOrderAtom } = await fresh({ s1: model("label:A", 1) });
        globalStore.set(blockOrderAtom, ["label:A"]);
        rpc.setMeta.mockRejectedValueOnce(new Error("offline"));
        await expect(moveToNewBlock("s1", "Mine", at("label:A"))).resolves.toBeUndefined();
        expect(places().s1).toEqual(model("label:A", 1));
        expect(made()).toEqual([]);
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:A"]);
    });
});

// every write of the places carries the made list through keepMade, so a key never outlives its last place
describe("the made list follows the places", () => {
    it("drops a key when its last agent is moved to another block, in the same write", async () => {
        const { moveToBlock, made } = await fresh({ s1: hand("label:Mine", 1), s2: model("label:B", 2) }, [
            "label:Mine",
        ]);
        await moveToBlock("s1", "label:B");
        expect(rpc.setMeta).toHaveBeenCalledTimes(1);
        expect(rpc.setMeta.mock.calls[0][1].meta["session:handblocks"]).toBeNull();
        expect(made()).toEqual([]);
    });

    it("keeps a key while another agent is still in the block", async () => {
        const { moveToBlock, made } = await fresh({ s1: hand("label:Mine", 1), s2: hand("label:Mine", 2) }, [
            "label:Mine",
        ]);
        await moveToBlock("s1", "label:B");
        expect(lastWrittenMade()).toEqual(["label:Mine"]);
        expect(made()).toEqual(["label:Mine"]);
    });

    it("keeps the list through a model turn, and drops a key no place points at", async () => {
        rpc.agentGroup.mockResolvedValue({ labels: { s2: "Docs" } });
        const { runGroupingTurn, made } = await fresh({ s1: hand("label:Mine", 1) }, ["label:Mine", "label:Dangling"]);
        runGroupingTurn([sess("s2")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(lastWrittenMade()).toEqual(["label:Mine"]);
        expect(made()).toEqual(["label:Mine"]);
    });

    it("drops a key whose places prunePlaces cut", async () => {
        const stored: Record<string, BlockPlace> = { old: hand("label:Mine", 1) };
        for (let i = 2; i <= 250; i++) {
            stored[`s${i}`] = model("label:A", i);
        }
        const { moveToBlock, made } = await fresh(stored, ["label:Mine"]);
        await moveToBlock("fresh", "label:B");
        expect((lastWrittenPlaces() as BlockPlaces).old).toBeUndefined();
        expect(made()).toEqual([]);
    });

    it("a close drops the block no live agent is in, with its made mark", async () => {
        const { dropEmptyBlocksAfterClose, made } = await fresh(
            { open: hand("label:Keep", 1), closed: hand("label:Mine", 2), other: model("label:Keep", 3) },
            ["label:Mine", "label:Keep"]
        );
        await dropEmptyBlocksAfterClose([{ sessionId: "open" }]);
        expect(lastWrittenPlaces()).toEqual({ open: hand("label:Keep", 1), other: model("label:Keep", 3) });
        expect(made()).toEqual(["label:Keep"]);
    });

    it("a close writes nothing when every block still holds a live agent", async () => {
        const { dropEmptyBlocksAfterClose } = await fresh({
            open: hand("label:Keep", 1),
            closed: model("label:Keep", 2),
        });
        await dropEmptyBlocksAfterClose([{ sessionId: "open" }]);
        expect(rpc.setMeta).not.toHaveBeenCalled();
    });

    it("a close reads a live agent by its block: an initiative's agent keeps the places filed under that initiative", async () => {
        const { dropEmptyBlocksAfterClose } = await fresh({
            closed: hand("effort:e1", 1),
            gone: hand("label:Gone", 2),
        });
        await dropEmptyBlocksAfterClose([{ sessionId: "unplaced", effortId: "e1" }, { effortId: "e2" }]);
        expect(lastWrittenPlaces()).toEqual({ closed: hand("effort:e1", 1) });
    });

    it("a close with nobody live drops every block, as before", async () => {
        const { dropEmptyBlocksAfterClose, places } = await fresh({ s1: hand("label:A", 1) });
        await dropEmptyBlocksAfterClose([]);
        expect(places()).toEqual({});
    });

    it("writes nothing to the list's key but a clear when nothing is made", async () => {
        const { moveToBlock } = await fresh({ s1: model("label:A", 1) });
        await moveToBlock("s1", "label:B");
        expect(lastWrittenMade()).toBeNull();
    });

    it("a rename carries the mark to the new key", async () => {
        const { renameBlockLabels, made, places } = await fresh({ s1: hand("label:Mine", 1) }, ["label:Mine"]);
        await renameBlockLabels("label:Mine", "label:Yours");
        expect(places().s1).toMatchObject({ block: "label:Yours", by: "hand" });
        expect(made()).toEqual(["label:Yours"]);
    });

    it("a rename of a block that was not made makes nothing", async () => {
        const { renameBlockLabels, made } = await fresh({ s1: model("label:A", 1), s2: model("label:A", 2) });
        await renameBlockLabels("label:A", "label:B");
        expect(made()).toEqual([]);
    });

    it("a merge does not carry the mark: the folded block's key goes, the target keeps its own state", async () => {
        const merged = await fresh({ s1: hand("label:From", 1), s2: hand("label:Into", 2) }, [
            "label:From",
            "label:Into",
        ]);
        await merged.mergeBlockLabels("label:From", "label:Into");
        expect(merged.made()).toEqual(["label:Into"]);

        const unmadeTarget = await fresh({ s1: hand("label:From", 1), s2: model("label:Into", 2) }, ["label:From"]);
        await unmadeTarget.mergeBlockLabels("label:From", "label:Into");
        expect(unmadeTarget.made()).toEqual([]);
    });
});

describe("blockParentsAtom", () => {
    it("reads session:blockparents off the workspace meta, and an empty map when it has none", async () => {
        const { blockParentsAtom, globalStore } = await fresh();
        expect(globalStore.get(blockParentsAtom)).toEqual({});
        const withOne = await fresh({}, [], { "label:Read": "label:Pov" });
        expect(withOne.globalStore.get(withOne.blockParentsAtom)).toEqual({ "label:Read": "label:Pov" });
    });

    it("hands back the same map while its entries are the same, whatever else the workspace's meta did", async () => {
        const { blockParentsAtom, globalStore } = await fresh({}, [], { "label:Read": "label:Pov" });
        const { atoms } = await import("@/app/store/global-atoms");
        const before = globalStore.get(blockParentsAtom);
        const ws = globalStore.get(atoms.workspace as any) as { oid: string; meta: Record<string, unknown> };
        // the object store hands the whole workspace back on any meta write, the map as a fresh object
        globalStore.set(atoms.workspace as any, {
            ...ws,
            meta: { ...ws.meta, "session:blockparents": { "label:Read": "label:Pov" }, x: 1 },
        });
        expect(globalStore.get(blockParentsAtom)).toBe(before);
        globalStore.set(atoms.workspace as any, {
            ...ws,
            meta: { ...ws.meta, "session:blockparents": { "label:Read": "" } },
        });
        expect(globalStore.get(blockParentsAtom)).toEqual({ "label:Read": "" });
    });
});

describe("moveBlockInto", () => {
    it("writes the entry, with the places and the made list, in one call", async () => {
        const { moveBlockInto, parents, places } = await fresh(
            { s1: hand("label:Pov", 1), s2: hand("label:Read", 2) },
            ["label:Read"]
        );
        await moveBlockInto("label:Read", "label:Pov");
        expect(rpc.setMeta).toHaveBeenCalledTimes(1);
        expect(rpc.setMeta.mock.calls[0][1].oref).toBe("workspace:ws1");
        expect(rpc.setMeta.mock.calls[0][1].meta).toEqual({
            "session:groups": places(),
            "session:handblocks": ["label:Read"],
            "session:blockparents": { "label:Read": "label:Pov" },
        });
        expect(parents()).toEqual({ "label:Read": "label:Pov" });
    });

    it("moves an initiative's block, which has no places of its own", async () => {
        const { moveBlockInto, parents } = await fresh({ s1: hand("label:Thesis", 1) });
        await moveBlockInto("effort:e1", "label:Thesis");
        expect(parents()).toEqual({ "effort:e1": "label:Thesis" });
        expect(rpc.setMeta.mock.calls[0][1].meta["session:groups"]).toEqual({ s1: hand("label:Thesis", 1) });
    });

    it("moves a block that sits in one block into another, and keeps the other entries", async () => {
        const { moveBlockInto, parents } = await fresh({}, [], { "label:Read": "label:Pov", "label:Other": "" });
        await moveBlockInto("label:Read", "label:Thesis");
        expect(parents()).toEqual({ "label:Read": "label:Thesis", "label:Other": "" });
    });

    it("keeps a made parent with no places of its own, through the link", async () => {
        const { moveBlockInto, made } = await fresh({ s1: hand("label:Read", 1) }, ["label:Read", "label:Thesis"]);
        await moveBlockInto("label:Read", "label:Thesis");
        // Thesis has no place left, but a link names it, so its mark stays
        expect(made()).toEqual(["label:Read", "label:Thesis"]);
    });

    it("refuses a block into itself", async () => {
        const { moveBlockInto, parents } = await fresh({ s1: hand("label:Pov", 1) });
        await moveBlockInto("label:Pov", "label:Pov");
        expect(rpc.setMeta).not.toHaveBeenCalled();
        expect(parents()).toEqual({});
    });

    it("refuses a block into a block inside it, however deep", async () => {
        const { moveBlockInto, parents } = await fresh({}, [], {
            "label:Pov": "label:Thesis",
            "label:Read": "label:Pov",
        });
        await moveBlockInto("label:Thesis", "label:Pov");
        await moveBlockInto("label:Thesis", "label:Read");
        expect(rpc.setMeta).not.toHaveBeenCalled();
        expect(parents()).toEqual({ "label:Pov": "label:Thesis", "label:Read": "label:Pov" });
    });

    it("refuses a key or a parent that is no work block: Other, Boards, the top level", async () => {
        const { moveBlockInto } = await fresh({ s1: hand("label:A", 1) });
        await moveBlockInto("*other", "label:A");
        await moveBlockInto("*boards", "label:A");
        await moveBlockInto("label:A", "*other");
        await moveBlockInto("label:A", "*boards");
        await moveBlockInto("label:A", "");
        await moveBlockInto("", "label:A");
        expect(rpc.setMeta).not.toHaveBeenCalled();
    });

    it("writes nothing when the block already sits in that parent", async () => {
        const { moveBlockInto } = await fresh({}, [], { "label:Read": "label:Pov" });
        await moveBlockInto("label:Read", "label:Pov");
        expect(rpc.setMeta).not.toHaveBeenCalled();
    });

    it("survives a write that fails: no throw, no entry", async () => {
        const { moveBlockInto, parents } = await fresh();
        rpc.setMeta.mockRejectedValueOnce(new Error("offline"));
        await expect(moveBlockInto("label:Read", "label:Pov")).resolves.toBeUndefined();
        expect(parents()).toEqual({});
    });
});

describe("placeBlockAt", () => {
    const shown = ["label:Thesis", "label:Pov", "label:Read", "label:SIEM"];

    it('writes "" when a block leaves its parent for the top level, and puts it before the block it was dropped on', async () => {
        const { placeBlockAt, parents, places, made, globalStore, blockOrderAtom } = await fresh(
            { s1: hand("label:Pov", 1), s2: hand("label:Read", 2), s3: hand("label:SIEM", 3) },
            ["label:Read"],
            { "label:Read": "label:Pov" }
        );
        globalStore.set(blockOrderAtom, ["label:Pov", "label:SIEM"]);
        await placeBlockAt("label:Read", null, "label:SIEM", ["label:Pov", "label:Read", "label:SIEM"]);
        expect(rpc.setMeta).toHaveBeenCalledTimes(1);
        expect(rpc.setMeta.mock.calls[0][1].meta).toEqual({
            "session:groups": places(),
            "session:handblocks": ["label:Read"],
            "session:blockparents": { "label:Read": "" },
        });
        expect(parents()).toEqual({ "label:Read": "" });
        expect(made()).toEqual(["label:Read"]);
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:Pov", "label:Read", "label:SIEM"]);
    });

    it("writes nothing for a reorder among siblings, and moves the block order", async () => {
        const { placeBlockAt, parents, globalStore, blockOrderAtom } = await fresh({}, [], {
            "label:Pov": "label:Thesis",
            "label:Read": "label:Thesis",
        });
        await placeBlockAt("label:Read", "label:Thesis", "label:Pov", ["label:Thesis", "label:Pov", "label:Read"]);
        expect(rpc.setMeta).not.toHaveBeenCalled();
        expect(parents()).toEqual({ "label:Pov": "label:Thesis", "label:Read": "label:Thesis" });
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:Thesis", "label:Read", "label:Pov"]);
    });

    it("marks nothing for a top-level block dropped at the top level: a block with no entry has none after", async () => {
        const { placeBlockAt, globalStore, blockOrderAtom } = await fresh({ s1: model("label:A", 1) });
        await placeBlockAt("label:B", null, "label:A", ["label:A", "label:B"]);
        expect(rpc.setMeta).not.toHaveBeenCalled();
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:B", "label:A"]);
    });

    it("writes no entry for a block that was put at the top level by hand and is dropped there again", async () => {
        const { placeBlockAt } = await fresh({}, [], { "label:Read": "" });
        await placeBlockAt("label:Read", null, null, ["label:Read", "label:SIEM"]);
        expect(rpc.setMeta).not.toHaveBeenCalled();
    });

    it("moves a block to the level of one of its ancestors, last among the order when nothing follows", async () => {
        const { placeBlockAt, parents, globalStore, blockOrderAtom } = await fresh({}, [], {
            "label:Pov": "label:Thesis",
            "label:Read": "label:Pov",
        });
        await placeBlockAt("label:Read", "label:Thesis", null, shown);
        expect(parents()).toEqual({ "label:Pov": "label:Thesis", "label:Read": "label:Thesis" });
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:Thesis", "label:Pov", "label:SIEM", "label:Read"]);
    });

    it("keeps the children of a block that moves: they stay its children", async () => {
        const { placeBlockAt, parents } = await fresh({}, [], {
            "label:Read": "label:Pov",
            "label:Pov": "label:Thesis",
        });
        await placeBlockAt("label:Pov", null, "label:SIEM", shown);
        expect(parents()).toEqual({ "label:Read": "label:Pov", "label:Pov": "" });
    });

    it("refuses a block into itself or into a block inside it: nothing is written, the order stays", async () => {
        const { placeBlockAt, globalStore, blockOrderAtom } = await fresh({}, [], {
            "label:Pov": "label:Thesis",
            "label:Read": "label:Pov",
        });
        globalStore.set(blockOrderAtom, ["label:Thesis"]);
        await placeBlockAt("label:Thesis", "label:Thesis", null, shown);
        await placeBlockAt("label:Thesis", "label:Read", "label:SIEM", shown);
        await placeBlockAt("label:Thesis", "label:Pov", null, shown);
        expect(rpc.setMeta).not.toHaveBeenCalled();
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:Thesis"]);
    });

    it("refuses a parent that is no work block, and Other or Boards inside a block", async () => {
        const { placeBlockAt, globalStore, blockOrderAtom } = await fresh();
        await placeBlockAt("label:A", "*other", null, ["label:A"]);
        await placeBlockAt("*other", "label:A", null, ["label:A", "*other"]);
        await placeBlockAt("*boards", "label:A", null, ["label:A", "*boards"]);
        expect(rpc.setMeta).not.toHaveBeenCalled();
        expect(globalStore.get(blockOrderAtom)).toEqual([]);
    });

    it("moves Other or Boards among the top-level blocks by the order alone, with no link written", async () => {
        const { placeBlockAt, globalStore, blockOrderAtom } = await fresh();
        await placeBlockAt("*other", null, "label:A", ["label:A", "*other"]);
        expect(rpc.setMeta).not.toHaveBeenCalled();
        expect(globalStore.get(blockOrderAtom)).toEqual(["*other", "label:A"]);
    });

    it("survives a write that fails: no throw, the order stays", async () => {
        const { placeBlockAt, parents, globalStore, blockOrderAtom } = await fresh({}, [], {
            "label:Read": "label:Pov",
        });
        globalStore.set(blockOrderAtom, ["label:Pov"]);
        rpc.setMeta.mockRejectedValueOnce(new Error("offline"));
        await expect(placeBlockAt("label:Read", null, null, shown)).resolves.toBeUndefined();
        expect(parents()).toEqual({ "label:Read": "label:Pov" });
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:Pov"]);
    });
});

describe("the links follow a rename and a merge", () => {
    it("a rename moves the entry of the block and repoints its children", async () => {
        const { renameBlockLabels, parents, places, globalStore, blockOrderAtom } = await fresh(
            { s1: hand("label:Old", 1), s2: hand("label:Child", 2), s3: hand("label:Top", 3) },
            [],
            { "label:Child": "label:Old", "label:Old": "label:Top" }
        );
        globalStore.set(blockOrderAtom, ["label:Top", "label:Old", "label:Child"]);
        await renameBlockLabels("label:Old", "label:New");
        expect(rpc.setMeta).toHaveBeenCalledTimes(1);
        expect(parents()).toEqual({ "label:Child": "label:New", "label:New": "label:Top" });
        expect(places().s1).toMatchObject({ block: "label:New", by: "hand" });
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:Top", "label:New", "label:Child"]);
    });

    it("a rename writes when only the links changed: a parent with no places of its own", async () => {
        const { renameBlockLabels, parents, made, places } = await fresh(
            { s1: hand("label:Child", 1) },
            ["label:Old", "label:Child"],
            { "label:Child": "label:Old" }
        );
        await renameBlockLabels("label:Old", "label:New");
        expect(rpc.setMeta).toHaveBeenCalledTimes(1);
        expect(parents()).toEqual({ "label:Child": "label:New" });
        // the made mark moves with the name, and the child's link keeps it
        expect(made()).toEqual(["label:New", "label:Child"]);
        expect(places()).toEqual({ s1: hand("label:Child", 1) });
    });

    it("a rename writes the order too when only the links changed", async () => {
        const { renameBlockLabels, globalStore, blockOrderAtom } = await fresh({}, [], { "label:Child": "label:Old" });
        globalStore.set(blockOrderAtom, ["label:Old", "label:Child"]);
        await renameBlockLabels("label:Old", "label:New");
        expect(globalStore.get(blockOrderAtom)).toEqual(["label:New", "label:Child"]);
    });

    it("a merge moves the children of the folded block into the target, and drops its own entry", async () => {
        const { mergeBlockLabels, parents, globalStore, blockOrderAtom } = await fresh(
            { s1: hand("label:From", 1), s2: hand("label:Into", 2), s3: hand("label:C1", 3), s4: hand("label:C2", 4) },
            [],
            { "label:C1": "label:From", "label:C2": "label:From", "label:From": "label:Top" }
        );
        globalStore.set(blockOrderAtom, ["label:Top", "label:From", "label:Into"]);
        await mergeBlockLabels("label:From", "label:Into");
        expect(rpc.setMeta).toHaveBeenCalledTimes(1);
        expect(parents()).toEqual({ "label:C1": "label:Into", "label:C2": "label:Into" });
    });

    it("a merge writes when only the links changed: a parent with no places of its own", async () => {
        const { mergeBlockLabels, parents } = await fresh({ s1: hand("label:Child", 1) }, ["label:From"], {
            "label:Child": "label:From",
        });
        await mergeBlockLabels("label:From", "label:Into");
        expect(rpc.setMeta).toHaveBeenCalledTimes(1);
        expect(parents()).toEqual({ "label:Child": "label:Into" });
        expect(lastWrittenMade()).toBeNull();
    });

    it("a merge into a block inside it leaves no cycle: the target takes the merged block's place", async () => {
        const { mergeBlockLabels, parents } = await fresh(
            { s1: hand("label:From", 1), s2: hand("label:Into", 2) },
            [],
            {
                "label:Into": "label:From",
                "label:From": "label:Top",
            }
        );
        await mergeBlockLabels("label:From", "label:Into");
        expect(parents()).toEqual({ "label:Into": "label:Top" });
    });

    it("writes nothing when neither the places nor the links change", async () => {
        const { renameBlockLabels, mergeBlockLabels } = await fresh({ s1: model("label:A", 1) }, [], {
            "label:Z": "label:A",
        });
        await renameBlockLabels("label:Nobody", "label:New");
        await mergeBlockLabels("label:Nobody", "label:Into");
        await renameBlockLabels("label:A", "label:A");
        expect(rpc.setMeta).not.toHaveBeenCalled();
    });
});

describe("syncBlockLinks", () => {
    const places = (): BlockPlaces => ({
        s1: hand("label:Pov", 1),
        s2: hand("label:Read", 2),
        s3: hand("label:Dead", 3),
    });

    it("drops the entry of a label no live agent is in, in one write that carries all three keys", async () => {
        const { syncBlockLinks, parents } = await fresh(places(), [], {
            "label:Read": "label:Pov",
            "label:Dead": "label:Pov",
        });
        await syncBlockLinks([{ sessionId: "s1" }, { sessionId: "s2" }]);
        expect(rpc.setMeta).toHaveBeenCalledTimes(1);
        expect(Object.keys(rpc.setMeta.mock.calls[0][1].meta).sort()).toEqual(BLOCK_META_KEYS);
        expect(parents()).toEqual({ "label:Read": "label:Pov" });
    });

    it("drops the made mark of a parent that only its dead child's link was keeping", async () => {
        const { syncBlockLinks, made, parents } = await fresh({}, ["label:Parent"], { "label:Ghost": "label:Parent" });
        await syncBlockLinks([]);
        expect(parents()).toEqual({});
        expect(made()).toEqual([]);
    });

    it("keeps a label's entry while a block below it has a live agent", async () => {
        const { syncBlockLinks } = await fresh(places(), [], {
            "label:Pov": "label:Dead",
            "label:Read": "label:Pov",
        });
        await syncBlockLinks([{ sessionId: "s2" }]);
        expect(rpc.setMeta).not.toHaveBeenCalled();
    });

    it("keeps an initiative's entry while none of its agents is live", async () => {
        const { syncBlockLinks, parents } = await fresh(places(), [], { "effort:e1": "label:Pov" });
        await syncBlockLinks([{ sessionId: "s1" }]);
        expect(rpc.setMeta).not.toHaveBeenCalled();
        expect(parents()).toEqual({ "effort:e1": "label:Pov" });
    });

    it("keeps every initiative's entry when no initiatives are given, whatever the roster", async () => {
        const { syncBlockLinks } = await fresh({}, [], { "effort:e1": "label:Pov", "effort:e2": "" });
        await syncBlockLinks([]);
        expect(rpc.setMeta).not.toHaveBeenCalled();
    });

    it("drops the entry of an initiative the given initiatives lack, and one whose parent is such an initiative", async () => {
        const { syncBlockLinks, parents } = await fresh(places(), [], {
            "effort:gone": "label:Pov",
            "effort:kept": "label:Pov",
            "label:Read": "effort:gone",
            "effort:kept2": "",
        });
        await syncBlockLinks([{ sessionId: "s1" }, { sessionId: "s2" }], new Set(["kept", "kept2"]));
        expect(parents()).toEqual({ "effort:kept": "label:Pov", "effort:kept2": "" });
        expect(Object.keys(rpc.setMeta.mock.calls[0][1].meta).sort()).toEqual(BLOCK_META_KEYS);
    });

    it("drops an entry that names itself, Other, Boards or no work block", async () => {
        const { syncBlockLinks, parents } = await fresh(places(), [], {
            "label:Pov": "label:Pov",
            "label:Read": "*other",
            "label:Dead": "*boards",
            "effort:e1": "stray",
        });
        await syncBlockLinks(
            [{ sessionId: "s1" }, { sessionId: "s2" }, { sessionId: "s3" }, { effortId: "e1" }],
            undefined
        );
        expect(parents()).toEqual({});
    });

    it("writes nothing when nothing changes", async () => {
        const { syncBlockLinks } = await fresh(places(), [], { "label:Read": "label:Pov", "effort:e1": "" });
        await syncBlockLinks([{ sessionId: "s1" }, { sessionId: "s2" }], new Set(["e1"]));
        await syncBlockLinks([{ sessionId: "s1" }, { sessionId: "s2" }], new Set(["e1"]));
        expect(rpc.setMeta).not.toHaveBeenCalled();
    });

    it("writes nothing when there are no links at all", async () => {
        const { syncBlockLinks } = await fresh(places());
        await syncBlockLinks([]);
        expect(rpc.setMeta).not.toHaveBeenCalled();
    });

    it("survives a write that fails: no throw, the link stays", async () => {
        const { syncBlockLinks, parents } = await fresh(places(), [], { "label:Dead": "label:Pov" });
        rpc.setMeta.mockRejectedValueOnce(new Error("offline"));
        await expect(syncBlockLinks([{ sessionId: "s1" }])).resolves.toBeUndefined();
        expect(parents()).toEqual({ "label:Dead": "label:Pov" });
    });
});

describe("a close and the links", () => {
    it("keeps a parent's places while a child lives, and drops the places of a block no one is in", async () => {
        const { dropEmptyBlocksAfterClose, places, parents, made } = await fresh(
            { p: hand("label:Parent", 1), c: hand("label:Child", 2), x: hand("label:Dead", 3) },
            ["label:Parent", "label:Child", "label:Dead"],
            { "label:Child": "label:Parent" }
        );
        // the parent's own agent closed; the child's is still open
        await dropEmptyBlocksAfterClose([{ sessionId: "c" }]);
        expect(lastWrittenPlaces()).toEqual({ p: hand("label:Parent", 1), c: hand("label:Child", 2) });
        expect(places()).toEqual({ p: hand("label:Parent", 1), c: hand("label:Child", 2) });
        expect(parents()).toEqual({ "label:Child": "label:Parent" });
        expect(made()).toEqual(["label:Parent", "label:Child"]);
    });

    it("prunes the entry of a child that died, in the same write as its places", async () => {
        const { dropEmptyBlocksAfterClose, places, parents, made } = await fresh(
            { p: hand("label:Parent", 1), c: hand("label:Child", 2) },
            ["label:Parent", "label:Child"],
            { "label:Child": "label:Parent" }
        );
        await dropEmptyBlocksAfterClose([{ sessionId: "p" }]);
        expect(rpc.setMeta).toHaveBeenCalledTimes(1);
        expect(Object.keys(rpc.setMeta.mock.calls[0][1].meta).sort()).toEqual(BLOCK_META_KEYS);
        expect(places()).toEqual({ p: hand("label:Parent", 1) });
        expect(parents()).toEqual({});
        expect(lastWrittenParents()).toBeNull();
        expect(made()).toEqual(["label:Parent"]);
    });

    it("prunes the entry of a child that died even when no place changes", async () => {
        // the child has no places at all (a hand-nested label whose agents were never filed): only its link is left
        const { dropEmptyBlocksAfterClose, parents } = await fresh({}, [], { "label:Ghost": "label:Parent" });
        await dropEmptyBlocksAfterClose([{ sessionId: "p" }]);
        expect(parents()).toEqual({});
    });

    it("an initiative child keeps its label parent's places, and keeps its own entry after its agent closed", async () => {
        const { dropEmptyBlocksAfterClose, places, parents } = await fresh(
            { p: hand("label:Parent", 1), gone: hand("label:Dead", 2) },
            [],
            { "effort:e1": "label:Parent" }
        );
        await dropEmptyBlocksAfterClose([{ effortId: "e1" }]);
        expect(places()).toEqual({ p: hand("label:Parent", 1) });
        expect(parents()).toEqual({ "effort:e1": "label:Parent" });
        // the initiative's agent closes: its link stays for when its agents reopen
        rpc.setMeta.mockClear();
        await dropEmptyBlocksAfterClose([{ sessionId: "p" }]);
        expect(rpc.setMeta).not.toHaveBeenCalled();
        expect(parents()).toEqual({ "effort:e1": "label:Parent" });
    });

    it("writes nothing when every block still holds a live agent, links included", async () => {
        const { dropEmptyBlocksAfterClose } = await fresh(
            { p: hand("label:Parent", 1), c: hand("label:Child", 2) },
            [],
            { "label:Child": "label:Parent" }
        );
        await dropEmptyBlocksAfterClose([{ sessionId: "p" }, { sessionId: "c" }]);
        expect(rpc.setMeta).not.toHaveBeenCalled();
    });
});

// every write of the blocks, whoever made it, carries the three keys in one SetMetaCommand
describe("one write carries places, made list and links", () => {
    it("every path of the store writes all three keys in one call, and the links it did not touch are passed along", async () => {
        const links = { "label:Read": "label:Pov" };
        const stored = (): [BlockPlaces, string[]] => [
            { s1: hand("label:Pov", 1), s2: hand("label:Read", 2), s3: model("label:Free", 3) },
            ["label:Read"],
        ];
        const paths: [string, (m: Awaited<ReturnType<typeof fresh>>) => Promise<void> | void][] = [
            ["moveToBlock", (m) => m.moveToBlock("s3", "label:Pov")],
            ["moveToNewBlock", (m) => m.moveToNewBlock("s3", "Mine", { from: "label:Free", shown: ["label:Free"] })],
            ["renameBlockLabels", (m) => m.renameBlockLabels("label:Free", "label:Freed")],
            ["mergeBlockLabels", (m) => m.mergeBlockLabels("label:Free", "label:Pov")],
            [
                "dropEmptyBlocksAfterClose",
                (m) => m.dropEmptyBlocksAfterClose([{ sessionId: "s1" }, { sessionId: "s2" }]),
            ],
        ];
        for (const [name, run] of paths) {
            rpc.setMeta.mockClear();
            const [places, made] = stored();
            const m = await fresh(places, made, links);
            await run(m);
            expect(rpc.setMeta, name).toHaveBeenCalledTimes(1);
            expect(Object.keys(rpc.setMeta.mock.calls[0][1].meta).sort(), name).toEqual(BLOCK_META_KEYS);
            expect(m.parents(), name).toEqual(links);
        }
    });

    it("a model turn writes the places and passes the links and the made list along", async () => {
        rpc.agentGroup.mockResolvedValue({ labels: { s2: "Docs" } });
        const { runGroupingTurn, parents } = await fresh({ s1: hand("label:Read", 1) }, ["label:Read"], {
            "label:Read": "label:Pov",
        });
        runGroupingTurn([sess("s2")], []);
        await vi.advanceTimersByTimeAsync(WINDOW);
        expect(Object.keys(rpc.setMeta.mock.calls[0][1].meta).sort()).toEqual(BLOCK_META_KEYS);
        expect(parents()).toEqual({ "label:Read": "label:Pov" });
        expect(lastWrittenMade()).toEqual(["label:Read"]);
    });

    it("the made list is kept through the links: a made parent with no place stays while a child names it", async () => {
        const { moveToBlock, made } = await fresh(
            { s1: hand("label:Child", 1), s2: model("label:A", 2) },
            ["label:Parent"],
            { "label:Child": "label:Parent" }
        );
        await moveToBlock("s2", "label:B");
        expect(made()).toEqual(["label:Parent"]);
    });

    it("the made list drops a parent once no link names it and no place is behind it", async () => {
        const { moveToBlock, made } = await fresh({ s2: model("label:A", 2) }, ["label:Parent"]);
        await moveToBlock("s2", "label:B");
        expect(made()).toEqual([]);
    });

    it("writes null for the links when none are left, and the map when some are", async () => {
        const { moveBlockInto, syncBlockLinks } = await fresh({ s1: hand("label:Pov", 1) });
        await moveBlockInto("effort:e1", "label:Pov");
        expect(lastWrittenParents()).toEqual({ "effort:e1": "label:Pov" });
        // the initiative the Brief lacks: its entry goes, and the key is cleared
        await syncBlockLinks([{ sessionId: "s1" }], new Set());
        expect(lastWrittenParents()).toBeNull();
    });
});
