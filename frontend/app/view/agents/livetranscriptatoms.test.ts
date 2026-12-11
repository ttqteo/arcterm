// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { createStore } from "jotai";
import { describe, expect, it } from "vitest";
import { lastActivityByIdAtom, liveEntriesByIdAtom, tasksByIdAtom } from "./livetranscript";
import {
    dropLiveId,
    entriesAtomFor,
    imagePastesAtomFor,
    liveEntriesFor,
    liveLinesByIdAtom,
    tasksAtomFor,
    type LiveLines,
} from "./livetranscriptatoms";

// a projector that counts its calls: one message naming the window's last line
function counting() {
    const calls: string[][] = [];
    const projector = {
        project: (lines: string[]) => {
            calls.push(lines);
            return [{ kind: "message", index: 0, text: lines.at(-1) ?? "" } as any];
        },
        extractTasks: (lines: string[]) =>
            lines.includes("todo") ? [{ text: `todo at ${lines.length}`, done: false } as any] : undefined,
    };
    return { calls, projector };
}

const live = (lines: string[], projector: LiveLines["projector"], pastes = true): LiveLines => ({
    lines,
    projector,
    pastes,
});

// the two user records Claude Code writes for a prompt with pasted image #n: the prompt's numbers, then its companion
// naming the file (imagepasteids.ts)
const paste = (prompt: string, n: number): string[] => [
    JSON.stringify({ type: "user", promptId: prompt, imagePasteIds: [n] }),
    JSON.stringify({
        type: "user",
        promptId: prompt,
        isMeta: true,
        message: { content: [{ type: "text", text: `[Image: source: C:\\tmp\\paste-${n}.png]` }] },
    }),
];

describe("per-id atom slices", () => {
    it("reads the id's slice and is referentially stable when an unrelated id changes", () => {
        const store = createStore();
        const { calls, projector } = counting();
        store.set(liveLinesByIdAtom, { a: live(["hi"], projector), b: live([], projector) });
        const aAtom = entriesAtomFor("a");
        const before = store.get(aAtom);
        // a chunk for b only: a new whole-map object, a's lines unchanged
        store.set(liveLinesByIdAtom, { ...store.get(liveLinesByIdAtom), b: live(["x"], projector) });
        const after = store.get(aAtom);
        expect(after).toBe(before);
        expect(calls.filter((l) => l[0] === "hi")).toHaveLength(1);
    });

    it("projects a window when read, once, whichever way it is read", () => {
        const store = createStore();
        const { calls, projector } = counting();
        store.set(liveLinesByIdAtom, { a: live(["one", "two"], projector) });
        expect(calls).toHaveLength(0);
        const slice = store.get(entriesAtomFor("a"));
        expect(store.get(liveEntriesByIdAtom).a).toBe(slice);
        expect(liveEntriesFor("a", store)).toBe(slice);
        expect(calls).toHaveLength(1);
        expect(liveEntriesFor("nobody", store)).toBeUndefined();
    });

    it("keeps the last task list while the window holds none", () => {
        const store = createStore();
        const { projector } = counting();
        store.set(liveLinesByIdAtom, { t: live(["x"], projector) });
        expect(store.get(tasksAtomFor("t"))).toBeUndefined();
        expect("t" in store.get(tasksByIdAtom)).toBe(false);
        store.set(liveLinesByIdAtom, { t: live(["x", "todo"], projector) });
        const list = store.get(tasksAtomFor("t"));
        expect(list).toEqual([{ text: "todo at 2", done: false }]);
        // the list scrolled out of the window: the last one read stays
        store.set(liveLinesByIdAtom, { t: live(["y"], projector) });
        expect(store.get(tasksAtomFor("t"))).toBe(list);
        expect(store.get(tasksByIdAtom).t).toBe(list);
    });

    it("hands back the same paste numbers until one is new, and none for pi", () => {
        const store = createStore();
        const { projector } = counting();
        store.set(liveLinesByIdAtom, { c: live(paste("p1", 1), projector), p: live(paste("p1", 1), projector, false) });
        const first = store.get(imagePastesAtomFor("c"));
        expect(first).toEqual(new Map([["c:/tmp/paste-1.png", 1]]));
        expect(store.get(imagePastesAtomFor("p"))).toBeUndefined();
        // a chunk with no new paste: the same map
        store.set(liveLinesByIdAtom, {
            ...store.get(liveLinesByIdAtom),
            c: live([...paste("p1", 1), "{}"], projector),
        });
        expect(store.get(imagePastesAtomFor("c"))).toBe(first);
        // a new paste: a new map
        store.set(liveLinesByIdAtom, {
            ...store.get(liveLinesByIdAtom),
            c: live([...paste("p1", 1), ...paste("p2", 2)], projector),
        });
        expect(store.get(imagePastesAtomFor("c"))?.get("c:/tmp/paste-2.png")).toBe(2);
    });

    it("dropLiveId removes the id from the stream maps and clears its atomFamily entry", () => {
        const store = createStore();
        const { projector } = counting();
        store.set(liveLinesByIdAtom, { a: live(["x"], projector), b: live(["y"], projector) });
        store.set(lastActivityByIdAtom, { a: 1, b: 2 });
        const before = entriesAtomFor("a");
        dropLiveId("a", store);
        expect("a" in store.get(liveLinesByIdAtom)).toBe(false);
        expect("a" in store.get(liveEntriesByIdAtom)).toBe(false);
        expect("a" in store.get(lastActivityByIdAtom)).toBe(false);
        expect("b" in store.get(liveEntriesByIdAtom)).toBe(true);
        expect("b" in store.get(lastActivityByIdAtom)).toBe(true);
        // atomFamily returns the same instance for a given id until .remove() is called; a fresh
        // instance here proves dropLiveId actually cleared the family cache for "a".
        const after = entriesAtomFor("a");
        expect(after).not.toBe(before);
    });
});
