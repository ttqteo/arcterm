// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// When Claude's safeguards stop a reply, Claude Code retries it, and wavesrv reads the Notification that comes then as
// the turn going on: working, its hook still Notification (wshserver_safeguards.go). The retry can be flagged too, and
// Claude Code then shows its "Session paused" menu and writes nothing until it is answered, so the agent read working
// for as long as the menu waited (2026-12-18, 14 minutes, under no "Needs you"). Only the screen shows the menu: while
// an agent's last report is that rewritten working, this reads its terminal each second, and once two reads show the
// same dialog it tells wavesrv (AgentScreenDialogCommand), which reports the agent waiting. Any other report ends the
// watch, the waiting included.

import { getApi } from "@/app/store/global";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { fireAndForget } from "@/util/util";
import { readTermLines } from "../../term/termpaste";
import { tuiDialog, type TuiDialog } from "../tuiscreen";

// the whole screen, however tall: Claude Code draws the pause from the top of a tall one (screendialogcard.tsx)
const SCREEN_ROWS = 200;
const READ_MS = 1000;

/** Pure: whether an agent's status is the working wavesrv made of a Claude Notification over a safeguards retry, the
 *  one report under which a menu on its screen goes unreported. */
export function watchesSafeguardPause(
    data: Pick<AgentStatusData, "agent" | "state" | "hook"> | null | undefined
): boolean {
    return data?.agent === "claude" && data.state === "working" && data.hook === "Notification";
}

/** Pure: what tells one dialog from another across two reads: its title and its options' labels. "" for none. */
export function dialogKey(dialog: TuiDialog | null): string {
    return dialog == null ? "" : [dialog.title, ...dialog.options.map((o) => o.label)].join("\n");
}

const watches = new Map<string, ReturnType<typeof setInterval>>();

function stopWatch(oref: string): void {
    const timer = watches.get(oref);
    if (timer != null) {
        clearInterval(timer);
        watches.delete(oref);
    }
}

/** Starts or ends the watch of one agent on its status as it now stands (the merged one). */
export function notePauseWatch(oref: string, data: AgentStatusData | null | undefined): void {
    if (!oref.startsWith("block:")) {
        return;
    }
    if (!watchesSafeguardPause(data)) {
        stopWatch(oref);
        return;
    }
    if (watches.has(oref)) {
        return;
    }
    const blockId = oref.slice("block:".length);
    let last = "";
    watches.set(
        oref,
        setInterval(() => {
            const lines = readTermLines(blockId, SCREEN_ROWS);
            const dialog = lines == null ? null : tuiDialog(lines);
            const key = dialogKey(dialog);
            if (key !== "" && key === last) {
                stopWatch(oref);
                try {
                    getApi().sendLog(`[safeguard-pause] ${blockId.slice(0, 8)} reads "${dialog.title}" over a retry`);
                } catch {
                    // a log line never stops the report
                }
                fireAndForget(() => RpcApi.AgentScreenDialogCommand(TabRpcClient, { oref, title: dialog.title }));
                return;
            }
            last = key;
        }, READ_MS)
    );
}
