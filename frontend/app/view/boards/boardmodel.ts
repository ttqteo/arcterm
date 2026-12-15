// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The board's scene logic: parse and serialize the file, land a drawer's answer on a scene, name a selection and
// count shapes. Pure: no React, no RPC, no Excalidraw runtime.

import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { drawingData, drawingNumber, isFrame, markModelFrame } from "./boarddrawings";
import { resolveLinks } from "./boardlinks";
import { redrawMatches } from "./boardredraw";
import { planSpread } from "./boardspread";
import {
    CLEAN_FACE,
    CODE_FACE,
    faceLineHeight,
    gridEntryTexts,
    landingOf,
    markStyle,
    restyle,
    styleData,
    type DrawStyle,
    type Landing,
} from "./boardstyle";
import { turnUndo, type TurnUndo } from "./boardundo";

const FULL_OPACITY = 100;

export interface BoardScene {
    arc: BoardArcRecord;
    elements: readonly ExcalidrawElement[];
    appState: Record<string, unknown>;
    files: Record<string, unknown>;
}

export class BoardFileError extends Error {}

function isObject(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v != null && !Array.isArray(v);
}

export function parseBoardFile(text: string): BoardScene {
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch (e) {
        throw new BoardFileError(`not valid JSON: ${(e as Error).message}`);
    }
    if (!isObject(raw)) {
        throw new BoardFileError("not a board file: the top level is not an object");
    }
    const arc = raw.arc;
    if (!isObject(arc) || typeof arc.name !== "string") {
        throw new BoardFileError("not a board file: no arc record with a name");
    }
    if (raw.elements != null && !Array.isArray(raw.elements)) {
        throw new BoardFileError("elements is not a list");
    }
    return {
        arc: arc as unknown as BoardArcRecord,
        elements: (raw.elements ?? []) as ExcalidrawElement[],
        appState: isObject(raw.appState) ? raw.appState : {},
        files: isObject(raw.files) ? raw.files : {},
    };
}

// "arc" goes first so a file damaged at its end still names itself. Deleted elements are dropped, as Excalidraw's
// own export does.
export function serializeBoard(scene: BoardScene): string {
    const file = {
        arc: scene.arc,
        type: "excalidraw",
        version: 2,
        source: "arc",
        elements: live(scene.elements),
        appState: scene.appState,
        files: scene.files,
    };
    return JSON.stringify(file, null, 2);
}

function live(elements: readonly ExcalidrawElement[]): ExcalidrawElement[] {
    return elements.filter((el) => !el.isDeleted);
}

// cyrb53: a fast 53-bit string hash; this only needs to notice change, not resist attack.
function hash53(str: string): string {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

// --- geometry

export interface Bounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

export function elementBounds(el: ExcalidrawElement): Bounds {
    if ("points" in el && el.points.length > 0) {
        const xs = el.points.map((p) => p[0]);
        const ys = el.points.map((p) => p[1]);
        return {
            minX: el.x + Math.min(...xs),
            minY: el.y + Math.min(...ys),
            maxX: el.x + Math.max(...xs),
            maxY: el.y + Math.max(...ys),
        };
    }
    return { minX: el.x, minY: el.y, maxX: el.x + el.width, maxY: el.y + el.height };
}

export function unionBounds(els: readonly ExcalidrawElement[]): Bounds | null {
    if (els.length === 0) {
        return null;
    }
    const bs = els.map(elementBounds);
    return {
        minX: Math.min(...bs.map((b) => b.minX)),
        minY: Math.min(...bs.map((b) => b.minY)),
        maxX: Math.max(...bs.map((b) => b.maxX)),
        maxY: Math.max(...bs.map((b) => b.maxY)),
    };
}

function patch(el: ExcalidrawElement, props: Record<string, unknown>): ExcalidrawElement {
    return { ...el, ...props } as ExcalidrawElement;
}

// the fields every Excalidraw element carries; the seed is derived from the id, so a test sees the same element.
function newElement(id: string, now: number, props: Record<string, unknown>): ExcalidrawElement {
    const seed = parseInt(hash53(id).slice(-8), 16);
    return {
        id,
        strokeColor: "#1e1e1e",
        backgroundColor: "transparent",
        fillStyle: "solid",
        strokeWidth: 2,
        strokeStyle: "solid",
        roundness: null,
        roughness: 1,
        opacity: FULL_OPACITY,
        angle: 0,
        seed,
        version: 1,
        versionNonce: seed,
        index: null,
        isDeleted: false,
        groupIds: [],
        frameId: null,
        boundElements: null,
        updated: now,
        link: null,
        locked: false,
        ...props,
    } as unknown as ExcalidrawElement;
}

// --- a drawer answer, and the selection's name

export interface AnswerResult {
    scene: BoardScene;
    shapeIds: string[]; // added + changed: what Show selects and the ack sends
    // what the landing marks for a person who has not seen it (boardnewshapes.ts): the shapes it added and the ones it
    // changed, each still on the board. Empty for a move and for a new drawing; for a redraw, the redrawn shapes that
    // matched a replaced one are in neither list (boardredraw.ts)
    marks: { added: string[]; changed: string[] };
    // a redraw: each replaced shape's id → the id of the redrawn shape that took its place, so a tag waiting on the
    // replaced one moves to it. Empty for anything but a redraw.
    renamed: Record<string, string>;
    textIds: string[]; // text whose words or container changed: landAnswer re-measures these
    drawingId: string; // the frame the answer landed in, new or edited
    undo: TurnUndo; // what the answer did to the scene it landed on: boardundo.ts takes it back
    spread: number; // shapes the last check moved so none sits on another (spreadDrawing)
    overlaps: string[]; // pairs it could not move apart, by label: `"A" on "B"`
}

interface AnswerUpdate {
    id: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    text?: string;
    label?: string;
    strokeColor?: string;
    backgroundColor?: string;
    // a lane-board card's status kind: Go has set `backgroundColor` to the kind's fill (pkg/boardkind), so this only keeps
    // the kind in the card's customData, where `wsh board` and the drawer read it back
    kind?: string;
    link?: string; // the drawer's raw link: a target id, "@new", or "" to clear it (resolveLinks makes it a link)
}

const PATCHED_PROPS = ["x", "y", "width", "height", "strokeColor", "backgroundColor"] as const;

// excalidraw's defaults for a new label: Excalifont, 20px
const LABEL_FONT_SIZE = 20;
const LABEL_FONT_FAMILY = 5;
const LABEL_LINE_HEIGHT = 1.25;

// --- the board's face. The hand-drawn fonts (Virgil 1, Excalifont 5) have no Vietnamese ơ ư đ ạ ế…: the browser borrows
// another font for each such letter, the words come out in mixed faces, and the box Excalidraw measured in the hand-drawn
// one clips their end. Nunito (6) is the one face Excalidraw ships with a Vietnamese subset; the app serves its files
// as Shantell Sans, a hand-drawn face (frontend/tauri/vite.config.ts), so the board still reads hand-drawn.

/** Excalidraw's font family number for Nunito. */
export const NUNITO = 6;
const HAND_DRAWN = new Set([1, 5]);
// Vietnamese letters outside Latin-1 (ă đ ơ ư, the dotted and hooked vowels) and the marks of a decomposed one
const LACKS_HAND_DRAWN = /[ĂăĐđĨĩŨũƠơƯưẠ-ỹ̀-̣]/;

/** Pure: whether a text has a letter the hand-drawn fonts lack. */
export function needsNunito(text: string): boolean {
    return LACKS_HAND_DRAWN.test(text);
}

/** Pure: the board's text in one face that can show it: when any live text has a letter the hand-drawn fonts lack, every
 *  live text in a hand-drawn font turns to Nunito (all of it, so a board does not read in two faces). `changed` is the
 *  ids of the text it turned, whose boxes need measuring again. A board with no such letter is returned as it is. Text in
 *  the clean face (a clean drawing, a lane board) holds those letters already: it neither asks for the change nor is
 *  turned by it. */
export function withReadableFont(
    elements: readonly ExcalidrawElement[],
    now: number
): { elements: ExcalidrawElement[]; changed: string[] } {
    const live = elements.filter((el) => !el.isDeleted && el.type === "text");
    if (
        !live.some(
            (el) =>
                (el as { fontFamily?: number }).fontFamily !== CLEAN_FACE &&
                needsNunito((el as { text?: string }).text ?? "")
        )
    ) {
        return { elements: [...elements], changed: [] };
    }
    const changed: string[] = [];
    const out = elements.map((el) => {
        if (el.isDeleted || el.type !== "text" || !HAND_DRAWN.has((el as { fontFamily?: number }).fontFamily ?? 0)) {
            return el;
        }
        changed.push(el.id);
        return bump(el, { fontFamily: NUNITO }, now);
    });
    return { elements: out, changed };
}

/** Pure: the ids of the live text and the font families it is in. Excalidraw measures a text right only once its face has
 *  loaded, and loads a face only when a canvas draws text in it, so text in any face (Excalifont as much as Nunito) may
 *  have been measured in a narrower fallback, and clips. */
export function liveTextFaces(elements: readonly ExcalidrawElement[]): { ids: string[]; families: number[] } {
    const live = elements.filter((el) => !el.isDeleted && el.type === "text");
    const families = new Set(live.map((el) => (el as { fontFamily?: number }).fontFamily ?? LABEL_FONT_FAMILY));
    return { ids: live.map((el) => el.id), families: [...families] };
}

/** The faces a measuring needs loaded first: each font family, and every letter its text holds (Excalidraw's faces come
 *  in subsets by letter range, and a face counts as loaded only for the letters asked for). */
export interface FaceNeed {
    families: number[];
    chars: string;
}

// a skeleton's text sits under "text" at any depth (a label's included), a graph's under a string "label"; its face under
// "fontFamily"
function skeletonText(node: unknown, texts: string[], families: Set<number>): void {
    if (Array.isArray(node)) {
        node.forEach((n) => skeletonText(n, texts, families));
        return;
    }
    if (node == null || typeof node !== "object") {
        return;
    }
    for (const [k, v] of Object.entries(node)) {
        if ((k === "text" || k === "label") && typeof v === "string") {
            texts.push(v);
        } else if (k === "fontFamily" && typeof v === "number") {
            families.add(v);
        } else {
            skeletonText(v, texts, families);
        }
    }
}

/** Pure: the faces landing an answer measures in, to load before it does: the faces of the board's live text and of the
 *  answer's (`skeleton`, its `add`, and `graph`, when it has them; a text that names no face takes Excalidraw's default),
 *  Nunito too when any of that text needs it (withReadableFont turns the board to it), each with every letter of that
 *  text. A skeleton or graph that does not parse adds nothing: landing it throws, and the turn fails there.
 *
 *  The clean face (family 9) joins them for every lanes, table or answer entry of the `add` (boardgrid.ts lays those out
 *  clean in any drawing, so their words, found by gridEntryTexts, are in it), and for the whole landing when `landing`
 *  says it is clean: the skeleton's and the graph's text are in it then, not in the face they name (a code face stays), and
 *  so, once the drawing is restyled, is the text it already holds, whose letters are on the list. A switch back to
 *  hand-drawn needs Excalifont for that text. Text in the clean face never asks for Nunito. */
export function facesToLoad(
    elements: readonly ExcalidrawElement[],
    skeleton?: string,
    graph?: string,
    landing?: Landing
): FaceNeed {
    const clean = landing?.style === "clean";
    const toHand = landing?.switches === true && !clean;
    const texts: string[] = []; // every letter to load
    const plain: string[] = []; // the text in a face the hand-drawn fonts lack letters of: what turns the board to Nunito
    const families = new Set<number>();
    for (const el of elements) {
        if (!el.isDeleted && el.type === "text") {
            const words = (el as { text?: string }).text ?? "";
            const family = (el as { fontFamily?: number }).fontFamily ?? LABEL_FONT_FAMILY;
            texts.push(words);
            families.add(family);
            // a switch to hand-drawn turns the drawing's clean text to Excalifont, and so to Nunito where it has to
            if (family !== CLEAN_FACE || toHand) {
                plain.push(words);
            }
        }
    }
    for (const json of [skeleton, graph]) {
        if (!json) {
            continue;
        }
        try {
            const parsed: unknown = JSON.parse(json);
            const rest: unknown[] = [];
            for (const entry of Array.isArray(parsed) ? parsed : [parsed]) {
                const grid = gridEntryTexts(entry);
                if (grid == null) {
                    rest.push(entry);
                } else {
                    texts.push(...grid);
                    families.add(CLEAN_FACE);
                }
            }
            const found: string[] = [];
            const named = new Set<number>();
            skeletonText(rest, found, named);
            texts.push(...found);
            if (clean) {
                named.forEach((f) => f === CODE_FACE && families.add(f));
                if (found.length > 0) {
                    families.add(CLEAN_FACE);
                }
            } else {
                named.forEach((f) => families.add(f));
                if (found.length > 0) {
                    families.add(LABEL_FONT_FAMILY);
                    plain.push(...found);
                }
            }
        } catch {
            // left to landAnswer to throw
        }
    }
    if (clean) {
        families.add(CLEAN_FACE);
    }
    if (toHand) {
        families.add(LABEL_FONT_FAMILY);
    }
    if (needsNunito(plain.join(""))) {
        families.add(NUNITO);
    }
    const chars = [...new Set(Array.from(texts.join("").replace(/\s/g, "")))].join("");
    return { families: [...families].sort((a, b) => a - b), chars };
}

// Excalidraw's font family numbers and the names it registers their faces under (FONT_FAMILY, @excalidraw/excalidraw)
const FAMILY_NAMES: Record<number, string> = {
    1: "Virgil",
    2: "Helvetica",
    3: "Cascadia",
    5: "Excalifont",
    6: "Nunito",
    7: "Lilita One",
    8: "Comic Shanns",
    9: "Liberation Sans",
};

/** A font face as the document's FontFaceSet holds it: FontFace has these. */
export interface FaceState {
    family: string;
    unicodeRange: string;
    status: string;
}

// a CSS unicode-range ("U+0000-00FF, U+0131, U+1E??") holds one of the letters
function rangeHolds(unicodeRange: string, codes: readonly number[]): boolean {
    return unicodeRange.split(",").some((part) => {
        const m = /^\s*U\+([0-9A-F?]+)(?:-([0-9A-F]+))?\s*$/i.exec(part);
        if (m == null) {
            return false;
        }
        const lo = parseInt(m[1].replace(/\?/g, "0"), 16);
        const hi = parseInt(m[2] ?? m[1].replace(/\?/g, "F"), 16);
        return codes.some((c) => c >= lo && c <= hi);
    });
}

/** Pure: the faces a measuring of `chars` in `families` still waits on: a face of one of those families whose range holds
 *  one of the letters and that is not loaded (still unloaded or loading, or failed). A text measured while one is
 *  pending gets the fallback font's width for its letters, and the canvas clips the words to it. */
export function unloadedFaces<T extends FaceState>(
    faces: Iterable<T>,
    families: readonly number[],
    chars: string
): T[] {
    const names = new Set(families.map((f) => FAMILY_NAMES[f]).filter((n) => n != null));
    const codes = Array.from(chars, (ch) => ch.codePointAt(0) ?? 0);
    return Array.from(faces).filter(
        (f) =>
            names.has(f.family.replace(/^["']|["']$/g, "")) &&
            f.status !== "loaded" &&
            rangeHolds(f.unicodeRange, codes)
    );
}

function isBoundText(el: ExcalidrawElement): boolean {
    return el.type === "text" && el.containerId != null;
}

export function bump(el: ExcalidrawElement, props: Record<string, unknown>, now: number): ExcalidrawElement {
    return patch(el, { ...props, version: el.version + 1, updated: now });
}

function parseUpdates(update: string | undefined): AnswerUpdate[] {
    if (!update) {
        return [];
    }
    const parsed: unknown = JSON.parse(update);
    if (!Array.isArray(parsed)) {
        throw new Error("the answer's update is not a list");
    }
    return parsed as AnswerUpdate[];
}

function boundTextAt(els: readonly ExcalidrawElement[], containerId: string): number {
    return els.findIndex((el) => !el.isDeleted && el.type === "text" && el.containerId === containerId);
}

// placed at the container's center; landAnswer measures it and centers it for real. In a clean drawing it is in the clean
// face, with no roughness and a 1px stroke, as every other text of the drawing.
function newBoundText(
    container: ExcalidrawElement,
    label: string,
    now: number,
    style: DrawStyle = "hand-drawn"
): ExcalidrawElement {
    const b = elementBounds(container);
    const clean = style === "clean";
    const fontFamily = clean ? CLEAN_FACE : LABEL_FONT_FAMILY;
    const lineHeight = clean ? faceLineHeight(fontFamily) : LABEL_LINE_HEIGHT;
    const h = LABEL_FONT_SIZE * lineHeight;
    return newElement(`${container.id}-label-${now.toString(36)}`, now, {
        type: "text",
        x: (b.minX + b.maxX) / 2,
        y: (b.minY + b.maxY) / 2 - h / 2,
        width: 0,
        height: h,
        strokeColor: container.strokeColor,
        ...(clean ? { roughness: 0, strokeWidth: 1 } : {}),
        text: label,
        originalText: label,
        fontSize: LABEL_FONT_SIZE,
        fontFamily,
        textAlign: "center",
        verticalAlign: "middle",
        containerId: container.id,
        frameId: container.frameId,
        autoResize: true,
        lineHeight,
    });
}

function scaledPoints(el: ExcalidrawElement, width: number, height: number): [number, number][] | undefined {
    if (!("points" in el)) {
        return undefined;
    }
    const sx = el.width > 0 ? width / el.width : 1;
    const sy = el.height > 0 ? height / el.height : 1;
    return el.points.map((p) => [p[0] * sx, p[1] * sy]);
}

// patches els[i] in place (els is the caller's working copy); a moved container takes its bound text along. `style` is the
// style the drawing lands in: a label the update adds takes its face.
function applyUpdate(
    els: ExcalidrawElement[],
    i: number,
    u: AnswerUpdate,
    now: number,
    textIds: string[],
    style: DrawStyle
): void {
    const el = els[i];
    const props: Record<string, unknown> = {};
    for (const key of PATCHED_PROPS) {
        if (u[key] != null) {
            props[key] = u[key];
        }
    }
    if (typeof u.kind === "string" && u.kind !== "") {
        props.customData = { ...(el.customData ?? {}), kind: u.kind };
    }
    if (u.width != null || u.height != null) {
        const points = scaledPoints(el, u.width ?? el.width, u.height ?? el.height);
        if (points != null) {
            props.points = points;
        }
    }
    if (u.link != null) {
        props.link = u.link.trim() === "" ? null : u.link.trim();
    }
    if (u.text != null && el.type === "text") {
        props.text = u.text;
        props.originalText = u.text;
        textIds.push(el.id);
    }
    els[i] = bump(el, props, now);
    if (el.type === "text") {
        return;
    }
    const t = boundTextAt(els, el.id);
    if (t < 0) {
        if (u.label != null) {
            const label = newBoundText(els[i], u.label, now, style);
            els[i] = patch(els[i], {
                boundElements: [...(els[i].boundElements ?? []), { type: "text", id: label.id }],
            });
            // beside its container, as Excalidraw orders bound text, so it stays before the container's frame
            els.splice(i + 1, 0, label);
            textIds.push(label.id);
        }
        return;
    }
    const dx = (u.x ?? el.x) - el.x;
    const dy = (u.y ?? el.y) - el.y;
    const textProps: Record<string, unknown> = {};
    if (dx !== 0 || dy !== 0) {
        textProps.x = els[t].x + dx;
        textProps.y = els[t].y + dy;
    }
    if (u.label != null) {
        textProps.text = u.label;
        textProps.originalText = u.label;
    }
    if (Object.keys(textProps).length > 0) {
        els[t] = bump(els[t], textProps, now);
    }
    if (u.label != null || u.width != null || u.height != null) {
        textIds.push(els[t].id);
    }
}

// --- arrow routing. convertToExcalidrawElements binds a skeleton arrow to its shapes without moving it there (it
// keeps the 100px stub its x, y put down), and nothing re-routes an arrow whose shape code moved, so applyAnswer
// lays every such arrow's bound ends on their shapes' outlines.

type Point = [number, number];

const ARROW_GAP = 8;

function center(el: ExcalidrawElement): Point {
    return [el.x + el.width / 2, el.y + el.height / 2];
}

// where the ray from el's center toward `toward` leaves its outline, pushed out by the gap; null when `toward`
// is inside el, as with overlapping shapes, where no straight arrow reads right.
function edgePoint(el: ExcalidrawElement, toward: Point): Point | null {
    const [cx, cy] = center(el);
    const dx = toward[0] - cx;
    const dy = toward[1] - cy;
    const hw = el.width / 2;
    const hh = el.height / 2;
    if (hw <= 0 || hh <= 0 || (dx === 0 && dy === 0)) {
        return null;
    }
    const rx = Math.abs(dx) / hw;
    const ry = Math.abs(dy) / hh;
    // t is the fraction of (dx, dy) at which the ray meets the outline
    let t = 1 / Math.max(rx, ry);
    if (el.type === "ellipse") {
        t = 1 / Math.hypot(rx, ry);
    } else if (el.type === "diamond") {
        t = 1 / (rx + ry);
    }
    if (t >= 1) {
        return null;
    }
    const s = t + ARROW_GAP / Math.hypot(dx, dy);
    return [cx + dx * s, cy + dy * s];
}

// where Excalidraw puts an arrow's label: the middle point, or the middle of the middle segment
function labelAnchor(points: readonly Point[]): Point {
    const mid = Math.floor(points.length / 2);
    if (points.length % 2 === 1) {
        return points[mid];
    }
    const [a, b] = [points[mid - 1], points[mid]];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

// routes els[i] in place, its label with it; an arrow it can't route stays as drawn
export function routeArrow(els: ExcalidrawElement[], i: number, now: number): void {
    const el = els[i];
    if (el.type !== "arrow" || el.points.length < 2) {
        return;
    }
    const shapeAt = (id: string | undefined) => els.find((s) => s.id === id && !s.isDeleted);
    const from = shapeAt(el.startBinding?.elementId);
    const to = shapeAt(el.endBinding?.elementId);
    const abs: Point[] = el.points.map((p) => [el.x + p[0], el.y + p[1]]);
    const last = abs.length - 1;
    // a bent arrow aims each end at its neighbor point; a straight one runs center to center
    const aimStart = last > 1 ? abs[1] : to ? center(to) : abs[last];
    const aimEnd = last > 1 ? abs[last - 1] : from ? center(from) : abs[0];
    const start = from ? edgePoint(from, aimStart) : abs[0];
    const end = to ? edgePoint(to, aimEnd) : abs[last];
    if (start == null || end == null) {
        return;
    }
    const routed: Point[] = [start, ...abs.slice(1, last), end];
    const xs = routed.map((p) => p[0] - start[0]);
    const ys = routed.map((p) => p[1] - start[1]);
    const binding = (b: typeof el.startBinding) => (b == null ? null : { ...b, focus: 0, gap: ARROW_GAP });
    els[i] = bump(
        el,
        {
            x: start[0],
            y: start[1],
            points: xs.map((x, k) => [x, ys[k]]),
            width: Math.max(...xs) - Math.min(...xs),
            height: Math.max(...ys) - Math.min(...ys),
            startBinding: binding(el.startBinding),
            endBinding: binding(el.endBinding),
        },
        now
    );
    const t = boundTextAt(els, el.id);
    if (t >= 0) {
        const [mx, my] = labelAnchor(routed);
        els[t] = bump(els[t], { x: mx - els[t].width / 2, y: my - els[t].height / 2 }, now);
    }
}

// added arrows, and arrows bound to a shape the answer moved or resized
function routeArrows(els: ExcalidrawElement[], addedIds: Set<string>, movedIds: Set<string>, now: number): void {
    els.forEach((el, i) => {
        if (el.type !== "arrow" || el.isDeleted || ("elbowed" in el && el.elbowed)) {
            return;
        }
        const ends = [el.startBinding?.elementId, el.endBinding?.elementId];
        if (addedIds.has(el.id) || ends.some((id) => id != null && movedIds.has(id))) {
            routeArrow(els, i, now);
        }
    });
}

// --- the last check: no shape the turn drew or changed sits on another (boardspread.ts plans the moves)

// a shape as the agent's line names it: its label's first line, or its kind
function shapeName(els: readonly ExcalidrawElement[], id: string): string {
    const el = els.find((e) => e.id === id);
    const t = boundTextAt(els, id);
    const words = el?.type === "text" ? el : t >= 0 ? els[t] : null;
    const line = words?.type === "text" ? (words.originalText || words.text).split("\n")[0].trim() : "";
    if (line === "") {
        return el?.type ?? id;
    }
    return `"${line.length > 30 ? `${line.slice(0, 29)}…` : line}"`;
}

/** The measured drawing (els) with the shapes the turn drew, changed or grew moved off any shape in `scope` they sit
 *  on (planSpread; `drawn` is the drawing before the measuring), each with its label, and the arrows bound to a moved or
 *  grown shape routed again. Edits els in place; how many shapes moved and the pairs left on one another, by name. */
function spreadDrawing(
    els: ExcalidrawElement[],
    drawn: readonly ExcalidrawElement[],
    scope: ReadonlySet<string>,
    touched: readonly string[],
    now: number
): { spread: number; overlaps: string[] } {
    const grown = resized(drawn, els);
    const plan = planSpread(els, scope, new Set([...touched, ...grown]), drawn);
    els.forEach((el, i) => {
        const owner = isBoundText(el) ? (el as { containerId: string }).containerId : el.id;
        const m = plan.moves.get(owner);
        if (m != null && !el.isDeleted) {
            els[i] = bump(el, { x: el.x + m.dx, y: el.y + m.dy }, now);
        }
    });
    if (plan.moves.size > 0 || grown.length > 0) {
        routeArrows(els, new Set(), new Set([...plan.moves.keys(), ...grown]), now);
    }
    return {
        spread: plan.moves.size,
        overlaps: plan.left.map(([a, b]) => `${shapeName(els, a)} on ${shapeName(els, b)}`),
    };
}

/** The same last check after text measured again on its own (refitText, once the board's faces have loaded): the
 *  shapes the measuring grew moved off what they now sit on in their drawing, which grows to hold them and pushes the
 *  drawings beside it (pushNeighbours). `after` is `before` measured; a new list, `after` itself in it when nothing
 *  grew. */
export function spreadGrown(
    before: readonly ExcalidrawElement[],
    after: readonly ExcalidrawElement[],
    now: number
): ExcalidrawElement[] {
    const els = [...after];
    const grown = resized(before, els);
    if (grown.length === 0) {
        return els;
    }
    const frames = new Set(grown.map((id) => els.find((el) => el.id === id)?.frameId ?? null));
    const scope = new Set(
        els.filter((el) => !el.isDeleted && !isFrame(el) && frames.has(el.frameId ?? null)).map((el) => el.id)
    );
    const { spread } = spreadDrawing(els, before, scope, [], now);
    if (spread === 0) {
        return els;
    }
    for (const frameId of frames) {
        const at = els.findIndex((el) => el.id === frameId && isFrame(el) && !el.isDeleted);
        const fit = unionBounds(els.filter((el) => el.frameId === frameId && !el.isDeleted));
        if (at < 0 || fit == null) {
            continue;
        }
        const f = els[at];
        const want = padded(fit);
        const bottom = Math.max(f.y + f.height, want.y + want.height);
        const right = Math.max(f.x + f.width, want.x + want.width);
        if (bottom > f.y + f.height || right > f.x + f.width) {
            els[at] = bump(f, { width: right - f.x, height: bottom - f.y }, now);
            pushNeighbours(els, f.id, now);
        }
    }
    return els;
}

// the shapes whose box the measuring changed: a box grown to its label, a caption wrapped
function resized(before: readonly ExcalidrawElement[], after: readonly ExcalidrawElement[]): string[] {
    const was = new Map(before.map((el) => [el.id, el]));
    return after
        .filter((el) => {
            const b = was.get(el.id);
            return b != null && !isBoundText(el) && (b.width !== el.width || b.height !== el.height);
        })
        .map((el) => el.id);
}

// --- drawings: each is a frame, its children before it as Excalidraw orders them

const DRAWING_GAP = 120; // between a new drawing and everything already on the board
const FRAME_PADDING = 40; // between a frame and its outermost shape
const EARLIER_TITLE = "Earlier drawings";

export function padded(b: Bounds): Record<string, number> {
    return {
        x: b.minX - FRAME_PADDING,
        y: b.minY - FRAME_PADDING,
        width: b.maxX - b.minX + 2 * FRAME_PADDING,
        height: b.maxY - b.minY + 2 * FRAME_PADDING,
    };
}

function newFrame(
    n: number,
    title: string | null,
    around: Bounds,
    now: number,
    style: DrawStyle = "hand-drawn"
): ExcalidrawElement {
    return newElement(crypto.randomUUID(), now, {
        type: "frame",
        ...padded(around),
        name: title,
        customData: { ...drawingData(n), ...styleData(style) },
    });
}

/** Pure: a board drawn before drawings were frames keeps its live shapes as one drawing, "Earlier drawings", number 1,
 *  the frame after its children. A board with a frame, or with nothing live, comes back as the same object, so shapes
 *  drawn loose beside drawings stay loose. Only for a board the drawer drew on: callers go through wrapEarlierIfDrawn. */
export function wrapEarlier(scene: BoardScene, now: number): BoardScene {
    const shown = live(scene.elements);
    if (shown.length === 0 || shown.some(isFrame)) {
        return scene;
    }
    const frame = newFrame(1, EARLIER_TITLE, unionBounds(shown), now);
    const elements = scene.elements.map((el) => (el.isDeleted ? el : bump(el, { frameId: frame.id }, now)));
    return { ...scene, elements: [...elements, frame] };
}

function liveFrameId(elements: readonly ExcalidrawElement[], id: string | undefined): string | null {
    return id != null && elements.some((el) => el.id === id && isFrame(el) && !el.isDeleted) ? id : null;
}

// The answer's shapes are in the drawer's own coordinates: the drawing moves right of everything on the board, level
// with its topmost shape (an empty board: the origin), and a frame is made around it, marked with the drawing's style.
function landNew(
    els: readonly ExcalidrawElement[],
    before: readonly ExcalidrawElement[],
    addedIds: ReadonlySet<string>,
    title: string | undefined,
    now: number,
    style: DrawStyle
): { elements: ExcalidrawElement[]; drawingId: string } {
    const board = unionBounds(live(before));
    const drawn = unionBounds(els.filter((el) => addedIds.has(el.id) && !el.isDeleted)) ?? {
        minX: 0,
        minY: 0,
        maxX: 0,
        maxY: 0,
    };
    const left = board == null ? 0 : board.maxX + DRAWING_GAP;
    const top = board == null ? 0 : board.minY;
    const dx = left + FRAME_PADDING - drawn.minX;
    const dy = top + FRAME_PADDING - drawn.minY;
    const n = Math.max(0, ...live(before).map((el) => drawingNumber(el) ?? 0)) + 1;
    const placed = { minX: drawn.minX + dx, minY: drawn.minY + dy, maxX: drawn.maxX + dx, maxY: drawn.maxY + dy };
    const frame = newFrame(n, title || null, placed, now, style);
    const moved = els.map((el) =>
        addedIds.has(el.id) ? patch(el, { x: el.x + dx, y: el.y + dy, frameId: frame.id }) : el
    );
    return { elements: [...moved, frame], drawingId: frame.id };
}

// An edit uses board coordinates: its shapes join the frame, just before it, and the frame refits to its children.
function landEdit(
    els: readonly ExcalidrawElement[],
    frameId: string,
    addedIds: ReadonlySet<string>,
    now: number
): { elements: ExcalidrawElement[]; drawingId: string } {
    const joined = els.filter((el) => addedIds.has(el.id)).map((el) => patch(el, { frameId }));
    const elements = els.filter((el) => !addedIds.has(el.id));
    const at = elements.findIndex((el) => el.id === frameId);
    elements.splice(at, 0, ...joined);
    const fit = unionBounds(elements.filter((el) => el.frameId === frameId && !el.isDeleted));
    if (fit != null) {
        elements[at + joined.length] = bump(elements[at + joined.length], padded(fit), now);
    }
    return { elements, drawingId: frameId };
}

// The drawing's live shapes with their bound text, as clearDrawing deletes them.
function drawingShapes(els: readonly ExcalidrawElement[], frameId: string): ExcalidrawElement[] {
    const inside = new Set(els.filter((el) => el.frameId === frameId && !el.isDeleted).map((el) => el.id));
    return els.filter(
        (el) =>
            !el.isDeleted &&
            (inside.has(el.id) || (isBoundText(el) && inside.has((el as { containerId: string }).containerId)))
    );
}

// An edit with a graph draws its drawing again: the drawing's live shapes go, each with its bound text, and the new
// layout takes their top-left (an empty drawing's: inside its frame's padding). els is the caller's working copy; the
// point the new shapes move to.
function clearDrawing(els: ExcalidrawElement[], frameId: string, now: number): Point {
    const frame = els.find((el) => el.id === frameId);
    const inside = new Set(els.filter((el) => el.frameId === frameId && !el.isDeleted).map((el) => el.id));
    const old = unionBounds(els.filter((el) => inside.has(el.id)));
    els.forEach((el, i) => {
        const bound = isBoundText(el) && inside.has((el as { containerId: string }).containerId);
        if (!el.isDeleted && (inside.has(el.id) || bound)) {
            els[i] = bump(el, { isDeleted: true }, now);
        }
    });
    return old == null ? [frame.x + FRAME_PADDING, frame.y + FRAME_PADDING] : [old.minX, old.minY];
}

// the added shapes moved as one block so its top-left is `to`
function moveAdded(els: readonly ExcalidrawElement[], addedIds: ReadonlySet<string>, to: Point): ExcalidrawElement[] {
    const drawn = unionBounds(els.filter((el) => addedIds.has(el.id) && !el.isDeleted));
    if (drawn == null) {
        return [...els];
    }
    const [dx, dy] = [to[0] - drawn.minX, to[1] - drawn.minY];
    return els.map((el) => (addedIds.has(el.id) ? patch(el, { x: el.x + dx, y: el.y + dy }) : el));
}

interface DrawingMove {
    drawing: string; // a drawing's frame id
    x: number; // the frame's new top-left corner
    y: number;
}

function parseMoves(move: string | undefined): DrawingMove[] {
    if (!move) {
        return [];
    }
    const parsed: unknown = JSON.parse(move);
    if (!Array.isArray(parsed)) {
        throw new Error("the answer's move is not a list");
    }
    return parsed.filter(
        (m): m is DrawingMove =>
            isObject(m) && typeof m.drawing === "string" && typeof m.x === "number" && typeof m.y === "number"
    );
}

// Drawings moved whole: each frame to its new top-left corner, and every shape in it, with its bound text, by as much,
// so the drawing looks as it did. A drawing you deleted while the drawer answered is skipped. The frames moved.
// (Also what pushNeighbours moves a drawing with.)
function moveDrawings(els: ExcalidrawElement[], moves: readonly DrawingMove[], now: number): string[] {
    const moved: string[] = [];
    for (const m of moves) {
        const frame = els.find((el) => el.id === m.drawing && !el.isDeleted && isFrame(el));
        if (frame == null) {
            continue;
        }
        const dx = m.x - frame.x;
        const dy = m.y - frame.y;
        const inside = new Set(els.filter((el) => el.frameId === frame.id && !el.isDeleted).map((el) => el.id));
        for (let i = 0; i < els.length && (dx !== 0 || dy !== 0); i++) {
            const el = els[i];
            const bound = isBoundText(el) && inside.has((el as { containerId: string }).containerId);
            if (!el.isDeleted && (el.id === frame.id || inside.has(el.id) || bound)) {
                els[i] = bump(el, { x: el.x + dx, y: el.y + dy }, now);
            }
        }
        moved.push(frame.id);
    }
    return moved;
}

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

// boxes that only touch do not overlap
function overlaps(a: Box, b: Box): boolean {
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

// An edit refits its frame to its children, so an uncapped one can grow the frame over the drawings beside it. Each other
// drawing the grown frame overlaps goes right, whole, to DRAWING_GAP past it (the gap the drawer's own move keeps); a
// drawing that move makes overlap goes the same way, left to right, until none does. A drawing moves at most once, and
// one the growth never reached stays where it is, even closer than the gap. Edits in place; the frames moved.
function pushNeighbours(els: ExcalidrawElement[], frameId: string, now: number): void {
    const placed = new Set([frameId]);
    for (;;) {
        const frames = els.filter((el) => isFrame(el) && !el.isDeleted);
        const fixed = frames.filter((f) => placed.has(f.id));
        const next = frames
            .filter((f) => !placed.has(f.id) && fixed.some((o) => overlaps(f, o)))
            .sort((a, b) => a.x - b.x)[0];
        if (next == null) {
            return;
        }
        // past everything it overlaps, and past what that move brings it to
        let left = next.x;
        for (let hit = fixed.find((o) => overlaps({ ...next, x: left }, o)); hit != null; ) {
            left = hit.x + hit.width + DRAWING_GAP;
            hit = fixed.find((o) => overlaps({ ...next, x: left }, o));
        }
        moveDrawings(els, [{ drawing: next.id, x: left, y: next.y }], now);
        placed.add(next.id);
    }
}

/** Re-wraps and re-measures the named text, and wraps the added captions that run into each other (addedIds). landAnswer
 * hands in Excalidraw's, so this module never loads it. */
export type MeasureText = (
    elements: readonly ExcalidrawElement[],
    textIds: readonly string[],
    addedIds: ReadonlySet<string>
) => ExcalidrawElement[];

const unmeasured: MeasureText = (elements) => [...elements];

// added (already converted) goes on top; update and remove skip ids the board no longer has, since you may have
// deleted them while the drawer answered. An answer edits the drawing it names while that frame is still on the
// board, and otherwise lands as a new drawing beside what the board holds (a frameless board's shapes were wrapped, when
// the drawer's, as the board was read: wrapEarlierIfDrawn; your own stay loose); an edit
// with a graph draws its drawing again (clearDrawing). Text is measured before the drawing lands, so its frame fits it
// as measured; then the last check moves what the turn drew, changed or grew off any shape of the drawing it sits on
// (spreadDrawing), and says how many it moved and what it could not. After an edit lands, the drawings its grown frame
// overlaps are pushed right (pushNeighbours); an answer that says `model` marks the frame it landed in as the board's
// model, and unmarks any other. A drawing has a style, clean or hand-drawn, kept on its frame (boardstyle.ts): a new
// drawing's frame is marked by the answer's, and an edit that names the other style restyles the drawing and marks its
// frame again. `undo` is the diff of the scene before and after, whatever the answer did.
export function applyAnswer(
    scene: BoardScene,
    answer: BoardAnswer,
    added: readonly ExcalidrawElement[],
    now: number,
    measureText: MeasureText = unmeasured
): AnswerResult {
    // a move is an answer of its own: it moves drawings already on the board, whole, and changes nothing else
    const moves = parseMoves(answer.move);
    if (moves.length > 0) {
        const els = [...scene.elements];
        const moved = moveDrawings(els, moves, now);
        if (moved.length === 0) {
            throw new Error("none of the drawings to move is on the board any more");
        }
        return {
            scene: { ...scene, elements: els },
            shapeIds: moved,
            marks: { added: [], changed: [] },
            renamed: {},
            textIds: [],
            drawingId: moved[0],
            undo: turnUndo(scene.elements, els),
            spread: 0,
            overlaps: [],
        };
    }
    const editing = liveFrameId(scene.elements, answer.drawingid);
    // the style it lands in: the answer's, else the edited frame's, else hand-drawn. An edit that names the other style
    // switches the drawing: what the drawing holds is restyled (the answer's own shapes came styled, boardconvert.ts), its
    // text measured again with the answer's. A graph redraw replaces all of the drawing, so it has nothing to restyle.
    const { style, switches } = landingOf(scene.elements, answer);
    const restyled = editing != null && switches && !answer.graph ? restyle(scene.elements, editing, style, now) : null;
    const addedIds = new Set(added.map((el) => el.id));
    const els = [...(restyled?.elements ?? scene.elements), ...added];
    // a redraw's shapes that stand for ones it replaces (redrawn id → replaced id), read from the drawing as it stood, with
    // its bound text, before clearDrawing deletes it
    const matches =
        editing != null && answer.graph
            ? redrawMatches(drawingShapes(scene.elements, editing), added)
            : new Map<string, string>();
    const redrawAt = editing != null && answer.graph ? clearDrawing(els, editing, now) : null;
    const liveAt = (id: string): number => els.findIndex((el) => el.id === id && !el.isDeleted);
    const addedShapeIds = added.filter((el) => !isBoundText(el)).map((el) => el.id);
    const shapeIds = [...addedShapeIds];
    const textIds: string[] = restyled ? [...restyled.textIds] : [];
    const movedIds = new Set<string>();
    const updatedIds: string[] = [];
    for (const u of parseUpdates(answer.update)) {
        const i = liveAt(u.id);
        if (i >= 0) {
            applyUpdate(els, i, u, now, textIds, style);
            shapeIds.push(u.id);
            updatedIds.push(u.id);
            if (u.x != null || u.y != null || u.width != null || u.height != null) {
                movedIds.add(u.id);
            }
        }
    }
    for (const id of answer.remove ?? []) {
        const i = liveAt(id);
        if (i < 0) {
            continue;
        }
        const t = boundTextAt(els, id);
        els[i] = bump(els[i], { isDeleted: true }, now);
        if (t >= 0) {
            els[t] = bump(els[t], { isDeleted: true }, now);
        }
    }
    routeArrows(els, addedIds, movedIds, now);
    const changedText = [...new Set(textIds)].filter((id) => liveAt(id) >= 0);
    const measured = [...measureText(els, changedText, addedIds)];
    // the last check, on the drawing as measured: what it drew, and the drawing it edits
    const scope = new Set(
        measured.filter((el) => addedIds.has(el.id) || (editing != null && el.frameId === editing)).map((el) => el.id)
    );
    const { spread, overlaps } = spreadDrawing(measured, els, scope, shapeIds, now);
    const landed =
        editing != null
            ? landEdit(redrawAt ? moveAdded(measured, addedIds, redrawAt) : measured, editing, addedIds, now)
            : landNew(measured, scene.elements, addedIds, answer.title, now, style);
    // the drawer's links (bare ids, "@new" for the drawing just landed) made links, on what it added and updated
    const linked = resolveLinks(
        landed.elements,
        new Set([...addedIds, ...parseUpdates(answer.update).map((u) => u.id)]),
        editing == null ? landed.drawingId : null
    );
    // only an edit grows a frame, so only an edit pushes; a new drawing's frame was marked as it was made, and an edit's
    // is marked now when it switched the drawing
    const room = editing == null ? [...linked] : markStyle(linked, landed.drawingId, style, now);
    if (editing != null) {
        pushNeighbours(room, landed.drawingId, now);
    }
    const final = answer.model ? markModelFrame(room, landed.drawingId, now) : room;
    // what an edit marks: what it added, less the redrawn shapes that matched a replaced one, and what it updated that it
    // did not add; a new drawing marks nothing, its dot says the whole drawing is new
    const marks =
        editing == null
            ? { added: [], changed: [] }
            : {
                  added: addedShapeIds.filter((id) => liveAt(id) >= 0 && !matches.has(id)),
                  changed: [...new Set(updatedIds)].filter((id) => liveAt(id) >= 0 && !addedIds.has(id)),
              };
    return {
        scene: { ...scene, elements: final },
        shapeIds: [...new Set(shapeIds)].filter((id) => liveAt(id) >= 0),
        marks,
        renamed: Object.fromEntries([...matches].map(([redrawnId, replacedId]) => [replacedId, redrawnId])),
        textIds: changedText,
        drawingId: landed.drawingId,
        undo: turnUndo(scene.elements, final),
        spread,
        overlaps,
    };
}

// a labelled box is one shape; a drawing's frame is not a shape
export function shapeCount(elements: readonly ExcalidrawElement[]): number {
    return live(elements).filter((el) => !isBoundText(el) && !isFrame(el) && el.type !== "selection").length;
}
