// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A drawing redrawn from a graph (an edit with `graph`, boardmodel.ts clearDrawing) deletes every shape of the drawing and
// draws the graph's with fresh ids, so every redrawn shape reads as added. This says which of them stand for a shape the
// redraw replaced: those are not new, and a tag still waiting on the replaced shape moves to the one that took its place.
// The shapes are matched by what they say, not by where they sit, one unit at a time:
// - the shapes of one Excalidraw group (the outermost group id) are one unit, keyed by their members' kinds and texts, so
//   an icon's strokes, which have no text, are never taken for another icon's;
// - an arrow or line outside a group is keyed by its kind, its label and the units bound at its two ends, so an arrow added
//   between two nodes that already had one does not take that arrow's place;
// - any other shape is keyed by its kind and its text (a box's bound text, a text's own words, whitespace collapsed).
// Equal keys pair in scene order; within a matched pair of units each member pairs with the member of the same key, in
// order. Colour, size and place are not compared. Pure: elements in, ids out; no React, no Excalidraw runtime.

import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

const words = (text: string): string => text.replace(/\s+/g, " ").trim();
const SEP = "\u0001";

// the words of a text, unwrapped; "" for any other shape
const textWords = (el: ExcalidrawElement): string => (el.type === "text" ? words(el.originalText ?? el.text) : "");
// a label sitting in a shape (or on an arrow): the shape carries its words
const isBoundText = (el: ExcalidrawElement): boolean => el.type === "text" && el.containerId != null;
const isConnector = (el: ExcalidrawElement): boolean => el.type === "arrow" || el.type === "line";
// the frame is the drawing's, and the selection box is Excalidraw's: neither is a shape of it
const isShape = (el: ExcalidrawElement): boolean =>
    !el.isDeleted &&
    !isBoundText(el) &&
    el.type !== "frame" &&
    el.type !== "magicframe" &&
    (el.type as string) !== "selection";

interface Member {
    id: string;
    key: string; // kind and text
}

interface Unit {
    key: string;
    members: Member[]; // in scene order
}

// the units of one list of elements (a drawing's, with its bound text), in scene order of their first member
function unitsOf(elements: readonly ExcalidrawElement[]): Unit[] {
    const textOf = new Map<string, string>();
    for (const el of elements) {
        if (!el.isDeleted && el.type === "text" && el.containerId != null) {
            textOf.set(el.containerId, textWords(el));
        }
    }
    const wordsOf = (el: ExcalidrawElement): string => (el.type === "text" ? textWords(el) : (textOf.get(el.id) ?? ""));
    const memberOf = (el: ExcalidrawElement): Member => ({ id: el.id, key: `${el.type}${SEP}${wordsOf(el)}` });

    const shapes = elements.filter(isShape);
    // the shapes of one outermost group; a group of one is a shape on its own
    const byGroup = new Map<string, ExcalidrawElement[]>();
    for (const el of shapes) {
        const group = el.groupIds?.at(-1);
        if (group != null) {
            byGroup.set(group, [...(byGroup.get(group) ?? []), el]);
        }
    }
    const groups = [...byGroup.entries()].filter(([, members]) => members.length > 1);
    const grouped = new Set(groups.flatMap(([, members]) => members.map((el) => el.id)));

    // the units that are not an arrow or a line on its own, each keyed by what it says; an arrow's ends read them
    const keyOfShape = new Map<string, string>();
    const units: { first: number; unit: Unit; connector: ExcalidrawElement | null }[] = [];
    const indexOf = new Map(elements.map((el, i) => [el.id, i]));
    for (const [, members] of groups) {
        const ms = members.map(memberOf);
        const unit: Unit = {
            key: `g${SEP}${ms
                .map((m) => m.key)
                .sort()
                .join(SEP)}`,
            members: ms,
        };
        members.forEach((el) => keyOfShape.set(el.id, unit.key));
        units.push({ first: indexOf.get(members[0].id) ?? 0, unit, connector: null });
    }
    for (const el of shapes) {
        if (grouped.has(el.id)) {
            continue;
        }
        const m = memberOf(el);
        const unit: Unit = { key: isConnector(el) ? "" : `s${SEP}${m.key}`, members: [m] };
        if (!isConnector(el)) {
            keyOfShape.set(el.id, unit.key);
        }
        units.push({ first: indexOf.get(el.id) ?? 0, unit, connector: isConnector(el) ? el : null });
    }
    // an arrow's key reads its two ends: the unit bound there, none when it is free, a mark when it is bound to what the
    // list does not hold (or to another arrow)
    const endKey = (binding: { elementId: string } | null | undefined): string =>
        binding == null ? "-" : (keyOfShape.get(binding.elementId) ?? "?");
    for (const { unit, connector } of units) {
        if (connector != null) {
            const c = connector as {
                startBinding?: { elementId: string } | null;
                endBinding?: { elementId: string } | null;
            };
            unit.key = `a${SEP}${unit.members[0].key}${SEP}${endKey(c.startBinding)}${SEP}${endKey(c.endBinding)}`;
        }
    }
    return units.sort((a, b) => a.first - b.first).map((u) => u.unit);
}

// the units by key, each key's in order
function byKey(units: readonly Unit[]): Map<string, Unit[]> {
    const out = new Map<string, Unit[]>();
    for (const u of units) {
        out.set(u.key, [...(out.get(u.key) ?? []), u]);
    }
    return out;
}

/** Which redrawn shapes stand for a shape the redraw replaced: each matched redrawn element's id → the id of the replaced
 *  element it pairs with (matched as the file header says). `replaced` is the drawing's live elements before the redraw
 *  cleared it, `redrawn` what it drew; both hold their bound text, which is left out of the result. A redrawn shape in no
 *  entry is new. */
export function redrawMatches(
    replaced: readonly ExcalidrawElement[],
    redrawn: readonly ExcalidrawElement[]
): Map<string, string> {
    const old = byKey(unitsOf(replaced));
    const taken = new Map<string, number>();
    const out = new Map<string, string>();
    for (const unit of unitsOf(redrawn)) {
        const n = taken.get(unit.key) ?? 0;
        const twin = old.get(unit.key)?.[n];
        if (twin == null) {
            continue;
        }
        taken.set(unit.key, n + 1);
        // the members of the same key pair in order; a unit's members share its multiset of keys, so each finds its own
        const spent = new Map<string, number>();
        const twins = new Map<string, Member[]>();
        for (const m of twin.members) {
            twins.set(m.key, [...(twins.get(m.key) ?? []), m]);
        }
        for (const m of unit.members) {
            const k = spent.get(m.key) ?? 0;
            spent.set(m.key, k + 1);
            const pair = twins.get(m.key)?.[k];
            if (pair != null) {
                out.set(m.id, pair.id);
            }
        }
    }
    return out;
}
