// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { useCallback, useEffect, useRef, useState } from "react";
import { startLedgerPoll, type LedgerPoll, type LedgerState } from "./ledgerpoll";

// a first read follows every pointer and asks git for the texts at their commits
const READ_TIMEOUT_MS = 60_000;

/** The ledger under root (the folder holding .arc), kept current while mounted; nothing for a null root. */
export function useResearchLedger(root: string | null): LedgerState & { refresh: () => void } {
    const [state, setState] = useState<(LedgerState & { root: string }) | null>(null);
    const pollRef = useRef<LedgerPoll | null>(null);

    useEffect(() => {
        setState(null);
        if (root == null) {
            return;
        }
        const poll = startLedgerPoll(
            root,
            (data) => RpcApi.ResearchLedgerCommand(TabRpcClient, data, { timeout: READ_TIMEOUT_MS }),
            (next) => setState({ root, ...next })
        );
        pollRef.current = poll;
        return () => {
            poll.stop();
            pollRef.current = null;
        };
    }, [root]);

    const refresh = useCallback(() => pollRef.current?.refresh(), []);
    // the render before the effect still holds the old root's state
    const mine = state?.root === root ? state : null;
    return { ledger: mine?.ledger ?? null, error: mine?.error ?? null, refresh };
}
