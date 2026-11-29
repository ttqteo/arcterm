// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// A box grows to the label it holds. Excalidraw re-wraps a measured label inside its box's width but never grows the
// box, so a label that wraps to more lines than the drawer planned for ran out of it (three 25px lines in a 70px box,
// seen on a real board 2026-11-27). Pure: runs on the measured elements, before a drawing's frame is fitted to them.

import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

// Excalidraw's padding between a box and its label (BOUND_TEXT_PADDING)
export const BOUND_TEXT_PADDING = 5;

// the box height a label of textHeight needs, as Excalidraw computes it (computeContainerDimensionForBoundText): an
// ellipse's and a diamond's text area is a smaller part of the shape
export function neededHeight(type: string, textHeight: number): number {
    const padded = textHeight + 2 * BOUND_TEXT_PADDING;
    switch (type) {
        case "ellipse":
            return Math.round((padded / Math.sqrt(2)) * 2);
        case "diamond":
            return padded * 2;
        default:
            return padded;
    }
}

// The elements with every named label's box grown in height to hold it (growing down, its top kept) and the label
// centered in it again; a box that holds its label, an arrow's label and a label with no box are left as they are. A
// grown box gets a new version so a canvas that reconciles by version takes it.
export function fitContainers(elements: readonly ExcalidrawElement[], textIds: readonly string[]): ExcalidrawElement[] {
    const wanted = new Set(textIds);
    const index = new Map(elements.map((el, i) => [el.id, i]));
    const out = [...elements];
    for (const text of elements) {
        if (!wanted.has(text.id) || text.type !== "text" || text.isDeleted || text.containerId == null) {
            continue;
        }
        const at = index.get(text.containerId);
        const box = at == null ? undefined : out[at];
        if (box == null || box.isDeleted || "points" in box) {
            continue;
        }
        const need = neededHeight(box.type, text.height);
        if (box.height >= need) {
            continue;
        }
        const grown = {
            ...box,
            height: need,
            version: box.version + 1,
            versionNonce: Math.floor(Math.random() * 2 ** 31),
        } as ExcalidrawElement;
        out[at!] = grown;
        const t = index.get(text.id)!;
        out[t] = {
            ...out[t],
            x: grown.x + (grown.width - text.width) / 2,
            y: grown.y + (grown.height - text.height) / 2,
        } as ExcalidrawElement;
    }
    return out;
}

// the space kept between captions of one row once one is wrapped, and the narrowest a caption is wrapped to
export const CAPTION_GAP = 16;
export const MIN_CAPTION_WIDTH = 80;

function rowsMeet(a: ExcalidrawElement, b: ExcalidrawElement): boolean {
    return a.y < b.y + b.height && b.y < a.y + a.height;
}

// where a caption is held: its left edge, its middle or its right edge, as it is aligned
function anchorOf(el: ExcalidrawElement): number {
    const align = "textAlign" in el ? el.textAlign : "left";
    return align === "center" ? el.x + el.width / 2 : align === "right" ? el.x + el.width : el.x;
}

// The width each named free text (a caption, not a box's label) must be wrapped to so it no longer runs into another of
// them on its row: the drawer places a row of captions under a row of boxes and cannot measure them, so a long one runs
// over the next (seen on a real board 2026-11-28). A caption keeps its anchor (its left edge, middle or right edge, as
// aligned) and gets the room up to its neighbours' anchors, less CAPTION_GAP, never under MIN_CAPTION_WIDTH. A caption
// that touches none is absent. Pure: the caller wraps.
export function crowdedCaptionWidths(
    elements: readonly ExcalidrawElement[],
    ids: ReadonlySet<string>
): Map<string, number> {
    const texts = elements.filter(
        (el) => ids.has(el.id) && el.type === "text" && !el.isDeleted && el.containerId == null
    );
    const widths = new Map<string, number>();
    for (const t of texts) {
        const row = texts.filter((o) => o !== t && rowsMeet(t, o));
        const crowded = row.some((o) => t.x < o.x + o.width && o.x < t.x + t.width);
        if (!crowded) {
            continue;
        }
        const at = anchorOf(t);
        const prev = Math.max(-Infinity, ...row.map(anchorOf).filter((a) => a < at));
        const next = Math.min(Infinity, ...row.map(anchorOf).filter((a) => a > at));
        const align = "textAlign" in t ? t.textAlign : "left";
        // centred neighbours share the space between their middles: each gets half of it on either side
        const room = align === "center" ? Math.min(at - prev, next - at) : align === "right" ? at - prev : next - at;
        const width = Math.max(MIN_CAPTION_WIDTH, Math.floor(room - CAPTION_GAP));
        if (width < t.width) {
            widths.set(t.id, width);
        }
    }
    return widths;
}

// The named texts with their words as written, the line breaks of earlier wraps gone. Excalidraw's measure
// (refreshTextDimensions) wraps the text it is handed, which is the label as last wrapped, never its originalText: each
// measure kept every earlier break and added its own, so a label once measured in a wider face kept a lone word on a
// line for good ("A hẹp: harness đóng băng\nkhông\nvượt direct" in a 300px box, board `thesis/4e0f9655`, 2026-11-28).
// Handed these, the measure wraps the words afresh. Pure: the caller measures.
export function unwrapped(elements: readonly ExcalidrawElement[], textIds: readonly string[]): ExcalidrawElement[] {
    const wanted = new Set(textIds);
    return elements.map((el) => {
        if (!wanted.has(el.id) || el.type !== "text" || el.originalText === "" || el.originalText === el.text) {
            return el;
        }
        return { ...el, text: el.originalText } as ExcalidrawElement;
    });
}
