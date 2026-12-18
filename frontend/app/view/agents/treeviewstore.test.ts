// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The rail's layout prefs (treeviewstore.ts): the mode defaults to By work for a profile that never stored one, keeps a
// stored "flat" (No grouping) or "project" (By project) as it is, and never writes the key just by being read.

import { beforeEach, describe, expect, it, vi } from "vitest";
// the module's first load (81 modules: 1.7 s cold, 40 ms warm) runs while vitest collects the file, which nothing
// times, so each case's fresh() copy re-runs modules the server has already transformed: the first case no longer pays
// the cold transform under its 20 s timeout in a loaded Verify
import "./treeviewstore";

const lsMock = vi.hoisted(() => {
    const store = new Map<string, string>();
    const writes: string[] = [];
    const mock = {
        store,
        writes,
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => {
            writes.push(k);
            store.set(k, v);
        },
        removeItem: (k: string) => void store.delete(k),
        clear: () => {
            store.clear();
            writes.length = 0;
        },
    };
    (globalThis as any).localStorage = mock;
    (globalThis as any).window = { localStorage: mock };
    return mock;
});

const MODE_KEY = "agent.tree.mode";
const BLOCK_ORDER_KEY = "agent.tree.blockorder";

// the atoms read storage once, when the module creates them (getOnInit), so each case stores first and imports a fresh
// copy of the module
async function fresh() {
    vi.resetModules();
    const { createStore } = await import("jotai");
    const mod = await import("./treeviewstore");
    return { store: createStore(), ...mod };
}

async function modeAtStartup(stored?: string) {
    lsMock.clear();
    if (stored != null) {
        lsMock.store.set(MODE_KEY, stored);
    }
    const { store, treeModeAtom } = await fresh();
    return store.get(treeModeAtom);
}

describe("treeModeAtom", () => {
    beforeEach(() => lsMock.clear());

    it("opens on By work for a profile that never stored a mode", async () => {
        expect(await modeAtStartup()).toBe("work");
    });
    it('keeps a stored "flat" as No grouping', async () => {
        expect(await modeAtStartup(JSON.stringify("flat"))).toBe("flat");
    });
    it("keeps a stored By project as By project", async () => {
        expect(await modeAtStartup(JSON.stringify("project"))).toBe("project");
    });
    it("keeps a stored By work as By work", async () => {
        expect(await modeAtStartup(JSON.stringify("work"))).toBe("work");
    });
    it("reads an unknown string as By work", async () => {
        expect(await modeAtStartup(JSON.stringify("tree"))).toBe("work");
    });
    it("reads a stored value that is not a string, or not JSON, as By work", async () => {
        expect(await modeAtStartup("5")).toBe("work");
        expect(await modeAtStartup("{not json")).toBe("work");
    });

    it("never writes the key when it is read, so an untouched profile stays untouched", async () => {
        lsMock.clear();
        const { store, treeModeAtom } = await fresh();
        expect(store.get(treeModeAtom)).toBe("work");
        const unsub = store.sub(treeModeAtom, () => {});
        expect(store.get(treeModeAtom)).toBe("work");
        unsub();
        expect(lsMock.writes).toEqual([]);
        expect(lsMock.store.has(MODE_KEY)).toBe(false);
    });

    it("keeps a mode the person chose, No grouping included, over the new default", async () => {
        lsMock.clear();
        const first = await fresh();
        first.store.set(first.treeModeAtom, "flat");
        expect(lsMock.store.get(MODE_KEY)).toBe(JSON.stringify("flat"));
        // a restart: the stored word wins over the fallback
        const second = await fresh();
        expect(second.store.get(second.treeModeAtom)).toBe("flat");
    });
});

describe("blockOrderAtom", () => {
    beforeEach(() => lsMock.clear());

    it("is empty for a profile that never ordered a block", async () => {
        lsMock.clear();
        const { store, blockOrderAtom } = await fresh();
        expect(store.get(blockOrderAtom)).toEqual([]);
        expect(lsMock.writes).toEqual([]);
    });
    it("reads back the block keys in the order the person set", async () => {
        lsMock.store.set(BLOCK_ORDER_KEY, JSON.stringify(["effort:e1", "label:Luận văn", "*other"]));
        const { store, blockOrderAtom } = await fresh();
        expect(store.get(blockOrderAtom)).toEqual(["effort:e1", "label:Luận văn", "*other"]);
    });
    it("writes under agent.tree.blockorder, beside agent.tree.order", async () => {
        const { store, blockOrderAtom } = await fresh();
        store.set(blockOrderAtom, ["label:a", "label:b"]);
        expect(lsMock.store.get(BLOCK_ORDER_KEY)).toBe(JSON.stringify(["label:a", "label:b"]));
    });
});
