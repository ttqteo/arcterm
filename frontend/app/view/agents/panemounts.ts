// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Which terminal panes the Agent surface mounts, as pure data. Mounting a pane builds its xterm, fetches the block's
// stored output and replays it, so mounting every agent and terminal the app loads with at once stalled the first
// load. A pane the surface first sees (the app's agents and terminals) mounts the first time it shows: a grid cell or
// the dock. A pane that opens after that (a launch, a new terminal, `wsh run`) mounts at once, shown or not, as every
// pane used to, so its shell's marks (busy, last command) and its scrollback for `wsh termscrollback` keep working
// while it is hidden. Either way a mounted pane stays mounted until its terminal closes: a pane is never remounted,
// which would replay its TUI. The one exception is an agent asleep: its process has ended, so the pane off screen is let
// go (its xterm, replayed output and DOM) and mounts again when it shows or wakes, as on the app's first load; a wake
// costs that replay. No React and no atoms: agentsurface.tsx keeps the value and draws it.

export interface PaneMounts {
    // the ids whose pane is mounted
    readonly mounted: ReadonlySet<string>;
    // the ids with a pane as of the last render, so an id missing from it is one that just opened
    readonly seen: ReadonlySet<string>;
    // a render with the roster seeded has been taken in: the panes after it are not the first load's
    readonly settled: boolean;
    // the agents asleep as of the last render, so one missing from it is one that just woke
    readonly asleep: ReadonlySet<string>;
}

export const NO_PANES: PaneMounts = { mounted: new Set(), seen: new Set(), settled: false, asleep: new Set() };

// The mounts after one render: `live` is every id with a pane to mount (an agent or terminal with a block), `shown`
// the ids the surface draws (shown ids with no pane are skipped), `asleep` the agents asleep, `seeded` whether the
// roster's first load is done.
// Returns `prev` itself when nothing changed, so the surface can store the result during render without looping.
export function nextPaneMounts(
    prev: PaneMounts,
    input: { live: readonly string[]; shown: readonly string[]; asleep?: readonly string[]; seeded: boolean }
): PaneMounts {
    const live = new Set(input.live);
    const asleep = new Set((input.asleep ?? []).filter((id) => live.has(id)));
    const shown = new Set(input.shown);
    const mounted = new Set<string>();
    for (const id of prev.mounted) {
        if (live.has(id) && !(asleep.has(id) && !shown.has(id))) {
            mounted.add(id);
        }
    }
    for (const id of input.shown) {
        if (live.has(id)) {
            mounted.add(id);
        }
    }
    if (prev.settled) {
        for (const id of live) {
            if (!prev.seen.has(id) && !asleep.has(id)) {
                mounted.add(id);
            }
        }
    }
    // a wake starts a new process: its pane mounts at once, as one that just opened, so its output is taken in
    for (const id of prev.asleep) {
        if (live.has(id) && !asleep.has(id)) {
            mounted.add(id);
        }
    }
    const settled = prev.settled || input.seeded;
    if (
        settled === prev.settled &&
        sameSet(mounted, prev.mounted) &&
        sameSet(live, prev.seen) &&
        sameSet(asleep, prev.asleep)
    ) {
        return prev;
    }
    return { mounted, seen: live, settled, asleep };
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
    if (a.size !== b.size) {
        return false;
    }
    for (const id of a) {
        if (!b.has(id)) {
            return false;
        }
    }
    return true;
}
