// conductor-band: the row's word and the band an initiative with a conductor shows when it is opened, and the controls
// the band carries (docs/superpowers/specs/2026-12-05-kael-sync-conductor-brakes-design.md, "Where it shows"). kit is
// scenarios.mjs's JARVIS_KIT.
//
// Three initiatives of its own, made through effortcreate and deleted in teardown, each given a conductor record by the
// dev app's fixture door (effortconductorseed) and none given a real conductor: no agent is launched (AGENTS.md: a real
// agent costs tokens). The record's `tab` is a real, empty tab that a fixture roster row (agent-page-fixtures.mjs) puts on
// the Agent roster with an activity line, so the band's "doing" and Go to conductor read a row and the landing is the
// router's own. The driving initiative's one chunk note is written from that tab's block, which the server attributes to
// the tab's session: the note the row shows. The acts are real: Pause and the refused Resume change (or leave) the server's
// record, which the steps read back with effortget.
//   1. a driving initiative's row in the Brief shows the conductor mark, "auto" and the conductor's note;
//   2. its opened initiative shows the band: doing, "Lands on main", the threshold with the check-in's count (a skipped
//      chunk is not in it), Go to conductor and Pause;
//   3. Pause sets pausedts on the server, the band's control becomes Resume and the row's word "paused";
//   4. the record is re-seeded as finished behind the band's back, and pressing Resume shows the EC-CONDUCTOR-ACT refusal
//      inline and leaves the server's record as it was;
//   5. a check-in record's row says "check-in" and its band shows Keep going and Stop; Stop shows the confirm naming the
//      initiative, and cancelling leaves checkin true on the server;
//   6. a finished record's band shows the report folded to its first lines and Acknowledge; the toggle unfolds the whole
//      report;
//   7. Go to conductor switches to the Agent surface with the fixture tab focused.

import * as AC from "./agent-page-fixtures.mjs";
import { waitFor } from "./attach.mjs";

const PROJECT = "verify-conductor-band";
const PREFIX = "verify-conductor-band";
const TITLES = {
    driving: `${PREFIX} driving`,
    checkin: `${PREFIX} check-in`,
    finished: `${PREFIX} finished`,
};
const TAB_NAME = `${PREFIX} conductor tab`;
const ACTIVITY = "Writing the band's tests";
const CONDUCTOR_NOTE = "Wrote the band's model; the view is next";
const REPORT_LINES = [
    "Everything the initiative planned has shipped.",
    "Chunk one: the model landed with its tests.",
    "Chunk two: the view landed and was checked in the app.",
    "Chunk three: the docs say what the band shows.",
    "Nothing was cut.",
    "Two things were learned along the way.",
    "The first is that a skipped chunk is not in the check-in's count.",
    "Last line of the report: nothing is left open.",
];
const REPORT = REPORT_LINES.join("\n");

const q = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = (h, expr, ms = 10_000) => waitFor((e) => h.ev(e), expr, ms);

const SHEET = '[data-jarvis-brief-sheet="effort"]';
const BAND = `${SHEET} [data-conductor-band]`;
// a card or a list row, whichever the Brief draws the initiative as
const rowSel = (oid) =>
    `document.querySelector(${q(`[data-jarvis-card="effort:${oid}"], [data-jarvis-initiative-row="effort:${oid}"]`)})`;
// every modal dialog in the document: the sheet is one, and a confirm opens over it
const DIALOGS = `document.querySelectorAll('[role="dialog"][aria-modal="true"]')`;
// The Stop confirm of an initiative, found by its own words: the dialog whose text holds the message stopConfirm gives
// (frontend/app/view/jarvis/conductorband.ts: `Stop <title>? The conductor starts nothing new, ...`). The title alone
// is not enough, since the sheet's header shows it too, and the topmost dialog is the sheet once the confirm closes.
const confirmDialog = (title) =>
    `[...${DIALOGS}].find((d) => (d.textContent ?? "").replace(/\\s+/g, " ").includes(${q(`Stop ${title}? The conductor starts nothing new`)}))`;

// a real click at the middle-left of the element `expr` evaluates to; false when none is drawn
async function mouse(h, expr) {
    const at = await h.ev(`(() => {
        const el = ${expr};
        if (!el) return null;
        el.scrollIntoView({ block: "center", behavior: "instant" });
        const b = el.getBoundingClientRect();
        return { x: Math.round(b.x + Math.min(40, b.width / 2)), y: Math.round(b.y + b.height / 2) };
    })()`);
    if (at == null) return false;
    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    for (const type of ["mousePressed", "mouseReleased"]) {
        await h.cdp("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
    }
    return true;
}

// what the band draws, read in one pass
const readBand = (h) =>
    h.ev(`(() => {
        const band = document.querySelector(${q(BAND)});
        if (!band) return null;
        const t = (el) => (el?.innerText ?? "").replace(/\\s+/g, " ").trim();
        return {
            phase: band.getAttribute("data-conductor-band"),
            word: t(band.querySelector("[data-conductor-word]")),
            doing: t(band.querySelector("[data-conductor-doing]")),
            lands: t(band.querySelector("[data-conductor-lands]")),
            threshold: t(band.querySelector("[data-conductor-threshold]")),
            goto: band.querySelector("[data-conductor-goto]") != null,
            controls: [...band.querySelectorAll("[data-conductor-control]")].map((b) => b.getAttribute("data-conductor-control")),
            refusal: t(band.querySelector("[data-conductor-refusal]")),
            // the first lines are always drawn; the rest is drawn (and animates in) only while the report is open
            reportHead: band.querySelector("[data-conductor-report-head]")?.textContent ?? null,
            reportRest: band.querySelector("[data-conductor-report-rest]")?.textContent ?? null,
            toggle: band.querySelector("[data-conductor-report-toggle]")?.getAttribute("data-conductor-report-toggle") ?? null,
        };
    })()`);

// what the Brief's row (or card) says of an initiative
const readRow = (h, oid) =>
    h.ev(`(() => {
        const el = ${rowSel(oid)};
        if (!el) return null;
        const t = (e) => (e?.innerText ?? "").replace(/\\s+/g, " ").trim();
        return {
            mark: t(el.querySelector("[data-conductor-mark]")),
            word: t(el.querySelector("[data-jarvis-conductor-word], [data-jarvis-card-status]")),
            note: t(el.querySelector("[data-jarvis-conductor-note]")),
        };
    })()`);

// the surface the cockpit shows and the agent it focuses, from the app's one AgentsViewModel
const readLanding = (h) =>
    AC.agentPage(
        h,
        `const m = agentsModel();
        return { surface: globalStore.get(m.surfaceAtom), focus: globalStore.get(m.focusIdAtom) };`
    );

// the conductor record the server holds for an initiative
const serverRecord = async (h, oid) => (await h.rpc("effortget", { effortoid: oid }))?.effort?.conductor ?? null;

const conductorBand = (kit) => {
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService: kit.waveService });
    const rosterRow = (ctx) => ({
        project: PROJECT,
        task: "",
        agent: "claude",
        model: "opus",
        state: "working",
        activity: ACTIVITY,
        stateSince: Date.now() - 60_000,
        id: ctx.tab.tabId,
        name: TAB_NAME,
        blockId: ctx.tab.blockId,
        effortId: ctx.oids.driving,
    });
    const handedOff = (ctx) => ({
        tab: ctx.tab.tabId,
        harness: "claude",
        landing: "main",
        baseline: 2,
        handoffts: Date.now() - 3_600_000,
        planned: ["Chunk one", "Chunk two"],
    });
    const seed = (h, oid, conductor) => h.rpc("effortconductorseed", { effortoid: oid, ...(conductor ? { conductor } : {}) });

    // a reload clears the page's roster fixture and initiative cache; this puts back what a step needs
    async function prepare(h, ctx) {
        await kit.briefReload(h);
        await AC.setRoster(h, [rosterRow(ctx)]);
    }

    // the row the Brief draws, its list's "+N more" opened when the row sits behind it
    async function findRow(h, oid) {
        for (let attempt = 0; attempt < 2; attempt++) {
            if (await until(h, `!!${rowSel(oid)}`, attempt === 0 ? 8_000 : 4_000)) return true;
            await h.ev(`document.querySelector('[data-jarvis-initiatives-more="more"]')?.click()`);
        }
        return false;
    }

    // What the document holds of the initiative's sheet. A sheet that is still leaving (the previous step's) is one more
    // `[data-jarvis-brief-sheet]`, so the sheet counts as the initiative's only once it is the only one, its header holds
    // the initiative's title and it draws a chunk row and a band.
    const sheetRead = (title) => `(() => {
        const sheets = document.querySelectorAll(${q(SHEET)});
        const s = sheets.length === 1 ? sheets[0] : null;
        return {
            sheets: sheets.length,
            title: (s?.querySelector("[data-jarvis-initiative-sheet-title]")?.textContent ?? "").trim(),
            chunk: s?.querySelector("[data-jarvis-tracker-chunk]") != null,
            phase: s?.querySelector("[data-conductor-band]")?.getAttribute("data-conductor-band") ?? null,
            want: ${q(title)},
        };
    })()`;

    // the initiative `title` (key `oid`) opened in the sheet, its plan and its band drawn, and the band in `phase` when one
    // is given. Null once it is; else what the document held instead, for the step's detail.
    async function openSheet(h, oid, title, phase) {
        await h.goto("jarvis");
        await until(h, `typeof window.__openAddress === "function"`, 5_000);
        await h.ev(`window.__openAddress(${q("effort:" + oid)})`);
        const ready = `(() => {
            const r = ${sheetRead(title)};
            return r.sheets === 1 && r.title === r.want && r.chunk && r.phase !== null && (${q(phase ?? "")} === "" || r.phase === ${q(phase ?? "")});
        })()`;
        if (await until(h, ready)) return null;
        const held = await h.ev(sheetRead(title)).catch((e) => `unread: ${String(e?.message ?? e)}`);
        return `the sheet of "${title}" did not draw its plan and band${phase ? ` in phase ${phase}` : ""} (the page holds ${JSON.stringify(held)})`;
    }

    async function closeSheet(h) {
        await h.ev(`(() => {
            const s = document.querySelector('[data-jarvis-brief-sheet]');
            const b = s && [...s.querySelectorAll('button')].find((b) => /^Close/.test(b.getAttribute('aria-label') ?? ''));
            b?.click();
            return !!b;
        })()`);
        return until(h, `!document.querySelector('[data-jarvis-brief-sheet]')`, 5_000);
    }

    return {
        name: "conductor-band",
        surface: "jarvis",

        async arrange(h) {
            const ctx = { oids: {} };
            await h.goto("jarvis");
            try {
                // a run that stopped half way left these behind
                const left = (await h.rpc("effortlist", {}))?.efforts ?? [];
                for (const e of left.filter((x) => String(x.title).startsWith(PREFIX))) {
                    const oid = e.oref.replace(/^effort:/, "");
                    await seed(h, oid).catch(() => {});
                    await h.rpc("effortdelete", { effortoid: oid }).catch(() => {});
                }
                const make = async (key, labels) => {
                    const made = await h.rpc("effortcreate", {
                        title: TITLES[key],
                        project: PROJECT,
                        chunks: labels.map((label) => ({ label })),
                    });
                    ctx.oids[key] = made.effortoid;
                };
                // the driving one holds a skipped chunk: the effort summary's total counts it, the check-in's count does not
                await make("driving", ["Chunk one", "Chunk two", "Chunk three", "Skipped chunk"]);
                await make("checkin", ["Chunk one", "Chunk two", "Chunk three", "Chunk four"]);
                await make("finished", ["Chunk one", "Chunk two", "Chunk three"]);
                await h.rpc("effortmutate", {
                    effortoid: ctx.oids.driving,
                    ops: [{ op: "setChunkStatus", chunk: "Skipped chunk", status: "skipped", note: "not needed" }],
                    author: "you",
                });
                // a real tab, with nothing running in it: the records name it as their conductor's
                ctx.tab = await makeTab(h, ctx, { label: PROJECT });
                // the conductor's own note: written from the tab's block, so the server names the tab's session as its author
                await h.rpc("effortmutate", {
                    effortoid: ctx.oids.driving,
                    ops: [{ op: "appendNote", chunk: "Chunk one", note: CONDUCTOR_NOTE }],
                    sourceblock: `block:${ctx.tab.blockId}`,
                });
                // the records go in last: a conductor's record makes the server owe it lines for what the person edits
                await seed(h, ctx.oids.driving, handedOff(ctx));
                await seed(h, ctx.oids.checkin, { ...handedOff(ctx), checkin: true });
                await seed(h, ctx.oids.finished, { ...handedOff(ctx), finished: true, report: REPORT });
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },

        async assert(h, ctx) {
            if (ctx.arrangeError != null) {
                return [{ step: "0. three initiatives with conductors and a tab were made", ok: false, detail: ctx.arrangeError }];
            }
            const steps = [];
            const step = async (name, run) => {
                try {
                    const r = await run();
                    steps.push({ step: name, ok: r.ok === true, detail: r.detail });
                } catch (e) {
                    steps.push({ step: name, ok: false, detail: `the step threw: ${String(e?.message ?? e)}` });
                }
            };
            await prepare(h, ctx);

            await step("1. a driving initiative's row in the Brief shows the conductor mark, auto and the conductor's note", async () => {
                if (!(await findRow(h, ctx.oids.driving))) return { ok: false, detail: "the Brief drew no row for the initiative" };
                await sleep(300);
                await h.shot("cdp-shots/conductor-band-row.png");
                const r = await readRow(h, ctx.oids.driving);
                const problems = [];
                if (r?.mark !== "Conductor") problems.push(`the mark reads "${r?.mark}"`);
                if (r?.word !== "auto") problems.push(`the word reads "${r?.word}"`);
                if (!(r?.note ?? "").includes(CONDUCTOR_NOTE)) problems.push(`the note reads "${r?.note}"`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `row ${JSON.stringify(r)}` };
            });

            await step("2. its opened initiative shows the band: doing, Lands on main, the threshold, Go to conductor and Pause", async () => {
                const notOpen = await openSheet(h, ctx.oids.driving, TITLES.driving, "driving");
                if (notOpen != null) return { ok: false, detail: notOpen };
                await sleep(300);
                await h.shot("cdp-shots/conductor-band-driving.png");
                const b = await readBand(h);
                const problems = [];
                if (b?.word !== "auto") problems.push(`word "${b?.word}"`);
                if (b?.doing !== ACTIVITY) problems.push(`doing "${b?.doing}", want the roster row's "${ACTIVITY}"`);
                if (b?.lands !== "Lands on main") problems.push(`lands "${b?.lands}"`);
                // baseline 2 doubles to 4; three chunks count, the skipped one does not
                if (b?.threshold !== "Check-in at 4 chunks (now 3)") problems.push(`threshold "${b?.threshold}"`);
                if (!b?.goto) problems.push("no Go to conductor");
                if (JSON.stringify(b?.controls) !== JSON.stringify(["pause"])) problems.push(`controls ${JSON.stringify(b?.controls)}, want only pause`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `band ${JSON.stringify(b)}` };
            });

            await step("3. Pause sets pausedts on the server, the band's control becomes Resume and the row's word paused", async () => {
                if (!(await mouse(h, `document.querySelector(${q(`${BAND} [data-conductor-control="pause"]`)})`))) {
                    return { ok: false, detail: "no Pause to press" };
                }
                const paused = await waitFor(
                    async () => ((await serverRecord(h, ctx.oids.driving))?.pausedts ?? 0) > 0,
                    "true",
                    5_000
                ).catch(() => false);
                // the band reads the record again after the act
                const resumed = await until(h, `document.querySelector(${q(`${BAND} [data-conductor-control]`)})?.getAttribute("data-conductor-control") === "resume"`, 8_000);
                await h.shot("cdp-shots/conductor-band-paused.png");
                const b = await readBand(h);
                // the row sits behind the sheet: the word is read with the sheet closed
                const closed = await closeSheet(h);
                await findRow(h, ctx.oids.driving);
                const wordShown = await until(h, `(${rowSel(ctx.oids.driving)}?.innerText ?? "").includes("paused")`, 8_000);
                const r = await readRow(h, ctx.oids.driving);
                const record = await serverRecord(h, ctx.oids.driving);
                const problems = [];
                if (!closed) problems.push("the sheet did not close, so the row's word was read behind it");
                if (!((record?.pausedts ?? 0) > 0)) problems.push(`the server's record has pausedts ${record?.pausedts}`);
                if (!paused) problems.push("pausedts was not set within 5s");
                if (!resumed || JSON.stringify(b?.controls) !== JSON.stringify(["resume"])) {
                    problems.push(`the band's controls are ${JSON.stringify(b?.controls)}, want only resume`);
                }
                if (!wordShown || r?.word !== "paused") problems.push(`the row's word reads "${r?.word}"`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `pausedts ${record.pausedts}, band ${b.controls}, row "${r.word}"` };
            });

            await step("4. a record re-seeded as finished behind the band's back: Resume shows the EC-CONDUCTOR-ACT refusal and changes nothing", async () => {
                const notOpen = await openSheet(h, ctx.oids.driving, TITLES.driving, "paused");
                if (notOpen != null) return { ok: false, detail: notOpen };
                const before = await readBand(h);
                if (JSON.stringify(before?.controls) !== JSON.stringify(["resume"])) {
                    return { ok: false, detail: `the band shows ${JSON.stringify(before?.controls)} before the re-seed, want resume` };
                }
                // finished and not paused: the record the person's Resume can no longer act on
                await seed(h, ctx.oids.driving, { ...handedOff(ctx), finished: true, report: REPORT });
                const held = JSON.stringify(await serverRecord(h, ctx.oids.driving));
                if (!(await mouse(h, `document.querySelector(${q(`${BAND} [data-conductor-control="resume"]`)})`))) {
                    return { ok: false, detail: "the band no longer offered Resume to press: it read the record again before the press" };
                }
                const shown = await until(h, `(document.querySelector(${q(`${BAND} [data-conductor-refusal]`)})?.innerText ?? "").includes("EC-CONDUCTOR-ACT")`, 8_000);
                await h.shot("cdp-shots/conductor-band-refusal.png");
                const b = await readBand(h);
                const after = JSON.stringify(await serverRecord(h, ctx.oids.driving));
                const problems = [];
                if (!shown) problems.push(`the band shows no EC-CONDUCTOR-ACT refusal (refusal: "${b?.refusal}")`);
                if (after !== held) problems.push(`the server's record changed: ${held} -> ${after}`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `refusal "${b.refusal}"` };
            });

            await step("5. a check-in record: the row says check-in, the band shows Keep going and Stop, and cancelling Stop's confirm leaves checkin true", async () => {
                if (!(await closeSheet(h))) return { ok: false, detail: "the previous step's sheet did not close" };
                await prepare(h, ctx);
                if (!(await findRow(h, ctx.oids.checkin))) return { ok: false, detail: "the Brief drew no row for the initiative" };
                await until(h, `(${rowSel(ctx.oids.checkin)}?.innerText ?? "").includes("check-in")`, 8_000);
                const r = await readRow(h, ctx.oids.checkin);
                const notOpen = await openSheet(h, ctx.oids.checkin, TITLES.checkin, "checkin");
                if (notOpen != null) return { ok: false, detail: notOpen };
                const b = await readBand(h);
                await h.shot("cdp-shots/conductor-band-checkin.png");
                const problems = [];
                if (r?.word !== "check-in") problems.push(`the row's word reads "${r?.word}"`);
                if (JSON.stringify(b?.controls) !== JSON.stringify(["keep-going", "stop"])) {
                    problems.push(`the band's controls are ${JSON.stringify(b?.controls)}, want keep-going and stop`);
                }
                if (problems.length > 0) return { ok: false, detail: problems.join("; ") };
                if (!(await mouse(h, `document.querySelector(${q(`${BAND} [data-conductor-control="stop"]`)})`))) {
                    return { ok: false, detail: "no Stop to press" };
                }
                const confirm = confirmDialog(TITLES.checkin);
                const asked = await until(h, `!!${confirm}`, 5_000);
                await h.shot("cdp-shots/conductor-band-stop-confirm.png");
                const text = await h.ev(`(${confirm}?.innerText ?? "").replace(/\\s+/g, " ").trim()`);
                if (!asked) {
                    const dialogs = await h.ev(`[...${DIALOGS}].map((d) => (d.innerText ?? "").replace(/\\s+/g, " ").trim().slice(0, 100))`);
                    return { ok: false, detail: `Stop showed no confirm naming the initiative (dialogs: ${JSON.stringify(dialogs)})` };
                }
                const cancelled = await mouse(h, `[...(${confirm}?.querySelectorAll("button") ?? [])].find((b) => /^Cancel/.test(b.innerText.trim()))`);
                if (!cancelled) return { ok: false, detail: "the confirm has no Cancel to press" };
                // the panel leaves on a motion: the confirm is gone once no dialog holds its message
                const gone = await until(h, `!${confirm}`, 3_000);
                const record = await serverRecord(h, ctx.oids.checkin);
                if (!gone) {
                    const drawn = await h.ev(`${DIALOGS}.length`);
                    problems.push(`the confirm is still drawn 3s after Cancel (${drawn} modal dialogs in the document)`);
                }
                if (record?.checkin !== true) problems.push(`the server's record has checkin ${record?.checkin}, want true`);
                if (record?.stopped === true) problems.push("the server's record is stopped");
                return { ok: problems.length === 0, detail: problems.join("; ") || `confirm "${text}", checkin still true` };
            });

            await step("6. a finished record: the report folded to its first lines with Acknowledge, and the toggle unfolds it", async () => {
                if (!(await closeSheet(h))) return { ok: false, detail: "the previous step's sheet did not close" };
                // the band of the finished phase, with the report's first lines drawn, before the first read
                const notOpen = await openSheet(h, ctx.oids.finished, TITLES.finished, "finished");
                if (notOpen != null) return { ok: false, detail: notOpen };
                await until(h, `!!document.querySelector(${q(`${BAND} [data-conductor-report-head]`)})`, 5_000);
                const folded = await readBand(h);
                await h.shot("cdp-shots/conductor-band-finished-folded.png");
                const problems = [];
                const lines = (folded?.reportHead ?? "").split("\n");
                if (lines[0] !== REPORT_LINES[0]) problems.push(`the folded report starts "${lines[0]}"`);
                if (lines.length >= REPORT_LINES.length) problems.push(`the folded report shows ${lines.length} of ${REPORT_LINES.length} lines`);
                if (folded?.reportRest != null) problems.push("the folded report already draws the rest of its lines");
                if (folded?.toggle !== "folded") problems.push(`the toggle reads "${folded?.toggle}", want folded`);
                if (!(folded?.controls ?? []).includes("ack")) problems.push(`the band's controls are ${JSON.stringify(folded?.controls)}, want Acknowledge`);
                if (folded?.word !== "done") problems.push(`the word reads "${folded?.word}"`);
                if (!(await mouse(h, `document.querySelector(${q(`${BAND} [data-conductor-report-toggle]`)})`))) {
                    problems.push("no toggle to press");
                    return { ok: false, detail: problems.join("; ") };
                }
                await until(h, `!!document.querySelector(${q(`${BAND} [data-conductor-report-rest]`)})`, 5_000);
                // the rest opens on the spring: read once it has settled
                await sleep(600);
                const open = await readBand(h);
                await h.shot("cdp-shots/conductor-band-finished-open.png");
                const whole = `${open?.reportHead}\n${open?.reportRest}`;
                if (open?.toggle !== "open") problems.push(`the toggle reads "${open?.toggle}", want open`);
                if (whole !== REPORT) problems.push(`the unfolded report is not the whole text: "${whole}"`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `${lines.length} of ${REPORT_LINES.length} lines folded, all open` };
            });

            await step("7. Go to conductor switches to the Agent surface with the fixture tab focused", async () => {
                if (!(await mouse(h, `document.querySelector(${q(`${BAND} [data-conductor-goto]`)})`))) {
                    return { ok: false, detail: "no Go to conductor to press" };
                }
                let landing = await readLanding(h);
                for (let waited = 0; waited < 5_000 && landing.surface !== "agent"; waited += 250) {
                    await sleep(250);
                    landing = await readLanding(h);
                }
                await h.shot("cdp-shots/conductor-band-landed.png");
                const problems = [];
                if (landing.surface !== "agent") problems.push(`the surface is "${landing.surface}", want agent`);
                if (landing.focus !== ctx.tab.tabId) problems.push(`the focused agent is "${landing.focus}", want the conductor's tab ${ctx.tab.tabId}`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `landed on ${landing.surface} / ${landing.focus}` };
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`conductor-band teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            // a step that stopped with Stop's confirm open leaves it over the page: found by its words, not as the topmost dialog
            await step("close the confirm", () =>
                h.ev(`(() => {
                    const d = ${confirmDialog(TITLES.checkin)};
                    if (!d) return false;
                    const cancel = [...d.querySelectorAll("button")].find((b) => /^Cancel/.test(b.innerText.trim()));
                    if (cancel) cancel.click();
                    else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
                    return true;
                })()`)
            );
            await step("put the roster back", () => AC.restoreRoster(h));
            for (const oid of Object.values(ctx.oids ?? {})) {
                await step("clear a seeded record", () => seed(h, oid));
            }
            await step("close the tab", () => closeTabs(h, ctx));
            for (const oid of Object.values(ctx.oids ?? {})) {
                await step("delete an initiative", () => h.rpc("effortdelete", { effortoid: oid }));
            }
            await step("reload onto the live app", () => kit.briefReload(h));
        },
    };
};

export default function (kit) {
    return [conductorBand(kit)];
}
