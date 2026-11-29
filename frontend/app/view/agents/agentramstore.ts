// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The RAM each agent row shows (agentram.ts, worded by rowcols.ts), one derived atom per block so a row redraws only
// when its own reading changes, not on every 2-second snapshot. Where the Resource Manager does not run, the Consumers
// reading stands in: useAgentRamPoll reads it every AGENT_RAM_POLL_MS while the tree is up and the field is on.

import { resmonSnapshotAtom } from "@/app/cockpit/resmonstore";
import { atom, useAtomValue, type Atom, type Getter } from "jotai";
import { useEffect } from "react";
import { agentOwnRamBytes, agentRamBytes, bgTaskRamBytes, needsConsumersPoll, runRamBytes } from "./agentram";
import { consumersReadingAtom, loadConsumers } from "./consumersstore";
import { ramReading, sameRamReading, type RamReading } from "./rowcols";
import { rowFieldsAtom } from "./rowfieldsstore";

export const AGENT_RAM_POLL_MS = 10_000;

// a reading atom that hands back its last object while the words stay the same, so a row reading it is not redrawn
function readingAtom(bytesOf: (get: Getter) => number | null): Atom<RamReading | null> {
    let last: RamReading | null = null;
    return atom((get) => {
        const next = ramReading(bytesOf(get));
        if (!sameRamReading(last, next)) {
            last = next;
        }
        return last;
    });
}

const ramAtoms = new Map<string, Atom<RamReading | null>>();

/** The RAM reading of the agent whose terminal is blockId, or null while no reading names it. */
export function agentRamAtom(blockId: string | undefined): Atom<RamReading | null> {
    const key = blockId ?? "";
    let a = ramAtoms.get(key);
    if (a == null) {
        a = readingAtom((get) => agentRamBytes(key, get(resmonSnapshotAtom), get(consumersReadingAtom).data));
        ramAtoms.set(key, a);
    }
    return a;
}

type TaskRef = { toolUseId: string; taskId?: string; command?: string; startMs?: number };

const ownRamAtoms = new Map<string, Atom<RamReading | null>>();

/** The RAM reading an agent's row shows: its own, less the shell tasks listed as rows under it (agentOwnRamBytes).
 * Keyed by its block and the listed tasks' tool-use ids, which name a task whose id, command and start never change. */
export function agentOwnRamAtom(blockId: string | undefined, shownTasks: TaskRef[]): Atom<RamReading | null> {
    if (shownTasks.length === 0) {
        return agentRamAtom(blockId);
    }
    const key = `${blockId ?? ""}\u0000${shownTasks.map((t) => t.toolUseId).join(",")}`;
    let a = ownRamAtoms.get(key);
    if (a == null) {
        const tasks = shownTasks.map(({ taskId, command, startMs }) => ({ taskId, command, startMs }));
        a = readingAtom((get) =>
            agentOwnRamBytes(blockId, tasks, get(resmonSnapshotAtom), get(consumersReadingAtom).data)
        );
        ownRamAtoms.set(key, a);
    }
    return a;
}

const taskRamAtoms = new Map<string, Atom<RamReading | null>>();

/** The RAM reading of one of an agent's background shell tasks (bgTaskRamBytes), or null while no snapshot names it.
 * A task's id, command and start never change, so the atom is keyed by the agent's block and the task's tool-use id. */
export function bgTaskRamAtom(
    blockId: string | undefined,
    task: { toolUseId: string; taskId?: string; command?: string; startMs?: number }
): Atom<RamReading | null> {
    const key = `${blockId ?? ""}\u0000${task.toolUseId}`;
    let a = taskRamAtoms.get(key);
    if (a == null) {
        const { taskId, command, startMs } = task;
        a = readingAtom((get) => bgTaskRamBytes(blockId, { taskId, command, startMs }, get(resmonSnapshotAtom)));
        taskRamAtoms.set(key, a);
    }
    return a;
}

const runRamAtoms = new Map<string, Atom<RamReading | null>>();

/** The RAM reading of a run's tabs together, by the terminals they hold (`blockKey`: their block ids joined by ","),
 * or null while no reading names any of them. */
export function runRamAtom(blockKey: string): Atom<RamReading | null> {
    let a = runRamAtoms.get(blockKey);
    if (a == null) {
        const ids = blockKey === "" ? [] : blockKey.split(",");
        a = readingAtom((get) => runRamBytes(ids, get(resmonSnapshotAtom), get(consumersReadingAtom).data));
        runRamAtoms.set(blockKey, a);
    }
    return a;
}

// a boolean, so the tree that reads it is not redrawn by every snapshot
const pollNeededAtom = atom((get) => needsConsumersPoll(get(rowFieldsAtom).ram, get(resmonSnapshotAtom)));

/** Keeps the Consumers reading fresh for the rows where the Resource Manager does not run (macOS). */
export function useAgentRamPoll(): void {
    const poll = useAtomValue(pollNeededAtom);
    useEffect(() => {
        if (!poll) {
            return;
        }
        void loadConsumers();
        const timer = setInterval(() => {
            if (!document.hidden) {
                void loadConsumers();
            }
        }, AGENT_RAM_POLL_MS);
        return () => clearInterval(timer);
    }, [poll]);
}
