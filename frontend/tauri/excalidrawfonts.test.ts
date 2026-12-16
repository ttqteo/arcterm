// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { existsSync, readFileSync, statSync } from "fs";
import { basename, dirname, resolve } from "path";
import { describe, expect, it } from "vitest";
import { brotliDecompressSync } from "zlib";
import { CLEAN_FACE_FILE, EXCALIDRAW_FONT_OVERRIDES, LIBERATION_FILE, NUNITO_FILES } from "./excalidrawfonts";

// every Vietnamese letter, lower and upper case: ă â đ ê ô ơ ư, then each vowel with its five tones
const VIETNAMESE = "ăâđêôơưĂÂĐÊÔƠƯàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ";
const VIETNAMESE_BOTH_CASES = [...new Set([...VIETNAMESE, ...VIETNAMESE.toUpperCase()])];

// WOFF2's table directory names a table by an index into a fixed list; only the ones this reader must tell apart.
const TAG_CMAP = 0;
const TAG_GLYF = 10;
const TAG_LOCA = 11;
const TAG_EXPLICIT = 63;

function readBase128(buf: Buffer, at: number): [value: number, next: number] {
    let value = 0;
    for (let i = 0; i < 5; i++) {
        const byte = buf[at + i];
        value = value * 128 + (byte & 0x7f);
        if ((byte & 0x80) === 0) {
            return [value, at + i + 1];
        }
    }
    throw new Error("bad UIntBase128 in the woff2 table directory");
}

// The bytes of a WOFF2 file's cmap table. WOFF2 stores every table in one brotli stream, in directory order; cmap is
// never transformed, so it starts after the stored length of each table before it (transformLength for a transformed
// one, origLength for the rest).
function woff2Cmap(file: Buffer): Buffer {
    expect(file.toString("latin1", 0, 4)).toBe("wOF2");
    const numTables = file.readUInt16BE(12);
    const compressedSize = file.readUInt32BE(20);
    let at = 48; // the header
    let offset = 0; // into the decompressed stream
    let cmapAt = -1;
    let cmapLength = 0;
    for (let i = 0; i < numTables; i++) {
        const flags = file[at++];
        const tag = flags & 0x3f;
        const version = flags >> 6;
        let explicit = "";
        if (tag === TAG_EXPLICIT) {
            explicit = file.toString("latin1", at, at + 4);
            at += 4;
        }
        let length: number;
        [length, at] = readBase128(file, at);
        // glyf and loca are transformed at version 0 (3 is their null transform); every other table at 1 to 3
        const transformed = tag === TAG_GLYF || tag === TAG_LOCA ? version === 0 : version !== 0;
        if (transformed) {
            [length, at] = readBase128(file, at);
        }
        if (tag === TAG_CMAP || explicit === "cmap") {
            expect(transformed).toBe(false);
            cmapAt = offset;
            cmapLength = length;
        }
        offset += length;
    }
    expect(cmapAt, "the font has a cmap table").toBeGreaterThanOrEqual(0);
    const tables = brotliDecompressSync(file.subarray(at, at + compressedSize));
    return tables.subarray(cmapAt, cmapAt + cmapLength);
}

// A lookup into the Windows Unicode BMP subtable (platform 3, encoding 1, format 4): the glyph a character draws, 0
// when the font has none.
function cmapLookup(cmap: Buffer): (codePoint: number) => number {
    const records = cmap.readUInt16BE(2);
    let subtable = -1;
    for (let i = 0; i < records; i++) {
        const platform = cmap.readUInt16BE(4 + i * 8);
        const encoding = cmap.readUInt16BE(6 + i * 8);
        if (platform === 3 && encoding === 1) {
            subtable = cmap.readUInt32BE(8 + i * 8);
        }
    }
    expect(subtable, "the cmap has a (3, 1) subtable").toBeGreaterThanOrEqual(0);
    expect(cmap.readUInt16BE(subtable)).toBe(4);
    const segments = cmap.readUInt16BE(subtable + 6) / 2;
    const endCodes = subtable + 14;
    const startCodes = endCodes + segments * 2 + 2; // past the reserved pad
    const deltas = startCodes + segments * 2;
    const rangeOffsets = deltas + segments * 2;
    return (codePoint) => {
        for (let s = 0; s < segments; s++) {
            if (cmap.readUInt16BE(endCodes + s * 2) < codePoint) {
                continue;
            }
            if (cmap.readUInt16BE(startCodes + s * 2) > codePoint) {
                return 0;
            }
            const delta = cmap.readUInt16BE(deltas + s * 2);
            const rangeOffset = cmap.readUInt16BE(rangeOffsets + s * 2);
            if (rangeOffset === 0) {
                return (codePoint + delta) & 0xffff;
            }
            const at = rangeOffsets + s * 2 + rangeOffset + (codePoint - cmap.readUInt16BE(startCodes + s * 2)) * 2;
            const glyph = cmap.readUInt16BE(at);
            return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
        }
        return 0;
    };
}

describe("Excalidraw font overrides", () => {
    it("serve a file that exists in place of one Excalidraw ships", () => {
        const fontsDir = resolve(__dirname, "../../node_modules/@excalidraw/excalidraw/dist/prod/fonts");
        for (const [served, file] of Object.entries(EXCALIDRAW_FONT_OVERRIDES)) {
            expect(existsSync(file), file).toBe(true);
            expect(existsSync(resolve(fontsDir, served)), `Excalidraw ships ${served}`).toBe(true);
        }
    });

    it("serve Shantell Sans for Liberation Sans, the clean face of a board, from one file of its own", () => {
        expect(LIBERATION_FILE).toBe("Liberation/LiberationSans-Regular.woff2");
        expect(EXCALIDRAW_FONT_OVERRIDES[LIBERATION_FILE]).toBe(CLEAN_FACE_FILE);
        expect(basename(dirname(CLEAN_FACE_FILE))).toBe("ShantellSans");
        expect(basename(CLEAN_FACE_FILE)).toBe("shantell-sans-400-normal.woff2");
    });

    it("serve Shantell Sans for the five Nunito subsets, as before", () => {
        const subsets = ["latin", "latin-ext", "vietnamese", "cyrillic", "cyrillic-ext"];
        expect(Object.keys(NUNITO_FILES)).toEqual(subsets);
        for (const subset of subsets) {
            const file = EXCALIDRAW_FONT_OVERRIDES[NUNITO_FILES[subset]];
            expect(basename(dirname(file))).toBe("ShantellSans");
            expect(basename(file)).toBe(`shantell-sans-${subset}-400-normal.woff2`);
        }
    });

    it("override nothing else", () => {
        expect(Object.keys(EXCALIDRAW_FONT_OVERRIDES)).toHaveLength(6);
    });
});

describe("the clean face file", () => {
    const file = readFileSync(CLEAN_FACE_FILE);

    it("is a woff2 under 120 KB", () => {
        expect(file.toString("latin1", 0, 4)).toBe("wOF2");
        expect(statSync(CLEAN_FACE_FILE).size).toBeLessThan(120 * 1024);
    });

    it("keeps its license beside it", () => {
        expect(existsSync(resolve(dirname(CLEAN_FACE_FILE), "OFL.txt"))).toBe(true);
    });

    it("draws every Vietnamese letter", () => {
        const glyphOf = cmapLookup(woff2Cmap(file));
        // the reader finds a glyph for what the font has, and none for what it has not
        expect(glyphOf("a".codePointAt(0)!)).toBeGreaterThan(0);
        expect(glyphOf(0x4e2d)).toBe(0); // 中
        const missing = VIETNAMESE_BOTH_CASES.filter((letter) => glyphOf(letter.codePointAt(0)!) === 0);
        expect(missing.join("")).toBe("");
    });
});
