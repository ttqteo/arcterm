// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Chat bubble's open windows (chatbubble.ts): which bubble's chat window is open over the board, and whether it is tucked
// into the strip while the person works on the board. Kept in memory only: an app restart shows the board with its bubbles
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
import { attachToBoard, boardBubblesAtom, boardStageAtom } from "../boards/boardbubblesstore";
import { boardKey, type BoardSplit } from "../boards/boardentries";
import { boardTie } from "../boards/boardsplitstore";
import { resolveCwd } from "./agentcwdresolve";
import type { AgentsViewModel } from "./agents";
import { clickBubble, tuckOnCanvas, type BubbleWindows } from "./chatbubble";
import { composeStartupCommand, runtimeStartupCommand } from "./launch";
import { naFlagsAtom } from "./naflagsstore";
import { projectsAtom } from "./projectsstore";

export const bubbleOpenAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

// the open window's id while it is tucked into the strip (the person works on the board), else null
export const bubbleTuckedAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

// split mode: an open window shows as a fixed column beside the board instead of floating over it
export const bubbleSplitAtom = atomWithStorage<boolean>("agent.bubble.split", false, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<boolean>;

function windows(): BubbleWindows {
    return { open: globalStore.get(bubbleOpenAtom), tucked: globalStore.get(bubbleTuckedAtom) };
}

function setWindows(w: BubbleWindows): void {
    globalStore.set(bubbleOpenAtom, w.open);
    globalStore.set(bubbleTuckedAtom, w.tucked);
}

// agent id -> the box in its open window's bar (chatbubbleview.tsx BubbleWindowBar) where its Chat draws the Skim and Focus
// read toggles, rather than in a column at the conversation's right edge that a 360px window can ill spare
export const bubbleBarToolsAtom = atom<Readonly<Record<string, HTMLElement>>>({}) as PrimitiveAtom<
    Readonly<Record<string, HTMLElement>>
>;

export function setBubbleBarTools(id: string, el: HTMLElement | null): void {
    const cur = globalStore.get(bubbleBarToolsAtom);
    if (el == null) {
        if (cur[id] == null) {
            return;
        }
        const next = { ...cur };
        delete next[id];
        globalStore.set(bubbleBarToolsAtom, next);
    } else if (cur[id] !== el) {
        globalStore.set(bubbleBarToolsAtom, { ...cur, [id]: el });
    }
}

/** A click on a bubble or on the strip: a tucked window comes back; otherwise its window opens, or folds when it is open,
 *  and opening one folds any other. */
export function toggleBubble(id: string): void {
    setWindows(clickBubble(windows(), id));
}

/** The Fold button: back to the bubble. */
export function foldBubble(id: string): void {
    const open = globalStore.get(bubbleOpenAtom);
    if (open.has(id)) {
        const next = new Set(open);
        next.delete(id);
        globalStore.set(bubbleOpenAtom, next);
    }
    if (globalStore.get(bubbleTuckedAtom) === id) {
        globalStore.set(bubbleTuckedAtom, null);
    }
}

/** The person works on the board (a drag, a wheel or a key on its canvas): a floating window tucks into the strip. */
export function tuckBubble(): void {
    const w = windows();
    const next = tuckOnCanvas(w, globalStore.get(bubbleSplitAtom));
    if (next !== w) {
        setWindows(next);
    }
}

/** The focus moved onto the agent of a tucked window (the tree, a notification): the window comes back. */
export function untuckBubble(id: string): void {
    if (globalStore.get(bubbleTuckedAtom) === id) {
        globalStore.set(bubbleTuckedAtom, null);
    }
}

/** The window bar's Split button: the open window moves beside the board, or back over it. */
export function toggleBubbleSplit(): void {
    globalStore.set(bubbleSplitAtom, !globalStore.get(bubbleSplitAtom));
    globalStore.set(bubbleTuckedAtom, null);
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
