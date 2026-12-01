// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";
import { NoteAutosaver, type NoteSaveIO } from "./noteautosave";

function io(over: Partial<NoteSaveIO> = {}) {
    return {
        add: vi.fn(async () => "new-id"),
        update: vi.fn(async () => {}),
        ...over,
    };
}

describe("NoteAutosaver", () => {
    it("adds a new note on its first write and updates that id after", async () => {
        const w = io();
        const s = new NoteAutosaver(w, null, "");
        s.edit("Title\nbody");
        expect(await s.flush()).toBeNull();
        expect(w.add).toHaveBeenCalledWith({ title: "Title", body: "body" });
        expect(s.id).toBe("new-id");
        s.edit("Title\nbody two");
        await s.flush();
        expect(w.update).toHaveBeenCalledWith("new-id", { title: "Title", body: "body two" });
        expect(w.add).toHaveBeenCalledTimes(1);
    });

    it("writes nothing for a blank box or an unchanged note", async () => {
        const w = io();
        const fresh = new NoteAutosaver(w, null, "");
        fresh.edit("   \n  ");
        expect(fresh.pending()).toBe(false);
        await fresh.flush();
        const opened = new NoteAutosaver(w, "a", "A\nb");
        expect(opened.pending()).toBe(false);
        opened.edit("A\nb\n\n");
        expect(opened.pending()).toBe(false);
        await opened.flush();
        expect(w.add).not.toHaveBeenCalled();
        expect(w.update).not.toHaveBeenCalled();
    });

    it("never adds twice when edits arrive during the first add", async () => {
        let release!: () => void;
        const w = io({ add: vi.fn(() => new Promise<string>((r) => (release = () => r("n1")))) });
        const s = new NoteAutosaver(w, null, "");
        s.edit("one");
        const first = s.flush();
        // typed while the add is out
        await vi.waitFor(() => expect(w.add).toHaveBeenCalled());
        s.edit("one two");
        const second = s.flush();
        release();
        await Promise.all([first, second]);
        expect(w.add).toHaveBeenCalledTimes(1);
        expect(w.update).toHaveBeenCalledWith("n1", { title: "one two", body: "" });
    });

    it("keeps the text pending and names the error when a write fails, and a later flush retries", async () => {
        const states: unknown[] = [];
        const update = vi.fn().mockRejectedValueOnce(new Error("note gone")).mockResolvedValue(undefined);
        const s = new NoteAutosaver(io({ update }), "a", "A", (st) => states.push(st));
        s.edit("A changed");
        const err = await s.flush();
        expect((err as Error).message).toBe("note gone");
        expect(s.pending()).toBe(true);
        expect(states.at(-1)).toEqual({ saving: false, error: "note gone" });
        expect(await s.flush()).toBeNull();
        expect(s.pending()).toBe(false);
        expect(states.at(-1)).toEqual({ saving: false, error: null });
    });
});
