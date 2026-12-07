// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { BlockService } from "@/app/store/services";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type PrimitiveAtom } from "jotai";
import { readTermShapes } from "../term/termpaste";

// keyed by bare block id (BlockControllerRuntimeStatus.blockid, not an oref); undefined = no output seen yet
const lastOutputAtoms = new Map<string, PrimitiveAtom<number | undefined>>();

export function getLastOutputAtom(blockId: string): PrimitiveAtom<number | undefined> {
    let outputAtom = lastOutputAtoms.get(blockId);
    if (!outputAtom) {
        outputAtom = atom(undefined) as PrimitiveAtom<number | undefined>;
        lastOutputAtoms.set(blockId, outputAtom);
    }
    return outputAtom;
}

// keyed like lastOutputAtoms; set when the block's shell process reports done, cleared when it runs again
const procExitAtoms = new Map<string, PrimitiveAtom<{ code: number; at: number } | undefined>>();

export function getProcExitAtom(blockId: string): PrimitiveAtom<{ code: number; at: number } | undefined> {
    let exitAtom = procExitAtoms.get(blockId);
    if (!exitAtom) {
        exitAtom = atom(undefined) as PrimitiveAtom<{ code: number; at: number } | undefined>;
        procExitAtoms.set(blockId, exitAtom);
    }
    return exitAtom;
}

// whether a lead's process runs, as far as this window has seen: none in the roster, or its block reported done, is not
// live; an agent put to sleep is asleep, not gone
export function leadProcessLive(lead: { blockId?: string; sleeping?: unknown } | undefined): boolean {
    if (lead == null) {
        return false;
    }
    return lead.sleeping != null || globalStore.get(getProcExitAtom(lead.blockId ?? "")) == null;
}

// keyed like lastOutputAtoms; the reason the block's controller last refused to start, cleared once it runs
const startErrorAtoms = new Map<string, PrimitiveAtom<string | undefined>>();

export function getStartErrorAtom(blockId: string): PrimitiveAtom<string | undefined> {
    let errAtom = startErrorAtoms.get(blockId);
    if (!errAtom) {
        errAtom = atom(undefined) as PrimitiveAtom<string | undefined>;
        startErrorAtoms.set(blockId, errAtom);
    }
    return errAtom;
}

// keyed like lastOutputAtoms; the block's latest controller status, with the start and exit stamps and the exit code
// Chat's empty state reads an agent that exited before it started a session from (chatempty.ts). An event only reaches a
// window that is open, so a view that needs the status seeds it (seedControllerStatus) as it mounts.
const controllerStatusAtoms = new Map<string, PrimitiveAtom<BlockControllerRuntimeStatus | undefined>>();

export function getControllerStatusAtom(blockId: string): PrimitiveAtom<BlockControllerRuntimeStatus | undefined> {
    let statusAtom = controllerStatusAtoms.get(blockId);
    if (!statusAtom) {
        statusAtom = atom(undefined) as PrimitiveAtom<BlockControllerRuntimeStatus | undefined>;
        controllerStatusAtoms.set(blockId, statusAtom);
    }
    return statusAtom;
}

// The newest version wins (the backend stamps each status with a millisecond clock that a restarted controller's also
// follows), so a read that answers after a newer event does not put the earlier state back. A running status carries no
// exit stamp, so the exit is gone from here once the controller runs again.
function setControllerStatus(status: BlockControllerRuntimeStatus): void {
    const statusAtom = getControllerStatusAtom(status.blockid);
    const cur = globalStore.get(statusAtom);
    if (cur == null || cur.version < status.version) {
        globalStore.set(statusAtom, status);
    }
}

/** Reads the block's controller status once, when this window holds none: the status events before a reload are lost. A
 * block with no controller, or a read that fails, leaves it empty (Chat then reads what the roster says). Resolves true
 * when the store holds the block's status or the backend answered (a block with no controller answers with none), false
 * when the read failed. */
export async function seedControllerStatus(blockId: string): Promise<boolean> {
    if (globalStore.get(getControllerStatusAtom(blockId)) != null) {
        return true;
    }
    try {
        const status = await BlockService.GetControllerStatus(blockId);
        if (status?.blockid) {
            setControllerStatus(status);
        }
        return true;
    } catch (e) {
        console.log("controller status of block", blockId, "not read:", e);
        return false;
    }
}

// a read that failed is tried again on a later roster change, after a gap that doubles with each failure, and not after
// SEED_MAX_FAILURES of them: a block that keeps failing is not read on every change for the rest of the window
export const SEED_MAX_FAILURES = 4;
export const SEED_RETRY_MS = 2000;

/** seedControllerStatusOnce's record of one block in this window: a read in flight, an answer (the block is done with),
 * or the failed reads so far and when the last one failed. */
export type SeedRecord = { inFlight: boolean; answered: boolean; failures: number; lastFailAt: number };

/** Pure: whether seedControllerStatusOnce reads the block now (UnixMilli). Never while a read is in flight or once one
 * answered; after a failure, once SEED_RETRY_MS × 2^(failures−1) passed since it, until SEED_MAX_FAILURES failed. */
export function seedReadDue(rec: SeedRecord | undefined, now: number): boolean {
    if (rec == null) {
        return true;
    }
    if (rec.inFlight || rec.answered || rec.failures >= SEED_MAX_FAILURES) {
        return false;
    }
    return now - rec.lastFailAt >= SEED_RETRY_MS * 2 ** (rec.failures - 1);
}

/** Pure: the block's record once a read ends: answered, or one more failure stamped at now. */
export function seedReadEnded(rec: SeedRecord | undefined, answered: boolean, now: number): SeedRecord {
    if (answered) {
        return { inFlight: false, answered: true, failures: rec?.failures ?? 0, lastFailAt: rec?.lastFailAt ?? 0 };
    }
    return { inFlight: false, answered: false, failures: (rec?.failures ?? 0) + 1, lastFailAt: now };
}

const seedRecords = new Map<string, SeedRecord>();

/** seedControllerStatus, once per block per window: for a caller that runs on every roster change (cockpitshell.tsx
 * ShellSync). A block with no controller answers with no status, so without this record such a block would be read
 * again on every change. A status it did seed stays current through the controllerstatus subscription, and a later
 * start of that controller arrives as an event, so one answered read is enough. A read that failed (a reload's RPC not
 * ready yet) is tried again on a later call, with the backoff seedReadDue holds. */
export async function seedControllerStatusOnce(blockId: string): Promise<void> {
    const rec = seedRecords.get(blockId);
    if (!seedReadDue(rec, Date.now())) {
        return;
    }
    seedRecords.set(blockId, {
        inFlight: true,
        answered: false,
        failures: rec?.failures ?? 0,
        lastFailAt: rec?.lastFailAt ?? 0,
    });
    const answered = await seedControllerStatus(blockId);
    seedRecords.set(blockId, seedReadEnded(rec, answered, Date.now()));
}

// for tests: forget every block seedControllerStatusOnce has read
export function resetSeedRecords() {
    seedRecords.clear();
}

// set by devmock.ts while a dev fixture roster stands in for the live one (a CDP scenario's): its agents name blocks
// that do not exist. This module never imports devmock.ts, which a production build leaves out.
let fixtureRoster = false;
export function setFixtureRoster(on: boolean) {
    fixtureRoster = on;
    if (!on) {
        return;
    }
    // A refusal recorded before the flag went on (an earlier scenario set the same made-up blocks without it) is the
    // fixture's too, and nothing else clears it: a made-up block never sends the controllerstatus "running" that would.
    for (const errAtom of startErrorAtoms.values()) {
        if (fixtureBlockMissing(true, globalStore.get(errAtom) ?? "")) {
            globalStore.set(errAtom, undefined);
        }
    }
}

// Pure: whether a refused start is a fixture's made-up block rather than an agent that failed. The surface starts the
// controller of whichever agent it focuses, and a fixture's block is never there, so each focused fixture agent read
// "failed to start" (idle, red) and a scenario about its working state failed on it.
export function fixtureBlockMissing(fixture: boolean, message: string): boolean {
    return fixture && /error getting block\b.*\bnot found/i.test(message);
}

// every controller start goes through here, so a refusal reaches the roster instead of only the console
export async function resyncController(data: CommandControllerResyncData): Promise<void> {
    const errAtom = getStartErrorAtom(data.blockid);
    try {
        await RpcApi.ControllerResyncCommand(TabRpcClient, data);
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (fixtureBlockMissing(fixtureRoster, message)) {
            globalStore.set(errAtom, undefined);
            return;
        }
        globalStore.set(errAtom, message);
        throw e;
    }
    globalStore.set(errAtom, undefined);
}

/** Runs an agent's block launch again, at its terminal's last size: a forced resync stops the old controller and starts
 * the launch, so the status turns running or the process ends again with a newer start stamp; a refused one reaches the
 * roster as the agent's start error (resyncController). Chat's exited Restart and the Restart a failed send's toast
 * offers (agentcomposer.tsx) both run it. */
export async function restartAgentProcess(tabId: string, blockId: string): Promise<void> {
    const shape = readTermShapes(blockId).at(-1);
    await resyncController({
        tabid: tabId,
        blockid: blockId,
        forcerestart: true,
        rtopts: shape != null ? { termsize: { rows: shape.rows, cols: shape.cols } } : undefined,
    });
}

let subscribed = false;
export function setupControllerStatusSubscription() {
    if (subscribed) {
        return;
    }
    subscribed = true;
    waveEventSubscribeSingle({
        eventType: "controllerstatus",
        handler: (event) => {
            const data = event.data;
            if (!data?.blockid) {
                return;
            }
            setControllerStatus(data);
            if (data.shellprocstatus === "done") {
                globalStore.set(getProcExitAtom(data.blockid), { code: data.shellprocexitcode, at: Date.now() });
            } else if (data.shellprocstatus === "running") {
                globalStore.set(getProcExitAtom(data.blockid), undefined);
                globalStore.set(getStartErrorAtom(data.blockid), undefined);
            }
            if (data.lastoutputts) {
                globalStore.set(getLastOutputAtom(data.blockid), data.lastoutputts);
            }
        },
    });
}
