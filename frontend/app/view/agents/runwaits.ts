// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Whose a run's wait is. A run that waits (a gate, a blocked task, a held land, an escalation) was started by a session,
// the run's origin (`wsh runs start`, the tab in AttentionItem.origintabid). That session is the next hop before you: while it
// works it has the wait, and what interrupts you (the taskbar flash, the pet's bubble, the OS notice) comes only once it
// cannot take it. The in-app lists (the Needs-you strip, the Brief, the palette, the badges) keep showing every wait,
// since a list that hid a real wait would lie about what is open; only the outward list this module makes is gated.
//
// A run wait is an item with a run that is not an `ask`: an ask is an agent's own question and belongs to its card.
// waitOwner is the rule, pure. runWaitAtomsFor holds it over the attention list, the roster and the clock, with the two
// memories the rule needs: when a key was first seen, and which keys are yours for good.

import { atom, type Atom } from "jotai";
import type { AgentsViewModel } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import { attentionAtom } from "./attentionstore";
import { backgroundActivity } from "./bgactivity";
import { devRosterReadyAtom } from "./devmock";
import { snapshotOf, type NotifySnapshot } from "./notifyevents";
import { keepSameData, sharedAtom } from "./rostershare";
import { backgroundTasksByIdAtom } from "./subagentsstore";

// how long an idle origin that still watches background work keeps a wait before it comes to you
export const WAIT_HOLD_MS = 5 * 60_000;

// untilMs: when a wait held by an idle origin with background work comes to the person (first sight + 5 min);
// absent while the origin works, since no timer runs then
export type WaitOwner = { kind: "you" } | { kind: "origin"; tabId: string; name: string; untilMs?: number };

const YOU: WaitOwner = { kind: "you" };

/** Pure: a run's wait: an item with a run that is not an agent's own question. */
export function isRunWait(item: AttentionItem): boolean {
    return !!item.runid && item.kind !== "ask";
}

/** Pure: the owner of one run wait now. `origin` is the roster's agent for the item's origintabid (undefined when the
 *  run has none, or that tab is not in the roster); `originActivity` is that agent's background work
 *  (bgactivity.ts); `firstSeenMs` is when this item key was first seen and `yours` its sticky flag: once yours, it
 *  stays yours until the key leaves the list.
 *  - yours at once: no origin, an origin that is gone, asleep or asking, or one idle at its prompt with nothing
 *    running (it ended its turn with the wait open, so it will not act on it);
 *  - held while the origin works, with no timer;
 *  - held until first sight + WAIT_HOLD_MS while the origin is idle with background work, then yours. */
export function waitOwner(
    item: AttentionItem,
    origin: AgentVM | undefined,
    originActivity: "working" | "waiting" | null,
    firstSeenMs: number,
    yours: boolean,
    now: number
): WaitOwner {
    if (yours || !item.origintabid || origin == null || origin.sleeping != null || origin.state === "asking") {
        return YOU;
    }
    if (origin.state === "working") {
        return { kind: "origin", tabId: origin.id, name: origin.name };
    }
    if (originActivity == null) {
        return YOU;
    }
    const untilMs = firstSeenMs + WAIT_HOLD_MS;
    return now >= untilMs ? YOU : { kind: "origin", tabId: origin.id, name: origin.name, untilMs };
}

export interface RunWaitAtoms {
    // item key -> owner, for every run wait in attentionAtom once the roster is ready (other items are absent). Before
    // that a wait that names an origin is absent too: held with no owner. Ready is devmock.ts devRosterReadyAtom: the
    // roster seeded and, in a dev build, the fixture fetch settled, since until then the live roster stands in for the
    // fixture's and a fixture agent's wait would read its origin as gone.
    owners: Atom<ReadonlyMap<string, WaitOwner>>;
    // attentionAtom minus the run waits not (yet) yours; keeps its value while its content is unchanged
    outward: Atom<AttentionItem[]>;
}

function build(model: Pick<AgentsViewModel, "agentsAtom" | "structuralNowAtom">): RunWaitAtoms {
    // the memories live with the instance: when each run wait's key was first seen, and the keys that are yours for
    // good. Both are pruned when a key leaves the list, so the same key raised again is a new wait.
    const firstSeen = new Map<string, number>();
    const yours = new Set<string>();
    const computed = atom((get): ReadonlyMap<string, WaitOwner> => {
        const waits = get(attentionAtom).filter(isRunWait);
        const present = new Set(waits.map((i) => i.key));
        for (const key of [...firstSeen.keys()]) {
            if (!present.has(key)) {
                firstSeen.delete(key);
                yours.delete(key);
            }
        }
        const owners = new Map<string, WaitOwner>();
        if (waits.length === 0) {
            return owners;
        }
        const now = get(model.structuralNowAtom);
        const ready = get(devRosterReadyAtom);
        const roster = new Map(get(model.agentsAtom).map((a) => [a.id, a]));
        const tasks = get(backgroundTasksByIdAtom);
        for (const item of waits) {
            if (!firstSeen.has(item.key)) {
                firstSeen.set(item.key, now);
            }
            if (!ready && item.origintabid) {
                // every origin would read as gone, and the wait would turn yours for good
                continue;
            }
            const origin = item.origintabid ? roster.get(item.origintabid) : undefined;
            const activity = origin?.state === "idle" ? backgroundActivity(tasks[origin.id], null) : null;
            const owner = waitOwner(item, origin, activity, firstSeen.get(item.key)!, yours.has(item.key), now);
            if (owner.kind === "you") {
                yours.add(item.key);
            }
            owners.set(item.key, owner);
        }
        return owners;
    });
    const owners = sharedAtom(computed, keepSameData);
    const outward = sharedAtom(
        atom((get) => {
            const byKey = get(owners);
            return get(attentionAtom).filter((i) => !isRunWait(i) || byKey.get(i.key)?.kind === "you");
        }),
        keepSameData
    );
    return { owners, outward };
}

const instances = new WeakMap<object, RunWaitAtoms>();

/** One instance per model, so the poller, NotifySync and the cards view share one memory of first sight and of what
 *  is yours. */
export function runWaitAtomsFor(model: Pick<AgentsViewModel, "agentsAtom" | "structuralNowAtom">): RunWaitAtoms {
    let atoms = instances.get(model);
    if (atoms == null) {
        atoms = build(model);
        instances.set(model, atoms);
    }
    return atoms;
}

/** Pure: the snapshot NotifySync diffs. The list it holds is the outward one, which is not complete until both the
 *  first poll has landed and the roster is ready (devRosterReadyAtom, the gate runWaitAtomsFor holds waits on): a wait
 *  that names an origin is held without an owner until then, and one the person owns then appears in the list for the
 *  first time. Counting that as news would notify at every launch for each wait that was already there, so the list is
 *  a baseline until both have. */
export function outwardSnapshot(
    agents: readonly AgentVM[],
    outward: readonly AttentionItem[],
    attentionLoaded: boolean,
    rosterReady: boolean
): NotifySnapshot {
    return snapshotOf(agents, outward, attentionLoaded && rosterReady);
}
