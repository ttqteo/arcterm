// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Chat bubble's open windows (chatbubble.ts): which bubble's chat window is open over the board. Kept in memory only: an app restart shows the board with its bubbles
// folded (which agents are bubbles is saved, boardbubblesstore.ts). Split mode (the window as a column beside the board) is
// a choice that is kept.
// And + New agent, the button at the end of the bubble stack: it opens the board's draft (chatbubbledraft.ts), a chat
// window with no agent behind it, and sending its first message starts a Claude agent on the board's project.

import { launchAgent } from "@/app/cockpit/cockpit-actions";
import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { projectPathFor } from "@/app/view/jarvis/initiativework";
import { atom, type PrimitiveAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { boardOfBubble, liveBubbles } from "../boards/boardbubbles";
import {
    attachToBoard,
    boardBubblesAtom,
    boardStageAtom,
    bubbleAloneAtom,
    keepBoardLeft,
} from "../boards/boardbubblesstore";
import { boardKey, type BoardSplit } from "../boards/boardentries";
import { boardTie } from "../boards/boardsplitstore";
import { resolveCwd } from "./agentcwdresolve";
import type { AgentsViewModel } from "./agents";
import { toggleOpen } from "./chatbubble";
import {
    draftAttachKey,
    draftBoardOf,
    draftHasContent,
    draftOf,
    draftWindowId,
    foldedDrafts,
    withoutDraft,
    type BoardDrafts,
} from "./chatbubbledraft";
import {
    attachmentBlocker,
    clearDraftAttachments,
    composeLaunchTask,
    draftAttachments,
    readyPaths,
} from "./composerattachments";
import { composeStartupCommand, runtimeStartupCommand } from "./launch";
import { launchCommand, type LaunchEffort, type LaunchModel } from "./launchermodel";
import { claudeSettingsAtom } from "./launcherstore";
import { naFlagsAtom } from "./naflagsstore";
import { projectsAtom } from "./projectsstore";

// the open windows: an agent's id, or a board's draft window (chatbubbledraft.ts draftWindowId); one at a time
export const bubbleOpenAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

// the windows the person folded (the Fold button, a click on the open window's bubble): the focus coming back to such a
// bubble (another agent picked, then this one again) leaves it folded (chatbubble.ts windowToOpen) until the person opens
// it. In memory only, like the open set
export const bubbleFoldedAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

function markFolded(id: string, folded: boolean): void {
    const now = globalStore.get(bubbleFoldedAtom);
    if (now.has(id) === folded) {
        return;
    }
    const next = new Set(now);
    if (folded) {
        next.add(id);
    } else {
        next.delete(id);
    }
    globalStore.set(bubbleFoldedAtom, next);
}

// each board's draft (its text and its Model/Effort pick), by board key, kept while its window is folded. In memory only:
// an app restart drops it
export const boardDraftsAtom = atom<BoardDrafts>(new Map()) as PrimitiveAtom<BoardDrafts>;

// the draft being sent: its board and its words, shown as pending in its window until the agent's window takes its place.
// One launch at a time.
export type SentDraft = { board: string; text: string; images: number };
export const draftSentAtom = atom<SentDraft | null>(null) as PrimitiveAtom<SentDraft | null>;

// the window that opens with no entrance (agentsurface.tsx), as it stood there already: the agent's that took the place of
// the draft window that started it, or the one a board comes back with (reopenBubble). Cleared when that window folds.
export const bubbleHandoffAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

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
        markFolded(id, false);
        return;
    }
    if (open.has(id)) {
        foldBubbleMoving(id);
        return;
    }
    stopFoldMotion();
    markFolded(id, false);
    // an agent's window opening over the draft being sent is that draft's agent going live (or, rarely, another bubble
    // pressed meanwhile): it takes the draft window's place as it stands, without an entrance
    const sent = globalStore.get(draftSentAtom);
    const handoff = draftBoardOf(id) == null && sent != null && open.has(draftWindowId(sent.board));
    setOpen(toggleOpen(open, id));
    if (handoff) {
        globalStore.set(bubbleHandoffAtom, id);
    }
}

/** The board is back on the stage: the window it was left with (chatbubble.ts windowBack) stands there again at once. */
export function reopenBubble(id: string): void {
    stopFoldMotion();
    markFolded(id, false);
    globalStore.set(bubbleHandoffAtom, id);
    setOpen(new Set([id]));
}

// Every change of the open set goes here: a board's draft window that closes leaves its draft behind only when it holds
// something (chatbubbledraft.ts foldedDrafts), and an agent's window that closes forgets that it was handed a draft's place.
function setOpen(next: ReadonlySet<string>): void {
    const prev = globalStore.get(bubbleOpenAtom);
    globalStore.set(bubbleOpenAtom, next);
    for (const id of prev) {
        if (next.has(id)) {
            continue;
        }
        const board = draftBoardOf(id);
        if (board != null) {
            const atts = draftAttachments(draftAttachKey(board)).length;
            globalStore.set(boardDraftsAtom, foldedDrafts(globalStore.get(boardDraftsAtom), board, atts));
        }
        if (globalStore.get(bubbleHandoffAtom) === id) {
            globalStore.set(bubbleHandoffAtom, null);
        }
    }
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
    markFolded(id, true);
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
        setOpen(next);
    }
}

/** A board pointer clicked in a Chat whose board is not on screen (boardphrase.tsx): the board comes to the front with
 *  the chat beside it as a column, so the shapes show without the conversation going away. Only the bubble shown alone
 *  keeps the board off the stage here, so clearing it is what brings the board up; the window itself is opened by the
 *  Agent surface, which opens the window a board was left with as it comes back (windowBack): this chat's, from now. */
export function showBoardBesideChat(agentId: string): void {
    globalStore.set(bubbleSplitAtom, true);
    // asked for the chat beside the board: a fold the person did earlier does not keep its window shut
    markFolded(agentId, false);
    const board = boardOfBubble(globalStore.get(boardBubblesAtom), agentId);
    if (board != null) {
        keepBoardLeft(board, { window: agentId });
    }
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

/** What a draft sends: the first message (its attached files written into it) and its Model/Effort pick, for this
 *  launch only. */
export interface FirstMessage {
    task: string;
    model: LaunchModel;
    effort: LaunchEffort;
}

/** A board's draft sent (sendDraft): a Claude agent starts in the board's project with the flags New agent remembers, the
 *  message as its task and the draft's Model/Effort added to its command (launchermodel.ts launchCommand with what
 *  settings.json says: a flag the remembered ones set wins, and the model or effort the file already gives adds none). The board is held in front for it at once (launchAgent has moved the focus to its tab), and the agent
 *  becomes the board's last bubble as soon as its tab is on the app's roster, booting. The board's reader move waits for
 *  its report in on its own (boardbubblesstore.ts syncBoardReaders: wavesrv refuses a reader that has not reported). The
 *  new tab's id, or null when nothing started: a toast says why (no folder for the project, or the launch failed) and the
 *  board is left as it was. */
export async function newBubbleAgent(
    model: AgentsViewModel,
    board: BoardSplit,
    first: FirstMessage
): Promise<string | null> {
    try {
        const projectPath = await newAgentFolder(model, board);
        if (projectPath === "") {
            pushToast({
                title: `No folder for the project “${board.project}”`,
                message: "Register the project so an agent knows where to start.",
                level: "error",
                action: { label: "Register project", run: () => globalStore.set(model.newProjectOpenAtom, true) },
            });
            return null;
        }
        const command = composeStartupCommand(
            runtimeStartupCommand("claude"),
            "claude",
            globalStore.get(naFlagsAtom).claude ?? {}
        );
        const id = await launchAgent(model, {
            runtime: "claude",
            startupCommand: launchCommand(command, first.model, first.effort, {
                settings: globalStore.get(claudeSettingsAtom),
            }),
            task: first.task,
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
        return id;
    } catch (err) {
        pushToast({
            title: "Couldn't start an agent on this board",
            message: err instanceof Error ? err.message : String(err),
            level: "error",
        });
        return null;
    }
}

/** Enter in a board's draft: its agent starts (newBubbleAgent) with the draft's words, its attached files as the launch's
 *  task carries them (composeLaunchTask: images as the "Attached images:" block) and its Model/Effort. Meanwhile the
 *  draft window shows the message as pending (draftSentAtom). Once the agent is the board's bubble its window opens in
 *  the draft window's place (toggleBubble's handoff) and the draft is gone. Nothing starts with nothing to send, with a
 *  file still uploading or failed, or while another draft is being sent. A launch that fails (or a board with no folder)
 *  leaves the draft as it was, its toast saying why. */
export async function sendDraft(model: AgentsViewModel, board: BoardSplit): Promise<void> {
    const key = boardKey(board);
    if (globalStore.get(draftSentAtom) != null) {
        return;
    }
    const draft = draftOf(globalStore.get(boardDraftsAtom), key);
    const atts = draftAttachments(draftAttachKey(key));
    if (!draftHasContent(draft, atts.length) || attachmentBlocker(atts) != null) {
        return;
    }
    const { images, files } = readyPaths(atts);
    const { task } = composeLaunchTask("claude", draft.text, images, files, false);
    globalStore.set(draftSentAtom, { board: key, text: draft.text.trim(), images: images.length + files.length });
    try {
        const id = await newBubbleAgent(model, board, { task, model: draft.model, effort: draft.effort });
        if (id == null) {
            return;
        }
        globalStore.set(boardDraftsAtom, withoutDraft(globalStore.get(boardDraftsAtom), key));
        clearDraftAttachments(draftAttachKey(key));
        if (!(globalStore.get(boardBubblesAtom)[key] ?? []).includes(id)) {
            // closed before it showed: no window to hand the place to
            foldBubble(draftWindowId(key));
        } else if (!globalStore.get(bubbleOpenAtom).has(id)) {
            // the surface opens the focused bubble's window (windowToOpen); this opens it whatever the focus did since
            toggleBubble(id);
        }
    } finally {
        globalStore.set(draftSentAtom, null);
    }
}
