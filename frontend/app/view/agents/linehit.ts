// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// How long the line a link named stays marked where the file opened at it (the File tab's Preview and Source, the file
// window). The mark only says "here": it fades after LINE_HIT_MS, so it does not sit on the text being read. Counted
// once per open, across views: switching view, tab or agent and back does not light it again, while following the link
// again does, since every open is a new FileRef (openFile).

import { useEffect, useState } from "react";
import type { FileRef } from "./agentrailtabs";

export const LINE_HIT_MS = 3000;

const shownAt = new WeakMap<FileRef, number>();

/** How many ms the mark of this open has left at `now`, 0 once it is over. The first call starts its time. */
export function lineHitLeft(ref: FileRef, now: number): number {
    const start = shownAt.get(ref);
    if (start == null) {
        shownAt.set(ref, now);
        return LINE_HIT_MS;
    }
    return Math.max(0, LINE_HIT_MS - (now - start));
}

/** Whether the mark is lit. `ref` is null until the marked line is on screen, so a slow read does not eat its time. */
export function useLineHit(ref: FileRef | null): boolean {
    const [over, setOver] = useState<FileRef | null>(null);
    useEffect(() => {
        if (ref == null) {
            return;
        }
        const timer = window.setTimeout(() => setOver(ref), lineHitLeft(ref, Date.now()));
        return () => window.clearTimeout(timer);
    }, [ref]);
    return ref != null && over !== ref && (!shownAt.has(ref) || lineHitLeft(ref, Date.now()) > 0);
}
