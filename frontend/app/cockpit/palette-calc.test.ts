// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { evalCalc } from "./palette-calc";

const val = (q: string) => evalCalc(q)?.value ?? null;

describe("evalCalc", () => {
    it("adds, subtracts, multiplies and divides with precedence", () => {
        expect(val("216+50")).toBe(266);
        expect(val("216 - 50")).toBe(166);
        expect(val("2+3*4")).toBe(14);
        expect(val("(2+3)*4")).toBe(20);
        expect(val("10/4")).toBe(2.5);
    });

    it("reads x, × and ÷ as operators", () => {
        expect(val("12x3")).toBe(36);
        expect(val("12 × 3")).toBe(36);
        expect(val("12 ÷ 3")).toBe(4);
    });

    it("raises right-associatively, and unary minus binds looser than ^", () => {
        expect(val("2^10")).toBe(1024);
        expect(val("2^3^2")).toBe(512);
        expect(val("-2^2")).toBe(-4);
        expect(val("3*-2")).toBe(-6);
    });

    it("divides by 100 on a trailing %", () => {
        expect(val("200*10%")).toBe(20);
        expect(val("15%")).toBe(0.15);
    });

    it("takes . as the decimal point and drops , as a thousands separator", () => {
        expect(val("1.5*2")).toBe(3);
        expect(val("1,000+5")).toBe(1005);
    });

    it("hides float noise", () => {
        expect(val("0.1+0.2")).toBe(0.3);
        expect(evalCalc("0.1+0.2")?.text).toBe("0.3");
    });

    it("copies plain digits and shows them grouped", () => {
        expect(evalCalc("1234567*1")).toEqual({ value: 1234567, text: "1234567", display: "1,234,567" });
    });

    it("is not a calculation without an operator", () => {
        expect(evalCalc("216")).toBeNull();
        expect(evalCalc("(5)")).toBeNull();
        expect(evalCalc("-3")).toBeNull();
        expect(evalCalc("")).toBeNull();
    });

    it("is not a calculation when it does not parse or names something", () => {
        expect(evalCalc("1.13.0")).toBeNull();
        expect(evalCalc("fix 2+2")).toBeNull();
        expect(evalCalc("2+")).toBeNull();
        expect(evalCalc("(2+3")).toBeNull();
        expect(evalCalc("2 3")).toBeNull();
        expect(evalCalc("2026-11-30")).toBeNull();
    });

    it("has no answer for a division by zero", () => {
        expect(evalCalc("1/0")).toBeNull();
        expect(evalCalc("0/0")).toBeNull();
    });
});
