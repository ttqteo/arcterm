// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// A board row's count of drawings you have not seen yet (boardunreadstore.ts): the round badge an agent row's unread
// turns wear (agenttree.tsx unreadBadge), at the end of the name line. The tree's board row and the collapsed sidebar's
// peek row both draw it, each with its own data attribute for the scenarios.

import { unreadLabel } from "../agents/unreadagents";
import { unreadDrawingsLabel } from "./boardunread";

export function BoardUnreadBadge({ count, attr }: { count: number; attr: string }) {
    return (
        <span
            {...{ [attr]: count }}
            role="img"
            aria-label={unreadDrawingsLabel(count)}
            className="flex h-[15px] min-w-[15px] flex-none items-center justify-center rounded-full bg-unread px-1 text-[9.5px] font-bold tabular-nums text-background"
        >
            {unreadLabel(count)}
        </span>
    );
}
