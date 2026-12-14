// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from "vitest";

// what closeSessionsEach calls out to: the close itself and the reopen stack. The workspace is a plain atom.
const mocks = vi.hoisted(() => ({
    closeTabLogged: vi.fn(),
    noteClosed: vi.fn(),
}));

vi.mock("@/app/store/global-atoms", async () => {
    const { atom } = await import("jotai");
    return { atoms: { workspace: atom({ oid: "ws1" } as Record<string, unknown> | null) } };
});
vi.mock("./closetab", () => ({ closeTabLogged: mocks.closeTabLogged, logClose: vi.fn() }));
vi.mock("./recentlyclosed", () => ({ noteClosed: mocks.noteClosed }));

import { atoms } from "@/app/store/global-atoms";
import { globalStore } from "@/app/store/jotaiStore";
import type { PrimitiveAtom } from "jotai";
import { closeSessionsEach } from "./agentactions";

const vm = (id: string) => ({ id, name: `agent ${id}`, kind: undefined, transcriptPath: `/t/${id}.jsonl` });

beforeEach(() => {
    mocks.closeTabLogged.mockReset().mockResolvedValue({});
    mocks.noteClosed.mockReset();
    globalStore.set(atoms.workspace as unknown as PrimitiveAtom<unknown>, { oid: "ws1" });
});

describe("closeSessionsEach", () => {
    it("closes each session in turn, in the order given, in the open workspace", async () => {
        const errors = await closeSessionsEach([vm("a"), vm("b"), vm("c")], "review the sidebar");
        expect(mocks.closeTabLogged.mock.calls).toEqual([
            ["ws1", "a", "review the sidebar"],
            ["ws1", "b", "review the sidebar"],
            ["ws1", "c", "review the sidebar"],
        ]);
        expect(errors.size).toBe(0);
    });

    it("waits for one close to end before it starts the next", async () => {
        let release: () => void = () => {};
        mocks.closeTabLogged.mockImplementationOnce(() => new Promise<void>((res) => (release = res)));
        const done = closeSessionsEach([vm("a"), vm("b")], "why");
        await Promise.resolve();
        expect(mocks.closeTabLogged).toHaveBeenCalledTimes(1);
        release();
        await done;
        expect(mocks.closeTabLogged).toHaveBeenCalledTimes(2);
    });

    it("carries on past a failed close, and returns its error by id", async () => {
        mocks.closeTabLogged.mockImplementation(async (_ws: string, id: string) => {
            if (id === "b") {
                throw new Error("tab b not found in workspace");
            }
            return {};
        });
        const errors = await closeSessionsEach([vm("a"), vm("b"), vm("c")], "why");
        expect(mocks.closeTabLogged.mock.calls.map((c) => c[1])).toEqual(["a", "b", "c"]);
        expect([...errors]).toEqual([["b", "tab b not found in workspace"]]);
    });

    it("reads a thrown value that is not an Error as its text", async () => {
        mocks.closeTabLogged.mockRejectedValueOnce("the socket dropped");
        const errors = await closeSessionsEach([vm("a")], "why");
        expect(errors.get("a")).toBe("the socket dropped");
    });

    it("notes only the closed sessions on the reopen stack, once, the first given on top", async () => {
        mocks.closeTabLogged.mockImplementation(async (_ws: string, id: string) => {
            if (id === "b") {
                throw new Error("nope");
            }
            return {};
        });
        const a = vm("a");
        const c = vm("c");
        await closeSessionsEach([a, vm("b"), c], "why");
        expect(mocks.noteClosed).toHaveBeenCalledTimes(1);
        expect(mocks.noteClosed).toHaveBeenCalledWith([a, c]);
    });

    it("notes nothing when no close went through", async () => {
        mocks.closeTabLogged.mockRejectedValue(new Error("nope"));
        const errors = await closeSessionsEach([vm("a"), vm("b")], "why");
        expect(errors.size).toBe(2);
        expect(mocks.noteClosed).not.toHaveBeenCalled();
    });

    it("fails every session, and closes none, when no workspace is open", async () => {
        globalStore.set(atoms.workspace as unknown as PrimitiveAtom<unknown>, null);
        const errors = await closeSessionsEach([vm("a"), vm("b")], "why");
        expect(mocks.closeTabLogged).not.toHaveBeenCalled();
        expect([...errors.keys()]).toEqual(["a", "b"]);
        expect(mocks.noteClosed).not.toHaveBeenCalled();
    });

    it("does nothing for an empty list", async () => {
        const errors = await closeSessionsEach([], "why");
        expect(errors.size).toBe(0);
        expect(mocks.closeTabLogged).not.toHaveBeenCalled();
        expect(mocks.noteClosed).not.toHaveBeenCalled();
    });
});
