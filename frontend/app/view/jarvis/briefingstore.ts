// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Briefing load lifecycle: one RPC per entry, a validated persisted visit cursor, generation-guarded
// snapshot writes, the launch-local landing guard, and the Brief composer's draft.

import { startBootRead, type BootRead } from "@/app/store/bootread";
import { globalStore } from "@/app/store/jotaiStore";
import { onWSReconnect } from "@/app/store/ws";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type Atom, type PrimitiveAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { BRIEFING_FIXTURES, type BriefingFixtureName } from "./briefingfixtures";
import { SEVEN_DAYS_MS } from "./briefingmodel";
import { effortOverlaysAtom, overlaidEfforts } from "./effortoverlay";

export interface BriefingSnapshot {
    state: WorkState;
    queryStartedAt: number;
    actualCursor: number;
    complete: boolean;
}

export interface BriefingLoadState {
    snapshot: BriefingSnapshot | null;
    loading: boolean;
    error: string | null;
}

// The visit cursor: browser-profile-wide and all-project (Briefing ignores Space scope by design).
// getOnInit is load-bearing — the boot landing reads the stored value in the same tick it decides.
export const briefingCursorAtom = atomWithStorage<number | null>("jarvis.briefing.lastseen", null, undefined, {
    getOnInit: true,
});

// the briefing as the server last gave it, without what the person did since (effortoverlay.ts): for a reader that must
// not act on a change the server may still refuse. Everything else reads briefingStateAtom.
export const fetchedBriefingStateAtom = atom<BriefingLoadState>({
    snapshot: null,
    loading: false,
    error: null,
}) as PrimitiveAtom<BriefingLoadState>;

// DEV/CDP fixture seam (mirrors jarvisstore's activeFixtureAtom): a selected fixture replaces the
// fetched load state. Compiled out of production builds.
const DEV_FIXTURES = import.meta.env.DEV;
export const briefingFixtureAtom = atom<BriefingFixtureName | null>(null) as PrimitiveAtom<BriefingFixtureName | null>;

// The archived initiatives as the server last gave them, and when they were asked for. Here rather than in
// effortstore.ts because an initiative just unarchived is drawn from this list until the briefing holds it.
export const fetchedArchivedAtom = atom<{ efforts: EffortSummary[]; askedAt: number }>({
    efforts: [],
    askedAt: 0,
}) as PrimitiveAtom<{ efforts: EffortSummary[]; askedAt: number }>;

export const briefingStateAtom: Atom<BriefingLoadState> = atom((get) => {
    if (DEV_FIXTURES) {
        const fixture = get(briefingFixtureAtom);
        if (fixture != null) {
            return BRIEFING_FIXTURES[fixture].load;
        }
    }
    const load = get(fetchedBriefingStateAtom);
    const snap = load.snapshot;
    if (snap == null) {
        return load;
    }
    const own = snap.state.efforts ?? [];
    const efforts = overlaidEfforts(
        own,
        snap.queryStartedAt,
        get(fetchedArchivedAtom).efforts,
        get(effortOverlaysAtom),
        true
    );
    return efforts === own ? load : { ...load, snapshot: { ...snap, state: { ...snap.state, efforts } } };
});

// FetchWorkState walks every ledger leg (channel runs, transcript scans, vault) and routinely takes
// well past the server's 5s default RPC budget (measured ~14s on a warm corpus) — the same EC-TIME
// trap the ask CLI raised its timeout for. Raised here so the briefing landing actually loads.
export const stateRpcTimeoutMs = 180_000;

// every load gets a generation; only the latest may write the snapshot. Guards React remounts and
// rapid subject changes without a backend write or lock.
let loadGeneration = 0;

function validCursor(v: unknown, at: number): v is number {
    return typeof v === "number" && Number.isFinite(v) && v > 0 && v <= at;
}

// A failed snapshot read is tried again after each of these waits while the Brief is open (startBriefingFeed). The read
// takes ~14 s on a warm corpus, and wavesrv finishes one the app gave up on (the transcript scan takes no ctx), so the
// first retry waits about one read and the rest double: a retry never piles a second scan on a server still busy with
// the last. The run queue's 1/2/5/10/30 s (BOOT_READ_RETRY_MS) is for a read that takes milliseconds.
export const BRIEFING_RETRY_MS: readonly number[] = [15_000, 30_000, 60_000, 120_000, 300_000];

// one snapshot read. It writes the snapshot, or the error the Brief's banner reads, unless a newer read started
// meanwhile; it rejects when it failed (and no newer read took its place), so the Brief's feed tries again.
async function readBriefing(): Promise<void> {
    const gen = ++loadGeneration;
    const queryStartedAt = Date.now();
    const sevenDaysAgo = queryStartedAt - SEVEN_DAYS_MS;
    const stored = globalStore.get(briefingCursorAtom);
    const actualCursor = validCursor(stored, queryStartedAt) ? stored : sevenDaysAgo;
    // min() serves both requirements in one request: the client filters Delta back to actualCursor,
    // while the response still carries the stable seven-day Shipped window when the cursor is newer.
    const fetchSince = Math.min(actualCursor, sevenDaysAgo);
    globalStore.set(fetchedBriefingStateAtom, {
        snapshot: globalStore.get(fetchedBriefingStateAtom).snapshot,
        loading: true,
        error: null,
    });
    try {
        const rtn = await RpcApi.JarvisStateCommand(
            TabRpcClient,
            { project: "", sincems: fetchSince },
            { timeout: stateRpcTimeoutMs }
        );
        if (gen !== loadGeneration) {
            return; // superseded
        }
        const state = rtn.state;
        const complete = state.sources.runs === true && state.sources.dossiers === true;
        globalStore.set(briefingAckAtom, "waiting");
        globalStore.set(fetchedBriefingStateAtom, {
            snapshot: { state, queryStartedAt, actualCursor, complete },
            loading: false,
            error: null,
        });
    } catch (e) {
        if (gen !== loadGeneration) {
            return;
        }
        // keep any previous snapshot visible; the view renders the failure banner from `error`.
        globalStore.set(fetchedBriefingStateAtom, {
            snapshot: globalStore.get(fetchedBriefingStateAtom).snapshot,
            loading: false,
            error: errorText(e),
        });
        throw e;
    }
}

// the newest read still on its way, so the Brief opening during the launch's first load waits for it (startBriefingFeed)
let pendingRead: Promise<void> | null = null;

function trackedRead(): Promise<void> {
    const p = readBriefing();
    pendingRead = p;
    p.then(
        () => {},
        () => {}
    ).finally(() => {
        if (pendingRead === p) {
            pendingRead = null;
        }
    });
    return p;
}

export async function loadBriefingAsync(): Promise<void> {
    try {
        await trackedRead();
    } catch {
        // already in fetchedBriefingStateAtom.error, which the Brief's banner shows
    }
}

// the open Brief's feed (startBriefingFeed): while there is one, every loadBriefing goes through it
let briefingFeed: BootRead | null = null;

export function loadBriefing(): void {
    if (briefingFeed != null) {
        briefingFeed.read();
    } else {
        void loadBriefingAsync();
    }
}

/** The open Brief's snapshot (bootread.ts): read now, again after each BRIEFING_RETRY_MS step when a read fails, and
 *  again each time the socket comes back, since an event sent while it was down (runchunks:changed) never arrives. A
 *  failed boot read used to leave the error banner and a stale Activity until a visit or Refresh. Until the returned
 *  stop, loadBriefing goes through this feed, so a Refresh or an event's re-read takes the place of a pending retry
 *  instead of adding a read beside it. An open while the first load is still on its way (preloadBriefing) waits for that
 *  load: a second read would supersede it and start the slow wait over. */
export function startBriefingFeed(onReconnect: (handler: () => void) => () => void = onWSReconnect): () => void {
    let first = true;
    const feed = startBootRead({
        read: () => {
            const join = first && globalStore.get(fetchedBriefingStateAtom).snapshot == null ? pendingRead : null;
            first = false;
            return join ?? trackedRead();
        },
        // readBriefing wrote it: a newer read meanwhile wins by loadGeneration, whoever started it
        land: () => {},
        fail: (e, attempt) => {
            const next = BRIEFING_RETRY_MS[attempt];
            console.warn(
                `[briefing] snapshot not read (try ${attempt + 1}), ${next != null ? `again in ${next / 1000} s` : "again when the link comes back"}:`,
                errorText(e)
            );
        },
        onReconnect,
        retryMs: BRIEFING_RETRY_MS,
    });
    briefingFeed = feed;
    return () => {
        feed.stop();
        if (briefingFeed === feed) {
            briefingFeed = null;
        }
    };
}

function errorText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

// For a reader outside the Brief (Sprout's review line): the briefing loaded once, when no snapshot is in and none is
// on its way. A load never advances the visit cursor (that waits on the Brief's dwell, ackBriefingVisit), so loading
// it here leaves the Brief's "since you looked" as it was.
export function loadBriefingIfNone(): void {
    const st = globalStore.get(fetchedBriefingStateAtom);
    if (st.snapshot == null && !st.loading) {
        loadBriefing();
    }
}

// late enough to stay out of the launch's own work (terminals, transcripts, the roster)
export const BRIEFING_PRELOAD_DELAY_MS = 5000;

// Loads the first briefing in the background after launch, so the first Jarvis open draws at once. That load is the slow
// one: wavesrv has to parse the newest transcripts and runs first (3.7 s cold, 0.35 s after, on 5,737 runs, 2026-12-17).
// Returns the cancel.
export function preloadBriefing(): () => void {
    const timer = setTimeout(loadBriefingIfNone, BRIEFING_PRELOAD_DELAY_MS);
    return () => clearTimeout(timer);
}

// --- visit acknowledgment (dwell-based; the safe consequence of skipping it is repetition) --------
export type BriefingAckState = "idle" | "waiting" | "saved" | "failed";
export const briefingAckAtom = atom<BriefingAckState>("idle") as PrimitiveAtom<BriefingAckState>;

// Advances the visit cursor to the current snapshot's query start. Called by the view after a short
// dwell on loaded content, not at load completion — a glance-and-close must not mark the delta seen.
export function ackBriefingVisit(): void {
    const st = globalStore.get(fetchedBriefingStateAtom);
    if (st.snapshot == null || !st.snapshot.complete || st.loading) {
        return;
    }
    try {
        // re-read before the write: a slower second window must not regress a cursor another window
        // already advanced past its own query start. Only positivity is re-checked — a peer's cursor
        // may legitimately exceed this snapshot's queryStartedAt.
        const cur = globalStore.get(briefingCursorAtom);
        const curValid = typeof cur === "number" && Number.isFinite(cur) && cur > 0;
        globalStore.set(briefingCursorAtom, Math.max(curValid ? cur : 0, st.snapshot.queryStartedAt));
        globalStore.set(briefingAckAtom, "saved");
    } catch {
        // keep the accepted snapshot and say the marker was not saved; repetition beats a lost event.
        globalStore.set(briefingAckAtom, "failed");
    }
}

// "mark seen" (design L287, L1794): the visit cursor jumps to this snapshot's query start now instead of
// after the dwell, and the Brief re-reads so Behind you empties. Returns the undo.
export function markBriefingSeen(): () => void {
    const prev = globalStore.get(briefingCursorAtom);
    const st = globalStore.get(fetchedBriefingStateAtom);
    if (st.snapshot == null) {
        return () => {};
    }
    globalStore.set(briefingCursorAtom, st.snapshot.queryStartedAt);
    loadBriefing();
    return () => {
        globalStore.set(briefingCursorAtom, prev);
        loadBriefing();
    };
}

// Refresh uses the same load and cursor rules as reopening Briefing.
export function refreshBriefing(): void {
    loadBriefing();
}

// --- launch-local landing guard (once per Wave frontend load, survives surface unmounts) ----------
let landingConsumed = false;
export function briefingLandingConsumed(): boolean {
    return landingConsumed;
}
export function consumeBriefingLanding(): void {
    landingConsumed = true;
}

// the Brief composer's draft. Module scope so it survives the surface unmounting on a nav switch.
export const briefDraftAtom = atom("");

// The once-per-launch guard on the Brief's subject restore. Session-scoped: the Brief unmounts on every nav
// switch, so a restore keyed to the surface would re-run — and re-open a peek the user had already closed —
// every time they came back.
export const briefRestoreConsumedAtom = atom(false) as PrimitiveAtom<boolean>;
