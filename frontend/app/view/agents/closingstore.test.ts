// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { describe, expect, it } from "vitest";
import {
    closeAnswered,
    hiddenTabsAtom,
    hideClosing,
    isClosing,
    leavingTabsAtom,
    noteTabClosed,
    showAgain,
    withIds,
    withoutIds,
    withoutTabs,
} from "./closingstore";

const hidden = (id: string) => [globalStore.get(leavingTabsAtom).has(id), globalStore.get(hiddenTabsAtom).has(id)];

describe("the sets", () => {
    it("keep their identity when nothing changes, so no reader is drawn again", () => {
        const set = new Set(["a"]);
        expect(withIds(set, ["a"])).toBe(set);
        expect(withoutIds(set, ["b"])).toBe(set);
        const list = [{ id: "a" }, { id: "b" }];
        expect(withoutTabs(list, new Set(["c"]))).toBe(list);
        expect(withoutTabs(list, new Set(["a"]))).toEqual([{ id: "b" }]);
    });
});

describe("hideClosing", () => {
    it("hides every tab of a batch at once, and a closed one stays hidden", () => {
        hideClosing(["b1", "b2"]);
        expect(hidden("b1")).toEqual([true, true]);
        expect(hidden("b2")).toEqual([true, true]);
        noteTabClosed("b1");
        expect(isClosing("b1")).toBe(false);
        expect(hidden("b1")).toEqual([true, true]);
        expect(isClosing("b2")).toBe(true);
    });

    it("brings back a tab whose close failed, and only that one", () => {
        hideClosing(["f1", "f2"]);
        showAgain(["f1"]);
        expect(hidden("f1")).toEqual([false, false]);
        expect(isClosing("f1")).toBe(false);
        expect(hidden("f2")).toEqual([true, true]);
    });
});

describe("closeAnswered", () => {
    it("waits for the close it names, and for nothing when there is none", async () => {
        await closeAnswered("never");
        hideClosing(["w1", "w2"]);
        let answered = false;
        const wait = closeAnswered("w1").then(() => (answered = true));
        noteTabClosed("w2");
        await Promise.resolve();
        expect(answered).toBe(false);
        noteTabClosed("w1");
        await wait;
        expect(answered).toBe(true);
    });

    it("settles on a failed close too", async () => {
        hideClosing(["x1"]);
        const wait = closeAnswered("x1");
        showAgain(["x1"]);
        await wait;
    });
});
