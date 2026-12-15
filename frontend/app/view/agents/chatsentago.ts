// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// When a message in Chat was sent, as the row under it says it: "just now", "3 minutes ago", "yesterday", then a date
// (sentAgo), with the full time on hover (sentAtTitle). Every row reads one shared clock that ticks each minute while any
// row is drawn (subscribeMinute / minuteNow), so a hundred rows cost one timer, not a hundred.

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const plural = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? "" : "s"} ago`;

/** Pure: how long before `now` the message at `at` was sent. A clock a little behind the record reads as "just now". */
export function sentAgo(at: number, now: number): string {
    const ms = now - at;
    if (ms < MIN) {
        return "just now";
    }
    if (ms < HOUR) {
        return plural(Math.floor(ms / MIN), "minute");
    }
    if (ms < DAY) {
        return plural(Math.floor(ms / HOUR), "hour");
    }
    const days = Math.floor(ms / DAY);
    if (days === 1) {
        return "yesterday";
    }
    if (days < 7) {
        return plural(days, "day");
    }
    const d = new Date(at);
    const sameYear = d.getFullYear() === new Date(now).getFullYear();
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

/** Pure: the full local date and time of `at`, for the label's tooltip. */
export function sentAtTitle(at: number): string {
    return new Date(at).toLocaleString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
    });
}

let now = Date.now();
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

/** For useSyncExternalStore: the clock ticks each minute while at least one label listens. */
export function subscribeMinute(listener: () => void): () => void {
    listeners.add(listener);
    if (timer == null) {
        now = Date.now();
        timer = setInterval(() => {
            now = Date.now();
            listeners.forEach((l) => l());
        }, MIN);
    }
    return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && timer != null) {
            clearInterval(timer);
            timer = undefined;
        }
    };
}

/** For useSyncExternalStore: the clock as of its last tick. */
export function minuteNow(): number {
    return now;
}
