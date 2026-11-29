// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { buildGlobalBindings } from "@/app/store/keybindings/bindings";
import type { KeyContext, SurfaceKey } from "@/app/store/keybindings/types";
import { atom } from "jotai";
import { describe, expect, it, vi } from "vitest";
import { startCleanSlate } from "./cleanslateactions";
import { buildCommandItems, postCloseContext } from "./palette-commands";

vi.mock("@/app/cockpit/cleanslateactions", () => ({ startCleanSlate: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const ctx = (over: Partial<KeyContext> = {}): KeyContext => ({
    surface: "cockpit",
    editable: false,
    modalOpen: false,
    leader: null,
    ...over,
});

describe("the Clean Slate binding", () => {
    const model = { surfaceAtom: atom<SurfaceKey>("cockpit") } as any;
    const find = () => buildGlobalBindings(model).find((b) => b.id === "global:clean-slate")!;

    it("is Mod+Shift+Backspace, and no other global binding has that chord", () => {
        expect(find()).toMatchObject({
            keys: "Mod:Shift:Backspace",
            group: "Global",
            label: "Clean Slate: stop every agent",
        });
        expect(buildGlobalBindings(model).filter((b) => b.keys === "Mod:Shift:Backspace")).toHaveLength(1);
    });

    it("fires from inside a terminal on any surface, and yields to an open modal", () => {
        for (const surface of ["cockpit", "agent", "jarvis", "usage"] as SurfaceKey[]) {
            expect(find().when?.(ctx({ surface, editable: true }))).toBe(true);
        }
        expect(find().when?.(ctx({ modalOpen: true }))).toBe(false);
    });

    it("starts the stop, which asks first", () => {
        find().run(ctx());
        expect(startCleanSlate).toHaveBeenCalled();
    });

    it("is a row of the palette's commands", () => {
        const items = buildCommandItems(buildGlobalBindings(model), postCloseContext("cockpit"));
        expect(items.find((i) => i.key === "global:clean-slate")).toMatchObject({
            title: "Clean Slate: stop every agent",
            keys: "Mod:Shift:Backspace",
        });
    });
});
