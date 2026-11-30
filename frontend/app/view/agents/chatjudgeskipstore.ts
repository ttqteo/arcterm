// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Skip judge switch of each agent (chatjudgeskip.ts): module level, as every surface but Agent unmounts on a
// switch. It turns itself off once a message took it, and back on when that message never reached the agent.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, useAtomValue } from "jotai";
import { atomFamily } from "jotai/utils";
import { skipRides } from "./chatjudgeskip";

/** the switch of one agent: true sends its next message with the judge off */
const judgeSkipAtom = atomFamily((_agentId: string) => atom(false));

export function useJudgeSkip(agentId: string): boolean {
    return useAtomValue(judgeSkipAtom(agentId));
}

export function setJudgeSkip(agentId: string, on: boolean): void {
    globalStore.set(judgeSkipAtom(agentId), on);
}

/** The composer's send took `sent` to agentId. When the switch is on and the message is one it rides, the switch turns
 *  off and this returns the call that tells the pair, to make as the message reaches the agent (the reply the agent was
 *  writing before it is the judge's); null when the skip does not ride. A pair that refuses (it stopped meanwhile) is
 *  only logged: its working agent's reply goes nowhere then anyway. */
export function takeJudgeSkip(agentId: string, sent: string, bash: boolean): (() => void) | null {
    if (!globalStore.get(judgeSkipAtom(agentId)) || !skipRides(sent, bash)) {
        return null;
    }
    setJudgeSkip(agentId, false);
    let told = false;
    return () => {
        if (told) {
            return;
        }
        told = true;
        RpcApi.PairSkipNextCommand(TabRpcClient, { workertab: agentId }).catch((e) =>
            console.warn("pair: skip judge:", e)
        );
    };
}
