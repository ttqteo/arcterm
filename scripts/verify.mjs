// Verify for this repo's engine plans. At each merge the engine sets ARC_VERIFY_CHANGED to a file listing the
// paths the merge changed; this tests only what those paths can break. Unset (the final stage, or a human), it
// runs everything the patterns name, and typechecks the frontend, unless the Check that just passed on the tree
// (ARC_CHECK_PASSED, set by the engine's final stage) already did: this repo's plans put `task check:ts` there, and a
// second tsc on the same tree held every Final 80 to 120 s more. A scoped run never typechecks: one tsc takes 80
// to 120 s whatever changed (an incremental one only skips when no TS file did, measured 2026-11-03), each merge's
// Verify holds the next merge, and the worker already typechecked its own tree. A failed Go or vitest test that passes when rerun alone is flaky: the run
// passes, and the test is appended to the file ARC_VERIFY_FLAKY names, so the engine reports it instead of a clean
// pass. Go, tsc and vitest all run whatever the others gave, so one fix round sees every failure. A failed run whose
// every failure is a named test writes those names to the file ARC_VERIFY_FAILED names; the engine then runs this in a
// tree of the run's base with ARC_VERIFY_ONLY naming them, and a test that fails there too is not the run's.
//
// usage: node scripts/verify.mjs <go package pattern>...

import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// a change to one of these can move any test's outcome
const FRONTEND_CONFIG = new Set(["package.json", "package-lock.json", "vitest.config.ts", "tsconfig.json"]);
const JS_FILE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
// the module's Go packages live under these; a path elsewhere cannot change what a Go test sees
// claude/ and skills/ hold Go packages that embed the mods and skills beside them, so a .ts or .md change there
// reaches wsh's and agentsync's tests
const GO_DIRS = /^(pkg|cmd|db|claude|skills)\//;
// a package with at least this many top-level tests is split across processes: here those take 2.6 to 110 s, and
// below it all but one run in seconds
export const SHARD_MIN_TESTS = 100;
// a sharded package runs this many of its test processes at once. pkg/orchestrate took ~100 s in one process, 37-52 s
// in 4, and 33 s in 6 (2026-09-27, 546 tests). At 1,321 tests (2026-12-10) its tests add up to ~830 s, almost all of
// it git launches (~15,000 a run); it took 215 s in 4 and 189 s in 6 on an idle machine, and 507 s and 463 s with 6
// of the 12 cores kept busy. 6 still leaves MAX_TEST_PROCESSES to share when two packages overlap.
export const SHARDS = 6;
// a test process runs at most this many tests. go's 10-minute alarm is per process, and while one process ran a
// quarter of pkg/orchestrate (~320 s on a lightly loaded machine, 2026-11-23) a merge Verify on a loaded one reached
// it with no test hung: the test running at the alarm had been running 1 to 54 s, and the timeout failed the merge
// with no test to rerun. A batch is ~20 s here, so the alarm again means a test hung. A process starts in ~130 ms.
export const BATCH_TESTS = 20;
// the sharded packages share this many test processes at once: on this 12-core machine the rest stays with the run's
// workers, which compete for the same cores. It stayed 8 when SHARDS went from 4 to 6 (2026-12-10), so a Verify never
// runs more test processes than before; one package alone uses more of it.
export const MAX_TEST_PROCESSES = 8;
const TOP_LEVEL_TEST = /^func (Test[A-Z0-9_]\w*)\s*\(/gm;
const LISTED_TEST = /^(Test|Example|Fuzz)\w*$/;

// typechecked reports whether the Check command that passed (ARC_CHECK_PASSED) ran `task check:ts`, which typechecks
// the whole frontend as the final stage's tsc does. A tsc run another way may check part of it (-p), so it does not count
export function typechecked(checkPassed) {
    return /(^|[\s;&|(])task\s+(\S+\s+)*check:ts(\s|$|[;&|)])/.test(checkPassed ?? "");
}

// needsGoGraph reports whether a Go package can hold one of the paths: listing the module's graph takes tens of
// seconds, and a merge of docs or frontend files cannot reach a Go test.
export function needsGoGraph(changed) {
    return changed.some((p) => p.endsWith(".go") || GO_DIRS.test(p));
}

// readChangedFile reads the engine's list, or returns null when it cannot, so Verify runs unscoped, never fails.
export function readChangedFile(path) {
    try {
        return readChanged(readFileSync(path, "utf8"));
    } catch (e) {
        console.error(`verify: could not read the changed-path list ${path}: ${e.message}; running everything`);
        return null;
    }
}

export function readChanged(text) {
    return text
        .split("\n")
        .map((l) => l.replace(/\r$/, "").trim().replace(/\\/g, "/"))
        .filter(Boolean);
}

export function planVerify(changed, graph, universe, modulePath) {
    const plan = { goAll: false, goPkgs: [], vitest: "none" };
    const changedPkgs = new Set();
    const related = [];
    const pkgs = new Set(graph.map((p) => p.importPath));
    for (const path of changed) {
        if (path === "go.mod" || path === "go.sum") {
            plan.goAll = true;
            continue;
        }
        if (!path.endsWith(".go")) {
            // an embedded file (a migration, a default config, a script wsh ships) changes the package holding it
            const owner = owningPackage(path, pkgs, modulePath);
            if (owner) {
                changedPkgs.add(owner);
            }
        }
        if (path.endsWith(".go")) {
            const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
            changedPkgs.add(dir ? `${modulePath}/${dir}` : modulePath);
        } else if (FRONTEND_CONFIG.has(path)) {
            plan.vitest = "all";
        } else if (JS_FILE.test(path)) {
            related.push(path);
        }
    }
    if (plan.vitest !== "all" && related.length > 0) {
        plan.vitest = related;
    }
    if (!plan.goAll) {
        // deps are transitive, so one pass finds every package a change reaches; test imports are direct only,
        // so they are matched against that reached set
        const reached = new Set(graph.filter((p) => changedPkgs.has(p.importPath) || p.deps.some((d) => changedPkgs.has(d))).map((p) => p.importPath));
        plan.goPkgs = graph
            .filter((p) => universe.has(p.importPath) && (reached.has(p.importPath) || p.testImports.some((i) => reached.has(i))))
            .map((p) => p.importPath);
    }
    return plan;
}

// owningPackage is the Go package in the nearest directory above path, never the module root, which would
// claim every file in the repo.
function owningPackage(path, pkgs, modulePath) {
    let dir = path.slice(0, Math.max(path.lastIndexOf("/"), 0));
    while (dir) {
        if (pkgs.has(`${modulePath}/${dir}`)) {
            return `${modulePath}/${dir}`;
        }
        dir = dir.slice(0, Math.max(dir.lastIndexOf("/"), 0));
    }
    return null;
}

// the tests that read the source tree itself rather than import it: `vitest related` never picks them for a change
// they judge, so each failed first in a final stage, a whole fix round after the merge that broke it (6 of the 7 runs
// whose first round failed at Verify, 2026-12-15 to 17). reads is what they judge.
export const SOURCE_SCANS = [
    { test: "frontend/tauri/browsershim/browsershim.test.ts", reads: /^frontend\/.*\.tsx?$/ },
    { test: "frontend/app/view/agents/runlistcallers.test.ts", reads: /^frontend\/.*\.tsx?$/ },
    { test: "pkg/remotemode/web/projectors.test.js", reads: /^(frontend\/.*\.tsx?|Taskfile\.yml|scripts\/sync-remote-web.*|pkg\/remotemode\/web\/static\/projectors\.js)$/ },
    { test: "scripts/taskfile.test.mjs", reads: /^Taskfile\.yml$/ },
    { test: "scripts/pagelinks.test.mjs", reads: /^src-tauri\/src\/pagelinks\.js$/ },
    { test: "frontend/app/cockpit/whatsnew.test.ts", reads: /^CHANGELOG\.md$/ },
    { test: "frontend/app/view/agents/themes.test.ts", reads: /^frontend\/tailwindsetup\.css$/ },
    { test: "frontend/app/view/jarvis/petsprite.test.ts", reads: /^frontend\/tailwindsetup\.css$/ },
    { test: "frontend/app/view/jarvis/petteleport.test.ts", reads: /^frontend\/tailwindsetup\.css$/ },
    { test: "frontend/app/view/office/officepalette.test.ts", reads: /^frontend\/tailwindsetup\.css$/ },
];

export function sourceScans(changed) {
    return SOURCE_SCANS.filter((s) => changed.some((p) => s.reads.test(p))).map((s) => s.test);
}

export function countTopLevelTests(source) {
    return [...source.matchAll(TOP_LEVEL_TEST)].filter((m) => m[1] !== "TestMain").length;
}

export function dealShards(names, n) {
    const shards = Array.from({ length: Math.min(n, names.length) }, () => []);
    names.forEach((name, i) => shards[i % shards.length].push(name));
    return shards;
}

// batchTests deals the names into the fewest batches of at most BATCH_TESTS, round robin, so a run of slow tests
// with one prefix (TestLand...) spreads across batches instead of filling one.
export function batchTests(names) {
    return dealShards(names, Math.ceil(names.length / BATCH_TESTS));
}

export function runPattern(names) {
    return `^(${names.join("|")})$`;
}

export function goSummary(pkg, ok, seconds) {
    return `${ok ? "ok  " : "FAIL"}\t${pkg}\t${seconds.toFixed(3)}s`;
}

// a top-level test's failure; a subtest's line is indented, and rerunning its parent reruns it
const FAILED_TEST = /^--- FAIL: (\S+) \(/gm;
// a failure that stopped the process, so the tests after it never ran and a rerun of the named ones proves nothing
const PROCESS_DIED = /^panic: |^\*\*\* Test killed|test timed out after/m;
const PACKAGE_RESULT = /^(ok\s*|FAIL)\t(\S+)/;

// rerunnableTests names the failed tests of one package's output when rerunning them alone can settle a flake, or
// returns null: a build error, a panic or a timeout names no test to rerun, or stopped the tests after it.
export function rerunnableTests(output) {
    if (PROCESS_DIED.test(output)) {
        return null;
    }
    const names = [...output.matchAll(FAILED_TEST)].map((m) => m[1]);
    return names.length > 0 ? names : null;
}

// packageResults splits go test's output into each package's lines, ending at its ok or FAIL line.
export function packageResults(output) {
    const results = [];
    let lines = [];
    for (const line of output.split("\n")) {
        lines.push(line);
        const m = line.match(PACKAGE_RESULT);
        if (m) {
            results.push({ pkg: m[2], ok: m[1].trim() === "ok", output: lines.join("\n") });
            lines = [];
        }
    }
    return results;
}

// partitionPackages splits the packages into those whose tests are dealt into batches, SHARDS processes at a time,
// and those run by one plain go test. a package go list could not resolve has no dir; go test reports why.
export function partitionPackages(pkgs, countOf) {
    const sharded = pkgs.filter((p) => p.dir && countOf(p.dir) >= SHARD_MIN_TESTS);
    const plain = pkgs.filter((p) => !sharded.includes(p));
    return { sharded, plain };
}

// goTestEnv turns cgo on for go test: the store's tests need sqlite, and without a C compiler on PATH go falls back
// to cgo off and every one of them panics. On Windows the compiler is zig, the same one the Taskfile builds wavesrv
// with; a CC the caller set wins.
export function goTestEnv(env, platform, arch) {
    if (platform !== "win32" || env.CC) {
        return env;
    }
    const target = arch === "arm64" ? "aarch64-windows-gnu" : "x86_64-windows-gnu";
    return { ...env, CGO_ENABLED: "1", CC: `zig cc -target ${target}` };
}

// runStatus runs cmd with its output streamed and returns its exit status; a command that could not start ends Verify.
function runStatus(cmd, args, env = process.env) {
    console.log(`verify: ${cmd} ${args.join(" ")}`);
    const r = spawnSync(cmd, args, { stdio: "inherit", env });
    if (r.error) {
        console.error(`verify: could not run ${cmd}: ${r.error.message}`);
        process.exit(1);
    }
    return r.status ?? 1;
}

function goList(args) {
    const r = spawnSync("go", ["list", "-e", ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    if (r.status !== 0) {
        console.error(`verify: go list ${args.join(" ")} failed:\n${r.stderr}`);
        process.exit(1);
    }
    return r.stdout.split("\n").map((l) => l.trim()).filter(Boolean);
}

function goGraph() {
    const sep = "\t";
    const fmt = `{{.ImportPath}}${sep}{{join .Deps " "}}${sep}{{join .TestImports " "}} {{join .XTestImports " "}}`;
    return goList(["-f", fmt, "./..."]).map((line) => {
        const [importPath, deps = "", tests = ""] = line.split(sep);
        return { importPath, deps: deps.split(" ").filter(Boolean), testImports: tests.split(" ").filter(Boolean) };
    });
}

function goPackages(args) {
    return goList(["-f", "{{.ImportPath}}\t{{.Dir}}", ...args]).map((line) => {
        const [importPath, dir = ""] = line.split("\t");
        return { importPath, dir };
    });
}

function testSource(dir) {
    return readdirSync(dir)
        .filter((f) => f.endsWith("_test.go"))
        .map((f) => readFileSync(join(dir, f), "utf8"))
        .join("\n");
}

// goTest runs the packages like go test, except that a package with many tests is built once and its tests are
// dealt into batches of BATCH_TESTS, run SHARDS processes at a time; go test runs one package's tests in one process
// however many cores are idle.
// The plain and the sharded packages run at the same time: each took ~75 s alone, and together they take ~105 s
// rather than ~150 s. Each half runs to its end, so the fix round sees every failure.
async function goTest(args, report) {
    const env = goTestEnv(process.env, process.platform, process.arch);
    const { sharded, plain } = partitionPackages(goPackages(args), (dir) => countTopLevelTests(testSource(dir)));
    const [plainOk, shardedOk] = await Promise.all([
        plain.length === 0 || goTestPlain(plain.map((p) => p.importPath), env, report),
        sharded.length === 0 || goTestSharded(sharded, env, report),
    ]);
    return plainOk && shardedOk;
}

// newReport collects what a run found: the flaky tests, the failed ones, and whether anything failed that is not a
// named test (a build, a typecheck, a panic), which makes the failed list no account of the failure.
export function newReport() {
    return { flaky: [], failed: [], unnamed: false };
}

// reportFlaky appends each flaky test, one per line, to the file the engine names in ARC_VERIFY_FLAKY, so the run
// names them among what it did not verify instead of reading as a clean pass. A human's run has no file to write.
export function reportFlaky(flaky, env) {
    const file = env.ARC_VERIFY_FLAKY;
    if (!file || flaky.length === 0) {
        return;
    }
    appendFileSync(file, flaky.map((name) => `${name}\n`).join(""));
}

// reportFailed writes the failed tests, one per line, to the file the engine names in ARC_VERIFY_FAILED, only when they
// are the whole failure: the engine excuses a run whose every named failure is the base's.
export function reportFailed(report, env) {
    const file = env.ARC_VERIFY_FAILED;
    if (!file || report.unnamed || report.failed.length === 0) {
        return;
    }
    appendFileSync(file, report.failed.map((name) => `${name}\n`).join(""));
}

// splitTests sorts the names ARC_VERIFY_ONLY lists, written as this script reported them, into Go tests by package
// ("<package> <test>") and vitest files ("<file> > <test>").
export function splitTests(names) {
    const go = new Map();
    const files = new Set();
    for (const name of names) {
        const at = name.indexOf(" > ");
        if (at > 0) {
            files.add(name.slice(0, at));
            continue;
        }
        const [pkg, test] = name.split(" ");
        if (pkg && test) {
            go.set(pkg, [...(go.get(pkg) ?? []), test]);
        }
    }
    return { go, files: [...files] };
}

// rerunAlone reruns a package's failed tests once, in one process. Passing alone, they failed on what another test
// left behind or on load, so they are reported as flaky rather than failing the merge and costing a fix round;
// failing again, the failure is real. rerun resolves to { ok, output }; write takes what the rerun printed.
async function rerunAlone(pkg, names, report, rerun, write) {
    if (names == null) {
        report.unnamed = true;
        return false;
    }
    write(`verify: rerunning ${names.join(", ")} of ${pkg} alone\n`);
    const r = await rerun(runPattern(names));
    write(r.output);
    if (!r.ok) {
        const still = rerunnableTests(r.output);
        report.unnamed ||= still == null;
        report.failed.push(...(still ?? []).map((n) => `${pkg} ${n}`));
        return false;
    }
    report.flaky.push(...names.map((n) => `${pkg} ${n}`));
    return true;
}

const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const XML_ENTITY = /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi;
const TESTCASE = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;

function unescapeXml(s) {
    return s.replace(XML_ENTITY, (m, e) => {
        if (e[0] !== "#") {
            return XML_ENTITIES[e.toLowerCase()];
        }
        const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return code <= 0x10ffff ? String.fromCodePoint(code) : m;
    });
}

function xmlAttr(attrs, name) {
    const m = attrs.match(new RegExp(`\\s${name}="([^"]*)"`));
    return m ? unescapeXml(m[1]) : null;
}

// failedVitestTests reads vitest's JUnit report for the test cases that failed, each { file, name }, or returns
// null when rerunning them alone cannot settle the failure: the report is missing or not XML, or it names no failed
// case (a crash, or a failure outside any test). A whole file's failure (vitest reports a collection error as a case
// named for its file) is one to rerun too, named LOAD_FAILED: under low RAM a file can time out while it loads, and
// loads alone; one that fails to load again is broken, and the rerun of its file says so.
export const LOAD_FAILED = "failed to load";

export function failedVitestTests(xml) {
    if (typeof xml !== "string") {
        return null;
    }
    const failed = [];
    for (const m of xml.matchAll(TESTCASE)) {
        if (!/<(failure|error)\b/.test(m[2] ?? "")) {
            continue;
        }
        const file = xmlAttr(m[1], "classname");
        const name = xmlAttr(m[1], "name");
        if (!file || !name) {
            return null;
        }
        failed.push({ file, name: name === file ? LOAD_FAILED : name });
    }
    return failed.length > 0 ? failed : null;
}

// failedVitestFiles is the test files of failedVitestTests, each once, or null when the failure is not one to rerun.
export function failedVitestFiles(xml) {
    const failed = failedVitestTests(xml);
    return failed ? [...new Set(failed.map((t) => t.file))] : null;
}

function vitestName(t) {
    return `${t.file} > ${t.name}`;
}

// rerunVitestAlone is rerunAlone for vitest: it reruns the files of the failed tests once, in one process. Passing
// alone, the tests timed out or collided with another file's on a loaded machine, so they are reported as flaky
// rather than failing the merge; failing again, the failure is real. rerun takes the files and returns { ok, failed },
// failed as failedVitestTests gives it.
export function rerunVitestAlone(failed, report, rerun, write) {
    if (failed == null) {
        report.unnamed = true;
        return false;
    }
    const files = [...new Set(failed.map((t) => t.file))];
    write(`verify: rerunning ${files.join(", ")} alone\n`);
    const r = rerun(files);
    if (!r.ok) {
        report.unnamed ||= r.failed == null;
        report.failed.push(...(r.failed ?? []).map(vitestName));
        return false;
    }
    report.flaky.push(...failed.map(vitestName));
    return true;
}

// written in one piece when go test ends, so its lines never interleave with a sharded package's
async function goTestPlain(pkgs, env, report) {
    console.log(`verify: go test ${pkgs.join(" ")}`);
    const r = await capture("go", ["test", ...pkgs], { env });
    process.stdout.write(r.output);
    if (r.ok) {
        return true;
    }
    const failures = packageResults(r.stdout).filter((p) => !p.ok);
    const rerun = (pkg) => (pattern) => capture("go", ["test", "-count=1", "-run", pattern, pkg], { env });
    // go test failed and no package says so: nothing to name
    report.unnamed ||= failures.length === 0;
    let ok = failures.length > 0;
    for (const p of failures) {
        ok = (await rerunAlone(p.pkg, rerunnableTests(p.output), report, rerun(p.pkg), (s) => process.stdout.write(s))) && ok;
    }
    return ok;
}

async function goTestSharded(pkgs, env, report) {
    const tmp = mkdtempSync(join(tmpdir(), "arc-verify-"));
    try {
        console.log(`verify: testing ${pkgs.map((p) => p.importPath).join(" ")} at once, at most ${MAX_TEST_PROCESSES} test processes`);
        return await testSharded(pkgs, MAX_TEST_PROCESSES, shardProcs(tmp, env), (s) => process.stdout.write(s), report);
    } finally {
        rmSync(tmp, { recursive: true, force: true });
    }
}

// limiter runs at most n of the tasks handed to it at once, and the rest in the order they arrived.
export function limiter(n) {
    let active = 0;
    const waiting = [];
    const next = () => {
        while (active < n && waiting.length > 0) {
            active++;
            waiting.shift()();
        }
    };
    return (task) =>
        new Promise((resolve, reject) => {
            waiting.push(() =>
                task()
                    .then(resolve, reject)
                    .finally(() => {
                        active--;
                        next();
                    })
            );
            next();
        });
}

// testSharded runs the sharded packages at the same time: each is built at once, and their test processes (list,
// shards and reruns) share limit slots. A package's output is written in one piece when it finishes, ending with
// its ok or FAIL line, so the engine reads each package as it reads go test's. proc.build(pkg) and
// proc.run(pkg, args) resolve to { ok, output }, run's also with stdout alone.
export async function testSharded(pkgs, limit, proc, write, report) {
    const slot = limiter(limit);
    const run = (pkg, args) => slot(() => proc.run(pkg, args));
    const results = await Promise.all(
        pkgs.map(async (pkg) => {
            const out = [];
            const ok = await testOneSharded(pkg, proc.build, run, (s) => out.push(s), report);
            write(out.join(""));
            return ok;
        })
    );
    return results.every(Boolean);
}

async function testOneSharded(pkg, build, runAny, write, report) {
    const start = Date.now();
    // at most SHARDS of this package's processes at once, whatever the shared limit leaves free
    const mine = limiter(SHARDS);
    const run = (pkg, args) => mine(() => runAny(pkg, args));
    const built = await build(pkg);
    write(built.output);
    if (!built.ok) {
        report.unnamed = true;
        write(`verify: could not build the tests of ${pkg.importPath}\nFAIL\t${pkg.importPath} [build failed]\n`);
        return false;
    }
    // a TestMain logs to stderr, so stdout holds only the names
    const listed = await run(pkg, ["-test.list", "."]);
    if (!listed.ok) {
        report.unnamed = true;
        write(`verify: could not list the tests of ${pkg.importPath}:\n${listed.output}`);
        write(`${goSummary(pkg.importPath, false, (Date.now() - start) / 1000)}\n`);
        return false;
    }
    const names = listed.stdout.split("\n").map((l) => l.trim()).filter((l) => LISTED_TEST.test(l));
    const results = await Promise.all(batchTests(names).map((batch) => run(pkg, ["-test.run", runPattern(batch), "-test.timeout=10m"])));
    for (const r of results) {
        write(r.output);
    }
    let ok = true;
    for (const r of results.filter((r) => !r.ok)) {
        const rerun = (pattern) => run(pkg, ["-test.run", pattern, "-test.timeout=10m"]);
        ok = (await rerunAlone(pkg.importPath, rerunnableTests(r.output), report, rerun, write)) && ok;
    }
    write(`${goSummary(pkg.importPath, ok, (Date.now() - start) / 1000)}\n`);
    return ok;
}

// shardProcs builds each package's tests into tmp with go test -c, and runs the binary in the package's
// directory, as go test does.
function shardProcs(tmp, env) {
    const bins = new Map();
    const exe = process.platform === "win32" ? ".exe" : "";
    return {
        build: (pkg) => {
            const bin = join(tmp, `${bins.size}.test${exe}`);
            bins.set(pkg.importPath, bin);
            return capture("go", ["test", "-c", "-o", bin, pkg.importPath], { env });
        },
        run: (pkg, args) => capture(bins.get(pkg.importPath), args, { cwd: pkg.dir }),
    };
}

// capture runs cmd to its end and resolves to its exit status, its stdout, and its stdout and stderr as they
// interleaved.
function capture(cmd, args, opts) {
    return new Promise((done) => {
        const stdout = [];
        const all = [];
        const child = spawn(cmd, args, opts);
        child.stdout.on("data", (c) => {
            stdout.push(c);
            all.push(c);
        });
        child.stderr.on("data", (c) => all.push(c));
        child.on("error", (e) => done({ ok: false, stdout: "", output: `verify: could not run ${cmd}: ${e.message}\n` }));
        child.on("close", (code) =>
            done({ ok: code === 0, stdout: Buffer.concat(stdout).toString("utf8"), output: Buffer.concat(all).toString("utf8") })
        );
    });
}

const VITEST = ["node_modules/vitest/vitest.mjs", "run"];
// the default V8 heap is too small for this repo on an 8 GB Mac: same flags as Taskfile.yml's check:ts
const TSC = ["--max-old-space-size=4096", "--stack-size=4000", "node_modules/typescript/lib/tsc.js", "--noEmit"];
// vitest.config.ts has vitest write this JUnit report at the repo root
const VITEST_REPORT = "test-results.xml";

function readVitestReport() {
    try {
        return readFileSync(VITEST_REPORT, "utf8");
    } catch {
        return null;
    }
}

// vitestRun runs vitest with args, its output streamed, and returns whether it passed and the tests its JUnit report
// names as failed (failedVitestTests).
function vitestRun(args) {
    // a report left by an earlier run must not name the failures of this one
    rmSync(VITEST_REPORT, { force: true });
    const ok = runStatus("node", args) === 0;
    return { ok, failed: ok ? [] : failedVitestTests(readVitestReport()) };
}

// runVitest runs vitest with args. A failed run is judged by the JUnit report: the failed test files are rerun once,
// and passing alone they are reported as flaky, not as a failure.
function runVitest(args, report) {
    const r = vitestRun(args);
    return r.ok || rerunVitestAlone(r.failed, report, (files) => vitestRun([...VITEST, ...files]), (s) => process.stdout.write(s));
}

// runOnly runs the named tests alone and reports the ones that fail. A test this tree does not have fails nowhere.
async function runOnly(names, report) {
    const { go, files } = splitTests(names);
    const env = goTestEnv(process.env, process.platform, process.arch);
    let ok = true;
    for (const [pkg, tests] of go) {
        console.log(`verify: go test -run '${runPattern(tests)}' ${pkg}`);
        const r = await capture("go", ["test", "-count=1", "-run", runPattern(tests), pkg], { env });
        process.stdout.write(r.output);
        ok &&= r.ok;
        report.failed.push(...(r.ok ? [] : (rerunnableTests(r.output) ?? [])).map((n) => `${pkg} ${n}`));
    }
    const present = files.filter((f) => existsSync(f));
    if (present.length > 0) {
        const r = vitestRun([...VITEST, ...present]);
        ok &&= r.ok;
        report.failed.push(...(r.failed ?? []).map(vitestName));
    }
    return ok;
}

async function runAll(patterns, report) {
    const goOk = patterns.length === 0 || (await goTest(patterns, report));
    let tscOk = true;
    if (typechecked(process.env.ARC_CHECK_PASSED)) {
        console.log(`verify: the frontend typecheck is left out, the Check that passed ran it (${process.env.ARC_CHECK_PASSED})`);
    } else {
        tscOk = runStatus("node", TSC) === 0;
        report.unnamed ||= !tscOk;
    }
    return runVitest(VITEST, report) && goOk && tscOk;
}

async function runChanged(patterns, changed, report) {
    const modulePath = readFileSync("go.mod", "utf8").match(/^module\s+(\S+)/m)[1];
    const goChanged = patterns.length > 0 && needsGoGraph(changed);
    const graph = goChanged ? goGraph() : [];
    const universe = goChanged ? new Set(goList(patterns)) : new Set();
    const plan = planVerify(changed, graph, universe, modulePath);
    const goArgs = plan.goAll ? patterns : plan.goPkgs;
    const scans = sourceScans(changed).filter((f) => existsSync(f));
    if (goArgs.length === 0 && plan.vitest === "none" && scans.length === 0) {
        console.log(`verify: nothing to test for the ${changed.length} changed path(s)`);
        return true;
    }
    const goOk = goArgs.length === 0 || (await goTest(goArgs, report));
    const related = Array.isArray(plan.vitest) ? plan.vitest : [];
    let args = null;
    // vitest related takes source files and runs the tests that import them; a deleted file is in no import
    // graph, so the tests that imported it are found only by running everything
    if (plan.vitest === "all" || related.some((p) => !existsSync(p))) {
        args = VITEST;
    } else if (related.length > 0) {
        // a test file given to related is run itself
        args = ["node_modules/vitest/vitest.mjs", "related", "--run", ...new Set([...related, ...scans])];
    } else if (scans.length > 0) {
        args = [...VITEST, ...scans];
    }
    return (args == null || runVitest(args, report)) && goOk;
}

async function main(patterns) {
    const report = newReport();
    const onlyFile = process.env.ARC_VERIFY_ONLY;
    if (onlyFile) {
        const ok = await runOnly(readChanged(readFileSync(onlyFile, "utf8")), report);
        // what failed is the answer, whatever else could not be named
        reportFailed({ ...report, unnamed: false }, process.env);
        process.exitCode = ok ? 0 : 1;
        return;
    }
    // a plan whose Verify names no Go package (a frontend-only run) skips the Go tests rather than failing every
    // merge: the engine keeps the Verify line it was submitted with, so a run cannot correct it afterwards
    if (patterns.length === 0) {
        console.log("verify: no go package pattern given, Go tests skipped");
    }
    const listFile = process.env.ARC_VERIFY_CHANGED;
    const changed = listFile ? readChangedFile(listFile) : null;
    const ok = changed ? await runChanged(patterns, changed, report) : await runAll(patterns, report);
    if (report.flaky.length > 0) {
        console.log(`verify: flaky, failed and then passed when rerun alone: ${report.flaky.join(", ")}`);
    }
    if (ok) {
        reportFlaky(report.flaky, process.env);
        return;
    }
    if (report.failed.length > 0) {
        // last, where a cut output still shows it: each part's own failures are above, in the order they ran
        console.log(`verify: failed: ${report.failed.join(", ")}`);
    }
    reportFailed(report, process.env);
    process.exitCode = 1;
}

// run as a script, not when the test imports it; Windows may differ in the drive letter's case
const self = fileURLToPath(import.meta.url).toLowerCase();
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === self) {
    main(process.argv.slice(2)).catch((e) => {
        console.error(`verify: ${e.stack ?? e}`);
        process.exit(1);
    });
}
