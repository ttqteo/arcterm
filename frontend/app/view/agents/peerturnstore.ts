// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The stream of a peer agent's turn (peerturn.ts), held open only while its page is on screen and it works: closing it
// ends the request to the other machine too.

import { globalStore } from "@/app/store/jotaiStore";
import { addWSReconnectHandler, removeWSReconnectHandler } from "@/app/store/ws";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type PrimitiveAtom } from "jotai";
import { atomFamily } from "jotai/utils";

// the server ends every RPC at its timeout, streams included; this one ends when the page lets go of it
const STREAM_TIMEOUT_MS = 31536000000;

/** The turn of a peer agent as last sent, by `<machine>:<tab>`; kept after its stream closes, until the next one. */
export const peerTurnAtom = atomFamily((_id: string) => atom<PeerTurn | null>(null) as PrimitiveAtom<PeerTurn | null>);

/** Follows an agent's turn until the returned function is called. A machine whose build sends none leaves the page as it
 *  was: it reads the answer once the turn ends. */
export function followPeerTurn(machine: string, tab: string): () => void {
    const slot = peerTurnAtom(`${machine}:${tab}`);
    globalStore.set(slot, null);
    let stop = () => {};
    const open = () => {
        stop();
        let ended = false;
        const gen = RpcApi.PeerAgentsFollowCommand(TabRpcClient, { machine, tab }, { timeout: STREAM_TIMEOUT_MS });
        stop = () => {
            ended = true;
            void gen.return?.(undefined);
        };
        void (async () => {
            try {
                for await (const turn of gen) {
                    if (ended) {
                        break;
                    }
                    globalStore.set(slot, turn);
                }
            } catch (e) {
                if (!ended) {
                    console.log("peer page: its turn is not followed:", String(e));
                }
            }
        })();
    };
    open();
    // a dropped socket leaves the stream hung
    addWSReconnectHandler(open);
    return () => {
        removeWSReconnectHandler(open);
        stop();
    };
}
