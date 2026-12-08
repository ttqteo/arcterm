// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Chat bubble's open windows (chatbubble.ts): which bubble's chat window is open over the board. Kept in memory only: an app restart shows the board with its bubbles
// folded (which agents are bubbles is saved, boardbubblesstore.ts). Split mode (the window as a column beside the board) is
// a choice that is kept.
// And + New agent, the button at the end of the bubble stack: it starts a Claude agent on the board's project.

import { launchAgent } from "@/app/cockpit/cockpit-actions";
import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { projectPathFor } from "@/app/view/jarvis/initiativework";
import { atom, type PrimitiveAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { liveBubbles } from "../boards/boardbubbles";
import { attachToBoard, boardBubblesAtom, boardStageAtom, bubbleAloneAtom } from "../boards/boardbubblesstore";
import { boardKey, type BoardSplit } from "../boards/boardentries";
import { boardTie } from "../boards/boardsplitstore";
import { resolveCwd } from "./agentcwdresolve";
import type { AgentsViewModel } from "./agents";
import { toggleOpen } from "./chatbubble";
import { composeStartupCommand, runtimeStartupCommand } from "./launch";
import { naFlagsAtom } from "./naflagsstore";
import { projectsAtom } from "./projectsstore";

export const bubbleOpenAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

// the open window that is shrinking back into its bubble (foldBubbleMoving): still open, drawn with bubble-window-out
// until that motion ends
export const bubbleFoldingAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

// split mode: an open window shows as a fixed column beside the board instead of floating over it
export const bubbleSplitAtom = atomWithStorage<boolean>("agent.bubble.split", false, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<boolean>;

/** A click on a bubble: its window opens, or folds when it is open, and opening one folds any other. A click while its
 *  window shrinks into it takes the fold back: the window stays open, as a click after the fold would reopen it. */
export function toggleBubble(id: string): void {
    const open = globalStore.get(bubbleOpenAtom);
    if (open.has(id) && globalStore.get(bubbleFoldingAtom) === id) {
        stopFoldMotion();
        return;
    }
    if (open.has(id)) {
        foldBubbleMoving(id);
        return;
    }
    stopFoldMotion();
    globalStore.set(bubbleOpenAtom, toggleOpen(open, id));
}

// past bubble-window-out's 0.2s, so the motion's own end folds first
const FOLD_MOTION_LIMIT_MS = 400;
let foldLimit: ReturnType<typeof setTimeout> | undefined;

function stopFoldMotion(): void {
    clearTimeout(foldLimit);
    foldLimit = undefined;
    if (globalStore.get(bubbleFoldingAtom) != null) {
        globalStore.set(bubbleFoldingAtom, null);
    }
}

function reducedMotion(): boolean {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The Fold button, or a click on the open window's bubble: the window shrinks back into its bubble
 *  (bubble-window-out, tailwindsetup.css) and folds when that ends (agentsurface.tsx calls foldBubble on its
 *  animationend), or at FOLD_MOTION_LIMIT_MS when no end comes. At once when motion is reduced, since no animation runs
 *  to end. */
export function foldBubbleMoving(id: string): void {
    if (!globalStore.get(bubbleOpenAtom).has(id) || globalStore.get(bubbleFoldingAtom) === id) {
        return;
    }
    if (reducedMotion()) {
        foldBubble(id);
        return;
    }
    stopFoldMotion();
    globalStore.set(bubbleFoldingAtom, id);
    // the motion's end may never come (the surface hidden under it stops it): the window folds by then all the same
    foldLimit = setTimeout(() => foldBubble(id), FOLD_MOTION_LIMIT_MS);
}

/** Back to the bubble at once: the end of the fold's motion, and every fold the person did not press (the board left
 *  the stage, the agent docked or ended). */
export function foldBubble(id: string): void {
    stopFoldMotion();
    const open = globalStore.get(bubbleOpenAtom);
    if (open.has(id)) {
        const next = new Set(open);
        next.delete(id);
        globalStore.set(bubbleOpenAtom, next);
    }
}

/** A board pointer clicked in a Chat whose board is not on screen (boardphrase.tsx): the board comes to the front with
 *  the chat beside it as a column, so the shapes show without the conversation going away. Only the bubble shown alone
 *  keeps the board off the stage here, so clearing it is what brings the board up; the window itself is opened by the
 *  Agent surface, which opens the focused bubble's window as the board comes to the front (windowToOpen). */
export function showBoardBesideChat(agentId: string): void {
    globalStore.set(bubbleSplitAtom, true);
    if (globalStore.get(bubbleAloneAtom) === agentId) {
        globalStore.set(bubbleAloneAtom, null);
    }
}

/** The window bar's Split button: the open window moves beside the board, or back over it. */
export function toggleBubbleSplit(): void {
    globalStore.set(bubbleSplitAtom, !globalStore.get(bubbleSplitAtom));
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

// How long a new agent's tab is given to show on the app's roster (model.agentsAtom) before it is left off the board. A
// launch puts its pending row there before launchAgent returns, so this is only a guard for a roster that lags.
const IN_ROSTER_MS = 10_000;

// Resolves once `id` has a row on the app's roster (a booting agent has one from the moment its tab exists), or after
// `timeoutMs`.
function onRoster(model: AgentsViewModel, id: string, timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
        const has = () => globalStore.get(model.agentsAtom).some((a) => a.id === id);
        if (has()) {
            resolve();
            return;
        }
        let unsub = () => {};
        const timer = setTimeout(() => {
            unsub();
            resolve();
        }, timeoutMs);
        unsub = globalStore.sub(model.agentsAtom, () => {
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
 *  at once (launchAgent has moved the focus to its tab), and the agent becomes the board's last bubble as soon as its tab
 *  is on the app's roster, booting: its window opens then (the surface, chatbubble.ts windowToOpen) on the conversation
 *  starting, so the person can type while Claude loads. The board's reader move waits for its report in on its own
 *  (boardbubblesstore.ts syncBoardReaders: wavesrv refuses a reader that has not reported). A failure shows a toast and
 *  leaves the board as it was. */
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
        await onRoster(model, id, IN_ROSTER_MS);
        // closed before it showed: nothing to attach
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
