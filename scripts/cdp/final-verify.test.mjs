import { execFile, spawn } from "node:child_process";
import {
    copyFileSync,
    existsSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readlinkSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
    BUILD_SLOTS,
    EXIT_UNVERIFIED,
    acquireBuildSlot,
    buildLockPath,
    clearLeftoverRoster,
    failedLastRound,
    finalManifest,
    finalOutDir,
    copyRunShots,
    finalAppEnv,
    finalClaudeDir,
    finalMode,
    hostOnlyScenarios,
    inUse,
    lastLine,
    linkTree,
    pickPort,
    pickVitePort,
    sweepStaleStores,
    tauriConfig,
    unlinkBuildJunctions,
    verifyEnv,
    writeFinalManifest,
} from "./final-verify.mjs";
import { SCENARIOS } from "./scenarios.mjs";

const SCRIPT = fileURLToPath(new URL("./final-verify.mjs", import.meta.url));

function listen(port, host = "127.0.0.1") {
    return new Promise((resolve, reject) => {
        const srv = createServer();
        srv.once("error", reject);
        srv.listen(port, host, () => resolve(srv));
    });
}

async function freePort() {
    const probe = await listen(0);
    const port = probe.address().port;
    await close(probe);
    return port;
}

const close = (srv) => new Promise((r) => srv.close(r));

// spawn the real CLI: the engine only sees the exit code and the last stdout line. It runs from an empty dir: the
// script unlinks the build links of its cwd, which would otherwise be the checkout running these tests. files are written
// into that dir first. The CLI reports its run to the agent's rail when WAVETERM_BLOCKID is set, so one inherited from the
// terminal these tests run in (an agent's) is dropped, as is a run id or command an outer Final passed down: only a test
// that gives blockId reports, and it reports to the wsh stand-in of its own env
function run(env, timeout = 30_000, { args = [], files = {}, blockId } = {}) {
    const cwd = mkdtempSync(join(tmpdir(), "final-cwd-"));
    for (const [name, text] of Object.entries(files)) {
        mkdirSync(dirname(join(cwd, name)), { recursive: true });
        writeFileSync(join(cwd, name), text);
    }
    env = { ...env };
    for (const key of ["WAVETERM_BLOCKID", "ARC_VERIFY_RUNID", "ARC_VERIFY_COMMAND"]) delete env[key];
    if (blockId) env.WAVETERM_BLOCKID = blockId;
    return new Promise((resolve) => {
        execFile(process.execPath, [SCRIPT, ...args], { env, cwd, timeout }, (err, stdout) => {
            rmSync(cwd, { recursive: true, force: true });
            const lines = stdout.trim().split(/\r?\n/);
            resolve({ code: err ? err.code : 0, killed: Boolean(err?.killed), last: lines[lines.length - 1] });
        });
    });
}

function alive(pid) {
    try {
        process.kill(pid, 0);
        return true;
    } catch {
        return false;
    }
}

// a killed process stays signalable until its parent reaps it, so give it a moment to go
async function gone(pid, ms) {
    const deadline = Date.now() + ms;
    while (alive(pid)) {
        if (Date.now() >= deadline) return false;
        await new Promise((r) => setTimeout(r, 50));
    }
    return true;
}

describe("pickPort", () => {
    it("skips a port another process holds", async () => {
        const held = await listen(0);
        const port = held.address().port;
        try {
            expect(await pickPort(port)).toBeGreaterThan(port);
        } finally {
            await close(held);
        }
    });

    it("returns the start port when it is free", async () => {
        const probe = await listen(0);
        const port = probe.address().port;
        await close(probe);
        expect(await pickPort(port)).toBe(port);
    });
});

describe("inUse", () => {
    // vite on windows listens on ::1 alone
    it.each(["127.0.0.1", "::1"])("sees a listener on %s", async (host) => {
        const held = await listen(0, host);
        try {
            expect(await inUse(held.address().port)).toBe(true);
        } finally {
            await close(held);
        }
    });

    it("is false for a port nobody listens on", async () => {
        expect(await inUse(await freePort())).toBe(false);
    });
});

// each test points LOCALAPPDATA at its own dir, so it never shares the build lock or a store with a real final stage
describe("final-verify.mjs", () => {
    let dir;
    afterEach(() => {
        // windows holds a killed exe's file for a moment after the process is gone
        if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
        dir = undefined;
    });

    // run by hand it came back unverified, exit 3, for want of a dir the engine was never going to read; it now writes
    // to a temp dir of its own (run 8ab6bd47 t-12)
    it("writes to ARC_FINAL_OUT when the engine set it, else to a new temp dir", () => {
        expect(finalOutDir({ ARC_FINAL_OUT: "/engine/out" }, () => "unused")).toEqual({ out: "/engine/out", made: false });
        let prefix = "";
        const made = finalOutDir({}, (p) => {
            prefix = p;
            return `${p}abc`;
        });
        expect(made).toEqual({ out: `${prefix}abc`, made: true });
        expect(basename(prefix)).toBe("arc-final-out-");
        expect(dirname(prefix)).toBe(tmpdir());
    });

    it("is unverified when the dev app never answers CDP, and stops the process it started", async () => {
        dir = mkdtempSync(join(tmpdir(), "final-verify-"));
        const pidFile = join(dir, "dev.pid");
        const fakeDev = join(dir, "fake-dev.cjs");
        writeFileSync(fakeDev, `require("fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nsetInterval(() => {}, 1000);\n`);

        const r = await run({
            ...process.env,
            LOCALAPPDATA: join(dir, "localappdata"),
            ARC_FINAL_OUT: join(dir, "out"),
            ARC_FINAL_BOOT_MS: "3000",
            ARC_FINAL_DEV_CMD: `node "${fakeDev}"`,
            ARC_FINAL_VITE_PORT: String(await freePort()),
        });

        expect(r.killed).toBe(false);
        expect(r.code).toBe(EXIT_UNVERIFIED);
        expect(r.last).toMatch(/^dev app did not answer on :\d+$/);
        expect(existsSync(pidFile)).toBe(true);
        expect(await gone(Number(readFileSync(pidFile, "utf8")), 5000)).toBe(true);
    }, 30_000);

    // starts the real CLI and leaves it running: resolves once it prints its watchdog line, with that watchdog's pid
    function startStage(env) {
        const cwd = mkdtempSync(join(tmpdir(), "final-cwd-"));
        env = { ...env };
        for (const key of ["WAVETERM_BLOCKID", "ARC_VERIFY_RUNID", "ARC_VERIFY_COMMAND"]) delete env[key];
        const child = spawn(process.execPath, [SCRIPT], { env, cwd, stdio: ["ignore", "pipe", "ignore"] });
        let out = "";
        const armed = new Promise((resolve, reject) => {
            child.stdout.on("data", (d) => {
                out += d;
                const m = out.match(/^watchdog (\d+) stops the dev app/m);
                if (m) resolve(Number(m[1]));
            });
            child.once("exit", (code) => reject(new Error(`the stage exited ${code} before its watchdog started:\n${out}`)));
        });
        return { child, cwd, armed };
    }

    async function readWhenWritten(file, ms) {
        const deadline = Date.now() + ms;
        while (!existsSync(file)) {
            if (Date.now() >= deadline) throw new Error(`${file} was never written`);
            await new Promise((r) => setTimeout(r, 50));
        }
        return JSON.parse(readFileSync(file, "utf8"));
    }

    // a stage killed outright (an Arc pause, a worker's tool timeout) runs no handler. On windows its dev command's shell
    // dies with it, and what the shell started kept running with the dev app (run de501e59 t-9, 4841c993 t-12)
    it("stops what its dev command started when the stage itself is killed", async () => {
        dir = mkdtempSync(join(tmpdir(), "final-verify-"));
        const pidFile = join(dir, "pids.json");
        const fakeDev = join(dir, "fake-dev.cjs");
        writeFileSync(
            fakeDev,
            `const kid = require("child_process").spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
require("fs").writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify({ dev: process.pid, kid: kid.pid }));
setInterval(() => {}, 1000);
`
        );
        const stage = startStage({
            ...process.env,
            LOCALAPPDATA: join(dir, "localappdata"),
            ARC_FINAL_OUT: join(dir, "out"),
            ARC_FINAL_BOOT_MS: "60000",
            ARC_FINAL_DEV_CMD: `node "${fakeDev}"`,
            ARC_FINAL_VITE_PORT: String(await freePort()),
        });
        try {
            const watchdog = await stage.armed;
            const { dev, kid } = await readWhenWritten(pidFile, 10_000);
            stage.child.kill("SIGKILL");
            expect(await gone(dev, 15_000)).toBe(true);
            expect(await gone(kid, 15_000)).toBe(true);
            expect(await gone(watchdog, 5_000)).toBe(true);
        } finally {
            stage.child.kill("SIGKILL");
            rmSync(stage.cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
        }
    }, 60_000);

    // an agent's terminal closing takes every console process of the chain, the stage and its dev command included, but
    // not wave-tauri, which has none: it kept running from the slot's target dir (run fbac552a t-6)
    it.skipIf(process.platform !== "win32")("stops the slot's exe when the stage and its dev command are both gone", async () => {
        dir = mkdtempSync(join(tmpdir(), "final-verify-"));
        const pidFile = join(dir, "pids.json");
        const fakeDev = join(dir, "fake-dev.cjs");
        // a copy of node under the slot exe's name, detached so nothing in the dev command's tree reaches it
        writeFileSync(
            fakeDev,
            `const fs = require("fs"), path = require("path");
const exe = path.join(process.env.CARGO_TARGET_DIR, "debug", "wave-tauri.exe");
fs.mkdirSync(path.dirname(exe), { recursive: true });
fs.copyFileSync(process.execPath, exe);
const app = require("child_process").spawn(exe, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore", windowsHide: true });
app.unref();
fs.writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify({ dev: process.pid, app: app.pid }));
setInterval(() => {}, 1000);
`
        );
        const stage = startStage({
            ...process.env,
            LOCALAPPDATA: join(dir, "localappdata"),
            ARC_FINAL_OUT: join(dir, "out"),
            ARC_FINAL_BOOT_MS: "60000",
            ARC_FINAL_DEV_CMD: `node "${fakeDev}"`,
            ARC_FINAL_VITE_PORT: String(await freePort()),
            ARC_FINAL_BROWSER: "0",
        });
        let app;
        let watchdog;
        try {
            watchdog = await stage.armed;
            let dev;
            ({ dev, app } = await readWhenWritten(pidFile, 20_000));
            stage.child.kill("SIGKILL");
            process.kill(dev, "SIGKILL");
            expect(await gone(app, 20_000)).toBe(true);
        } finally {
            stage.child.kill("SIGKILL");
            if (app && alive(app)) process.kill(app, "SIGKILL");
            // it is still matching the exe when the app goes; the exe's dir is removed after the test
            if (watchdog) await gone(watchdog, 10_000);
            rmSync(stage.cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
            // the copied exe's file can stay locked for seconds after its process is gone, with nothing running from it
            // (a scan of a freshly written exe): a temp dir left behind is not this test's failure
            try {
                rmSync(dir, { recursive: true, force: true, maxRetries: 50, retryDelay: 200 });
            } catch {
                // left to the os's temp cleanup
            }
            dir = undefined;
        }
    }, 60_000);

    // stands in for the dev app: serves CDP's /json/list on the port the stage gave it, listing pages (a JSON array)
    function fakeCdpApp(dir, pages) {
        const file = join(dir, "fake-cdp-app.cjs");
        writeFileSync(
            file,
            `const port = Number(/--remote-debugging-port=(\\d+)/.exec(process.env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS)[1]);
require("http").createServer((req, res) => res.end(${JSON.stringify(JSON.stringify(pages))})).listen(port, "127.0.0.1");
`
        );
        return file;
    }

    // CDP answers before WebView2 lists the main page; verify.mjs attaching then threw "no arcterm page" (run e690b339)
    it("waits for the app's main page, not only for CDP to answer", async () => {
        dir = mkdtempSync(join(tmpdir(), "final-verify-"));
        const fakeDev = fakeCdpApp(dir, [{ type: "page", url: "about:blank" }]);
        const r = await run({
            ...process.env,
            LOCALAPPDATA: join(dir, "localappdata"),
            ARC_FINAL_OUT: join(dir, "out"),
            ARC_FINAL_BOOT_MS: "3000",
            ARC_FINAL_DEV_CMD: `node "${fakeDev}"`,
            ARC_FINAL_VITE_PORT: String(await freePort()),
            ARC_FINAL_BROWSER: "0",
        });
        expect(r.code).toBe(EXIT_UNVERIFIED);
        expect(r.last).toMatch(/^dev app did not answer on :\d+$/);
    }, 30_000);

    // run e690b339's Final round 2: verify.mjs threw before its first write, and the cdp-shots/ round 1 left in the tree
    // was published as round 2's result, its failed step with it
    it("is unverified when verify.mjs ran no scenario, and never publishes the shots an earlier run left", async () => {
        dir = mkdtempSync(join(tmpdir(), "final-verify-"));
        const out = join(dir, "out");
        // listed, so the stage runs verify.mjs, whose attach then fails on the socket nothing serves
        const fakeDev = fakeCdpApp(dir, [{ type: "page", url: "http://localhost:5175/", webSocketDebuggerUrl: "ws://127.0.0.1:9/page" }]);
        const stale = [{ name: "chat-calm-work", files: ["chat-calm-work.png"], steps: [{ step: "8. stale", state: "fail" }] }];
        const r = await run(
            {
                ...process.env,
                LOCALAPPDATA: join(dir, "localappdata"),
                ARC_FINAL_OUT: out,
                ARC_FINAL_BOOT_MS: "10000",
                ARC_FINAL_DEV_CMD: `node "${fakeDev}"`,
                ARC_FINAL_VITE_PORT: String(await freePort()),
                ARC_FINAL_BROWSER: "0",
            },
            60_000,
            { files: { "cdp-shots/shots.json": JSON.stringify(stale), "cdp-shots/chat-calm-work.png": "old" } }
        );
        expect(r.code).toBe(EXIT_UNVERIFIED);
        expect(r.last).toMatch(/^verify\.mjs ended \(exit \d+\) before it ran a scenario/);
        expect(existsSync(join(out, "shots.json"))).toBe(false);
        expect(existsSync(join(out, "cdp-shots"))).toBe(false);
    }, 60_000);

    // a dev app is running on the vite port most of the time here: the final one takes another port, and builds
    // and stores everything where the running one cannot see it
    it("starts the dev app on its own vite port, target dir, store and no global install", async () => {
        dir = mkdtempSync(join(tmpdir(), "final-verify-"));
        const out = join(dir, "out");
        const envFile = join(dir, "env.json");
        const fakeDev = join(dir, "fake-dev.cjs");
        // stands in for the dev app: records its env and the settings its store holds at start, and writes a log into the store
        writeFileSync(
            fakeDev,
            `const fs = require("fs"), path = require("path");
const settingsFile = path.join(process.env.ARC_DEV_DATA_DIR, "config", "settings.json");
const settings = fs.existsSync(settingsFile) ? fs.readFileSync(settingsFile, "utf8") : null;
fs.writeFileSync(${JSON.stringify(envFile)}, JSON.stringify({ ...process.env, FAKE_DEV_CWD: process.cwd(), FAKE_DEV_SETTINGS: settings }));
const data = path.join(process.env.ARC_DEV_DATA_DIR, "data");
fs.mkdirSync(data, { recursive: true });
fs.writeFileSync(path.join(data, "waveapp.log"), "boot log");
`
        );
        const held = await listen(0, "::1");
        const heldPort = held.address().port;
        try {
            // no ARC_FINAL_BOOT_MS: the stage's wait ends on the fake's exit, which the last line reads. A 3 s boot
            // raced that exit: on windows the boot is counted from when the stage first sees the fake's node.exe, and a
            // loaded machine took seconds more to run the fake, so the wait could end first, as "did not answer" (chunk 43)
            const r = await run({
                ...process.env,
                LOCALAPPDATA: join(dir, "localappdata"),
                ARC_FINAL_OUT: out,
                ARC_FINAL_DEV_CMD: `node "${fakeDev}"`,
                ARC_FINAL_VITE_PORT: String(heldPort),
                ARC_FINAL_BROWSER: "0",
            });
            expect(r.code).toBe(EXIT_UNVERIFIED);
            expect(r.last).toMatch(/^dev app exited with code 0 before answering on :\d+$/);
        } finally {
            await close(held);
        }

        const cfg = JSON.parse(readFileSync(join(out, "tauri.final.json"), "utf8"));
        const port = Number(new URL(cfg.build.devUrl).port);
        expect(port).toBeGreaterThan(heldPort);
        expect(cfg.build.beforeDevCommand.script).toContain(`--port ${port} --strictPort`);
        // the dev command builds through the slot's link to the tree, and vite stays in the tree's own path
        // (the tree is the temp dir run() starts the script in)
        expect(basename(cfg.build.beforeDevCommand.cwd)).toMatch(/^final-cwd-/);

        const env = JSON.parse(readFileSync(envFile, "utf8"));
        const base = join(dir, "localappdata", "arc-final");
        // a junction lstats as a symlink in Node, so the link check holds on every platform
        expect(lstatSync(join(base, "tree")).isSymbolicLink()).toBe(true);
        if (process.platform === "win32") {
            // process.cwd() is the junction's own path there
            expect(env.FAKE_DEV_CWD).toBe(join(base, "tree"));
        } else {
            // a posix process.cwd() is the physical path (and macOS's tmpdir is itself a /var -> /private/var link), so
            // the dev command's cwd reads as the tree's real path: compare real paths. The tree (run()'s temp dir) is
            // gone by now, so the link dangles: read it, don't follow it.
            const target = readlinkSync(join(base, "tree"));
            expect(basename(target)).toBe(basename(env.FAKE_DEV_CWD));
            expect(realpathSync(dirname(target))).toBe(realpathSync(dirname(env.FAKE_DEV_CWD)));
        }
        expect(env.CARGO_TARGET_DIR).toBe(join(base, "target"));
        // wavesrv binds <store>/data/wave.sock, and windows caps a unix socket path at 108 bytes: measured on the
        // real base, since this test's base sits under a longer temp dir
        expect(dirname(env.ARC_DEV_DATA_DIR)).toBe(join(base, "stores"));
        const realBase = join(process.env.LOCALAPPDATA || join(homedir(), ".cache"), "arc-final");
        expect(join(realBase, "stores", basename(env.ARC_DEV_DATA_DIR), "data", "wave.sock").length).toBeLessThan(108);
        expect(existsSync(env.ARC_DEV_DATA_DIR)).toBe(false);
        expect(readFileSync(join(out, "waveapp.log"), "utf8")).toBe("boot log");
        expect(env.ARC_DEV_NO_GLOBAL_INSTALL).toBe("1");
        // the store starts with the storage nudge off, so its once-a-day toast lands in no scenario (chunk 44)
        expect(JSON.parse(env.FAKE_DEV_SETTINGS)).toEqual({ "storage:nudgegb": 0 });
        // what a scenario types into a shell goes to the store's history file, not the person's
        expect(env.ARC_SHELL_HISTORY).toBe(join(env.ARC_DEV_DATA_DIR, "shell-history.txt"));
        // the profile lives in the store, so dropping the store drops it
        expect(env.WEBVIEW2_USER_DATA_FOLDER).toBe(join(env.ARC_DEV_DATA_DIR, "webview2-profile"));
        expect(existsSync(join(out, "webview2-profile"))).toBe(false);
        // a covered or minimized Final window keeps drawing, so its screenshots get a frame
        expect(env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS).toContain("CalculateNativeWinOcclusion");
        expect(env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS).toContain("--disable-backgrounding-occluded-windows");
        expect(env.ARC_KEEP_PAGE_SHOWN).toBe("1");
    });

    it("in browser mode starts dev:browser's stand-in on its own CDP and vite ports and store, with no tauri config", async () => {
        dir = mkdtempSync(join(tmpdir(), "final-verify-"));
        const out = join(dir, "out");
        const envFile = join(dir, "env.json");
        const fakeDev = join(dir, "fake-dev.cjs");
        writeFileSync(fakeDev, `require("fs").writeFileSync(${JSON.stringify(envFile)}, JSON.stringify(process.env));\n`);
        const vitePort = await freePort();
        const r = await run({
            ...process.env,
            LOCALAPPDATA: join(dir, "localappdata"),
            ARC_FINAL_OUT: out,
            ARC_FINAL_BOOT_MS: "3000",
            ARC_FINAL_DEV_CMD: `node "${fakeDev}"`,
            ARC_FINAL_VITE_PORT: String(vitePort),
            ARC_FINAL_BROWSER: "1",
            // what an installed arcterm leaves in every shell it starts
            WEBVIEW2_USER_DATA_FOLDER: join(dir, "inherited-profile"),
            WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9333",
        });
        expect(r.code).toBe(EXIT_UNVERIFIED);
        const env = JSON.parse(readFileSync(envFile, "utf8"));
        expect(env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS).toBeUndefined();
        expect(Number(env.ARC_BROWSER_CDP_PORT)).toBeGreaterThan(0);
        expect(Number(env.ARC_BROWSER_VITE_PORT)).toBeGreaterThanOrEqual(vitePort);
        expect(dirname(env.ARC_DEV_DATA_DIR)).toBe(join(dir, "localappdata", "arc-final", "stores"));
        expect(env.ARC_DEV_NO_GLOBAL_INSTALL).toBe("1");
        expect(env.WEBVIEW2_USER_DATA_FOLDER).toBeUndefined();
        expect(existsSync(join(out, "tauri.final.json"))).toBe(false);
    });

    it("ends with the dev app's own last line when it exits before answering", async () => {
        dir = mkdtempSync(join(tmpdir(), "final-verify-"));
        const fakeDev = join(dir, "fake-dev.cjs");
        // a real Final runs it through Task, which writes its own failure line after the reason
        writeFileSync(
            fakeDev,
            `console.log("starting");\nconsole.log("no Chrome found: install Google Chrome or set CHROME_PATH");\nconsole.error('task: Failed to run task "dev:browser": exit status 1');\nprocess.exit(1);\n`
        );
        const r = await run({
            ...process.env,
            LOCALAPPDATA: join(dir, "localappdata"),
            ARC_FINAL_OUT: join(dir, "out"),
            ARC_FINAL_BOOT_MS: "3000",
            ARC_FINAL_DEV_CMD: `node "${fakeDev}"`,
            ARC_FINAL_VITE_PORT: String(await freePort()),
            ARC_FINAL_BROWSER: "1",
        });
        expect(r.code).toBe(EXIT_UNVERIFIED);
        expect(r.last).toMatch(/^dev app exited with code 1 before answering on :\d+: no Chrome found: install Google Chrome or set CHROME_PATH$/);
    });

    // A wsh stand-in: node itself under wsh's name, in a bin dir. `wsh verify report` then makes node run the file `verify`
    // of the working directory (the CLI's: run() writes it there), which appends the report it reads on stdin to a file
    function fakeWsh(parent) {
        const bin = join(parent, "bin");
        mkdirSync(bin, { recursive: true });
        copyFileSync(process.execPath, join(bin, process.platform === "win32" ? "wsh.exe" : "wsh"));
        const reports = join(parent, "reports.jsonl");
        const verify = `let s = "";
process.stdin.on("data", (d) => (s += d));
process.stdin.on("end", () => require("fs").appendFileSync(${JSON.stringify(reports)}, s.trim() + "\\n"));
`;
        return { bin, files: { verify }, read: () => readFileSync(reports, "utf8").trim().split("\n").map((l) => JSON.parse(l)) };
    }

    // a dev app that starts and never answers CDP, so the Final ends unverified after ARC_FINAL_BOOT_MS
    async function neverAnswers(parent, extra) {
        const fakeDev = join(parent, "fake-dev.cjs");
        writeFileSync(fakeDev, "setInterval(() => {}, 1000);\n");
        return {
            ...process.env,
            LOCALAPPDATA: join(parent, "localappdata"),
            ARC_FINAL_OUT: join(parent, "out"),
            ARC_FINAL_BOOT_MS: "3000",
            ARC_FINAL_DEV_CMD: `node "${fakeDev}"`,
            ARC_FINAL_VITE_PORT: String(await freePort()),
            ...extra,
        };
    }

    it("reports its run to the agent's rail: start before the app, then an end with the reason it was unverified", async () => {
        dir = mkdtempSync(join(tmpdir(), "final-verify-"));
        const wsh = fakeWsh(dir);
        const r = await run(await neverAnswers(dir, { WAVETERM_WSHBINDIR: wsh.bin }), 30_000, {
            args: ["surface-smoke"],
            files: wsh.files,
            blockId: "blk-1",
        });
        expect(r.code).toBe(EXIT_UNVERIFIED);
        expect(r.last).toMatch(/^dev app did not answer on :\d+$/);

        const docs = wsh.read();
        expect(docs.map((d) => d.phase)).toEqual(["start", "end"]);
        expect(docs[1].runid).toBe(docs[0].runid);
        expect(docs[0].runid).toMatch(/^[0-9a-f-]{36}$/);
        expect(docs[0].command).toBe("node scripts/cdp/final-verify.mjs surface-smoke");
        expect(docs[0].scenarios).toEqual([{ name: "surface-smoke", files: [], steps: [], done: false }]);
        // the reason is the line the engine reads, and no scenario got a step: the Verify tile reads it as no result
        expect(docs[1].reason).toBe(r.last);
        expect(docs[1].scenarios).toEqual([{ name: "surface-smoke", files: [], steps: [], done: false }]);
    }, 30_000);

    it("names every scenario when none is asked for, and reports nothing outside an agent's terminal", async () => {
        dir = mkdtempSync(join(tmpdir(), "final-verify-"));
        const wsh = fakeWsh(dir);
        const env = await neverAnswers(dir, { WAVETERM_WSHBINDIR: wsh.bin });
        expect((await run(env, 30_000, { files: wsh.files })).code).toBe(EXIT_UNVERIFIED);
        expect(existsSync(join(dir, "reports.jsonl"))).toBe(false);

        rmSync(join(dir, "out"), { recursive: true, force: true });
        expect((await run(env, 30_000, { files: wsh.files, blockId: "blk-1" })).code).toBe(EXIT_UNVERIFIED);
        const docs = wsh.read();
        expect(docs[0].command).toBe("node scripts/cdp/final-verify.mjs");
        expect(docs[0].scenarios.map((s) => s.name)).toEqual(SCENARIOS.map((s) => s.name));
    }, 60_000);

    it("still ends with the reason as its last line, and exit 3, when wsh cannot be reached", async () => {
        dir = mkdtempSync(join(tmpdir(), "final-verify-"));
        const r = await run(await neverAnswers(dir, { WAVETERM_WSHBINDIR: join(dir, "no-such-bin") }), 30_000, { blockId: "blk-1" });
        expect(r.code).toBe(EXIT_UNVERIFIED);
        expect(r.last).toMatch(/^dev app did not answer on :\d+$/);
    }, 30_000);
});

describe("finalMode", () => {
    it("runs WebView2 on windows and the browser app elsewhere, unless ARC_FINAL_BROWSER says", () => {
        expect(finalMode("win32", {})).toBe("tauri");
        expect(finalMode("darwin", {})).toBe("browser");
        expect(finalMode("linux", {})).toBe("browser");
        expect(finalMode("darwin", { ARC_FINAL_BROWSER: "0" })).toBe("tauri");
        expect(finalMode("win32", { ARC_FINAL_BROWSER: "1" })).toBe("browser");
    });
});

describe("finalAppEnv", () => {
    const base = { port: 9230, profile: "P", target: "T" };
    it("opens the Tauri app's window off screen, with its page kept shown", () => {
        const env = finalAppEnv({ ...base, env: {} });
        expect(env.ARC_WINDOW_OFFSCREEN).toBe("1");
        expect(env.ARC_KEEP_PAGE_SHOWN).toBe("1");
        expect(env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS).toContain("--remote-debugging-port=9230");
        expect(env.WEBVIEW2_USER_DATA_FOLDER).toBe("P");
        expect(env.CARGO_TARGET_DIR).toBe("T");
    });
    it("puts it on a screen when ARC_FINAL_SHOW_WINDOW=1", () => {
        expect(finalAppEnv({ ...base, env: { ARC_FINAL_SHOW_WINDOW: "1" } }).ARC_WINDOW_OFFSCREEN).toBe("0");
    });
});

describe("hostOnlyScenarios", () => {
    const list = [{ name: "a" }, { name: "b", host: true }, { name: "c", host: true }];
    it("names the chosen scenarios that need the Tauri host, every one when none is chosen", () => {
        expect(hostOnlyScenarios(list, ["a", "b"])).toEqual(["b"]);
        expect(hostOnlyScenarios(list, [])).toEqual(["b", "c"]);
        expect(hostOnlyScenarios(list, ["a"])).toEqual([]);
    });
    it("marks notify-toast, which drives the host's IPC itself", () => {
        expect(hostOnlyScenarios(SCENARIOS, ["notify-toast", "surface-smoke"])).toEqual(["notify-toast"]);
    });
});

describe("verifyEnv", () => {
    it("gives verify.mjs the dev app's port and its own store, over a process-wide ARC_DEV_DATA_DIR", () => {
        const env = verifyEnv(9301, "C:/short/store", "run-1", "node scripts/cdp/final-verify.mjs a", "C:/out", {
            PATH: "p",
            ARC_DEV_DATA_DIR: "C:/the/persons/own/dev/app",
        });
        expect(env).toMatchObject({ PATH: "p", CDP_PORT: "9301", ARC_DEV_DATA_DIR: "C:/short/store" });
        // verify.mjs saves its progress there after each scenario, so a Final killed at its time limit shows how far it got
        expect(env.ARC_VERIFY_OUT).toBe("C:/out");
    });

    it("hands verify.mjs this Final's run id and command, over any the environment already holds", () => {
        const env = verifyEnv(9301, "C:/short/store", "run-1", "node scripts/cdp/final-verify.mjs a", "C:/out", {
            ARC_VERIFY_RUNID: "an-outer-run",
            ARC_VERIFY_COMMAND: "an outer command",
        });
        expect(env.ARC_VERIFY_RUNID).toBe("run-1");
        expect(env.ARC_VERIFY_COMMAND).toBe("node scripts/cdp/final-verify.mjs a");
    });

    // the app reads its Claude sessions from there, so a scenario's seeded transcript must land there too, and the
    // person's own sessions never list in the Final app (run 8d84477f resumed its own lead session inside it)
    it("gives verify.mjs the app's own Claude config dir, inside the store, over any the environment holds", () => {
        const env = verifyEnv(9301, "C:/short/store", "run-1", "node scripts/cdp/final-verify.mjs a", "C:/out", {
            CLAUDE_CONFIG_DIR: "C:/Users/me/.claude",
        });
        expect(env.CLAUDE_CONFIG_DIR).toBe(finalClaudeDir("C:/short/store"));
        expect(finalClaudeDir("C:/short/store")).toBe(join("C:/short/store", "claude"));
    });
});

describe("lastLine", () => {
    it("is the last non-empty line that is not Task's own, or empty when the file is missing", () => {
        const d = mkdtempSync(join(tmpdir(), "last-line-"));
        try {
            writeFileSync(join(d, "log"), 'one\r\ntwo\ntask: Failed to run task "dev:browser": exit status 1\n\n');
            expect(lastLine(join(d, "log"))).toBe("two");
            expect(lastLine(join(d, "missing"))).toBe("");
        } finally {
            rmSync(d, { recursive: true, force: true });
        }
    });
});

describe("linkTree", () => {
    it("points the link at each tree in turn, and never touches a real directory in its place", () => {
        const d = mkdtempSync(join(tmpdir(), "link-tree-"));
        try {
            const a = join(d, "a");
            const b = join(d, "b");
            mkdirSync(a);
            mkdirSync(b);
            writeFileSync(join(a, "f"), "a");
            writeFileSync(join(b, "f"), "b");
            const link = join(d, "tree");
            expect(linkTree(link, a)).toBe(link);
            expect(readFileSync(join(link, "f"), "utf8")).toBe("a");
            expect(linkTree(link, b)).toBe(link);
            expect(readFileSync(join(link, "f"), "utf8")).toBe("b");
            // replacing the link left the tree it pointed at whole
            expect(readFileSync(join(a, "f"), "utf8")).toBe("a");

            const real = join(d, "real");
            mkdirSync(real);
            writeFileSync(join(real, "keep"), "x");
            expect(linkTree(real, a)).toBe(null);
            expect(readFileSync(join(real, "keep"), "utf8")).toBe("x");
        } finally {
            rmSync(d, { recursive: true, force: true });
        }
    });
});

describe("tauriConfig", () => {
    it("runs vite in the tree's own path when the dev command runs through the link", () => {
        expect(tauriConfig(5175).build.beforeDevCommand).toBe(
            "npx vite --config frontend/tauri/vite.config.ts --port 5175 --strictPort"
        );
        expect(tauriConfig(5175, "D:\\tree").build).toEqual({
            devUrl: "http://localhost:5175",
            beforeDevCommand: {
                script: "npx vite --config frontend/tauri/vite.config.ts --port 5175 --strictPort",
                cwd: "D:\\tree",
                wait: false,
            },
        });
    });
});

// a final stage runs the exe it builds in its slot's cargo target dir, so stages overlap only on different slots
describe("final-verify.mjs build slots", () => {
    let dir;
    afterEach(() => {
        if (dir) rmSync(dir, { recursive: true, force: true });
        dir = undefined;
    });

    // a dev app that logs its start and end to a shared file, records its env in its out dir and exits after holdMs, or,
    // given peers, as soon as that many dev apps have started (holdMs then caps the wait): a fixed hold made two stages
    // started together read as one after the other when a loaded machine took longer than it to start the second
    function fakeDevEnv(name, logFile, holdMs, peers = 0) {
        const fakeDev = join(dir, "fake-dev.cjs");
        writeFileSync(
            fakeDev,
            `const fs = require("fs"), path = require("path");
const log = ${JSON.stringify(logFile)}, until = Date.now() + ${holdMs}, peers = ${peers};
fs.appendFileSync(log, "start\\n");
fs.writeFileSync(path.join(process.env.ARC_FINAL_OUT, "env.json"), JSON.stringify(process.env));
const started = () => fs.readFileSync(log, "utf8").split("start").length - 1;
const tick = () => {
    if (Date.now() >= until || (peers && started() >= peers)) fs.appendFileSync(log, "end\\n");
    else setTimeout(tick, 20);
};
setTimeout(tick, peers ? 0 : ${holdMs});
`
        );
        return {
            ...process.env,
            LOCALAPPDATA: join(dir, "localappdata"),
            ARC_FINAL_OUT: join(dir, name),
            // past the longest hold: the fake must exit, not be given up on
            ARC_FINAL_BOOT_MS: "60000",
            ARC_FINAL_DEV_CMD: `node "${fakeDev}"`,
            // these stages read the tauri config, which only the tauri mode writes, and Final picks the browser app off Windows
            ARC_FINAL_BROWSER: "0",
        };
    }

    // node cuts a unix socket path past sun_path (104 bytes on macOS) instead of failing, so the lock file would not
    // be where the stale-socket probe and drop look for it
    it("keeps the posix lock path within a socket path, and the windows lock a named pipe", () => {
        const long = join(tmpdir(), "x".repeat(120), "arc-final");
        const posix = buildLockPath(long, 0, "darwin");
        expect(Buffer.byteLength(posix)).toBeLessThanOrEqual(104);
        expect(buildLockPath(long, 0, "linux")).toBe(posix);
        expect(posix).toMatch(/arc-final-build-[0-9a-f]{8}\.sock$/);
        const short = join("/home/u", ".cache", "arc-final");
        const inBase = buildLockPath(short, 0, "linux");
        expect(dirname(inBase)).toBe(short);
        expect(basename(inBase)).toMatch(/^build-[0-9a-f]{8}\.sock$/);
        expect(buildLockPath(long, 0, "win32")).toMatch(/^\\\\\.\\pipe\\arc-final-build-[0-9a-f]{8}$/);
    });

    function makeBase() {
        dir = mkdtempSync(join(tmpdir(), "final-lock-"));
        const base = join(dir, "localappdata", "arc-final");
        mkdirSync(base, { recursive: true });
        return base;
    }

    // takes every free slot, as that many running stages would
    async function holdSlots(base, count) {
        const held = [];
        for (let i = 0; i < count; i++) held.push((await acquireBuildSlot(base, 0)).lock);
        return held;
    }

    // each stage gets 60 s: these tests run in a full Verify, beside the Go suites, where two node processes that each
    // start a third took past the 30 s they had
    async function runTwo(logFile, holdMs, peers) {
        const stages = await Promise.all(
            ["out-a", "out-b"].map((name) => run(fakeDevEnv(name, logFile, holdMs, peers), 60_000))
        );
        for (const r of stages) {
            expect(r.code).toBe(EXIT_UNVERIFIED);
            expect(r.last).toMatch(/^dev app exited with code 0 before answering on :\d+$/);
        }
        return readFileSync(logFile, "utf8").trim().split(/\r?\n/);
    }

    it("runs two final stages at once, each on its own target dir, stores and ports", async () => {
        makeBase();
        // each dev app waits for the other to start, up to 20 s: stages kept apart would end the first before the second
        expect(await runTwo(join(dir, "dev.log"), 20_000, 2)).toEqual(["start", "start", "end", "end"]);

        const read = (name, file) => JSON.parse(readFileSync(join(dir, name, file), "utf8"));
        const [a, b] = ["out-a", "out-b"].map((name) => ({
            env: read(name, "env.json"),
            devUrl: read(name, "tauri.final.json").build.devUrl,
        }));
        expect(a.env.CARGO_TARGET_DIR).not.toBe(b.env.CARGO_TARGET_DIR);
        expect(dirname(a.env.ARC_DEV_DATA_DIR)).not.toBe(dirname(b.env.ARC_DEV_DATA_DIR));
        expect(a.env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS).not.toBe(b.env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS);
        expect(a.devUrl).not.toBe(b.devUrl);
    }, 130_000);

    it("runs two final stages one after the other when one slot is free", async () => {
        const base = makeBase();
        const first = await acquireBuildSlot(base, 0);
        const held = await holdSlots(base, BUILD_SLOTS - 1);
        await close(first.lock);
        try {
            expect(await runTwo(join(dir, "dev.log"), 1500)).toEqual(["start", "end", "start", "end"]);
        } finally {
            await Promise.all(held.map(close));
        }
    }, 130_000);

    it("is unverified when other final stages keep every slot past the wait", async () => {
        const base = makeBase();
        const held = await holdSlots(base, BUILD_SLOTS);
        try {
            expect(await acquireBuildSlot(base, 0)).toBeNull();
            const r = await run({ ...fakeDevEnv("out", join(dir, "dev.log"), 0), ARC_FINAL_LOCK_WAIT_MS: "1500" });
            expect(r.code).toBe(EXIT_UNVERIFIED);
            expect(r.last).toBe("other final stages held every build slot for 2s");
            expect(existsSync(join(dir, "dev.log"))).toBe(false);
        } finally {
            await Promise.all(held.map(close));
        }
    });

    it("is free once the stage holding it is killed", async () => {
        const base = makeBase();
        const holder = spawn(process.execPath, [
            "-e",
            `require("net").createServer().listen(${JSON.stringify(buildLockPath(base))}, () => console.log("held"));`,
        ]);
        await new Promise((resolve) => holder.stdout.once("data", resolve));
        expect(await acquireBuildSlot(base, 0, 1)).toBeNull();
        holder.kill("SIGKILL");
        await new Promise((resolve) => holder.once("exit", resolve));

        const held = await acquireBuildSlot(base, 5000, 1);
        expect(held).toEqual({ slot: 0, lock: expect.anything() });
        await close(held.lock);
    });

    // run dca34385: a worker started its own dev app with slot 0's target dir, so the next stage on slot 0 got the lock
    // and cargo then could not replace the exe that app ran
    it.skipIf(process.platform !== "win32")("skips a slot whose exe a dev app started without the lock is running", async () => {
        const base = makeBase();
        const exe = join(base, "target", "debug", "wave-tauri.exe");
        mkdirSync(dirname(exe), { recursive: true });
        copyFileSync(process.execPath, exe);
        const app = spawn(exe, ["-e", `console.log("up"); setTimeout(() => {}, 30000);`]);
        await new Promise((resolve) => app.stdout.once("data", resolve));
        try {
            const held = await acquireBuildSlot(base, 0);
            expect(held.slot).toBe(1);
            await close(held.lock);
        } finally {
            app.kill("SIGKILL");
            await new Promise((resolve) => app.once("exit", resolve));
        }
        const held = await acquireBuildSlot(base, 0);
        expect(held.slot).toBe(0);
        await close(held.lock);
    });
});

describe("pickVitePort", () => {
    it("skips a port a dev app holds on ::1 alone", async () => {
        const held = await listen(0, "::1");
        const port = held.address().port;
        try {
            expect(await pickVitePort(port)).toBeGreaterThan(port);
        } finally {
            await close(held);
        }
    });
});

describe("unlinkBuildJunctions", () => {
    let dir;
    afterEach(() => {
        if (dir) rmSync(dir, { recursive: true, force: true });
        dir = undefined;
    });

    it("removes the build-output links and leaves what they point at", () => {
        dir = mkdtempSync(join(tmpdir(), "final-junctions-"));
        const main = join(dir, "main");
        const tree = join(dir, "tree");
        for (const rel of ["dist/bin", "src-tauri/target"]) {
            mkdirSync(join(main, rel), { recursive: true });
            writeFileSync(join(main, rel, "keep.txt"), "x");
            mkdirSync(join(tree, rel, ".."), { recursive: true });
            symlinkSync(join(main, rel), join(tree, rel), "junction");
        }
        mkdirSync(join(tree, "node_modules"));

        unlinkBuildJunctions(tree);

        for (const rel of ["dist/bin", "src-tauri/target"]) {
            expect(existsSync(join(tree, rel))).toBe(false);
            expect(existsSync(join(main, rel, "keep.txt"))).toBe(true);
        }
        expect(existsSync(join(tree, "node_modules"))).toBe(true);
    });

    // the person's own link: src-tauri/target moved to another drive (2026-12-29), which a Final run by hand there removed
    it("leaves the main checkout's own links alone", () => {
        dir = mkdtempSync(join(tmpdir(), "final-junctions-"));
        const main = join(dir, "main");
        const elsewhere = join(dir, "other-drive");
        mkdirSync(join(main, ".git"), { recursive: true });
        mkdirSync(join(main, "src-tauri"));
        mkdirSync(elsewhere);
        symlinkSync(elsewhere, join(main, "src-tauri", "target"), "junction");

        unlinkBuildJunctions(main);

        expect(existsSync(join(main, "src-tauri", "target"))).toBe(true);
    });

    it("removes the links of a linked worktree, whose .git is a file", () => {
        dir = mkdtempSync(join(tmpdir(), "final-junctions-"));
        const main = join(dir, "main");
        const tree = join(dir, "tree");
        mkdirSync(main);
        mkdirSync(join(tree, "src-tauri"), { recursive: true });
        writeFileSync(join(tree, ".git"), "gitdir: elsewhere");
        symlinkSync(main, join(tree, "src-tauri", "target"), "junction");

        unlinkBuildJunctions(tree);

        expect(existsSync(join(tree, "src-tauri", "target"))).toBe(false);
    });

    it("leaves a real directory alone", () => {
        dir = mkdtempSync(join(tmpdir(), "final-junctions-"));
        mkdirSync(join(dir, "dist", "bin"), { recursive: true });
        writeFileSync(join(dir, "dist", "bin", "wavesrv.x64.exe"), "x");
        unlinkBuildJunctions(dir);
        expect(existsSync(join(dir, "dist", "bin", "wavesrv.x64.exe"))).toBe(true);
    });
});

describe("clearLeftoverRoster", () => {
    let dir;
    afterEach(() => {
        if (dir) rmSync(dir, { recursive: true, force: true });
        dir = undefined;
    });
    const fixtureIn = (root) => join(root, "public", "cockpit-fixtures", "active.json");
    function treeWithRoster() {
        dir = mkdtempSync(join(tmpdir(), "final-roster-"));
        mkdirSync(join(dir, "public", "cockpit-fixtures"), { recursive: true });
        writeFileSync(fixtureIn(dir), "[]");
        return dir;
    }

    it("removes a roster fixture the engine's Final finds in the tree, and says so", () => {
        const root = treeWithRoster();
        const lines = [];
        expect(clearLeftoverRoster(root, true, (l) => lines.push(l))).toBe(true);
        expect(existsSync(fixtureIn(root))).toBe(false);
        expect(lines).toHaveLength(1);
        expect(lines[0]).toContain("leftover roster fixture");
    });

    it("leaves the file alone by hand, where a developer may have put it there", () => {
        const root = treeWithRoster();
        const lines = [];
        expect(clearLeftoverRoster(root, false, (l) => lines.push(l))).toBe(false);
        expect(existsSync(fixtureIn(root))).toBe(true);
        expect(lines).toEqual([]);
    });

    it("does nothing, and logs nothing, when the tree holds none", () => {
        dir = mkdtempSync(join(tmpdir(), "final-roster-"));
        const lines = [];
        expect(clearLeftoverRoster(dir, true, (l) => lines.push(l))).toBe(false);
        expect(lines).toEqual([]);
    });

    it("keeps the rest of the fixtures dir", () => {
        const root = treeWithRoster();
        writeFileSync(join(root, "public", "cockpit-fixtures", "other.json"), "[]");
        clearLeftoverRoster(root, true, () => {});
        expect(existsSync(join(root, "public", "cockpit-fixtures", "other.json"))).toBe(true);
    });
});

describe("sweepStaleStores", () => {
    let dir;
    afterEach(() => {
        if (dir) rmSync(dir, { recursive: true, force: true });
        dir = undefined;
    });

    it("drops every store a killed or half-cleaned stage left", () => {
        dir = mkdtempSync(join(tmpdir(), "final-stores-"));
        for (const id of ["aaaa1111", "bbbb2222"]) {
            mkdirSync(join(dir, id, "data", "db"), { recursive: true });
            writeFileSync(join(dir, id, "data", "db", "waveterm.db"), "x");
        }

        sweepStaleStores(dir);

        expect(existsSync(join(dir, "aaaa1111"))).toBe(false);
        expect(existsSync(join(dir, "bbbb2222"))).toBe(false);
    });

    it("is a no-op when no stage has made a store yet", () => {
        dir = mkdtempSync(join(tmpdir(), "final-stores-"));
        expect(() => sweepStaleStores(join(dir, "missing"))).not.toThrow();
    });
});

describe("failedLastRound", () => {
    let dir;
    afterEach(() => {
        if (dir) rmSync(dir, { recursive: true, force: true });
        dir = undefined;
    });

    // run e690b339 reran all five scenarios, 55 steps, in its fix round for the one step that had failed
    it("names this Final's scenarios that failed in the round before, in this Final's order", () => {
        dir = mkdtempSync(join(tmpdir(), "final-prev-"));
        const prev = join(dir, "shots.json");
        writeFileSync(
            prev,
            JSON.stringify([
                { name: "chat-calm-work", files: [], steps: [{ step: "8. place kept", state: "fail" }] },
                { name: "study-chat", files: [], steps: [{ step: "1", state: "pass" }] },
                { name: "gone-from-the-plan", files: [], steps: [{ step: "1", state: "fail" }] },
                { name: "launcher-resume", files: [], steps: [{ step: "the scenario threw", state: "fail" }] },
            ])
        );
        expect(failedLastRound(prev, ["launcher-resume", "study-chat", "chat-calm-work"])).toEqual(["launcher-resume", "chat-calm-work"]);
    });

    it("names none in the first round or when the manifest cannot be read", () => {
        dir = mkdtempSync(join(tmpdir(), "final-prev-"));
        expect(failedLastRound(undefined, ["a"])).toEqual([]);
        expect(failedLastRound(join(dir, "missing.json"), ["a"])).toEqual([]);
        writeFileSync(join(dir, "bad.json"), "{not json");
        expect(failedLastRound(join(dir, "bad.json"), ["a"])).toEqual([]);
    });
});

describe("finalManifest", () => {
    it("prefixes every file with cdp-shots/ and keeps the rest of the entry", () => {
        const steps = [{ step: "a", state: "pass" }];
        expect(
            finalManifest([
                { name: "runs", files: ["runs.png", "nested/open.png"], steps },
                { name: "empty", files: [], steps: [] },
            ])
        ).toEqual([
            { name: "runs", files: ["cdp-shots/runs.png", "cdp-shots/nested/open.png"], steps },
            { name: "empty", files: [], steps: [] },
        ]);
    });
});

describe("writeFinalManifest", () => {
    let dir;
    afterEach(() => {
        if (dir) rmSync(dir, { recursive: true, force: true });
        dir = undefined;
    });

    it("writes the prefixed manifest at the top of the out dir", () => {
        dir = mkdtempSync(join(tmpdir(), "final-manifest-"));
        const shots = join(dir, "cdp-shots");
        const out = join(dir, "out");
        mkdirSync(shots);
        mkdirSync(out);
        writeFileSync(join(shots, "shots.json"), JSON.stringify([{ name: "runs", files: ["runs.png"], steps: [] }]));

        writeFinalManifest(shots, out);

        expect(JSON.parse(readFileSync(join(out, "shots.json"), "utf8"))).toEqual([
            { name: "runs", files: ["cdp-shots/runs.png"], steps: [] },
        ]);
    });

    it("writes nothing when verify never wrote a manifest", () => {
        dir = mkdtempSync(join(tmpdir(), "final-manifest-"));
        const out = join(dir, "out");
        mkdirSync(out);

        writeFinalManifest(join(dir, "cdp-shots"), out);

        expect(existsSync(join(out, "shots.json"))).toBe(false);
    });

    it("writes nothing and does not throw when the manifest is unreadable", () => {
        dir = mkdtempSync(join(tmpdir(), "final-manifest-"));
        const shots = join(dir, "cdp-shots");
        const out = join(dir, "out");
        mkdirSync(shots);
        mkdirSync(out);
        writeFileSync(join(shots, "shots.json"), "{not json");

        expect(() => writeFinalManifest(shots, out)).not.toThrow();
        expect(existsSync(join(out, "shots.json"))).toBe(false);
    });
});

// the whole cdp-shots/ was copied, so shots an earlier hand run left in the tree reached the Final's out dir beside this
// run's, and its verifier could read a stale screenshot as this run's
describe("copyRunShots", () => {
    let dir;
    afterEach(() => {
        if (dir) rmSync(dir, { recursive: true, force: true });
        dir = undefined;
    });

    it("copies only the shots this run's manifest names, with the contact sheet and the manifest", () => {
        dir = mkdtempSync(join(tmpdir(), "final-shots-"));
        const shots = join(dir, "cdp-shots");
        const out = join(dir, "out");
        mkdirSync(join(shots, "nested"), { recursive: true });
        mkdirSync(out);
        for (const f of ["runs.png", "nested/open.png", "stale-from-a-hand-run.png", "index.html"]) writeFileSync(join(shots, f), f);
        writeFileSync(join(shots, "shots.json"), JSON.stringify([{ name: "runs", files: ["runs.png", "nested/open.png"], steps: [] }]));

        copyRunShots(shots, out);

        const copied = join(out, "cdp-shots");
        expect(existsSync(join(copied, "runs.png"))).toBe(true);
        expect(existsSync(join(copied, "nested", "open.png"))).toBe(true);
        expect(existsSync(join(copied, "index.html"))).toBe(true);
        expect(existsSync(join(copied, "shots.json"))).toBe(true);
        expect(existsSync(join(copied, "stale-from-a-hand-run.png"))).toBe(false);
    });

    it("copies the whole folder when verify wrote no manifest to go by", () => {
        dir = mkdtempSync(join(tmpdir(), "final-shots-"));
        const shots = join(dir, "cdp-shots");
        const out = join(dir, "out");
        mkdirSync(shots, { recursive: true });
        mkdirSync(out);
        writeFileSync(join(shots, "a.png"), "a");

        copyRunShots(shots, out);

        expect(existsSync(join(out, "cdp-shots", "a.png"))).toBe(true);
    });
});
