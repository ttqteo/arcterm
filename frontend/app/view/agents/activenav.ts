// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The order the Agent surface's agent keys (j/k, the arrows) and Ctrl+Tab step through: the project tree's, agents and
// terminals together, read from the same atoms AgentTree renders it from, so it holds while the sidebar is hidden
// (fullscreen) too.

import { globalStore } from "@/app/store/jotaiStore";
import { boardBubblesAtom } from "../boards/boardbubblesstore";
import { openBoardsAtom } from "../boards/boardentries";
import { hiddenBoardsAtom } from "../boards/boardsplitstore";
import { boardListAtom } from "../boards/boardstore";
import { briefingStateAtom } from "../jarvis/briefingstore";
import { blockPlacesAtom, madeBlocksAtom } from "./agentgroupstore";
import type { AgentsViewModel } from "./agents";
import { treeBoards, treeNavIds, type ProjectTreeRow } from "./agentsidebarmodel";
import { buildAgentTree } from "./agenttreemodel";
import { waitMap } from "./agentwaits";
import { sidebarRows } from "./flatlist";
import { projectGridsAtom, treeSplits } from "./gridstore";
import { markedAgentIds } from "./latermodel";
import { laterMarksAtom } from "./laterstore";
import { rosterSeededAtom } from "./liveagents";
import { pairListAtom, restingJudgesAtom } from "./pairstore";
import { pinnedAgentIds } from "./pinmodel";
import { pinMarksAtom } from "./pinstore";
import { collapsedProjectsAtom, openAsleepAtom } from "./projectfoldstore";
import { projectsAtom } from "./projectsstore";
import { effortTitleMap, keptAgentIds } from "./railblocks";
import { dockedTerminalAtom } from "./railstore";
import { treeFoldsAtom } from "./runlineagestore";
import { runOriginStateAtom } from "./runoriginasleepstore";
import { treeServiceInput } from "./servicesmodel";
import { hiddenServicesAtom, servicesAtom } from "./servicesstore";
import { backgroundTasksByIdAtom } from "./subagentsstore";
import { blockOrderAtom, foldedBoardsAtom, treeModeAtom, treeOrderAtom } from "./treeviewstore";
import { unreadAgentsAtom } from "./unreadagentsstore";
import { wakingAtom } from "./wakingstore";

export function activeNavOrder(model: AgentsViewModel): string[] {
    return treeNavIds(activeNavRows(model));
}

// the project tree's rows the order is read from; the folded tree's peek card lists them too (treepeekmodel.ts)
export function activeNavRows(model: AgentsViewModel): ProjectTreeRow[] {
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
        { list: globalStore.get(pairListAtom), resting: globalStore.get(restingJudgesAtom) }
    );
    const roots = new Map<string, string>();
    for (const [name, project] of Object.entries(globalStore.get(projectsAtom))) {
        if (project?.path) {
            roots.set(name, project.path);
        }
    }
    const boardList = globalStore.get(boardListAtom(""));
    // on the tree's minute clock, so a sleeper not gathered yet takes the digit the tree draws on it, and the blocks cut
    // the same way
    const now = Math.floor(globalStore.get(model.structuralNowAtom) / 60_000) * 60_000;
    const mode = globalStore.get(treeModeAtom);
    return sidebarRows(
        {
            tree,
            terminals,
            filter: globalStore.get(model.projectFilterAtom),
            collapsed: globalStore.get(collapsedProjectsAtom),
            roots,
            // the sleepers in a folded asleep group take no digit, the one open on the surface aside
            asleepOpen: globalStore.get(openAsleepAtom),
            focusId,
            waking: globalStore.get(wakingAtom),
            now,
            // a sleeper whose run still goes is gathered at once, one whose run ended since it was opened stays out
            runs: globalStore.get(runOriginStateAtom(model)).marks,
            // a pinned agent stands at its folder's top, so it takes its digit there
            pinnedAgents: pinnedAgentIds(globalStore.get(pinMarksAtom), agents),
            // an agent with an unread turn or a mark for later keeps its row however long it sleeps, so it keeps its digit
            keptAgents: keptAgentIds(
                globalStore.get(unreadAgentsAtom),
                markedAgentIds(globalStore.get(laterMarksAtom), agents)
            ),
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
                globalStore.get(hiddenBoardsAtom)
            ),
            // a board's bubbles step in the order the tree draws them, under their board
            bubbles: globalStore.get(boardBubblesAtom),
            foldedBoards: new Set(globalStore.get(foldedBoardsAtom)),
            // the names of every board, closed ones too, for a lone bubble's where label
            boardNames: new Map((boardList ?? []).map((b) => [`${b.project}/${b.id}`, b.name])),
            roster: [...agents, ...terminals],
            ...treeServiceInput(globalStore.get(servicesAtom) ?? [], focusId, globalStore.get(hiddenServicesAtom)),
        },
        {
            mode,
            order: globalStore.get(treeOrderAtom),
            asleepOpen: globalStore.get(openAsleepAtom),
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
                      },
                  }
                : {}),
        }
    );
}
