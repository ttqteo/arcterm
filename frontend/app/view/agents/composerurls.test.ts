// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { findUrls } from "./composerurls";

const urls = (text: string) => findUrls(text).map((u) => u.url);

describe("findUrls", () => {
    it("finds each link on its own line with its offsets", () => {
        const text = "xem thử với 2 bài này\nhttps://arxiv.org/abs/2608.11350\nhttps://arxiv.org/abs/2604.25850";
        const found = findUrls(text);
        expect(found.map((u) => u.url)).toEqual([
            "https://arxiv.org/abs/2608.11350",
            "https://arxiv.org/abs/2604.25850",
        ]);
        for (const u of found) {
            expect(text.slice(u.start, u.end)).toBe(u.url);
        }
    });

    it("leaves out the punctuation that ends the sentence", () => {
        expect(urls("see https://a.dev/x. Then")).toEqual(["https://a.dev/x"]);
        expect(urls("https://a.dev/x, https://b.dev/y!?")).toEqual(["https://a.dev/x", "https://b.dev/y"]);
    });

    it("keeps a bracket the link opened and drops one it did not", () => {
        expect(urls("(https://a.dev/x)")).toEqual(["https://a.dev/x"]);
        expect(urls("https://en.wikipedia.org/wiki/Go_(game)")).toEqual(["https://en.wikipedia.org/wiki/Go_(game)"]);
        expect(urls("[https://a.dev/q?a=1]")).toEqual(["https://a.dev/q?a=1"]);
    });

    it("stops at quotes and angle brackets", () => {
        expect(urls('"https://a.dev/x" <https://b.dev>')).toEqual(["https://a.dev/x", "https://b.dev"]);
    });

    it("takes only http and https, and no bare scheme", () => {
        expect(urls("ftp://a.dev file:///c/x http:// https://")).toEqual([]);
        expect(urls("HTTP://A.DEV/X")).toEqual(["HTTP://A.DEV/X"]);
    });

    it("finds nothing in plain text", () => {
        expect(findUrls("no links here: a.dev, http, //x")).toEqual([]);
    });
});
