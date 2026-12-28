// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A .pptx read through wavesrv and drawn slide by slide with @aiden0z/pptx-renderer
// (docs/superpowers/specs/2026-12-28-pptx-view-design.md). The library is imported when the first deck opens.

import { fetch } from "@/util/fetchutil";
import type { PresentationData, SlideData } from "@aiden0z/pptx-renderer";
import type { EChartsType } from "echarts/core";
import { formatSize } from "./filetabload";
import { streamFileUrl } from "./pdfframe";

type Library = typeof import("@aiden0z/pptx-renderer");

export const MAX_DECK_BYTES = 100 * 1024 * 1024;

export type DeckFailure = "toolarge" | "password" | "limits" | "damaged" | "empty" | "unreadable";

export class DeckError extends Error {
    readonly failure: DeckFailure;
    readonly cause: unknown; // what the fetch or the library threw

    constructor(failure: DeckFailure, cause?: unknown) {
        super(`pptx: ${failure}`);
        this.name = "DeckError";
        this.failure = failure;
        this.cause = cause;
    }
}

export function failureLine(failure: DeckFailure, size: number): string {
    switch (failure) {
        case "toolarge":
            return `This deck is ${formatSize(size)}. arcterm draws decks up to ${formatSize(MAX_DECK_BYTES)}.`;
        case "password":
            return "This deck is password-protected.";
        case "limits":
            return "This deck unpacks to more than arcterm draws.";
        case "damaged":
            return "This deck is damaged, or is not a PowerPoint file.";
        case "empty":
            return "This deck has no slides.";
        case "unreadable":
            return "This file cannot be read.";
    }
}

export interface DrawnSlide {
    element: HTMLElement;
    hidden: boolean;
    missing: Promise<boolean>;
    dispose(): void;
}

export interface Deck {
    count: number;
    width: number;
    height: number;
    /**
     * Throws when the slide fails. Put `element` in the document before the next animation frame: a chart draws then,
     * and only into a slide that is in it.
     */
    draw(index: number, on: { url(href: string): void; slide(index: number): void }): DrawnSlide;
    close(): void;
}

// Tailwind's preflight caps a picture at its box's width, and a cropped one is wider than its box
function resetPictures(): void {
    if (document.getElementById("pptx-reset") == null) {
        const style = document.createElement("style");
        style.id = "pptx-reset";
        style.textContent = "[data-pptx-slide] img, [data-pptx-slide] video { max-width: none; }";
        document.head.appendChild(style);
    }
}

// a password-protected deck is no ZIP but an OLE file that names an EncryptedPackage stream
const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENCRYPTED_STREAM = Array.from("EncryptedPackage", (c) => [c.charCodeAt(0), 0]).flat();

function isEncrypted(bytes: Uint8Array): boolean {
    if (!OLE_MAGIC.every((b, i) => bytes[i] === b)) {
        return false;
    }
    for (let at = bytes.indexOf(ENCRYPTED_STREAM[0]); at >= 0; at = bytes.indexOf(ENCRYPTED_STREAM[0], at + 1)) {
        if (ENCRYPTED_STREAM.every((b, i) => bytes[at + i] === b)) {
            return true;
        }
    }
    return false;
}

function parseFailure(bytes: Uint8Array, err: unknown): DeckFailure {
    if (err instanceof Error && err.message.startsWith("PPTX zip limit exceeded")) {
        return "limits";
    }
    return isEncrypted(bytes) ? "password" : "damaged";
}

// What a slide's XML asks for that the library can leave undrawn without saying so.
export interface SlideParts {
    charts: number;
    diagrams: number;
    metafiles: string[]; // the file names of its EMF and WMF pictures
}

export interface DrawnParts {
    nodeError: boolean;
    charts: number; // charts that drew a series
    diagrams: number; // SmartArt drawing parts that hold a shape
    images: string[]; // the keys of the pictures the library made for this slide
}

/** Pure: whether something on the slide is not there. An EMF that drew is keyed "<path>:emf-…"; a WMF never is. */
export function missingPart(parts: SlideParts, drawn: DrawnParts): boolean {
    return (
        drawn.nodeError ||
        drawn.charts < parts.charts ||
        drawn.diagrams < parts.diagrams ||
        parts.metafiles.some((name) => !drawn.images.some((key) => key.includes(`/${name}:emf-`)))
    );
}

function fileName(path: string): string {
    return path.slice(path.lastIndexOf("/") + 1);
}

// Hidden (its own cNvPr, or a group's around it), or in a Fallback the library does not draw. It draws the one of an
// embedded object (an Excel sheet, an old equation), whose AlternateContent sits in graphicData: the preview picture is
// only there, as the Choice asks for VML.
function isLeftOut(el: Element): boolean {
    for (let at: Element | null = el; at != null; at = at.parentElement) {
        if (at.localName === "Fallback" && at.parentElement?.parentElement?.localName !== "graphicData") {
            return true;
        }
        const props = Array.from(at.children).find((c) => c.localName.startsWith("nv"));
        const hidden = Array.from(props?.children ?? [])
            .find((c) => c.localName === "cNvPr")
            ?.getAttribute("hidden");
        if (hidden === "1" || hidden === "true") {
            return true;
        }
    }
    return false;
}

function readSlideParts(slide: SlideData): SlideParts {
    const xml = new DOMParser().parseFromString(slide.sourceXml ?? "", "application/xml");
    const all = (name: string) => Array.from(xml.getElementsByTagNameNS("*", name)).filter((el) => !isLeftOut(el));
    const uris = all("graphicData").map((el) => el.getAttribute("uri") ?? "");
    const metafiles = all("pic").flatMap((pic) => {
        const embed = pic.getElementsByTagNameNS("*", "blip")[0]?.getAttribute("r:embed");
        const target = embed ? slide.rels.get(embed)?.target : undefined;
        return target != null && /\.(emf|wmf)$/i.test(target) ? [fileName(target)] : [];
    });
    return {
        charts: uris.filter((uri) => uri.includes("/chart")).length,
        diagrams: uris.filter((uri) => uri.includes("/diagram")).length,
        metafiles,
    };
}

function drawingCount(presentation: PresentationData, slide: SlideData): number {
    return Array.from(slide.rels.values()).filter((rel) => {
        if (!rel.type.includes("diagramDrawing") && !rel.target.includes("diagrams/drawing")) {
            return false;
        }
        const part = presentation.diagramDrawings?.get(`ppt/diagrams/${fileName(rel.target)}`);
        return part != null && /<(\w+:)?(sp|pic|cxnSp|grpSp)[\s/>]/.test(part);
    }).length;
}

function makeDeck(lib: Library, presentation: PresentationData): Deck {
    resetPictures();
    const parts = new Map<number, SlideParts>();
    const live = new Set<DrawnSlide>();

    const draw: Deck["draw"] = (index, on) => {
        const slide = presentation.slides[index];
        // the first draw of a slide drops its XML, so what it asks for is read before
        let asked = parts.get(index);
        if (asked == null) {
            asked = readSlideParts(slide);
            parts.set(index, asked);
        }
        let nodeError = false;
        let disposed = false;
        const images = new Map<string, string>();
        const charts = new Set<EChartsType>();
        const openWeb = (href: string) => {
            if (/^(https?|mailto):/i.test(href)) {
                on.url(href);
            }
        };
        const handle = lib.renderSlide(presentation, slide, {
            externalMedia: "block",
            pdfjs: false,
            mediaUrlCache: images,
            chartInstances: charts,
            onNodeError: (_nodeId, err) => {
                console.warn(`pptx: slide ${index + 1} has a part that failed`, err);
                nodeError = true;
            },
            onNavigate: (to) => {
                if (to.slideIndex != null) {
                    on.slide(to.slideIndex);
                } else if (to.url != null) {
                    openWeb(to.url);
                }
            },
        });
        const element = handle.element;
        // Neither what a slide inherits (the app's font, line height, text colour, unselectable text) nor the reset's
        // rule on pictures may reach it: each shifts, hides or uncrops. The library fits text to its box again two
        // frames from now, under these.
        element.dataset.pptxSlide = "";
        Object.assign(element.style, { font: "initial", color: "#000", userSelect: "text", webkitUserSelect: "text" });
        // a web link in text is an <a target="_blank">: caught on the way down, before the library's own handlers
        const follow = (e: MouseEvent) => {
            const link = (e.target as Element).closest("a[href]");
            if (link == null) {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            if (e.type === "click") {
                openWeb(link.getAttribute("href"));
            }
        };
        element.addEventListener("click", follow, true);
        element.addEventListener("auxclick", follow, true);

        const drawn: DrawnSlide = {
            element,
            hidden: slide.hidden === true,
            missing: handle.ready.then(
                () =>
                    !disposed &&
                    missingPart(asked, {
                        nodeError,
                        charts: Array.from(charts).filter(
                            (c) => !c.isDisposed() && (c.getOption().series as unknown[] | undefined)?.length > 0
                        ).length,
                        diagrams: drawingCount(presentation, slide),
                        images: Array.from(images.keys()),
                    })
            ),
            dispose: () => {
                if (disposed) {
                    return;
                }
                disposed = true;
                live.delete(drawn);
                handle.dispose();
                images.forEach((url) => URL.revokeObjectURL(url));
                images.clear();
            },
        };
        live.add(drawn);
        return drawn;
    };

    return {
        count: presentation.slides.length,
        width: presentation.width,
        height: presentation.height,
        draw,
        close: () => live.forEach((slide) => slide.dispose()),
    };
}

async function fetchDeck(path: string, version: number, signal: AbortSignal): Promise<ArrayBuffer> {
    // The signal ends the read below and is not given to fetch: Tauri's http plugin keeps listening to it after the
    // body is read, and an abort then cancels a request the host has dropped, which rejects with nobody to catch it.
    const resp = await fetch(streamFileUrl(path, version), { cache: "no-store" });
    if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
    }
    return new Response(resp.body.pipeThrough(new TransformStream(), { signal })).arrayBuffer();
}

/** Rejects with a DeckError, or with the abort when `signal` ends the load. */
export async function loadDeck(p: { path: string; version: number; size: number; signal: AbortSignal }): Promise<Deck> {
    const { path, version, size, signal } = p;
    if (size > MAX_DECK_BYTES) {
        throw new DeckError("toolarge");
    }
    const fail = (failure: DeckFailure, cause?: unknown): never => {
        signal.throwIfAborted();
        throw new DeckError(failure, cause);
    };
    const [lib, buffer] = await Promise.all([import("@aiden0z/pptx-renderer"), fetchDeck(path, version, signal)]).catch(
        (err) => fail("unreadable", err)
    );
    let presentation: PresentationData;
    try {
        const files = await lib.parseZipLazyMedia(buffer, lib.RECOMMENDED_ZIP_LIMITS);
        presentation = lib.buildPresentation(files, { lazySlides: true });
    } catch (err) {
        return fail(parseFailure(new Uint8Array(buffer), err), err);
    }
    signal.throwIfAborted();
    if (presentation.slides.length === 0) {
        fail("empty");
    }
    return makeDeck(lib, presentation);
}
