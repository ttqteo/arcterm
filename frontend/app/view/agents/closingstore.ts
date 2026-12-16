// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The tabs whose close was asked for. wavesrv takes 0.25 s to close one (0.4 s at the 90th percentile over 197 closes,
// 2026-12-16), and the row used to stand still until it answered; then the next agent's Chat drew in one go on top of that.
// Now a tab leaves the cockpit at the press and wavesrv closes it behind: closeTabLogged hides it first, and shows it
// again when the close fails. It is hidden in two writes:
//  - leavingTabsAtom, urgent: the Agent tree alone reads it, so the row goes in the next frame;
//  - hiddenTabsAtom, in a transition: the roster reads it (liveagents.ts), and the Agent surface hands the centre to the
//    next agent. The closed agent stays on screen while React draws that one, as in a switch (focusswitch.ts), so keys
//    and clicks are answered meanwhile.
// A closed tab's id stays in both: wavesrv never gives it out again, and the roster can list the tab a moment longer.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { startTransition } from "react";

const NONE: ReadonlySet<string> = new Set();

export const leavingTabsAtom = atom(NONE) as PrimitiveAtom<ReadonlySet<string>>;
export const hiddenTabsAtom = atom(NONE) as PrimitiveAtom<ReadonlySet<string>>;

// the closes wavesrv has not answered yet, and who waits for each
const running = new Map<string, (() => void)[]>();

/** Pure: `set` with `ids` in it; `set` itself when they all are. */
export function withIds(set: ReadonlySet<string>, ids: readonly string[]): ReadonlySet<string> {
    return ids.every((id) => set.has(id)) ? set : new Set([...set, ...ids]);
}

/** Pure: `set` without `ids`; `set` itself when none is in it. */
export function withoutIds(set: ReadonlySet<string>, ids: readonly string[]): ReadonlySet<string> {
    return ids.some((id) => set.has(id)) ? new Set([...set].filter((id) => !ids.includes(id))) : set;
}

/** Pure: `list` without the items in `gone`; `list` itself when it holds none of them, so its readers see no change. */
export function withoutTabs<T extends { id: string }>(list: T[], gone: ReadonlySet<string>): T[] {
    return gone.size > 0 && list.some((x) => gone.has(x.id)) ? list.filter((x) => !gone.has(x.id)) : list;
}

function settle(id: string): void {
    const waiters = running.get(id) ?? [];
    running.delete(id);
    waiters.forEach((done) => done());
}

/** These tabs are closing: they leave the cockpit now. A batch names all of its tabs at once, so they go together though
 *  wavesrv closes them one by one. */
export function hideClosing(ids: readonly string[]): void {
    for (const id of ids) {
        if (!running.has(id)) {
            running.set(id, []);
        }
    }
    globalStore.set(leavingTabsAtom, withIds(globalStore.get(leavingTabsAtom), ids));
    startTransition(() => {
        globalStore.set(hiddenTabsAtom, withIds(globalStore.get(hiddenTabsAtom), ids));
    });
}

/** wavesrv closed this tab. */
export function noteTabClosed(id: string): void {
    settle(id);
}

/** These tabs did not close: they come back. */
export function showAgain(ids: readonly string[]): void {
    globalStore.set(leavingTabsAtom, withoutIds(globalStore.get(leavingTabsAtom), ids));
    globalStore.set(hiddenTabsAtom, withoutIds(globalStore.get(hiddenTabsAtom), ids));
    ids.forEach(settle);
}

/** Whether wavesrv is still closing this tab. */
export function isClosing(id: string): boolean {
    return running.has(id);
}

/** Settles once wavesrv has answered this tab's close, either way; at once when it is not closing. */
export function closeAnswered(id: string): Promise<void> {
    const waiters = running.get(id);
    return waiters == null ? Promise.resolve() : new Promise((resolve) => waiters.push(resolve));
}
