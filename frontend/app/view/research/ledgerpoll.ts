// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// One root's ledger, asked for again every 2 s with the stamp of what is held, so an unchanged one costs wavesrv a few
// stat calls. Never two reads at a time, and none while the window is hidden. A new root is a new poll.

import { pageHidden, pollWhileShown, type VisibilityDoc } from "@/app/element/pagehidden";

export const LEDGER_POLL_MS = 2000;

/** what the views draw: the last ledger read, and why the latest read failed */
export type LedgerState = { ledger: ResearchLedger | null; error: string | null };

export type LedgerPoll = {
    /** reads now; during a read, once more after it */
    refresh: () => void;
    /** reads no more, and drops the answer of a read in flight */
    stop: () => void;
};

export function startLedgerPoll(
    root: string,
    read: (data: CommandResearchLedgerData) => Promise<ResearchLedger>,
    show: (state: LedgerState) => void,
    doc: VisibilityDoc | undefined = globalThis.document
): LedgerPoll {
    let held: LedgerState = { ledger: null, error: null };
    let inFlight = false;
    let again = false;
    let stopped = false;

    const publish = (next: LedgerState) => {
        // an unchanged answer redraws nothing
        if (next.ledger !== held.ledger || next.error !== held.error) {
            held = next;
            show(next);
        }
    };

    const readNow = async () => {
        if (stopped || inFlight || pageHidden(doc)) {
            return;
        }
        inFlight = true;
        let next: LedgerState;
        try {
            const answer = await read({ root, since: held.ledger?.stamp ?? "" });
            next = { ledger: answer.unchanged ? held.ledger : answer, error: null };
        } catch (e) {
            next = { ledger: held.ledger, error: e instanceof Error ? e.message : String(e) };
        }
        inFlight = false;
        if (stopped) {
            return;
        }
        publish(next);
        if (again) {
            again = false;
            void readNow();
        }
    };

    const dispose = pollWhileShown(() => void readNow(), LEDGER_POLL_MS, doc);
    void readNow();

    return {
        refresh: () => {
            // the read in flight may have been answered before what the caller just did
            again = inFlight;
            void readNow();
        },
        stop: () => {
            stopped = true;
            dispose();
        },
    };
}
