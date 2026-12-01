// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The saved grid through a real (stubbed) localStorage. A second file because the atom reads storage once, when
// the module creates it (getOnInit), so each case stores first and imports a fresh copy of the module, as
// railstore.test.ts does; gridstore.test.ts runs without localStorage.

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const lsMock = vi.hoisted(() => {
    const store = new Map<string, string>();
    const mock = {
        store,
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
    };
    (globalThis as any).localStorage = mock;
    (globalThis as any).window = { localStorage: mock };
    return mock;
});

const KEY = "agent.grids";

// the atom reads storage once, when the module creates it (getOnInit), so each case imports a fresh copy of the
// module; the first fresh import pays the cold transform of the graph `./agentcenter` reaches, which on a loaded
// machine outlasts a case's timeout. The hook's own timeout covers that transform; vite-node keeps it across
// vi.resetModules(), so every case after this one only re-evaluates the module.
beforeAll(async () => {
    await import("./gridstore");
    lsMock.clear();
}, 120000);

async function freshStore() {
    vi.resetModules();
    const { createStore } = await import("jotai");
    const { agentGridAtom } = await import("./gridstore");
    return { store: createStore(), agentGridAtom };
}

async function gridAtStartup(stored?: string) {
    lsMock.clear();
    if (stored != null) {
        lsMock.store.set(KEY, stored);
    }
    const { store, agentGridAtom } = await freshStore();
    return store.get(agentGridAtom);
}

describe("agentGridAtom storage", () => {
    beforeEach(() => lsMock.clear());

    it("starts empty for a profile that never stored a grid", async () => {
        expect(await gridAtStartup()).toEqual({ ids: [], focused: null });
    });
    it("reads back the shown project's stored grid on the first read", async () => {
        const stored = '{"project":"x","grids":{"x":{"ids":["a","b"],"focused":"b"},"y":{"ids":["c"],"focused":"c"}}}';
        expect(await gridAtStartup(stored)).toEqual({ ids: ["a", "b"], focused: "b" });
    });
    it("repairs a stored grid whose focus names a cell it does not have", async () => {
        const stored = '{"project":"x","grids":{"x":{"ids":["a","b"],"focused":"zz"}}}';
        expect(await gridAtStartup(stored)).toEqual({ ids: ["a", "b"], focused: "a" });
    });
    it("does not read the single grid stored before grids followed projects", async () => {
        lsMock.clear();
        lsMock.store.set("agent.grid", '{"ids":["a","b"],"focused":"b"}');
        const { store, agentGridAtom } = await freshStore();
        expect(store.get(agentGridAtom)).toEqual({ ids: [], focused: null });
    });
    it("reads text that is not JSON as an empty grid", async () => {
        expect(await gridAtStartup("{not json")).toEqual({ ids: [], focused: null });
    });
    it("reads JSON that is not a grid as an empty grid", async () => {
        expect(await gridAtStartup("5")).toEqual({ ids: [], focused: null });
    });
    it("stores the grids as JSON under agent.grids, and a restart reads them back", async () => {
        lsMock.clear();
        const { store, agentGridAtom } = await freshStore();
        store.set(agentGridAtom, { ids: ["a", "b"], focused: "a" });
        const saved = lsMock.store.get(KEY);
        expect(JSON.parse(saved!)).toEqual({ project: "~home", grids: { "~home": { ids: ["a", "b"], focused: "a" } } });
        expect(await gridAtStartup(saved)).toEqual({ ids: ["a", "b"], focused: "a" });
    });
});

// A board is no cell of a grid any more: a split saved with one opens as the board alone, its other cells the board's
// bubbles. The migration runs when gridstore.ts loads, on the app's one store, so each case imports a fresh graph with its
// own globalStore and reads through that.
const BUBBLES_KEY = "board.bubbles";

async function startupWith(stored: string, bubbles?: string) {
    lsMock.clear();
    lsMock.store.set(KEY, stored);
    if (bubbles != null) {
        lsMock.store.set(BUBBLES_KEY, bubbles);
    }
    vi.resetModules();
    const { globalStore } = await import("@/app/store/jotaiStore");
    const { projectGridsAtom } = await import("./gridstore");
    const { boardBubblesAtom } = await import("../boards/boardbubblesstore");
    return { grids: globalStore.get(projectGridsAtom), bubbles: globalStore.get(boardBubblesAtom) };
}

describe("a saved split with a board cell", () => {
    beforeEach(() => lsMock.clear());

    it("opens as its focused tab alone, the other cells the board's bubbles in grid order", async () => {
        const stored = '{"project":"p","grids":{"p":{"ids":["a","board:p/x","c"],"focused":"c"}}}';
        const { grids, bubbles } = await startupWith(stored);
        expect(grids).toEqual({ project: "p", grids: { p: { ids: ["c"], focused: "c" } } });
        expect(bubbles).toEqual({ "p/x": ["a", "c"] });
    });

    it("writes both back, so the next launch has nothing left to migrate", async () => {
        const stored = '{"project":"p","grids":{"p":{"ids":["a","board:p/x"],"focused":"a"}}}';
        await startupWith(stored);
        expect(JSON.parse(lsMock.store.get(KEY)!)).toEqual({
            project: "p",
            grids: { p: { ids: ["a"], focused: "a" } },
        });
        expect(JSON.parse(lsMock.store.get(BUBBLES_KEY)!)).toEqual({ "p/x": ["a"] });
    });

    it("adds to the bubbles the board already had", async () => {
        const stored = '{"project":"p","grids":{"p":{"ids":["a","board:p/x"],"focused":"a"}}}';
        const { bubbles } = await startupWith(stored, '{"p/x":["old"],"p/y":["z"]}');
        expect(bubbles).toEqual({ "p/x": ["old", "a"], "p/y": ["z"] });
    });

    it("leaves a grid with no board cell, and the stored bubbles, as they were and writes nothing", async () => {
        const stored = '{"project":"p","grids":{"p":{"ids":["a","b"],"focused":"b"}}}';
        const { grids, bubbles } = await startupWith(stored, '{"p/y":["z"]}');
        expect(grids).toEqual({ project: "p", grids: { p: { ids: ["a", "b"], focused: "b" } } });
        expect(bubbles).toEqual({ "p/y": ["z"] });
        expect(lsMock.store.get(KEY)).toBe(stored);
        expect(lsMock.store.get(BUBBLES_KEY)).toBe('{"p/y":["z"]}');
    });
});
