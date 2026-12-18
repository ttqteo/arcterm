// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A fold the reader opens in a region stuck to its tail (Chat's Task card, a Show more) grows down from where it was
// clicked: the region lets go of the tail instead of following it, which would push what was clicked up out of view.

// how long after a click the clicked row's growth still counts as what the click opened (ms): the fold starts its spring
// on the next frame, and a row that grows later is new content, which the tail follows as before
export const OPEN_IN_PLACE_MS = 600;

// the row a click landed in: its height then, and when
export interface ClickedRow {
    at: number;
    height: number;
}

// whether the clicked row has grown since the click, within the window: then the growth is the fold the click opened.
// `heightNow` is null once the row has left the DOM
export function opensInPlace(click: ClickedRow | null, now: number, heightNow: number | null): boolean {
    return click != null && heightNow != null && now - click.at <= OPEN_IN_PLACE_MS && heightNow > click.height + 1;
}
