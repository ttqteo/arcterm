// This repo's **Final:** command. The engine runs it in the final tree with ARC_FINAL_OUT set: it starts an app from
// that tree, runs verify.mjs against it, and copies the shots and contact sheet into ARC_FINAL_OUT, with a
// shots.json manifest at its top. On windows the app is the Tauri dev app (CDP through WebView2); elsewhere it is
// `task dev:browser`, the cockpit in headless Chrome (scripts/cdp/browser-app.mjs), since macOS's WKWebView answers no
// CDP. ARC_FINAL_BROWSER (1 or 0) picks one by hand. The Tauri app's window opens off screen (finalAppEnv);
// ARC_FINAL_SHOW_WINDOW=1 puts it on a screen.
// A dev app from the main checkout is usually running, so this one shares nothing it uses: its own CDP and Vite
// ports, WebView2 profile, store, cargo target dir and dist/bin, and it installs no global agent hooks or skills.
// Exit 0 passes, verify.mjs's nonzero code fails, and EXIT_UNVERIFIED with the reason as the last stdout line means
// the UI could not be checked at all (verify.mjs gives it too, when the dev app's code never started).
// Inside an agent's terminal it also reports the run to wavesrv (`wsh verify report`, report.mjs's makeRunReporter) for the
// agent's Verify tile: `start` before anything slow, and an `end` with the reason on every exit as unverified; the
// verify.mjs it runs reports the scenarios under the same run id (ARC_VERIFY_RUNID, ARC_VERIFY_COMMAND).
//
//   ARC_FINAL_OUT=<dir> node scripts/cdp/final-verify.mjs [scenario...]   (no ARC_FINAL_OUT: a new temp dir)
//
// In a fix round the engine sets ARC_FINAL_PREV to the round before's shots.json: the scenarios that failed there run
// first, and the rest only when those pass (failedLastRound).
//
// ARC_FINAL_DEV_CMD (default `task dev:final` with the port override, `task dev` without go mod tidy and generate, or
// `task dev:browser`), ARC_FINAL_BOOT_MS (default 10 min, a cold cargo
// build), ARC_FINAL_VITE_PORT (the first port tried) and ARC_FINAL_LOCK_WAIT_MS (default 10 min) exist so the test
// can drive the boot path without a real app. The lock wait is for a free build slot.
//
// BUILD_SLOTS final stages run at once, each holding one slot: a slot is a cargo target dir, and `cargo tauri dev`
// runs the exe it builds there, so a second stage building into it would overwrite the exe the first is running.
//
// The user's packaged arcterm shares the dev app's image names, so only the PIDs this script's dev command started, and
// the slot's own exe by its full path, are ever killed (devtree.mjs). A watchdog stops them when this script is killed
// before its cleanup runs (an Arc pause, a worker's terminal closing), which left whole dev apps running.
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, rmdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { pickMainTarget } from "./attach.mjs";
import { devRoots, killTree, startWatchdog, stopDevTree } from "./devtree.mjs";
import { MIN_DRAW_FPS } from "./drawrate.mjs";
import { SHOTS_DIR, clearRunShots, copyRunShots, finalManifest, freshShots, publishShots, writeFinalManifest } from "./finalshots.mjs";
import { EXIT_NOT_DRAWING, EXIT_UNVERIFIED, failedScenarios, makeRunReporter, unknownScenarios } from "./report.mjs";
// verify.mjs writes its shots, contact sheet and shots.json under SHOTS_DIR, relative to the tree it runs in
export { EXIT_UNVERIFIED, copyRunShots, finalManifest, killTree, writeFinalManifest };

const DEFAULT_PORT = 9230;
const PORT_SCAN = 100;
const DEFAULT_BOOT_MS = 600_000;
const POLL_MS = 1_000;
const PROBE_TIMEOUT_MS = 2_000;
// frontend/tauri/vite.config.ts pins the main dev app's vite here; the final one starts past it, so a dev app
// started while this one runs still gets its port
const FIRST_VITE_PORT = 5175;
// the dirs worktree:prepare junctions into the main checkout that a build writes to. node_modules is left: npm
// install replaces its junction with a real dir without touching the main checkout's
const BUILD_JUNCTIONS = ["dist/bin", "src-tauri/target"];
const FINAL_BASE = join(process.env.LOCALAPPDATA || join(homedir(), ".cache"), "arc-final");
// each slot is a target dir outside any checkout that pays one cold cargo build and then stays warm (~4.5 GB each)
export const BUILD_SLOTS = 3;
// keeps the port scans of stages on different slots apart: they pick ports long before anything binds them
const SLOT_PORT_STRIDE = 20;
// the exe `cargo tauri dev` builds into a slot's target dir and runs from there
const DEV_EXE = "wave-tauri.exe";
const STORE_ID_LEN = 8;
// a store's files can stay held for seconds after its dev app is killed; up to 10s before leaving it to the sweep
const STORE_DROP_RETRIES = 20;
const STORE_DROP_RETRY_MS = 500;

// slot 0 keeps the names a checkout's older copy of this script uses, so that copy and this one still exclude each
// other there
function slotPath(name, slot, base = FINAL_BASE) {
    return join(base, slot ? `${name}-${slot}` : name);
}
// with the 10 min boot and the verify run, a stage that waited this long still ends inside the engine's 30 min
// FinalTimeout (pkg/orchestrate/final.go)
const DEFAULT_LOCK_WAIT_MS = 600_000;

// the dev app's store. wavesrv binds <store>/data/wave.sock and windows caps a unix socket path at 108 bytes, which
// a store under ARC_FINAL_OUT (itself under %TEMP%) can pass, so it lives under a short path keyed by the out dir
function storeDir(out, slot) {
    return join(slotPath("stores", slot), createHash("sha1").update(out).digest("hex").slice(0, STORE_ID_LEN));
}

// The Claude Code config dir of the dev app and of verify.mjs: CLAUDE_CONFIG_DIR, which the app's every reader of
// ~/.claude follows (pkg/wavebase ClaudeDir) and so does a claude it starts. Without it the app listed the person's own
// sessions, and in run 8d84477f's round-1 Final palette-brainstorm-resume's Enter resumed the run's own lead session
// inside the Final app. Inside the store, so it goes with it.
export function finalClaudeDir(store) {
    return join(store, "claude");
}

// The settings the dev app's fresh store starts with: <store>/config/settings.json, the local layer wavesrv merges over
// the defaults and the vault layer (pkg/wconfig vaultlayer.go). storage:nudgegb 0 turns the storage nudge off
// (storagemodel.ts shouldNudge). Its toast comes when the server's first scan ends, 2 minutes after start or later while
// heavy jobs run (pkg/storage AutoCleanDelay, IdleWaitMax). On a fresh profile it came once in a Final on a machine with
// more than 2 GB to clean, in whichever scenario was reading toasts then (boards-chat step 3, run d66b27f2). The
// nudge's own scenario, settings-storage step 12, sets its threshold itself and puts this one back.
const STORE_SETTINGS = { "storage:nudgegb": 0 };

function seedStoreSettings(store) {
    const config = join(store, "config");
    mkdirSync(config, { recursive: true });
    writeFileSync(join(config, "settings.json"), JSON.stringify(STORE_SETTINGS, null, 2));
}

// keeps the dev app's log for whoever reads the result, then drops the throwaway store
function dropStore(store, out) {
    // runs in a finally, so a failure here is reported and must not replace the result
    try {
        const log = join(store, "data", "waveapp.log");
        if (existsSync(log)) cpSync(log, join(out, "waveapp.log"));
    } catch (e) {
        console.log(`could not keep the dev app's log from ${store}: ${e.message}`);
    }
    try {
        rmSync(store, { recursive: true, force: true, maxRetries: STORE_DROP_RETRIES, retryDelay: STORE_DROP_RETRY_MS });
    } catch (e) {
        // workers reported the old "could not drop" line as a defect in six runs (09-18..10-12); the sweep makes it harmless
        console.log(`the dev app's store ${store} is still held by a file handle; the next final stage on this slot drops it (${e.code ?? e.message})`);
    }
}

// drops every store under dir, a slot's stores. Called holding that slot, when no other stage is running on it, so each
// one is a stage's that was killed before its finally ran or whose drop hit a file its dev app still held. Best-effort,
// like dropStore.
export function sweepStaleStores(dir) {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
        try {
            rmSync(join(dir, name), { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
        } catch (e) {
            console.log(`could not drop the stale dev app store ${name}: ${e.message}`);
        }
    }
}

// the longest unix socket path the platforms allow is 104 bytes on macOS (sun_path), less a terminator; node does not
// reject a longer one, it silently cuts it, so the socket file is not at the path later probed and dropped
const MAX_SOCKET_PATH = 100;

// the os drops a pipe or socket with its process, so a killed stage leaves no stale lock on windows. keyed by the
// base, which is what the stages share, and by the build slot. A posix socket lives in the base unless that path is
// too long for a socket, then in the temp dir under the same key
export function buildLockPath(base, slot = 0, platform = process.platform) {
    const id = createHash("sha1").update(base).digest("hex").slice(0, STORE_ID_LEN) + (slot ? `-${slot}` : "");
    if (platform === "win32") return `\\\\.\\pipe\\arc-final-build-${id}`;
    const inBase = join(base, `build-${id}.sock`);
    return Buffer.byteLength(inBase) <= MAX_SOCKET_PATH ? inBase : join(tmpdir(), `arc-final-build-${id}.sock`);
}

function listenOn(path) {
    return new Promise((resolve, reject) => {
        const srv = createServer();
        // a bind that races another stage's reports EEXIST on macOS, where a plain clash reports EADDRINUSE; both mean held
        srv.once("error", (e) => (e.code === "EADDRINUSE" || e.code === "EEXIST" ? resolve(null) : reject(e)));
        srv.listen(path, () => resolve(srv));
    });
}

// a posix socket file outlives a killed stage; one nothing answers on is dropped. A file made in the last second is
// left: a stage that just bound it refuses connections until its listen runs, and dropping it would hand the lock to
// two stages
async function dropStaleSocket(path) {
    if (process.platform === "win32") return;
    try {
        if (Date.now() - statSync(path).mtimeMs < 1_000) return;
    } catch {
        return;
    }
    const live = await new Promise((resolve) => {
        const sock = connect(path);
        sock.once("connect", () => {
            sock.destroy();
            resolve(true);
        });
        sock.once("error", () => resolve(false));
    });
    if (!live) rmSync(path, { force: true });
}

// a dev app nobody locked the slot for, one started by hand with the slot's target dir (run dca34385) or one that
// outlived its stage, still runs the slot's exe, and cargo fails (exit 201) when it cannot replace it. windows refuses
// to open a running image for writing
function slotExeRunning(base, slot) {
    if (process.platform !== "win32") return false;
    try {
        closeSync(openSync(join(slotPath("target", slot, base), "debug", DEV_EXE), "r+"));
        return false;
    } catch (e) {
        return e.code === "EBUSY";
    }
}

// resolves the first free slot and its held lock (close it to release), or null when other stages kept every slot
// past waitMs
export async function acquireBuildSlot(base, waitMs, slots = BUILD_SLOTS) {
    const deadline = Date.now() + waitMs;
    for (let waited = false; ; waited = true) {
        for (let slot = 0; slot < slots; slot++) {
            const path = buildLockPath(base, slot);
            const lock = await listenOn(path);
            if (lock && !slotExeRunning(base, slot)) return { slot, lock };
            if (lock) {
                if (!waited) console.log(`slot ${slot}'s ${DEV_EXE} is running without a final stage; trying the next slot`);
                await new Promise((r) => lock.close(r));
                continue;
            }
            await dropStaleSocket(path);
        }
        if (Date.now() >= deadline) return null;
        if (!waited) console.log("waiting for another final stage to finish with a build slot");
        await new Promise((r) => setTimeout(r, POLL_MS));
    }
}

// reports this Final's run to the agent's rail (report.mjs), set in main() once the scenario names are checked; every
// exit as unverified goes through unverified() below, so one dev app that never started reads as no result there
let runReporter = null;

export function unverified(reason) {
    // reported first: when wsh cannot be reached the reporter logs a line, and the reason must stay the last one for the engine
    runReporter?.unverified(reason);
    console.log(reason);
    process.exit(EXIT_UNVERIFIED);
}

// windows starts the Tauri dev app, whose WebView2 answers CDP; elsewhere the browser app, since macOS's WKWebView
// answers none. ARC_FINAL_BROWSER (1 or 0) picks one by hand
export function finalMode(platform = process.platform, env = process.env) {
    if (env.ARC_FINAL_BROWSER === "1") return "browser";
    if (env.ARC_FINAL_BROWSER === "0") return "tauri";
    return platform === "win32" ? "tauri" : "browser";
}

// the chosen scenarios (every one when none is named) that drive the Tauri host itself, which the browser app has not
export function hostOnlyScenarios(scenarios, names) {
    return scenarios.filter((s) => s.host && (names.length === 0 || names.includes(s.name))).map((s) => s.name);
}

// the dev app's last log line, which says why it stopped. Task's own `task: Failed to run task …` line, which it
// writes after that into the same log, only says the command failed
export function lastLine(path) {
    try {
        const lines = readFileSync(path, "utf8").split(/\r?\n/).map((l) => l.trim());
        return lines.filter((l) => l && !l.startsWith("task: ")).at(-1) ?? "";
    } catch {
        return "";
    }
}

function isFree(port) {
    return new Promise((resolve) => {
        const srv = createServer();
        srv.once("error", () => resolve(false));
        srv.listen(port, "127.0.0.1", () => srv.close(() => resolve(true)));
    });
}

export async function pickPort(start = DEFAULT_PORT) {
    for (let port = start; port < start + PORT_SCAN; port++) {
        if (await isFree(port)) return port;
    }
    throw new Error(`no free port in ${start}-${start + PORT_SCAN - 1}`);
}

function accepts(host, port) {
    return new Promise((resolve) => {
        const sock = connect({ host, port, timeout: PROBE_TIMEOUT_MS });
        const done = (ok) => {
            sock.destroy();
            resolve(ok);
        };
        sock.once("connect", () => done(true));
        sock.once("error", () => done(false));
        sock.once("timeout", () => done(false));
    });
}

// vite listens on ::1 only on windows, so a bind probe on 127.0.0.1 would call the port free
export async function inUse(port) {
    const hits = await Promise.all(["127.0.0.1", "::1"].map((host) => accepts(host, port)));
    return hits.some(Boolean);
}

// the app answers once its main page is listed, the page verify.mjs attaches to. CDP answers a moment before WebView2
// lists that page, and verify.mjs attaching in that moment threw "no arcterm page" (run e690b339's Final round 2)
async function answers(port) {
    try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
        return res.ok && pickMainTarget(await res.json()) !== undefined;
    } catch {
        return false;
    }
}

// a vite port nothing listens on, on either stack: vite on windows binds ::1 alone
export async function pickVitePort(start = FIRST_VITE_PORT) {
    for (let port = start; port < start + PORT_SCAN; port++) {
        if ((await isFree(port)) && !(await inUse(port))) return port;
    }
    throw new Error(`no free vite port in ${start}-${start + PORT_SCAN - 1}`);
}

function isLink(p) {
    try {
        return lstatSync(p).isSymbolicLink();
    } catch {
        return false;
    }
}

// the main checkout keeps its .git as a directory; a linked worktree has a file there that names it
function isMainCheckout(root) {
    try {
        return lstatSync(join(root, ".git")).isDirectory();
    } catch {
        return false;
    }
}

// removes the links alone, never what they point at: a build here must not write into the main checkout, where
// a running dev app uses the binaries. The main checkout's own links are the person's (src-tauri/target on another
// drive), so a Final run there leaves them
export function unlinkBuildJunctions(root) {
    if (isMainCheckout(root)) return;
    for (const rel of BUILD_JUNCTIONS) {
        const p = join(root, rel);
        if (!isLink(p)) continue;
        if (process.platform === "win32") rmdirSync(p);
        else unlinkSync(p);
    }
}

// Points link (a junction) at root and returns it, or null when link is a real directory, which is never touched.
// The dev app builds through it: rustc's incremental cache is keyed by the source files' paths, so a tree reached at a
// new path each stage (every run has its own) recompiled the wave-tauri crate whole, 30 to 60 s, where the slot's cache
// for the same path takes ~10 s. Only the link is ever removed, never what it points at.
export function linkTree(link, root) {
    try {
        if (isLink(link)) {
            // a windows junction is removed as a directory, a posix symlink as a file
            if (process.platform === "win32") rmdirSync(link);
            else unlinkSync(link);
        } else if (existsSync(link)) return null;
        symlinkSync(root, link, "junction");
        return link;
    } catch (e) {
        console.log(`could not link ${link} to ${root}, building from the tree's own path: ${e.message}`);
        return null;
    }
}

// The Final app's webview arguments. Windows tells WebView2 that a covered window needs no drawing, and Chromium then
// draws about one frame a second: Page.captureScreenshot waits for a frame and hit attach.mjs's 120 s limit on each shot
// (2026-12-16, two Finals behind the person's arcterm, one minimized). The occlusion flags keep it drawing. A
// --disable-features of our own replaces wry's default list (pagevisible.rs browser_args), so that list is carried here.
export function finalWebviewArgs(port) {
    return [
        `--remote-debugging-port=${port}`,
        "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion",
        "--disable-backgrounding-occluded-windows",
    ].join(" ");
}

// The Tauri Final app's environment. Its window opens off screen (src-tauri/src/offscreen.rs): on a screen it covered
// the person's work, blank while its page loaded (2026-12-16). ARC_FINAL_SHOW_WINDOW=1 puts it on a screen, to watch a
// run by hand.
export function finalAppEnv({ port, profile, target, env = process.env }) {
    return {
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: finalWebviewArgs(port),
        // read by src-tauri/src/pagevisible.rs: the page stays shown while its window is minimized
        ARC_KEEP_PAGE_SHOWN: "1",
        ARC_WINDOW_OFFSCREEN: env.ARC_FINAL_SHOW_WINDOW === "1" ? "0" : "1",
        WEBVIEW2_USER_DATA_FOLDER: profile,
        CARGO_TARGET_DIR: target,
    };
}

// merged over src-tauri/tauri.conf.json by `cargo tauri dev --config`, which pins vite to 5174. viteCwd keeps vite in
// the tree's own path when the dev command runs through the link: vite reads its modules at their real paths, which
// sit outside a root reached through a link
export function tauriConfig(vitePort, viteCwd) {
    const script = `npx vite --config frontend/tauri/vite.config.ts --port ${vitePort} --strictPort`;
    return {
        build: {
            devUrl: `http://localhost:${vitePort}`,
            beforeDevCommand: viteCwd ? { script, cwd: viteCwd, wait: false } : script,
        },
    };
}

// resolves true once CDP answers, false on timeout or when the dev app exits first
async function waitForCdp(port, dev, bootMs) {
    const deadline = Date.now() + bootMs;
    while (Date.now() < deadline && dev.exitCode === null) {
        if (await answers(port)) return true;
        await new Promise((r) => setTimeout(r, POLL_MS));
    }
    return false;
}

// The environment verify.mjs runs in: the dev app's CDP port, and the store it was started on (ARC_DEV_DATA_DIR, the one
// the app itself gets below), so a scenario that reads the app's own files (sidecar-full reads <store>/data/waveapp.log)
// reads this app's and never the person's own dev app's, which a process-wide ARC_DEV_DATA_DIR would otherwise name or leave unset.
// runId and command are this Final's run (ARC_VERIFY_RUNID, ARC_VERIFY_COMMAND, read by report.mjs's makeRunReporter): verify.mjs
// reports under them, so the two report one run and the command shown for a rerun is Final's, not verify.mjs's.
// out is ARC_FINAL_OUT, as ARC_VERIFY_OUT: verify.mjs copies its shots and manifest there after each scenario, so a Final
// the engine kills at its time limit still shows how far it got. CLAUDE_CONFIG_DIR is the app's own (finalClaudeDir):
// a scenario seeding a transcript for the app to scan writes it there (claudedir.mjs)
export function verifyEnv(port, store, runId, command, out, env = process.env) {
    return {
        ...env,
        CDP_PORT: String(port),
        ARC_DEV_DATA_DIR: store,
        CLAUDE_CONFIG_DIR: finalClaudeDir(store),
        ARC_VERIFY_RUNID: runId,
        ARC_VERIFY_COMMAND: command,
        ARC_VERIFY_OUT: out,
    };
}

// The scenarios of this Final (names) that failed in the round before, whose shots.json the engine names in
// ARC_FINAL_PREV. verify.mjs runs them first and stops when one fails again (ARC_VERIFY_FIRST): a fix round that did not
// fix them learns so in a minute, not after every scenario. None with no round before or a manifest it cannot read.
export function failedLastRound(prevManifest, names) {
    if (!prevManifest) return [];
    let manifest;
    try {
        manifest = JSON.parse(readFileSync(prevManifest, "utf8"));
    } catch {
        return [];
    }
    const failed = new Set(failedScenarios(manifest));
    return names.filter((n) => failed.has(n));
}

function runVerify(port, scenarios, store, runId, command, out, first) {
    const script = fileURLToPath(new URL("./verify.mjs", import.meta.url));
    return new Promise((resolve) => {
        // node 20 (what a Mac often has) has no global WebSocket without the flag, which attach.mjs needs; later nodes take it
        const child = spawn(process.execPath, ["--experimental-websocket", script, ...scenarios], {
            stdio: "inherit",
            env: { ...verifyEnv(port, store, runId, command, out), ARC_VERIFY_FIRST: first.join(",") },
        });
        child.on("exit", (code) => resolve(code ?? 1));
        child.on("error", () => resolve(1));
    });
}

// ARC_FINAL_OUT, which the engine sets, else a new temp dir: run by hand (a worker's own check) it came back unverified,
// exit 3, for want of a dir the engine was never going to read (run 8ab6bd47 t-12)
export function finalOutDir(env = process.env, mkdtemp = mkdtempSync) {
    if (env.ARC_FINAL_OUT) return { out: env.ARC_FINAL_OUT, made: false };
    return { out: mkdtemp(join(tmpdir(), "arc-final-out-")), made: true };
}

// The roster fixture a scenario writes to the tree (public/cockpit-fixtures/active.json, gitignored): the dev app draws it
// in place of the live roster. A Final killed at its time limit inside a scenario that wrote one never ran that scenario's
// teardown, so the next Final in the same tree booted onto it and canvas-swap's launched terminal never showed among its
// stand-in agents (round 2, run ee811f6a). Removed only when the engine runs the Final (ARC_FINAL_OUT set, not made): by
// hand the file may be one a developer put there to look at. Returns whether it removed one.
export function clearLeftoverRoster(root, engine, log = console.log) {
    if (!engine) return false;
    const file = join(root, "public", "cockpit-fixtures", "active.json");
    if (!existsSync(file)) return false;
    try {
        rmSync(file);
    } catch (e) {
        log(`could not remove the leftover roster fixture ${file}: ${e.message}`);
        return false;
    }
    log(`removed a leftover roster fixture (${file}): an earlier run in this tree was killed before its teardown`);
    return true;
}

async function main() {
    const { out, made } = finalOutDir();
    if (made) {
        // the store, the build slot and the shots key on it, as on the engine's dir
        process.env.ARC_FINAL_OUT = out;
        console.log(`ARC_FINAL_OUT is not set: writing to ${out}`);
    }
    const scenarios = process.argv.slice(2);
    // checked before the dev app boots (minutes): a name no scenario has is the plan's or the build's mistake, so the
    // Final fails and the run fixes it, rather than passing with that screen unchecked
    const { SCENARIOS } = await import("./scenarios.mjs");
    const unknown = unknownScenarios(SCENARIOS, scenarios);
    if (unknown.length) {
        console.log(`no scenario is named ${unknown.join(", ")}: add it to scripts/cdp/scenarios.mjs or drop it from the Final line`);
        process.exit(1);
    }
    // reported before anything slow (the wait for a build slot, the app's build and boot), so a Final that never gets its
    // app up still shows on the agent's rail, as no result with the reason. The run id and command go down to verify.mjs
    const runId = process.env.ARC_VERIFY_RUNID || randomUUID();
    const command = process.env.ARC_VERIFY_COMMAND || `node scripts/cdp/final-verify.mjs${scenarios.length ? ` ${scenarios.join(" ")}` : ""}`;
    runReporter = makeRunReporter({ env: { ...process.env, ARC_VERIFY_RUNID: runId, ARC_VERIFY_COMMAND: command } });
    runReporter.start(scenarios.length ? scenarios : SCENARIOS.map((s) => s.name));
    const bootMs = Number(process.env.ARC_FINAL_BOOT_MS) || DEFAULT_BOOT_MS;
    const lockWaitMs = Number(process.env.ARC_FINAL_LOCK_WAIT_MS) || DEFAULT_LOCK_WAIT_MS;
    mkdirSync(FINAL_BASE, { recursive: true });
    const held = await acquireBuildSlot(FINAL_BASE, lockWaitMs);
    if (!held) unverified(`other final stages held every build slot for ${Math.round(lockWaitMs / 1000)}s`);
    const { slot, lock } = held;
    // two stages started together would otherwise pick the same free ports
    const portOffset = slot * SLOT_PORT_STRIDE;
    const vitePort = await pickVitePort((Number(process.env.ARC_FINAL_VITE_PORT) || FIRST_VITE_PORT) + portOffset);
    const mode = finalMode();
    mkdirSync(out, { recursive: true });
    clearLeftoverRoster(process.cwd(), !made);
    unlinkBuildJunctions(process.cwd());
    const store = storeDir(out, slot);
    sweepStaleStores(slotPath("stores", slot));
    // after the sweep, which drops this store too when an earlier round left it
    seedStoreSettings(store);
    const port = await pickPort(DEFAULT_PORT + portOffset);

    let devCmd;
    let devEnv;
    let devCwd = process.cwd();
    if (mode === "browser") {
        devCmd = process.env.ARC_FINAL_DEV_CMD || "task dev:browser";
        devEnv = {
            ARC_BROWSER_CDP_PORT: String(port),
            ARC_BROWSER_VITE_PORT: String(vitePort),
            // an installed arcterm sets its own WebView2 profile in its env, which every shell it starts inherits:
            // the stand-in must not point at the person's profile or DevTools port (spawn drops undefined entries)
            WEBVIEW2_USER_DATA_FOLDER: undefined,
            WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: undefined,
        };
    } else {
        // the slot's cargo cache stays warm for the one path every stage on it builds through
        const linked = linkTree(slotPath("tree", slot), process.cwd());
        if (linked) devCwd = linked;
        const configPath = join(out, "tauri.final.json");
        writeFileSync(configPath, JSON.stringify(tauriConfig(vitePort, linked ? process.cwd() : undefined), null, 2));
        devCmd = process.env.ARC_FINAL_DEV_CMD || `task dev:final -- --config "${configPath}"`;
        // inside the store, so it goes with it: nothing reads it after the run, and kept in ARC_FINAL_OUT it was ~76 MB
            // a round for the 30 days the engine keeps that dir
            const profile = join(store, "webview2-profile");
        mkdirSync(profile, { recursive: true });
        devEnv = finalAppEnv({ port, profile, target: slotPath("target", slot) });
    }
    // the dev app's output goes to a file so the last stdout line stays ours for the engine to read
    const logPath = join(out, "dev-app.log");
    const log = openSync(logPath, "a");
    console.log(`starting \`${devCmd}\` (${mode}) on :${port}, vite :${vitePort} (log: ${logPath})`);

    // stdin stays an open pipe: `task dev` exits when its stdin closes
    const dev = spawn(devCmd, {
        shell: true,
        cwd: devCwd,
        detached: process.platform !== "win32",
        stdio: ["pipe", log, log],
        env: {
            ...process.env,
            ...devEnv,
            // read by a debug build of the dev host (src-tauri/src/paths.rs), by sync:piartifacts and by browser-app.mjs
            ARC_DEV_DATA_DIR: store,
            ARC_DEV_NO_GLOBAL_INSTALL: "1",
            // the history file of every shell the app starts (the shell integration scripts read it): what a scenario
            // types stays in the store, out of the person's PSReadLine or zsh history
            ARC_SHELL_HISTORY: join(store, "shell-history.txt"),
            // the app's Claude Code dir: it lists, scans and resumes only the store's sessions, never the person's
            CLAUDE_CONFIG_DIR: finalClaudeDir(store),
            // the fake Bot API settings-telegram serves; the fresh store holds no bot token, so nothing else calls it
            ARC_TELEGRAM_API_BASE: process.env.ARC_TELEGRAM_API_BASE || "http://127.0.0.1:18765",
            // the fake Messages API settings-claude-account serves for the token check, so its fixture tokens are not sent to Anthropic
            ARC_CLAUDE_TOKEN_CHECK_URL: process.env.ARC_CLAUDE_TOKEN_CHECK_URL || "http://127.0.0.1:18766/v1/messages",
        },
    });
    // the slot's exe outlives a closed console, which takes every console process of the chain above it
    const slotExe = mode === "browser" ? undefined : join(slotPath("target", slot), "debug", DEV_EXE);
    let roots = [dev.pid];
    let watchdog = null;
    const stop = () => {
        // first, so it never acts on a PID freed by the stop below
        watchdog?.kill();
        stopDevTree(roots, slotExe);
        lock.close();
    };
    for (const sig of ["SIGINT", "SIGTERM"]) {
        process.on(sig, () => {
            stop();
            process.exit(1);
        });
    }
    // a killed stage runs no handler: on windows its dev command's shell dies with it and the rest of the chain keeps
    // running, so the watchdog is told the shell's children
    roots = await devRoots(dev.pid);
    watchdog = startWatchdog(process.pid, roots, slotExe);
    console.log(`watchdog ${watchdog.pid} stops the dev app (${roots.join(", ")}) if this stage is killed`);

    let code;
    let reason;
    const bootStart = Date.now();
    try {
        const up = await waitForCdp(port, dev, bootMs);
        // the build and the boot are most of a short Final: say how long they took, so a slow one shows in the log
        console.log(`dev app ${up ? "answered" : "gave up"} after ${Math.round((Date.now() - bootStart) / 1000)}s`);
        if (!up) {
            const said = lastLine(logPath);
            reason =
                (dev.exitCode === null
                    ? `dev app did not answer on :${port}`
                    : `dev app exited with code ${dev.exitCode} before answering on :${port}`) + (said ? `: ${said}` : "");
        } else {
            clearRunShots(SHOTS_DIR);
            // a second back, for a file system that stamps times coarsely; the folder was emptied just above
            const verifyStart = Date.now() - 1000;
            const first = failedLastRound(process.env.ARC_FINAL_PREV, scenarios.length ? scenarios : SCENARIOS.map((s) => s.name));
            code = await runVerify(port, scenarios, store, runId, command, out, first);
            const fresh = freshShots(SHOTS_DIR, verifyStart);
            // its reason line is printed already, but the store cleanup below may print after it; say it again last
            if (code === EXIT_UNVERIFIED) reason = `the dev app's code on :${vitePort} did not start, so no scenario ran`;
            if (code === EXIT_NOT_DRAWING) {
                // verify.mjs reported its run already, the scenarios it reached included: an end of ours would replace them
                runReporter = null;
                reason = `the Final app's page stopped drawing (under ${MIN_DRAW_FPS} frames a second: its window covered or minimized?), so the scenarios left were not run`;
            }
            if (mode === "browser" && code === 0) {
                const hostOnly = hostOnlyScenarios(SCENARIOS, scenarios);
                if (hostOnly.length) {
                    reason = `${hostOnly.join(", ")} need the Tauri host, which the browser app on ${process.platform} has not: run them on Windows`;
                }
            }
            if (!fresh && code !== 0 && !reason) {
                // verify.mjs ended before it wrote a manifest (it threw on attach, say): it judged no scenario, so this
                // is no failure a fix round could fix, and what the folder held is not this run's
                reason = `verify.mjs ended (exit ${code}) before it ran a scenario; its error is above`;
                code = EXIT_UNVERIFIED;
            }
            if (fresh) publishShots(SHOTS_DIR, out);
        }
    } finally {
        stop();
        dropStore(store, out);
    }
    if (reason) {
        // exit 0 with a reason is the browser app's host-only scenarios: verify.mjs already reported the run's real steps
        // (those scenarios as skips), and a second end carrying none would replace them with "no result"
        if (code === 0) runReporter = null;
        unverified(reason);
    }
    process.exit(code);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((e) => unverified(`final-verify: ${e?.message ?? e}`));
}
