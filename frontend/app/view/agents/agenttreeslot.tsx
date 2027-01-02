// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The Agent tree's place on the Agent surface. It shows and hides at once with the person's own choice (treeFoldedAtom,
// boardsplitstore.ts), kept across launches: a press that asks for room gets it now, with no slide. Folding is the panel
// icon of the app bar (railmodebutton.tsx) and Mod+\ (agent:fold-list): open, the tree stands alone with nothing beside it.
// Folded, a thin strip takes its place with a dot per agent, and a pause on it (or Alt held) opens the peek card to pick one
// without unfolding (treepeek.tsx); its chevron opens the tree again.

import { useAtom } from "jotai";
import { ChevronRight } from "lucide-react";
import { MotionConfig } from "motion/react";
import { treeFoldedAtom } from "../boards/boardsplitstore";
import type { AgentsViewModel } from "./agents";
import { AgentTree } from "./agenttree";
import { PeekStripDots, TreePeekCard, usePeekHover } from "./treepeek";

// The person's fold holds in every centre mode, and with no agent open: a launch arcterm held while the machine was
// busy switches the centre to its held pane, and that must not unfold the tree they folded.
export function AgentTreeSlot({ model }: { model: AgentsViewModel }) {
    const [folded, setFolded] = useAtom(treeFoldedAtom);
    const peek = usePeekHover(folded);
    return (
        <MotionConfig reducedMotion="user">
            {folded ? (
                // the strip lists the agents as dots and a pause on it opens the peek card, which names them, so it
                // carries no tooltip of its own
                <div className="relative flex h-full shrink-0" onPointerEnter={peek.enter} onPointerLeave={peek.leave}>
                    <button
                        type="button"
                        data-agent-tree-strip="folded"
                        data-spot-region="tree"
                        aria-label="Show agents"
                        onClick={() => setFolded(false)}
                        // wide enough for the lit tile behind the open agent's dot (treepeek.tsx)
                        className="flex h-full w-[20px] shrink-0 cursor-pointer flex-col items-center justify-start border-r border-border bg-surface pt-[8px] text-muted hover:bg-surface-raised hover:text-primary"
                    >
                        <ChevronRight
                            data-spot="tree"
                            size={11}
                            strokeWidth={2}
                            aria-hidden
                            className="flex shrink-0"
                        />
                        <PeekStripDots model={model} />
                    </button>
                    <TreePeekCard model={model} folded={folded} hoverOpen={peek.hoverOpen} onPicked={peek.close} />
                </div>
            ) : (
                <div className="flex h-full shrink-0">
                    <AgentTree model={model} />
                </div>
            )}
        </MotionConfig>
    );
}
