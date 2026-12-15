// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { atom, createStore, type PrimitiveAtom } from "jotai";
import { describe, expect, it, vi } from "vitest";
import type { AgentVM } from "./agentsviewmodel";
import { attentionAtom } from "./attentionstore";
import { devRosterReadyAtom } from "./devmock";
import { rosterSeededAtom } from "./liveagents";
import { diffEvents, snapshotOf } from "./notifyevents";
import { isRunWait, outwardSnapshot, runWaitAtomsFor, WAIT_HOLD_MS, waitOwner } from "./runwaits";
import { backgroundTasksByIdAtom } from "./subagentsstore";
import type { BackgroundTask } from "./transcriptprojection";

// the poll reads the server through the app's rpc client, which has no server here
vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: {} }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
// the roster's seed latch, its ready gate (seeded, and in a dev build the fixture fetch settled) and the transcript
// tails are the app's own stores: the rule under test takes their values
vi.mock("./liveagents", async () => {
    const { atom: make } = await import("jotai");
    return { rosterSeededAtom: make(false) };
});
vi.mock("./devmock", async () => {
    const { atom: make } = await import("jotai");
    return { devRosterReadyAtom: make(false) };
});
vi.mock("./subagentsstore", async () => {
    const { atom: make } = await import("jotai");
    return { backgroundTasksByIdAtom: make({}) };
});

const MIN = 60_000;
const T0 = 1_000_000;

const gate = (over: Partial<AttentionItem> = {}): AttentionItem =>
    ({
        kind: "dag-gate",
        key: "gate:r1",
        runid: "r1",
        origintabid: "o1",
        source: "a run",
        text: "review the plan",
        action: "Review",
        phaseidx: 0,
        waitingsince: 0,
        ...over,
    }) as AttentionItem;

const origin = (over: Partial<AgentVM> = {}): AgentVM =>
    ({ id: "o1", name: "scribe", task: "", state: "working", ...over }) as AgentVM;

const monitor: BackgroundTask = {
    toolUseId: "m1",
    label: "tail",
    command: "tail -f a.log",
    status: "running",
    monitor: true,
};

const YOU = { kind: "you" };

describe("isRunWait", () => {
    it("is an item with a run that is not an ask", () => {
        expect(isRunWait(gate())).toBe(true);
        expect(isRunWait(gate({ kind: "escalation" }))).toBe(true);
    });

    it("an ask is the asking agent's own, and an item with no run is not a run's", () => {
        expect(isRunWait(gate({ kind: "ask" }))).toBe(false);
        expect(isRunWait(gate({ runid: undefined }))).toBe(false);
        expect(isRunWait(gate({ runid: "" }))).toBe(false);
    });
});

describe("waitOwner", () => {
    it("is yours when the run has no origin", () => {
        expect(waitOwner(gate({ origintabid: undefined }), undefined, null, T0, false, T0)).toEqual(YOU);
        expect(waitOwner(gate({ origintabid: "" }), undefined, null, T0, false, T0)).toEqual(YOU);
    });

    it("is yours when the origin is not in the roster", () => {
        expect(waitOwner(gate(), undefined, null, T0, false, T0)).toEqual(YOU);
    });

    it("is yours when the origin is asleep, even with background work it started", () => {
        const asleep = origin({ state: "idle", sleeping: { since: T0, freedBytes: 1 } });
        expect(waitOwner(gate(), asleep, null, T0, false, T0)).toEqual(YOU);
        expect(waitOwner(gate(), asleep, "waiting", T0, false, T0)).toEqual(YOU);
    });

    it("is yours when the origin is asking", () => {
        expect(waitOwner(gate(), origin({ state: "asking" }), null, T0, false, T0)).toEqual(YOU);
    });

    it("is yours when the origin is idle with no background work", () => {
        expect(waitOwner(gate(), origin({ state: "idle" }), null, T0, false, T0)).toEqual(YOU);
    });

    it("is held while the origin works, with no timer, however long it takes", () => {
        const held = { kind: "origin", tabId: "o1", name: "scribe" };
        expect(waitOwner(gate(), origin(), null, T0, false, T0)).toStrictEqual(held);
        expect(waitOwner(gate(), origin(), null, T0, false, T0 + 30 * MIN)).toStrictEqual(held);
        // background work does not matter while the turn itself runs
        expect(waitOwner(gate(), origin(), "waiting", T0, false, T0 + 30 * MIN)).toStrictEqual(held);
    });

    it("is held for five minutes from first sight while an idle origin watches a Monitor, then yours", () => {
        const idle = origin({ state: "idle" });
        expect(waitOwner(gate(), idle, "waiting", T0, false, T0)).toEqual({
            kind: "origin",
            tabId: "o1",
            name: "scribe",
            untilMs: T0 + 5 * MIN,
        });
        expect(waitOwner(gate(), idle, "waiting", T0, false, T0 + 4 * MIN)).toEqual({
            kind: "origin",
            tabId: "o1",
            name: "scribe",
            untilMs: T0 + 5 * MIN,
        });
        expect(waitOwner(gate(), idle, "waiting", T0, false, T0 + 5 * MIN)).toEqual(YOU);
        expect(waitOwner(gate(), idle, "waiting", T0, false, T0 + 9 * MIN)).toEqual(YOU);
        expect(WAIT_HOLD_MS).toBe(5 * MIN);
    });

    it("an idle origin whose background work is a command at work is held the same way", () => {
        const held = waitOwner(gate(), origin({ state: "idle" }), "working", T0, false, T0 + MIN);
        expect(held).toMatchObject({ kind: "origin", untilMs: T0 + 5 * MIN });
    });

    it("once yours it stays yours when the origin starts working again", () => {
        expect(waitOwner(gate(), origin(), null, T0, true, T0)).toEqual(YOU);
        expect(waitOwner(gate(), origin({ state: "idle" }), "waiting", T0, true, T0)).toEqual(YOU);
    });
});

// a store with the model's two atoms and the app's own attention, roster-seed, roster-ready and background-task atoms.
// `seed` is a ready roster (seeded, and the fixture fetch settled); `seedLive` only the seed, as a dev build with a
// fixture has between the live roster's first read and the fixture landing
function harness(agents: AgentVM[] = []) {
    const agentsAtom = atom(agents) as PrimitiveAtom<AgentVM[]>;
    const structuralNowAtom = atom(T0) as PrimitiveAtom<number>;
    const model = { agentsAtom, structuralNowAtom } as unknown as Parameters<typeof runWaitAtomsFor>[0];
    const store = createStore();
    const waits = runWaitAtomsFor(model);
    return {
        store,
        model,
        waits,
        agents: (list: AgentVM[]) => store.set(agentsAtom, list),
        attention: (list: AttentionItem[]) => store.set(attentionAtom, list),
        seed: (seeded = true) => {
            store.set(rosterSeededAtom, seeded);
            store.set(devRosterReadyAtom as PrimitiveAtom<boolean>, seeded);
        },
        seedLive: () => store.set(rosterSeededAtom, true),
        tasks: (byId: Record<string, BackgroundTask[]>) => store.set(backgroundTasksByIdAtom, byId),
        now: (ms: number) => store.set(structuralNowAtom, ms),
        owners: () => store.get(waits.owners),
        outward: () => store.get(waits.outward),
    };
}

describe("runWaitAtomsFor", () => {
    it("gives one instance per model", () => {
        const h = harness();
        expect(runWaitAtomsFor(h.model)).toBe(h.waits);
        expect(harness().waits).not.toBe(h.waits);
    });

    it("holds a wait that names an origin until the roster is seeded: no owner, not out, not yours for good", () => {
        const h = harness();
        h.attention([gate({ key: "named" }), gate({ key: "loose", origintabid: undefined })]);
        // the roster has not been read: every origin would read as gone
        expect(h.owners().has("named")).toBe(false);
        expect(h.outward().map((i) => i.key)).toEqual(["loose"]);
        // the roster lands with the origin at work: the wait is held, not the person's
        h.agents([origin()]);
        h.seed();
        expect(h.owners().get("named")).toEqual({ kind: "origin", tabId: "o1", name: "scribe" });
        expect(h.outward().map((i) => i.key)).toEqual(["loose"]);
    });

    it("holds a wait that names an origin while the live roster has seeded but the dev fixture has not landed", () => {
        const h = harness();
        h.attention([gate({ key: "named" })]);
        // a dev build with a fixture: the live roster seeds first, without the fixture's agents
        h.seedLive();
        expect(h.owners().has("named")).toBe(false);
        expect(h.outward()).toEqual([]);
        // the fixture lands with the origin at work: the wait is held, not yours for good
        h.agents([origin()]);
        h.seed();
        expect(h.owners().get("named")).toEqual({ kind: "origin", tabId: "o1", name: "scribe" });
        expect(h.outward()).toEqual([]);
    });

    it("a wait with no origin is yours before the seed too", () => {
        const h = harness();
        h.attention([gate({ origintabid: undefined })]);
        expect(h.owners().get("gate:r1")).toEqual(YOU);
        expect(h.outward()).toHaveLength(1);
    });

    it("names the owner of every run wait once seeded and leaves other items out of owners", () => {
        const h = harness([origin()]);
        h.seed();
        const ask = gate({ kind: "ask", key: "ask:1" });
        const chunk = gate({ kind: "chunk-due", key: "due:1", runid: undefined });
        h.attention([gate(), ask, chunk]);
        expect([...h.owners().keys()]).toEqual(["gate:r1"]);
        // an ask and an item with no run are never held
        expect(h.outward().map((i) => i.key)).toEqual(["ask:1", "due:1"]);
    });

    it("an origin that ends its turn with the wait open makes it yours", () => {
        const h = harness([origin()]);
        h.seed();
        h.attention([gate()]);
        expect(h.outward()).toEqual([]);
        h.agents([origin({ state: "idle" })]);
        expect(h.owners().get("gate:r1")).toEqual(YOU);
        expect(h.outward().map((i) => i.key)).toEqual(["gate:r1"]);
    });

    it("an idle origin with a Monitor holds it four minutes and gives it up at five, on the structural clock", () => {
        const h = harness([origin({ state: "idle" })]);
        h.seed();
        h.tasks({ o1: [monitor] });
        h.attention([gate()]);
        expect(h.owners().get("gate:r1")).toEqual({
            kind: "origin",
            tabId: "o1",
            name: "scribe",
            untilMs: T0 + 5 * MIN,
        });
        h.now(T0 + 4 * MIN);
        expect(h.owners().get("gate:r1")).toMatchObject({ kind: "origin", untilMs: T0 + 5 * MIN });
        expect(h.outward()).toEqual([]);
        h.now(T0 + 5 * MIN);
        expect(h.owners().get("gate:r1")).toEqual(YOU);
        expect(h.outward().map((i) => i.key)).toEqual(["gate:r1"]);
    });

    it("an origin that works while a Monitor still runs holds the wait with no timer", () => {
        const h = harness([origin()]);
        h.seed();
        h.tasks({ o1: [monitor] });
        h.attention([gate()]);
        h.now(T0 + 20 * MIN);
        expect(h.owners().get("gate:r1")).toStrictEqual({ kind: "origin", tabId: "o1", name: "scribe" });
    });

    it("once yours it stays yours when the origin starts working again, until the key leaves the list", () => {
        const h = harness([origin({ state: "idle" })]);
        h.seed();
        h.attention([gate()]);
        expect(h.owners().get("gate:r1")).toEqual(YOU);
        h.agents([origin()]);
        expect(h.owners().get("gate:r1")).toEqual(YOU);
        expect(h.outward()).toHaveLength(1);
        // answered: it leaves the list. The same key raised again is a new wait, held while the origin works
        h.attention([]);
        expect(h.owners().size).toBe(0);
        h.attention([gate()]);
        expect(h.owners().get("gate:r1")).toMatchObject({ kind: "origin" });
        expect(h.outward()).toEqual([]);
    });

    it("measures the five minutes from the first time the key was seen, not from each look", () => {
        const h = harness([origin()]);
        h.seed();
        h.tasks({ o1: [monitor] });
        h.attention([gate()]);
        // seen while the poll's subscribers read it, as the app does
        expect(h.owners().get("gate:r1")).toMatchObject({ kind: "origin" });
        h.now(T0 + 3 * MIN);
        expect(h.owners().get("gate:r1")).toMatchObject({ kind: "origin" });
        h.agents([origin({ state: "idle" })]);
        h.now(T0 + 4 * MIN);
        expect(h.owners().get("gate:r1")).toMatchObject({ kind: "origin", untilMs: T0 + 5 * MIN });
    });

    it("outward drops exactly the held keys and keeps its array while its content is unchanged", () => {
        const h = harness([origin()]);
        h.seed();
        const kept = gate({ key: "loose", origintabid: undefined });
        h.attention([gate(), kept]);
        const first = h.outward();
        expect(first.map((i) => i.key)).toEqual(["loose"]);
        // a tick of the clock, a new roster array of the same agents and an equal list from the next poll move nothing
        h.now(T0 + 15_000);
        h.agents([origin()]);
        h.attention([gate(), { ...kept }]);
        expect(h.outward()).toBe(first);
        // a held wait that arrives does not change what goes outward either
        h.attention([gate(), { ...kept }, gate({ key: "gate:r2", runid: "r2" })]);
        expect(h.outward()).toBe(first);
        // one that is yours does
        h.attention([gate(), { ...kept }, gate({ key: "gate:r3", runid: "r3", origintabid: undefined })]);
        expect(h.outward().map((i) => i.key)).toEqual(["loose", "gate:r3"]);
    });

    it("keeps the owners' map while its content is unchanged", () => {
        const h = harness([origin()]);
        h.seed();
        h.attention([gate()]);
        const first = h.owners();
        h.now(T0 + 15_000);
        h.attention([gate()]);
        expect(h.owners()).toBe(first);
    });
});

describe("notifying across the seed", () => {
    // NotifySync snapshots the outward list and the roster; a list that already held waits at launch is a baseline
    it("raises no event for a wait that was already there when the poll lands before the seed", () => {
        const h = harness();
        const waiting = [gate({ key: "loose", origintabid: undefined }), gate({ key: "gone", origintabid: "closed" })];
        h.attention(waiting);
        const before = outwardSnapshot([], h.outward(), true, false);
        h.agents([origin()]);
        h.seed();
        const after = outwardSnapshot([origin()], h.outward(), true, true);
        // "gone" reads as the person's only once the roster is known: it was there already
        expect(h.outward().map((i) => i.key)).toEqual(["loose", "gone"]);
        expect(diffEvents(null, before)).toEqual([]);
        expect(diffEvents(before, after)).toEqual([]);
        // a wait that arrives after the seed is news
        h.attention([...waiting, gate({ key: "fresh", runid: "r9", origintabid: undefined })]);
        const later = outwardSnapshot([origin()], h.outward(), true, true);
        expect(diffEvents(after, later).map((e) => e.target)).toEqual([{ kind: "attention", key: "fresh" }]);
    });

    it("raises no event when the seed lands before the poll either", () => {
        const h = harness([origin()]);
        h.seed();
        const before = outwardSnapshot([origin()], h.outward(), false, true);
        h.attention([gate({ key: "gone", origintabid: "closed" })]);
        const after = outwardSnapshot([origin()], h.outward(), true, true);
        expect(diffEvents(before, after)).toEqual([]);
    });

    it("a held wait that becomes yours after launch is news", () => {
        const h = harness([origin()]);
        h.seed();
        h.attention([gate()]);
        const held = outwardSnapshot([origin()], h.outward(), true, true);
        h.agents([origin({ state: "idle" })]);
        const yours = outwardSnapshot([origin({ state: "idle" })], h.outward(), true, true);
        // the origin's own finished turn is its own event
        const news = diffEvents(held, yours).filter((e) => e.kind === "attention");
        expect(news.map((e) => e.target)).toEqual([{ kind: "attention", key: "gate:r1" }]);
    });

    it("would raise one at every launch if the seed did not count (the baseline this guards)", () => {
        const h = harness();
        h.attention([gate({ key: "gone", origintabid: "closed" })]);
        const before = snapshotOf([], h.outward(), true);
        h.agents([]);
        h.seed();
        const after = snapshotOf([], h.outward(), true);
        expect(diffEvents(before, after)).toHaveLength(1);
    });
});
