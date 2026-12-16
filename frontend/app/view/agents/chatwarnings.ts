// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Chat has two warnings over its box: the account's usage limit (chatlimitstripview.tsx) and the context past the red
// line (chatcontextnudgeline.tsx). Together they took two rows, so while both are up the context line stands alone, since
// every turn pays for it, and its +1 opens the limit's row over it. Here is what the two tell each other, per agent.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";

// the limit warning's words, by the agent whose Chat has one now: what +1 stands for, and its tooltip
export const limitWarningAtom = atom<Record<string, string>>({}) as PrimitiveAtom<Record<string, string>>;

// the agents whose context line is up now
export const contextWarningAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

// the agents whose +1 was pressed: both rows show. It ends with the context line, so the next time starts folded
export const warningsOpenAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

/** Pure: whether the limit's row is drawn: alone it always is, beside the context line only once +1 opened it. */
export function limitRowShows(o: { limit: boolean; context: boolean; open: boolean }): boolean {
    return o.limit && (!o.context || o.open);
}

function setMember(target: PrimitiveAtom<ReadonlySet<string>>, id: string, on: boolean): void {
    const cur = globalStore.get(target);
    if (cur.has(id) === on) {
        return;
    }
    const next = new Set(cur);
    if (on) {
        next.add(id);
    } else {
        next.delete(id);
    }
    globalStore.set(target, next);
}

export function setWarningsOpen(id: string, on: boolean): void {
    setMember(warningsOpenAtom, id, on);
}

export function setContextWarning(id: string, on: boolean): void {
    setMember(contextWarningAtom, id, on);
    if (!on) {
        setWarningsOpen(id, false);
    }
}

export function setLimitWarning(id: string, text: string | null): void {
    const cur = globalStore.get(limitWarningAtom);
    if ((cur[id] ?? null) === text) {
        return;
    }
    const { [id]: _gone, ...rest } = cur;
    globalStore.set(limitWarningAtom, text == null ? rest : { ...rest, [id]: text });
}
