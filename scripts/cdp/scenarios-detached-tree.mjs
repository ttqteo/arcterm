// detached-tree: what `wsh detach` started, as rows under the agent that ran it in the Agent tree
// (docs/superpowers/specs/2026-12-01-detached-in-tree-design.md; frontend/app/view/agents/agenttree.tsx BackgroundTaskRows,
// detachedstore.ts, treedetached.ts, backgroundtaskpeek.tsx). A fixture agent that is a real tab with a real terminal block,
// and a real process the scenario starts outside its own tree and reports through `recorddetached` as `wsh detach` does
// (the command only needs the block's id: wavesrv names the owner from the roster). The process writes a first line, waits
// for a stop file the scenario writes, then writes its last line and exits, so the stopped state comes when the scenario
// says and not on a timer. Steps: the running row; its peek, opened and closed by its row; the stopped row with the log's
// last line; dismiss, with the peek open, and a fresh list; a plain terminal's own row. Teardown stops what it started,
// dismisses what it recorded, and puts the roster, the tree's fold and the tabs back. kit is scenarios.mjs's RT_KIT.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const NAME = "detached-tree";
const PROJECT = "verify-detached-tree";
const AGENT_LABEL = "detached tree agent";
const CMD = "fixture-build --watch src";
const TERMINAL_CMD = "fixture-serve --port 4173";
const LOG_FIRST = "fixture-build: started, watching src";
const LOG_MID = "fixture-build: compiled 3 files";
const LOG_LAST = "fixture-build: stopped, 3 files written";
const WAIT_MS = 20_000;

const nap = (ms) => new Promise((r) => setTimeout(r, ms));

// the process: its lines go to the log, and it ends when the stop file exists (or after 90 s, so one the scenario lost
// track of does not outlive it)
const CODE = [
    `const fs = require("fs");`,
    `const stop = process.argv[1];`,
    `console.log(${JSON.stringify(LOG_FIRST)});`,
    `console.log(${JSON.stringify(LOG_MID)});`,
    `const t = setInterval(() => { if (fs.existsSync(stop)) { clearInterval(t); console.log(${JSON.stringify(LOG_LAST)}); process.exit(0); } }, 200);`,
    `setTimeout(() => process.exit(1), 90000);`,
].join(" ");

// Starts CODE with no parent left: this launcher spawns it detached, writes its pid and start time, and exits, so nothing
// of the scenario's holds a handle to it (on Windows a parent's open handle keeps an ended process in the process list,
// and wavesrv would never see it stop). stdio "ignore" on the launcher: a pipe the process inherited would hold the
// spawn open.
const LAUNCHER = [
    `const { spawn } = require("child_process"), fs = require("fs");`,
    `const [log, stop, out] = process.argv.slice(1);`,
    `const fd = fs.openSync(log, "a");`,
    `const c = spawn(process.execPath, ["-e", ${JSON.stringify(CODE)}, stop], { detached: true, stdio: ["ignore", fd, fd], windowsHide: true });`,
    `fs.writeFileSync(out, JSON.stringify({ pid: c.pid, startms: Date.now() }));`,
    `c.unref();`,
].join(" ");

function startProcess(dir, name) {
    const log = join(dir, `${name}.log`);
    const stop = join(dir, `${name}.stop`);
    const out = join(dir, `${name}.json`);
    const r = spawnSync(process.execPath, ["-e", LAUNCHER, log, stop, out], { stdio: "ignore", windowsHide: true, timeout: 15_000 });
    if (r.error != null) throw r.error;
    return { ...JSON.parse(readFileSync(out, "utf8")), log, stop };
}

const alive = (pid) => {
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return e?.code === "EPERM";
    }
};

async function waitGone(pid, ms) {
    for (let waited = 0; waited < ms; waited += 150) {
        if (!alive(pid)) return true;
        await nap(150);
    }
    return !alive(pid);
}

// runs IN THE PAGE (agentPage's library is in front of it): the tree's detached band under an agent or a terminal
const PAGE = `
    const text = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const peek = () => document.querySelector('[data-testid="background-task-peek"]');
    const tid = (el, id) => el?.querySelector('[data-testid="' + id + '"]') ?? null;
    const box = (id) => document.querySelector('[data-testid="detached-rows"][data-task-agent="' + id + '"]');
    const rows = (id) => [...(box(id)?.querySelectorAll('[data-testid="detached-row"]') ?? [])];
    const read = (id, anchorSel) => {
        const r = rows(id)[0] ?? null;
        const col = r?.querySelector(":scope > div.min-w-0");
        const anchor = document.querySelector(anchorSel);
        const dismiss = r?.querySelector('[data-testid="detached-row-dismiss"]') ?? null;
        return {
            count: rows(id).length,
            state: r?.getAttribute("data-detached-state") ?? null,
            key: r?.getAttribute("data-detached-key") ?? null,
            lines: col ? [...col.children].map((c) => text(c)) : [],
            label: text(tid(r, "detached-row-label")),
            sub: text(tid(r, "detached-row-sub")),
            last: tid(r, "detached-row-last") ? text(tid(r, "detached-row-last")) : null,
            title: r?.getAttribute("title") ?? null,
            mark: r?.querySelector("svg[aria-label]")?.getAttribute("aria-label") ?? null,
            role: r?.getAttribute("role") ?? null,
            expanded: r?.getAttribute("aria-expanded") ?? null,
            dismiss: dismiss ? { label: dismiss.getAttribute("aria-label"), tag: dismiss.tagName } : null,
            stop: r?.querySelector('[aria-label="Stop"], [aria-label="Confirm stop"]') != null,
            // under its row, outside it, and not among the agent's background tasks
            below: !!anchor && !!box(id) && !anchor.contains(box(id)) && !!(anchor.compareDocumentPosition(box(id)) & Node.DOCUMENT_POSITION_FOLLOWING),
            inTasks: r?.closest('[data-testid="background-task-rows"]') != null,
        };
    };
`;

export default function (kit) {
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService: kit.waveService });
    const { openRailTerminal } = kit;

    const page = (h, body) => AC.agentPage(h, `${PAGE} ${body}`);

    // reads the list again and waits for `cond` (an expression over `r`, the row's read) to hold; the poll is 15 s, so the
    // scenario asks for the reading itself
    const waitRow = (h, id, anchorSel, cond, ms = WAIT_MS) =>
        page(
            h,
            `const D = await mod("app/view/agents/detachedstore.ts");
            const ok = await until(async () => {
                await D.loadDetached();
                await nap(300);
                const r = read(${JSON.stringify(id)}, ${JSON.stringify(anchorSel)});
                return ${cond};
            }, ${ms});
            await nap(300);
            return { ok, r: read(${JSON.stringify(id)}, ${JSON.stringify(anchorSel)}) };`
        );

    const readRow = (h, id, anchorSel) => page(h, `return read(${JSON.stringify(id)}, ${JSON.stringify(anchorSel)});`);

    const readPeek = (h, ready = "true") =>
        page(
            h,
            `await until(() => { const p = peek(); return p != null && (${ready}); }, 10000);
            await nap(400);
            const p = peek();
            if (!p) return null;
            return {
                role: p.getAttribute("role"),
                label: p.getAttribute("aria-label"),
                detached: p.hasAttribute("data-peek-detached"),
                state: p.getAttribute("data-task-state"),
                stateText: text(tid(p, "background-task-peek-state")),
                title: text(tid(p, "background-task-peek-title")),
                command: tid(p, "background-task-peek-command") ? text(tid(p, "background-task-peek-command")) : null,
                output: text(tid(p, "background-task-peek-output")),
                footer: [...(tid(p, "background-task-peek-footer")?.children ?? [])].map((c) => text(c)),
                stop: tid(p, "background-task-peek-stop") != null,
                tabs: p.querySelector('[role="tablist"]') != null,
            };`
        );

    const clickRow = (h, id) => page(h, `rows(${JSON.stringify(id)})[0]?.click(); return true;`);
    const peekGone = (h) => page(h, `return await until(() => peek() == null, 4000);`);

    // the list as wavesrv holds it now, not as the page last read it
    async function serverHas(h, p) {
        const rtn = await h.rpc("listdetached", null);
        return (rtn?.launches ?? []).some((l) => l.pid === p.pid && l.startms === p.startms);
    }

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { procs: [] };
                // a throw past this point still returns ctx, so teardown undoes whatever was already set
                try {
                    ctx.dir = mkdtempSync(join(tmpdir(), "verify-detached-tree-"));
                    ctx.tab = await makeTab(h, ctx, { label: AGENT_LABEL, tabMeta: { "session:project": PROJECT } });
                    ctx.agent = ctx.tab.tabId;
                    // the tree drawn open, whatever this store last left it
                    ctx.folded = await AC.agentPage(
                        h,
                        `const B = await mod("app/view/boards/boardsplitstore.ts"); const was = globalStore.get(B.treeFoldedAtom); globalStore.set(B.treeFoldedAtom, false); return was;`
                    );
                    await AC.setRoster(h, [
                        {
                            id: ctx.agent,
                            name: AGENT_LABEL,
                            blockId: ctx.tab.blockId,
                            project: PROJECT,
                            task: "stand by",
                            state: "idle",
                            agent: "claude",
                            model: "opus",
                            idleSince: Date.now() - 60_000,
                        },
                    ]);
                    ctx.roster = true;
                    // the agent's process, started the way wsh detach starts one and reported as it reports it
                    const p = startProcess(ctx.dir, "agent");
                    ctx.procs.push(p);
                    ctx.agentProc = p;
                    await h.rpc("recorddetached", { pid: p.pid, startms: p.startms, blockid: ctx.tab.blockId, cmd: CMD, cwd: ctx.dir, log: p.log });
                    p.recorded = true;
                    await AC.focusAgent(h, ctx.agent);
                    ctx.inTree = await kit.polishWaitFor(h, `!!document.querySelector('[data-agent-row="${ctx.agent}"]')`, 20_000);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null || !ctx.inTree) {
                    rec("0. the fixture agent, its process and its row are in place", false, ctx.arrangeError ?? JSON.stringify({ inTree: ctx.inTree }));
                    return steps;
                }
                const A = ctx.agent;
                const ROW = `[data-agent-row="${A}"]`;
                const P = ctx.agentProc;
                const SUB_RUNNING = /^detached · running · (<1m|\d+[mh])$/;
                const SUB_STOPPED = /^detached · stopped · \d\d:\d\d:\d\d$/;
                // a thrown call (the page went away, a CDP timeout) must not discard the steps recorded so far
                try {
                    // 1. the running row: under the agent, the command, "detached · running · …", nothing else on it
                    const up = await waitRow(h, A, ROW, `r.count === 1`);
                    await h.shot("cdp-shots/detached-tree-1.png");
                    const r1 = up.r;
                    rec(
                        `1. Running: one row under the agent, after its own row and not among its background tasks, reads the command "${CMD}" over "detached · running · <1m", with no log line, no Dismiss and no Stop`,
                        up.ok &&
                            r1.count === 1 &&
                            r1.below &&
                            !r1.inTasks &&
                            r1.state === "running" &&
                            r1.label === CMD &&
                            SUB_RUNNING.test(r1.sub) &&
                            r1.lines.length === 2 &&
                            r1.last === null &&
                            r1.dismiss === null &&
                            r1.stop === false &&
                            r1.mark === "Detached command" &&
                            r1.role === "button" &&
                            r1.expanded === "false" &&
                            r1.title === CMD,
                        r1
                    );

                    // 2. the peek: a press opens it on the log, the same row pressed again closes it
                    await clickRow(h, A);
                    const open = await readPeek(h, `(tid(p, "background-task-peek-output")?.textContent ?? "").includes(${JSON.stringify(LOG_FIRST)})`);
                    const pressed = await readRow(h, A, ROW);
                    await h.shot("cdp-shots/detached-tree-2.png");
                    // the title pressed shows the whole command under the header, wrapped; pressed again it folds back
                    const full = await page(
                        h,
                        `const t = tid(peek(), "background-task-peek-title");
                        t?.click();
                        await until(() => tid(peek(), "background-task-peek-command") != null, 3000);
                        await nap(300);
                        const c = tid(peek(), "background-task-peek-command");
                        const shown = { tag: t?.tagName ?? null, expanded: t?.getAttribute("aria-expanded") ?? null, text: text(c), full: c?.hasAttribute("data-full") ?? false, wraps: c ? getComputedStyle(c).whiteSpace : null };
                        t?.click();
                        const folded = await until(() => tid(peek(), "background-task-peek-command") == null, 3000);
                        return { shown, folded, after: t?.getAttribute("aria-expanded") ?? null };`
                    );
                    await clickRow(h, A);
                    const closed = await peekGone(h);
                    const released = await readRow(h, A, ROW);
                    rec(
                        `2. Peek: pressing the row opens a dialog on the log, running, holding "${LOG_FIRST}" and "${LOG_MID}", titled with the command, with no tabs and no Stop, the row reads pressed; pressing it again closes the peek and the row reads not pressed`,
                        open != null &&
                            open.role === "dialog" &&
                            open.detached === true &&
                            open.state === "running" &&
                            open.stateText === "running" &&
                            open.title === CMD &&
                            open.output.includes(LOG_FIRST) &&
                            open.output.includes(LOG_MID) &&
                            !open.output.includes(LOG_LAST) &&
                            open.tabs === false &&
                            open.stop === false &&
                            open.command === null &&
                            pressed.expanded === "true" &&
                            closed &&
                            released.expanded === "false",
                        { open, pressed: pressed.expanded, closed, released: released.expanded }
                    );
                    rec(
                        `2b. Full command: pressing the peek's title shows "$ ${CMD}" whole under the header, wrapping, and the title reads expanded; pressing it again folds it back`,
                        full.shown.tag === "BUTTON" &&
                            full.shown.expanded === "true" &&
                            full.shown.full === true &&
                            full.shown.text === `$ ${CMD}` &&
                            full.shown.wraps === "pre-wrap" &&
                            full.folded === true &&
                            full.after === "false",
                        full
                    );

                    // 3. the process ends: the next reading marks it stopped, with the time and the log's last line
                    writeFileSync(P.stop, "");
                    const exited = await waitGone(P.pid, 15_000);
                    const down = await waitRow(h, A, ROW, `r.state === "stopped"`);
                    await h.shot("cdp-shots/detached-tree-3.png");
                    const r3 = down.r;
                    rec(
                        `3. Stopped: after the process exits and the list is read, the row reads "detached · stopped · hh:mm:ss" with "${LOG_LAST}" on its third line and a Dismiss button, still one row, still the command, no Stop`,
                        exited &&
                            down.ok &&
                            r3.count === 1 &&
                            r3.state === "stopped" &&
                            r3.label === CMD &&
                            SUB_STOPPED.test(r3.sub) &&
                            r3.lines.length === 3 &&
                            r3.lines[2] === LOG_LAST &&
                            r3.last === LOG_LAST &&
                            r3.dismiss?.label === "Dismiss" &&
                            r3.dismiss?.tag === "BUTTON" &&
                            r3.stop === false &&
                            r3.key === r1.key,
                        { exited, ...r3 }
                    );

                    // 4. dismiss: with the row's peek open the button closes both; wavesrv does not list it, and a new reading does not bring it back
                    await clickRow(h, A);
                    const stoppedPeek = await readPeek(h, `(tid(p, "background-task-peek-output")?.textContent ?? "").includes(${JSON.stringify(LOG_LAST)})`);
                    await h.shot("cdp-shots/detached-tree-4a.png");
                    await page(h, `rows(${JSON.stringify(A)})[0]?.querySelector('[data-testid="detached-row-dismiss"]')?.click(); return true;`);
                    const gone = await page(h, `return await until(() => box(${JSON.stringify(A)}) == null && peek() == null, 5000);`);
                    await h.shot("cdp-shots/detached-tree-4b.png");
                    // the server is asked, not the page: it must have written the dismissal
                    await nap(500);
                    const stillListed = await serverHas(h, P);
                    const again = await page(
                        h,
                        `const D = await mod("app/view/agents/detachedstore.ts");
                        await D.loadDetached();
                        await nap(500);
                        return rows(${JSON.stringify(A)}).length;`
                    );
                    rec(
                        `4. Dismiss: the stopped row's peek reads stopped and holds the log's last line; Dismiss removes the row and closes the peek, wavesrv no longer lists the launch, and a fresh reading leaves the row gone`,
                        stoppedPeek != null &&
                            stoppedPeek.state === "stopped" &&
                            stoppedPeek.stateText === "stopped" &&
                            stoppedPeek.output.includes(LOG_FIRST) &&
                            stoppedPeek.output.includes(LOG_LAST) &&
                            stoppedPeek.stop === false &&
                            gone &&
                            stillListed === false &&
                            again === 0,
                        { stoppedPeek, gone, stillListed, again }
                    );
                    P.dismissed = gone && stillListed === false;

                    // 5. a plain terminal's own command goes under that terminal's row, not an agent's
                    ctx.terminals = [];
                    await openRailTerminal(h, ctx, PROJECT);
                    const term = ctx.terminals[0];
                    ctx.tabIds.push(term.tabId);
                    const tp = startProcess(ctx.dir, "terminal");
                    ctx.procs.push(tp);
                    await h.rpc("recorddetached", { pid: tp.pid, startms: tp.startms, blockid: term.blockId, cmd: TERMINAL_CMD, cwd: ctx.dir, log: tp.log });
                    tp.recorded = true;
                    const TROW = `[data-tree-terminal-row="${term.tabId}"]`;
                    await kit.polishWaitFor(h, `!!document.querySelector(${JSON.stringify(TROW)})`, 20_000);
                    const t = await waitRow(h, term.tabId, TROW, `r.count === 1`);
                    await h.shot("cdp-shots/detached-tree-5.png");
                    const r5 = t.r;
                    const agentStill = await readRow(h, A, ROW);
                    rec(
                        `5. Terminal: a plain terminal that ran "${TERMINAL_CMD}" shows one running row under its own row, the same words as an agent's, and the agent's row, which ran nothing now, shows none`,
                        t.ok &&
                            r5.count === 1 &&
                            r5.below &&
                            r5.state === "running" &&
                            r5.label === TERMINAL_CMD &&
                            SUB_RUNNING.test(r5.sub) &&
                            agentStill.count === 0,
                        { terminal: r5, agentCount: agentStill.count }
                    );
                } catch (e) {
                    rec("the scenario stopped early: a page call failed", false, String(e?.message ?? e));
                }
                return steps;
            },
            async teardown(h, ctx) {
                const step = async (what, fn) => {
                    try {
                        await fn();
                    } catch (e) {
                        console.error(`detached-tree teardown: ${what} failed: ${e?.message ?? e}`);
                    }
                };
                // end what is still running, then let wavesrv see it stopped (a list marks it), then dismiss what the
                // scenario recorded: a dismiss of a running launch is refused
                for (const p of ctx.procs ?? []) {
                    await step(`stop pid ${p.pid}`, async () => {
                        writeFileSync(p.stop, "");
                        if (!(await waitGone(p.pid, 3000))) {
                            try {
                                process.kill(p.pid);
                            } catch {
                                // gone already
                            }
                            await waitGone(p.pid, 3000);
                        }
                    });
                }
                if ((ctx.procs ?? []).some((p) => p.recorded && !p.dismissed)) {
                    await step("list the launches, so the stops are seen", () => h.rpc("listdetached", null));
                    for (const p of ctx.procs) {
                        if (p.recorded && !p.dismissed) {
                            await step(`dismiss pid ${p.pid}`, () => h.rpc("dismissdetached", { pid: p.pid, startms: p.startms }));
                        }
                    }
                }
                if (ctx.roster) await step("restore the roster", () => AC.restoreRoster(h));
                if (ctx.folded === true) {
                    await step("fold the tree again", () =>
                        AC.agentPage(h, `const B = await mod("app/view/boards/boardsplitstore.ts"); globalStore.set(B.treeFoldedAtom, true); return true;`)
                    );
                }
                await step("close the tabs", () => closeTabs(h, ctx));
                if (ctx.dir != null) {
                    await step("remove the temp dir", () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
                }
            },
        },
    ];
}
