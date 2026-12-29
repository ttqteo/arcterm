// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import JSZip from "jszip";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DocError, docFailureLine, loadDoc, unpacksTooBig, type DocFailure } from "./docxfile";
import { MAX_OFFICE_BYTES } from "./officefile";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), parse: vi.fn(), render: vi.fn() }));

vi.mock("@/util/fetchutil", () => ({ fetch: mocks.fetch }));
vi.mock("./pdfframe", () => ({ streamFileUrl: (path: string) => `http://wavesrv/${path}` }));
// parsing and drawing need the browser's DOM: the real library runs in the docx-view scenario
vi.mock("docx-preview", () => ({ parseAsync: mocks.parse, renderDocument: mocks.render }));

const load = (over: { size?: number; signal?: AbortSignal } = {}) =>
    loadDoc({ path: "d.docx", version: 1, size: 10, signal: new AbortController().signal, ...over });

const serve = (bytes: Uint8Array) => mocks.fetch.mockResolvedValue(new Response(bytes as Uint8Array<ArrayBuffer>));

function docx(xml: string): Promise<Uint8Array> {
    const zip = new JSZip();
    zip.file("word/document.xml", xml);
    zip.file("word/media/a.png", "picture");
    return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

function oleFile(stream: string): Uint8Array {
    const bytes = new Uint8Array(512);
    bytes.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    bytes.set(Array.from(stream, (c) => [c.charCodeAt(0), 0]).flat(), 128);
    return bytes;
}

async function failureOf(promise: Promise<unknown>): Promise<DocFailure> {
    const err = await promise.then(
        () => null,
        (e: unknown) => e
    );
    expect(err).toBeInstanceOf(DocError);
    return (err as DocError).failure;
}

beforeEach(() => {
    mocks.fetch.mockReset();
    mocks.parse.mockReset().mockResolvedValue({ documentPart: { body: { children: [] } }, parts: [] });
    mocks.render.mockReset().mockResolvedValue([]);
});

describe("loadDoc", () => {
    it("refuses a document over 100 MB without fetching it", async () => {
        expect(await failureOf(load({ size: MAX_OFFICE_BYTES + 1 }))).toBe("toolarge");
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("hands the library the file as it is when nothing in it needs a change", async () => {
        const bytes = await docx("<w:p/>");
        serve(bytes);
        expect(await load()).toMatchObject({ missing: false });
        expect(new Uint8Array(mocks.parse.mock.calls[0][0])).toEqual(bytes);
    });

    it("hands it a caption's number out of its simple field, with the other parts whole", async () => {
        serve(await docx(`<w:p><w:fldSimple w:instr="SEQ"><w:r/></w:fldSimple></w:p>`));
        await load();
        const zip = await JSZip.loadAsync(mocks.parse.mock.calls[0][0]);
        expect(await zip.file("word/document.xml").async("string")).toBe("<w:p><w:r/></w:p>");
        expect(await zip.file("word/media/a.png").async("string")).toBe("picture");
    });

    it("says when the file holds a part the library does not draw", async () => {
        serve(await docx(`<w:p><c:chart r:id="rId1"/></w:p>`));
        expect(await load()).toMatchObject({ missing: true });
    });

    it("tells a password-protected document from a damaged one", async () => {
        serve(oleFile("EncryptedPackage"));
        expect(await failureOf(load())).toBe("password");
        serve(oleFile("WordDocument"));
        expect(await failureOf(load())).toBe("damaged");
        serve(new TextEncoder().encode("not a zip"));
        expect(await failureOf(load())).toBe("damaged");
        serve(await docx("<w:p/>"));
        mocks.parse.mockResolvedValue({ parts: [] });
        expect(await failureOf(load())).toBe("damaged");
    });

    it("names a file that cannot be read", async () => {
        mocks.fetch.mockResolvedValue(new Response(null, { status: 404 }));
        expect(await failureOf(load())).toBe("unreadable");
    });

    it("rejects with the abort, not a failure of the document", async () => {
        const abort = new AbortController();
        serve(await docx("<w:p/>"));
        mocks.parse.mockImplementation(async () => {
            abort.abort();
            throw new Error("half a document");
        });
        const thrown = await load({ signal: abort.signal }).catch((e: unknown) => e);
        expect(abort.signal.aborted).toBe(true);
        expect(thrown).toBe(abort.signal.reason);
    });
});

describe("unpacksTooBig", () => {
    const MB = 1024 * 1024;

    it("limits one XML part and the whole, not one picture", () => {
        expect(unpacksTooBig([{ name: "word/document.xml", bytes: 32 * MB }])).toBe(false);
        expect(unpacksTooBig([{ name: "word/document.xml", bytes: 32 * MB + 1 }])).toBe(true);
        expect(unpacksTooBig([{ name: "word/media/a.bmp", bytes: 60 * MB }])).toBe(false);
        expect(unpacksTooBig(Array.from({ length: 5 }, () => ({ name: "word/media/a.bmp", bytes: 60 * MB })))).toBe(
            true
        );
    });
});

describe("docFailureLine", () => {
    it.each<[DocFailure, string]>([
        ["toolarge", "This document is 101.0 MB. arcterm draws documents up to 100.0 MB."],
        ["password", "This document is password-protected."],
        ["limits", "This document unpacks to more than arcterm draws."],
        ["damaged", "This document is damaged, or is not a Word file."],
        ["unreadable", "This file cannot be read."],
    ])("%s", (failure, line) => {
        expect(docFailureLine(failure, 101 * 1024 * 1024)).toBe(line);
    });
});
