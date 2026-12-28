// localhost-page: an agent's localhost page beside its Chat, the Page tab
// (docs/superpowers/specs/2026-12-28-localhost-panel-design.md). A host: true scenario: the host reads the page's address,
// checks its port and sends an outside link to the browser.
//
// Two fixture agents, each with a transcript and a project folder. Every server is this file's SERVER run as a child
// process, which prints each request it gets, so "not loaded again" is a count: one on ::1 in agent A's folder (Servers
// lists it), one for agent B, an outside one on 127.0.0.2, and two on 127.0.0.1 for the memory reading (a renderer of
// their own, as localhost has in a built app). The served page's links sit at fixed places, and are clicked with the real
// mouse; its DOM is read through an isolated world, the frame being cross-origin to the cockpit.
//
// DOM contract: aside[aria-label="Agent details"] with [data-rail-tab], [data-rail-page-close]; [data-page-pane="<agent>"]
// with [data-page-address], [data-page-dot], [data-page-back|forward|reload|browser], [data-page-card], [data-page-retry];
// the frame iframe[data-app-frame="page:<agent>"], named arc-page-<agent>, over [data-app-slot]; [data-app-loading].
//
// The steps from `folded` to `redirect` each open the page they need (onPage, or the pages closed), so one failure does not
// take the rest with it. A click waits for its target to stand still and uncovered.
//
// Teardown ends the servers, closes the pages and the subagent's interior, puts back openExternal, the roster and the
// panel's keys, and removes the temp directory.

import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";
import { privateWorkingSets } from "./scenarios-file-window.mjs";

const NAME = "localhost-page";
const A = "fx-localhost-a";
const B = "fx-localhost-b";
const WAIT_MS = 10_000;
const ROW_MS = 30_000;
// a page out of sight goes after 60 to 65 s (appmodel.ts APP_FRAME_IDLE_MS and its check)
const IDLE_MS = 90_000;
// a little wider than the Agent tree, Chat and the panel need (railnarrow.ts)
const VIEWPORT = { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false };
const KEYS = ["agent.rail.visible", "agent.rail.narrowVisible", "agent.rail.tab", "agent.rail.pageWidth"];
const ASIDE = `document.querySelector('aside[aria-label="Agent details"]')`;
const MB = 1024 * 1024;

// ---- the servers ------------------------------------------------------------------------------------------------------

// node server.js <host> <port> <outside origin>: prints `port <n>` once it listens, then `req <path>` per request
const SERVER = `const [host, port, outside] = process.argv.slice(2);
const link = (id, top, href, text) => '<a id="' + id + '" href="' + href + '" style="top:' + top + 'px">' + text + '</a>';
const about = '<div style="position:absolute;left:260px;top:12px;width:220px"><h2>Bluebird docs</h2>'
    + '<p style="position:static">A small site served from this machine, read beside the chat that built it.</p>'
    + '<p style="position:static">Follow a link, go back, or reload it while the agent keeps working.</p></div>';
// /popup: three ways a page asks for a tab with no click (at load, a timer, its own click on a new-tab link), and a
// button that asks in a click
const popup = '<button id="pop" style="top:380px" onclick="window.open(this.dataset.to)" data-to="' + outside + '/in-click">Pop</button>'
    + '<a id="own" target="_blank" href="' + outside + '/own-click" style="top:440px">Own</a>';
function popups(outside) {
    addEventListener("load", () => {
        window.open(outside + "/at-load");
        setTimeout(() => window.open(outside + "/timer"), 200);
        setTimeout(() => document.getElementById("own").click(), 400);
    });
}
require("node:http").createServer((req, res) => {
    console.log("req " + req.url);
    if (req.url === "/redirect") {
        res.writeHead(302, { location: outside + "/landed" });
        return res.end();
    }
    const send = () => {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end('<!doctype html><title>page</title><style>body{margin:0;height:600px;font:16px sans-serif;background:#fff;color:#111}'
            + 'a,button{position:absolute;left:20px;width:200px;height:40px;line-height:40px;font:inherit}p{position:absolute;left:20px;top:260px}</style>'
            + link("in", 20, "/docs", "Docs") + link("out", 80, outside + "/out", "Outside") + link("redir", 140, "/redirect", "Redirect")
            + '<button id="push" style="top:200px" onclick="history.pushState({},\\'\\',\\'/pushed\\')">Push</button>'
            + '<div onclick="event.stopPropagation()">' + link("card", 320, outside + "/card", "Card") + '</div>'
            + '<p>' + req.url.replace(/[<&]/g, "") + '</p>' + about
            + (req.url === "/popup" ? popup + '<script>(' + popups + ')(' + JSON.stringify(outside) + ')</script>' : ""));
    };
    if (req.url === "/slow") setTimeout(send, 2500);
    else send();
}).listen(Number(port), host, function () { console.log("port " + this.address().port); });
setTimeout(() => process.exit(0), 1200000);
`;

// a server on ctx the moment its process exists, so a throw part-way still ends it
function startServer(ctx, { host, port = 0, cwd }) {
    return new Promise((resolve, reject) => {
        const env = { ...process.env, NO_COLOR: "1" };
        delete env.FORCE_COLOR;
        const child = spawn(process.execPath, [ctx.script, host, String(port), ctx.outsideUrl ?? "http://127.0.0.2:1"], {
            cwd,
            env,
            stdio: ["ignore", "pipe", "inherit"],
            windowsHide: true,
        });
        const server = { child, host, port: null, cwd, hits: [] };
        ctx.servers.push(server);
        const timer = setTimeout(() => reject(new Error(`the server on ${host} printed nothing in 10s`)), 10_000);
        child.once("error", reject);
        child.once("exit", (code) => reject(new Error(`the server on ${host}:${port} ended with ${code}`)));
        let rest = "";
        child.stdout.on("data", (data) => {
            const lines = (rest + data).split("\n");
            rest = lines.pop();
            for (const line of lines) {
                if (line.startsWith("req ")) {
                    server.hits.push(line.slice(4).trim());
                } else if (line.startsWith("port ")) {
                    server.port = Number(line.slice(5));
                    clearTimeout(timer);
                    resolve(server);
                }
            }
        });
    });
}

function stopServer(server) {
    const { child } = server;
    if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
    return new Promise((done) => {
        child.once("exit", done);
        child.kill();
    });
}

const hitsOf = (server, path) => server.hits.filter((p) => p === path).length;

// a port nothing listens on
function freePort() {
    return new Promise((resolve, reject) => {
        const s = createServer();
        s.once("error", reject);
        s.listen(0, "::1", () => {
            const { port } = s.address();
            s.close(() => resolve(port));
        });
    });
}

// ---- the page ---------------------------------------------------------------------------------------------------------

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// polls fn until what it gives is truthy, and gives its last answer
async function until(fn, ms = WAIT_MS) {
    for (const start = Date.now(); ; ) {
        const got = await fn();
        if (got || Date.now() - start >= ms) return got;
        await sleep(200);
    }
}

const stateJs = (id) => `(() => {
    const pane = document.querySelector('[data-page-pane="${id}"]');
    const frame = document.querySelector('iframe[data-app-frame="page:${id}"]');
    const slot = document.querySelector('[data-app-slot="page:${id}"]');
    const dot = pane?.querySelector("[data-page-dot]");
    const tab = ${ASIDE}?.querySelector('[data-rail-tab="page"]');
    const f = frame?.getBoundingClientRect();
    const s = slot?.getBoundingClientRect();
    return {
        pane: !!pane,
        tab: tab?.getAttribute("aria-selected") ?? null,
        address: pane?.querySelector("[data-page-address]")?.value ?? null,
        dot: dot?.getAttribute("data-page-dot") ?? null,
        tip: dot?.getAttribute("title") ?? null,
        card: !!pane?.querySelector("[data-page-card]"),
        frame: !!frame,
        frameShown: frame?.getAttribute("data-app-frame-shown") === "true",
        overSlot: !!f && !!s && f.width > 100 && f.height > 100 &&
            Math.abs(f.left - s.left) <= 2 && Math.abs(f.top - s.top) <= 2 &&
            Math.abs(f.width - s.width) <= 2 && Math.abs(f.height - s.height) <= 2,
        loading: !!document.querySelector("[data-app-loading]"),
    };
})()`;

const state = (h, id) => h.ev(stateJs(id));
// the state once `ok` holds of it, or as it last was
async function stateWhen(h, id, ok, ms = WAIT_MS) {
    let last;
    await until(async () => ok((last = await state(h, id))), ms);
    return last;
}

// an expression run inside the agent's page frame, in a world of its own: the frame is another origin than the cockpit
async function inFrame(h, id, expr) {
    const find = (node) =>
        node.frame.name === `arc-page-${id}` ? node.frame : (node.childFrames ?? []).map(find).find(Boolean);
    const { frameTree } = await h.cdp("Page.getFrameTree");
    const frame = find(frameTree);
    if (!frame) throw new Error(`no frame named arc-page-${id} in the frame tree`);
    const world = await h.cdp("Page.createIsolatedWorld", { frameId: frame.id, worldName: "vlp" });
    const out = await h.cdp("Runtime.evaluate", { expression: expr, contextId: world.executionContextId, returnByValue: true });
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.exception?.description ?? out.exceptionDetails.text);
    return out.result?.value;
}

// the address the frame is on, null while it cannot be read (between two documents, or a blocked page)
const frameHref = (h, id) => inFrame(h, id, "location.href").catch(() => null);

const MOD_CTRL = 2;

async function clickAt(h, x, y, { button = "left", modifiers = 0 } = {}) {
    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, modifiers });
    for (const type of ["mousePressed", "mouseReleased"]) {
        await h.cdp("Input.dispatchMouseEvent", { type, x, y, button, clickCount: 1, modifiers });
    }
}

// where to press the element `expr` finds: `point` inside it, or its middle. `cover` is what would take the press instead
const lookJs = (expr, point = null) => `(() => {
    const el = ${expr};
    if (!el) return null;
    el.scrollIntoView({ block: "nearest" });
    const r = el.getBoundingClientRect();
    const point = ${JSON.stringify(point)};
    const x = r.left + (point ? point.x : r.width / 2);
    const y = r.top + (point ? point.y : r.height / 2);
    const hit = document.elementFromPoint(x, y);
    return { x, y, cover: el.contains(hit) ? null : (hit?.outerHTML.slice(0, 160) ?? "nothing, being off screen") };
})()`;

// the point `look` gives, once it is the same in two looks in a row and uncovered: a panel that slides takes its buttons
// with it
async function settled(what, look) {
    let last = null;
    let problem = "not there";
    const at = await until(async () => {
        let got = null;
        try {
            got = await look();
            problem = "not there";
        } catch (e) {
            // a frame between two documents: look again, and say so if it never comes
            problem = `not there (${e.message})`;
        }
        if (got != null) {
            const still = last != null && got.x === last.x && got.y === last.y;
            problem = !still ? "still moving" : got.cover != null ? `covered by ${got.cover}` : null;
        }
        last = got;
        return problem == null ? got : null;
    });
    if (!at) throw new Error(`could not click ${what}: ${problem}`);
    return at;
}

// the real mouse on the middle of what `expr` finds
async function click(h, expr, opts) {
    const at = await settled(expr, () => h.ev(lookJs(expr)));
    await clickAt(h, at.x, at.y, opts);
    return true;
}

// the real mouse on a place in the agent's page: the middle of `selector` there, or a point of its own
async function clickInFrame(h, id, target) {
    const frame = `document.querySelector('iframe[data-app-frame="page:${id}"]')`;
    const at = await settled(`${JSON.stringify(target)} in the page of ${id}`, async () => {
        const inner =
            typeof target === "string"
                ? await inFrame(
                      h,
                      id,
                      `(() => { const r = document.querySelector(${JSON.stringify(target)})?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`
                  )
                : target;
        return inner == null ? null : h.ev(lookJs(frame, inner));
    });
    await clickAt(h, at.x, at.y);
}

async function key(h, name, vk) {
    const e = { key: name, code: name, windowsVirtualKeyCode: vk };
    await h.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", ...e });
    await h.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...e });
}

// types into the address box through React's own setter; Enter unless `enter` is false
async function typeAddress(h, id, text, enter = true) {
    const ok = await h.ev(`(() => {
        const box = document.querySelector('[data-page-pane="${id}"] [data-page-address]');
        if (!box) return false;
        box.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(box, ${JSON.stringify(text)});
        box.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
    })()`);
    if (!ok) throw new Error(`no address box for ${id}`);
    if (enter) await key(h, "Enter", 13);
}

const railButton = (selector) => `${ASIDE}?.querySelector(${JSON.stringify(selector)})`;
const toOverview = (h) => click(h, railButton('[data-rail-tab="overview"]'));
const portButton = (port) => railButton(`[data-dev-server-port="${port}"]`);

const pageModule = (h, body) =>
    AC.agentPage(h, `const pages = await mod("app/view/agents/pagestore.ts"); ${body} return true;`);
const openPage = (h, id, url) => pageModule(h, `pages.openPage(agentsModel(), ${JSON.stringify(id)}, ${JSON.stringify(url)});`);
const closePages = (h) => pageModule(h, `pages.closePage(${JSON.stringify(A)}); pages.closePage(${JSON.stringify(B)});`);
const setRail = (h, visible) =>
    AC.agentPage(
        h,
        `const { railVisibleAtom } = await mod("app/view/agents/railstore.ts");
        globalStore.set(railVisibleAtom, ${visible});
        return true;`
    );

const setSubagent = (h, sub) =>
    AC.agentPage(
        h,
        `const S = await mod("app/view/agents/subagentsstore.ts");
        globalStore.set(S.focusSubagentAtom, ${JSON.stringify(sub)});
        return true;`
    );
const keptPageUrl = (h, id) =>
    AC.agentPage(
        h,
        `const pages = await mod("app/view/agents/pagestore.ts");
        return globalStore.get(pages.pagesAtom)[${JSON.stringify(id)}]?.url ?? null;`
    );

// waits for the port's row in the focused agent's Servers; a row that never comes says what was read
async function waitForRow(h, id, server) {
    await toOverview(h);
    if (await until(() => h.ev(`!!${portButton(server.port)}`), ROW_MS)) return;
    const cwd = await AC.agentPage(
        h,
        `const { railCwdsAtom } = await mod("app/view/agents/railstore.ts");
        return globalStore.get(railCwdsAtom)[${JSON.stringify(id)}] ?? null;`
    );
    const listed = await h.rpc("listdevservers", { cwd, blockid: `blk-${id}` }).catch((e) => String(e?.message ?? e));
    throw new Error(`no row for port ${server.port} in ${ROW_MS / 1000}s; the panel read ${cwd}; listdevservers: ${JSON.stringify(listed)}`);
}

const opened = (h) => h.ev(`window.__vlpOpened ?? []`);
const resetOpened = (h) => h.ev(`(window.__vlpOpened = [], true)`);
const SPY = `(() => {
    window.__vlpReal = window.api.openExternal;
    window.__vlpOpened = [];
    window.api.openExternal = (url) => { window.__vlpOpened.push(String(url)); };
    return true;
})()`;
const UNSPY = `(() => { if (window.__vlpReal) window.api.openExternal = window.__vlpReal; delete window.__vlpReal; delete window.__vlpOpened; delete window.__vlpMark; return true; })()`;

// ---- memory -----------------------------------------------------------------------------------------------------------

// the pids of the app's renderers, as the browser target lists them
async function rendererPids() {
    const port = Number(process.env.CDP_PORT) || 9222;
    const version = await (await fetch(`http://localhost:${port}/json/version`, { signal: AbortSignal.timeout(5000) })).json();
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    try {
        const info = await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("SystemInfo.getProcessInfo gave no answer in 10s")), 10_000);
            ws.addEventListener("error", () => reject(new Error("the browser's CDP socket failed")));
            ws.addEventListener("open", () => ws.send(JSON.stringify({ id: 1, method: "SystemInfo.getProcessInfo" })));
            ws.addEventListener("message", (e) => {
                const msg = JSON.parse(e.data);
                if (msg.id !== 1) return;
                clearTimeout(timer);
                if (msg.error) reject(new Error(msg.error.message));
                else resolve(msg.result.processInfo);
            });
        });
        return info.filter((p) => p.type === "renderer").map((p) => p.id);
    } finally {
        ws.close();
    }
}

const totalMB = (sizes) => Math.round(sizes.reduce((a, b) => a + b, 0) / MB);

async function measure() {
    await sleep(3000);
    const pids = await rendererPids();
    return { pids, sets: privateWorkingSets(pids) };
}

// ---- the scenario -----------------------------------------------------------------------------------------------------

export default function (kit) {
    const { UI_ROUTE } = kit;

    async function seed(ctx) {
        ctx.script = join(ctx.base, "server.js");
        writeFileSync(ctx.script, SERVER);
        ctx.childTranscript = AC.writeTranscript(join(ctx.base, "child"), "agent-vlp-sub", [
            AC.userText("look at the page"),
            AC.assistantText("Looking at it."),
        ]);
        const outside = await startServer(ctx, { host: "127.0.0.2", cwd: ctx.base });
        ctx.outside = outside;
        ctx.outsideUrl = `http://127.0.0.2:${outside.port}`;
        for (const [id, name] of [
            [A, "a"],
            [B, "b"],
        ]) {
            const cwd = join(ctx.base, name);
            mkdirSync(cwd);
            ctx[name] = await startServer(ctx, { host: "::1", cwd });
            ctx[`${name}127`] = await startServer(ctx, { host: "127.0.0.1", cwd: ctx.base });
            const link = `The page is up: [the docs](http://localhost:${ctx[name].port}/docs)`;
            ctx[`transcript${name}`] = AC.writeTranscript(ctx.base, id, [
                AC.userText("show me the page", { cwd }),
                AC.assistantText(link, { cwd }),
            ]);
        }
    }

    const roster = (ctx) =>
        [
            [A, "page agent", "a"],
            [B, "other page agent", "b"],
        ].map(([id, agentName, name]) => ({
            id,
            name: agentName,
            blockId: `blk-${id}`,
            transcriptPath: ctx[`transcript${name}`],
            project: `verify-localhost-${name}`,
            task: "show me the page",
            state: "idle",
            agent: "claude",
            model: "opus",
            idleSince: Date.now() - 60_000,
        }));

    return [
        {
            name: NAME,
            surface: "agent",
            host: true,
            async arrange(h) {
                const ctx = { base: mkdtempSync(join(tmpdir(), "vlp-")), servers: [] };
                try {
                    await seed(ctx);
                    ctx.storage = await h.ev(`${JSON.stringify(KEYS)}.map((k) => [k, localStorage.getItem(k)])`);
                    await h.cdp("Emulation.setDeviceMetricsOverride", VIEWPORT);
                    await AC.setRoster(h, roster(ctx));
                    ctx.rosterSet = true;
                    await h.goto("agent");
                    if (!(await until(() => h.ev(`!!document.querySelector('[data-agent-terminal="${A}"]')`), WAIT_MS))) {
                        throw new Error("the fixture agent never showed its cell");
                    }
                    await h.rpc("uireveal", { address: `agent:${A}` }, UI_ROUTE);
                    await AC.agentPage(h, `window.__arcChatMode.set(${JSON.stringify(A)}, "chat"); return true;`);
                    await setRail(h, true);
                    if (!(await until(() => h.ev(`!!${ASIDE}?.querySelector('[role="tablist"]')`), WAIT_MS))) {
                        throw new Error("the agent's panel never showed its tab strip");
                    }
                    await waitForRow(h, A, ctx.a);
                    await h.ev(SPY);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                if (ctx.arrangeError != null) {
                    return [{ step: "0. the servers, the two fixture agents and the panel", ok: false, detail: ctx.arrangeError }];
                }
                // one step: its checks, its shot, and a throw as a failed check
                const step = async (name, fn) => {
                    const c = checks();
                    let detail = null;
                    try {
                        detail = await fn(c);
                    } catch (e) {
                        c.is("the step ran to the end", false, String(e?.message ?? e));
                    }
                    try {
                        await h.shot(`cdp-shots/${NAME}-${name}.png`);
                    } catch (e) {
                        c.is("the step's shot was taken", false, String(e?.message ?? e));
                    }
                    steps.push({ step: name, ok: c.ok, detail: JSON.stringify(detail), checks: c.list });
                };
                const a = ctx.a;
                // the server of the page agent A is on: `a` until the card step moves it to a port of its own
                let current = a;
                const at = (path, port = current.port) => `localhost:${port}${path}`;
                const url = (path, port = current.port) => `http://${at(path, port)}`;
                const chatLink = `document.querySelector('[data-agent-chat="${A}"] a[href="${url("/docs")}"]')`;
                const up = (s) => s.frameShown && s.dot === "up" && !s.loading;
                // agent A's page at `path`, loaded and in front: how a step starts by itself
                const onPage = async (path) => {
                    const want = url(path);
                    await openPage(h, A, want);
                    let s;
                    const there = await until(
                        async () => up((s = await state(h, A))) && s.address === at(path) && (await frameHref(h, A)) === want
                    );
                    if (!there) throw new Error(`the page never came up at ${want}: ${JSON.stringify(s)}`);
                    return s;
                };

                await step("port-click", async (c) => {
                    c.is("the port is clicked", await click(h, portButton(a.port)));
                    const s = await stateWhen(h, A, up);
                    c.is("the Page tab is in front with the page", s.pane && s.tab === "true", s);
                    c.is("the frame is shown over its slot", s.overSlot, s);
                    c.eq("the address", s.address, at(""));
                    c.is("the server was asked for the page", hitsOf(a, "/") >= 1, a.hits);
                    c.eq("no browser was opened", await opened(h), []);
                    return s;
                });

                await step("PageTab", async (c) => {
                    await closePages(h);
                    await setRail(h, false);
                    c.is("the Chat link is clicked", await click(h, chatLink));
                    const s = await stateWhen(h, A, up);
                    c.is("the panel opened on the Page tab", s.pane && s.tab === "true" && s.overSlot, s);
                    c.eq("at the link's path", s.address, at("/docs"));
                    c.eq("with a green dot", s.dot, "up");
                    const parts = await h.ev(`(() => {
                        const pane = document.querySelector('[data-page-pane="${A}"]');
                        const chat = document.querySelector('[data-agent-chat="${A}"]')?.getBoundingClientRect();
                        const aside = ${ASIDE}?.getBoundingClientRect();
                        return {
                            buttons: ["back", "forward", "reload", "browser"].filter((n) => pane?.querySelector("[data-page-" + n + "]")),
                            chatBeside: !!chat && !!aside && chat.width > 200 && chat.right <= aside.left + 2,
                        };
                    })()`);
                    c.eq("Back, Forward, Reload and Open in browser", parts.buttons, ["back", "forward", "reload", "browser"]);
                    c.is("Chat is beside it", parts.chatBeside, parts);
                    try {
                        // from the Chat's corner to the panel's edge: the app bar, the agent tree and toasts stay out
                        const size = await h.ev(`(() => {
                            const chat = document.querySelector('[data-agent-chat="${A}"]').getBoundingClientRect();
                            const width = ${ASIDE}.getBoundingClientRect().right - chat.left;
                            return { width, height: width / 2 };
                        })()`);
                        await h.whatsnewShot(NAME, { selector: `[data-agent-chat="${A}"]`, pad: 0, size });
                    } catch (e) {
                        console.log(`whatsnew shot ${NAME}: ${e.message}`);
                    }
                    return { s, parts };
                });

                await step("folded", async (c) => {
                    await onPage("/folded");
                    c.is("the panel is folded", await click(h, railButton('button[aria-label="Collapse panel"]')));
                    const icon = railButton(`button[aria-label="Page, localhost:${a.port}"]`);
                    c.is("the folded panel has the Page icon", await until(() => h.ev(`!!${icon}`)));
                    await click(h, icon);
                    const s = await stateWhen(h, A, up);
                    c.is("a click opens the panel on the page", s.pane && s.tab === "true", s);
                    return s;
                });

                await step("browser-click", async (c) => {
                    await closePages(h);
                    await setRail(h, true);
                    await toOverview(h);
                    await resetOpened(h);
                    await until(() => h.ev(`!!${portButton(a.port)}`), ROW_MS);
                    c.is("Ctrl+click on the port", await click(h, portButton(a.port), { modifiers: MOD_CTRL }));
                    await until(async () => (await opened(h)).length > 0, 3000);
                    c.eq("openExternal once, with the port's address", await opened(h), [url("")]);
                    let s = await state(h, A);
                    c.is("no tab opened from the port", s.tab == null && !s.pane, s);
                    await resetOpened(h);
                    c.is("Ctrl+click on the link", await click(h, chatLink, { modifiers: MOD_CTRL }));
                    await until(async () => (await opened(h)).length > 0, 3000);
                    c.eq("openExternal once, with the link", await opened(h), [url("/docs")]);
                    s = await state(h, A);
                    c.is("no tab opened from the link", s.tab == null && !s.pane, s);

                    await click(h, portButton(a.port));
                    await stateWhen(h, A, up);
                    await typeAddress(h, A, "/moved");
                    await stateWhen(h, A, (x) => up(x) && x.address === at("/moved"));
                    await resetOpened(h);
                    await click(h, `document.querySelector('[data-page-pane="${A}"] [data-page-browser]')`);
                    await until(async () => (await opened(h)).length > 0, 3000);
                    c.eq("Open in browser gives the address the page is on", await opened(h), [url("/moved")]);
                    return await state(h, A);
                });

                await step("address", async (c) => {
                    await onPage("/moved");
                    const hits = hitsOf(current, "/typed");
                    await typeAddress(h, A, "/typed");
                    c.is("Enter loads the typed path", await until(() => hitsOf(current, "/typed") === hits + 1), current.hits);
                    let s = await stateWhen(h, A, (x) => up(x) && x.address === at("/typed"));
                    c.eq("and the box shows it", s.address, at("/typed"));

                    const header = () => h.ev(`!!document.querySelector("[data-subagent-header]")`);
                    await setSubagent(h, { parentId: A, agentId: "vlp-sub", transcriptPath: ctx.childTranscript, label: "vlp-sub" });
                    c.is("a subagent's interior is open", await until(header));
                    await typeAddress(h, A, "half typed", false);
                    await inFrame(h, A, `history.replaceState(null, "", "/tracked")`);
                    c.is("the page's address moves", await until(async () => (await keptPageUrl(h, A)) === url("/tracked")), await keptPageUrl(h, A));
                    c.eq("what is typed stays while typing", (await state(h, A)).address, "half typed");
                    await key(h, "Escape", 27);
                    s = await stateWhen(h, A, (x) => x.address === at("/tracked"), 3000);
                    c.eq("Escape puts the real address back", s.address, at("/tracked"));
                    c.is("and the interior stays open", await header());
                    await setSubagent(h, null);

                    await click(h, `document.querySelector('[data-page-back]')`);
                    s = await stateWhen(h, A, (x) => x.address === at("/moved"));
                    c.eq("Back returns", [s.address, await frameHref(h, A)], [at("/moved"), url("/moved")]);
                    await click(h, `document.querySelector('[data-page-forward]')`);
                    s = await stateWhen(h, A, (x) => x.address === at("/tracked"));
                    c.eq("Forward goes there again", [s.address, await frameHref(h, A)], [at("/tracked"), url("/tracked")]);
                    return s;
                });

                await step("inside", async (c) => {
                    await onPage("/inside");
                    // a link to another local port: the frame follows it and keeps its history
                    const port = ctx.b.port;
                    const hits = hitsOf(ctx.b, "/from-a");
                    await inFrame(h, A, `void (document.getElementById("in").href = "http://localhost:${port}/from-a")`);
                    await clickInFrame(h, A, "#in");
                    let s = await stateWhen(h, A, (x) => up(x) && x.address === at("/from-a", port));
                    c.eq("a link to another port moves the address", [s.address, s.dot], [at("/from-a", port), "up"]);
                    await sleep(1500);
                    c.eq("and is loaded once", hitsOf(ctx.b, "/from-a"), hits + 1);
                    await click(h, `document.querySelector('[data-page-back]')`);
                    s = await stateWhen(h, A, (x) => up(x) && x.address === at("/inside"));
                    await until(async () => (await frameHref(h, A)) === url("/inside"));
                    c.eq("Back returns to it", [s.address, await frameHref(h, A)], [at("/inside"), url("/inside")]);
                    await clickInFrame(h, A, "#in");
                    s = await stateWhen(h, A, (x) => up(x) && x.address === at("/docs"));
                    c.eq("a clicked link moves the address", s.address, at("/docs"));
                    await clickInFrame(h, A, "#push");
                    s = await stateWhen(h, A, (x) => x.address === at("/pushed"));
                    c.eq("a pushState moves it", s.address, at("/pushed"));
                    return s;
                });

                await step("reload-key", async (c) => {
                    await onPage("/reload");
                    await clickInFrame(h, A, { x: 300, y: 400 });
                    const focused = await h.ev(`document.activeElement?.getAttribute("data-app-frame") ?? null`);
                    c.eq("the page's frame holds the focus", focused, `page:${A}`);
                    await h.ev(`(window.__vlpMark = 1, true)`);
                    const before = hitsOf(current, "/reload");
                    await h.ev(`window.__TAURI_INTERNALS__.invoke("plugin:event|emit", { event: "page-reload-key", payload: null }).then(() => true)`);
                    await until(() => hitsOf(current, "/reload") > before);
                    await sleep(1000);
                    c.eq("the key makes one more request for the page it is on", hitsOf(current, "/reload"), before + 1);
                    c.eq("the cockpit is not reloaded", await h.ev(`window.__vlpMark ?? null`), 1);
                    await stateWhen(h, A, up);
                    await click(h, `document.querySelector('[data-page-reload]')`);
                    await until(() => hitsOf(current, "/reload") > before + 1);
                    await sleep(1000);
                    c.eq("Reload makes one more", hitsOf(current, "/reload"), before + 2);
                    return current.hits;
                });

                await step("loading", async (c) => {
                    await onPage("/before-slow");
                    await typeAddress(h, A, "/slow");
                    const during = await stateWhen(h, A, (x) => x.loading, 2000);
                    c.is("a slow page shows the loading line", during.loading, during);
                    const line = await h.ev(`(() => {
                        const l = document.querySelector("[data-app-loading]")?.getBoundingClientRect();
                        const f = document.querySelector('iframe[data-app-frame="page:${A}"]')?.getBoundingClientRect();
                        return l && f ? { top: l.top - f.top, width: l.width - f.width } : null;
                    })()`);
                    c.is("along the page's top", line != null && Math.abs(line.top) <= 2 && Math.abs(line.width) <= 2, line);
                    const done = await stateWhen(h, A, up);
                    c.is("gone once it has loaded", !done.loading, done);
                    return { line };
                });

                await step("other-agent", async (c) => {
                    await onPage("/other");
                    const before = hitsOf(current, "/other");
                    await AC.focusAgent(h, B);
                    await AC.agentPage(h, `window.__arcChatMode.set(${JSON.stringify(B)}, "chat"); return true;`);
                    let s = await stateWhen(h, B, (x) => x.tab == null && !x.pane, 3000);
                    c.is("the second agent has no Page tab", s.tab == null && !s.pane, s);
                    await waitForRow(h, B, ctx.b);
                    await click(h, portButton(ctx.b.port));
                    s = await stateWhen(h, B, up);
                    c.eq("then its own page", [s.address, s.overSlot], [at("", ctx.b.port), true]);
                    await AC.focusAgent(h, A);
                    s = await stateWhen(h, A, up);
                    c.eq("the first agent's page is back", [s.address, s.overSlot], [at("/other"), true]);
                    await sleep(1000);
                    c.eq("not loaded again", hitsOf(current, "/other"), before);
                    return s;
                });

                await step("server-stops", async (c) => {
                    await onPage("/stops");
                    const { port, cwd } = current;
                    await stopServer(current);
                    let s = await stateWhen(h, A, (x) => x.dot === "down");
                    c.eq("the dot turns grey with its tip", [s.dot, s.tip], ["down", `Nothing answers on localhost:${port}`]);
                    c.is("and the page stays", s.frameShown && !s.card, s);
                    const again = await startServer(ctx, { host: "::1", port, cwd });
                    current = again;
                    c.is("started again, the page loads by itself at that address", await until(() => hitsOf(again, "/stops") >= 1), again.hits);
                    s = await stateWhen(h, A, up);
                    c.eq("with a green dot", [s.dot, s.address], ["up", at("/stops")]);
                    return s;
                });

                await step("card", async (c) => {
                    await onPage("/before-card");
                    const port = await freePort();
                    await typeAddress(h, A, `localhost:${port}/x`);
                    let s = await stateWhen(h, A, (x) => x.card);
                    c.is("a port nothing answers on shows the card", s.card && !s.frame, s);
                    const buttons = await h.ev(`[...document.querySelectorAll("[data-page-card] button")].map((b) => b.textContent.trim())`);
                    c.eq("with both buttons", buttons, ["Try again", "Open in browser"]);
                    const steps = await h.ev(`["back", "forward"].map((b) => document.querySelector("[data-page-" + b + "]")?.disabled ?? null)`);
                    c.eq("Back and Forward are off with no page", steps, [true, true]);
                    await click(h, `document.querySelector("[data-page-retry]")`);
                    await sleep(1000);
                    s = await state(h, A);
                    c.is("Try again keeps it", s.card && !s.frame, s);
                    current = await startServer(ctx, { host: "::1", port, cwd: a.cwd });
                    s = await stateWhen(h, A, up);
                    c.is("the server starting opens the page", !s.card && s.overSlot && hitsOf(current, "/x") >= 1, [s, current.hits]);
                    return s;
                });

                await step("outside-typed", async (c) => {
                    const before = (await onPage("/typed-outside")).address;
                    const hits = current.hits.length;
                    await resetOpened(h);
                    await typeAddress(h, A, `${ctx.outsideUrl}/typed`);
                    await until(async () => (await opened(h)).length > 0, 3000);
                    c.eq("a typed outside address opens the browser", await opened(h), [`${ctx.outsideUrl}/typed`]);
                    await sleep(1000);
                    const s = await state(h, A);
                    c.eq("the page and its address stay", [s.address, s.frameShown, current.hits.length], [before, true, hits]);
                    return s;
                });

                const dir = process.env.ARC_DEV_DATA_DIR;
                if (!dir) {
                    steps.push({
                        step: "outside-link",
                        ok: false,
                        skip: true,
                        detail: "ARC_DEV_DATA_DIR is not set: the click would open the person's browser",
                    });
                } else {
                    await step("outside-link", async (c) => {
                        const lineOf = (path) => `[open-external] not opened (off-screen run): ${ctx.outsideUrl}${path}`;
                        const isLogged = (path) => readFileSync(join(dir, "data", "waveapp.log"), "utf8").includes(lineOf(path));
                        const unasked = ctx.outside.hits.length;
                        await onPage("/popup");
                        await sleep(1500);
                        for (const path of ["/at-load", "/timer", "/own-click"]) {
                            c.is(`${path}: no tab without a click`, !isLogged(path), lineOf(path));
                        }
                        await clickInFrame(h, A, "#pop");
                        c.is("/in-click: a click opens one", await until(() => isLogged("/in-click")), lineOf("/in-click"));
                        c.eq("nothing was loaded from outside", ctx.outside.hits.length, unasked);

                        const before = (await onPage("/links")).address;
                        const href = await frameHref(h, A);
                        const outsideHits = ctx.outside.hits.length;
                        let s;
                        // #card sits in an element that stops the click, so it never gets back to the page's window
                        for (const path of ["/out", "/card"]) {
                            await clickInFrame(h, A, path === "/out" ? "#out" : "#card");
                            c.is(`${path}: the host was asked to open it in the browser`, await until(() => isLogged(path)), lineOf(path));
                            await sleep(1000);
                            s = await state(h, A);
                            c.eq(`${path}: the page stays where it was`, [s.address, await frameHref(h, A)], [before, href]);
                            c.eq(`${path}: nothing was loaded from outside`, ctx.outside.hits.length, outsideHits);
                        }
                        return s;
                    });
                }

                await step("redirect", async (c) => {
                    const before = (await onPage("/before-redirect")).address;
                    const href = await frameHref(h, A);
                    const path = new URL(href).pathname;
                    const outsideHits = ctx.outside.hits.length;
                    const redirects = hitsOf(current, "/redirect");
                    await clickInFrame(h, A, "#redir");
                    c.is("the link that redirects outside was followed", await until(() => hitsOf(current, "/redirect") === redirects + 1), current.hits);
                    await sleep(2500);
                    const s = await state(h, A);
                    c.eq("the address keeps the last localhost one", s.address, before);
                    c.eq("the outside address was not loaded", ctx.outside.hits.length, outsideHits);
                    const hits = hitsOf(current, path);
                    await click(h, `document.querySelector('[data-page-reload]')`);
                    c.is("Reload asks for the kept address", await until(() => hitsOf(current, path) === hits + 1), current.hits);
                    await stateWhen(h, A, up);
                    c.is("and the page is back", await until(async () => (await frameHref(h, A)) === href), await frameHref(h, A));
                    return s;
                });

                // the memory reading's pages, on 127.0.0.1, which `kept` then leaves out of sight: one minute for both
                const readings = {};
                let memoryError = null;
                let noPagePids = null;
                // the seconds the pages' renderers took to go, or that they did not
                let renderersGone = null;
                const reading = async (name) => {
                    try {
                        const { pids, sets } = await measure();
                        if (name === "noPage") noPagePids = pids;
                        // pagesMB: the renderers that were not there with no page, apart from the cockpit's own growth
                        const pages = [...sets].filter(([pid]) => noPagePids != null && !noPagePids.includes(pid));
                        readings[name] = {
                            renderers: pids.length,
                            privateMB: sets.size > 0 ? totalMB([...sets.values()]) : null,
                            pagesMB: noPagePids != null ? totalMB(pages.map(([, size]) => size)) : null,
                        };
                    } catch (e) {
                        memoryError ??= String(e?.message ?? e);
                    }
                };
                const keptUrl = `http://127.0.0.1:${ctx.a127.port}/kept`;
                const framed = (id) => h.ev(`!!document.querySelector('iframe[data-app-frame="page:${id}"]')`);
                try {
                    await closePages(h);
                    await reading("noPage");
                    await openPage(h, A, keptUrl);
                    await stateWhen(h, A, up);
                    await reading("onePage");
                    await openPage(h, B, `http://127.0.0.1:${ctx.b127.port}/`);
                    await stateWhen(h, B, up);
                    await reading("twoAgents");
                    await AC.focusAgent(h, A);
                } catch (e) {
                    memoryError ??= String(e?.message ?? e);
                }

                await step("kept", async (c) => {
                    let s = await stateWhen(h, A, up);
                    c.eq("the page is up", s.address, `127.0.0.1:${ctx.a127.port}/kept`);
                    const hits = hitsOf(ctx.a127, "/kept");
                    await h.goto("cockpit");
                    await sleep(3000);
                    await h.goto("agent");
                    s = await stateWhen(h, A, up);
                    c.eq("a few seconds on another surface load nothing again", [s.frameShown, hitsOf(ctx.a127, "/kept")], [true, hits]);
                    await h.goto("cockpit");
                    const left = Date.now();
                    c.is("after a while out of sight the frame is gone", await until(async () => !(await framed(A)), IDLE_MS));
                    const goneAfter = Math.round((Date.now() - left) / 1000);
                    c.is("not before a minute", goneAfter >= 55, goneAfter);
                    await until(async () => !(await framed(B)), IDLE_MS);
                    try {
                        const start = Date.now();
                        const gone = await until(async () => (await rendererPids()).length <= noPagePids?.length, 20_000);
                        renderersGone = gone ? Math.round((Date.now() - start) / 1000) : "not in 20s";
                    } catch (e) {
                        memoryError ??= String(e?.message ?? e);
                    }
                    await reading("afterAMinute");
                    await h.goto("agent");
                    s = await stateWhen(h, A, up);
                    c.eq(
                        "coming back loads the address it was on",
                        [s.address, s.overSlot, hitsOf(ctx.a127, "/kept")],
                        [`127.0.0.1:${ctx.a127.port}/kept`, true, hits + 1]
                    );
                    return { goneAfter };
                });

                await step("close", async (c) => {
                    const gone = async () => {
                        await sleep(150);
                        const s = await state(h, A);
                        return { ok: s.tab == null && !s.pane && !s.frame, s };
                    };
                    await openPage(h, A, keptUrl);
                    await stateWhen(h, A, up);
                    c.is("the x is clicked", await click(h, railButton("[data-rail-page-close]")));
                    const byX = await gone();
                    c.is("the x takes the tab and its frame away at once", byX.ok, byX.s);
                    await openPage(h, A, keptUrl);
                    await stateWhen(h, A, up);
                    c.is("a middle click on the tab", await click(h, railButton('[data-rail-tab="page"]'), { button: "middle" }));
                    const byMiddle = await gone();
                    c.is("takes them away too", byMiddle.ok, byMiddle.s);
                    return { byX: byX.s, byMiddle: byMiddle.s };
                });

                await step("memory", async (c) => {
                    c.is(
                        "the renderers' private working set could be read",
                        memoryError == null && Object.values(readings).every((r) => r.privateMB != null),
                        memoryError ?? readings
                    );
                    const got = { ...readings, renderersGone };
                    console.log(`${NAME} memory (renderers' private working set): ${JSON.stringify(got)}`);
                    return got;
                });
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
                await step("close the subagent's interior", () => setSubagent(h, null));
                await step("close the pages", () => closePages(h));
                await step("put openExternal back", () => h.ev(UNSPY));
                await step("end the servers", () => Promise.all(ctx.servers.map(stopServer)));
                if (ctx.rosterSet) await step("put the roster back", () => AC.restoreRoster(h));
                if (ctx.storage != null) {
                    // through the atoms first, or the running page writes its own values back over the stored ones
                    await step("restore the panel's keys", () =>
                        AC.agentPage(
                            h,
                            `const rail = await mod("app/view/agents/railstore.ts");
                            const panel = await mod("app/view/agents/agentrailstore.ts");
                            const atoms = {
                                "agent.rail.visible": rail.railWideVisibleAtom,
                                "agent.rail.narrowVisible": rail.railNarrowVisibleAtom,
                                "agent.rail.tab": panel.railTabDefaultAtom,
                                "agent.rail.pageWidth": panel.railPageWidthAtom,
                            };
                            for (const [k, v] of ${JSON.stringify(ctx.storage)}) {
                                if (v == null) localStorage.removeItem(k);
                                else globalStore.set(atoms[k], JSON.parse(v));
                            }
                            return true;`
                        )
                    );
                }
                await step("clear the viewport", () => h.cdp("Emulation.clearDeviceMetricsOverride"));
                await step("leave the agent", () => h.goto("cockpit"));
                await step("remove the temp dir", () => rmSync(ctx.base, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
            },
        },
    ];
}
