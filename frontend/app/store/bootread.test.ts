// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BOOT_READ_RETRY_MS, startBootRead } from "./bootread";

// each read parks here until the test settles it
type Pending = { resolve: (v: string) => void; reject: (e: unknown) => void };

function harness(retryMs?: readonly number[]) {
    const pending: Pending[] = [];
    const landed: string[] = [];
    const failures: number[] = [];
    let reconnect: (() => void) | undefined;
    const offReconnect = vi.fn();
    const reader = startBootRead<string>({
        read: () => new Promise<string>((resolve, reject) => pending.push({ resolve, reject })),
        land: (v) => landed.push(v),
        fail: (_e, attempt) => failures.push(attempt),
        onReconnect: (h) => {
            reconnect = h;
            return offReconnect;
        },
        retryMs,
    });
    return { pending, landed, failures, reader, reconnect: () => reconnect?.(), offReconnect };
}

const settle = async () => {
    for (let i = 0; i < 5; i++) {
        await Promise.resolve();
    }
};

describe("startBootRead", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("reads at once and lands what it read", async () => {
        const h = harness();
        expect(h.pending).toHaveLength(1);
        h.pending[0].resolve("q1");
        await settle();
        expect(h.landed).toEqual(["q1"]);
    });

    it("tries a failed read again after each backoff step, then stops", async () => {
        const h = harness([1000, 2000]);
        h.pending[0].reject(new Error("backend not up"));
        await settle();
        expect(h.failures).toEqual([0]);
        vi.advanceTimersByTime(999);
        expect(h.pending).toHaveLength(1);
        vi.advanceTimersByTime(1);
        expect(h.pending).toHaveLength(2);
        h.pending[1].reject(new Error("still not up"));
        await settle();
        vi.advanceTimersByTime(2000);
        expect(h.pending).toHaveLength(3);
        h.pending[2].reject(new Error("still not up"));
        await settle();
        // the backoff ran out: no more tries until a reconnect
        vi.advanceTimersByTime(60_000);
        expect(h.pending).toHaveLength(3);
        expect(h.failures).toEqual([0, 1, 2]);
    });

    it("lands a retry that succeeds", async () => {
        const h = harness();
        h.pending[0].reject(new Error("down"));
        await settle();
        vi.advanceTimersByTime(BOOT_READ_RETRY_MS[0]);
        h.pending[1].resolve("q2");
        await settle();
        expect(h.landed).toEqual(["q2"]);
    });

    it("reads again when the socket comes back, even after the backoff ran out", async () => {
        const h = harness([1000]);
        h.pending[0].reject(new Error("down"));
        await settle();
        vi.advanceTimersByTime(1000);
        h.pending[1].reject(new Error("down"));
        await settle();
        h.reconnect();
        expect(h.pending).toHaveLength(3);
        h.pending[2].resolve("back");
        await settle();
        expect(h.landed).toEqual(["back"]);
    });

    it("a reconnect re-reads a value that had already landed", async () => {
        const h = harness();
        h.pending[0].resolve("before");
        await settle();
        h.reconnect();
        h.pending[1].resolve("after");
        await settle();
        expect(h.landed).toEqual(["before", "after"]);
    });

    it("a reconnect replaces a pending retry with one read now", async () => {
        const h = harness([1000]);
        h.pending[0].reject(new Error("down"));
        await settle();
        h.reconnect();
        expect(h.pending).toHaveLength(2);
        vi.advanceTimersByTime(5000);
        expect(h.pending).toHaveLength(2);
    });

    it("drops a read that was out when an event delivered the value, and its retries", async () => {
        const h = harness();
        h.reader.heard();
        h.pending[0].resolve("stale");
        await settle();
        expect(h.landed).toEqual([]);

        const h2 = harness();
        h2.pending[0].reject(new Error("down"));
        await settle();
        h2.reader.heard();
        vi.advanceTimersByTime(60_000);
        expect(h2.pending).toHaveLength(1);
    });

    it("only the newest read lands", async () => {
        const h = harness();
        h.reader.read();
        h.pending[1].resolve("new");
        h.pending[0].resolve("old");
        await settle();
        expect(h.landed).toEqual(["new"]);
    });

    it("stop drops what is out, cancels retries and unhooks the reconnect", async () => {
        const h = harness();
        h.pending[0].reject(new Error("down"));
        await settle();
        h.reader.stop();
        vi.advanceTimersByTime(60_000);
        h.reconnect();
        expect(h.pending).toHaveLength(1);
        expect(h.offReconnect).toHaveBeenCalledOnce();
    });

    it("a read that throws before it returns a promise counts as a failed read", async () => {
        const failures: number[] = [];
        let calls = 0;
        startBootRead<string>({
            read: () => {
                calls++;
                throw new Error("no client");
            },
            land: () => {},
            fail: (_e, attempt) => failures.push(attempt),
            onReconnect: () => () => {},
            retryMs: [1000],
        });
        await settle();
        expect(failures).toEqual([0]);
        vi.advanceTimersByTime(1000);
        expect(calls).toBe(2);
    });
});
