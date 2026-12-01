// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Lands the answers to many requests sent at once in batches. A launch asks for every tab and block of the workspace
// in one go, each in a request of its own, and each answer that lands on its own makes everything derived from the
// workspace compute again: with 1,670 tabs that was 3,300 passes over the whole Agent tree, about half a minute of
// the page's main thread behind "Setting up arcterm". While few requests are out an answer lands at once, as before.

/** How many requests out at once make a storm, and how long a storm's answers wait to land together. */
const STORM_REQUESTS = 16;
const STORM_WAIT_MS = 50;

export type StormBatcher<T> = {
    /** A request went out. */
    begin(): void;
    /** A request ended with nothing to land (it failed, or its answer is no longer wanted). */
    end(): void;
    /** A request ended with this answer. */
    land(item: T): void;
};

/**
 * `apply` is given the answers in the order they came: one at a time while fewer than `storm` requests are out, and
 * otherwise all that came within `waitMs`, or until no request is out.
 */
export function makeStormBatcher<T>(
    apply: (items: T[]) => void,
    opts: { storm?: number; waitMs?: number } = {}
): StormBatcher<T> {
    const storm = opts.storm ?? STORM_REQUESTS;
    const waitMs = opts.waitMs ?? STORM_WAIT_MS;
    let out = 0;
    let held: T[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    const flush = () => {
        clearTimeout(timer);
        timer = undefined;
        if (held.length === 0) {
            return;
        }
        const items = held;
        held = [];
        apply(items);
    };

    return {
        begin() {
            out++;
        },
        end() {
            out = Math.max(0, out - 1);
            if (out === 0) {
                flush();
            }
        },
        land(item) {
            out = Math.max(0, out - 1);
            held.push(item);
            // once a batch is held, the storm's last answers join it: landed one by one they would be a pass each
            if (out === 0 || (out < storm && timer == null)) {
                flush();
            } else {
                timer ??= setTimeout(flush, waitMs);
            }
        },
    };
}
