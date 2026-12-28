// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The slide view's pure half: where each slide sits, which one is on screen, zoom, and the retries of a deck that does
// not parse. Slide indexes are 0-based; px are the scroller's content.

/** under each slide, for its line (a missing part, a hidden slide); zoom leaves it alone */
const SLIDE_GAP = 32;

export type DeckLayout = {
    count: number;
    /** one slide's box */
    width: number;
    height: number;
    /** from the top of one slide to the top of the next; slide i starts at i * step */
    step: number;
};

export function deckLayout(p: {
    count: number;
    slideW: number;
    slideH: number;
    paneW: number;
    zoom: number;
}): DeckLayout {
    const width = (p.paneW * p.zoom) / 100;
    const height = (width * p.slideH) / p.slideW;
    return { count: p.count, width, height, step: height + SLIDE_GAP };
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
}

/** the slide at a y of the content; a y in a gap is the slide above it */
function slideOfY(l: DeckLayout, y: number): number {
    return clamp(Math.floor(y / l.step), 0, l.count - 1);
}

/** the slide on screen: the one covering the middle of the pane */
export function slideAt(l: DeckLayout, scrollTop: number, viewH: number): number {
    return slideOfY(l, scrollTop + viewH / 2);
}

/** the slides to draw, both ends included; none (to < from) in an empty pane */
export function slidesNear(l: DeckLayout, scrollTop: number, viewH: number): { from: number; to: number } {
    if (l.width === 0) {
        return { from: 0, to: -1 };
    }
    const reach = 1.5 * viewH;
    return { from: slideOfY(l, scrollTop - reach), to: slideOfY(l, scrollTop + viewH + reach) };
}

/** a point of the deck: `at` runs 0 to 1 down the slide, then 1 to 2 down the gap under it */
export type Place = { slide: number; at: number };

/** the point in the middle of the pane */
export function placeOf(l: DeckLayout, scrollTop: number, viewH: number): Place {
    const slide = slideAt(l, scrollTop, viewH);
    // a deck shorter than the pane has its middle below the last gap, where there is no point to keep
    const off = Math.min(scrollTop + viewH / 2 - slide * l.step, l.step);
    if (off > l.height) {
        return { slide, at: 1 + (off - l.height) / SLIDE_GAP };
    }
    return { slide, at: l.height === 0 ? 0 : off / l.height };
}

/** the scrollTop that puts a place in the middle of the pane */
export function scrollFor(l: DeckLayout, place: Place, viewH: number): number {
    const off = place.at > 1 ? l.height + (place.at - 1) * SLIDE_GAP : place.at * l.height;
    return Math.max(0, place.slide * l.step + off - viewH / 2);
}

/** the same place in a deck of `count` slides: its last slide when it has no such one */
export function placeAfterRedraw(place: Place, count: number): Place {
    return { slide: Math.min(place.slide, count - 1), at: place.at };
}

const ZOOM_STEPS = [50, 75, 100, 125, 150, 200, 300, 400];
const ZOOM_MIN = ZOOM_STEPS[0];
const ZOOM_MAX = ZOOM_STEPS[ZOOM_STEPS.length - 1];
/** per px of wheel delta: one mouse notch (100) is about a fifth */
const WHEEL_RATE = 0.002;

/** the next step past `zoom`, in percent; `zoom` itself need not be a step */
export function stepZoom(zoom: number, dir: 1 | -1): number {
    if (dir === 1) {
        return ZOOM_STEPS.find((step) => step > zoom) ?? ZOOM_MAX;
    }
    return ZOOM_STEPS.filter((step) => step < zoom).pop() ?? ZOOM_MIN;
}

export function wheelZoom(zoom: number, deltaY: number): number {
    return clamp(zoom * Math.exp(-deltaY * WHEEL_RATE), ZOOM_MIN, ZOOM_MAX);
}

/** how many times one change on disk is loaded before the view gives up on it */
const DECK_TRIES = 10;

export type DeckView<D, F> = {
    /** the last deck that parsed */
    deck: D | null;
    /** why there is no deck to show; null while one is on screen */
    failure: F | null;
    /** the deck on screen is the version before the one on disk */
    stale: boolean;
    /** above 0 after a failure: load again */
    triesLeft: number;
};

export type DeckEvent<D, F> =
    | { type: "changed" }
    | { type: "parsed"; deck: D }
    | { type: "failed"; failure: F; retry: boolean };

export function deckReducer<D, F>(s: DeckView<D, F>, e: DeckEvent<D, F>): DeckView<D, F> {
    switch (e.type) {
        case "changed":
            return { ...s, triesLeft: DECK_TRIES };
        case "parsed":
            return { ...s, deck: e.deck, failure: null, stale: false };
        case "failed": {
            const triesLeft = e.retry ? Math.max(0, s.triesLeft - 1) : 0;
            return {
                ...s,
                triesLeft,
                failure: s.deck === null ? e.failure : null,
                stale: s.stale || (s.deck !== null && triesLeft === 0),
            };
        }
    }
}
