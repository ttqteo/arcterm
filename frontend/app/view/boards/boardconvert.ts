// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The one place a skeleton becomes Excalidraw elements and changed text is measured. Its own module so the
// applier's tests and the app's boot do not load the Excalidraw runtime: the applier and the canvas import it
// dynamically, the first time an answer arrives or a board shows.

import { convertToExcalidrawElements, exportToCanvas, exportToSvg, restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/data/transform";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import { BOUND_TEXT_PADDING, crowdedCaptionWidths, fitContainers, unwrapped } from "./boardfit";
import { layoutGrids, type MeasureAt } from "./boardgrid";
import { layoutAnswer, parseBoardGraph, type MeasureLabel } from "./boardlayout";
import {
    applyAnswer,
    facesToLoad,
    liveTextFaces,
    NUNITO,
    spreadGrown,
    unloadedFaces,
    withReadableFont,
    type AnswerResult,
    type BoardScene,
    type FaceNeed,
    type MeasureText,
} from "./boardmodel";
import { CLEAN_FACE, cleanSkeletons, landingOf } from "./boardstyle";

function parseSkeleton(skeleton: string): ExcalidrawElementSkeleton[] {
    const parsed: unknown = JSON.parse(skeleton);
    if (!Array.isArray(parsed)) {
        throw new Error("the skeleton is not a list of elements");
    }
    return parsed as ExcalidrawElementSkeleton[];
}

// new ids on every conversion, so a redraw never collides with the group it replaces
function convert(skeletons: ExcalidrawElementSkeleton[]): ExcalidrawElement[] {
    return convertToExcalidrawElements(skeletons, { regenerateIds: true });
}

// a graph's text as Excalidraw lands a new text, in the face given (its default when none), newlines kept
function measureLabel(fontFamily: number | undefined): MeasureLabel {
    return (text) => {
        const [el] = convertToExcalidrawElements([
            { type: "text", text, x: 0, y: 0, ...(fontFamily ? { fontFamily } : {}) },
        ]);
        return { width: el.width, height: el.height };
    };
}

// a text as it lands in the clean face at a size, newlines kept: what boardgrid.ts lays a lane board, a table and an answer
// box out over. Each text is measured once per landing (a layout asks again for every candidate line).
function measureAt(): MeasureAt {
    const seen = new Map<string, { width: number; height: number }>();
    return (text, fontSize) => {
        const key = `${fontSize}:${text}`;
        let size = seen.get(key);
        if (size == null) {
            const [el] = convertToExcalidrawElements([
                { type: "text", text, x: 0, y: 0, fontSize, fontFamily: CLEAN_FACE },
            ]);
            size = { width: el.width, height: el.height };
            seen.set(key, size);
        }
        return size;
    };
}

// an entry's one Excalidraw group is unique per landing (a chart's is): the converter keeps group ids as they are, so a lane
// board drawn again would otherwise share the group of the one it replaces
const newGroup = (id: string): string => `${id}-${crypto.randomUUID().slice(0, 8)}`;

// The answer's new shapes, converted: its add (the lane boards, tables and answer boxes in it laid out, boardgrid.ts), and
// its graph laid out (boardlayout.ts) with the add beside it; in a clean drawing every shape styled clean before it is
// converted, so its text lands measured in the clean face. The graph is measured in the face the board will show it in:
// the clean face in a clean drawing, else Nunito when withReadableFont will turn the board to it.
function addedOf(scene: BoardScene, answer: BoardAnswer): ExcalidrawElement[] {
    const landing = landingOf(scene.elements, answer);
    const clean = landing.style === "clean";
    const add = layoutGrids(answer.add ? parseSkeleton(answer.add) : [], measureAt(), newGroup);
    const graph = parseBoardGraph(answer.graph);
    let laid = add;
    if (graph != null) {
        const face = clean
            ? CLEAN_FACE
            : facesToLoad(scene.elements, answer.add, answer.graph, landing).families.includes(NUNITO)
              ? NUNITO
              : undefined;
        laid = layoutAnswer(graph, add, measureLabel(face), face);
    }
    return laid.length > 0 ? convert(clean ? cleanSkeletons(laid) : laid) : [];
}

// a box's label sits where Excalidraw puts it: in the middle of a centred one, at the box's padding for one aligned to a
// side (an answer box's words stay left); an arrow's stays where it was measured
function placed(text: ExcalidrawElement, container: ExcalidrawElement | undefined): Partial<ExcalidrawElement> {
    if (container == null || "points" in container) {
        return {};
    }
    const align = "textAlign" in text ? text.textAlign : "center";
    const x =
        align === "left"
            ? container.x + BOUND_TEXT_PADDING
            : align === "right"
              ? container.x + container.width - text.width - BOUND_TEXT_PADDING
              : container.x + (container.width - text.width) / 2;
    return { x, y: container.y + (container.height - text.height) / 2 };
}

/** Re-wraps and re-measures the named text against its container, through Excalidraw's own restore, from its words as
 *  written (unwrapped: the restore wraps the text it is handed, so an earlier wrap's breaks would stay); only the text's
 *  words and box are taken from it, so versions and everything else stay as the caller set them. A box its label wrapped
 *  past grows to hold it (fitContainers), and a bound text sits where its alignment puts it in its box (placed). The
 *  answer's landing measures its changed text with it, and the answer box's commit measures the person's words. */
export function measureTexts(elements: readonly ExcalidrawElement[], textIds: readonly string[]): ExcalidrawElement[] {
    if (textIds.length === 0) {
        return [...elements];
    }
    const restored = new Map(
        restoreElements(unwrapped(elements, textIds), null, { refreshDimensions: true, repairBindings: true }).map(
            (el) => [el.id, el]
        )
    );
    const wanted = new Set(textIds);
    const sized = elements.map((el) => {
        const r = restored.get(el.id);
        if (!wanted.has(el.id) || r == null || r.type !== "text") {
            return el;
        }
        return { ...el, text: r.text, x: r.x, y: r.y, width: r.width, height: r.height } as ExcalidrawElement;
    });
    // the box has grown to its label by now, so the label is placed in the box as it ends up
    const grown = fitContainers(sized, textIds);
    const byId = new Map(grown.map((el) => [el.id, el]));
    return grown.map((el) =>
        wanted.has(el.id) && el.type === "text" && el.containerId != null
            ? ({ ...el, ...placed(el, byId.get(el.containerId)) } as ExcalidrawElement)
            : el
    );
}

// the added captions that run into each other on their row wrapped to the width crowdedCaptionWidths gives each, through
// Excalidraw's own wrapping (a text that does not resize wraps to its width), keeping its anchor as aligned
function wrapCrowdedCaptions(
    elements: readonly ExcalidrawElement[],
    addedIds: ReadonlySet<string>
): ExcalidrawElement[] {
    const widths = crowdedCaptionWidths(elements, addedIds);
    if (widths.size === 0) {
        return [...elements];
    }
    const fixed = elements.map((el) => {
        const width = widths.get(el.id);
        if (width == null || el.type !== "text") {
            return el;
        }
        return { ...el, autoResize: false, width, text: el.originalText || el.text } as ExcalidrawElement;
    });
    const restored = new Map(restoreElements(fixed, null, { refreshDimensions: true }).map((el) => [el.id, el]));
    return fixed.map((el, i) => {
        const r = restored.get(el.id);
        if (!widths.has(el.id) || r == null || r.type !== "text") {
            return el;
        }
        const before = elements[i];
        const align = "textAlign" in before ? before.textAlign : "left";
        const shift =
            align === "center" ? (before.width - r.width) / 2 : align === "right" ? before.width - r.width : 0;
        return { ...el, text: r.text, x: before.x + shift, width: r.width, height: r.height } as ExcalidrawElement;
    });
}

// A board's drawing as an SVG data URL, for the thumbnail in Library → Boards' list: light strokes on nothing (the row is
// dark), a small margin, and no font data inlined (a few dozen pixels never show the face, and an inlined font would make
// every thumbnail megabytes). An <img> shows it, so nothing in the board's text can run.
export async function sceneThumbnail(scene: BoardScene): Promise<string> {
    const svg = await exportToSvg({
        elements: scene.elements.filter((el) => !el.isDeleted),
        appState: {
            exportBackground: false,
            exportWithDarkMode: true,
            viewBackgroundColor: "transparent",
        } as Partial<AppState>,
        files: scene.files as BinaryFiles,
        exportPadding: 8,
        skipInliningFonts: true,
    });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
}

// the answer on the scene, converted, in a face that can show its text (withReadableFont) and measured: a malformed answer
// throws, and the applier fails its turn. applyAnswer calls the measuring before the drawing lands, so an edited
// drawing's frame fits the text as measured, in the face it will show in; the text the font change touched is told
// back in textIds along with the answer's own changed text. The result's `undo` (what the landing did to the scene, the
// font change and the measuring included) comes through as applyAnswer made it.
export function landAnswer(scene: BoardScene, answer: BoardAnswer, now: number): AnswerResult {
    const added = addedOf(scene, answer);
    let fontChanged: string[] = [];
    const measureText: MeasureText = (elements, changedIds, addedIds) => {
        const fonted = withReadableFont(elements, now);
        fontChanged = fonted.changed;
        const measured = measureTexts(fonted.elements, [...new Set([...changedIds, ...fonted.changed])]);
        // after the face is set: a caption's width is the face's
        return wrapCrowdedCaptions(measured, addedIds);
    };
    const result = applyAnswer(scene, answer, added, now, measureText);
    return { ...result, textIds: [...new Set([...result.textIds, ...fontChanged])] };
}

// how long a landing waits on its faces before it measures anyway (refitText fixes the text once they have loaded)
const FACE_LOAD_MS = 5000;

// true once none of the faces `need` measures in is pending; a face still loading is waited on (the caller's deadline
// bounds it). Excalidraw swallows a face that failed (Fonts.fontFacesLoader logs it), so its export resolving does not
// say the faces are in: a face that failed counts as not loaded.
async function facesIn(need: FaceNeed): Promise<boolean> {
    const pending = unloadedFaces(document.fonts, need.families, need.chars);
    if (pending.length === 0) {
        return true;
    }
    await Promise.allSettled(pending.map((f) => f.loaded));
    return unloadedFaces(document.fonts, need.families, need.chars).length === 0;
}

/** Load the faces `need` names, with the subsets its letters fall in, so the text measured next is measured in the face
 *  it will show in. Excalidraw measures in whatever face the document holds: before its face has loaded, a text gets
 *  the fallback font's width, narrower than the face, and the canvas clips the words to it. Its faces are registered
 *  and fetched only when a canvas draws them (Fonts.loadSceneFonts) or a scene is exported (Fonts.loadElementsFonts),
 *  and an answer can land with no board open (boardapplier.ts): exportToCanvas, the one public call that loads them
 *  without a canvas, draws a line of the letters in each face onto a 1px canvas. True once every face the letters fall
 *  in has loaded (unloadedFaces); false when one failed or took past FACE_LOAD_MS, and the measuring goes on in what the
 *  document has. */
export async function loadFaces(need: FaceNeed): Promise<boolean> {
    if (need.families.length === 0 || need.chars === "") {
        return true;
    }
    const sample = convertToExcalidrawElements(
        need.families.map((fontFamily, i) => ({ type: "text", x: 0, y: i * 40, text: need.chars, fontFamily })),
        { regenerateIds: true }
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), FACE_LOAD_MS);
    });
    const loaded = exportToCanvas({
        elements: sample,
        appState: { exportBackground: false } as Partial<AppState>,
        files: null,
        maxWidthOrHeight: 1,
    }).then(
        () => facesIn(need),
        (e) => {
            console.warn("boards: the faces did not load", need.families, e);
            return false;
        }
    );
    try {
        return await Promise.race([loaded, late]);
    } finally {
        clearTimeout(timer);
    }
}

/** landAnswer once the faces the answer is measured in have loaded (facesToLoad, loadFaces): the drawing lands at the
 *  size its text shows at, open board or not. A face that would not load does not hold the answer back. */
export async function landAnswerInFaces(scene: BoardScene, answer: BoardAnswer, now: number): Promise<AnswerResult> {
    await loadFaces(facesToLoad(scene.elements, answer.add, answer.graph, landingOf(scene.elements, answer)));
    return landAnswer(scene, answer, now);
}

/** What refitText found: `loaded` false when the faces did not load (nothing was measured: try again later), else the
 *  new elements, null when nothing moved, and how many elements moved. */
export type Refit = { loaded: false } | { loaded: true; elements: ExcalidrawElement[] | null; moved: number };

// The board's text measured again once its faces have loaded: a board saved before its text was measured in its face (a
// drawing landed before this measured in faces, a face that would not load in time, a board turned to Nunito on
// opening) has the fallback font's width, and the canvas clips the words to it. The new elements carry each moved
// element's version bumped.
export async function refitText(elements: readonly ExcalidrawElement[], now: number): Promise<Refit> {
    const { ids } = liveTextFaces(elements);
    if (ids.length === 0) {
        return { loaded: true, elements: null, moved: 0 };
    }
    if (!(await loadFaces(facesToLoad(elements)))) {
        return { loaded: false };
    }
    // and the last check of a landing again: a box that grew here may now sit on its neighbour
    const measured = spreadGrown(elements, measureTexts(elements, ids), now);
    let moved = 0;
    const out = measured.map((el, i) => {
        const was = elements[i];
        const same = el.x === was.x && el.y === was.y && el.width === was.width && el.height === was.height;
        // a version bumped is a change too: an arrow routed again may keep its box and change its points
        if (el === was || (same && el.version === was.version)) {
            return was;
        }
        moved++;
        return {
            ...el,
            version: was.version + 1,
            versionNonce: Math.floor(Math.random() * 2 ** 31),
            updated: now,
        } as ExcalidrawElement;
    });
    return { loaded: true, elements: moved > 0 ? out : null, moved };
}
