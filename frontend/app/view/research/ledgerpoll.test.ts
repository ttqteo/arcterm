// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { VisibilityDoc } from "@/app/element/pagehidden";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LEDGER_POLL_MS, startLedgerPoll, type LedgerState } from "./ledgerpoll";

/** a document stand-in whose visibility the test sets, firing visibilitychange as a browser would */
function fakeDoc(hidden = false) {
    const listeners = new Set<() => void>();
    const doc = {
        visibilityState: (hidden ? "hidden" : "visible") as DocumentVisibilityState,
        addEventListener: (_: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    };
    return {
        doc: doc as unknown as VisibilityDoc,
        set(next: DocumentVisibilityState) {
            doc.visibilityState = next;
            for (const fn of [...listeners]) {
                fn();
            }
        },
        listeners,
    };
}

const ledger = (stamp: string, unchanged = false) => ({ stamp, unchanged }) as ResearchLedger;

/** a poll whose reads the test answers one by one */
function start(hidden = false) {
    const page = fakeDoc(hidden);
    const calls: { since: string; root: string; resolve: (l: ResearchLedger) => void; reject: (e: unknown) => void }[] =
        [];
    const shown: LedgerState[] = [];
    const poll = startLedgerPoll(
        "D:/repo",
        (data) =>
            new Promise<ResearchLedger>((resolve, reject) => {
                calls.push({ root: data.root, since: data.since, resolve, reject });
            }),
        (s) => shown.push(s),
        page.doc
    );
    const answer = async (l: ResearchLedger) => {
        calls[calls.length - 1].resolve(l);
        await vi.advanceTimersByTimeAsync(0);
    };
    const fail = async (e: unknown) => {
        calls[calls.length - 1].reject(e);
        await vi.advanceTimersByTimeAsync(0);
    };
    const tick = () => vi.advanceTimersByTimeAsync(LEDGER_POLL_MS);
    return { page, calls, shown, poll, answer, fail, tick };
}

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("the ledger poll", () => {
    it("reads at once, then every 2 s with the stamp it holds", async () => {
        const p = start();
        expect(p.calls.map((c) => [c.root, c.since])).toEqual([["D:/repo", ""]]);
        const first = ledger("s1");
        await p.answer(first);
        expect(p.shown).toEqual([{ ledger: first, error: null }]);
        await p.tick();
        expect(p.calls[1].since).toBe("s1");
        const second = ledger("s2");
        await p.answer(second);
        expect(p.shown.at(-1)?.ledger).toBe(second);
        await p.tick();
        expect(p.calls[2].since).toBe("s2");
    });

    it("never runs two reads at a time", async () => {
        const p = start();
        await p.tick();
        await p.tick();
        expect(p.calls).toHaveLength(1);
        await p.answer(ledger("s1"));
        await p.tick();
        expect(p.calls).toHaveLength(2);
    });

    it("keeps the object it holds on Unchanged", async () => {
        const p = start();
        const first = ledger("s1");
        await p.answer(first);
        await p.tick();
        await p.answer(ledger("s1", true));
        expect(p.shown).toHaveLength(1);
        expect(p.shown[0].ledger).toBe(first);
    });

    it("keeps the ledger on show when a read fails, and clears the error on the next good one", async () => {
        const p = start();
        const first = ledger("s1");
        await p.answer(first);
        await p.tick();
        await p.fail(new Error("timed out"));
        expect(p.shown.at(-1)).toEqual({ ledger: first, error: "timed out" });
        await p.tick();
        expect(p.calls[2].since).toBe("s1");
        await p.answer(ledger("s1", true));
        expect(p.shown.at(-1)).toEqual({ ledger: first, error: null });
        expect(p.shown.at(-1)?.ledger).toBe(first);
    });

    it("says a failed first read, with no ledger", async () => {
        const p = start();
        await p.fail("no route");
        expect(p.shown).toEqual([{ ledger: null, error: "no route" }]);
    });

    it("reads nothing while the window is hidden, and at once when it shows", async () => {
        const p = start(true);
        await p.tick();
        expect(p.calls).toHaveLength(0);
        p.page.set("visible");
        expect(p.calls).toHaveLength(1);
        await p.answer(ledger("s1"));
        p.page.set("hidden");
        await p.tick();
        await p.tick();
        p.poll.refresh();
        expect(p.calls).toHaveLength(1);
        p.page.set("visible");
        expect(p.calls).toHaveLength(2);
    });

    it("reads at once on refresh", async () => {
        const p = start();
        await p.answer(ledger("s1"));
        p.poll.refresh();
        expect(p.calls).toHaveLength(2);
        expect(p.calls[1].since).toBe("s1");
    });

    it("reads once more after the read in flight when refresh is asked during it", async () => {
        const p = start();
        p.poll.refresh();
        p.poll.refresh();
        expect(p.calls).toHaveLength(1);
        await p.answer(ledger("s1"));
        expect(p.calls).toHaveLength(2);
        await p.answer(ledger("s2"));
        expect(p.calls).toHaveLength(2);
    });

    it("drops a late answer and reads no more once stopped", async () => {
        const p = start();
        p.poll.stop();
        await p.answer(ledger("s1"));
        await p.tick();
        p.poll.refresh();
        expect(p.shown).toEqual([]);
        expect(p.calls).toHaveLength(1);
        expect(p.page.listeners.size).toBe(0);
    });
});
