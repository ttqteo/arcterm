// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A .docx read through wavesrv and turned into HTML pages with docx-preview, which is imported when the first document
// opens. The library drops or misreads a few things a reader would notice: docxtree.ts puts them right around it.

import {
    blankPageNumbers,
    breakPages,
    continuedLists,
    hasUndrawn,
    joinCounters,
    unwrapText,
    type DocNode,
} from "./docxtree";
import { formatSize } from "./filetabload";
import { fetchOfficeFile, isEncrypted, MAX_OFFICE_BYTES } from "./officefile";

// one XML part of this size takes the page about 4 s to draw, with nothing else moving (13.6 MB took 1.8 s)
const MAX_XML_BYTES = 32 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 256 * 1024 * 1024;

export type DocFailure = "toolarge" | "password" | "limits" | "damaged" | "unreadable";

export class DocError extends Error {
    readonly failure: DocFailure;
    readonly cause: unknown; // what the fetch or the library threw

    constructor(failure: DocFailure, cause?: unknown) {
        super(`docx: ${failure}`);
        this.name = "DocError";
        this.failure = failure;
        this.cause = cause;
    }
}

export function docFailureLine(failure: DocFailure, size: number): string {
    switch (failure) {
        case "toolarge":
            return `This document is ${formatSize(size)}. arcterm draws documents up to ${formatSize(MAX_OFFICE_BYTES)}.`;
        case "password":
            return "This document is password-protected.";
        case "limits":
            return "This document unpacks to more than arcterm draws.";
        case "damaged":
            return "This document is damaged, or is not a Word file.";
        case "unreadable":
            return "This file cannot be read.";
    }
}

export interface WordDoc {
    /** the stylesheets and the pages, for a shadow root: the document's CSS and the app's never meet */
    nodes: Node[];
    /** a chart, a SmartArt drawing or an embedded object is in the file and not in the pages */
    missing: boolean;
    /** nothing to do: all a document holds goes with its nodes */
    close(): void;
}

/** Pure: whether the unpacked parts are more than one view should hold. */
export function unpacksTooBig(parts: { name: string; bytes: number }[]): boolean {
    return (
        parts.some((p) => /\.xml$/i.test(p.name) && p.bytes > MAX_XML_BYTES) ||
        parts.reduce((sum, p) => sum + p.bytes, 0) > MAX_UNPACKED_BYTES
    );
}

// the parts whose text a reader sees, but for headers and footers: a simple field there is nearly always the page
// number, which is not shown (blankPageNumbers)
const TEXT_PART = /^word\/(document|footnotes|endnotes)\d*\.xml$/i;
const RENDER = {
    className: "docx",
    // an embedded font would come from a blob: URL, which the app's CSP refuses
    ignoreFonts: true,
    // data: URLs go with the page's elements; the library never revokes a blob: URL
    useBase64URL: true,
    // keep sections that share a page on one; breakPages has put in the breaks
    ignoreLastRenderedPageBreak: false,
    // an HTML part would run in an iframe of the app
    renderAltChunks: false,
};

// a document whose first paragraph starts a page gets a page with nothing on it before that
function dropEmptyPages(nodes: Node[]): void {
    for (const wrapper of nodes.filter((n): n is Element => n.nodeName === "DIV")) {
        for (const page of Array.from(wrapper.children)) {
            const texts = Array.from(page.querySelectorAll(":scope > article"));
            if (wrapper.childElementCount > 1 && texts.every((t) => t.childElementCount === 0)) {
                page.remove();
            }
        }
    }
}

type WordStyle = { id?: string; basedOn?: string; paragraphProps?: { pageBreakBefore?: boolean } };

// a style without the setting takes its base style's
function styleBreaksBefore(styles: Map<string, WordStyle>, name: string | undefined): boolean {
    const seen = new Set<WordStyle>();
    for (let s = styles.get(name); s != null && !seen.has(s); s = styles.get(s.basedOn)) {
        if (s.paragraphProps?.pageBreakBefore != null) {
            return s.paragraphProps.pageBreakBefore;
        }
        seen.add(s);
    }
    return false;
}

/** Rejects with a DocError, or with the abort when `signal` ends the load. */
export async function loadDoc(p: {
    path: string;
    version: number;
    size: number;
    signal: AbortSignal;
}): Promise<WordDoc> {
    const { path, version, size, signal } = p;
    if (size > MAX_OFFICE_BYTES) {
        throw new DocError("toolarge");
    }
    const fail = (failure: DocFailure, cause?: unknown): never => {
        signal.throwIfAborted();
        throw new DocError(failure, cause);
    };
    const [lib, { default: JSZip }, buffer] = await Promise.all([
        import("docx-preview"),
        import("jszip"),
        fetchOfficeFile(path, version, signal),
    ]).catch((err) => fail("unreadable", err));
    try {
        const zip = await JSZip.loadAsync(buffer);
        const files = Object.values(zip.files).filter((f) => !f.dir);
        // the size an entry declares, which JSZip reads and does not type
        const bytesOf = (f: unknown) => (f as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
        if (unpacksTooBig(files.map((f) => ({ name: f.name, bytes: bytesOf(f) })))) {
            throw new DocError("limits");
        }
        let missing = false;
        let changed = false;
        for (const f of files.filter((f) => TEXT_PART.test(f.name))) {
            const xml = await f.async("string");
            missing ||= hasUndrawn(xml);
            const text = unwrapText(xml);
            if (text !== xml) {
                zip.file(f.name, text, { compression: "STORE" });
                changed = true;
            }
        }
        // DEFLATE keeps the untouched entries as they are packed
        const input = changed ? await zip.generateAsync({ type: "arraybuffer", compression: "DEFLATE" }) : buffer;
        const doc = await lib.parseAsync(input, RENDER);
        if (doc.documentPart?.body == null) {
            throw new Error("no document part");
        }
        signal.throwIfAborted();
        const styles = new Map((doc.stylesPart?.styles ?? []).map((s: WordStyle) => [s.id, s])) as Map<
            string,
            WordStyle
        >;
        breakPages(doc.documentPart.body, (name) => styleBreaksBefore(styles, name));
        for (const part of doc.parts as { rootElement?: DocNode }[]) {
            if (part.rootElement != null) {
                blankPageNumbers(part.rootElement);
            }
        }
        const nodes = await lib.renderDocument(doc, RENDER);
        const continued = continuedLists(doc.numberingPart?.numberings ?? []);
        if (continued.size > 0) {
            for (const style of nodes.filter((n) => n.nodeName === "STYLE")) {
                style.textContent = joinCounters(style.textContent ?? "", continued);
            }
        }
        dropEmptyPages(nodes);
        signal.throwIfAborted();
        return { nodes, missing, close: () => {} };
    } catch (err) {
        if (err instanceof DocError) {
            throw err;
        }
        return fail(isEncrypted(new Uint8Array(buffer)) ? "password" : "damaged", err);
    }
}
