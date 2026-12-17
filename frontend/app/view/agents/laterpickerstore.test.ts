// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { afterEach, describe, expect, it } from "vitest";
import { laterPickerAtom, pickInitiative, settleLaterPicker, type LaterPickerAsk } from "./laterpickerstore";

const ask = (over: Partial<LaterPickerAsk> = {}): LaterPickerAsk => ({
    mode: "save",
    at: { x: 10, y: 20 },
    project: "arcterm",
    ...over,
});

afterEach(() => {
    const open = globalStore.get(laterPickerAtom);
    if (open != null) {
        settleLaterPicker(open.id, null);
    }
    globalStore.set(laterPickerAtom, null);
});

describe("pickInitiative", () => {
    it("opens the picker with what it was asked, and resolves with the pick", async () => {
        const asked = ask({ mode: "move", excluding: ["effort:e1"] });
        const picked = pickInitiative(asked);
        const state = globalStore.get(laterPickerAtom)!;
        expect(state.open).toBe(true);
        expect(state.ask).toBe(asked);
        settleLaterPicker(state.id, "effort:e2");
        await expect(picked).resolves.toBe("effort:e2");
    });

    it("closes the picker the moment it is answered, and leaves it for the reveal to play out", async () => {
        const picked = pickInitiative(ask());
        const { id } = globalStore.get(laterPickerAtom)!;
        settleLaterPicker(id, "new");
        expect(globalStore.get(laterPickerAtom)).toMatchObject({ id, open: false });
        await expect(picked).resolves.toBe("new");
    });

    it("resolves null when the picker is closed with no pick", async () => {
        const picked = pickInitiative(ask());
        settleLaterPicker(globalStore.get(laterPickerAtom)!.id, null);
        await expect(picked).resolves.toBeNull();
    });

    it("takes only the first answer: a second press while the picker reveals out saves nothing twice", async () => {
        const picked = pickInitiative(ask());
        const { id } = globalStore.get(laterPickerAtom)!;
        settleLaterPicker(id, "effort:e1");
        settleLaterPicker(id, "effort:e2");
        settleLaterPicker(id, null);
        await expect(picked).resolves.toBe("effort:e1");
    });

    it("closes a picker that is open when another is asked, with no pick, and shows the new one", async () => {
        const first = pickInitiative(ask({ project: "one" }));
        const firstId = globalStore.get(laterPickerAtom)!.id;
        const second = pickInitiative(ask({ project: "two" }));
        await expect(first).resolves.toBeNull();
        const state = globalStore.get(laterPickerAtom)!;
        expect(state.id).not.toBe(firstId);
        expect(state).toMatchObject({ open: true, ask: { project: "two" } });
        // an answer to the replaced ask changes nothing
        settleLaterPicker(firstId, "effort:late");
        expect(globalStore.get(laterPickerAtom)).toMatchObject({ id: state.id, open: true });
        settleLaterPicker(state.id, "effort:e3");
        await expect(second).resolves.toBe("effort:e3");
    });

    it("does not count a picker already answered as open when the next is asked", async () => {
        const first = pickInitiative(ask());
        settleLaterPicker(globalStore.get(laterPickerAtom)!.id, "effort:e1");
        await first;
        const second = pickInitiative(ask({ project: "again" }));
        expect(globalStore.get(laterPickerAtom)).toMatchObject({ open: true, ask: { project: "again" } });
        settleLaterPicker(globalStore.get(laterPickerAtom)!.id, null);
        await expect(second).resolves.toBeNull();
    });
});
