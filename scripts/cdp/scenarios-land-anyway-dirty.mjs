// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// land-anyway-dirty: Land anyway on a hold made by another agent's unsaved edits
// (docs/superpowers/specs/2026-12-18-force-land-dirty-hold-design.md, "Where the button shows" and "The confirm";
// docs/superpowers/plans/2026-12-18-force-land-dirty-hold.md, task 4).
//
// One channel with a temp project folder and one deferred run, written done with its land held on unsaved edits to a file the
// run changes: `{ state: "held", dirty: true, overlap: [src/app.ts], reason, fixture: true }`. Written as run-sheet-done's
// lineRun writes a land (scenarios.mjs): no dag and no agent, so nothing here runs. `fixture: true` is what keeps it as
// written. Without it the watchdog (retryHeldLands) takes the dirty hold up, and on a temp folder that is no git repo it
// rewrites the reason and clears the overlap (decision 10). The server turns the held land into a `run-land-held` item that
// carries the overlap, which the Brief's Waiting row and the Needs you strip read.
//   1. the run's sheet says Not merged back with the reason, and its land button reads Land anyway;
//   2. the sheet's next line says Land anyway lands it now and keeps those edits on top. A done run draws its evidence where
//      the Tasks section would draw that line, so a held land's is drawn in the dock, under the reason it explains;
//   3. Land anyway opens a confirm that names src/app.ts and says the edits are put back on top of the merged files;
//   4. Cancel closes the confirm, and the run's land is still held with its overlap (nothing was sent);
//   5. the Brief's Waiting row for the run offers Land anyway;
//   6. the Needs you strip's row for the run offers Land anyway. The strip is the Cockpit surface's (agents/needsyoustrip.tsx).
// The press itself (the land with its carry) is not pressed here: the temp folder is no git repo, so it would only hold. The
// unit tests cover what the press sends (landrun.test.ts, attentionrun.test.ts, petactrun.test.ts), the engine's tests what it
// does with it. The pet's peek and the Sidecar draw the same act from their model tests (petacts.test.ts); no scenario draws them.
// kit is scenarios.mjs's helpers: { lookEval, lookOpen, lookWriteRun, reloadApp, polishWaitFor, waveService }.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const NAME = "land-anyway-dirty";
const FILE = "src/app.ts";
const REASON = `the checkout has unstaged edits to files the run changes: ${FILE}`;
const GOAL = "Land the settings change that the other agent is still editing";
// sheetStatus's next line on a hold with an overlap (runsheetmodel.ts)
const NEXT = "Land anyway lands it now and keeps those edits on top; it also lands by itself once they are committed";
// confirmForceLand's text on an overlap hold (landrun.ts), up to where the run's name ends
const CONFIRM_FILES = `The unsaved edits to ${FILE} are kept and put back on top of the merged files.`;

const shot = (n, what) => `cdp-shots/${NAME}-${n}-${what}.png`;

export default function (kit) {
    const { lookEval, lookOpen, lookWriteRun, reloadApp, polishWaitFor, waveService } = kit;

    // the stored land, read back through the object service
    const readLand = async (h, ctx) => (await waveService(h, "object", "GetObject", [`run:${ctx.runId}`]))?.land ?? null;

    const closeSheet = (h) =>
        h.ev(`(() => {
            const s = document.querySelector('[data-jarvis-brief-sheet]');
            const b = s && [...s.querySelectorAll('button')].find((b) => /^Close/.test(b.getAttribute('aria-label') ?? ''));
            b?.click();
            return !!b;
        })()`);

    const scenario = {
        name: NAME,
        surface: "jarvis",
        async arrange(h) {
            const ctx = { cwd: mkdtempSync(join(tmpdir(), "verify-land-anyway-dirty-")) };
            try {
                const wslist = await h.rpc("workspacelist", null);
                const ch = await h.rpc("createchannel", { name: "verify-land-anyway-dirty", projectpath: ctx.cwd });
                ctx.channelId = ch.oid;
                const created = await h.rpc("createrun", {
                    channelid: ctx.channelId,
                    workspaceid: wslist[0].workspacedata.oid,
                    goal: GOAL,
                    runtime: "claude",
                    mode: "orchestrator",
                    deferstart: true,
                });
                ctx.runId = created.run.id;
                const now = Date.now();
                ctx.land = { state: "held", dirty: true, overlap: [FILE], reason: REASON, fixture: true };
                await lookWriteRun(h, ctx, {
                    status: "done",
                    report: "",
                    completedts: now,
                    evidence: {
                        capturedts: now,
                        hash: "",
                        summary: "Changed the settings loader.",
                        files: [],
                        addtotal: 0,
                        deltotal: 0,
                        verifs: [],
                        artifacts: [],
                        runtimems: 1000,
                        durationms: 2000,
                    },
                    land: ctx.land,
                });
                // UpdateObject published nothing: the page reads the run from the server on its next boot
                await reloadApp(h);
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },
        async assert(h, ctx) {
            if (ctx.arrangeError != null) return [{ step: "0. arrange", ok: false, detail: ctx.arrangeError }];
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok, detail });

            // open the run's sheet by its address, as the Brief's Open does
            await lookOpen(h, "jarvis");
            const opened = await lookEval(h, `
                await until(() => typeof window.__openAddress === "function", 5000);
                await window.__openAddress(${JSON.stringify(`run:${ctx.runId}`)});
                return until(() => document.querySelector("[data-jarvis-brief-sheet]") != null, 8000);
            `);

            // 1. the sheet says Not merged back with the reason, and the land button reads Land anyway
            const sheet = await lookEval(h, `
                const root = () => document.querySelector("[data-run-sheet]");
                await until(() => root()?.querySelector("[data-run-sheet-land-again]") != null, 10000);
                const btn = root()?.querySelector("[data-run-sheet-land-again]");
                return {
                    held: flat(root()?.querySelector("[data-run-sheet-land-held]")),
                    button: flat(btn),
                    forced: btn?.hasAttribute("data-run-sheet-land-force") ?? false,
                };
            `);
            await h.shot(shot(1, "sheet"));
            rec(
                "1. the held run's sheet says Not merged back with the reason, and its land button reads Land anyway",
                opened === true &&
                    sheet.held.startsWith("Not merged back:") &&
                    sheet.held.includes(REASON) &&
                    sheet.button === "Land anyway" &&
                    sheet.forced === true,
                JSON.stringify({ opened, ...sheet })
            );

            // 2. the dock's next line
            const next = await lookEval(h, `
                const el = document.querySelector("[data-run-sheet] [data-run-sheet-land-next]");
                return { text: flat(el) };
            `);
            await h.shot(shot(2, "next"));
            rec(
                "2. the sheet's next line says Land anyway lands it now and keeps those edits on top",
                next.text === `next: ${NEXT}`,
                JSON.stringify(next)
            );

            // 3. Land anyway asks first, naming the file
            await h.ev(`document.querySelector("[data-run-sheet] [data-run-sheet-land-again]")?.click()`);
            const confirm = await lookEval(h, `
                await until(() => /put back on top/.test(flat(dialog())), 5000);
                const d = dialog();
                // each button's text ends in its key hint (Esc, Enter), so it is matched by its start
                return { text: flat(d), confirm: !!button(d, /^Land anyway/), cancel: !!button(d, /^Cancel/) };
            `);
            await h.shot(shot(3, "confirm"));
            rec(
                "3. Land anyway opens a confirm that names src/app.ts and says the edits are put back on top of the merged files",
                confirm.text.includes(CONFIRM_FILES) &&
                    confirm.text.includes("An edit that clashes stops the land.") &&
                    confirm.confirm &&
                    confirm.cancel,
                JSON.stringify(confirm)
            );

            // 4. Cancel closes it and sends nothing
            await h.ev(`(() => {
                const dialogs = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')];
                const d = dialogs.pop();
                [...(d?.querySelectorAll("button") ?? [])].find((b) => /^Cancel/.test((b.textContent ?? "").trim()))?.click();
            })()`);
            const closed = await polishWaitFor(
                h,
                `!/put back on top/.test(document.body.textContent ?? "")`,
                5000
            );
            const land = await readLand(h, ctx);
            await h.shot(shot(4, "cancelled"));
            rec(
                "4. Cancel closes the confirm, and the run's land is still held with its overlap",
                closed &&
                    land?.state === "held" &&
                    JSON.stringify(land?.overlap) === JSON.stringify([FILE]) &&
                    land?.reason === REASON,
                JSON.stringify({ closed, land })
            );

            // 5. the Brief's Waiting row. The sheet covers the Brief: it is closed first. The row is the strip's first line or one
            // of the rows Show all opens; it is found by the reason its text carries. The item can trail the write by a poll.
            await closeSheet(h);
            await polishWaitFor(h, `document.querySelector('[data-jarvis-brief-sheet]') == null`, 5000);
            const waiting = await lookEval(h, `
                const find = () => {
                    const strip = document.querySelector("[data-jarvis-waiting-strip]");
                    if (strip == null) return null;
                    const parts = [
                        strip.querySelector("[data-jarvis-waiting-head]"),
                        ...strip.querySelectorAll('[data-jarvis-brief-row="queue"]'),
                    ].filter(Boolean);
                    return parts.find((p) => (p.textContent ?? "").includes(${JSON.stringify(REASON)})) ?? null;
                };
                await until(() => {
                    if (find() != null) return true;
                    document.querySelector('[data-jarvis-strip-show-all="shut"]')?.click();
                    return false;
                }, 45000);
                const row = find();
                return {
                    found: row != null,
                    acts: [...(row?.querySelectorAll("[data-jarvis-queue-act]") ?? [])].map((b) => b.dataset.jarvisQueueAct + ":" + flat(b)),
                };
            `);
            await h.shot(shot(5, "brief"));
            rec(
                "5. the Brief's Waiting row for the run offers Land anyway",
                waiting.found && waiting.acts.includes("force-land:Land anyway") && !waiting.acts.some((a) => a.startsWith("land-run")),
                JSON.stringify(waiting)
            );

            // 6. the Needs you strip, on the Cockpit surface. Three runs of one kind fold into a group, which is opened to reach its row.
            await h.goto("cockpit");
            const key = `run-land-held:${ctx.runId}`;
            const strip = await lookEval(h, `
                const row = () => document.querySelector('[data-cockpit-needs-you] [data-needs-you-row=${JSON.stringify(key)}]');
                await until(() => {
                    if (row() != null) return true;
                    const group = document.querySelector('[data-cockpit-needs-you] [data-needs-you-group="Run to land"] button[aria-expanded="false"]');
                    group?.click();
                    return false;
                }, 45000);
                const r = row();
                const act = r?.querySelector("[data-needs-you-act]");
                return { found: r != null, act: act?.dataset.needsYouAct ?? null, label: flat(act) };
            `);
            await h.shot(shot(6, "strip"));
            rec(
                "6. the Needs you strip's row for the run, on the Agent surface, offers Land anyway",
                strip.found && strip.act === "force-land" && strip.label === "Land anyway",
                JSON.stringify(strip)
            );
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
            if (ctx.channelId) await step("delete the channel", () => h.rpc("deletechannel", { channelid: ctx.channelId }));
            // a modal or the sheet left open by a failed step goes with the page
            await step("reload", () => reloadApp(h));
            await step("remove the temp dir", () =>
                rmSync(ctx.cwd, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 })
            );
        },
    };
    return [scenario];
}
