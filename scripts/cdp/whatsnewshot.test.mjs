import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { clip2to1, clipUnits, EMAIL_RE, nextMinor, pngSize, shippedShot, shotDir, shotSlug, toShotPixels } from "./whatsnewshot.mjs";

const VIEW = { width: 1600, height: 950 };

const CHANGELOG = [
    "## Unreleased",
    "- The phone's New agent sheet. <!-- big --> <!-- shot: 1.14.0-phone-new-agent.webp -->",
    "- The Agent panel's tabs. <!-- big --> <!-- try: go:agent --> <!-- shot: 1.9.0-rail-tabs.webp -->",
    "- Older tabs. <!-- shot: 1.3.0-rail-tabs.webp -->",
].join("\n");

describe("shippedShot", () => {
    it("finds the picture a CHANGELOG line ends with for the topic, whatever its version", () => {
        expect(shippedShot(CHANGELOG, "phone-new-agent")).toBe("1.14.0-phone-new-agent.webp");
    });

    it("takes the first (newest) line's picture when the topic ships more than once", () => {
        expect(shippedShot(CHANGELOG, "rail-tabs")).toBe("1.9.0-rail-tabs.webp");
    });

    it("does not match a topic that only ends another topic's name", () => {
        expect(shippedShot("<!-- shot: 1.9.0-agent-rail-tabs.webp -->", "rail-tabs")).toBeNull();
        expect(shippedShot(CHANGELOG, "tabs")).toBeNull();
    });

    it("is null for a topic no line ships yet, or no CHANGELOG", () => {
        expect(shippedShot(CHANGELOG, "session-ideas")).toBeNull();
        expect(shippedShot("", "rail-tabs")).toBeNull();
    });
});

describe("shotDir", () => {
    const root = join("repo");
    it("writes a new topic's picture into the tree's public/whatsnew", () => {
        expect(shotDir({ root, changelog: CHANGELOG, slug: "session-ideas", outDir: "out" })).toEqual({
            dir: join("repo", "public", "whatsnew"),
            shipped: null,
        });
    });

    it("writes a shipped topic's picture into the run's out dir, never the tree", () => {
        expect(shotDir({ root, changelog: CHANGELOG, slug: "phone-new-agent", outDir: "out" })).toEqual({
            dir: join("out", "whatsnew"),
            shipped: "1.14.0-phone-new-agent.webp",
        });
    });

    it("falls back to the temp dir when no out dir is set (a hand run of a scenario)", () => {
        expect(shotDir({ root, changelog: CHANGELOG, slug: "rail-tabs" }).dir).toBe(join(tmpdir(), "whatsnew"));
    });

    it("writes into the tree when asked to replace (a retake by hand)", () => {
        expect(shotDir({ root, changelog: CHANGELOG, slug: "rail-tabs", replace: true, outDir: "out" })).toEqual({
            dir: join("repo", "public", "whatsnew"),
            shipped: null,
        });
    });
});

// the first 24 bytes of a PNG: the signature, the IHDR chunk's length and name, then width and height
function pngHead(width, height) {
    const head = Buffer.alloc(24);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
    head.writeUInt32BE(13, 8);
    head.write("IHDR", 12, "ascii");
    head.writeUInt32BE(width, 16);
    head.writeUInt32BE(height, 20);
    return head;
}

describe("pngSize", () => {
    it("reads the pixel size from a PNG's header, given as base64 the way CDP returns it", () => {
        const data = Buffer.concat([pngHead(1400, 730), Buffer.from("the rest of the image")]).toString("base64");
        expect(pngSize(data)).toEqual({ width: 1400, height: 730 });
    });

    it("refuses what is not a PNG", () => {
        expect(() => pngSize(Buffer.from("RIFF....WEBPVP8 ").toString("base64"))).toThrow(/not a PNG/);
    });
});

describe("toShotPixels", () => {
    it("scales a box measured in CSS px to the screenshot's pixels", () => {
        expect(toShotPixels({ x: 100, y: 40, width: 1000, height: 500 }, 1.25)).toEqual({ x: 125, y: 50, width: 1250, height: 625 });
    });

    it("leaves a box alone at a ratio of 1, and no box as none", () => {
        const box = { x: 1, y: 2, width: 3, height: 4 };
        expect(toShotPixels(box, 1)).toEqual(box);
        expect(toShotPixels(null, 1.1)).toBeNull();
    });
});

describe("clipUnits", () => {
    // each case as measured on 2026-11-29 (the WebView2 one as the zoomed window behaved when the shot was written)
    it("reads a clip in CSS px under an emulated scale of 2 (a phone page)", () => {
        const u = clipUnits({ shot: { width: 780, height: 1688 }, css: { width: 390, height: 844 }, probeClip: 100, probeOut: 200 });
        expect(u).toEqual({ ratio: 1, pxPerUnit: 2, viewport: { width: 390, height: 844 } });
    });

    it("reads a clip in CSS px on a 1.5x screen", () => {
        const u = clipUnits({ shot: { width: 1176, height: 900 }, css: { width: 784, height: 600 }, probeClip: 100, probeOut: 150 });
        expect(u.ratio).toBe(1);
        expect(u.viewport).toEqual({ width: 784, height: 600 });
    });

    it("reads a clip in the screenshot's pixels in a WebView2 window zoomed to 110%", () => {
        const u = clipUnits({ shot: { width: 1408, height: 880 }, css: { width: 1280, height: 800 }, probeClip: 100, probeOut: 100 });
        expect(u.ratio).toBeCloseTo(1.1);
        expect(u.viewport).toEqual({ width: 1408, height: 880 });
    });
});

describe("clip2to1", () => {
    it("takes the widest 2:1 area of the window when there is no element", () => {
        expect(clip2to1(null, VIEW)).toEqual({ x: 0, y: 75, width: 1600, height: 800 });
    });

    it("widens a tall box to 2:1 around its centre", () => {
        expect(clip2to1({ x: 700, y: 300, width: 200, height: 200 }, VIEW)).toEqual({ x: 600, y: 300, width: 400, height: 200 });
    });

    it("heightens a wide box to 2:1 around its centre", () => {
        expect(clip2to1({ x: 400, y: 400, width: 800, height: 100 }, VIEW)).toEqual({ x: 400, y: 250, width: 800, height: 400 });
    });

    it("slides an area that would cross an edge back inside the window", () => {
        expect(clip2to1({ x: 1500, y: 10, width: 100, height: 100 }, VIEW)).toEqual({ x: 1400, y: 10, width: 200, height: 100 });
        expect(clip2to1({ x: -20, y: 900, width: 100, height: 100 }, VIEW)).toEqual({ x: 0, y: 850, width: 200, height: 100 });
    });

    it("keeps a tall box's top, not its middle, with align top", () => {
        // a phone's sheet: 390 wide, 796 tall from y 48, in a 390 x 844 window
        const phone = { width: 390, height: 844 };
        const sheet = { x: 0, y: 40, width: 390, height: 812 };
        expect(clip2to1(sheet, phone)).toEqual({ x: 0, y: 349, width: 390, height: 195 });
        expect(clip2to1(sheet, phone, { align: "top" })).toEqual({ x: 0, y: 40, width: 390, height: 195 });
        // a box the area already covers is centred either way
        const small = { x: 700, y: 300, width: 200, height: 200 };
        expect(clip2to1(small, VIEW, { align: "top" })).toEqual(clip2to1(small, VIEW));
    });

    it("shrinks to the window when the box is bigger than it", () => {
        expect(clip2to1({ x: 0, y: 0, width: 1600, height: 900 }, VIEW)).toEqual({ x: 0, y: 50, width: 1600, height: 800 });
    });
});

describe("nextMinor", () => {
    it("is the minor after the version, its patch reset", () => {
        expect(nextMinor("1.8.0")).toBe("1.9.0");
        expect(nextMinor("1.1.3")).toBe("1.2.0");
    });

    it("refuses what is not a version", () => {
        expect(() => nextMinor("next")).toThrow(/not a version/);
    });
});

describe("shotSlug", () => {
    it("lower-cases a topic and joins its words with -", () => {
        expect(shotSlug("Council chat button")).toBe("council-chat-button");
        expect(shotSlug("  Open in Claude Desktop! ")).toBe("open-in-claude-desktop");
    });

    it("refuses a topic with no letters or digits", () => {
        expect(() => shotSlug("--")).toThrow(/no letters/);
    });
});

describe("EMAIL_RE", () => {
    const mask = (t) => t.replace(new RegExp(EMAIL_RE, "g"), "you@example.com");
    it("finds the account chip's address, and leaves versions, times and mentions alone", () => {
        expect(mask("signed in as some.one+x@mail.example.co")).toBe("signed in as you@example.com");
        expect(mask("v1.18.1 · built 15:52 · @alice")).toBe("v1.18.1 · built 15:52 · @alice");
    });
});
