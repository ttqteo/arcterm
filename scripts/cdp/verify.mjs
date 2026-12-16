// One-command verification runner. Attaches to the running dev app over CDP, runs each scenario
// (arrange -> goto -> shot -> assert -> teardown), prints a PASS/FAIL table, writes a contact sheet,
// and exits nonzero on any failure. Usage: node scripts/cdp/verify.mjs [name...]
// Inside an agent's terminal it reports the run to wavesrv as it goes (`wsh verify report`, report.mjs's makeRunReporter),
// for the agent's Verify tile.
import { mkdirSync, writeFileSync } from "node:fs";
import { NoMainPageError, SHOT_TIMEOUT_ERROR, attach } from "./attach.mjs";
import { notDrawingReason, probeDrawing } from "./drawrate.mjs";
import { publishShots } from "./finalshots.mjs";
import {
    EXIT_NOT_DRAWING,
    EXIT_UNVERIFIED,
    LOAD_WAIT_MS,
    contactSheetHtml,
    exitCode,
    failedAgainReason,
    failedFirst,
    formatResults,
    NOT_REACHED_STEP,
    makeRunReporter,
    progressManifest,
    renderWait,
    shotsManifest,
    shotsUnder,
    unknownScenarios,
} from "./report.mjs";
import { SCENARIOS } from "./scenarios.mjs";
import { stickyHeadsStep } from "./stickyheads.mjs";

const only = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const unknown = unknownScenarios(SCENARIOS, only);
if (unknown.length) {
    console.error(`no scenario is named ${unknown.join(", ")}. available: ${SCENARIOS.map((s) => s.name).join(", ")}`);
    process.exit(2);
}
// ARC_VERIFY_FIRST, set by final-verify.mjs from the last round's manifest: the scenarios that failed there run first, and
// when one of them fails again the rest are not run, since the round fails either way. When they pass, the rest run too
const firstNames = new Set((process.env.ARC_VERIFY_FIRST ?? "").split(",").filter(Boolean));
const chosen = failedFirst(only.length ? SCENARIOS.filter((s) => only.includes(s.name)) : SCENARIOS, firstNames);
if (firstNames.size) console.log(`failed last round, run first: ${chosen.filter((s) => firstNames.has(s.name)).map((s) => s.name).join(", ")}`);

const cdpPort = Number(process.env.CDP_PORT) || 9222; // worktree dev app can run on another port (see task worktree:prepare)
// A dev app answers CDP before its main page has loaded the dev url (a cold build took 76 s in round 2's Final), and
// /json/list holds no page until then: attach waits for one as long as the render wait below waits for the app's code
// (LOAD_WAIT_MS). No page by then ran nothing, so it is unverified, as the code that never started is; any other attach
// error (CDP unreachable) is a failure.
const h = await attach(cdpPort, { waitMs: LOAD_WAIT_MS }).catch((e) => {
    if (!(e instanceof NoMainPageError)) throw e;
    console.log(`no arcterm page on :${cdpPort} after ${Math.round(e.waitedMs / 1000)}s, so no scenario ran`);
    process.exit(EXIT_UNVERIFIED);
});
console.log(`attached to ${h.url}`);

// wait for the first render (renderWait in report.mjs has the deadlines). A boot error, or an app that started and
// never renders, runs the scenarios anyway, which fail on the missing nav: a real failure of the app. An app whose
// code never started ran nothing, so that ends here as unverified, with the reason as the last line for the engine.
const RENDER_POLL_MS = 500;
const BOOT_STATE = `JSON.stringify({
    nav: !!document.querySelector("nav button"),
    boot: window.__arcBoot ?? null,
    overlay: document.querySelector("vite-error-overlay")?.shadowRoot?.querySelector(".message")?.textContent ?? null,
})`;
const waitStart = Date.now();
let startedAt = null;
let state = {};
let verdict = "wait";
while (verdict === "wait") {
    // a reload mid-boot destroys the execution context, which is not an answer either way: the page is loading again
    state = JSON.parse((await h.ev(BOOT_STATE).catch(() => null)) ?? "{}");
    const now = Date.now();
    const phase = state.boot?.phase;
    startedAt = phase && phase !== "html" ? (startedAt ?? now) : null;
    const error = state.overlay ?? state.boot?.error ?? null;
    verdict = renderWait({ now, start: waitStart, startedAt, rendered: !!state.nav, error });
    if (verdict === "wait") await new Promise((r) => setTimeout(r, RENDER_POLL_MS));
}
// wavesrv slower than the host's endpoint wait (a cold store on a loaded machine) leaves the page on "did not report
// its ports"; the host fills them in when wavesrv does report, so one reload boots the app (a 2026-11-05 Final lost its
// first two scenarios to it)
if (verdict === "boot-error" && /did not report its ports/.test(state.overlay ?? state.boot?.error ?? "")) {
    console.log(`boot error: ${state.overlay ?? state.boot?.error}; reloading once`);
    try {
        await h.reload();
        verdict = "rendered";
    } catch (e) {
        console.log(`still not rendered after the reload: ${e?.message ?? e}`);
    }
}
const waited = Math.round((Date.now() - waitStart) / 1000);
if (verdict === "not-loaded") {
    h.close();
    console.log(`the dev app's code did not start in ${waited}s (boot phase: ${state.boot?.phase ?? "no page"}), so no scenario ran`);
    process.exit(EXIT_UNVERIFIED);
}
if (verdict === "boot-error") console.log(`boot error after ${waited}s: ${state.overlay ?? state.boot?.error}`);
else console.log(verdict === "rendered" ? `nav rendered after ${waited}s` : `nav not rendered after ${waited}s (boot phase: ${state.boot?.phase})`);

// Pin the viewport so a scenario's result does not depend on how wide the developer left the dev window.
// The Jarvis surface is width-responsive (jarvislayout.ts): below ~1290px its context rail closes and
// below ~1034px the Subjects column drops to status dots, so a run in a 1000px window was asserting
// against a different layout than a run in a 1920px one. Scenarios that drive width themselves override
// this and restore it in teardown.
const VERIFY_VIEWPORT = { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false };
await h.cdp("Emulation.setDeviceMetricsOverride", VERIFY_VIEWPORT);
// the Jarvis tour's first-visit offer would sit under the header in every Jarvis scenario's shots; the
// jarvis-tour scenario clears this itself to see the offer. The Brief reads it when it mounts (jarvistour.ts).
await h.ev("localStorage.setItem('jarvis.tour.offered', 'true')").catch(() => {});
// the Study tour shows itself on the Study surface's first mount, over every Study scenario's shots; the study-tour scenario
// clears this itself to see it. The surface reads it when it mounts (studytour.ts).
await h.ev("localStorage.setItem('study.tour.offered', 'true')").catch(() => {});
// The Agent list is By work by default (treeviewstore.ts), and the scenarios written before it read the project
// folders only By project draws (project-overview, tools-tree, pair-tree…): every scenario starts By project.
// The page reads the mode once at boot, so a change reloads it; one that wants another mode sets it itself
// (agent-list-flat sets No grouping, stored "flat"; rail-blocks and rail-mode set By work). It is checked before each
// scenario, since one may leave it in another mode. The value found is put back at the end, so a --live
// run leaves the person's dev app as it was.
const TREE_MODE_KEY = "agent.tree.mode";
const TREE_MODE_PINNED = JSON.stringify("project");
const readTreeMode = () => h.ev(`localStorage.getItem(${JSON.stringify(TREE_MODE_KEY)})`).catch(() => undefined);
const treeModeBefore = await readTreeMode();
async function pinTreeMode(name) {
    const now = await readTreeMode();
    if (now === undefined || now === TREE_MODE_PINNED) return;
    await h.ev(`localStorage.setItem(${JSON.stringify(TREE_MODE_KEY)}, ${JSON.stringify(TREE_MODE_PINNED)})`);
    await h.reload().catch((e) => console.log(`${name}: the reload after pinning the Agent list By project failed: ${e?.message ?? e}`));
}
// the browser app (scripts/cdp/browser-app.mjs) has no Tauri host: a scenario marked host: true is skipped there. Its
// headless Chrome has no focused window either, where the dev app's has, so focus is emulated, and re-emulated after
// each scenario since one may end it (agent-grid does)
const inBrowser = await h.ev("!!window.__ARC_BROWSER_SHIM__").catch(() => false);
const emulateFocus = () => (inBrowser ? h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {}) : undefined);
if (inBrowser) console.log("attached to the browser app: scenarios that need the Tauri host are skipped");
await emulateFocus();

const SHOTS_DIR = "cdp-shots";
const results = [];
// a scenario owns the shots taken from its start to the next one's: the goto shot, then any from assert or teardown
const shotsByScenario = {};
// the agent's rail shows this run (inside an agent's terminal only; Final passes its own run id and command down, so
// both report one run). The command is what the person would type to run it again
const reporter = makeRunReporter();
reporter.start(
    chosen.map((s) => s.name),
    only.length ? `task verify:ui -- ${only.join(" ")}` : "task verify:ui"
);
// the manifest as the run stands, written before and after each scenario: a run killed mid-way (a Final past its time
// limit) leaves the scenarios it finished, the one it was in and those it never reached. In a Final (ARC_VERIFY_OUT, set
// by final-verify.mjs) it goes into the out dir the engine reads at once, since final-verify's own copy never runs then
const finalOut = process.env.ARC_VERIFY_OUT;
function saveProgress(opts) {
    try {
        mkdirSync(SHOTS_DIR, { recursive: true });
        writeFileSync(`${SHOTS_DIR}/shots.json`, JSON.stringify(progressManifest(results, shotsByScenario, opts), null, 2));
        if (finalOut) publishShots(SHOTS_DIR, finalOut);
    } catch (e) {
        console.log(`could not save the run's progress: ${e?.message ?? e}`);
    }
}
const notYetRun = () => chosen.map((s) => s.name).filter((n) => !(n in shotsByScenario));

// a page that is not drawing (its window covered or minimized) answers no screenshot, and every scenario would wait out
// each shot's time limit: measured before the first one, the run stops at once with the reason (drawrate.mjs). Only the
// dev app's WebView2 stops drawing so; the browser app's headless Chrome has no window to cover, and is not measured
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const draw = inBrowser ? { fps: null, drawing: true } : await probeDrawing(h.ev, sleep);
if (!inBrowser) console.log(`the page draws ${draw.fps} frames a second`);
if (!draw.drawing) {
    const reason = notDrawingReason(draw.fps, "before the first scenario");
    saveProgress({ pending: notYetRun(), stopReason: reason });
    reporter.unverified(reason);
    h.close();
    console.log(reason);
    process.exit(EXIT_NOT_DRAWING);
}
// set when a screenshot timed out and the page then measured as not drawing: the scenarios left are not run
let stoppedDrawing = null;
// the scenarios of ARC_VERIFY_FIRST that failed again
const failedAgain = [];

for (const scenario of chosen) {
    if (stoppedDrawing) break;
    if (failedAgain.length && !firstNames.has(scenario.name)) break;
    saveProgress({ running: scenario.name, pending: notYetRun().filter((n) => n !== scenario.name) });
    if (inBrowser && scenario.host) {
        results.push({ name: scenario.name, steps: [{ step: "needs the Tauri host, which the browser app has not: run it on Windows", ok: false, skip: true }] });
        shotsByScenario[scenario.name] = [];
        reporter.scenarioDone(results.at(-1), []);
        continue;
    }
    const firstShot = h.shots.length;
    const scenarioStart = Date.now();
    let ctx;
    try {
        // the last scenario's teardown may have reloaded the page: start once it can be driven again
        if (!(await h.ready())) console.log(`${scenario.name}: the page was not ready after 30s; running it anyway`);
        await pinTreeMode(scenario.name);
        ctx = await scenario.arrange(h);
        await h.goto(scenario.surface);
        // gotoShot: false is a scenario whose surface opens on a state its own shots replace (Settings reopens the page
        // last used), so the shot here would only show what an earlier scenario left
        if (scenario.gotoShot !== false) await h.shot(`cdp-shots/${scenario.name}.png`);
        const steps = await scenario.assert(h, ctx);
        // every scenario, on what it left on screen: no sticky row pinned inside a box of the transcript (stickyheads.mjs)
        const sticky = await stickyHeadsStep(h, (ms) => new Promise((r) => setTimeout(r, ms)));
        if (sticky != null) steps.push(sticky);
        results.push({ name: scenario.name, steps });
    } catch (e) {
        results.push({ name: scenario.name, steps: [], error: String(e?.message ?? e) });
    } finally {
        try {
            if (ctx !== undefined) await scenario.teardown?.(h, ctx);
        } catch (e) {
            // a leaked fixture fails the run: the next scenario, or the next run, starts on what this one left
            results.at(-1).steps.push({ step: "teardown", ok: false, detail: String(e?.message ?? e) });
        }
        // a scenario that drove width leaves the override where it put it; restore the pin for the next one
        await h.cdp("Emulation.setDeviceMetricsOverride", VERIFY_VIEWPORT).catch(() => {});
        await emulateFocus();
        if (inBrowser) console.log(`focus after ${scenario.name}: ${await h.ev("document.hasFocus()").catch(() => "unknown")}`);
        shotsByScenario[scenario.name] = shotsUnder(h.shots.slice(firstShot), SHOTS_DIR);
        // a slow scenario, or one that ran out every wait after a failed step, shows here
        console.log(`${scenario.name}: ${((Date.now() - scenarioStart) / 1000).toFixed(1)}s`);
        reporter.scenarioDone(results.at(-1), shotsByScenario[scenario.name]);
        if (firstNames.has(scenario.name) && exitCode([results.at(-1)]) !== 0) failedAgain.push(scenario.name);
        // a shot that timed out is the sign of a page that stopped drawing mid-run: measure it before the next scenario
        if (JSON.stringify(results.at(-1)).includes(SHOT_TIMEOUT_ERROR)) {
            const again = await probeDrawing(h.ev, sleep);
            console.log(`a screenshot of ${scenario.name} timed out; the page now draws ${again.fps} frames a second`);
            if (!again.drawing) stoppedDrawing = { fps: again.fps, after: scenario.name };
        }
        saveProgress({ pending: notYetRun() });
    }
}
await h.cdp("Emulation.clearDeviceMetricsOverride").catch(() => {});
// the Agent list's mode as the run found it (pinned By project above); a reload makes the page read it
if (treeModeBefore !== undefined && treeModeBefore !== (await readTreeMode())) {
    const put = treeModeBefore == null
        ? `localStorage.removeItem(${JSON.stringify(TREE_MODE_KEY)})`
        : `localStorage.setItem(${JSON.stringify(TREE_MODE_KEY)}, ${JSON.stringify(treeModeBefore)})`;
    await h.ev(put).catch(() => {});
    await h.reload().catch(() => {});
}
h.close();

console.log(formatResults(results));
mkdirSync(SHOTS_DIR, { recursive: true });
writeFileSync(`${SHOTS_DIR}/index.html`, contactSheetHtml(h.shots, SHOTS_DIR));
if (stoppedDrawing) {
    const reason = notDrawingReason(stoppedDrawing.fps, `after ${stoppedDrawing.after}`);
    const left = notYetRun();
    writeFileSync(`${SHOTS_DIR}/shots.json`, JSON.stringify(progressManifest(results, shotsByScenario, { pending: left, stopReason: reason }), null, 2));
    for (const name of left) shotsByScenario[name] = [];
    reporter.end(
        [...results, ...left.map((name) => ({ name, steps: [{ step: NOT_REACHED_STEP, ok: false, skip: true, detail: reason }] }))],
        shotsByScenario,
        SHOTS_DIR
    );
    console.log(`\ncontact sheet: ${SHOTS_DIR}/index.html`);
    console.log(`${left.length} scenario(s) not run: ${left.join(", ")}`);
    // a scenario that failed before the page stopped drawing is a real failure, the one that ran into it is not
    const failedBefore = results.filter((r) => r.name !== stoppedDrawing.after && exitCode([r]) !== 0);
    if (failedBefore.length) {
        console.log(`the page stopped drawing, and ${failedBefore.map((r) => r.name).join(", ")} failed before it did`);
        process.exit(1);
    }
    console.log(reason);
    process.exit(EXIT_NOT_DRAWING);
}
if (failedAgain.length && notYetRun().length) {
    const reason = failedAgainReason(failedAgain);
    const left = notYetRun();
    writeFileSync(`${SHOTS_DIR}/shots.json`, JSON.stringify(progressManifest(results, shotsByScenario, { pending: left, stopReason: reason }), null, 2));
    for (const name of left) shotsByScenario[name] = [];
    reporter.end(
        [...results, ...left.map((name) => ({ name, steps: [{ step: NOT_REACHED_STEP, ok: false, skip: true, detail: reason }] }))],
        shotsByScenario,
        SHOTS_DIR
    );
    console.log(`\ncontact sheet: ${SHOTS_DIR}/index.html`);
    console.log(`${left.length} scenario(s) not run: ${left.join(", ")}`);
    console.log(reason);
    process.exit(1);
}
writeFileSync(`${SHOTS_DIR}/shots.json`, JSON.stringify(shotsManifest(results, shotsByScenario), null, 2));
reporter.end(results, shotsByScenario, SHOTS_DIR);
console.log(`\ncontact sheet: ${SHOTS_DIR}/index.html`);
process.exit(exitCode(results));
