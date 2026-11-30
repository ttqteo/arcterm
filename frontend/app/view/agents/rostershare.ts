// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Keeping the roster's objects across recomputes. The roster is derived again on every status, usage and ask event of
// any agent, and each recompute builds every agent anew, so every reader of the roster saw a change in all of them.
// Here an agent whose content did not change keeps the object it had, and a roster in which none changed keeps its
// array, so a reader that compares by identity (a jotai subscription, a memo, a selectAtom) sees only what moved.

import { atom, useAtomValue, type Atom } from "jotai";
import { selectAtom } from "jotai/utils";
import { useMemo } from "react";
import type { AgentVM } from "./agentsviewmodel";

/** Pure: two values hold the same data (plain objects, arrays, Maps, Sets and primitives; undefined fields count as
 *  absent). */
export function sameData(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) {
        return true;
    }
    if (typeof a !== "object" || typeof b !== "object" || a == null || b == null) {
        return false;
    }
    if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
            return false;
        }
        return a.every((v, i) => sameData(v, b[i]));
    }
    if (a instanceof Map || b instanceof Map) {
        if (!(a instanceof Map) || !(b instanceof Map) || a.size !== b.size) {
            return false;
        }
        for (const [k, v] of a) {
            if (!b.has(k) || !sameData(v, b.get(k))) {
                return false;
            }
        }
        return true;
    }
    if (a instanceof Set || b instanceof Set) {
        if (!(a instanceof Set) || !(b instanceof Set) || a.size !== b.size) {
            return false;
        }
        for (const v of a) {
            if (!b.has(v)) {
                return false;
            }
        }
        return true;
    }
    return sameFields(a as Record<string, unknown>, b as Record<string, unknown>, NO_KEYS);
}

const NO_KEYS: ReadonlySet<string> = new Set();

function sameFields(a: Record<string, unknown>, b: Record<string, unknown>, skip: ReadonlySet<string>): boolean {
    for (const k of Object.keys(a)) {
        if (!skip.has(k) && !sameData(a[k], b[k])) {
            return false;
        }
    }
    for (const k of Object.keys(b)) {
        if (!skip.has(k) && a[k] === undefined && b[k] !== undefined) {
            return false;
        }
    }
    return true;
}

// activeMs and blockedMs are ages read off the clock at recompute time, so they differ on every recompute. Every
// label made of them counts whole minutes (formatAge), so an agent keeps its object until its age reaches the next one.
const AGES: ReadonlySet<string> = new Set(["activeMs", "blockedMs"]);
const MINUTE_MS = 60_000;

function sameMinute(a: number | undefined, b: number | undefined): boolean {
    return a == null || b == null ? a == b : Math.floor(a / MINUTE_MS) === Math.floor(b / MINUTE_MS);
}

/** Pure: the two hold the same agent as a reader would draw it: every field equal, the ages to the minute. */
export function sameAgent(a: AgentVM, b: AgentVM): boolean {
    return (
        a === b ||
        (sameMinute(a.activeMs, b.activeMs) &&
            sameMinute(a.blockedMs, b.blockedMs) &&
            sameFields(a as unknown as Record<string, unknown>, b as unknown as Record<string, unknown>, AGES))
    );
}

/** Pure: next, with each agent that did not change since prev replaced by prev's object (matched by id), and prev
 *  itself when none changed and the order is the same. */
export function shareRoster(prev: AgentVM[] | undefined, next: AgentVM[]): AgentVM[] {
    if (prev == null || prev === next) {
        return next;
    }
    const byId = new Map(prev.map((a) => [a.id, a]));
    let same = prev.length === next.length;
    const out = next.map((agent, i) => {
        const kept = byId.get(agent.id);
        const shared = kept != null && sameAgent(kept, agent) ? kept : agent;
        if (shared !== prev[i]) {
            same = false;
        }
        return shared;
    });
    return same ? prev : out;
}

// What a row draws of its agent and nothing above the row reads: the line of what it is doing, how long it has been
// at it, and its token and limit readings. An event that changes only these moves no row, so the tree that lays the
// rows out need not be built again for it.
const ROW_ONLY: ReadonlySet<string> = new Set(["activity", "activeMs", "blockedMs", "stateSince", "usage"]);

/** Pure: the two rosters lay out the same tree: the same agents in the same order, equal in every field but the ones
 *  only a row draws (ROW_ONLY). */
export function sameRosterShape(a: AgentVM[], b: AgentVM[]): boolean {
    if (a === b) {
        return true;
    }
    if (a.length !== b.length) {
        return false;
    }
    return a.every(
        (agent, i) =>
            agent === b[i] ||
            sameFields(
                agent as unknown as Record<string, unknown>,
                b[i] as unknown as Record<string, unknown>,
                ROW_ONLY
            )
    );
}

/** source, keeping its last value's objects wherever share finds them unchanged. The memory is the atom's own: one
 *  store reads it, as everywhere in the app. */
export function sharedAtom<T>(source: Atom<T>, share: (prev: T | undefined, next: T) => T): Atom<T> {
    let last: T | undefined;
    return atom((get) => {
        last = share(last, get(source));
        return last;
    });
}

/** Pure: prev when it holds the same data as next, else next (for sharedAtom). */
export function keepSameData<T>(prev: T | undefined, next: T): T {
    return prev !== undefined && sameData(prev, next) ? prev : next;
}

/** The roster's current object for the agent a view was laid out from. A view that lays agents out (the Agent tree, the
 *  Agent surface) reads the roster by its shape (sameRosterShape), so the agents it hands down may be behind in what
 *  only a row draws: each reader of those takes its agent through here, and is drawn again when that one agent
 *  changes. An agent the roster does not hold (a terminal, an ended worker read from its transcript) is the one handed
 *  in. */
export function useLiveAgent<T extends AgentVM | undefined>(model: { agentsAtom: Atom<AgentVM[]> }, laidOut: T): T {
    const id = laidOut?.id;
    const agentsAtom = model.agentsAtom;
    const current = useAtomValue(
        useMemo(
            () => selectAtom(agentsAtom, (list) => (id == null ? undefined : list.find((a) => a.id === id))),
            [agentsAtom, id]
        )
    );
    return (current as T | undefined) ?? laidOut;
}
