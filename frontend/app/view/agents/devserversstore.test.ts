// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: {} }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

import { devServersPolled, startDevServersPoll } from "./devserversstore";

/** a document stand-in whose visibility a case sets, firing visibilitychange as a browser would */
function visibilityDoc() {
    const listeners = new Set<() => void>();
    const doc = {
        visibilityState: "visible" as DocumentVisibilityState,
        addEventListener: (_: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
        set(state: DocumentVisibilityState) {
            doc.visibilityState = state;
            listeners.forEach((fn) => fn());
        },
    };
    return doc;
}

afterEach(() => vi.useRealTimers());

describe("startDevServersPoll", () => {
    it("asks at once and every 5 s with the rail open, none while the window is hidden, and once when it shows", () => {
        vi.useFakeTimers();
        const doc = visibilityDoc();
        const poll = vi.fn();
        const stop = startDevServersPoll(poll, true, doc as unknown as Document);
        expect(poll).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(10_000);
        expect(poll).toHaveBeenCalledTimes(3);

        doc.set("hidden");
        vi.advanceTimersByTime(10 * 60_000);
        expect(poll).toHaveBeenCalledTimes(3);

        doc.set("visible");
        expect(poll).toHaveBeenCalledTimes(4);
        stop();
        vi.advanceTimersByTime(60_000);
        expect(poll).toHaveBeenCalledTimes(4);
    });

    it("asks every 30 s with the rail closed", () => {
        vi.useFakeTimers();
        const poll = vi.fn();
        const stop = startDevServersPoll(poll, false, visibilityDoc() as unknown as Document);
        vi.advanceTimersByTime(60_000);
        expect(poll).toHaveBeenCalledTimes(3);
        stop();
    });
});

describe("devServersPolled", () => {
    it("asks only with the Agent surface on screen and a cwd or a block to ask about", () => {
        expect(devServersPolled("/repo", "b1", true)).toBe(true);
        expect(devServersPolled(null, "b1", true)).toBe(true);
        expect(devServersPolled("/repo", undefined, true)).toBe(true);
        // the surface stays mounted under the others: off screen it asks nothing
        expect(devServersPolled("/repo", "b1", false)).toBe(false);
        expect(devServersPolled(null, undefined, true)).toBe(false);
    });
});
