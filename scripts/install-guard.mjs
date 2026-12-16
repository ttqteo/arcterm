// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// `task install` runs this first. Installing closes arcterm, which cuts off a run's final stage: the command it is on
// (a Final can take 30 minutes) starts over once arcterm is back. So with one running it names the run and stops, and
// `task install FORCE=1` (--force here) installs anyway. With no arcterm to ask there is nothing to cut off.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const STEPS = { tree: "its tree", check: "Check", verify: "Verify", final: "Final" };
const RUNNING = new Set(["checking", "final", "verifying"]);

// finalsCutOff reads `wsh runs show --json` answers for the runs whose final stage is running.
export function finalsCutOff(shows) {
    return shows
        .filter((s) => RUNNING.has(s.dag?.group?.final?.state))
        .map((s) => ({
            id: s.run.id.slice(0, 8),
            goal: (s.run.goal ?? "").split("\n")[0].slice(0, 80),
            at: STEPS[s.dag.group.final.step] ?? "the verifier",
        }));
}

export function guardMessage(finals) {
    return [
        "Not installed: it would close arcterm while a run's final stage is running.",
        ...finals.map((f) => `  ${f.id} is at ${f.at}: ${f.goal}`),
        "What that stage is running now would start over. Wait for it to end, or install anyway: task install FORCE=1",
    ].join("\n");
}

function readShows() {
    const wsh = join(homedir(), ".arc", "bin", process.platform === "win32" ? "wsh.exe" : "wsh");
    if (!existsSync(wsh)) {
        return [];
    }
    const ask = (...args) =>
        JSON.parse(
            execFileSync(wsh, ["runs", ...args, "--json"], {
                encoding: "utf8",
                timeout: 30_000,
                maxBuffer: 256 * 1024 * 1024,
                stdio: ["ignore", "pipe", "pipe"],
            })
        );
    return ask("list", "--all", "--limit", "500")
        .runs.map((r) => r.run)
        .filter((r) => r.mode === "orchestrator" && r.status === "executing")
        .map((r) => ask("show", r.id, "--channel", r.channeloid));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && !process.argv.includes("--force")) {
    let finals = [];
    try {
        finals = finalsCutOff(readShows());
    } catch (e) {
        const why = String(e.stderr || e.message).trim().split("\n")[0];
        console.log(`could not ask arcterm whether a final stage is running, so installing without that check: ${why}`);
    }
    if (finals.length > 0) {
        console.error(guardMessage(finals));
        process.exit(1);
    }
}
