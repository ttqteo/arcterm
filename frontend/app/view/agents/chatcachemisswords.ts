// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The words of Chat's cache-miss strip (chatcachemiss.tsx): cache-core.ts's plain line with what the miss cost, a tip
// on what to do next time, and the hover text that explains both.
// See docs/superpowers/specs/2026-12-22-cache-miss-strip-design.md.

import { cacheMissLine, type CacheMiss } from "../../../../claude/arc-mod/hooks/cache-core";
import { formatUsd } from "./chatlocal";
import { priceFor } from "./usagepricing";

export interface CacheMissStripText {
    line: string;
    tip: string | null;
    title: string;
}

/** What one miss cost over a cache hit, in dollars; undefined when its model has no cache-write price. */
function missCost(miss: CacheMiss): number | undefined {
    const price = priceFor(miss.model);
    const write = miss.cacheLife === "1h" ? price?.cacheWrite1h : price?.cacheWrite5m;
    // a 0 in the price table means the provider bills no cache write, so the formula does not hold
    return price && write ? (miss.missedTokens * (write - price.cacheRead)) / 1_000_000 : undefined;
}

/** The misses' cost together; undefined when any has no price, since a partial sum would pass for the whole. */
function totalCost(misses: readonly CacheMiss[]): number | undefined {
    let total = 0;
    for (const miss of misses) {
        const cost = missCost(miss);
        if (cost == null) {
            return undefined;
        }
        total += cost;
    }
    return total;
}

function tipFor(misses: readonly CacheMiss[]): string | null {
    if (misses.length > 1) {
        return null;
    }
    switch (misses[0].cause) {
        case "idle":
            return "Tip: after a long break, start a new session for new work.";
        case "model":
            return "Tip: switching models in a session starts the cache over.";
        case "unknown":
            return null;
    }
}

function explain(misses: readonly CacheMiss[]): string {
    if (misses.length > 1) {
        return `Claude's prompt cache missed ${misses.length} times this turn, so those parts were sent again at the full write price.`;
    }
    const [miss] = misses;
    switch (miss.cause) {
        case "idle":
            return `Claude keeps the conversation in a prompt cache for ${miss.cacheLife === "1h" ? "1 hour" : "5 minutes"}. After that, the next message sends it all again at the full write price.`;
        case "model":
            return "Claude keeps the conversation in a prompt cache for each model. A new model starts its own cache, so the next message sends it all again at the full write price.";
        case "unknown":
            return "Claude's prompt cache did not have this part of the conversation, so the next message sent it again at the full write price.";
    }
}

/** Pure: the strip's text for a turn's misses (at least one). */
export function cacheMissStripText(misses: readonly CacheMiss[]): CacheMissStripText {
    const cost = totalCost(misses);
    const price = cost != null ? formatUsd(cost) : undefined;
    const title = [
        explain(misses),
        price != null ? `At API prices this cost about ${price}.` : null,
        "On a subscription it costs no money; it uses part of your 5-hour limit.",
    ];
    return {
        line: cacheMissLine(misses, price),
        tip: tipFor(misses),
        title: title.filter((part) => part != null).join(" "),
    };
}
