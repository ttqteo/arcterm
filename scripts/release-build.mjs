// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The production build behind `task tauri:build`. It builds a commit, not the working tree: agents keep editing
// the main checkout while a build runs, and Vite bundles whatever half-made file it reads at that moment. So the
// commit (HEAD by default) is checked out into a detached worktree, .worktrees/release-build, with the heavy
// build dirs junctioned from the main checkout (node_modules and src-tauri/target, as `task worktree:prepare` does,
// but not dist/bin: see SNAPSHOT_SHARED); `task tauri:build:post-bump` runs there, and the worktree goes afterwards.
// Through the target junction the bundle lands in the main checkout's src-tauri/target, where `task install` looks,
// and a copy goes to releases/ named with the commit it was built from.
//
//   node scripts/release-build.mjs [--bump none|patch|minor|major|auto] [--force] [--from <commit>|tree] [--fast] [--dry-run]
//
// --bump    bumps package.json in the main checkout (commit the bump after) and builds the commit at that version.
//           A bump also closes CHANGELOG.md's Unreleased section under the new version and today's date, in the build
//           and in the checkout (closeChangelog), so the lines that made this release do not make the next build one.
//           `auto` picks it from the built commit's CHANGELOG.md (release-bump.mjs): MIN_RELEASE_LINES lines, or
//           MIN_RELEASE_BIG big ones, since the last minor release -> minor; fewer -> patch; nothing Unreleased ->
//           none. A bump passed by hand that is smaller than those lines call for
//           stops the build before anything is written, unless --force. A minor or major build of a commit is
//           tagged v<version> on that commit (local, never pushed), so `git log v1.18.0..v1.19.0` is what 1.19 holds.
//           A patch build is not tagged: its "release: <version>" commit names it, and nearly every build is one.
// --from    the commit to build (default HEAD); `tree` builds the main checkout as it stands, uncommitted edits
//           included, and names the installer <commit>-dirty when the tree has any.
// --fast    builds the Rust shell with the release-fast profile (src-tauri/Cargo.toml: thin LTO, 16 codegen units),
//           for a build needed in a hurry: faster than full LTO's one unit, and far lighter on memory, which a machine
//           busy with agents runs short of. Its bundle is copied over target/release's, so `task install` installs it;
//           the installer is stamped <commit>-fast.
// --dry-run sets the worktree up and removes it again, building nothing.
import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MIN_RELEASE_BIG, MIN_RELEASE_LINES, bumpTooSmall, closeUnreleased, describeCounts, suggestBump } from "./release-bump.mjs";
import { KEEP_RELEASES, pruneReleases } from "./release-prune.mjs";
import { SHARE_DIRS, linkShared, unlinkShared } from "./worktree-junctions.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");
const SNAPSHOT = join(ROOT, ".worktrees", "release-build");
// The dirs the snapshot shares with the main checkout. dist/bin stays the snapshot's own: through a junction, a backend
// build in the main checkout (`task dev`, an agent's build:backend) wrote its unstripped wavesrv over the release's a
// minute before Tauri bundled it, so a 1.13.0 dmg shipped a wavesrv built from someone's working tree.
const SNAPSHOT_SHARED = SHARE_DIRS.filter((d) => d !== "dist/bin");

function arg(name, fallback) {
    const i = process.argv.indexOf(`--${name}`);
    return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function git(args, cwd = ROOT) {
    const r = spawnSync("git", args, { cwd, encoding: "utf8" });
    if (r.status !== 0) {
        throw new Error(`git ${args.join(" ")} failed: ${(r.stderr || r.stdout).trim()}`);
    }
    return r.stdout.trimEnd();
}

function run(cmd, args, cwd) {
    console.log(`\n> ${cmd} ${args.join(" ")}   (in ${cwd})`);
    const r = spawnSync(cmd, args, { cwd, stdio: "inherit" });
    if (r.status !== 0) {
        throw new Error(`${cmd} ${args.join(" ")} exited ${r.status ?? r.error}`);
    }
}

function readVersion(dir) {
    return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version;
}

// patch only the version literal, as sync-tauri-version.mjs does, so the rest of the file is left as committed
function writeVersion(dir, version) {
    const file = join(dir, "package.json");
    writeFileSync(file, readFileSync(file, "utf8").replace(/("version"\s*:\s*")([^"]*)(")/, `$1${version}$3`));
}

function isLink(p) {
    try {
        return lstatSync(p).isSymbolicLink();
    } catch {
        return false;
    }
}

function removeSnapshot() {
    if (existsSync(SNAPSHOT)) {
        // junctions first: `git worktree remove --force` deletes recursively and would follow one into the main checkout
        // every junction, dist/bin too: a snapshot an older build left behind has one there
        unlinkShared(SNAPSHOT, SHARE_DIRS.filter((d) => SNAPSHOT_SHARED.includes(d) || isLink(join(SNAPSHOT, d))));
        const r = spawnSync("git", ["worktree", "remove", "--force", SNAPSHOT], { cwd: ROOT, encoding: "utf8" });
        if (r.status !== 0) {
            console.warn(`could not remove ${SNAPSHOT}: ${(r.stderr || r.stdout).trim()}`);
            console.warn("its junctions are gone, so deleting the folder by hand is safe; the next build retries.");
        }
    }
    git(["worktree", "prune"]);
}

const FAST_PROFILE = "release-fast";

// A fast build bundles into target/release-fast/bundle. `task install` (and install-mac.mjs) install the last build
// from target/release/bundle, so the fast build's installer, .app and .dmg are copied there, over the last full build's.
function publishFastBundle(version) {
    const from = join(ROOT, "src-tauri", "target", FAST_PROFILE, "bundle");
    const to = join(ROOT, "src-tauri", "target", "release", "bundle");
    const kinds = { win32: ["nsis"], darwin: ["macos", "dmg"] }[process.platform] ?? [];
    for (const kind of kinds) {
        const dir = join(from, kind);
        if (!existsSync(dir)) {
            throw new Error(`the fast build left no ${kind} bundle in ${dir}`);
        }
        mkdirSync(join(to, kind), { recursive: true });
        for (const name of readdirSync(dir).filter((f) => f.startsWith(`arcterm_${version}_`) || f === "arcterm.app")) {
            const target = join(to, kind, name);
            rmSync(target, { recursive: true, force: true });
            cpSync(join(dir, name), target, { recursive: true, verbatimSymlinks: true });
        }
    }
}

// copy the bundle to releases/, with the build's stamp after the version: arcterm_0.15.11_89186130c_x64-setup.exe
function copyInstaller(version, stamp) {
    const bundles = {
        win32: join(ROOT, "src-tauri", "target", "release", "bundle", "nsis"),
        darwin: join(ROOT, "src-tauri", "target", "release", "bundle", "dmg"),
    };
    const dir = bundles[process.platform];
    if (!dir) return null;
    const prefix = `arcterm_${version}_`;
    const name = readdirSync(dir).find((f) => f.startsWith(prefix) && /\.(exe|dmg)$/.test(f));
    if (!name) {
        throw new Error(`no arcterm_${version} installer in ${dir}`);
    }
    mkdirSync(join(ROOT, "releases"), { recursive: true });
    const out = `${prefix}${stamp}_${name.slice(prefix.length)}`;
    if (!(name.endsWith(".dmg") && recompressDmg(join(dir, name), join(ROOT, "releases", out)))) {
        copyFileSync(join(dir, name), join(ROOT, "releases", out));
    }
    return `releases/${out}`;
}

// Tauri writes the dmg zlib-compressed (UDZO); LZMA (ULMO, macOS 10.15+, below the app's 13.0 floor) takes 1.12.0's
// from 45.2 MB to 40.2 MB, and only opening the dmg is a little slower. `task install` installs the .app, not the dmg,
// so this touches only the copy in releases/. A failed convert falls back to copying Tauri's dmg as it is.
function recompressDmg(from, to) {
    rmSync(to, { force: true });
    const r = spawnSync("hdiutil", ["convert", from, "-format", "ULMO", "-o", to, "-quiet"], { encoding: "utf8" });
    if (r.status === 0 && existsSync(to)) {
        return true;
    }
    console.warn(`hdiutil convert to ULMO failed, copying the zlib dmg: ${(r.stderr || r.error?.message || `exit ${r.status}`).trim()}`);
    rmSync(to, { force: true });
    return false;
}

// tag the built commit v<version>, beside the "release: <version>" commit that follows it; an existing tag is kept
function tagRelease(version, commit, stamp) {
    const tag = `v${version}`;
    if (spawnSync("git", ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`], { cwd: ROOT }).status === 0) {
        console.warn(`\ntag ${tag} already exists (on ${git(["rev-parse", "--short", `${tag}^{commit}`])}): left as it is`);
        return;
    }
    git(["tag", "-a", tag, commit, "-m", `arcterm ${version}, built from ${stamp}`]);
    console.log(`\ntagged ${tag} on ${stamp} (local; push it with the release if you push)`);
}

const requested = arg("bump", "none");
const from = arg("from", "HEAD");
const dryRun = process.argv.includes("--dry-run");
const force = process.argv.includes("--force");
const fast = process.argv.includes("--fast");
const fromTree = from === "tree";

const commit = git(["rev-parse", "--verify", `${fromTree ? "HEAD" : from}^{commit}`]);
const short = git(["rev-parse", "--short", commit]);
const subject = git(["log", "-1", "--format=%s", commit]);
const dirty = git(["status", "--porcelain"]).split("\n").filter(Boolean);
const stamp = (fromTree && dirty.length > 0 ? `${short}-dirty` : short) + (fast ? "-fast" : "");
// the app shows the same stamp beside its version (frontend/tauri/buildcommit.ts): git in the snapshot would read
// dirty once the bump writes its package.json, so it is passed down to vite instead of asked for there
process.env.ARC_BUILD_COMMIT = stamp;

// the lines the build carries: the commit's CHANGELOG.md, or the checkout's own for --from tree
const changelog = fromTree ? readFileSync(join(ROOT, "CHANGELOG.md"), "utf8") : git(["show", `${commit}:CHANGELOG.md`]);
const suggested = suggestBump(changelog);
let bump = requested;
if (requested === "auto") {
    bump = suggested.bump;
    const { lines, big } = suggested.sinceMinor;
    console.log(
        `BUMP=auto: CHANGELOG.md's Unreleased has ${describeCounts(suggested.counts)}; since the last minor release ${lines} line(s), ${big} big -> ${bump}`
    );
    if (bump === "patch") {
        console.log(
            `a patch: fewer than the ${MIN_RELEASE_LINES} lines (or ${MIN_RELEASE_BIG} big ones) since the last minor that a minor needs`
        );
    } else if (bump === "none") {
        console.log("nothing a user would notice since the last release: building without a bump");
    }
} else {
    if (!["none", "patch", "minor", "major"].includes(requested)) {
        console.error(`unknown bump "${requested}": use none, patch, minor, major or auto`);
        process.exit(1);
    }
    const tooSmall = bumpTooSmall(requested, suggested.bump);
    if (tooSmall && !force) {
        console.error(`${tooSmall} (${describeCounts(suggested.counts)}).`);
        console.error(`Pass BUMP=${suggested.bump} or BUMP=auto, or FORCE=1 to bump ${requested} anyway.`);
        process.exit(1);
    }
    if (tooSmall) {
        console.warn(`${tooSmall}; FORCE=1, bumping ${requested} anyway`);
    }
}

// Cargo keeps the app crate's artifacts of every version it built: a few weeks of bumps left 5.4 GB of old builds in
// src-tauri/target. A bump recompiles the crate in both profiles anyway, so dropping them costs no build time; its
// dependencies stay. Run before the bump, while Cargo.toml still matches Cargo.lock, so cargo rewrites no lock.
function cleanOldAppBuilds() {
    for (const profile of [["--release"], ["--profile", FAST_PROFILE], []]) {
        const r = spawnSync("cargo", ["clean", "-p", "wave-tauri", ...profile], {
            cwd: join(ROOT, "src-tauri"),
            encoding: "utf8",
        });
        const said = (r.stderr || r.stdout || "").trim().split("\n").at(-1);
        if (r.status !== 0) {
            console.warn(`cargo clean -p wave-tauri ${profile.join(" ")} skipped: ${said || r.error?.message}`);
        } else if (said) {
            console.log(`old wave-tauri builds (${profile.at(-1)?.replace(/^--/, "") ?? "debug"}): ${said}`);
        }
    }
}

// Dates the Unreleased section of the CHANGELOG.md in `dir` as `version`, under a new empty one. In the checkout the
// file is closed as it stands: a line an agent has added there and not committed is dated with this release too, one
// version early, which costs less than leaving the section open.
function closeChangelog(dir, version) {
    const file = join(dir, "CHANGELOG.md");
    const now = new Date();
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const closed = closeUnreleased(readFileSync(file, "utf8"), version, day);
    if (closed == null) {
        return false;
    }
    writeFileSync(file, closed);
    return true;
}

let closedChangelog = false;
if (bump !== "none" && !dryRun) {
    cleanOldAppBuilds();
    // the bump is written to the main checkout, where it gets committed; the snapshot is given the same version below
    run("node", ["version.cjs", bump], ROOT);
    run("node", ["scripts/sync-tauri-version.mjs"], ROOT);
    closedChangelog = closeChangelog(ROOT, readVersion(ROOT));
}

let buildDir = ROOT;
let version;
try {
    if (!fromTree) {
        removeSnapshot(); // a worktree a crashed build left behind
        git(["worktree", "add", "--detach", SNAPSHOT, commit]);
        linkShared(SNAPSHOT, ROOT, SNAPSHOT_SHARED);
        buildDir = SNAPSHOT;
        if (bump !== "none") {
            writeVersion(SNAPSHOT, readVersion(ROOT));
            if (!dryRun) {
                // What's new shows dated releases only: the build carries its own lines under its version
                closeChangelog(SNAPSHOT, readVersion(ROOT));
            }
        }
    }
    version = readVersion(buildDir);
    const profileNote = fast ? `, with the ${FAST_PROFILE} profile` : "";
    console.log(
        `\nbuilding arcterm ${version} from ${fromTree ? "the working tree at " : ""}${stamp} (${subject})${profileNote}`
    );
    if (dryRun) {
        console.log("--dry-run: not building");
    } else {
        // a fresh `task` process: Task reads VERSION once per process, so it must start after the bump
        run("task", ["tauri:build:post-bump", ...(fast ? [`PROFILE=${FAST_PROFILE}`] : [])], buildDir);
        if (fast) {
            publishFastBundle(readVersion(buildDir));
        }
        if (!fromTree && bump !== "none" && commit === git(["rev-parse", "HEAD"])) {
            // cargo rewrote the snapshot's Cargo.lock for the new crate version; hand it over with the bump to commit
            const lock = join("src-tauri", "Cargo.lock");
            if (git(["status", "--porcelain", "--", lock]) === "") {
                copyFileSync(join(SNAPSHOT, lock), join(ROOT, lock));
            }
        }
    }
} finally {
    if (!fromTree) {
        removeSnapshot();
    }
}

if (!dryRun) {
    const out = copyInstaller(version, stamp);
    console.log(`\nbuilt arcterm ${version} from ${stamp} (${subject})${out ? `\n  -> ${out}` : ""}`);
    if (out) {
        const dropped = pruneReleases(join(ROOT, "releases"), out.slice("releases/".length));
        if (dropped.length > 0) {
            console.log(`\nreleases/ keeps the newest ${KEEP_RELEASES}: deleted ${dropped.join(", ")}`);
        }
    }
    if (bump !== "none") {
        if (fromTree) {
            console.log(`\nnot tagged: --from tree builds uncommitted edits no commit holds`);
        } else if (version.endsWith(".0")) {
            tagRelease(version, commit, stamp);
        }
    }
}
if (!fromTree && dirty.length > 0) {
    console.log(`\nleft out: ${dirty.length} uncommitted change(s) in the checkout:`);
    for (const line of dirty.slice(0, 20)) {
        console.log(`  ${line}`);
    }
    if (dirty.length > 20) {
        console.log(`  ... and ${dirty.length - 20} more`);
    }
}
if (bump !== "none" && !dryRun) {
    console.log(`
commit the bump to ${version}: package.json, src-tauri/tauri.conf.json, src-tauri/Cargo.toml, src-tauri/Cargo.lock${
        closedChangelog ? `, CHANGELOG.md (its Unreleased lines are now ${version})` : ""
    }`);
}
