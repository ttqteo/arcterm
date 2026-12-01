// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Whether this window's WebGL draws on the CPU. A webview with no usable GPU (a blocklisted driver, a VM, a remote
// session) falls back to a software rasterizer, and there the hologram's three.js scene with its bloom took 2 to 3
// cores of CPU on an empty cockpit, against under 1 with Sprout (headless Chrome on SwiftShader, 2026-12-01; 0.14
// against 0.04 of a core on an Intel UHD 730). Such a window gets Sprout as its default form (petstore.ts), and the
// renderer goes into waveapp.log at launch, so a report of a slow machine says which case it is.

export interface GlProbe {
    // the GPU's name as WebGL reports it, "none" with no WebGL at all, "" when the name is withheld
    renderer: string;
    software: boolean;
}

/** Pure: a renderer name that is a software rasterizer (Chromium's SwiftShader, Windows' WARP, Mesa's llvmpipe). */
export function isSoftwareRenderer(name: string): boolean {
    return /swiftshader|basic render driver|\bwarp\b|llvmpipe|softpipe|software/i.test(name);
}

let probed: GlProbe | null = null;

/** Probed once per window. A context refused for a major performance caveat (Chromium's word for a software
 *  fallback) is software whatever its name. The probe's contexts are released at once: a page holds a few only. */
export function probeWebGL(): GlProbe {
    if (probed != null) {
        return probed;
    }
    probed = { renderer: "none", software: false };
    try {
        const plain = document.createElement("canvas").getContext("webgl");
        if (plain == null) {
            return probed;
        }
        const ext = plain.getExtension("WEBGL_debug_renderer_info");
        const renderer = String(
            ext ? plain.getParameter(ext.UNMASKED_RENDERER_WEBGL) : plain.getParameter(plain.RENDERER)
        );
        plain.getExtension("WEBGL_lose_context")?.loseContext();
        const strict = document.createElement("canvas").getContext("webgl", { failIfMajorPerformanceCaveat: true });
        strict?.getExtension("WEBGL_lose_context")?.loseContext();
        probed = { renderer, software: strict == null || isSoftwareRenderer(renderer) };
    } catch {
        // a probe that throws leaves the hologram as it was
    }
    return probed;
}
