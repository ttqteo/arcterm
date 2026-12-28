// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import JSZip from "jszip";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DeckError, failureLine, loadDeck, MAX_DECK_BYTES, missingPart, type DeckFailure } from "./pptxdeck";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), build: vi.fn() }));

vi.mock("@/util/fetchutil", () => ({ fetch: mocks.fetch }));
vi.mock("./pdfframe", () => ({ streamFileUrl: (path: string) => `http://wavesrv/${path}` }));
// the real ZIP reader; only the model is faked, since building one needs the browser's DOMParser
vi.mock("@aiden0z/pptx-renderer", async (original) => ({
    ...(await original<typeof import("@aiden0z/pptx-renderer")>()),
    buildPresentation: mocks.build,
}));

const load = (over: { size?: number; signal?: AbortSignal } = {}) =>
    loadDeck({ path: "d.pptx", version: 1, size: 10, signal: new AbortController().signal, ...over });

const serve = (bytes: Uint8Array) => mocks.fetch.mockResolvedValue(new Response(bytes as Uint8Array<ArrayBuffer>));

async function zip(entries: number): Promise<Uint8Array> {
    const z = new JSZip();
    for (let i = 0; i < entries; i++) {
        z.file(`ppt/x${i}.xml`, "");
    }
    return z.generateAsync({ type: "uint8array" });
}

function oleFile(stream: string): Uint8Array {
    const bytes = new Uint8Array(512);
    bytes.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    bytes.set(Array.from(stream, (c) => [c.charCodeAt(0), 0]).flat(), 128);
    return bytes;
}

async function failureOf(promise: Promise<unknown>): Promise<DeckFailure> {
    const err = await promise.then(
        () => null,
        (e: unknown) => e
    );
    expect(err).toBeInstanceOf(DeckError);
    return (err as DeckError).failure;
}

beforeEach(() => {
    mocks.fetch.mockReset();
    mocks.build.mockReset().mockReturnValue({ slides: [{}], width: 960, height: 720 });
    // the reader adds one stylesheet to the page
    vi.stubGlobal("document", { getElementById: () => ({}) });
});

describe("loadDeck", () => {
    it("refuses a deck over 100 MB without fetching it", async () => {
        expect(await failureOf(load({ size: MAX_DECK_BYTES + 1 }))).toBe("toolarge");
        expect(mocks.fetch).not.toHaveBeenCalled();
    });

    it("opens a deck of 100 MB, never from a cache", async () => {
        serve(await zip(1));
        const deck = await load({ size: MAX_DECK_BYTES });
        expect(deck).toMatchObject({ count: 1, width: 960, height: 720 });
        expect(mocks.fetch.mock.calls[0][1]).toMatchObject({ cache: "no-store" });
    });

    it("tells a password-protected deck from a damaged one", async () => {
        serve(oleFile("EncryptedPackage"));
        expect(await failureOf(load())).toBe("password");
        serve(oleFile("PowerPoint Document"));
        expect(await failureOf(load())).toBe("damaged");
        serve(new TextEncoder().encode("not a zip"));
        expect(await failureOf(load())).toBe("damaged");
    });

    it("names a deck past the ZIP limits", async () => {
        serve(await zip(4001));
        expect(await failureOf(load())).toBe("limits");
    });

    it("names a deck with no slides", async () => {
        serve(await zip(1));
        mocks.build.mockReturnValue({ slides: [] });
        expect(await failureOf(load())).toBe("empty");
    });

    it("names a file that cannot be read", async () => {
        mocks.fetch.mockResolvedValue(new Response(null, { status: 404 }));
        expect(await failureOf(load())).toBe("unreadable");
        mocks.fetch.mockRejectedValue(new TypeError("network"));
        expect(await failureOf(load())).toBe("unreadable");
    });

    it("rejects with the abort, not a failure of the deck", async () => {
        const abort = new AbortController();
        mocks.fetch.mockImplementation(async () => {
            abort.abort();
            throw new Error("Request canceled");
        });
        await expect(load({ signal: abort.signal })).rejects.toBe(abort.signal.reason);
    });

    it("stops reading the file on an abort, which fetch itself never hears", async () => {
        const abort = new AbortController();
        const cancel = vi.fn();
        const body = new ReadableStream({ pull: () => abort.abort(), cancel });
        mocks.fetch.mockResolvedValue(new Response(body));
        const thrown = await load({ signal: abort.signal }).catch((e: unknown) => e);
        expect(abort.signal.aborted).toBe(true);
        expect(thrown).toBe(abort.signal.reason);
        expect(cancel).toHaveBeenCalledOnce();
        // Tauri's http plugin answers an abort after the read with a rejection nobody can catch
        expect(mocks.fetch.mock.calls[0][1]).not.toHaveProperty("signal");
    });
});

describe("failureLine", () => {
    it.each<[DeckFailure, string]>([
        ["toolarge", "This deck is 101.0 MB. arcterm draws decks up to 100.0 MB."],
        ["password", "This deck is password-protected."],
        ["limits", "This deck unpacks to more than arcterm draws."],
        ["damaged", "This deck is damaged, or is not a PowerPoint file."],
        ["empty", "This deck has no slides."],
        ["unreadable", "This file cannot be read."],
    ])("%s", (failure, line) => {
        expect(failureLine(failure, 101 * 1024 * 1024)).toBe(line);
    });
});

describe("missingPart", () => {
    const parts = { charts: 1, diagrams: 1, metafiles: ["a.emf"] };
    const all = { nodeError: false, charts: 1, diagrams: 1, images: ["ppt/media/a.emf:emf-bitmap"] };

    it("is false when everything the slide asks for drew", () => {
        expect(missingPart(parts, all)).toBe(false);
        expect(missingPart({ charts: 0, diagrams: 0, metafiles: [] }, { ...all, charts: 0, images: [] })).toBe(false);
    });

    it("is true for a node error", () => {
        expect(missingPart(parts, { ...all, nodeError: true })).toBe(true);
    });

    it("is true for a chart, SmartArt or metafile that drew nothing", () => {
        expect(missingPart(parts, { ...all, charts: 0 })).toBe(true);
        expect(missingPart(parts, { ...all, diagrams: 0 })).toBe(true);
        expect(missingPart(parts, { ...all, images: ["ppt/media/b.emf:emf-bitmap"] })).toBe(true);
        expect(missingPart({ ...parts, metafiles: ["a.wmf"] }, all)).toBe(true);
    });
});
