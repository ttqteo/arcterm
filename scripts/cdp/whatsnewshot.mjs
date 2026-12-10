// What's new pictures straight from the dev app: a 2:1 WebP of the page (or of the area around an element), small enough
// for whatsnew.test.ts (120 KB), written to public/whatsnew/<next minor>-<topic>.webp. Chrome encodes the WebP itself
// (Page.captureScreenshot), so no cwebp or image library is needed. Used by scripts/whatsnew-shot.mjs on a running dev
// app, and by a scenario through its handle's whatsnewShot(topic, opts), so a Final run leaves the picture in its tree.
// A scenario reruns after its feature shipped: once CHANGELOG ends a line with this topic's picture, a scenario's shot goes
// to the run's out dir instead, so no rerun (a Final, a hand run) leaves a new <next minor>-<topic>.webp in the tree.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const MAX_SHOT_BYTES = 120 * 1024;
// a card is at most ~560 CSS px wide; twice that keeps the picture sharp on a 2x screen
export const SHOT_WIDTH = 1120;
const QUALITIES = [82, 72, 62, 52, 42];

// The version a line now in Unreleased ships under: a build makes only minor releases (scripts/release-bump.mjs).
export function nextMinor(version) {
    const m = /^(\d+)\.(\d+)\.\d+/.exec(version);
    if (!m) throw new Error(`not a version: ${version}`);
    return `${m[1]}.${Number(m[2]) + 1}.0`;
}

// A topic as a file name part: lower case, words joined by `-`.
export function shotSlug(topic) {
    const slug = topic
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
    if (slug === "") throw new Error(`no letters or digits in topic "${topic}"`);
    return slug;
}

// The picture a CHANGELOG line already ends with for this topic's slug (`<!-- shot: <version>-<slug>.webp -->`, any
// version), or null. The newest is first in the file, so the first match is the one What's new shows.
export function shippedShot(changelog, slug) {
    // a slug is [a-z0-9-] only (shotSlug), so it needs no escaping in the pattern
    const m = new RegExp(String.raw`<!--\s*shot:\s*(\d+\.\d+\.\d+-${slug}\.webp)\s*-->`).exec(changelog);
    return m ? m[1] : null;
}

// Where a picture is written: root's public/whatsnew, unless CHANGELOG already ships one for the topic and the caller did
// not ask to replace it; then the run's out dir (ARC_FINAL_OUT, a Final's), else the temp dir, under whatsnew/.
export function shotDir({ root, changelog, slug, replace = false, outDir }) {
    const shipped = replace ? null : shippedShot(changelog, slug);
    if (shipped == null) return { dir: join(root, "public", "whatsnew"), shipped: null };
    return { dir: join(outDir || tmpdir(), "whatsnew"), shipped };
}

// The 2:1 area to capture: the element's box (or the whole viewport when there is none) widened or heightened to 2:1
// around its centre, kept inside the viewport, and as large as the viewport allows when the box is too big for it. The
// box and the viewport are in the same unit (captureWhatsnewShot gives both in clip units, see clipUnits). align "top"
// keeps the box's top edge instead of its middle when the area is shorter than the box: a tall element (a phone's
// sheet, a long panel) is read from its head, and a slice of its middle shows neither the head nor what it is.
export function clip2to1(box, viewport, { align = "center" } = {}) {
    const vw = viewport.width;
    const vh = viewport.height;
    const b = box ?? { x: 0, y: 0, width: vw, height: vh };
    let w = Math.max(b.width, b.height * 2);
    let h = w / 2;
    if (w > vw) {
        w = vw;
        h = w / 2;
    }
    if (h > vh) {
        h = vh;
        w = h * 2;
    }
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    const top = align === "top" && h < b.height ? b.y : cy - h / 2;
    const x = Math.min(Math.max(cx - w / 2, 0), vw - w);
    const y = Math.min(Math.max(top, 0), vh - h);
    return { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) };
}

// The pixel size of a PNG, from the first bytes of its base64 text (the signature, the IHDR chunk's length and name, then
// width and height, 24 bytes in all), which is as much of a screenshot as it takes to read.
export function pngSize(base64) {
    const head = Buffer.from(base64.slice(0, 44), "base64");
    if (head.length < 24 || head.toString("hex", 0, 8) !== "89504e470d0a1a0a") throw new Error("not a PNG");
    return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

// The unit Page.captureScreenshot reads a clip in, from two captures: the whole window (shot, in pixels, beside css,
// the window in CSS px) and a probe clip probeClip units wide that came out probeOut pixels wide. Chrome reads a clip in
// CSS px under a screen's scale or Emulation.setDeviceMetricsOverride's deviceScaleFactor (measured 2026-11-29: a phone
// page at a scale of 2, a 1.5x screen), and in the screenshot's pixels in a zoomed WebView2 window (110%: 1400 px wide,
// 1280 CSS px). Dividing the screenshot's pixels per CSS px by the pixels one clip unit makes covers both. Returns ratio
// (clip units per CSS px), pxPerUnit (pixels per clip unit) and the window in clip units.
export function clipUnits({ shot, css, probeClip, probeOut }) {
    const pxPerUnit = probeOut / probeClip;
    return {
        ratio: shot.width / css.width / pxPerUnit,
        pxPerUnit,
        viewport: { width: shot.width / pxPerUnit, height: shot.height / pxPerUnit },
    };
}

// A box measured in CSS px, in clip units: `ratio` clip units to a CSS px (clipUnits). null stays null.
export function toShotPixels(box, ratio) {
    if (box == null) return null;
    return { x: box.x * ratio, y: box.y * ratio, width: box.width * ratio, height: box.height * ratio };
}

// An email address on screen (the account chip under a chat box shows the person's own) never goes into a picture that
// ships inside the app: maskEmails swaps every one in the page's text for a stand-in while the picture is taken, and
// hands back the call that puts them back.
export const EMAIL_RE = String.raw`[\w.+-]+@[\w-]+(?:\.[\w-]+)+`;
const MASK_EMAILS = `(() => {
    const re = new RegExp(${JSON.stringify(EMAIL_RE)}, "g");
    const swapped = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n != null; n = walk.nextNode()) {
        if (re.test(n.nodeValue)) {
            swapped.push([n, n.nodeValue]);
            n.nodeValue = n.nodeValue.replace(re, "you@example.com");
        }
        re.lastIndex = 0;
    }
    window.__whatsnewMasked = swapped;
    return swapped.length;
})()`;
const UNMASK_EMAILS = `(() => { for (const [n, v] of window.__whatsnewMasked ?? []) n.nodeValue = v; delete window.__whatsnewMasked; return true; })()`;

// Captures the picture through h (an attach.mjs handle) and writes it under root's public/whatsnew. opts: selector (the
// element to centre on, padded by pad CSS px; none for the whole window), size ({ width, height } in CSS px: the area
// from the element's top-left corner, less pad, instead of the element's box, for a tall list whose head is the
// feature), align ("top" to read a tall element from its head, see clip2to1), version (default: the next minor after root's package.json), replace (write into the tree even
// when CHANGELOG already ships a picture for the topic: scripts/whatsnew-shot.mjs, a retake asked for by hand). Returns
// the file name, where it was written (path), the picture CHANGELOG already ships (shipped, null when this one is new)
// and the comment the CHANGELOG line ends with.
export async function captureWhatsnewShot(h, topic, opts = {}) {
    await h.ev(MASK_EMAILS);
    try {
        return await capture(h, topic, opts);
    } finally {
        await h.ev(UNMASK_EMAILS);
    }
}

async function capture(h, topic, { selector, pad = 24, size, align, version, replace = false, root = process.cwd() }) {
    const ver = version ?? nextMinor(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version);
    const slug = shotSlug(topic);
    const file = `${ver}-${slug}.webp`;
    let changelog = "";
    try {
        changelog = readFileSync(join(root, "CHANGELOG.md"), "utf8");
    } catch {
        // no CHANGELOG at root: nothing ships yet, the picture is new
    }
    const { dir, shipped } = shotDir({ root, changelog, slug, replace, outDir: process.env.ARC_FINAL_OUT });
    const cssViewport = await h.ev(`({ width: window.innerWidth, height: window.innerHeight })`);
    // The page measures itself in CSS px, and the clip's unit depends on how the window is scaled (clipUnits): a box
    // from getBoundingClientRect taken as the wrong unit names a region away from the element. Two probes give the unit.
    const probe = await h.cdp("Page.captureScreenshot", { format: "png" });
    const PROBE_CLIP = 100;
    const unit = await h.cdp("Page.captureScreenshot", {
        format: "png",
        clip: { x: 0, y: 0, width: PROBE_CLIP, height: PROBE_CLIP, scale: 1 },
    });
    const { ratio, pxPerUnit, viewport } = clipUnits({
        shot: pngSize(probe.data),
        css: cssViewport,
        probeClip: PROBE_CLIP,
        probeOut: pngSize(unit.data).width,
    });
    let box = null;
    if (selector) {
        box = await h.ev(`(() => {
            const el = document.querySelector(${JSON.stringify(selector)});
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return ${size != null}
                ? { x: r.x - ${pad}, y: r.y - ${pad}, width: ${size?.width ?? 0}, height: ${size?.height ?? 0} }
                : { x: r.x - ${pad}, y: r.y - ${pad}, width: r.width + ${pad * 2}, height: r.height + ${pad * 2} };
        })()`);
        if (box == null) throw new Error(`no element matches ${selector}`);
    }
    const clip = clip2to1(toShotPixels(box, ratio), viewport, { align });
    // the picture is clip.width * scale * pxPerUnit pixels wide
    const scale = Math.min(1, SHOT_WIDTH / (clip.width * pxPerUnit));
    let bytes = null;
    for (const quality of QUALITIES) {
        const { data } = await h.cdp("Page.captureScreenshot", { format: "webp", quality, clip: { ...clip, scale } });
        bytes = Buffer.from(data, "base64");
        if (bytes.length <= MAX_SHOT_BYTES) break;
    }
    if (bytes.length > MAX_SHOT_BYTES) {
        throw new Error(`${file} is ${Math.round(bytes.length / 1024)} KB even at quality ${QUALITIES.at(-1)}: pick a smaller selector`);
    }
    mkdirSync(dir, { recursive: true });
    const path = join(dir, file);
    writeFileSync(path, bytes);
    return { file, path, shipped, bytes: bytes.length, clip, comment: `<!-- shot: ${shipped ?? file} -->` };
}
