// Moves a verify.mjs run's shots and manifest into a Final's out dir (ARC_FINAL_OUT), where the engine reads them
// (pkg/orchestrate/finalshots.go). final-verify.mjs does it once the run ends; verify.mjs does it after each scenario
// as well when it is given the dir (ARC_VERIFY_OUT), so a Final the engine kills at its time limit still leaves the
// scenarios it finished, and which ones it never reached.
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const SHOTS_DIR = "cdp-shots";

// verify.mjs's manifest lists files relative to cdp-shots/; the engine reads them relative to ARC_FINAL_OUT, where
// the copied dir keeps its name
export function finalManifest(manifest) {
    return manifest.map((entry) => ({ ...entry, files: entry.files.map((f) => `${SHOTS_DIR}/${f}`) }));
}

// Copies this run's shots into <out>/cdp-shots: the files its shots.json names, the contact sheet and the manifest. The
// whole folder went before, so shots an earlier hand run left in the tree reached the Final's out dir beside this run's
// and its verifier could take a stale one for this run's. With no manifest to go by, the folder is copied whole.
export function copyRunShots(shotsDir, out) {
    const dest = join(out, SHOTS_DIR);
    let manifest = null;
    try {
        manifest = JSON.parse(readFileSync(join(shotsDir, "shots.json"), "utf8"));
    } catch {
        manifest = null;
    }
    if (!Array.isArray(manifest)) {
        cpSync(shotsDir, dest, { recursive: true });
        return;
    }
    const files = new Set(["index.html", "shots.json"]);
    for (const entry of manifest) for (const f of entry.files ?? []) files.add(f);
    for (const f of files) {
        const src = join(shotsDir, f);
        if (!existsSync(src)) continue;
        mkdirSync(dirname(join(dest, f)), { recursive: true });
        cpSync(src, join(dest, f));
    }
}

// writes nothing when verify.mjs never wrote its manifest: the engine then lists the pngs itself. A manifest that
// cannot be read is reported and left out the same way, so it never replaces verify's result. Written beside and
// renamed over, so a run killed mid-write leaves the last whole manifest
export function writeFinalManifest(shotsDir, out) {
    const src = join(shotsDir, "shots.json");
    if (!existsSync(src)) return;
    try {
        const manifest = JSON.parse(readFileSync(src, "utf8"));
        const dest = join(out, "shots.json");
        writeFileSync(`${dest}.tmp`, JSON.stringify(finalManifest(manifest), null, 2));
        renameSync(`${dest}.tmp`, dest);
    } catch (e) {
        console.log(`could not write ${join(out, "shots.json")} from ${src}: ${e.message}`);
    }
}

// Both of the above: the run's shots and its manifest, as they stand, into out.
export function publishShots(shotsDir, out) {
    copyRunShots(shotsDir, out);
    writeFinalManifest(shotsDir, out);
}

// Empties the tree's shots folder before a Final's verify.mjs runs. verify.mjs writes there and leaves it, so one that died
// before its first write (an attach that found no page) left the last round's manifest in the tree, and the copy above
// published it as this round's result: run e690b339's Final round 2 ran no scenario and reported round 1's failure.
// Best-effort: a file it cannot remove is left, and freshShots below keeps it from being published.
export function clearRunShots(shotsDir) {
    try {
        rmSync(shotsDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    } catch (e) {
        console.log(`could not empty ${shotsDir} before the run: ${e.message}`);
    }
}

// whether verify.mjs wrote its manifest at or after sinceMs, this run's start: only then are the folder's shots this run's
export function freshShots(shotsDir, sinceMs) {
    try {
        return statSync(join(shotsDir, "shots.json")).mtimeMs >= sinceMs;
    } catch {
        return false;
    }
}
