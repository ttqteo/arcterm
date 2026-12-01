// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The workspace's pinned agents (pinmodel.ts): read reactively from `session:pins`, written back whole.

import { atoms } from "@/app/store/global-atoms";
import { globalStore } from "@/app/store/jotaiStore";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { fireAndForget } from "@/util/util";
import { atom } from "jotai";
import { laterKey, withLater } from "./latermodel";
import type { PinMarks } from "./pinmodel";

const NO_PINS: PinMarks = {};

export const pinMarksAtom = atom<PinMarks>((get) => get(atoms.workspace)?.meta?.["session:pins"] ?? NO_PINS);

/** Pin the agent writing `transcriptPath` to the top of its folder, or unpin it. A session with no transcript yet has
 *  no key and is left alone; its menu item is disabled. */
export function setPinned(transcriptPath: string | undefined, on: boolean): void {
    const key = laterKey(transcriptPath);
    if (key == null) {
        return;
    }
    fireAndForget(async () => {
        const ws = globalStore.get(atoms.workspace);
        if (ws?.oid == null) {
            return;
        }
        // written back whole, read from the atom at the moment of the write
        const pins = withLater(globalStore.get(pinMarksAtom), key, on, Date.now());
        await RpcApi.SetMetaCommand(TabRpcClient, {
            oref: WOS.makeORef("workspace", ws.oid),
            meta: { "session:pins": Object.keys(pins).length > 0 ? pins : null },
        });
    });
}
