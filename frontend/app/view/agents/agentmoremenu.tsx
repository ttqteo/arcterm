// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { Ellipsis, Trash2 } from "lucide-react";
import { confirmDeleteAgent } from "./agentactions";
import type { AgentVM } from "./agentsviewmodel";
import { canDeleteAgent, DELETE_AGENT_LABEL } from "./sessiondelete";
import { isWaking } from "./wakingstore";

// "More ›" in an agent's menus: the rare `items` of that menu, then the red Delete for a Claude agent outside a run
// (canDeleteAgent). Delete sits a level down so it is never the row beside Close. Left out when it would hold nothing.
// `from` names the menu in the [close] lines.
export function moreMenuItems(agent: AgentVM, from: string, items: ContextMenuItem[] = []): ContextMenuItem[] {
    const submenu = [...items];
    if (canDeleteAgent(agent)) {
        if (items.length > 0) {
            submenu.push({ type: "separator" });
        }
        submenu.push({
            label: DELETE_AGENT_LABEL,
            sublabel: "to trash",
            icon: <Trash2 size={15} />,
            danger: true,
            // not while a wake relaunches it (confirmDeleteAgent refuses then too)
            enabled: !isWaking(agent.id),
            attrs: { "data-more-delete-agent": "" },
            click: () => confirmDeleteAgent(agent, from),
        });
    }
    return submenu.length === 0
        ? []
        : [{ label: "More", icon: <Ellipsis size={15} />, attrs: { "data-agent-menu-more": "" }, submenu }];
}
