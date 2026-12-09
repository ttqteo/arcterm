// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { studyKey } from "./studykey";

// built by code point, so the odd spaces are visible in the test and no editor or tool rewrites them
const NEL = String.fromCodePoint(0x85);
const NBSP = String.fromCodePoint(0xa0);
const IDEOGRAPHIC_SPACE = String.fromCodePoint(0x3000);
const BOM = String.fromCodePoint(0xfeff);
const EMOJI = String.fromCodePoint(0x1f600);

// the same two vectors pin pkg/study/key_test.go: a key the cockpit and wavesrv make from one message must be the same
// string, or a note is never found by the Chat that asks for it
describe("studyKey", () => {
    it("matches the Go key on the spec's two vectors", async () => {
        expect(await studyKey("  can you check why\n the build is fail  ")).toBe("5fc69d406541256e014eb640");
        expect(await studyKey("ok merge vào main đi")).toBe("6d01cf9a5107ba9476928840");
    });

    it("folds spacing, so two spellings of one message share a key", async () => {
        expect(await studyKey("a  b\n\tc")).toBe(await studyKey("a b c"));
        // Go's strings.Fields splits on U+0085 and every Unicode space: the no-break and the ideographic space too
        expect(await studyKey(`a${NEL}b${NBSP}c${IDEOGRAPHIC_SPACE}d`)).toBe(await studyKey("a b c d"));
        // and does not split on U+FEFF, which JS's \s does
        expect(await studyKey(`a${BOM}b`)).not.toBe(await studyKey("a b"));
    });

    it("reads the last 400 runes only, counting a code point as one rune", async () => {
        const long = "x".repeat(500);
        expect(await studyKey("PREFIX " + long)).toBe(await studyKey("OTHER " + long));
        // a code point outside the BMP is two UTF-16 units but one rune: one emoji and 399 x is 400 runes, kept whole
        const emoji = EMOJI + "x".repeat(399);
        expect(await studyKey("zz" + emoji)).toBe(await studyKey(emoji));
        // one more x pushes the emoji out of the last 400
        expect(await studyKey(EMOJI + "x".repeat(400))).toBe(await studyKey("x".repeat(400)));
    });

    it("gives different messages different keys, as 24 hex characters", async () => {
        const a = await studyKey("a");
        expect(a).toMatch(/^[0-9a-f]{24}$/);
        expect(a).not.toBe(await studyKey("b"));
    });
});
