// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: the RAM an agent row in the sidebar shows (Settings → Appearance → Agent sidebar → RAM). Where the Resource
// Manager runs (Windows) it is the agent's job in its 2-second snapshot: the agent, its plumbing and every command it
// runs. Elsewhere it is the Consumers reading's figure for its block, which agentramstore.ts polls while the field is on.
// agentramstore.ts feeds it; rowcols.ts words it and agenttree.tsx draws it.

// the Resource Manager's own group (arcterm's processes), never an agent's
const ARC_KEY = "arc";

/** The bytes an agent's processes hold, or null when no reading names it (no process yet, asleep, not measured). */
export function agentRamBytes(
    blockId: string | undefined,
    snap: ResMonSnapshotData | null,
    consumers: CommandGetConsumersRtnData | null
): number | null {
    if (blockId == null || blockId === "") {
        return null;
    }
    if (snap?.supported) {
        const g = snap.groups.find((x) => x.key !== ARC_KEY && x.ownerid === blockId);
        return g != null && g.mem >= 0 ? g.mem : null;
    }
    const c = consumers?.agents?.find((a) => a.blockid === blockId);
    return c?.rambytes != null && c.rambytes >= 0 ? c.rambytes : null;
}

/** The bytes one of an agent's shell tasks holds: the process claude started for it and everything it runs, the
 * commands Git Bash started out of the agent's job included (pkg/resmon shelltaskmem.go). It is matched as Stop matches
 * it (ResMonKillShellTask): a PowerShell task by its id, a Bash one by its command, the start nearest `startMs`
 * winning. Null off Windows (no Resource Manager), before a snapshot names it, or once it ended. */
export function bgTaskRamBytes(
    blockId: string | undefined,
    task: { taskId?: string; command?: string; startMs?: number },
    snap: ResMonSnapshotData | null
): number | null {
    if (blockId == null || blockId === "" || !snap?.supported) {
        return null;
    }
    const tasks = snap.groups.find((x) => x.key !== ARC_KEY && x.ownerid === blockId)?.tasks ?? [];
    let hit = task.taskId ? tasks.find((t) => t.taskid === task.taskId) : undefined;
    if (hit == null && task.command) {
        const start = task.startMs ?? 0;
        for (const t of tasks) {
            const nearer = hit == null || Math.abs(t.createts - start) < Math.abs(hit.createts - start);
            if (t.command === task.command && nearer) {
                hit = t;
            }
        }
    }
    return hit != null && hit.mem >= 0 ? hit.mem : null;
}

/** The bytes an agent's row shows: what its processes hold (agentRamBytes) less the shell tasks listed as rows of
 * their own under it, which each show theirs (bgTaskRamBytes), so the row and those rows never count a task twice. A
 * command no row lists (a foreground one) stays in. Where no snapshot names tasks it is the whole reading. */
export function agentOwnRamBytes(
    blockId: string | undefined,
    shownTasks: { taskId?: string; command?: string; startMs?: number }[],
    snap: ResMonSnapshotData | null,
    consumers: CommandGetConsumersRtnData | null
): number | null {
    const all = agentRamBytes(blockId, snap, consumers);
    if (all == null) {
        return null;
    }
    let own = all;
    for (const t of shownTasks) {
        own -= bgTaskRamBytes(blockId, t, snap) ?? 0;
    }
    return Math.max(0, own);
}

/** The bytes a run's tabs hold together (its lead, workers, reviewers and stage sessions): the sum of the figures the
 * readings name, or null when they name none of them. A tab no reading names adds nothing. */
export function runRamBytes(
    blockIds: string[],
    snap: ResMonSnapshotData | null,
    consumers: CommandGetConsumersRtnData | null
): number | null {
    let sum: number | null = null;
    for (const id of blockIds) {
        const bytes = agentRamBytes(id, snap, consumers);
        if (bytes != null) {
            sum = (sum ?? 0) + bytes;
        }
    }
    return sum;
}

/** Whether the rows need the Consumers reading polled: the field is on and the snapshot says the Resource Manager does
 * not run here. Before the first snapshot it is not known yet, so nothing polls. */
export function needsConsumersPoll(ramOn: boolean, snap: ResMonSnapshotData | null): boolean {
    return ramOn && snap != null && !snap.supported;
}
