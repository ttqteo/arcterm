// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Every brainstorm action reaches the agent as one line, sent as a prompt; Arc never writes brainstorm.json.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { RunHandback } from "@/app/view/jarvis/newrun";
import type { AgentsViewModel } from "./agents";
import { wakeAgent } from "./agentsleep";
import { projectOf, type AgentEntry, type AgentVM } from "./agentsviewmodel";
import {
    approveBlocker,
    brainstormLine,
    handoffData,
    runPrefill,
    sendBlocker,
    sentKind,
    stopsJudge,
    type BrainstormAction,
} from "./brainstormmodel";
import {
    dismissBrainstorm,
    getBrainstorm,
    setKickoffHandedOff,
    setStartingRun,
    shownBrainstormFile,
    updateBrainstorm,
    type BrainstormState,
} from "./brainstormstore";
import { sendRecord, type SentAnswer } from "./chatbrainstorm";
import { brainstormAnswers, recordBrainstormAnswer } from "./chatbrainstormstore";
import { userTextCount } from "./chatpending";
import { savedDesignsAtom } from "./conductorsummarystore";
import { openLauncher } from "./launcherstore";
import { recordStartedBrainstorm } from "./runqueuestore";
import { approvedDesign, designFor } from "./saveddesign";
import { saveDesign, type SaveDesignInput } from "./saveddesignstore";
import { cachedTranscriptEntries } from "./transcriptviewcache";

export type PromptIO = {
    prompt(blockId: string, text: string): Promise<void>;
    wake(tabId: string, text: string): Promise<void>;
    stopJudge(blockId: string): Promise<void>;
    // the entries of the agent's loaded transcript, the Chat window's cache: a pane that sends holds none of its own.
    // Absent or null, an answer is recorded as having no same-text message before it (chatbrainstorm.ts SentAnswer.seen)
    entries?(agent: AgentVM): AgentEntry[] | null;
};

// a session whose arc mod holds a control stream runs the line as a prompt, leaving the user's draft in the
// composer alone; any other session has it typed, as canvas marks are sent. A sleeping agent has no process to send
// to: the line goes with its Wake, which delivers it once the agent is back, as the composer's message does
export const tauriPromptIO: PromptIO = {
    async prompt(blockId, text) {
        await RpcApi.AgentPromptCommand(TabRpcClient, { blockid: blockId, text });
    },
    async wake(tabId, text) {
        await wakeAgent(tabId, { message: text });
    },
    async stopJudge(blockId) {
        await RpcApi.BrainstormJudgeStopCommand(TabRpcClient, { blockid: blockId });
    },
    entries: (agent) => cachedTranscriptEntries(agent.transcriptPath, agent.agent),
};

// What Chat keeps of a line Arc sends, so the user message that carries it draws as the question's or the step's ✓ row,
// or is hidden (chatbrainstorm.ts sendRecord says what each line leaves). Built before the line goes: `seen` must not
// count the message the send is about to cause. A line sent for an agent with no brainstorm attached leaves none.
function lineRecord(
    agent: AgentVM,
    action: BrainstormAction,
    line: string,
    state: BrainstormState | null,
    io: PromptIO,
    now: number
): SentAnswer | null {
    if (state == null) {
        return null;
    }
    const seen = userTextCount(io.entries?.(agent) ?? [], line);
    return sendRecord(action, shownBrainstormFile(state), brainstormAnswers(agent.id), state.topic, line, seen, now);
}

export async function sendBrainstorm(
    agent: AgentVM,
    action: BrainstormAction,
    io: PromptIO = tauriPromptIO,
    now: number = Date.now()
): Promise<void> {
    const line = brainstormLine(action);
    if (line == null) {
        throw new Error("Nothing to send");
    }
    if (!agent.blockId) {
        throw new Error("This agent has no terminal to send to");
    }
    const state = getBrainstorm(agent.id);
    const blocked = sendBlocker(action, shownBrainstormFile(state));
    if (blocked != null) {
        throw new Error(blocked);
    }
    const record = lineRecord(agent, action, line, state, io, now);
    // a judge left running would hold the next approach question's judge, and its result would land for a question
    // already answered
    if (stopsJudge(action, state?.file ?? null, state?.sent != null)) {
        try {
            await io.stopJudge(agent.blockId);
        } catch (e) {
            throw new Error(`Couldn't stop the judge: ${e instanceof Error ? e.message : String(e)}`);
        }
    }
    if (agent.sleeping) {
        try {
            await io.wake(agent.id, line);
        } catch (e) {
            throw new Error(`Couldn't wake ${agent.name}: ${e instanceof Error ? e.message : String(e)}`);
        }
    } else {
        try {
            await io.prompt(agent.blockId, line);
        } catch (e) {
            throw new Error(`Couldn't send to ${agent.name}: ${e instanceof Error ? e.message : String(e)}`);
        }
    }
    if (record != null) {
        recordBrainstormAnswer(agent.id, record);
    }
    // the agent writes its file once, at the end of its turn: until then the pane says it is writing
    const modifiedMs = getBrainstorm(agent.id)?.modifiedMs ?? null;
    updateBrainstorm(agent.id, (s) => ({ ...s, sent: { at: now, modifiedMs, kind: sentKind(action) } }));
}

// Close brainstorm in the agent's header: the agent hears `brainstorm: close` (and a judge still weighing is stopped,
// stopsJudge), then the pane, its tab and its Chat card go. The file stays: resuming it from the palette, or the agent
// writing it again, brings the pane back. A line that cannot be sent still closes the pane, which is what was asked
export async function closeBrainstorm(
    agent: AgentVM,
    io: PromptIO = tauriPromptIO,
    dismiss: (agentId: string) => Promise<void> = dismissBrainstorm
): Promise<void> {
    try {
        await sendBrainstorm(agent, { kind: "close" }, io);
    } catch (e) {
        console.warn("brainstorm close: telling the agent failed", agent.id, e);
    }
    await dismiss(agent.id);
}

// The launcher queued the run (After run… or Queue): the agent hears the entry's id, records nothing and waits for the
// `brainstorm: run <id>` line wavesrv sends when the entry starts (the launcher is closed by then). The mark remembers the
// entry, so the card reads the queue for it (queuedForBrainstorm) and Approve stays off while it waits. A line that cannot
// be sent is a warning, as the run's is: the entry is queued whatever the agent hears
async function notifyQueued(agent: AgentVM, entryId: string, io: PromptIO): Promise<void> {
    try {
        await sendBrainstorm(agent, { kind: "queued", entryId }, io);
    } catch (e) {
        console.warn("brainstorm: telling the agent its run is queued failed", agent.id, entryId, e);
    }
}

// What the launcher hands back to the brainstorm whose run it starts: Approve stays off from the launcher's Start until
// the agent records the run (the agent hears the run's id only once CreateRun returns, up to a minute later, and an
// Approve lit in between starts the same run again). Built for the brainstorm at `path` that the agent `agent` runs:
// Approve's launcher uses it (openRunLauncher), and so does a New run on a design saved from that brainstorm.
export function brainstormHandback(agent: AgentVM, path: string, io: PromptIO = tauriPromptIO): RunHandback {
    return {
        queued: (entryId: string) => {
            setStartingRun(agent.id, path, { runId: null, entryId });
            void notifyQueued(agent, entryId, io);
        },
        handedOff: () => setStartingRun(agent.id, path, { runId: null }),
        // wavesrv tells the agent the run's id (CreateRun carries the brainstorm) and checks it was recorded; Arc
        // keeps the record of that line, so Chat draws it as the run's row rather than as a message you typed
        started: (runId: string) => {
            setStartingRun(agent.id, path, { runId });
            recordStartedBrainstorm({ tab: agent.id, path, runId });
        },
        stopped: () => setStartingRun(agent.id, path, null),
    };
}

// The chunk this brainstorm's design is kept in (Save for later), as the run's `chunks` hand it over: a design that is
// built must not stay in Later. The chunk is the one a second save updates (designFor: open, no run attached, the same
// brainstorm.json), so the run Approve opens takes the chunk the last save made, whichever initiative it is in
function savedChunks(path: string): RunEffortRef[] | undefined {
    const kept = designFor(globalStore.get(savedDesignsAtom), { brainstorm: { tab: "", path } });
    return kept != null ? [{ effortoid: kept.oref.replace(/^effort:/, ""), chunklabel: kept.label }] : undefined;
}

// Change on the approve bar: the launcher prefilled, with nothing typed into the agent
export function openRunLauncher(
    model: AgentsViewModel,
    agent: AgentVM,
    s: BrainstormState,
    io: PromptIO = tauriPromptIO
): void {
    if (s.file == null) {
        return;
    }
    const path = s.path;
    const chunks = savedChunks(path);
    openLauncher(model, "run", {
        ...runPrefill(s.file, { projectName: projectOf(agent), cwd: s.cwd }),
        // who waits for the run: wavesrv tells the agent the run's id once the run exists, started now or queued
        brainstorm: { tab: agent.id, path },
        handback: brainstormHandback(agent, path, io),
        // the chunk a Save for later kept this design in, which the run takes out of Later
        ...(chunks != null ? { chunks } : {}),
    });
}

// why a Save for later made on `s` is not saved now, read again at the press and after the picker: the brainstorm another
// one replaced, a design a run took, or the design no longer settled (Approve's own reasons). The run is asked first and
// here: approveBlocker answers null once the file has a `run` (Approve relies on that, since a started run has nothing to
// block), which would let a design that is being built be saved for later, and the agent told to stop
function notSavable(agentId: string, path: string): string | null {
    const cur = getBrainstorm(agentId);
    if (cur == null || cur.path !== path) {
        return "The brainstorm changed, so nothing was saved.";
    }
    const f = shownBrainstormFile(cur);
    if (f == null) {
        return "The brainstorm is not read yet, so nothing was saved.";
    }
    if (f.run != null) {
        return "A run was started for this design, so nothing was saved.";
    }
    return f.queued === true ? "A run is queued for this design" : approveBlocker(f, cur.starting);
}

/** Save for later on an Approve card (Chat's and the pane's bar): the design is kept as a later chunk of an initiative
 *  (the agent's own, the picker's, or the one its earlier save is in), the agent's sleep is armed, and only then does the
 *  agent hear `brainstorm: saved <initiative>`, which tells it to write nothing, start nothing and stop. Off where Approve
 *  is, for a kickoff (it is handed off) and for a design still being written; a press that fails, or that finds the
 *  design changed once the picker closed, saves nothing and tells the agent nothing. False: the picker was closed. */
export async function saveForLater(
    model: AgentsViewModel,
    agent: AgentVM,
    s: BrainstormState,
    at: { x: number; y: number },
    io: PromptIO = tauriPromptIO,
    save: (input: SaveDesignInput) => Promise<boolean> = saveDesign
): Promise<boolean> {
    const f = shownBrainstormFile(s);
    if (f == null) {
        throw new Error("The brainstorm is not read yet");
    }
    if (f.kickoff != null) {
        throw new Error("A kickoff is handed off, not saved");
    }
    const blocked = notSavable(agent.id, s.path);
    if (blocked != null) {
        throw new Error(blocked);
    }
    const path = s.path;
    return save({
        agent,
        model,
        design: approvedDesign(f, { projectName: projectOf(agent), cwd: s.cwd, tab: agent.id, path }),
        at,
        refuse: () => notSavable(agent.id, path),
        tell: (initiative) => sendBrainstorm(agent, { kind: "saved", initiative }, io),
    });
}

type Handoff = (data: CommandEffortHandoffData) => Promise<void>;

// on the branch landing the hand-off checks the whole project out into the initiative's tree, minutes on a large repo:
// at the 5 s default the call's deadline killed git mid-checkout and refused every hand-off of this repo
const HANDOFF_RPC_OPTS: RpcOpts = { timeout: 10 * 60_000 };

const tauriHandoff: Handoff = (data) => RpcApi.EffortHandoffCommand(TabRpcClient, data, HANDOFF_RPC_OPTS);

// Hand off on a kickoff: the initiative takes the record first, so a refused hand off leaves the conductor still in its
// kickoff with nothing sent; only once Arc holds it does the conductor hear `brainstorm: approved`. The file is read as
// the pane shows it, so a line already sent and not yet taken (the agent writing) holds it back as it holds the button.
// A line that cannot be sent leaves the record handed off: the press can be made again, and wavesrv's "already handed
// off" then only means the line is what is left to send. Once the line is sent, Hand off is spent (setKickoffHandedOff)
export async function handOffKickoff(
    agent: AgentVM,
    s: BrainstormState,
    io: PromptIO = tauriPromptIO,
    handoff: Handoff = tauriHandoff
): Promise<void> {
    const f = shownBrainstormFile(s);
    if (f?.kickoff == null) {
        throw new Error("This brainstorm is not a kickoff");
    }
    const blocked = approveBlocker(f);
    if (blocked != null) {
        throw new Error(blocked);
    }
    try {
        await handoff(handoffData(f.kickoff));
    } catch (e) {
        if (!alreadyHandedOff(e)) {
            throw e;
        }
    }
    await sendBrainstorm(agent, { kind: "approved" }, io);
    setKickoffHandedOff(agent.id, s.path);
}

// wavesrv's refusal of a second hand off (checkHandoff, pkg/wshrpc/wshserver/wshserver_conductor.go)
function alreadyHandedOff(e: unknown): boolean {
    const msg = e instanceof Error ? e.message : String(e);
    return msg.includes("EC-CONDUCTOR-KICKOFF") && msg.includes("already handed off");
}

// the agent hears it is approved first, so a line that cannot be sent leaves the launcher closed
export async function approveAndOpenRun(
    model: AgentsViewModel,
    agent: AgentVM,
    s: BrainstormState,
    io: PromptIO = tauriPromptIO
): Promise<void> {
    await sendBrainstorm(agent, { kind: "approved" }, io);
    openRunLauncher(model, agent, s, io);
}
