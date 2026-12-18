// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The order the Agent surface's agent keys (j/k, the arrows) and Ctrl+Tab step through: the project tree's, agents and
// terminals together, read from the same atoms AgentTree renders it from, so it holds while the sidebar is hidden
// (fullscreen) too.

import { globalStore } from "@/app/store/jotaiStore";
import { boardBubblesAtom, stageShownAtom } from "../boards/boardbubblesstore";
import { openBoardsAtom } from "../boards/boardentries";
import { hiddenBoardsAtom } from "../boards/boardsplitstore";
import { boardListAtom } from "../boards/boardstore";
import { boardUnreadAtom } from "../boards/boardunreadstore";
import { briefingStateAtom } from "../jarvis/briefingstore";
import { blockParentsAtom, blockPlacesAtom, madeBlocksAtom } from "./agentgroupstore";
import type { AgentsViewModel } from "./agents";
import { treeBoards, treeNavIds, type ProjectTreeRow } from "./agentsidebarmodel";
import { buildAgentTree } from "./agenttreemodel";
import { waitMap } from "./agentwaits";
import { busyInBackground } from "./bgactivity";
import { sidebarRows } from "./flatlist";
import { projectGridsAtom, treeSplits } from "./gridstore";
import { rosterSeededAtom } from "./liveagents";
import { machineServersReadingAtom } from "./machineserversstore";
import { pairListAtom, restingJudgesAtom } from "./pairstore";
import { pinnedAgentIds } from "./pinmodel";
import { pinMarksAtom } from "./pinstore";
import { collapsedBlocksAtom, collapsedProjectsAtom } from "./projectfoldstore";
import { projectLabelsAtom, projectsAtom } from "./projectsstore";
import { agentsKept, boardsKept, effortTitleMap, foldBlocks } from "./railblocks";
import { dockedTerminalAtom } from "./railstore";
import { runPausedFor } from "./runlineage";
import { treeFoldsAtom } from "./runlineagestore";
import { brainstormRunsAtom } from "./runoriginlitstore";
import { treeServiceInput } from "./servicesmodel";
import { hiddenServicesAtom, servicesAtom } from "./servicesstore";
import { backgroundTasksByIdAtom, subagentsByIdAtom } from "./subagentsstore";
import { blockOrderAtom, treeModeAtom, treeOrderAtom } from "./treeviewstore";
import { unreadAgentsAtom } from "./unreadagentsstore";

export function activeNavOrder(model: AgentsViewModel): string[] {
    return treeNavIds(activeNavRows(model));
}

// the project tree's rows the order is read from; the folded tree's peek card lists them too (treepeekmodel.ts). By work's
// folded blocks and every mode's folded Boards dividers leave their rows out, as the tree draws them; `unfolded` keeps
// them, for what reads every block's items (the Move to block menu)
export function activeNavRows(model: AgentsViewModel, opts?: { unfolded?: boolean }): ProjectTreeRow[] {
    const agents = globalStore.get(model.agentsAtom);
    const terminals = globalStore.get(model.terminalsAtom);
    const focusId = globalStore.get(model.focusIdAtom);
    const tree = buildAgentTree(
        agents,
        globalStore.get(model.orderAtom),
        globalStore.get(model.lineageAtom),
        globalStore.get(treeFoldsAtom),
        focusId,
        waitMap(agents, globalStore.get(backgroundTasksByIdAtom)),
        // the pairs and resting judges the tree reads, so a judge that has no row takes no digit
        { list: globalStore.get(pairListAtom), resting: globalStore.get(restingJudgesAtom) },
        // the run a brainstorm's Approve started sits under that agent's row, so it steps there
        globalStore.get(brainstormRunsAtom(model))
    );
    const roots = new Map<string, string>();
    for (const [name, project] of Object.entries(globalStore.get(projectsAtom))) {
        if (project?.path) {
            roots.set(name, project.path);
        }
    }
    const boardList = globalStore.get(boardListAtom(""));
    // on the tree's minute clock, so the blocks are cut as the tree cuts them
    const now = Math.floor(globalStore.get(model.structuralNowAtom) / 60_000) * 60_000;
    const mode = globalStore.get(treeModeAtom);
    const lineage = globalStore.get(model.lineageAtom);
    const keptAgents = agentsKept(
        focusId,
        globalStore.get(unreadAgentsAtom),
        // an idle agent at work in the background (a command, a subagent) stays under a fold, as the tree keeps it
        busyInBackground(
            agents,
            globalStore.get(backgroundTasksByIdAtom),
            globalStore.get(machineServersReadingAtom).servers,
            (a) => runPausedFor(lineage, a),
            globalStore.get(subagentsByIdAtom)
        )
    );
    const rows = sidebarRows(
        {
            tree,
            terminals,
            filter: globalStore.get(model.projectFilterAtom),
            collapsed: globalStore.get(collapsedProjectsAtom),
            roots,
            labels: globalStore.get(projectLabelsAtom),
            // a pinned agent stands at its folder's top, so it takes its digit there
            pinnedAgents: pinnedAgentIds(globalStore.get(pinMarksAtom), agents),
            splits: treeSplits(globalStore.get(projectGridsAtom), {
                focusId,
                agents,
                terminals,
                dockedId: globalStore.get(dockedTerminalAtom),
                seeded: globalStore.get(rosterSeededAtom),
            }),
            // the boards, so a board's cell stays in its split: the peek card lists it there (a board row is no nav id)
            boards: treeBoards(
                boardList,
                new Set(globalStore.get(openBoardsAtom).keys()),
                agents,
                globalStore.get(hiddenBoardsAtom),
                new Set(Object.keys(globalStore.get(boardUnreadAtom)))
            ),
            // which agent is a bubble of which board: a bubble's row says so (markBubbles)
            bubbles: globalStore.get(boardBubblesAtom),
            // the names of every board, closed ones too, for a bubble's where label
            boardNames: new Map((boardList ?? []).map((b) => [`${b.project}/${b.id}`, b.name])),
            roster: [...agents, ...terminals],
            ...treeServiceInput(globalStore.get(servicesAtom) ?? [], focusId, globalStore.get(hiddenServicesAtom)),
            // what a folded folder keeps drawn, so its kept agents keep their digits
            keptAgents,
            focusId,
        },
        {
            mode,
            order: globalStore.get(treeOrderAtom),
            // By work's blocks, from the same atoms the tree cuts them from, so the digits and j/k follow the list drawn
            ...(mode === "work"
                ? {
                      blocks: {
                          places: globalStore.get(blockPlacesAtom),
                          effortTitles: effortTitleMap(globalStore.get(briefingStateAtom).snapshot?.state.efforts),
                          order: globalStore.get(blockOrderAtom),
                          now,
                          // a block made by hand keeps its one agent, so it takes a digit as drawn
                          made: globalStore.get(madeBlocksAtom),
                          // child blocks sit inside their parents, so j/k and the digits step through the nested order
                          parents: globalStore.get(blockParentsAtom),
                      },
                  }
                : {}),
        }
    );
    if (opts?.unfolded) {
        return rows;
    }
    const kept = boardsKept(globalStore.get(stageShownAtom(model)), globalStore.get(boardUnreadAtom));
    return foldBlocks(rows, globalStore.get(collapsedBlocksAtom), keptAgents, kept, focusId);
}
