// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { describe, expect, it, vi } from "vitest";
import { focusIntentAtom, intentSettled, selectedRowId, stepFrom, switchFocus } from "./focusswitch";

describe("selectedRowId", () => {
    it("reads the switch's target before the focus it is drawing", () => {
        expect(selectedRowId("b", "a", "terminal")).toBe("b");
    });
    it("reads the focus when no switch is drawing", () => {
        expect(selectedRowId(null, "a", "terminal")).toBe("a");
    });
    it("reads none while the centre shows something else", () => {
        expect(selectedRowId("b", "a", "council")).toBeUndefined();
        expect(selectedRowId(null, "a", "overview")).toBeUndefined();
    });
});

describe("intentSettled", () => {
    it("keeps no mark", () => {
        expect(intentSettled(null, "a", "a")).toBe(false);
    });
    it("goes once the focus it names has drawn", () => {
        expect(intentSettled("b", "b", "b")).toBe(true);
    });
    it("stays while an earlier step of the same switch draws", () => {
        // a held arrow: the store is at c already, a transition drawing b commits first
        expect(intentSettled("c", "b", "c")).toBe(false);
    });
    it("goes when a later write took the focus elsewhere", () => {
        expect(intentSettled("b", "a", "d")).toBe(true);
    });
});

describe("switchFocus", () => {
    const model = () => ({ focusIdAtom: atom<string | undefined>("a") as PrimitiveAtom<string | undefined> });

    it("marks the target and applies the writes", () => {
        const m = model();
        switchFocus(m, "b", () => globalStore.set(m.focusIdAtom, "b"));
        expect(globalStore.get(focusIntentAtom)).toBe("b");
        expect(globalStore.get(m.focusIdAtom)).toBe("b");
    });
    it("marks nothing for the agent already focused", () => {
        const m = model();
        switchFocus(m, "a", () => {});
        expect(globalStore.get(focusIntentAtom)).toBeNull();
    });
});

describe("switchFocus with a wait", () => {
    const model = () => ({ focusIdAtom: atom<string | undefined>("a") as PrimitiveAtom<string | undefined> });
    const to = (m: ReturnType<typeof model>, id: string) => () => globalStore.set(m.focusIdAtom, id);

    it("marks the row at once and moves the focus once the read is in", async () => {
        const m = model();
        let done!: () => void;
        const ready = new Promise<void>((r) => (done = r));
        switchFocus(m, "b", to(m, "b"), ready);
        expect(globalStore.get(focusIntentAtom)).toBe("b");
        expect(globalStore.get(m.focusIdAtom)).toBe("a");
        done();
        await vi.waitFor(() => expect(globalStore.get(m.focusIdAtom)).toBe("b"));
    });
    it("drops a waiting switch for a later one", async () => {
        const m = model();
        let done!: () => void;
        switchFocus(m, "b", to(m, "b"), new Promise<void>((r) => (done = r)));
        switchFocus(m, "c", to(m, "c"));
        done();
        // long enough for the dropped one's wait to settle, had it not been dropped
        await new Promise((r) => setTimeout(r, 20));
        expect(globalStore.get(m.focusIdAtom)).toBe("c");
    });
    it("never takes back a focus something else moved meanwhile", async () => {
        const m = model();
        let done!: () => void;
        switchFocus(m, "b", to(m, "b"), new Promise<void>((r) => (done = r)));
        globalStore.set(m.focusIdAtom, "d");
        done();
        await vi.waitFor(() => expect(globalStore.get(focusIntentAtom)).toBeNull());
        expect(globalStore.get(m.focusIdAtom)).toBe("d");
    });
    it("draws after the cap when the read never comes", async () => {
        vi.useFakeTimers();
        try {
            const m = model();
            switchFocus(m, "b", to(m, "b"), new Promise<void>(() => {}));
            await vi.advanceTimersByTimeAsync(1499);
            expect(globalStore.get(m.focusIdAtom)).toBe("a");
            await vi.advanceTimersByTimeAsync(2);
            expect(globalStore.get(m.focusIdAtom)).toBe("b");
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("stepFrom", () => {
    it("steps from the agent a switch is on its way to", () => {
        const m = { focusIdAtom: atom<string | undefined>("a") as PrimitiveAtom<string | undefined> };
        globalStore.set(focusIntentAtom, "b");
        expect(stepFrom(m)).toBe("b");
        globalStore.set(focusIntentAtom, null);
        expect(stepFrom(m)).toBe("a");
    });
});
