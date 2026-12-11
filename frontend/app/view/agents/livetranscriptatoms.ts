// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Leaf module owning the open transcript streams' state and the per-id read slices derived from it (atomFamily +
// selectAtom). The chunk writer (livetranscript.ts) keeps each stream's retained lines; what is drawn from them (the
// entries, the task list, the image paste numbers) is projected when something reads it, once per chunk: a chunk makes
// a new lines array, and each projection is kept by that array. Projecting when the chunk landed cost 20 to 90 ms per
// chunk on a long session (2026-12-11, a 4,000-line window holding 12 MB of JSON), for every working agent, while the
// Agent surface reads none of it. Per-id slices let one agent's chunk re-render only that card: the writer spreads the
// whole map and replaces only [id], so an unchanged id keeps its exact object and selectAtom's Object.is skips it.
//
// This module must not import from ./livetranscript (that file imports the atoms and dropLiveId from here instead, to
// avoid a cycle).

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type Atom, type PrimitiveAtom } from "jotai";
import { atomFamily, selectAtom } from "jotai/utils";
import type { AgentEntry, CardTask } from "./agentsviewmodel";
import { imagePasteNumbers, samePasteNumbers } from "./imagepasteids";
import type { TranscriptProjector } from "./transcriptregistry";

/** One open stream's retained window and how to read it. */
export interface LiveLines {
    // a fresh array each chunk, never changed after: the projections are kept by it
    lines: readonly string[];
    projector: TranscriptProjector;
    // whether the lines can carry Claude Code's numbered image pastes (every runtime but pi)
    pastes: boolean;
}

// what livetranscript.ts writes on each chunk
export const liveLinesByIdAtom = atom<Record<string, LiveLines>>({}) as PrimitiveAtom<Record<string, LiveLines>>;
export const lastActivityByIdAtom = atom<Record<string, number>>({}) as PrimitiveAtom<Record<string, number>>;

const EMPTY_ENTRIES: AgentEntry[] = [];
const projectedEntries = new WeakMap<readonly string[], AgentEntry[]>();
const projectedTasks = new WeakMap<readonly string[], { tasks: CardTask[] | undefined }>();
const projectedPastes = new WeakMap<readonly string[], Map<string, number>>();

function entriesOf(src: LiveLines | undefined): AgentEntry[] {
    if (src == null) {
        return EMPTY_ENTRIES;
    }
    let entries = projectedEntries.get(src.lines);
    if (entries == null) {
        entries = src.projector.project(src.lines as string[]);
        projectedEntries.set(src.lines, entries);
    }
    return entries;
}

function tasksOf(src: LiveLines | undefined): CardTask[] | undefined {
    if (src?.projector.extractTasks == null) {
        return undefined;
    }
    let hit = projectedTasks.get(src.lines);
    if (hit == null) {
        hit = { tasks: src.projector.extractTasks(src.lines as string[]) };
        projectedTasks.set(src.lines, hit);
    }
    return hit.tasks;
}

function pastesOf(src: LiveLines): Map<string, number> {
    let pastes = projectedPastes.get(src.lines);
    if (pastes == null) {
        pastes = imagePasteNumbers(src.lines);
        projectedPastes.set(src.lines, pastes);
    }
    return pastes;
}

const linesFamily = atomFamily((id: string) => selectAtom(liveLinesByIdAtom, (m) => m[id]));
const entriesFamily = atomFamily((id: string) => atom((get) => entriesOf(get(linesFamily(id)))));
const activityFamily = atomFamily((id: string) => selectAtom(lastActivityByIdAtom, (m) => m[id]));
// the latest task list found (the card's task chip); a window the list has scrolled out of keeps the last one read
const tasksFamily = atomFamily((id: string) => {
    let last: CardTask[] | undefined;
    return atom((get) => {
        const tasks = tasksOf(get(linesFamily(id)));
        if (tasks !== undefined) {
            last = tasks;
        }
        return last;
    });
});
// each pasted image file's [Image #N] (imagepasteids.ts; Uploads names its pastes by it): a new map only when a number
// is new, so a chunk does not re-render the Uploads rail for nothing
const imagePastesFamily = atomFamily((id: string) => {
    let last: ReadonlyMap<string, number> | undefined;
    return atom((get) => {
        const src = get(linesFamily(id));
        if (src == null || !src.pastes) {
            return undefined;
        }
        const pastes = pastesOf(src);
        if (pastes.size > 0 && !samePasteNumbers(last, pastes)) {
            last = pastes;
        }
        return last;
    });
});

// every open stream's entries: projects each stream a chunk came for since the last read
export const liveEntriesByIdAtom: Atom<Record<string, AgentEntry[]>> = atom((get) => {
    const out: Record<string, AgentEntry[]> = {};
    for (const [id, src] of Object.entries(get(liveLinesByIdAtom))) {
        out[id] = entriesOf(src);
    }
    return out;
});

// every open stream's task list, for the streams that have one
export const tasksByIdAtom: Atom<Record<string, CardTask[]>> = atom((get) => {
    const out: Record<string, CardTask[]> = {};
    for (const id of Object.keys(get(liveLinesByIdAtom))) {
        const tasks = get(tasksFamily(id));
        if (tasks !== undefined) {
            out[id] = tasks;
        }
    }
    return out;
});

function sameSet(a: Set<string>, b: Set<string>): boolean {
    return a.size === b.size && [...a].every((id) => b.has(id));
}

// ids whose stream has at least one entry; changes only when an id gains or loses its first entry, so a
// chunk on an already-narrating card does not re-render a whole-grid subscriber
export const idsWithEntriesAtom: Atom<Set<string>> = selectAtom(
    liveEntriesByIdAtom,
    (m) => new Set(Object.keys(m).filter((id) => m[id].length > 0)),
    sameSet
);

export const entriesAtomFor = (id: string): Atom<AgentEntry[]> => entriesFamily(id);
export const activityAtomFor = (id: string): Atom<number | undefined> => activityFamily(id);
export const tasksAtomFor = (id: string): Atom<CardTask[] | undefined> => tasksFamily(id);
export const imagePastesAtomFor = (id: string): Atom<ReadonlyMap<string, number> | undefined> => imagePastesFamily(id);

type Store = Pick<typeof globalStore, "get" | "set">;

/** One stream's entries, for a reader outside React; undefined while no stream is open for the id. */
export function liveEntriesFor(id: string, store: Pick<Store, "get"> = globalStore): AgentEntry[] | undefined {
    const src = store.get(liveLinesByIdAtom)[id];
    return src == null ? undefined : entriesOf(src);
}

function dropFromMap<T>(store: Store, mapAtom: PrimitiveAtom<Record<string, T>>, id: string): void {
    const cur = store.get(mapAtom);
    if (id in cur) {
        const next = { ...cur };
        delete next[id];
        store.set(mapAtom, next);
    }
}

// Clear an id from the stream maps on stream stop (unbounded retention otherwise) and drop its atomFamily entries so
// the derived-atom cache stays bounded too.
export function dropLiveId(id: string, store: Store = globalStore): void {
    dropFromMap(store, liveLinesByIdAtom, id);
    dropFromMap(store, lastActivityByIdAtom, id);
    linesFamily.remove(id);
    entriesFamily.remove(id);
    activityFamily.remove(id);
    tasksFamily.remove(id);
    imagePastesFamily.remove(id);
}
