// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from "vitest";

// the real stores, on the global store: only what they reach the backend through is stubbed
vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: {} }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/wps", () => ({ waveEventSubscribeSingle: () => () => {} }));
vi.mock("@/app/store/ws", () => ({ addWSReconnectHandler: () => {}, removeWSReconnectHandler: () => {} }));

import { jobQueueOpenAtom } from "@/app/cockpit/jobqueuestore";
import { globalStore } from "@/app/store/jotaiStore";
import { consumersOpenAtom } from "./consumersstore";
import { openMachineServers, toggleMachineServers } from "./machineserversopen";
import { machineServersOpenAtom, machineServersOpenerAtom } from "./machineserversstore";

beforeEach(() => {
    globalStore.set(machineServersOpenAtom, false);
    globalStore.set(machineServersOpenerAtom, null);
    globalStore.set(consumersOpenAtom, null);
    globalStore.set(jobQueueOpenAtom, false);
});

describe("openMachineServers", () => {
    it("opens hanging from its opener", () => {
        const bar = {} as Element;
        openMachineServers(bar);
        expect(globalStore.get(machineServersOpenAtom)).toBe(true);
        expect(globalStore.get(machineServersOpenerAtom)).toBe(bar);
    });

    it("keeps it open and moves the opener when called again", () => {
        const first = {} as Element;
        const second = {} as Element;
        openMachineServers(first);
        openMachineServers(second);
        expect(globalStore.get(machineServersOpenAtom)).toBe(true);
        expect(globalStore.get(machineServersOpenerAtom)).toBe(second);
    });

    it("has no opener when code opens it", () => {
        openMachineServers({} as Element);
        openMachineServers();
        expect(globalStore.get(machineServersOpenAtom)).toBe(true);
        expect(globalStore.get(machineServersOpenerAtom)).toBeNull();
    });

    it("closes an open Consumers panel and Jobs popover, so only one of them is open", () => {
        globalStore.set(consumersOpenAtom, "ram");
        globalStore.set(jobQueueOpenAtom, true);
        openMachineServers({} as Element);
        expect(globalStore.get(consumersOpenAtom)).toBeNull();
        expect(globalStore.get(jobQueueOpenAtom)).toBe(false);
        expect(globalStore.get(machineServersOpenAtom)).toBe(true);
    });
});

describe("toggleMachineServers", () => {
    it("opens a closed popover from its opener", () => {
        const bar = {} as Element;
        toggleMachineServers(bar);
        expect(globalStore.get(machineServersOpenAtom)).toBe(true);
        expect(globalStore.get(machineServersOpenerAtom)).toBe(bar);
    });

    it("closes an open popover, whichever opener opened it", () => {
        openMachineServers({} as Element);
        toggleMachineServers({} as Element);
        expect(globalStore.get(machineServersOpenAtom)).toBe(false);
        toggleMachineServers();
        expect(globalStore.get(machineServersOpenAtom)).toBe(true);
        expect(globalStore.get(machineServersOpenerAtom)).toBeNull();
    });

    it("closes an open Consumers panel and Jobs popover when it opens", () => {
        globalStore.set(consumersOpenAtom, "tokens");
        globalStore.set(jobQueueOpenAtom, true);
        toggleMachineServers();
        expect(globalStore.get(consumersOpenAtom)).toBeNull();
        expect(globalStore.get(jobQueueOpenAtom)).toBe(false);
        expect(globalStore.get(machineServersOpenAtom)).toBe(true);
    });
});
