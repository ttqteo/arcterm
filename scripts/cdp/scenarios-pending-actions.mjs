// What the cockpit shows between a press and wavesrv's answer. Two scenarios, each holding the answer back in the page, as
// a loaded machine holds it:
//
//   initiative-press   the Brief's Pause, Archive, Undo and Pin move the row at the press, while the write and the
//                      briefing's reload are both still on their way; a refused write puts the row back
//   task-action-wait   Retry on a failed task reads "Retrying…" and its other buttons wait, wherever it was pressed: on the
//                      Cockpit's Needs you strip, the Brief's Waiting strip, the run's card (once it has no live lead to
//                      judge the failure) and the graph's card. A refusal frees them with its reason. No agent starts:
//                      the project's .arc/setup fails, so the engine fails the task before it would spawn a worker

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";

const q = JSON.stringify;
const PRESS_MS = 250;
const WRITE_MS = 1_200;
const RELOAD_MS = 2_500;

// every RpcApi command in `holds` (name -> { ms, refuse }) waits before it is sent, or is refused after the wait; the real
// command still runs, and `window.__heldAnswered[name]` says when its answer came. `restore` puts them all back.
const hold = (h, holds) =>
    AC.agentPage(
        h,
        `const { RpcApi } = await mod("app/store/wshclientapi.ts");
        window.__heldAnswered = {};
        for (const [name, o] of Object.entries(${q(holds)})) {
            delete RpcApi[name];
            const own = RpcApi[name];
            RpcApi[name] = async function (...a) {
                await new Promise((r) => setTimeout(r, o.ms));
                try {
                    if (o.refuse) throw new Error(o.refuse);
                    return await own.apply(RpcApi, a);
                } finally {
                    window.__heldAnswered[name] = performance.now();
                }
            };
        }
        return true;`
    );
const restore = (h, names) =>
    AC.agentPage(h, `const { RpcApi } = await mod("app/store/wshclientapi.ts"); for (const n of ${q(names)}) delete RpcApi[n]; return true;`);

const TITLE = "verify-initiative-press";
// a second pinned card, so the grid outlives the one that leaves and its way out is drawn
const COMPANION = "verify-initiative-companion";
const HELD = ["EffortMutateCommand", "EffortPinCommand", "JarvisStateCommand"];

export default function (kit) {
    const { polishWaitFor, polishNap, briefReload, briefViewport, briefSeedInitiative, briefDeleteEfforts } = kit;
    const { arrangeFixtureRun, teardownFixtureRun, fstGitInit } = kit;

    const recorder = (name, steps) => (step, ok, detail, list) =>
        steps.push({ step: `${name}: ${step}`, ok: ok === true, detail: q(detail), ...(list ? { checks: list } : {}) });

    const initiativePress = {
        name: "initiative-press",
        surface: "jarvis",
        async arrange(h) {
            const ctx = {};
            try {
                await briefDeleteEfforts(h, TITLE);
                await briefDeleteEfforts(h, COMPANION);
                const other = await briefSeedInitiative(h, COMPANION, ["One", "Two"], [{ op: "setChunkStatus", chunk: "One", status: "active" }]);
                await h.rpc("effortpin", { effortoid: other, pin: true });
                ctx.id = await briefSeedInitiative(h, TITLE, ["One", "Two"], [{ op: "setChunkStatus", chunk: "One", status: "active" }]);
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },
        async assert(h, ctx) {
            const steps = [];
            const rec = recorder("initiative-press", steps);
            if (ctx.arrangeError != null) {
                rec("arrange", false, ctx.arrangeError);
                return steps;
            }
            await briefViewport(h, 1600, 1000);
            await briefReload(h);
            const oref = "effort:" + ctx.id;
            // the initiative is a card, or a row of the list under them
            const ROW = `(document.querySelector('[data-jarvis-card="${oref}"]') ?? document.querySelector('[data-jarvis-initiative-row="${oref}"]'))`;
            rec("0. the initiative shows on the Brief", await polishWaitFor(h, `!!${ROW}`, 30_000), oref);

            // one item of the row's own right-click menu, then each frame until both answers are in: when the row first
            // reads `want`, and whether it ever went back
            const press = (item, want) =>
                AC.agentPage(
                    h,
                    `const row = () => ${ROW};
                    const el = row();
                    if (el == null) return { error: "no row" };
                    const r = el.getBoundingClientRect();
                    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 30, clientY: r.top + 10 }));
                    const find = () => [...document.querySelectorAll("[data-context-menu] [data-menu-item]")].find((m) => m.dataset.menuItem === ${q(item)});
                    for (let i = 0; i < 40 && !find(); i++) await nap(50);
                    const it = find();
                    if (it == null) return { error: "no menu item", items: [...document.querySelectorAll("[data-menu-item]")].map((m) => m.dataset.menuItem) };
                    const reads = () => { const e = row(); return ${want}; };
                    const before = reads();
                    const t0 = performance.now();
                    it.click();
                    return await watch(reads, t0, before);
                    async function watch(reads, t0, before) {
                        const out = { before, at: null, backAt: null, unmounted: null };
                        for (;;) {
                            await new Promise((res) => requestAnimationFrame(res));
                            const t = Math.round(performance.now() - t0);
                            const on = reads();
                            if (on && out.at == null) out.at = t;
                            if (out.unmounted == null && row() == null) out.unmounted = t;
                            if (!on && out.at != null && out.backAt == null) out.backAt = t;
                            if (t > ${WRITE_MS + RELOAD_MS + 1_500}) break;
                        }
                        const a = window.__heldAnswered;
                        const at = (n) => (a[n] == null ? null : Math.round(a[n] - t0));
                        out.written = at("EffortMutateCommand") ?? at("EffortPinCommand");
                        out.reloaded = at("JarvisStateCommand");
                        return out;
                    }`
                );
            const stored = async () => (await h.rpc("effortlist", { includearchived: true }))?.efforts?.find((e) => e.oref === oref);
            const judge = (c, r) => {
                c.eq("the menu had the item", r.error ?? null, null);
                c.eq("the row did not read so before the press", r.before, false);
                c.is(`the row changes within ${PRESS_MS} ms`, r.at != null && r.at <= PRESS_MS, r.at);
                c.is("before the write is answered", r.written != null && r.at < r.written, [r.at, r.written]);
                c.is("the briefing was read again after it", r.reloaded != null && r.reloaded > r.written, [r.written, r.reloaded]);
                c.eq("it never goes back", r.backAt, null);
            };
            const slow = { EffortMutateCommand: { ms: WRITE_MS }, EffortPinCommand: { ms: WRITE_MS }, JarvisStateCommand: { ms: RELOAD_MS } };
            // on its way out (the card's exit fades it) or gone
            const LEFT = `e == null || Number(getComputedStyle(e).opacity) < 0.99`;
            const PAUSED = `e != null && /paused/i.test(e.innerText)`;
            const PINNED = `e != null && e.querySelector('[aria-label^="Unpin"]') != null`;
            try {
                await hold(h, slow);
                const pin = await press("Pin to the top", PINNED);
                const c0 = checks();
                judge(c0, pin);
                c0.is("wavesrv holds the pin", ((await stored())?.pinnedts ?? 0) > 0, await stored());
                await h.shot("cdp-shots/initiative-press-pinned.png");
                rec("1. Pin shows at the press", c0.ok, pin, c0.list);

                await hold(h, slow);
                const pause = await press("Pause", PAUSED);
                const c1 = checks();
                judge(c1, pause);
                c1.eq("wavesrv holds it paused", (await stored())?.status, "paused");
                await h.shot("cdp-shots/initiative-press-paused.png");
                rec("2. Pause shows at the press", c1.ok, pause, c1.list);

                await hold(h, { ...slow, EffortMutateCommand: { ms: 600, refuse: "EC-VERIFY: refused by the scenario" } });
                const refused = await press("Archive", LEFT);
                const c2 = checks();
                c2.is("the row leaves at the press", refused.at != null && refused.at <= PRESS_MS + 300, refused.at);
                c2.is("and comes back once the write is refused", refused.backAt != null && refused.backAt >= refused.written - 20, [refused.backAt, refused.written]);
                c2.eq("wavesrv never archived it", (await stored())?.status, "paused");
                const said = await h.ev(`document.body.innerText.includes("EC-VERIFY: refused by the scenario")`);
                c2.is("the reason is said", said, said);
                await h.shot("cdp-shots/initiative-press-refused.png");
                rec("3. a refused Archive brings the row back and says why", c2.ok, refused, c2.list);

                await hold(h, slow);
                const archive = await press("Archive", LEFT);
                const c3 = checks();
                c3.is("the row leaves before the write is answered", archive.at != null && archive.at < archive.written, [archive.at, archive.written]);
                c3.eq("it never comes back", archive.backAt, null);
                c3.is("it fades out rather than vanishing in one frame", archive.unmounted != null && archive.unmounted - archive.at >= 60, [archive.at, archive.unmounted]);
                c3.eq("wavesrv holds it archived", (await stored())?.status, "archived");
                rec("4. Archive takes the row at the press", c3.ok, archive, c3.list);
            } catch (e) {
                rec("threw", false, String(e?.message ?? e));
            }
            return steps;
        },
        async teardown(h) {
            await restore(h, HELD);
            await briefDeleteEfforts(h, TITLE);
            await briefDeleteEfforts(h, COMPANION);
        },
    };

    const NAME = "task-action-wait";
    const LABEL = "a task whose Setup fails";
    const REFUSAL = "refused by the scenario";
    const ROW = `[...document.querySelectorAll("[data-cockpit-surface] [data-row-key]")].find((r) => r.textContent.includes(${q(LABEL)}))`;
    const STRIP = `document.querySelector('[data-strip-act="retry-dag"]')`;
    const WAITING = `document.querySelector('[data-jarvis-queue-act="retry-dag"]')`;
    const face = (b) => `(() => { const b = ${b}; return b == null ? null : [b.textContent.trim(), b.disabled]; })()`;
    const buttons = (root, attr) =>
        `[...(${root}?.querySelectorAll("[${attr}]") ?? [])].map((b) => [b.getAttribute("${attr}"), b.textContent.replace(/^\\d/, "").trim(), b.disabled])`;
    const taskActionWait = {
        name: NAME,
        surface: "cockpit",
        async arrange(h) {
            const ctx = { cwd: mkdtempSync(join(tmpdir(), "verify-task-wait-")) };
            try {
                fstGitInit(ctx.cwd);
                mkdirSync(join(ctx.cwd, ".arc"));
                writeFileSync(join(ctx.cwd, ".arc", "setup"), "exit 1\n");
                execFileSync("git", ["add", "."], { cwd: ctx.cwd, stdio: "pipe" });
                execFileSync("git", ["commit", "-qm", "a setup that fails"], { cwd: ctx.cwd, stdio: "pipe" });
                // landing in the checkout: the landing tree would run the failing Setup too, and refuse the plan
                await arrangeFixtureRun(h, ctx, NAME, "task-wait lead", undefined, { landing: "checkout" });
                await h.rpc("dagsubmit", {
                    channelid: ctx.channelId,
                    runid: ctx.runId,
                    title: `verify ${NAME}`,
                    parallelism: 1,
                    tasks: [{ id: "t-1", label: LABEL, description: "never dispatched", deps: [], gate: false, state: "" }],
                });
                for (let i = 0; i < 90 && ctx.state !== "failed"; i++) {
                    await polishNap(1_000);
                    const t = (await h.rpc("dagstatus", { channelid: ctx.channelId, runid: ctx.runId })).group?.tasks?.[0];
                    ctx.state = t?.state;
                    ctx.worker = t?.runid ?? "";
                }
                // the fixture roster is read once at boot
                await briefReload(h);
                await h.goto("cockpit");
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },
        async assert(h, ctx) {
            const steps = [];
            const rec = recorder(NAME, steps);
            const shown = ctx.arrangeError == null && (await polishWaitFor(h, `!!${ROW}`, 30_000));
            rec("0. the failed task is a row of the run's card, and no worker was started", shown && ctx.state === "failed" && ctx.worker === "", ctx);
            if (!shown) return steps;
            try {
                await polishWaitFor(h, `!!${STRIP}`, 20_000);
                const strip = [await h.ev(face(STRIP))];
                await hold(h, { DagActionCommand: { ms: 6_000, refuse: REFUSAL } });
                await h.ev(`${STRIP}.click()`);
                await polishNap(150);
                strip.push(await h.ev(face(STRIP)));
                await h.shot("cdp-shots/task-action-wait-strip.png");
                await h.goto("jarvis");
                await polishWaitFor(h, `!!${WAITING}`, 4_000);
                const brief = [await h.ev(face(WAITING))];
                await h.shot("cdp-shots/task-action-wait-brief.png");
                await polishWaitFor(h, `${WAITING}?.disabled === false`, 9_000);
                brief.push(await h.ev(face(WAITING)));
                const cs = checks();
                cs.eq("the strip's Retry, then pressed", strip, [["Retry", false], ["Retrying…", true]]);
                cs.eq("the Brief's Waiting strip meanwhile, then refused", brief, [["Retrying…", true], ["Retry", false]]);
                rec("1. Retry pressed on the Cockpit's strip says so there and on the Brief", cs.ok, { strip, brief }, cs.list);

                // a lead that cannot take wakes leaves the failure to the person, on the run's card
                await h.goto("cockpit");
                await polishWaitFor(h, `!!${ROW}`, 10_000);
                await polishNap(1_000);
                await h.rpc("eventpublish", {
                    event: "run:event",
                    scopes: [`run:${ctx.runId}`],
                    data: {
                        channelid: ctx.channelId,
                        runid: ctx.runId,
                        event: { id: `taskwait-${Date.now()}`, runid: ctx.runId, channelid: ctx.channelId, ts: Date.now(), kind: "lead-wake-failed", phaseidx: 0, detail: "{}" },
                    },
                });
                await polishNap(500);
                await h.ev(`${ROW}.click()`);
                await polishWaitFor(h, `${buttons(ROW, "data-row-action")}.length > 0`, 5_000);
                const idle = await h.ev(buttons(ROW, "data-row-action"));
                await hold(h, { DagActionCommand: { ms: 4_000, refuse: REFUSAL } });
                await h.ev(`${ROW}.querySelector('[data-row-action="retry"]').click()`);
                await polishNap(150);
                const busy = await h.ev(buttons(ROW, "data-row-action"));
                await h.shot("cdp-shots/task-action-wait-card.png");
                // the same task in the graph, while the card's press is still on its way
                await h.ev(`document.querySelector('[data-cockpit-surface] [aria-label="Open the DAG"]').click()`);
                const MODAL = `document.querySelector("[data-dag-modal-kind]")`;
                await polishWaitFor(h, `!!${MODAL}?.querySelector('[data-dag-node="t-1"]')`, 3_000);
                await h.ev(`${MODAL}?.querySelector('[data-dag-node="t-1"]')?.click()`);
                await polishWaitFor(h, `${MODAL}?.querySelectorAll("[data-dag-peek-action]").length > 0`, 2_000);
                const peek = await h.ev(buttons(MODAL, "data-dag-peek-action"));
                await h.shot("cdp-shots/task-action-wait-graph.png");
                await polishNap(4_500);
                const freed = await h.ev(buttons(MODAL, "data-dag-peek-action"));
                const c = checks();
                c.has("the row has Retry", q(idle), '"retry","Retry",false');
                c.has("pressed, it says so", q(busy), '"retry","Retrying…",true');
                c.is("and the row's others wait", busy.length > 1 && busy.every((b) => b[2]), busy);
                c.has("the graph's card says so too", q(peek), '"retry","Retrying…",true');
                c.is("with its others waiting", peek.length > 1 && peek.every((b) => b[2]), peek);
                c.is("the refusal frees them", freed.length > 1 && freed.every((b) => !b[2]), freed);
                c.has("with Retry back", q(freed), '"retry","Retry",false');
                rec("2. Retry says it is on its way, on the card and in the graph, until the engine answers", c.ok, { idle, busy, peek, freed }, c.list);

                // a press in the graph, refused: its reason is on the card there
                await hold(h, { DagActionCommand: { ms: 700, refuse: REFUSAL } });
                await h.ev(`${MODAL}.querySelector('[data-dag-peek-action="retry"]').click()`);
                const alerted = await polishWaitFor(h, `(${MODAL}?.querySelector('[role="alert"]')?.textContent ?? "").includes(${q(REFUSAL)})`, 4_000);
                await h.shot("cdp-shots/task-action-wait-refused.png");
                rec("3. a refusal in the graph says why", alerted, alerted);
            } catch (e) {
                rec("threw", false, String(e?.message ?? e));
            }
            return steps;
        },
        async teardown(h, ctx) {
            await teardownFixtureRun(h, ctx, NAME, { what: "restore the commands", fn: () => restore(h, ["DagActionCommand"]) });
        },
    };

    return [initiativePress, taskActionWait];
}
