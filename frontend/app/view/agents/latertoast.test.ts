// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
    class LaterSaveError extends Error {
        created: { oref: string; title: string };
        constructor(cause: unknown, created: { oref: string; title: string }) {
            super(cause instanceof Error ? cause.message : String(cause));
            this.created = created;
        }
    }
    return {
        LaterSaveError,
        moveLaterChunk: vi.fn(),
        pushToast: vi.fn(),
        openAddress: vi.fn(),
        pickInitiative: vi.fn(),
    };
});

vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: hoisted.pushToast }));
vi.mock("@/app/view/jarvis/openref", () => ({ openAddress: hoisted.openAddress }));
vi.mock("./laterpickerstore", () => ({ pickInitiative: hoisted.pickInitiative }));
vi.mock("./savelater", () => ({
    LaterSaveError: hoisted.LaterSaveError,
    moveLaterChunk: hoisted.moveLaterChunk,
}));

import {
    TOAST_TITLE_MAX,
    failedToast,
    moveSaved,
    movedToast,
    pushFailed,
    pushSaved,
    saveFailure,
    savedToast,
    type LaterSaved,
} from "./latertoast";

const model = {} as never;
const saved = (over: Partial<LaterSaved> = {}): LaterSaved => ({
    initiative: { oref: "effort:e1", title: "Parser work" },
    label: "Design one",
    text: "Save an approved design\nfor later",
    project: "arcterm",
    ...over,
});
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

beforeEach(() => {
    for (const fn of [hoisted.moveLaterChunk, hoisted.pushToast, hoisted.openAddress, hoisted.pickInitiative]) {
        fn.mockReset();
    }
    hoisted.openAddress.mockResolvedValue(undefined);
    Object.assign(globalThis, { window: { innerWidth: 1000, innerHeight: 800 } });
});

afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
});

describe("savedToast", () => {
    it("names the initiative, quotes the first line of the text, and gives Undo and Move to…", () => {
        const undo = vi.fn();
        const move = vi.fn();
        const t = savedToast(saved({ undo }), move);
        expect(t).toMatchObject({
            title: "Saved for later in Parser work",
            message: "Save an approved design",
            level: "info",
            check: true,
            ttlMs: 8000,
            action: { label: "Undo", run: undo },
            alt: { label: "Move to…", run: move },
        });
    });

    it("gives Open and Move to… for a saved passage, and drops Open for Undo when a design has one", () => {
        const t = savedToast(saved({ model }), vi.fn());
        expect(t.action?.label).toBe("Open");
        expect(t.alt?.label).toBe("Move to…");
        const both = savedToast(saved({ model, undo: vi.fn() }), vi.fn());
        expect(both.action?.label).toBe("Undo");
        expect(both.alt?.label).toBe("Move to…");
    });

    it("Open opens the initiative the chunk is in", () => {
        savedToast(saved({ model }), vi.fn()).action!.run();
        expect(hoisted.openAddress).toHaveBeenCalledWith(model, "effort:e1");
    });

    it("has Move to… alone when there is no model to open with and nothing to undo", () => {
        const t = savedToast(saved(), vi.fn());
        expect(t.action?.label).toBe("Move to…");
        expect("alt" in t).toBe(false);
    });

    it("cuts a long initiative title", () => {
        const t = savedToast(saved({ initiative: { oref: "effort:e1", title: "w".repeat(200) } }), vi.fn());
        expect(t.title.length).toBeLessThanOrEqual("Saved for later in ".length + TOAST_TITLE_MAX);
        expect(t.title.endsWith("…")).toBe(true);
    });
});

describe("movedToast and failedToast", () => {
    it("moved: where it went, the chunk's first line, and Open when it can", () => {
        const open = vi.fn();
        expect(movedToast({ title: "Logging", text: "Decide which parser\nand why", open })).toEqual({
            title: "Moved to Logging",
            message: "Decide which parser",
            level: "info",
            check: true,
            action: { label: "Open", run: open },
        });
        expect("action" in movedToast({ title: "Logging", text: "x" })).toBe(false);
    });

    it("failed: Couldn't <what> over the message, as an error", () => {
        expect(failedToast("move it", new Error("EC-LOCKED"))).toEqual({
            title: "Couldn't move it",
            message: "EC-LOCKED",
            level: "error",
        });
        expect(failedToast("x", "plain").message).toBe("plain");
        pushFailed("move it", new Error("boom"));
        expect(hoisted.pushToast).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't move it" }));
    });
});

describe("saveFailure", () => {
    it("says where the empty initiative a failed new save left is", () => {
        const e = new hoisted.LaterSaveError(new Error("EC-DUPLICATE-LABEL"), { oref: "effort:n", title: "Made one" });
        const out = saveFailure(e) as Error;
        expect(out.message).toContain("EC-DUPLICATE-LABEL");
        expect(out.message).toContain("“Made one” was made and is in Ideas, empty.");
    });

    it("hands any other error back as it came", () => {
        const e = new Error("EC-NOT-FOUND");
        expect(saveFailure(e)).toBe(e);
    });
});

describe("moveSaved", () => {
    const move = {
        from: "effort:e1",
        label: "Design one",
        text: "Save an approved design",
        at: { x: 5, y: 6 },
        project: "arcterm",
    };

    it("asks the picker at the point, leaving out the initiative the chunk is in, then moves and toasts", async () => {
        hoisted.pickInitiative.mockResolvedValue("effort:e2");
        hoisted.moveLaterChunk.mockResolvedValue({ title: "Logging" });
        await moveSaved({ ...move, model });
        expect(hoisted.pickInitiative).toHaveBeenCalledWith({
            mode: "move",
            at: { x: 5, y: 6 },
            project: "arcterm",
            excluding: ["effort:e1"],
        });
        expect(hoisted.moveLaterChunk).toHaveBeenCalledWith("effort:e1", "Design one", "effort:e2");
        const toast = hoisted.pushToast.mock.calls[0][0];
        expect(toast).toMatchObject({ title: "Moved to Logging", message: "Save an approved design" });
        toast.action.run();
        expect(hoisted.openAddress).toHaveBeenCalledWith(model, "effort:e2");
    });

    it("moves nothing when the picker is closed with no pick", async () => {
        hoisted.pickInitiative.mockResolvedValue(null);
        await moveSaved(move);
        expect(hoisted.moveLaterChunk).not.toHaveBeenCalled();
        expect(hoisted.pushToast).not.toHaveBeenCalled();
    });

    it("toasts a failed move", async () => {
        hoisted.pickInitiative.mockResolvedValue("effort:e2");
        hoisted.moveLaterChunk.mockRejectedValue(new Error("EC-NOT-FOUND"));
        await moveSaved(move);
        expect(hoisted.pushToast).toHaveBeenCalledWith(
            expect.objectContaining({ title: "Couldn't move it", message: "EC-NOT-FOUND", level: "error" })
        );
    });
});

describe("pushSaved", () => {
    it("shows the toast, and its Move to… opens the picker where the button was pressed", async () => {
        hoisted.pushToast.mockReturnValue(7);
        hoisted.pickInitiative.mockResolvedValue(null);
        expect(pushSaved(saved({ undo: vi.fn() }))).toBe(7);
        const toast = hoisted.pushToast.mock.calls[0][0];
        toast.alt.run({ x: 40, y: 50 });
        await settle();
        expect(hoisted.pickInitiative).toHaveBeenCalledWith(
            expect.objectContaining({ mode: "move", at: { x: 40, y: 50 }, excluding: ["effort:e1"] })
        );
    });

    it("opens the picker at the window's corner when Move to… was run with no point", async () => {
        hoisted.pickInitiative.mockResolvedValue(null);
        pushSaved(saved());
        hoisted.pushToast.mock.calls[0][0].action.run();
        await settle();
        expect(hoisted.pickInitiative.mock.calls[0][0].at).toEqual({ x: 976, y: 776 });
    });
});
