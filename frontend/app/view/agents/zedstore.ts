// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Zed beside arcterm (docs/superpowers/specs/2026-12-14-zed-file-view-design.md): whether wavesrv found Zed, asked once
// so a file link's menu never waits on it, and the open that starts it.

import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { fireAndForget } from "@/util/util";
import { atom } from "jotai";
import { NOT_IN_REPO } from "./pathlinkmenu";

// false until wavesrv answers, and when Zed is not installed: a file link's menu then has no Zed rows
export const zedFoundAtom = atom(false);

let asked = false;

// asks wavesrv where Zed is, once; a failed ask is tried again by the next caller
export function lookForZed(): void {
    if (asked) {
        return;
    }
    asked = true;
    fireAndForget(async () => {
        try {
            const r = await RpcApi.ZedFindCommand(TabRpcClient);
            globalStore.set(zedFoundAtom, !!r?.bin);
        } catch (e) {
            asked = false;
            console.warn("looking for Zed:", e);
        }
    });
}

// starts Zed for one of a file link's rows; a toast says why when it did not start. Answers whether the file was
// outside any git repository (a change asked of it)
export async function openInZed(data: CommandZedOpenData): Promise<{ notRepo: boolean }> {
    try {
        const r = await RpcApi.ZedOpenCommand(TabRpcClient, data);
        if (r?.notrepo) {
            pushToast({
                title: NOT_IN_REPO,
                message: "Show change in Zed compares a file with its last commit.",
                level: "warn",
            });
            return { notRepo: true };
        }
        if (r?.refused) {
            pushToast({
                title: "Zed could not start outside arcterm",
                message:
                    "The app that started arcterm keeps hold of everything arcterm starts, so Zed would close with it.",
                level: "warn",
            });
        }
    } catch (e) {
        pushToast({ title: "Could not open Zed", message: e instanceof Error ? e.message : String(e), level: "error" });
    }
    return { notRepo: false };
}
