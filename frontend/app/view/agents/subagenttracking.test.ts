// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getProcExitAtom } from "./agentcontrollerstore";
import { LIVE_LISTING_POLL_MS } from "./subagentrefresh";
import { enterRefreshes, parentSessionEnded, startListingPoll } from "./subagenttracking";

describe("enterRefreshes", () => {
    it("enterRefreshes reads a new id", () => {
        const tracked = new Map([["a", "/a.jsonl"]]);
        expect(
            enterRefreshes(tracked, [
                { id: "a", transcriptPath: "/a.jsonl" },
                { id: "b", transcriptPath: "/b.jsonl" },
            ])
        ).toEqual(["b"]);
    });
    it("enterRefreshes reads an id whose path arrived", () => {
        const tracked = new Map<string, string | undefined>([["a", undefined]]);
        expect(enterRefreshes(tracked, [{ id: "a", transcriptPath: "/a.jsonl" }])).toEqual(["a"]);
    });
    it("enterRefreshes reads an id whose path changed", () => {
        const tracked = new Map<string, string | undefined>([["a", "/old.jsonl"]]);
        expect(enterRefreshes(tracked, [{ id: "a", transcriptPath: "/new.jsonl" }])).toEqual(["a"]);
    });
    it("enterRefreshes skips an unchanged id", () => {
        const tracked = new Map<string, string | undefined>([
            ["a", "/a.jsonl"],
            ["b", undefined],
        ]);
        expect(enterRefreshes(tracked, [{ id: "a", transcriptPath: "/a.jsonl" }, { id: "b" }])).toEqual([]);
    });
});

describe("parentSessionEnded", () => {
    afterEach(() => {
        globalStore.set(getProcExitAtom("blk-ended"), undefined);
    });

    it("reads an agent asleep as ended: its process is gone", () => {
        expect(parentSessionEnded({ id: "a", sleeping: { since: 1 } })).toBe(true);
    });

    it("reads an agent whose block reported its process exit as ended", () => {
        const a = { id: "a", blockId: "blk-ended" };
        expect(parentSessionEnded(a)).toBe(false);
        globalStore.set(getProcExitAtom("blk-ended"), { code: 0, at: 1 });
        expect(parentSessionEnded(a)).toBe(true);
    });

    it("reads a running agent, and one with no block yet, as not ended", () => {
        expect(parentSessionEnded({ id: "a", blockId: "blk-live" })).toBe(false);
        expect(parentSessionEnded({ id: "a" })).toBe(false);
    });
});

describe("startListingPoll", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("reads each target's listing every interval, and not before", async () => {
        vi.useFakeTimers();
        const read = vi.fn(async () => {});
        const stop = startListingPoll(
            () => [
                { id: "a", transcriptPath: "/a.jsonl" },
                { id: "b", transcriptPath: "/b.jsonl" },
            ],
            read
        );
        await vi.advanceTimersByTimeAsync(LIVE_LISTING_POLL_MS - 1);
        expect(read).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(read.mock.calls).toEqual([
            ["a", "/a.jsonl"],
            ["b", "/b.jsonl"],
        ]);
        await vi.advanceTimersByTimeAsync(LIVE_LISTING_POLL_MS);
        expect(read).toHaveBeenCalledTimes(4);
        stop();
    });

    it("never overlaps its reads: it arms the next only once the read has ended", async () => {
        vi.useFakeTimers();
        let inFlight = 0;
        let overlapped = false;
        const read = vi.fn(async () => {
            inFlight++;
            overlapped ||= inFlight > 1;
            await new Promise((r) => setTimeout(r, 5 * LIVE_LISTING_POLL_MS));
            inFlight--;
        });
        const stop = startListingPoll(() => [{ id: "a", transcriptPath: "/a.jsonl" }], read);
        await vi.advanceTimersByTimeAsync(LIVE_LISTING_POLL_MS);
        expect(read).toHaveBeenCalledTimes(1);
        // the read takes five intervals: no second one starts while it runs
        await vi.advanceTimersByTimeAsync(4 * LIVE_LISTING_POLL_MS);
        expect(read).toHaveBeenCalledTimes(1);
        // it ends, and the next waits a whole interval after that
        await vi.advanceTimersByTimeAsync(LIVE_LISTING_POLL_MS);
        expect(read).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(LIVE_LISTING_POLL_MS);
        expect(read).toHaveBeenCalledTimes(2);
        expect(overlapped).toBe(false);
        stop();
    });

    it("stops: a pending read never starts, and a read in flight arms nothing", async () => {
        vi.useFakeTimers();
        const read = vi.fn(async () => {
            await new Promise((r) => setTimeout(r, LIVE_LISTING_POLL_MS));
        });
        const targets = () => [{ id: "a", transcriptPath: "/a.jsonl" }];
        startListingPoll(targets, read)();
        await vi.advanceTimersByTimeAsync(3 * LIVE_LISTING_POLL_MS);
        expect(read).not.toHaveBeenCalled();

        const stop = startListingPoll(targets, read);
        await vi.advanceTimersByTimeAsync(LIVE_LISTING_POLL_MS);
        expect(read).toHaveBeenCalledTimes(1);
        stop();
        await vi.advanceTimersByTimeAsync(5 * LIVE_LISTING_POLL_MS);
        expect(read).toHaveBeenCalledTimes(1);
    });

    it("asks for its targets afresh at each read, and skips one with no transcript", async () => {
        vi.useFakeTimers();
        const read = vi.fn(async () => {});
        let targets: { id: string; transcriptPath?: string }[] = [{ id: "a", transcriptPath: "/a.jsonl" }];
        const stop = startListingPoll(() => targets, read);
        await vi.advanceTimersByTimeAsync(LIVE_LISTING_POLL_MS);
        targets = [{ id: "a" }, { id: "b", transcriptPath: "/b.jsonl" }];
        await vi.advanceTimersByTimeAsync(LIVE_LISTING_POLL_MS);
        expect(read.mock.calls).toEqual([
            ["a", "/a.jsonl"],
            ["b", "/b.jsonl"],
        ]);
        stop();
    });
});
