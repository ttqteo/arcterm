// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Types paths at the prompt of a terminal block: `@`-mentioned for an agent, bare for a plain shell, one paste and no
// Enter, then the terminal takes focus. What a drop on a terminal does (cockpit/focus-pane.tsx) and the Files tree's
// "Send to Agent" (railtreepane.tsx).

import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import * as WOS from "@/app/store/wos";
import { resolveCwd } from "@/app/view/agents/agentcwdresolve";
import { devRosterAtom } from "@/app/view/agents/devmock";
import { dropTargetFor } from "@/app/view/agents/droptarget";
import { liveAgentsAtom } from "@/app/view/agents/liveagents";
import { formatDroppedPaths, splitDroppable, type DropTarget } from "@/app/view/agents/pathdrop";
import { baseName } from "@/app/view/agents/uploadsstore";
import { focusTerm, pasteIntoTerm } from "@/app/view/term/termpaste";

// The block as pathdrop.ts's formatDroppedPaths wants it. Which rows are agents is the cockpit roster's (the base of
// the Agent surface's agentsAtom, as agents.tsx picks it: pending launches have no block yet); an agent's cwd is
// resolved as the Files tab roots at it, and a plain terminal's is its `cmd:cwd` meta.
async function dropTargetOf(blockId: string): Promise<DropTarget> {
    const roster = globalStore.get(import.meta.env.DEV ? devRosterAtom : liveAgentsAtom);
    const agent = roster.find((a) => a.kind !== "terminal" && a.blockId === blockId);
    const agents = agent == null ? [] : [{ blockId, cwd: await resolveCwd(agent.transcriptPath, blockId) }];
    const meta = WOS.getObjectValue<Block>(WOS.makeORef("block", blockId))?.meta?.["cmd:cwd"];
    return dropTargetFor(blockId, agents, typeof meta === "string" ? meta : null);
}

// `paths` absolute; a directory ends in a separator, so the typed text shows it is one
export async function typePaths(blockId: string, paths: string[]): Promise<void> {
    const { ok, refused } = splitDroppable(paths);
    if (refused.length > 0) {
        pushToast({
            title: refused.length === 1 ? "A path was left out" : `${refused.length} paths were left out`,
            message: `A name holding a line break, a control character or a double quote would be typed as another path: ${refused.map(baseName).join(", ")}`,
            level: "warn",
        });
    }
    if (ok.length === 0) {
        return;
    }
    try {
        const text = formatDroppedPaths(ok, await dropTargetOf(blockId));
        if (!pasteIntoTerm(blockId, text)) {
            pushToast({ title: "The terminal is not ready for input", message: "", level: "warn" });
            return;
        }
        focusTerm(blockId);
    } catch (err) {
        console.error("paths drop: could not insert the paths", err);
        pushToast({
            title: "Could not insert the paths",
            message: err instanceof Error ? err.message : String(err),
            level: "error",
        });
    }
}
