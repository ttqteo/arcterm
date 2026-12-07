// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Rename a board from Library → Boards: wavesrv writes the new name into the board's file (BoardRenameCommand), and
// refuses a blank name or one another board of the project has. The lists reload on the board:update it sends; an open
// canvas keeps the new name when it saves, since a save never changes the file's name.

import { pushToast } from "@/app/cockpit/notificationstore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";

export const RENAME_BOARD_LABEL = "Rename board";

// the name to send, or null when the draft is no rename: blank, or the name it has (spaces aside)
export function boardRenameTo(draft: string, current: string): string | null {
    const name = draft.trim();
    return name === "" || name === current.trim() ? null : name;
}

// the new name on success; null when wavesrv refused it, said in a toast
export async function renameBoard(project: string, boardId: string, name: string): Promise<string | null> {
    try {
        const info = await RpcApi.BoardRenameCommand(TabRpcClient, { project, boardid: boardId, name });
        return info?.name ?? name;
    } catch (e) {
        pushToast({
            title: "Could not rename the board",
            message: e instanceof Error ? e.message : String(e),
            level: "error",
        });
        return null;
    }
}
