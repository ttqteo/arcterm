// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { askQuote, barWidth, BTN_GAP, BTN_W } from "./chatquoteask";

describe("barWidth", () => {
    it("is the two buttons Reply and Copy side by side, as the bar was before Ask", () => {
        expect(barWidth(2)).toBe(BTN_W * 2 + BTN_GAP);
    });
    it("grows by one button's width and one gap for the third button, Ask", () => {
        expect(barWidth(3) - barWidth(2)).toBe(BTN_W + BTN_GAP);
        expect(barWidth(3)).toBe(BTN_W * 3 + BTN_GAP * 2);
    });
    it("has no gap for one button and no width for none", () => {
        expect(barWidth(1)).toBe(BTN_W);
        expect(barWidth(0)).toBe(0);
    });
});

describe("askQuote", () => {
    it("trims the blank edges of a selection", () => {
        expect(askQuote("  \n\n  parseFrame reads the prefix first.  \n\n")).toBe("parseFrame reads the prefix first.");
    });
    it("keeps the lines of a passage and folds a run of blank lines into one", () => {
        expect(askQuote("one\n\n\n\n two\nthree")).toBe("one\n\n two\nthree");
    });
    it("drops the spaces a line ends with, takes a non-breaking space for a space and a CRLF for a newline", () => {
        expect(askQuote("a \r\nb\xa0c\r\n\r\n\r\nd")).toBe("a\nb c\n\nd");
    });
    it("keeps the indent of a line, which is what makes a code passage read as code", () => {
        expect(askQuote("if (n === 0) {\n    return;\n}")).toBe("if (n === 0) {\n    return;\n}");
    });
    it("is empty for a selection of no words", () => {
        expect(askQuote("")).toBe("");
        expect(askQuote(" \n\t \xa0\n")).toBe("");
    });
});
