// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { isSoftwareRenderer } from "./glprobe";

describe("isSoftwareRenderer", () => {
    it("knows the software rasterizers", () => {
        expect(
            isSoftwareRenderer(
                "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)"
            )
        ).toBe(true);
        expect(
            isSoftwareRenderer("ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)")
        ).toBe(true);
        expect(isSoftwareRenderer("llvmpipe (LLVM 15.0.7, 256 bits)")).toBe(true);
        expect(isSoftwareRenderer("Google SwiftShader")).toBe(true);
    });

    it("leaves a real GPU alone", () => {
        expect(
            isSoftwareRenderer("ANGLE (Intel, Intel(R) UHD Graphics 730 (0x00004692) Direct3D11 vs_5_0 ps_5_0, D3D11)")
        ).toBe(false);
        expect(isSoftwareRenderer("ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe(
            false
        );
        expect(isSoftwareRenderer("Apple M2")).toBe(false);
        expect(isSoftwareRenderer("")).toBe(false);
    });
});
