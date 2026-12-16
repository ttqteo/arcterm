// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: { GetConsumersCommand: vi.fn() } }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

import { globalStore } from "@/app/store/jotaiStore";
import {
    consumersOpenAtom,
    consumersOpenerAtom,
    consumersReadingAtom,
    loadConsumers,
    openConsumers,
    toggleConsumers,
} from "./consumersstore";

const reading: CommandGetConsumersRtnData = {
    totalbytes: 8,
    availablebytes: 2,
    windowms: 600_000,
    agents: [],
    swapusedbytes: 0,
};

describe("loadConsumers", () => {
    beforeEach(() => globalStore.set(consumersReadingAtom, { data: null, lastOkMs: null, failed: false }));

    it("stores a reading with when it landed", async () => {
        await loadConsumers(
            async () => reading,
            () => 1000
        );
        expect(globalStore.get(consumersReadingAtom)).toEqual({ data: reading, lastOkMs: 1000, failed: false });
    });

    it("keeps the last reading when a poll fails", async () => {
        await loadConsumers(
            async () => reading,
            () => 1000
        );
        await loadConsumers(async () => {
            throw new Error("wavesrv restarting");
        });
        expect(globalStore.get(consumersReadingAtom)).toEqual({ data: reading, lastOkMs: 1000, failed: true });
    });
});

describe("toggleConsumers", () => {
    beforeEach(() => globalStore.set(consumersOpenAtom, null));

    it("opens ranked by its opener's measure and closes on either opener's next click", () => {
        toggleConsumers("ram");
        expect(globalStore.get(consumersOpenAtom)).toBe("ram");
        toggleConsumers("ram");
        expect(globalStore.get(consumersOpenAtom)).toBeNull();
        toggleConsumers("tokens");
        expect(globalStore.get(consumersOpenAtom)).toBe("tokens");
        toggleConsumers("ram");
        expect(globalStore.get(consumersOpenAtom)).toBeNull();
    });
});

describe("openConsumers", () => {
    beforeEach(() => globalStore.set(consumersOpenAtom, null));

    it("opens hanging from its opener, and a second open keeps it open and moves it", () => {
        const bar = {} as Element;
        openConsumers("tokens", bar);
        expect(globalStore.get(consumersOpenAtom)).toBe("tokens");
        expect(globalStore.get(consumersOpenerAtom)).toBe(bar);
        openConsumers("ram", null);
        expect(globalStore.get(consumersOpenAtom)).toBe("ram");
        expect(globalStore.get(consumersOpenerAtom)).toBeNull();
    });
});
