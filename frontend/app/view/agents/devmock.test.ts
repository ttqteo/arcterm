// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { PrimitiveAtom } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// devmock.ts keeps a latch ("the fixture fetch settled") that never goes back, so each test loads a fresh copy of it, with
// the plain atoms below in place of liveagents.ts's (whose real import graph is heavy) and a spy for the one call it makes
// into agentcontrollerstore.ts.
const mocks = vi.hoisted(() => ({ setFixtureRoster: vi.fn() }));

vi.mock("./liveagents", async () => {
    const { atom } = await import("jotai");
    return { rosterSeededAtom: atom(false), liveAgentsAtom: atom<unknown[]>([]) };
});
vi.mock("./agentcontrollerstore", () => ({ setFixtureRoster: mocks.setFixtureRoster }));

async function boot() {
    vi.resetModules();
    const { globalStore } = await import("@/app/store/jotaiStore");
    const devmock = await import("./devmock");
    const live = await import("./liveagents");
    return {
        ...devmock,
        ready: () => globalStore.get(devmock.devRosterReadyAtom),
        roster: () => globalStore.get(devmock.devRosterAtom),
        seed: (on: boolean) => globalStore.set(live.rosterSeededAtom as PrimitiveAtom<boolean>, on),
        setLive: (rows: unknown[]) => globalStore.set(live.liveAgentsAtom as unknown as PrimitiveAtom<unknown[]>, rows),
    };
}

const answer = (init: { ok: boolean; json: () => Promise<unknown> }) => vi.fn().mockResolvedValue(init);
const FIXTURE = [{ id: "fx-1" }, { id: "fx-2" }];

beforeEach(() => {
    mocks.setFixtureRoster.mockReset();
});
afterEach(() => {
    vi.unstubAllGlobals();
});

describe("devRosterReadyAtom", () => {
    it("stays false while the roster has seeded but the fixture fetch is pending", async () => {
        let finish: (res: unknown) => void = () => {};
        vi.stubGlobal(
            "fetch",
            vi.fn(() => new Promise((resolve) => (finish = resolve)))
        );
        const m = await boot();
        m.seed(true);

        const loading = m.loadDevMockRoster();
        expect(m.ready()).toBe(false);

        finish({ ok: false });
        await loading;
        expect(m.ready()).toBe(true);
    });

    it("turns true once a fixture loads, and the roster the page keeps is then the fixture", async () => {
        vi.stubGlobal("fetch", answer({ ok: true, json: async () => FIXTURE }));
        const m = await boot();
        m.seed(true);
        m.setLive([{ id: "live-1" }]);

        await m.loadDevMockRoster();

        expect(m.ready()).toBe(true);
        expect(m.roster()).toBe(FIXTURE);
        expect(mocks.setFixtureRoster).toHaveBeenCalledWith(true);
    });

    it("turns true after a 404, with no fixture served and the live roster kept", async () => {
        vi.stubGlobal("fetch", answer({ ok: false, json: async () => FIXTURE }));
        const m = await boot();
        m.seed(true);
        const live = [{ id: "live-1" }];
        m.setLive(live);

        await m.loadDevMockRoster();

        expect(m.ready()).toBe(true);
        expect(m.roster()).toBe(live);
        expect(mocks.setFixtureRoster).not.toHaveBeenCalled();
    });

    it("turns true after a body that is not JSON (the dev server's index.html)", async () => {
        vi.stubGlobal(
            "fetch",
            answer({
                ok: true,
                json: async () => {
                    throw new SyntaxError("Unexpected token '<'");
                },
            })
        );
        const m = await boot();
        m.seed(true);

        await m.loadDevMockRoster();

        expect(m.ready()).toBe(true);
        expect(mocks.setFixtureRoster).not.toHaveBeenCalled();
    });

    it("turns true after a JSON body that is not a roster", async () => {
        vi.stubGlobal("fetch", answer({ ok: true, json: async () => ({ agents: FIXTURE }) }));
        const m = await boot();
        m.seed(true);

        await m.loadDevMockRoster();

        expect(m.ready()).toBe(true);
        expect(mocks.setFixtureRoster).not.toHaveBeenCalled();
    });

    it("stays false while the roster has not seeded, even with the fixture fetch settled", async () => {
        vi.stubGlobal("fetch", answer({ ok: true, json: async () => FIXTURE }));
        const m = await boot();

        await m.loadDevMockRoster();
        expect(m.ready()).toBe(false);

        m.seed(true);
        expect(m.ready()).toBe(true);
    });
});
