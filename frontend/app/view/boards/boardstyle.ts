// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// A drawing's style (spec §2): `clean` (no roughness, rounded rectangles, a 1px stroke, text in a real sans) or
// `hand-drawn` (the board's own look). The style lives on the drawing's frame, as `customData.arcStyle = "clean"`; no key
// means hand-drawn, so every drawing a board holds today reads as it did. This module picks the style a landing draws in,
// styles the answer's skeletons before they are converted (so text is measured in the clean face as it lands), restyles
// the elements a drawing already holds when an edit switches it, and marks the frame. Icons keep their own look, and the
// parts of a lane board, table or answer box (boardgrid.ts) are clean already. Pure: no React, no RPC, no Excalidraw
// runtime, and none of boardlayout.ts's (this is imported by boardmodel.ts, which loads at the app's boot).

import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { isFrame } from "./boarddrawings";

export type DrawStyle = "clean" | "hand-drawn";

/** Excalidraw's family 9 ("Liberation Sans"), which the app serves as Shantell Sans, the face hand-drawn text
 *  draws in too (Nunito's files): a clean drawing differs by its shapes, not its letters.
 *  boardgrid.ts lays its parts out in the same face (a test holds the two together). */
export const CLEAN_FACE = 9;
/** Excalifont, Excalidraw's own hand-drawn face and the default of a new text. */
export const HAND_FACE = 5;
/** A monospace face is chosen on purpose: neither style turns it. */
export const CODE_FACE = 3;

// the line height Excalidraw gives a text in each of the two faces (its font metadata); changing a text's face sets it too
const LINE_HEIGHT: Record<number, number> = { [CLEAN_FACE]: 1.15, [HAND_FACE]: 1.25 };

/** The line height of text in `face`, as Excalidraw sets it when a text takes that face (Excalifont's when it is not one of
 *  the two styles' faces: only those two are ever set). */
export function faceLineHeight(face: number): number {
    return LINE_HEIGHT[face] ?? LINE_HEIGHT[HAND_FACE];
}

const STYLE_KEY = "arcStyle";
const ROUND = { type: 3 }; // Excalidraw's adaptive radius

/** What the drawer's `style` key and a frame's mark say; null for anything else. */
export function parseStyle(v: unknown): DrawStyle | null {
    return v === "clean" || v === "hand-drawn" ? v : null;
}

/** Pure: a drawing frame's style: clean when its customData says so, else hand-drawn. */
export function frameStyle(frame: ExcalidrawElement): DrawStyle {
    return frame.customData?.[STYLE_KEY] === "clean" ? "clean" : "hand-drawn";
}

/** Pure: the style a landing draws in: the answer's, else (an edit, a graph redraw) the edited frame's, else hand-drawn. */
export function pickStyle(answerStyle: string | undefined, frame: ExcalidrawElement | null | undefined): DrawStyle {
    return parseStyle(answerStyle) ?? (frame != null ? frameStyle(frame) : "hand-drawn");
}

/** The style a landing draws in, and whether it switches the drawing it edits (an edit whose style differs from its frame's). */
export interface Landing {
    style: DrawStyle;
    switches: boolean;
}

/** Pure: how an answer lands on a board's elements. The drawing it edits is the live frame its `drawingid` names; with
 *  none (a new drawing, or one deleted while the drawer answered) it lands as a new drawing. */
export function landingOf(
    elements: readonly ExcalidrawElement[],
    answer: { style?: string; drawingid?: string }
): Landing {
    const frame =
        answer.drawingid == null
            ? null
            : (elements.find((el) => el.id === answer.drawingid && isFrame(el) && !el.isDeleted) ?? null);
    const style = pickStyle(answer.style, frame);
    return { style, switches: frame != null && style !== frameStyle(frame) };
}

/** The customData a new frame carries for its style: the mark for clean, nothing for hand-drawn. */
export function styleData(style: DrawStyle): Record<string, unknown> {
    return style === "clean" ? { [STYLE_KEY]: "clean" } : {};
}

/** Pure: the elements with the drawing's frame marked for `style` (no key for hand-drawn), keeping the rest of its
 *  customData. A frame whose mark changes gets a new version, so a canvas that reconciles by version takes it; a frame
 *  already in that style, and anything that is no live frame, is left as it is. */
export function markStyle(
    elements: readonly ExcalidrawElement[],
    drawingId: string,
    style: DrawStyle,
    now: number
): ExcalidrawElement[] {
    return elements.map((el) => {
        if (el.id !== drawingId || !isFrame(el) || el.isDeleted || frameStyle(el) === style) {
            return el;
        }
        const { [STYLE_KEY]: _, ...rest } = el.customData ?? {};
        const customData = style === "clean" ? { ...rest, [STYLE_KEY]: "clean" } : rest;
        return { ...el, customData, version: el.version + 1, updated: now } as ExcalidrawElement;
    });
}

// --- what a style does to a shape

function isObject(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v != null && !Array.isArray(v);
}

// the outlined shapes and the lines a style restyles, and the text
const OUTLINED = new Set(["rectangle", "ellipse", "diamond", "arrow", "line"]);

// clean text is in the clean face; hand-drawn text in Excalifont (withReadableFont then turns it to Nunito)
const cleanFace = (family: unknown): number => (family === CODE_FACE ? CODE_FACE : CLEAN_FACE);

// what an element's customData says it is a part of: an icon (holder, strokes and caption share the holder's group) or a
// lane board, table or answer box (every part has a role)
function isGridPart(custom: unknown): boolean {
    return isObject(custom) && typeof custom.role === "string";
}

function groupsOf(el: { groupIds?: unknown }): string[] {
    return Array.isArray(el.groupIds) ? el.groupIds.filter((g): g is string => typeof g === "string") : [];
}

function iconGroupsOf(els: readonly { customData?: unknown; groupIds?: unknown }[]): Set<string> {
    const groups = new Set<string>();
    for (const el of els) {
        if (isObject(el.customData) && typeof el.customData.icon === "string") {
            groupsOf(el).forEach((g) => groups.add(g));
        }
    }
    return groups;
}

/** Pure: the skeletons styled clean, before they are converted: no roughness, rectangles rounded, a 1px stroke unless the
 *  skeleton sets its own, and every text and label in the clean face. An icon (its holder, its parts, its caption) and the
 *  parts of a lane board, table or answer box are left as they are, and so is any entry that is not an outlined shape or a
 *  text. The skeletons it is given are not changed. */
export function cleanSkeletons(skeletons: readonly ExcalidrawElementSkeleton[]): ExcalidrawElementSkeleton[] {
    const all = skeletons as unknown as Record<string, unknown>[];
    const icons = iconGroupsOf(all);
    return all.map((s) => {
        const type = s.type;
        const isText = type === "text";
        if (
            typeof type !== "string" ||
            (!isText && !OUTLINED.has(type)) ||
            isGridPart(s.customData) ||
            groupsOf(s).some((g) => icons.has(g))
        ) {
            return s;
        }
        const out: Record<string, unknown> = {
            ...s,
            roughness: 0,
            strokeWidth: typeof s.strokeWidth === "number" ? s.strokeWidth : 1,
        };
        if (type === "rectangle") {
            out.roundness = ROUND;
        }
        if (isText) {
            out.fontFamily = cleanFace(s.fontFamily);
        }
        if (isObject(s.label)) {
            out.label = {
                ...s.label,
                fontFamily: cleanFace(s.label.fontFamily),
                roughness: 0,
                strokeWidth: typeof s.label.strokeWidth === "number" ? s.label.strokeWidth : 1,
            };
        }
        return out;
    }) as unknown as ExcalidrawElementSkeleton[];
}

// the props that make `el` look `style`; null when it already does
function restyleProps(el: ExcalidrawElement, style: DrawStyle): Record<string, unknown> | null {
    const clean = style === "clean";
    const props: Record<string, unknown> = {};
    if (el.roughness !== (clean ? 0 : 1)) {
        props.roughness = clean ? 0 : 1;
    }
    if (el.strokeWidth !== (clean ? 1 : 2)) {
        props.strokeWidth = clean ? 1 : 2;
    }
    if (el.type === "rectangle") {
        const round = el.roundness != null;
        if (round !== clean || (clean && el.roundness?.type !== ROUND.type)) {
            props.roundness = clean ? ROUND : null;
        }
    }
    if (el.type === "text") {
        const family = (el as { fontFamily?: number }).fontFamily;
        const to = clean ? cleanFace(family) : family === CLEAN_FACE ? HAND_FACE : family;
        if (to !== family) {
            props.fontFamily = to;
            props.lineHeight = faceLineHeight(to ?? HAND_FACE);
        }
    }
    return Object.keys(props).length > 0 ? props : null;
}

/** Pure: the drawing's shapes (frame `frameId`'s live children, with their bound text) restyled to `style`: roughness,
 *  corners on rectangles, stroke width, and text face. Clean text goes to the clean face, except a code face; hand-drawn
 *  turns the clean face to Excalifont and leaves any other. Icons (holder, parts, caption), the parts of a grid (and the
 *  text bound to them), other drawings' shapes, deleted shapes and the frame itself are left as they are. A shape that changes
 *  gets a new version; one already in the style comes back as the same object. The element order is kept. `textIds` is the
 *  text whose face changed: its width changes, so the caller measures it again. */
export function restyle(
    elements: readonly ExcalidrawElement[],
    frameId: string,
    style: DrawStyle,
    now: number
): { elements: ExcalidrawElement[]; textIds: string[] } {
    const byId = new Map(elements.map((el) => [el.id, el]));
    const boxOf = (el: ExcalidrawElement): ExcalidrawElement | undefined =>
        el.type === "text" && el.containerId != null ? byId.get(el.containerId) : undefined;
    // in the drawing: a child of the frame, or a bound text whose box is one
    const inDrawing = (el: ExcalidrawElement): boolean =>
        !el.isDeleted && !isFrame(el) && (el.frameId === frameId || boxOf(el)?.frameId === frameId);
    const icons = iconGroupsOf(elements.filter(inDrawing));
    // left as it is: an icon, a part of a grid, and a text bound to one of those
    const kept = (el: ExcalidrawElement): boolean => {
        const box = boxOf(el);
        return (
            isGridPart(el.customData) ||
            el.groupIds.some((g) => icons.has(g)) ||
            (box != null && (isGridPart(box.customData) || box.groupIds.some((g) => icons.has(g))))
        );
    };
    const textIds: string[] = [];
    const out = elements.map((el) => {
        if (!inDrawing(el) || (el.type !== "text" && !OUTLINED.has(el.type)) || kept(el)) {
            return el;
        }
        const props = restyleProps(el, style);
        if (props == null) {
            return el;
        }
        if (el.type === "text" && "fontFamily" in props) {
            textIds.push(el.id);
        }
        return { ...el, ...props, version: el.version + 1, updated: now } as ExcalidrawElement;
    });
    return { elements: out, textIds };
}

// --- the words of a grid entry

const GRIDS = new Set(["lanes", "table", "answer"]);
const DEFAULT_HINT = "Type here"; // boardgrid.ts's, for an answer box with no hint

const strings = (v: unknown): string[] => (typeof v === "string" ? [v] : []);

/** Pure: every word a `lanes`, `table` or `answer` add entry draws (a lane board's lane titles, card texts and arrow
 *  labels; a table's header and cells; an answer box's question and hint), for the faces that must hold their letters
 *  before the entry is laid out. Null for any other entry. What is not text is left out. */
export function gridEntryTexts(entry: unknown): string[] | null {
    if (!isObject(entry) || typeof entry.type !== "string" || !GRIDS.has(entry.type)) {
        return null;
    }
    const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
    if (entry.type === "lanes") {
        const lanes = list(entry.lanes).flatMap((lane) =>
            isObject(lane)
                ? [
                      ...strings(lane.title),
                      ...list(lane.cards).flatMap((c) =>
                          isObject(c) ? [...strings(c.title), ...strings(c.status), ...strings(c.detail)] : []
                      ),
                  ]
                : []
        );
        return [...lanes, ...list(entry.arrows).flatMap((a) => (isObject(a) ? strings(a.label) : []))];
    }
    if (entry.type === "table") {
        return [
            ...list(entry.columns).flatMap(strings),
            ...list(entry.rows).flatMap((row) => list(row).flatMap(strings)),
        ];
    }
    return [...strings(entry.question), ...(typeof entry.hint === "string" ? [entry.hint] : [DEFAULT_HINT])];
}
