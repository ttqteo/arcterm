// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Where the reader left each deck: the point in the middle of the pane and the zoom. The slide view unmounts with its
// file, tab or surface, so both are kept here, by absolute path as an HTML page's scroll is (codescroll.ts): a deck left
// in the File tab opens at the same slide in Code. In memory, so a restart starts every deck at its top.

import { remember } from "@/app/view/code/codeeditorcache";
import type { Place } from "./pptxmodel";

const KEPT_DECKS = 50;

export type DeckPlace = { place: Place; zoom: number };

const places = new Map<string, DeckPlace>();

export function keepDeckPlace(path: string, at: DeckPlace): void {
    remember(places, path, at, KEPT_DECKS);
}

/** where to open the deck: its top, fitted to the width, when it was not read before */
export function keptDeckPlace(path: string): DeckPlace {
    return places.get(path) ?? { place: { slide: 0, at: 0 }, zoom: 100 };
}

export function clearDeckPlaces(): void {
    places.clear();
}
