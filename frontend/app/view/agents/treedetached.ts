// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: which detached commands (`wsh detach`, the Detached poll in detachedstore.ts) the Agent tree shows under which
// row, and the words of each row. A row holds the launches its tab ran, oldest first, so a row does not jump when one
// stops. A running launch reads like a background task's row; a stopped one says when it stopped and keeps the last
// line of its log. Cutting a long command or line short is the row's CSS, not this model's. No React and no Wave
// runtime imports, so it is unit-testable on its own.

import { formatAgeShort } from "./agentsviewmodel";
import { clockTime } from "./monitortasks";
import type { BackgroundTask } from "./transcriptprojection";

/** What the tree needs of a detached launch (the generated DetachedLaunch fits). */
export type TreeDetached = {
    pid: number;
    startms: number;
    cmd?: string;
    log?: string;
    owner?: { tabid?: string };
    stopms?: number; // set once wavesrv first saw it stopped; 0 or absent while it runs
    tail?: string[]; // the log's last non-empty lines, saved when it stopped
};

/** One detached launch under its tab's row: the words of its row. */
export interface DetachedTreeRow<L extends TreeDetached = TreeDetached> {
    key: string; // `detached:<pid>:<startms>`: the launch's identity (a pid alone can be reused), also its peek id
    launch: L;
    label: string; // the command on one line, or "detached command" when there is none
    sub: string; // `detached · running · 5m`, or `detached · stopped · 14:32:05`
    lastLine: string | null; // a stopped launch's third line: the tail's last non-empty line; null while it runs
    stopped: boolean;
}

const NO_COMMAND = "detached command";

function stopped(l: TreeDetached): boolean {
    return (l.stopms ?? 0) > 0;
}

function launchKey(l: TreeDetached): string {
    return `detached:${l.pid}:${l.startms}`;
}

// one line, whatever the command's own line breaks and runs of spaces
function commandLabel(l: TreeDetached): string {
    return (l.cmd ?? "").replace(/\s+/g, " ").trim() || NO_COMMAND;
}

function lastTailLine(l: TreeDetached): string | null {
    const tail = l.tail ?? [];
    for (let i = tail.length - 1; i >= 0; i--) {
        const line = tail[i].trim();
        if (line !== "") {
            return line;
        }
    }
    return null;
}

/** Pure: the detached rows a tree row holds: the launches whose owner is its tab (`owner.tabid`, as rowServers
 *  attaches a server), oldest `startms` first. None before the first reading. */
export function rowDetached<L extends TreeDetached>(
    launches: readonly L[] | null,
    tabId: string,
    now: number
): DetachedTreeRow<L>[] {
    return (launches ?? [])
        .filter((l) => l.owner?.tabid === tabId)
        .sort((a, b) => a.startms - b.startms)
        .map((launch) => {
            const isStopped = stopped(launch);
            return {
                key: launchKey(launch),
                launch,
                label: commandLabel(launch),
                sub: isStopped
                    ? `detached · stopped · ${clockTime(launch.stopms!)}`
                    : `detached · running · ${formatAgeShort(Math.max(0, now - launch.startms))}`,
                lastLine: isStopped ? lastTailLine(launch) : null,
                stopped: isStopped,
            };
        });
}

/** Pure: the BackgroundTask the peek opens for a detached row, so the peek's resize, tail-follow and dismiss code is
 *  reused: its ids are the row's key, its output file the launch's log, its end the stop time. */
export function detachedPeekTask(launch: TreeDetached): BackgroundTask {
    const key = launchKey(launch);
    const command = (launch.cmd ?? "").trim();
    return {
        toolUseId: key,
        taskId: key,
        label: commandLabel(launch),
        command: command === "" ? undefined : command,
        status: stopped(launch) ? "stopped" : "running",
        outputFile: launch.log === "" ? undefined : launch.log,
        startMs: launch.startms,
        endMs: stopped(launch) ? launch.stopms : undefined,
    };
}
