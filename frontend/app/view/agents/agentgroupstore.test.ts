// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The grouping store (agentgroupstore.ts) against a fake RPC: the debounced batch, what it asks and what it sends, what
// it writes back, and the hand moves. The module keeps its pending batch in module state, so each case imports a fresh
// copy; the fake SetMeta applies the write to the workspace atom the way the object store's update would.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cutBlocks, knownLabels, type BlockItem, type BlockPlace, type BlockPlaces } from "./agentblocks";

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

async function fresh(places: BlockPlaces = {}) {
    vi.resetModules();
    const { globalStore } = await import("@/app/store/jotaiStore");
    const { atoms } = await import("@/app/store/global-atoms");
    const { blockOrderAtom } = await import("./treeviewstore");
    const mod = await import("./agentgroupstore");
    const meta: Record<string, unknown> = Object.keys(places).length > 0 ? { "session:groups": places } : {};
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
