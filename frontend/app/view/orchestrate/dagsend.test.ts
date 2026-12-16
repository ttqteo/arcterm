// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: {} }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

import { dagButtonLabel, dagPendingAtom, dagPendingKey, whileDagPending } from "./dagsend";

const pendingOf = (run: string, task: string) => globalStore.get(dagPendingAtom)[dagPendingKey(run, task)];

describe("whileDagPending", () => {
    it("marks the task until the engine answers, and drops a second press meanwhile", async () => {
        let answer: () => void = () => {};
        const send = vi.fn(() => new Promise<void>((res) => (answer = res)));
        const other = vi.fn(async () => {});
        const first = whileDagPending("R", "t-1", "retry", send);
        expect(pendingOf("R", "t-1")).toBe("retry");
        await whileDagPending("R", "t-1", "skip", other);
        expect(other).not.toHaveBeenCalled();
        // another task, and the same task of another run, are their own
        await whileDagPending("R", "t-2", "skip", other);
        await whileDagPending("R2", "t-1", "skip", other);
        expect(other).toHaveBeenCalledTimes(2);
        answer();
        await first;
        expect(pendingOf("R", "t-1")).toBeUndefined();
    });

    it("frees the task on a refusal, and hands the refusal on", async () => {
        await expect(whileDagPending("R", "t-3", "approve", () => Promise.reject(new Error("no")))).rejects.toThrow(
            "no"
        );
        expect(pendingOf("R", "t-3")).toBeUndefined();
    });
});

describe("dagButtonLabel", () => {
    it("names only the action on its way", () => {
        expect(dagButtonLabel("retry", "Retry", "retry")).toBe("Retrying…");
        expect(dagButtonLabel("skip", "Skip", "retry")).toBe("Skip");
        expect(dagButtonLabel("skip", "Skip", undefined)).toBe("Skip");
    });
});
