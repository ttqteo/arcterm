// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { describe, expect, it } from "vitest";
import { focusIntentAtom, intentSettled, selectedRowId, switchFocus } from "./focusswitch";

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
