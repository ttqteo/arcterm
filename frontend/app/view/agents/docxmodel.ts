// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The Word view's pure half: how large the pages are drawn, and where the reader is in them. A place is a y of the pages
// at their own size, so it holds through a zoom, a resize and a redraw. Zoom steps are the slide view's (pptxmodel.ts).

import { remember } from "@/app/view/code/codeeditorcache";

/** the scale of the pages: at 100% their own size, or the pane's width when that is less */
export function docScale(p: { pagesW: number; paneW: number; zoom: number }): number {
    if (p.pagesW === 0) {
        return 1;
    }
    return (Math.min(1, p.paneW / p.pagesW) * p.zoom) / 100;
}

/** the place in the middle of the pane; the top is its own place, which no zoom moves */
export function docPlaceOf(scrollTop: number, viewH: number, scale: number): number {
    return scrollTop <= 0 ? 0 : (scrollTop + viewH / 2) / scale;
}

/** the scrollTop that puts a place in the middle of the pane */
export function docScrollFor(place: number, viewH: number, scale: number): number {
    return place === 0 ? 0 : Math.max(0, place * scale - viewH / 2);
}

const KEPT_DOCS = 50;

export type DocPlace = { place: number; zoom: number };

// where the reader left each document, by absolute path, as pptxplace.ts keeps a deck's: the view unmounts with its
// file, tab or surface. In memory, so a restart starts every document at its top
const places = new Map<string, DocPlace>();

export function keepDocPlace(path: string, at: DocPlace): void {
    remember(places, path, at, KEPT_DOCS);
}

export function keptDocPlace(path: string): DocPlace {
    return places.get(path) ?? { place: 0, zoom: 100 };
}

export function clearDocPlaces(): void {
    places.clear();
}
