// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Chat bubble's open windows (chatbubble.ts): which bubble's chat window is open over the board. Kept in memory only: an
// app restart shows the board with its bubbles folded (which agents are bubbles is saved, boardbubblesstore.ts).
// And + New agent, the button at the end of the bubble stack: it starts a Claude agent on the board's project.

import { launchAgent } from "@/app/cockpit/cockpit-actions";
import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { projectPathFor } from "@/app/view/jarvis/initiativework";
import { atom, type PrimitiveAtom } from "jotai";
import { liveBubbles } from "../boards/boardbubbles";
import { attachToBoard, boardBubblesAtom, boardStageAtom } from "../boards/boardbubblesstore";
import { boardKey, type BoardSplit } from "../boards/boardentries";
import { boardTie } from "../boards/boardsplitstore";
import { resolveCwd } from "./agentcwdresolve";
import type { AgentsViewModel } from "./agents";
import { toggleOpen } from "./chatbubble";
import { composeStartupCommand, runtimeStartupCommand } from "./launch";
import { naFlagsAtom } from "./naflagsstore";
import { projectsAtom } from "./projectsstore";

export const bubbleOpenAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

/** A click on a bubble: its window opens, or folds when it is open; opening one folds any other. */
export function toggleBubble(id: string): void {
    globalStore.set(bubbleOpenAtom, toggleOpen(globalStore.get(bubbleOpenAtom), id));
}

/** The Fold button: back to the bubble. */
export function foldBubble(id: string): void {
    const open = globalStore.get(bubbleOpenAtom);
    if (open.has(id)) {
        const next = new Set(open);
        next.delete(id);
        globalStore.set(bubbleOpenAtom, next);
    }
}

// The folder a new agent on `board` starts in: the folder the project registry holds for the board's project (what the
// launcher and the tree's folders read), else the working folder of the chat the board is tied to, else of its live bubbles,
// the last added first. "" with none of them.
async function newAgentFolder(model: AgentsViewModel, board: BoardSplit): Promise<string> {
    const fromRegistry = projectPathFor(board.project, globalStore.get(projectsAtom));
    if (fromRegistry !== "") {
        return fromRegistry;
    }
    const roster = globalStore.get(model.agentsAtom);
    const ids = [boardTie(board), ...liveBubbles(globalStore.get(boardBubblesAtom), boardKey(board), roster).reverse()];
    for (const id of ids) {
        const tab = id != null ? roster.find((a) => a.id === id) : undefined;
        const cwd = tab != null ? await resolveCwd(tab.transcriptPath, tab.blockId) : null;
        if (cwd != null && cwd !== "") {
            return cwd;
        }
    }
    return "";
}

// How long a new agent is given to report in before it is attached anyway, as a bubble to look at (its state says what is
// wrong). A Claude agent reports within seconds of its terminal mounting; a busy machine can take far longer.
const REPORT_IN_MS = 60_000;

// Resolves once `id` has a real roster row (its reporter registered it: the pending launch that stood for it is gone), or
// after `timeoutMs`. wavesrv's roster, which the board's reader move is checked against, holds only agents that reported.
function reportedIn(model: AgentsViewModel, id: string, timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
        const has = () => globalStore.get(model.baseRosterAtom).some((a) => a.id === id);
        if (has()) {
            resolve();
            return;
        }
        let unsub = () => {};
        const timer = setTimeout(() => {
            unsub();
            resolve();
        }, timeoutMs);
        unsub = globalStore.sub(model.baseRosterAtom, () => {
            if (has()) {
                clearTimeout(timer);
                unsub();
                resolve();
            }
        });
    });
}

/** The + at the end of the bubble stack: a Claude agent starts at once in the board's project with the launcher's defaults
 *  (no branch, no task, the flags New agent remembers; Ctrl+N only opens the launcher). The board is held in front for it
 *  at once (launchAgent has moved the focus to its tab), and the agent becomes the board's last bubble when it reports in:
 *  attached earlier, the board's reader move would be refused by wavesrv ("that agent is not running", it has no roster
 *  row yet) and never tried again. Its window opens as it becomes a bubble (the surface, chatbubble.ts windowToOpen). A
 *  failure shows a toast and leaves the board as it was. */
export async function newBubbleAgent(model: AgentsViewModel, board: BoardSplit): Promise<void> {
    try {
        const projectPath = await newAgentFolder(model, board);
        if (projectPath === "") {
            pushToast({
                title: `No folder for the project “${board.project}”`,
                message: "Register the project so an agent knows where to start.",
                level: "error",
                action: { label: "Register project", run: () => globalStore.set(model.newProjectOpenAtom, true) },
            });
            return;
        }
        const id = await launchAgent(model, {
            runtime: "claude",
            startupCommand: composeStartupCommand(
                runtimeStartupCommand("claude"),
                "claude",
                globalStore.get(naFlagsAtom).claude ?? {}
            ),
            task: "",
            projectPath,
            projectName: board.project,
        });
        // launchAgent moved the focus to the new tab: the board stays in front for it while it starts
        globalStore.set(boardStageAtom, { board: boardKey(board), holder: id });
        await reportedIn(model, id, REPORT_IN_MS);
        // closed before it reported in: nothing to attach
        const roster = globalStore.get(model.agentsAtom);
        if (roster.some((a) => a.id === id)) {
            attachToBoard(board, id, roster);
        }
    } catch (err) {
        pushToast({
            title: "Couldn't start an agent on this board",
            message: err instanceof Error ? err.message : String(err),
            level: "error",
        });
    }
}
