// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The compact Chat | Terminal switch in a split cell's bar. A canvas, review or brainstorm takes the whole centre,
// never a cell, so a cell only ever chooses between these two; the single-cell header has the full control. It is the
// header's own icon switch (viewswitch.tsx) with those two options. Asleep it stays drawn, dimmed, with Chat selected and
// both options disabled: a sleeping cell always draws the conversation, and there is no terminal to show until the
// agent is woken.

import { formatChordString } from "@/util/keysym";
import type { AgentVM } from "./agentsviewmodel";
import { selectCellView, useChatMode } from "./chatmodestore";
import { VIEW_NAME, ViewSwitch, type ViewOption } from "./viewswitch";

export const ASLEEP_VIEW_TITLE = "Wake the agent to show its terminal";

export function ChatSwitch({ agent }: { agent: AgentVM }) {
    const asleep = agent.sleeping != null;
    // asleep, the cell draws the conversation whatever the stored mode says
    const stored = useChatMode(agent);
    const mode = asleep ? "chat" : stored;
    const key = formatChordString("Mod:Shift:k");
    const options: ViewOption[] = (["chat", "terminal"] as const).map((k) => ({
        key: k,
        title: asleep ? ASLEEP_VIEW_TITLE : `${VIEW_NAME[k]} (${key} in the focused cell)`,
        disabled: asleep,
    }));
    return (
        <ViewSwitch
            options={options}
            value={mode}
            onChange={(v) => selectCellView(agent.id, v, Date.now())}
            ariaLabel={`Show ${agent.name}'s chat or terminal`}
            dimmed={asleep}
            groupAttrs={{
                "data-agent-chat-switch": agent.id,
                "data-chat-mode": mode,
                "data-chat-view-asleep": asleep ? "" : undefined,
            }}
        />
    );
}
