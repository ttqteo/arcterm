// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The guard behind "Large answers: cut each to what its caller shows" (docs/superpowers/specs/2026-12-09-large-launch-answers-design.md,
// decision 4): a run list read with none of the cutting options sends every run whole, 40 MB for one project. Every call
// site of the two run-list commands in frontend/ must ask at least one of them, so a new caller that forgets fails here
// rather than lagging the app.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const CALL = /\b(GetChannelRunsCommand|GetChannelRunChangesCommand)\(/g;
// what makes a list answer smaller: runs cut to a goal's first line, only the runs a session started, only the runs in
// the land line
const CUTTING = /\b(goalmax|originonly|landline)\b/;

/** the text between the `(` at `open` and its matching `)` */
function argumentsAt(source: string, open: number): string {
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        if (source[i] === "(") {
            depth++;
        } else if (source[i] === ")" && --depth === 0) {
            return source.slice(open + 1, i);
        }
    }
    return source.slice(open + 1);
}

/** Pure: the calls in `source` of a run-list command, each as its text. The generated client's declarations
 *  (`GetChannelRunsCommand(client: WshClient, …)`) are not calls. */
export function runListCalls(source: string): string[] {
    const out: string[] = [];
    for (const m of source.matchAll(CALL)) {
        const args = argumentsAt(source, (m.index ?? 0) + m[0].length - 1);
        if (!/^\s*client\s*:/.test(args)) {
            out.push(`${m[1]}(${args.replace(/\s+/g, " ").trim()})`);
        }
    }
    return out;
}

/** Pure: the calls among those whose argument asks none of the cutting options */
export function uncutRunListCalls(source: string): string[] {
    return runListCalls(source).filter((call) => !CUTTING.test(call));
}

describe("uncutRunListCalls", () => {
    it("passes a call that cuts the goal, one that asks the origin runs and one that asks the land line", () => {
        const src = `
            RpcApi.GetChannelRunsCommand(TabRpcClient, { channelid: id, goalmax: RUN_GOAL_MAX });
            RpcApi.GetChannelRunsCommand(TabRpcClient, { channelid: id, originonly: true });
            RpcApi.GetChannelRunsCommand(TabRpcClient, { channelid: id, landline: true });
            RpcApi.GetChannelRunChangesCommand(TabRpcClient, {
                channelid: channelId,
                known: knownRunVersions(held),
                goalmax: RUN_GOAL_MAX,
            });
        `;
        expect(runListCalls(src)).toHaveLength(4);
        expect(uncutRunListCalls(src)).toEqual([]);
    });

    it("fails a call that asks none of them, in either command", () => {
        const src = `
            RpcApi.GetChannelRunsCommand(TabRpcClient, { channelid: c.oid });
            RpcApi.GetChannelRunChangesCommand(TabRpcClient, { channelid: channelId, known: {} });
        `;
        expect(uncutRunListCalls(src)).toEqual([
            "GetChannelRunsCommand(TabRpcClient, { channelid: c.oid })",
            "GetChannelRunChangesCommand(TabRpcClient, { channelid: channelId, known: {} })",
        ]);
    });

    it("fails a call whose request is a variable, which it cannot read", () => {
        expect(uncutRunListCalls("RpcApi.GetChannelRunsCommand(TabRpcClient, req)")).toHaveLength(1);
    });

    it("does not read the generated client's declarations as calls", () => {
        const src = `
            GetChannelRunChangesCommand(client: WshClient, data: CommandGetChannelRunChangesData, opts?: RpcOpts): Promise<X> {
            GetChannelRunsCommand(client: WshClient, data: CommandGetChannelRunsData, opts?: RpcOpts): Promise<X> {
        `;
        expect(runListCalls(src)).toEqual([]);
    });

    it("reads a call whose option comes after a nested call", () => {
        const src = "RpcApi.GetChannelRunsCommand(TabRpcClient, { channelid: pick(a, b), goalmax: 300 })";
        expect(uncutRunListCalls(src)).toEqual([]);
    });
});

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

function sourceFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name !== "node_modules") {
                out.push(...sourceFiles(path));
            }
        } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
            out.push(path);
        }
    }
    return out;
}

describe("every run-list read in frontend/ is cut", () => {
    it("asks goalmax, originonly or landline at each GetChannelRunsCommand and GetChannelRunChangesCommand call", () => {
        const files = sourceFiles(ROOT);
        // a scan that found no source would pass for the wrong reason
        expect(files.length).toBeGreaterThan(100);
        const offenders: string[] = [];
        let calls = 0;
        for (const file of files) {
            const source = readFileSync(file, "utf8");
            calls += runListCalls(source).length;
            for (const call of uncutRunListCalls(source)) {
                offenders.push(`${relative(ROOT, file).split(sep).join("/")}: ${call}`);
            }
        }
        // the scan saw the callers it guards (channelsstore, palette-data, openref, projecthistorystore, runoriginstore)
        expect(calls).toBeGreaterThanOrEqual(5);
        expect(offenders).toEqual([]);
        // it reads some 2,600 files: well under a second alone, but a loaded machine starves the worker (28 s seen)
    }, 90_000);
});
