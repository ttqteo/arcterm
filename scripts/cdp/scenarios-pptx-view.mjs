// pptx-view: a .pptx drawn inside arcterm (docs/superpowers/specs/2026-12-28-pptx-view-design.md), in the Agent panel's
// File tab, in Code, in Code's side column and in a file window. A host: true scenario: the memory step opens a file
// window, the only page whose renderer pid the host gives.
//
// The fixture is a temp git repo and one fixture agent with no shell (a made-up block id) working in it, its cwd read from a
// one-line transcript, as code-pins does. deck.pptx is the committed fixture (scripts/cdp/fixtures/pptx/make-deck.py:
// ten slides; 5, 6 and 10 miss a part, 7 has the links, 8 is hidden); every other deck is made from it with jszip, which only
// frontend/node_modules of a run's tree has.
//
// Steps: loading, file-tab, no-switch, follow, near, zoom, kept, resize, missing, hidden, links, select, slide-error (File tab);
// changed, shorter, broken-on-screen, broken-at-open, reasons (the file changing or failing on disk); code, code-failed,
// code-side, code-side-failed (Code); memory (a 44-slide deck in a file window).
//
// DOM contract: root [data-deck] with [data-deck-state="loading|shown|failed"], beside it on the same
// element the caller's hook [data-file-pptx] (File tab, file window), [data-code-pptx] or [data-code-side-pptx]; bar
// [data-deck-bar] with [data-deck-count] ("5 / 44"), [data-deck-zoom-out], [data-deck-zoom] (the percent),
// [data-deck-zoom-in], [data-file-os-open], [data-deck-stale]; scroller [data-deck-scroll]; a box per slide
// [data-deck-slide="<1-based>"] with data-deck-drawn once drawn; under it [data-deck-missing] and [data-deck-hidden];
// [data-deck-slide-error] in a failed slide; the failure block [data-file-state="deck"] with [data-deck-reason], Open and
// Show in Explorer.
//
// The scenario changes only its temp repo. Teardown closes the file window it opened, puts back the host calls it spied
// on, the viewport, the panel's file tree, the roster and Code's project, and removes the temp directory.

import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { deflateSync } from "node:zlib";
import * as AC from "./agent-page-fixtures.mjs";
import { attachByUrl, waitFor } from "./attach.mjs";
import { checks } from "./checks.mjs";
import { privateWorkingSets, workingSets } from "./scenarios-file-window.mjs";

const NAME = "pptx-view";
const AGENT = "fx-pptx-view";
const BLOCK = "fx-blk-pptx-view";
const WAIT_MS = 15_000;
// the deck is read again once a second for ten tries before the note comes (pptxmodel.ts DECK_TRIES)
const STALE_MS = 25_000;
const MB = 1024 * 1024;
const FIXTURE = new URL("./fixtures/pptx/deck.pptx", import.meta.url);
const NEW_TEXT = "Đã đổi trên đĩa.";
const OLD_TEXT = "Họp đầu tuần lúc 9 giờ."; // slide 9
const NOTE = "The file on disk cannot be read. This is the version before it.";
const MEMORY_SLIDES = 44;
// a short window, so the slide at the top of the File tab's narrow pane is the one covering its middle (1 / 10), and a
// wide one, so Code's side column fits
const VIEWPORT = { width: 1600, height: 660, deviceScaleFactor: 1, mobile: false };
const ON_MAC = process.platform === "darwin";

// ---- the decks --------------------------------------------------------------------------------------------------------

async function editDeck(edit) {
    const JSZip = createRequire(new URL("../../frontend/_.js", import.meta.url))("jszip");
    const zip = await JSZip.loadAsync(readFileSync(FIXTURE));
    await edit(zip);
    return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 1 } });
}

async function rewrite(zip, name, change) {
    zip.file(name, change(await zip.file(name).async("string")));
}

// slide 9's line says something else
const changedDeck = () => editDeck((zip) => rewrite(zip, "ppt/slides/slide9.xml", (xml) => xml.replace(OLD_TEXT, NEW_TEXT)));

// the first `keep` slides only: their entries leave the slide list, the relationships, the content types and the zip
async function dropSlides(zip, keep) {
    const dropped = [];
    let seen = 0;
    await rewrite(zip, "ppt/presentation.xml", (xml) =>
        xml.replace(/<p:sldId\b[^>]*?r:id="([^"]+)"[^>]*?\/>/g, (entry, rid) => {
            if (seen++ < keep) return entry;
            dropped.push(rid);
            return "";
        })
    );
    const parts = [];
    await rewrite(zip, "ppt/_rels/presentation.xml.rels", (xml) =>
        xml.replace(/<Relationship\b[^>]*?\/>/g, (rel) => {
            if (!dropped.includes(/\bId="([^"]+)"/.exec(rel)?.[1])) return rel;
            parts.push(/\bTarget="([^"]+)"/.exec(rel)[1].replace(/^\/?(ppt\/)?/, ""));
            return "";
        })
    );
    for (const part of parts) {
        zip.remove(`ppt/${part}`);
        zip.remove(`ppt/${part.replace(/([^/]+)$/, "_rels/$1.rels")}`);
    }
    await rewrite(zip, "[Content_Types].xml", (xml) =>
        xml.replace(/<Override\b[^>]*?\/>/g, (o) => (parts.some((p) => o.includes(`/ppt/${p}"`)) ? "" : o))
    );
}

const shorterDeck = () => editDeck((zip) => dropSlides(zip, 3));
const emptyDeck = () => editDeck((zip) => dropSlides(zip, 0));

// 4001 entries over the fixture's own: past the library's 4000
const crowdedDeck = () =>
    editDeck((zip) => {
        for (let i = 0; i < 4001; i++) zip.file(`ppt/extra/e${i}.bin`, "x");
    });

// a password-protected deck is no ZIP but an OLE file naming an EncryptedPackage stream in UTF-16LE
const passwordDeck = () =>
    Buffer.concat([
        Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
        Buffer.alloc(504),
        Buffer.from("EncryptedPackage", "utf16le"),
        Buffer.alloc(512),
    ]);

// an 8-bit RGB PNG of random pixels, which no compression shrinks
function noisePng(side) {
    const table = Array.from({ length: 256 }, (_, n) => {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        return c >>> 0;
    });
    const crc = (buf) => {
        let c = 0xffffffff;
        for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type, data) => {
        const head = Buffer.alloc(4);
        head.writeUInt32BE(data.length);
        const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
        const tail = Buffer.alloc(4);
        tail.writeUInt32BE(crc(body));
        return Buffer.concat([head, body, tail]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(side, 0);
    ihdr.writeUInt32BE(side, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const rows = randomBytes((side * 3 + 1) * side);
    for (let y = 0; y < side; y++) rows[y * (side * 3 + 1)] = 0; // each row's filter byte
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk("IHDR", ihdr),
        chunk("IDAT", deflateSync(rows, { level: 1 })),
        chunk("IEND", Buffer.alloc(0)),
    ]);
}

// MEMORY_SLIDES slides, each one picture of its own noise: about 13 MB
const memoryDeck = () =>
    editDeck(async (zip) => {
        const layout = /Target="([^"]*slideLayout[^"]*)"/.exec(await zip.file("ppt/slides/_rels/slide9.xml.rels").async("string"))[1];
        await dropSlides(zip, 0);
        const ns =
            'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
        const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
        let ids = "";
        let rels = "";
        let types = "";
        for (let i = 1; i <= MEMORY_SLIDES; i++) {
            zip.file(`ppt/media/noise${i}.png`, noisePng(320));
            zip.file(
                `ppt/slides/noise${i}.xml`,
                `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${ns}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:pic><p:nvPicPr><p:cNvPr id="2" name="Noise"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="9144000" cy="6858000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:spTree></p:cSld></p:sld>`
            );
            zip.file(
                `ppt/slides/_rels/noise${i}.xml.rels`,
                `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/slideLayout" Target="${layout}"/><Relationship Id="rId2" Type="${rel}/image" Target="../media/noise${i}.png"/></Relationships>`
            );
            ids += `<p:sldId id="${1000 + i}" r:id="rIdNoise${i}"/>`;
            rels += `<Relationship Id="rIdNoise${i}" Type="${rel}/slide" Target="slides/noise${i}.xml"/>`;
            types += `<Override PartName="/ppt/slides/noise${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`;
        }
        await rewrite(zip, "ppt/presentation.xml", (xml) =>
            xml.replace(/<p:sldIdLst\s*\/>|<p:sldIdLst>\s*<\/p:sldIdLst>/, `<p:sldIdLst>${ids}</p:sldIdLst>`)
        );
        await rewrite(zip, "ppt/_rels/presentation.xml.rels", (xml) => xml.replace("</Relationships>", `${rels}</Relationships>`));
        await rewrite(zip, "[Content_Types].xml", (xml) =>
            xml
                .replace("</Types>", `${types}</Types>`)
                .replace("<Default ", /Extension="png"/.test(xml) ? "<Default " : '<Default Extension="png" ContentType="image/png"/><Default ')
        );
    });

export const decks = { changedDeck, shorterDeck, emptyDeck, crowdedDeck, passwordDeck, memoryDeck };

// ---- the fixture ------------------------------------------------------------------------------------------------------

async function seed(base) {
    const repo = join(base, "repo");
    const logs = join(base, "transcripts");
    mkdirSync(repo);
    mkdirSync(logs);
    const git = (...args) =>
        execFileSync(
            "git",
            ["-C", repo, "-c", "user.email=v@v", "-c", "user.name=v", "-c", "core.autocrlf=false", ...args],
            { stdio: "pipe" }
        );
    const put = (name, data) => writeFileSync(join(repo, name), data);
    const fixture = readFileSync(FIXTURE);
    git("init", "-q", "--initial-branch=main");
    put("README.md", "# decks\n");
    put("memory.md", "# memory\n\n[big.pptx](big.pptx)\n");
    put("deck.pptx", fixture);
    put("ref.pptx", fixture);
    git("add", ".");
    git("commit", "-qm", "seed");
    put("ref.pptx", await changedDeck()); // uncommitted: the file a Chat card would offer a diff for
    put("live.pptx", fixture);
    put("side.pptx", fixture);
    const broken = fixture.subarray(0, fixture.length >> 1);
    for (const name of ["broken.pptx", "late.pptx", "side-broken.pptx"]) put(name, broken);
    put("password.pptx", passwordDeck());
    put("damaged.pptx", "not a PowerPoint file\n");
    put("empty.pptx", await emptyDeck());
    put("limits.pptx", await crowdedDeck());
    put("toolarge.pptx", Buffer.alloc(101 * MB));
    put("big.pptx", await memoryDeck());
    const transcript = join(logs, "pptx-view.jsonl");
    const prompt = { type: "user", message: { role: "user", content: [{ type: "text", text: "look at the deck" }] } };
    writeFileSync(transcript, JSON.stringify({ cwd: repo, ...prompt }) + "\n");
    return { repo, transcript };
}

const roster = (ctx) => [
    {
        id: AGENT,
        name: "deck agent",
        blockId: BLOCK,
        transcriptPath: ctx.transcript,
        project: "verify-pptx-view",
        task: "look at the deck",
        state: "idle",
        agent: "claude",
        model: "opus",
        idleSince: Date.now() - 60_000,
    },
];

// ---- page expressions -------------------------------------------------------------------------------------------------

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const ASIDE = `document.querySelector('aside[aria-label="Agent details"]')`;

// the deck of `hook` under `scope` that shows `file` (its data-deck is the absolute path, in either separator)
const rootOf = (scope, hook, file) =>
    `[...(${scope}?.querySelectorAll("[${hook}][data-deck]") ?? [])].find((r) => (r.getAttribute("data-deck") ?? "").replace(/\\\\/g, "/").endsWith(${JSON.stringify(`/${file}`)}))`;

const tabDeck = (file) => rootOf(ASIDE, "data-file-pptx", file);
const codeDeck = (file) => rootOf("document", "data-code-pptx", file);
const sideDeck = (file) => rootOf("document", "data-code-side-pptx", file);

// everything a step reads of one deck, null while it is not on the page. A line under a slide belongs to the last box
// that starts above it
const probeJs = (root) => `(() => {
    const root = ${root};
    if (!root) return null;
    const scroller = root.querySelector("[data-deck-scroll]");
    const boxes = [...root.querySelectorAll("[data-deck-slide]")];
    const numberOf = (box) => Number(box.getAttribute("data-deck-slide"));
    const under = (selector) => [...root.querySelectorAll(selector)].map((el) => {
        const top = el.getBoundingClientRect().top;
        const above = boxes.filter((b) => b.getBoundingClientRect().top <= top + 1).pop();
        return above ? numberOf(above) : null;
    });
    // the pane less the padding between the scroller and the first box
    let pane = scroller?.clientWidth ?? 0;
    for (let el = boxes[0]?.parentElement; el && scroller?.contains(el); el = el.parentElement) {
        const s = getComputedStyle(el);
        pane -= parseFloat(s.paddingLeft) + parseFloat(s.paddingRight);
    }
    const reason = root.querySelector("[data-deck-reason]");
    const block = root.querySelector('[data-file-state="deck"]');
    return {
        state: root.getAttribute("data-deck-state"),
        count: (root.querySelector("[data-deck-count]")?.textContent ?? "").replace(/\\s+/g, " ").trim(),
        zoom: (root.querySelector("[data-deck-zoom]")?.textContent ?? "").trim(),
        slides: boxes.length,
        drawn: boxes.filter((b) => b.hasAttribute("data-deck-drawn")).map(numberOf),
        missing: under("[data-deck-missing]"),
        hidden: under("[data-deck-hidden]"),
        errors: under("[data-deck-slide-error]"),
        stale: root.querySelector("[data-deck-stale]")?.textContent?.trim() ?? null,
        reason: reason?.getAttribute("data-deck-reason") ?? null,
        buttons: [...(block?.querySelectorAll("button") ?? [])].map((b) => (b.textContent ?? "").trim()),
        boxWidth: boxes[0]?.getBoundingClientRect().width ?? 0,
        paneWidth: pane,
        scrollTop: scroller?.scrollTop ?? 0,
    };
})()`;

const probe = (page, root) => page.ev(probeJs(root));
// waits for a condition on the probe (`s`), then reads it
async function until(page, root, condition, ms = WAIT_MS) {
    const ok = await waitFor(page.ev, `(() => { const s = ${probeJs(root)}; return !!s && (${condition}); })()`, ms, 250);
    return { ok, s: await probe(page, root) };
}
const shown = (page, root, ms) => until(page, root, `s.state === "shown" && s.drawn.length > 0`, ms);

// scrolls the first element of `selector` to the middle of the pane
const toMiddle = (page, root, selector) =>
    page.ev(`(() => {
        const root = ${root};
        const scroller = root?.querySelector("[data-deck-scroll]");
        const box = root?.querySelector(${JSON.stringify(selector)});
        if (!scroller || !box) return false;
        const b = box.getBoundingClientRect();
        const s = scroller.getBoundingClientRect();
        scroller.scrollTop += (b.top + b.height / 2) - (s.top + s.height / 2);
        return true;
    })()`);
// the slide's box in the middle of the pane, and drawn
async function toSlide(page, root, n) {
    await toMiddle(page, root, `[data-deck-slide="${n}"]`);
    return until(page, root, `s.drawn.includes(${n})`);
}
const toTop = (page, root) => page.ev(`(() => { const s = ${root}?.querySelector("[data-deck-scroll]"); if (s) s.scrollTop = 0; return !!s; })()`);
const clickIn = (page, root, selector) =>
    page.ev(`(() => { const b = ${root}?.querySelector(${JSON.stringify(selector)}); b?.click(); return !!b; })()`);

// the middle of the smallest element of slide `n` whose text is exactly `text`, or null
const textRect = (root, n, text) => `(() => {
    const box = ${root}?.querySelector('[data-deck-slide="${n}"]');
    const all = [...(box?.querySelectorAll("*") ?? [])].filter((el) => (el.textContent ?? "").trim() === ${JSON.stringify(text)});
    const el = all[all.length - 1];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    // lineY: inside the first line, where a title that wrapped still has text under the pointer
    return { left: r.left, right: r.right, x: r.left + r.width / 2, y: r.top + r.height / 2, lineY: r.top + Math.min(r.height / 2, 8) };
})()`;

async function mouse(page, type, x, y, extra = {}) {
    await page.cdp("Input.dispatchMouseEvent", { type, x, y, ...extra });
}
async function realClick(page, at) {
    await mouse(page, "mousePressed", at.x, at.y, { button: "left", buttons: 1, clickCount: 1 });
    await mouse(page, "mouseReleased", at.x, at.y, { button: "left", buttons: 0, clickCount: 1 });
}
async function key(page, name, vk) {
    const e = { key: name, code: name, windowsVirtualKeyCode: vk };
    await page.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", ...e });
    await page.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...e });
}
// a key that scrolls does so smoothly: this returns once the scroll stands still, so the next key does not land in it
async function scrollKey(page, root, name, vk) {
    await key(page, name, vk);
    let last = null;
    for (let i = 0; i < 20; i++) {
        await sleep(250);
        const { scrollTop } = await probe(page, root);
        if (scrollTop === last) return;
        last = scrollTop;
    }
}

// ---- what the page is made to do ----------------------------------------------------------------------------------------

// openPath, revealPath and openExternal record their argument and do nothing: the person's machine opens nothing
const SPY = `(() => {
    window.__pptxReal = { openPath: window.api.openPath, revealPath: window.api.revealPath, openExternal: window.api.openExternal };
    window.__pptxCalls = { openPath: [], revealPath: [], openExternal: [] };
    for (const name of Object.keys(window.__pptxReal)) window.api[name] = (arg) => window.__pptxCalls[name].push(String(arg));
    return true;
})()`;
const UNSPY = `(() => { if (window.__pptxReal) Object.assign(window.api, window.__pptxReal); delete window.__pptxReal; delete window.__pptxCalls; return true; })()`;
const calls = (h, name) => h.ev(`window.__pptxCalls?.${name} ?? []`);

// holds the fetch of a deck: the browser's own, or the Tauri http plugin's, which reaches the host as an IPC fetch whose
// body names the url
const HOLD = `(() => {
    const real = window.fetch;
    const held = [];
    window.fetch = (input, init) => {
        const body = typeof init?.body === "string" ? init.body : "";
        if (!String(input?.url ?? input).includes("stream-file") && !body.includes("stream-file")) return real(input, init);
        return new Promise((done) => held.push(() => done(real(input, init))));
    };
    window.__pptxRelease = () => { window.fetch = real; held.splice(0).forEach((go) => go()); delete window.__pptxRelease; return true; };
    return true;
})()`;
const RELEASE = `window.__pptxRelease?.() ?? false`;

// the next slide the library puts off screen to measure it fails there, so that one draw throws
const FAIL_ONE_DRAW = `(() => {
    const body = document.body;
    const real = body.appendChild.bind(body);
    let left = 1;
    body.appendChild = (node) => {
        if (left > 0 && node?.style?.left === "-100000px") {
            left--;
            throw new Error("pptx-view: a draw made to fail");
        }
        return real(node);
    };
    window.__pptxUnfail = () => { delete body.appendChild; delete window.__pptxUnfail; return true; };
    return true;
})()`;
const UNFAIL = `window.__pptxUnfail?.() ?? false`;

// ---- memory -----------------------------------------------------------------------------------------------------------

const mbOf = (bytes) => Math.round((bytes / MB) * 10) / 10;

// the window's JS heap after a collection, and its renderers' private working set (Windows; elsewhere the working set)
async function measure(h, win) {
    await win.cdp("HeapProfiler.collectGarbage");
    const heap = (await win.cdp("Runtime.getHeapUsage"))?.usedSize;
    const pids = (await h.ev(`window.__TAURI_INTERNALS__.invoke("file_window_pids")`)) ?? [];
    const privates = privateWorkingSets(pids);
    const sets = workingSets(pids);
    const sum = (list) => (list.length > 0 ? mbOf(list.reduce((a, b) => a + b, 0)) : null);
    return {
        heapMB: heap > 0 ? mbOf(heap) : null,
        privateMB: sum([...privates.values()]),
        workingSetMB: sum(sets.map((p) => p.bytes)),
    };
}

// ---- the scenario -----------------------------------------------------------------------------------------------------

export default function (kit) {
    const { UI_ROUTE } = kit;

    const openInTab = (h, ctx, file, extra = {}) =>
        AC.agentPage(
            h,
            `const store = await mod("app/view/agents/agentrailstore.ts");
            store.openFileInPanel(agentsModel(), ${JSON.stringify(AGENT)}, ${JSON.stringify({ abs: join(ctx.repo, file), root: ctx.repo, ...extra })});
            return true;`
        );
    const openInCode = (h, ctx, file) => h.rpc("eventpublish", { event: "openfile", data: { path: join(ctx.repo, file) } });
    const openToSide = (h, file) =>
        AC.agentPage(h, `const side = await mod("app/view/code/codeside.ts"); side.openSide(${JSON.stringify(file)}); return true;`);

    return [
        {
            name: NAME,
            surface: "agent",
            host: true,
            async arrange(h) {
                const base = mkdtempSync(join(tmpdir(), "vpx-"));
                const ctx = { base, tag: basename(base), win: null };
                try {
                    Object.assign(ctx, await seed(base));
                    await h.cdp("Emulation.setDeviceMetricsOverride", VIEWPORT);
                    ctx.emulated = true;
                    await AC.setRoster(h, roster(ctx));
                    ctx.rosterSet = true;
                    await h.goto("agent");
                    if (!(await waitFor(h.ev, `!!document.querySelector('[data-agent-terminal="${AGENT}"]')`, WAIT_MS, 200))) {
                        throw new Error("the fixture agent never showed its terminal");
                    }
                    await h.rpc("uireveal", { address: `agent:${AGENT}` }, UI_ROUTE);
                    // the File tab takes the whole panel: the tree's strip would leave the deck a sliver
                    Object.assign(
                        ctx,
                        await AC.agentPage(
                            h,
                            `const rail = await mod("app/view/agents/agentrailstore.ts");
                            const { railVisibleAtom } = await mod("app/view/agents/railstore.ts");
                            const code = await mod("app/view/code/codestore.ts");
                            const prevTree = globalStore.get(rail.railFilesTreeAtom);
                            globalStore.set(rail.railFilesTreeAtom, false);
                            globalStore.set(railVisibleAtom, true);
                            return { prevTree, prevProject: globalStore.get(code.codeProjectAtom) ?? null };`
                        )
                    );
                    await h.ev(SPY);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                if (ctx.arrangeError != null) {
                    return [{ step: "0. the temp repo, its decks and the fixture agent", ok: false, detail: ctx.arrangeError }];
                }
                // one step: its checks, its shot (of `page`), and a throw as a failed check
                const step = async (name, fn, page = () => h) => {
                    const c = checks();
                    let detail = null;
                    try {
                        detail = await fn(c);
                    } catch (e) {
                        c.is("the step ran to the end", false, String(e?.message ?? e));
                    }
                    try {
                        await page()?.shot(`cdp-shots/${NAME}-${name}.png`);
                    } catch (e) {
                        c.is("the step's shot was taken", false, String(e?.message ?? e));
                    }
                    steps.push({ step: name, ok: c.ok, detail: JSON.stringify(detail), checks: c.list });
                };
                const put = (name, data) => writeFileSync(join(ctx.repo, name), data);
                const fixture = readFileSync(FIXTURE);
                const half = fixture.subarray(0, fixture.length >> 1);
                const DECK = tabDeck("deck.pptx");
                const LIVE = tabDeck("live.pptx");

                await step("loading", async (c) => {
                    await h.ev(HOLD);
                    await openInTab(h, ctx, "deck.pptx");
                    const { ok, s } = await until(h, DECK, `s.state === "loading"`);
                    c.is("the deck reads loading while its bytes are held", ok, s);
                    c.eq("no slide box yet", s?.slides, 0);
                    return s;
                });
                await h.ev(RELEASE);

                await step("file-tab", async (c) => {
                    const { ok, s } = await shown(h, DECK, 30_000);
                    c.is("the deck is shown with a slide drawn", ok, s);
                    c.eq("a box per slide", s?.slides, 10);
                    c.eq("the count", s?.count, "1 / 10");
                    c.eq("the zoom", s?.zoom, "100%");
                    c.is("a box is as wide as the pane less its padding", Math.abs(s.boxWidth - s.paneWidth) <= 2, [s.boxWidth, s.paneWidth]);
                    await clickIn(h, DECK, "[data-deck-bar] [data-file-os-open]");
                    const opened = await calls(h, "openPath");
                    c.is("Open hands the deck to openPath", opened.length === 1 && opened[0].endsWith("deck.pptx"), opened);
                    return s;
                });

                await step("no-switch", async (c) => {
                    await openInTab(h, ctx, "ref.pptx", { diff: { rel: "ref.pptx", base: "HEAD", cwd: ctx.repo } });
                    const { ok, s } = await shown(h, tabDeck("ref.pptx"), 30_000);
                    c.is("the changed deck shows its slides", ok, s);
                    c.eq("no Preview / Source / Diff switch", await h.ev(`${ASIDE}.querySelectorAll("[data-file-view]").length`), 0);
                    return s;
                });
                await openInTab(h, ctx, "deck.pptx");
                await shown(h, DECK, 30_000);

                await step("follow", async (c) => {
                    await toSlide(h, DECK, 5);
                    const five = await until(h, DECK, `s.count === "5 / 10"`);
                    c.is("a scroll moves the count", five.ok, five.s?.count);
                    await toTop(h, DECK);
                    // the count is drawn a render after the scroll: read before that, it is still slide 5's
                    const top = await until(h, DECK, `s.scrollTop === 0 && s.count === "1 / 10"`);
                    c.is("back at the top, slide 1 is counted", top.ok, [top.s?.count, top.s?.scrollTop]);
                    await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
                    c.is(
                        "the scroller takes focus",
                        await h.ev(`(() => { const s = ${DECK}.querySelector("[data-deck-scroll]"); s.focus(); return document.activeElement === s; })()`)
                    );
                    // one press goes most of a pane, which in a short pane is less than a slide: two always pass one
                    await scrollKey(h, DECK, "PageDown", 34);
                    await scrollKey(h, DECK, "PageDown", 34);
                    const down = await until(h, DECK, `s.count !== "1 / 10"`, 5000);
                    c.is("two PageDowns move the count", down.ok, [down.s?.count, down.s?.scrollTop]);
                    await scrollKey(h, DECK, "PageUp", 33);
                    await scrollKey(h, DECK, "PageUp", 33);
                    const up = await until(h, DECK, `s.scrollTop === 0 && s.count === "1 / 10"`, 5000);
                    c.is("two PageUps bring it back", up.ok, [up.s?.count, up.s?.scrollTop]);
                    return { top: top.s.count, down: down.s?.count, up: up.s?.count };
                });

                await step("near", async (c) => {
                    await toTop(h, DECK);
                    const top = await until(h, DECK, `s.drawn.includes(1) && !s.drawn.includes(10)`);
                    c.is("at the top, slide 1 is drawn and slide 10 is not", top.ok, top.s?.drawn);
                    await toSlide(h, DECK, 10);
                    const end = await until(h, DECK, `s.drawn.includes(10) && !s.drawn.includes(1)`);
                    c.is("at the end, slide 1 is no longer drawn", end.ok, end.s?.drawn);
                    return { top: top.s?.drawn, end: end.s?.drawn };
                });

                await step("zoom", async (c) => {
                    await toSlide(h, DECK, 3);
                    const fit = await until(h, DECK, `s.count === "3 / 10"`);
                    c.is("slide 3 on screen", fit.ok, fit.s?.count);
                    const width = fit.s.boxWidth;
                    await clickIn(h, DECK, "[data-deck-zoom-in]");
                    await clickIn(h, DECK, "[data-deck-zoom-in]");
                    const wider = await until(h, DECK, `s.zoom === "150%" && Math.abs(s.boxWidth - ${width * 1.5}) <= 3`);
                    c.is("two zoom-ins reach 150% and the box grows with it", wider.ok, [wider.s?.zoom, wider.s?.boxWidth]);
                    c.eq("the count holds", wider.s?.count, "3 / 10");
                    await clickIn(h, DECK, "[data-deck-zoom-out]");
                    const back = await until(h, DECK, `s.zoom === "125%"`);
                    c.is("zoom out steps down to 125%", back.ok, back.s?.zoom);
                    await clickIn(h, DECK, "[data-deck-zoom]");
                    const reset = await until(h, DECK, `s.zoom === "100%" && Math.abs(s.boxWidth - ${width}) <= 2`);
                    c.is("the percent goes back to 100%", reset.ok, [reset.s?.zoom, reset.s?.boxWidth]);
                    const at = await h.ev(`(() => { const r = ${DECK}.querySelector("[data-deck-scroll]").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
                    await mouse(h, "mouseWheel", at.x, at.y, { deltaX: 0, deltaY: -100, modifiers: ON_MAC ? 4 : 2 });
                    const wheel = await until(h, DECK, `parseInt(s.zoom) > 100 && s.boxWidth > ${width + 2}`, 5000);
                    c.is("Ctrl + wheel zooms", wheel.ok, [wheel.s?.zoom, wheel.s?.boxWidth]);
                    c.eq("the count holds under the wheel", wheel.s?.count, "3 / 10");
                    await clickIn(h, DECK, "[data-deck-zoom]");
                    await until(h, DECK, `s.zoom === "100%"`);
                    return { fit: width, wheel: wheel.s?.zoom };
                });

                await step("kept", async (c) => {
                    await toSlide(h, DECK, 5);
                    // the view has taken the scroll once it counts it: a zoom before that keeps the slide before it
                    await until(h, DECK, `s.count === "5 / 10"`);
                    await clickIn(h, DECK, "[data-deck-zoom-in]");
                    const left = await until(h, DECK, `s.count === "5 / 10" && s.zoom === "125%"`);
                    c.is("slide 5 at 125%", left.ok, [left.s?.count, left.s?.zoom]);
                    await openInTab(h, ctx, "ref.pptx");
                    const other = await shown(h, tabDeck("ref.pptx"), 30_000);
                    c.eq("another deck keeps its own place", [other.s?.count, other.s?.zoom], ["1 / 10", "100%"]);
                    c.is("the first deck is gone", (await probe(h, DECK)) == null);
                    await openInTab(h, ctx, "deck.pptx");
                    const back = await until(h, DECK, `s.state === "shown" && s.count === "5 / 10" && s.drawn.includes(5)`, 30_000);
                    c.is("opened again, it is on slide 5", back.ok, [back.s?.count, back.s?.drawn]);
                    c.eq("at the zoom it was left at", back.s?.zoom, "125%");
                    await clickIn(h, DECK, "[data-deck-zoom]");
                    await until(h, DECK, `s.zoom === "100%"`);
                    return { left: [left.s?.count, left.s?.scrollTop], back: [back.s?.count, back.s?.scrollTop] };
                });

                await step("resize", async (c) => {
                    await toSlide(h, DECK, 3);
                    const before = (await until(h, DECK, `s.count === "3 / 10"`)).s;
                    await h.ev(`${DECK}.style.maxWidth = "${Math.round(before.boxWidth * 0.7)}px"`);
                    const narrow = await until(h, DECK, `s.boxWidth < ${before.boxWidth - 20} && Math.abs(s.boxWidth - s.paneWidth) <= 2`);
                    c.is("a narrower pane narrows the slides to fit", narrow.ok, [before.boxWidth, narrow.s?.boxWidth, narrow.s?.paneWidth]);
                    c.eq("the count holds", narrow.s?.count, "3 / 10");
                    await h.ev(`${DECK}.style.maxWidth = ""`);
                    const wide = await until(h, DECK, `Math.abs(s.boxWidth - ${before.boxWidth}) <= 2`);
                    c.is("the width comes back", wide.ok, wide.s?.boxWidth);
                    c.eq("on the same slide", wide.s?.count, "3 / 10");
                    return { before: before.boxWidth, narrow: narrow.s?.boxWidth };
                });

                await step("missing", async (c) => {
                    const got = {};
                    for (const n of [1, 2, 3, 4, 5, 6, 7, 10]) {
                        await toSlide(h, DECK, n);
                        // the line follows the slide's draw; a slide that must not have one gets the same time
                        if (n === 5 || n === 6 || n === 10) await until(h, DECK, `s.missing.includes(${n})`);
                        else await sleep(1200);
                        got[n] = (await probe(h, DECK)).missing.includes(n);
                    }
                    c.eq("slides 5, 6 and 10 alone carry the line", got, { 1: false, 2: false, 3: false, 4: false, 5: true, 6: true, 7: false, 10: true });
                    // for the shot: a slide can be taller than the pane, and the line is under it
                    await toSlide(h, DECK, 5);
                    await until(h, DECK, `s.missing.includes(5)`);
                    await toMiddle(h, DECK, "[data-deck-missing]");
                    return got;
                });

                await step("hidden", async (c) => {
                    await toSlide(h, DECK, 8);
                    const { ok, s } = await until(h, DECK, `s.hidden.includes(8)`);
                    c.is("slide 8 carries the hidden line", ok, s?.hidden);
                    c.is("slides 7 and 9 do not", !s.hidden.includes(7) && !s.hidden.includes(9), s.hidden);
                    await toMiddle(h, DECK, "[data-deck-hidden]");
                    return s.hidden;
                });

                await step("links", async (c) => {
                    await toSlide(h, DECK, 7);
                    const url = await h.ev(`location.href`);
                    for (const text of ["trang hướng dẫn", "Mở trang web"]) {
                        const at = await h.ev(textRect(DECK, 7, text));
                        c.is(`"${text}" is on slide 7`, at != null, at);
                        if (at != null) await realClick(h, at);
                        await sleep(400);
                    }
                    const opened = await calls(h, "openExternal");
                    c.is(
                        "both web links go to openExternal",
                        opened.length === 2 && opened[0].includes("example.com/huong-dan") && opened[1].includes("example.com/nut"),
                        opened
                    );
                    const jump = await h.ev(textRect(DECK, 7, "Sang trang 2"));
                    c.is(`"Sang trang 2" is on slide 7`, jump != null, jump);
                    if (jump != null) await realClick(h, jump);
                    const two = await until(h, DECK, `s.count === "2 / 10"`);
                    c.is("the slide link scrolls to slide 2", two.ok, two.s?.count);
                    c.eq("the page's URL holds", await h.ev(`location.href`), url);
                    return { opened };
                });

                await step("select", async (c) => {
                    // the top and not the slide's middle: a slide taller than the pane has its title above it there
                    await toTop(h, DECK);
                    await until(h, DECK, `s.scrollTop === 0 && s.drawn.includes(1)`);
                    const title = "Kế hoạch quý I: Nhà máy Lá Xanh";
                    const at = await h.ev(textRect(DECK, 1, title));
                    c.is("slide 1's title is on the page", at != null, at);
                    await h.ev(`getSelection().removeAllRanges()`);
                    await mouse(h, "mousePressed", at.left + 1, at.lineY, { button: "left", buttons: 1, clickCount: 1 });
                    await mouse(h, "mouseMoved", at.x, at.lineY, { button: "left", buttons: 1 });
                    await mouse(h, "mouseMoved", at.right - 1, at.lineY, { button: "left", buttons: 1 });
                    await mouse(h, "mouseReleased", at.right - 1, at.lineY, { button: "left", buttons: 0, clickCount: 1 });
                    const text = await h.ev(`getSelection().toString()`);
                    c.has("a drag selects the slide's text", text, "Kế hoạch");
                    return text;
                });
                await h.ev(`getSelection().removeAllRanges()`);

                await step("slide-error", async (c) => {
                    await toTop(h, DECK);
                    await until(h, DECK, `s.drawn.includes(1) && !s.drawn.includes(10)`);
                    await h.ev(FAIL_ONE_DRAW);
                    try {
                        await toSlide(h, DECK, 10);
                        const { ok, s } = await until(h, DECK, `s.errors.length === 1 && s.drawn.length > 0`);
                        c.is("one slide shows its own error and the others still draw", ok, [s?.errors, s?.drawn]);
                        const failed = s.errors[0];
                        if (failed != null) await toSlide(h, DECK, failed).catch(() => {});
                        return { failed, drawn: s.drawn };
                    } finally {
                        await h.ev(UNFAIL);
                    }
                });

                await step("changed", async (c) => {
                    await openInTab(h, ctx, "live.pptx");
                    await shown(h, LIVE, 30_000);
                    await toSlide(h, LIVE, 9);
                    const before = await until(h, LIVE, `s.count === "9 / 10"`);
                    c.is("slide 9 on screen", before.ok, before.s?.count);
                    put("live.pptx", await changedDeck());
                    const text = `(${LIVE}?.querySelector('[data-deck-slide="9"]')?.textContent ?? "").includes(${JSON.stringify(NEW_TEXT)})`;
                    c.is("the new text shows", await waitFor(h.ev, text, WAIT_MS, 250));
                    const after = await probe(h, LIVE);
                    c.eq("on the same slide", after.count, "9 / 10");
                    return after;
                });

                await step("shorter", async (c) => {
                    put("live.pptx", await shorterDeck());
                    const { ok, s } = await until(h, LIVE, `s.slides === 3 && s.count === "3 / 3"`);
                    c.is("three slides are left and the last one shows", ok, s);
                    return s;
                });

                await step("broken-on-screen", async (c) => {
                    put("live.pptx", fixture);
                    await until(h, LIVE, `s.slides === 10`);
                    await toSlide(h, LIVE, 5);
                    await until(h, LIVE, `s.count === "5 / 10"`);
                    const started = Date.now();
                    put("live.pptx", half);
                    await sleep(3000);
                    const early = await probe(h, LIVE);
                    c.is("the old slides stay, with no note yet", early.state === "shown" && early.slides === 10 && early.stale == null, early);
                    const late = await until(h, LIVE, `s.stale != null`, STALE_MS);
                    c.is("the note comes after the retries", late.ok && late.s.stale.includes(NOTE), late.s?.stale);
                    const afterMs = Date.now() - started;
                    c.is("and the old slides are still there", late.s?.state === "shown" && late.s?.slides === 10, late.s);
                    await h.shot(`cdp-shots/${NAME}-broken-on-screen-note.png`);
                    put("live.pptx", await changedDeck());
                    const good = await until(h, LIVE, `s.stale == null && s.state === "shown"`);
                    c.is("a good file clears the note", good.ok, good.s);
                    c.eq("and keeps the slide", good.s?.count, "5 / 10");
                    return { noteAfterMs: afterMs };
                });

                await step("broken-at-open", async (c) => {
                    const LATE = tabDeck("late.pptx");
                    await openInTab(h, ctx, "late.pptx");
                    const failed = await until(h, LATE, `s.state === "failed"`, 6000);
                    c.is("the block shows at once", failed.ok, failed.s);
                    c.eq("why", failed.s?.reason, "damaged");
                    c.is("with Open and Show in Explorer", failed.s?.buttons.includes("Open") && failed.s.buttons.some((b) => /^Show in /.test(b)), failed.s?.buttons);
                    await h.shot(`cdp-shots/${NAME}-broken-at-open-block.png`);
                    put("late.pptx", fixture);
                    const good = await shown(h, LATE);
                    c.is("a good file brings the slides", good.ok && good.s.slides === 10, good.s);
                    return { failed: failed.s?.reason, slides: good.s?.slides };
                });

                await step("reasons", async (c) => {
                    const got = {};
                    for (const reason of ["password", "damaged", "empty", "limits", "toolarge"]) {
                        const root = tabDeck(`${reason}.pptx`);
                        await openInTab(h, ctx, `${reason}.pptx`);
                        const { s } = await until(h, root, `s.state === "failed" && s.reason != null`, 30_000);
                        got[reason] = s?.reason ?? null;
                        await h.shot(`cdp-shots/${NAME}-reasons-${reason}.png`);
                    }
                    c.eq("each file says why", got, { password: "password", damaged: "damaged", empty: "empty", limits: "limits", toolarge: "toolarge" });
                    return got;
                });

                await step("code", async (c) => {
                    await h.goto("code");
                    await openInCode(h, ctx, "deck.pptx");
                    const { ok, s } = await shown(h, codeDeck("deck.pptx"), 30_000);
                    c.is("Code draws the deck", ok, s);
                    c.eq("its slides", s?.slides, 10);
                    return s;
                });

                await step("code-failed", async (c) => {
                    await openInCode(h, ctx, "broken.pptx");
                    const root = codeDeck("broken.pptx");
                    const { ok, s } = await until(h, root, `s.state === "failed"`, 30_000);
                    c.is("Code shows the failure block", ok, s);
                    c.is("with Open and Show in Explorer", s?.buttons.includes("Open") && s.buttons.some((b) => /^Show in /.test(b)), s?.buttons);
                    const before = { openPath: (await calls(h, "openPath")).length, revealPath: (await calls(h, "revealPath")).length };
                    await h.ev(`[...${root}.querySelectorAll('[data-file-state="deck"] button')].forEach((b) => b.click())`);
                    const opened = (await calls(h, "openPath")).slice(before.openPath);
                    const revealed = (await calls(h, "revealPath")).slice(before.revealPath);
                    c.is("Open calls openPath", opened.length === 1 && opened[0].endsWith("broken.pptx"), opened);
                    c.is("Show in Explorer calls revealPath", revealed.length === 1 && revealed[0].endsWith("broken.pptx"), revealed);
                    return s;
                });

                await step("code-side", async (c) => {
                    await openInCode(h, ctx, "README.md");
                    await waitFor(h.ev, `document.querySelector("[data-code-path]")?.getAttribute("data-code-path") === "README.md"`, WAIT_MS, 200);
                    await openToSide(h, "side.pptx");
                    const root = sideDeck("side.pptx");
                    const first = await shown(h, root, 30_000);
                    c.is("the side column draws the deck", first.ok, first.s);
                    await toSlide(h, root, 9);
                    put("side.pptx", await changedDeck());
                    const text = `(${root}?.querySelector('[data-deck-slide="9"]')?.textContent ?? "").includes(${JSON.stringify(NEW_TEXT)})`;
                    c.is("a file changed on disk redraws by itself", await waitFor(h.ev, text, WAIT_MS, 250));
                    return await probe(h, root);
                });

                await step("code-side-failed", async (c) => {
                    await openToSide(h, "side-broken.pptx");
                    const { ok, s } = await until(h, sideDeck("side-broken.pptx"), `s.state === "failed"`, 30_000);
                    c.is("the side column shows the failure block", ok, s);
                    c.is("with Open and Show in Explorer", s?.buttons.includes("Open") && s.buttons.some((b) => /^Show in /.test(b)), s?.buttons);
                    return s;
                });
                await AC.agentPage(h, `const side = await mod("app/view/code/codeside.ts"); side.closeSide(); return true;`);

                await step(
                    "memory",
                    async (c) => {
                        const q = new URLSearchParams({ abs: join(ctx.repo, "memory.md"), root: ctx.repo, view: "preview" });
                        await h.ev(`window.__TAURI_INTERNALS__.invoke("open_file_window", { query: ${JSON.stringify(q.toString())} })`);
                        const win = await attachByUrl(new RegExp(`/filewindow\\.html\\?[^#]*${ctx.tag}[^#]*memory\\.md`, "i"), {
                            pageReady: `!!document.querySelector("[data-file-window-titlebar]")`,
                            shots: h.shots,
                            waitMs: 20_000,
                        });
                        ctx.win = win;
                        const link = `[...document.querySelectorAll("[data-file-window-body] a")].find((a) => a.textContent.trim() === "big.pptx")`;
                        c.is("the window shows the page that links to the deck", await waitFor(win.ev, `!!${link}`, 30_000, 200));
                        await sleep(2000);
                        const before = await measure(h, win);

                        await win.ev(`${link}.click()`);
                        const big = rootOf("document", "data-file-pptx", "big.pptx");
                        const first = await shown(win, big, 60_000);
                        c.eq(`the ${MEMORY_SLIDES}-slide deck opens`, first.s?.slides, MEMORY_SLIDES);
                        for (let n = 1; n <= MEMORY_SLIDES; n += 2) await toSlide(win, big, n);
                        await toSlide(win, big, MEMORY_SLIDES);
                        await sleep(2000);
                        const open = await measure(h, win);

                        await win.ev(`document.querySelector("[data-file-back]")?.click()`);
                        await waitFor(win.ev, `!document.querySelector("[data-deck]")`, WAIT_MS, 200);
                        await sleep(3000);
                        const closed = await measure(h, win);
                        const left = await win.ev(`document.querySelectorAll("[data-deck-slide], [data-pptx-slide]").length`);
                        c.eq("no slide is left in the page after closing", left, 0);
                        const readings = { before, open, closed };
                        c.is(
                            "memory could be measured",
                            Object.values(readings).some((r) => r.heapMB != null || r.privateMB != null),
                            readings
                        );
                        return readings;
                    },
                    () => ctx.win
                );

                // the What's new picture: slide 3, the chart, in the File tab
                try {
                    await h.goto("agent");
                    await openInTab(h, ctx, "deck.pptx");
                    await shown(h, DECK, 30_000);
                    // at 75% the whole slide fits the pane
                    await clickIn(h, DECK, "[data-deck-zoom-out]");
                    await until(h, DECK, `s.zoom === "75%"`);
                    await toSlide(h, DECK, 3);
                    await sleep(1000);
                    await h.whatsnewShot(NAME, { selector: "[data-deck]" });
                } catch (e) {
                    console.log(`whatsnew shot ${NAME}: ${e.message}`);
                }
                return steps;
            },
            async teardown(h, ctx) {
                const step = async (what, fn) => {
                    try {
                        await fn();
                    } catch (e) {
                        console.error(`${NAME} teardown: ${what} failed: ${e?.message ?? e}`);
                    }
                };
                if (ctx.win != null) {
                    await step("close the file window", async () => {
                        await ctx.win.ev(`document.querySelector("[data-file-window-close]")?.click()`).catch(() => {});
                        ctx.win.close();
                    });
                }
                await step("put the page back", async () => {
                    await h.ev(RELEASE);
                    await h.ev(UNFAIL);
                    await h.ev(UNSPY);
                    await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: false });
                });
                if (ctx.prevTree != null) {
                    await step("restore the file tree and Code", () =>
                        AC.agentPage(
                            h,
                            `const rail = await mod("app/view/agents/agentrailstore.ts");
                            const code = await mod("app/view/code/codestore.ts");
                            const side = await mod("app/view/code/codeside.ts");
                            side.closeSide();
                            globalStore.set(rail.railFilesTreeAtom, ${JSON.stringify(ctx.prevTree)});
                            const prev = ${JSON.stringify(ctx.prevProject)};
                            if (prev != null) await code.selectProject(prev);
                            return true;`
                        )
                    );
                }
                if (ctx.rosterSet) await step("put the roster back", () => AC.restoreRoster(h));
                if (ctx.emulated) await step("clear the viewport", () => h.cdp("Emulation.clearDeviceMetricsOverride"));
                await step("leave the agent and Code", () => h.goto("cockpit"));
                await step("remove the temp dir", () => rmSync(ctx.base, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
            },
        },
    ];
}
