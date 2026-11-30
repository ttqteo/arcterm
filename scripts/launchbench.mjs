// Launch bench: how long a packaged arcterm takes to open the first time after an update, against a second launch of
// the same exes. Windows only. Each cold sample replaces wave-tauri.exe and bin/wavesrv.x64.exe in one folder with a
// fresh unbuffered copy (robocopy /J, so the pages are not in the file cache), as an update does; the warm sample right
// after launches the same files again. The app runs with ARC_BENCH_HOME (src-tauri/src/bench.rs), so it keeps its data,
// WebView2 folder and frame files under the bench folder, skips the single-instance lock and touches nothing of the
// person's arcterm, which can stay open.
//
// Each launch writes one `launch:` line to the bench's waveapp.log (src-tauri/src/launchmarks.rs,
// frontend/tauri/launchmarks.ts): every mark in ms from when Windows created the process. The bench notes the time it
// called spawn, so spawn→created shows a scan that runs before the process exists. The app is stopped by its own PID
// (with its tree: wavesrv is its child), never by image name.
//
//   node scripts/launchbench.mjs [--build <dir>] [--home <dir>] [--samples 5] [--new-hash]
//
// --build    the folder holding wave-tauri.exe and bin/ (default src-tauri/target/release, after a release build)
// --home     the bench's folder (default %TEMP%/arc-launchbench); its app/ keeps the store across samples
// --samples  cold/warm pairs (default 5)
// --new-hash appends one byte to each cold copy (a PE overlay, which Windows ignores), so a scanner that caches by
//            hash sees a new file each time

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const LAUNCH_RE = /launch: ms from (\S+) \(([\d.]+) epoch ms\) (.*)$/m;
const SAMPLE_TIMEOUT_MS = 90_000;
const POLL_MS = 100;
// after a kill, for the tree to go and wave.lock to free before the next launch
const SETTLE_MS = 2_000;

// Pure: the marks of the last `launch:` line in a piece of log, or null.
export function parseLaunchLine(text) {
    const lines = text.split(/\r?\n/).filter((l) => LAUNCH_RE.test(l));
    if (lines.length === 0) {
        return null;
    }
    const m = LAUNCH_RE.exec(lines[lines.length - 1]);
    const marks = {};
    for (const part of m[3].trim().split(/\s+/)) {
        const eq = part.lastIndexOf("=");
        if (eq > 0) {
            marks[part.slice(0, eq)] = Number(part.slice(eq + 1));
        }
    }
    return { originName: m[1], origin: Number(m[2]), marks };
}

export function median(xs) {
    const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
    if (s.length === 0) {
        return NaN;
    }
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// Pure: one row per measure, the median of cold and of warm samples. `spawn→created` is the gap before the process
// existed; each mark is ms from creation.
export function summarize(samples) {
    const names = [];
    for (const s of samples) {
        for (const n of Object.keys(s.marks)) {
            if (!names.includes(n)) {
                names.push(n);
            }
        }
    }
    const measures = ["spawn→created", ...names];
    const pick = (s, name) => (name === "spawn→created" ? s.spawnToCreated : s.marks[name]);
    return measures.map((name) => {
        const cold = median(samples.filter((s) => s.kind === "cold").map((s) => pick(s, name)));
        const warm = median(samples.filter((s) => s.kind === "warm").map((s) => pick(s, name)));
        return { name, cold, warm, gap: cold - warm };
    });
}

function parseArgs(argv) {
    const args = { build: "src-tauri/target/release", home: path.join(os.tmpdir(), "arc-launchbench"), samples: 5, newHash: false };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === "--build") args.build = argv[++i];
        else if (a === "--home") args.home = argv[++i];
        else if (a === "--samples") args.samples = Number(argv[++i]);
        else if (a === "--new-hash") args.newHash = true;
        else throw new Error(`unknown argument ${a}`);
    }
    if (!(args.samples >= 1)) {
        throw new Error("--samples takes a number ≥ 1");
    }
    return args;
}

function die(msg) {
    console.error(`launchbench: ${msg}`);
    process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// the wsh the build looks for first: the one of package.json's version (main.rs find_wsh_binary)
function wshName(buildBin) {
    const version = JSON.parse(fs.readFileSync("package.json", "utf8")).version;
    const want = `wsh-${version}-windows.x64.exe`;
    if (!fs.existsSync(path.join(buildBin, want))) {
        die(`${want} is not in ${buildBin}: build the backend at this version first`);
    }
    return want;
}

// robocopy /J: unbuffered I/O, so the copy does not leave the file's pages in the cache. Exit codes below 8 are success.
function freshCopy(srcDir, dstDir, file) {
    fs.mkdirSync(dstDir, { recursive: true });
    const r = spawnSync("robocopy", [srcDir, dstDir, file, "/J", "/IS", "/IT", "/NJH", "/NJS", "/NFL", "/NDL", "/NP"], { stdio: "ignore" });
    if (r.status == null || r.status >= 8) {
        die(`robocopy of ${file} failed (exit ${r.status})`);
    }
}

function appendOverlayByte(file, n) {
    fs.appendFileSync(file, Buffer.from([n & 0xff]));
}

function childEnv(home) {
    const env = {};
    for (const [k, v] of Object.entries(process.env)) {
        // a bench started from an arcterm terminal must not hand the app that terminal's wavesrv
        if (/^(WAVETERM_|ARC_)/i.test(k)) continue;
        env[k] = v;
    }
    env.ARC_BENCH_HOME = home;
    return env;
}

function logSize(file) {
    try {
        return fs.statSync(file).size;
    } catch {
        return 0;
    }
}

function readFrom(file, offset) {
    try {
        const buf = fs.readFileSync(file);
        // rotated since the offset was taken: read the new file whole
        return buf.subarray(buf.length >= offset ? offset : 0).toString("utf8");
    } catch {
        return "";
    }
}

function killTree(pid) {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
}

async function launch(exeDir, home, kind) {
    const log = path.join(home, "app", "data", "waveapp.log");
    const offset = logSize(log);
    const spawnAt = Date.now();
    const child = spawn(path.join(exeDir, "wave-tauri.exe"), [], { env: childEnv(home), stdio: "ignore", detached: true });
    let exited = null;
    child.on("exit", (code) => (exited = code ?? -1));
    child.on("error", (e) => (exited = e.message));
    const deadline = spawnAt + SAMPLE_TIMEOUT_MS;
    let parsed = null;
    while (Date.now() < deadline && exited == null) {
        parsed = parseLaunchLine(readFrom(log, offset));
        if (parsed) break;
        await sleep(POLL_MS);
    }
    if (exited == null) {
        killTree(child.pid);
    }
    await sleep(SETTLE_MS);
    if (!parsed) {
        die(`${kind} launch wrote no launch: line in ${SAMPLE_TIMEOUT_MS / 1000}s${exited != null ? ` (it exited: ${exited})` : ""}; see ${log}`);
    }
    if (parsed.originName !== "created") {
        die(`the launch: line counts from ${parsed.originName}, not the process's creation`);
    }
    return { kind, spawnAt, created: parsed.origin, spawnToCreated: parsed.origin - spawnAt, marks: parsed.marks };
}

const fmt = (x) => (Number.isFinite(x) ? x.toFixed(0).padStart(7) : "      -");

async function main() {
    if (process.platform !== "win32") {
        die("Windows only: the cold case is a scan of a new exe");
    }
    const args = parseArgs(process.argv.slice(2));
    const buildBin = path.join(args.build, "bin");
    for (const f of [path.join(args.build, "wave-tauri.exe"), path.join(buildBin, "wavesrv.x64.exe")]) {
        if (!fs.existsSync(f)) die(`${f} is missing: run a release build first`);
    }
    const wsh = wshName(buildBin);
    const exeDir = path.join(args.home, "exe");
    const exeBin = path.join(exeDir, "bin");
    fs.mkdirSync(args.home, { recursive: true });

    const cold = (n) => {
        freshCopy(args.build, exeDir, "wave-tauri.exe");
        freshCopy(buildBin, exeBin, "wavesrv.x64.exe");
        if (args.newHash) {
            appendOverlayByte(path.join(exeDir, "wave-tauri.exe"), n);
            appendOverlayByte(path.join(exeBin, "wavesrv.x64.exe"), n);
        }
    };
    freshCopy(buildBin, exeBin, wsh);

    console.log(`launchbench: ${args.samples} cold/warm pairs from ${args.build}, bench folder ${args.home}${args.newHash ? ", a new hash per cold copy" : ""}`);
    // the first launch on an empty store creates it: not a sample
    cold(0);
    await launch(exeDir, args.home, "prime");
    console.log("primed the store");

    const samples = [];
    for (let i = 1; i <= args.samples; i++) {
        cold(i);
        for (const kind of ["cold", "warm"]) {
            const s = await launch(exeDir, args.home, kind);
            samples.push(s);
            console.log(`${String(i).padStart(2)} ${kind.padEnd(4)} spawn→created ${fmt(s.spawnToCreated)} ms   frame ${fmt(s.marks.frame)} ms`);
        }
    }

    console.log("\nmedian ms        cold    warm     gap");
    for (const row of summarize(samples)) {
        console.log(`${row.name.padEnd(14)} ${fmt(row.cold)} ${fmt(row.warm)} ${fmt(row.gap)}`);
    }
    const out = path.join(args.home, `results-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
    fs.writeFileSync(out, JSON.stringify({ args, samples, summary: summarize(samples) }, null, 2));
    console.log(`\nsamples: ${out}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch((e) => die(e.stack ?? String(e)));
}
