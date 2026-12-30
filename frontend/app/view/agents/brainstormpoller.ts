// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Keeps every attached brainstorm in step with its brainstorm.json, and re-attaches brainstorms from tab meta
// after a restart. The step is pure over an injected IO so it can be tested; BrainstormPoller runs it every
// BRAINSTORM_POLL_MS from the always-mounted cockpit root.

import { globalStore } from "@/app/store/jotaiStore";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { base64ToString } from "@/util/util";
import { useEffect } from "react";
import type { AgentsViewModel } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import {
    BRAINSTORM_POLL_MS,
    brainstormFilePath,
    brainstormsDir,
    dismissedMarkerPath,
    inTalkGap,
    isDismissed,
    nextSentCheckAt,
    parseBrainstorm,
    parseBrainstormPath,
    settleSent,
    terminalAnswer,
    type BrainstormFile,
    type OpenBrainstorm,
} from "./brainstormmodel";
import {
    attachBrainstorm,
    baselineBrainstormSeen,
    brainstormsAtom,
    detachBrainstorm,
    getBrainstorm,
    markBoardsSeen,
    updateBrainstorm,
    type BrainstormState,
} from "./brainstormstore";
import { boardsFromCanvasJson, boardUrl, canvasDesignDir } from "./canvasmodel";
import { tauriCanvasIO } from "./canvaspoller";
import { tauriSendIO } from "./canvassend";

const CANVAS_JSON = "canvas.json";
const HTTP_OK = 200;
// one failed read is an agent mid-write; the second in a row is a broken file
const FAILED_READS_FOR_ERROR = 2;

export type BrainstormIO = {
    stat(path: string): Promise<{ exists: boolean; modifiedMs: number | null }>;
    read(path: string): Promise<string>;
    // asks wavesrv to serve a project's design folder; the base URL it is served under, or null when it refuses
    serve(designDir: string): Promise<string | null>;
    canvasJson(url: string): Promise<unknown>;
    // whether the initiative `effortOid` is handed off to its conductor; absent, a kickoff is never read as handed off
    handedOff?(effortOid: string): Promise<boolean>;
};

export type OpenBrainstormsIO = Pick<BrainstormIO, "stat" | "read"> & { list(dir: string): Promise<string[]> };

// a project's brainstorms that were never approved, newest first: what a new agent can carry on. One that can't be read
// right now (mid-write, or not a brainstorm) is left out rather than failing the list, and so is one dismissed since its
// last change (dismissBrainstorm).
export async function listOpenBrainstorms(cwd: string, io: OpenBrainstormsIO): Promise<OpenBrainstorm[]> {
    const dir = brainstormsDir(cwd);
    if (!(await io.stat(dir)).exists) {
        return [];
    }
    const rows = await Promise.all(
        (await io.list(dir)).map(async (topic): Promise<OpenBrainstorm | null> => {
            const path = brainstormFilePath(cwd, topic);
            try {
                const st = await io.stat(path);
                if (!st.exists) {
                    return null;
                }
                const parsed = parseBrainstorm(await io.read(path));
                if (!("file" in parsed) || parsed.file.done) {
                    return null;
                }
                const modifiedMs = st.modifiedMs ?? 0;
                const marker = await io.stat(dismissedMarkerPath(path));
                if (marker.exists && isDismissed(modifiedMs, marker.modifiedMs)) {
                    return null;
                }
                const f = parsed.file;
                return {
                    topic,
                    path,
                    title: f.title || topic,
                    question: f.question != null ? { n: f.question.n, text: f.question.text } : null,
                    modifiedMs,
                };
            } catch (e) {
                console.warn("open brainstorms: reading failed", path, e);
                return null;
            }
        })
    );
    return rows.filter((r): r is OpenBrainstorm => r != null).sort((a, b) => b.modifiedMs - a.modifiedMs);
}

export type ProjectBrainstorm = OpenBrainstorm & { project: string; projectPath: string };

// every project's open brainstorms, newest first; a project whose folder can't be listed is left out
export async function listAllOpenBrainstorms(
    projects: { name: string; path: string }[],
    io: OpenBrainstormsIO
): Promise<ProjectBrainstorm[]> {
    const lists = await Promise.all(
        projects
            .filter((p) => p.path)
            .map((p) =>
                listOpenBrainstorms(p.path, io).then(
                    (rows) => rows.map((b) => ({ ...b, project: p.name, projectPath: p.path })),
                    (e) => {
                        console.warn("open brainstorms: listing failed", p.path, e);
                        return [];
                    }
                )
            )
    );
    return lists.flat().sort((a, b) => b.modifiedMs - a.modifiedMs);
}

// An empty `dismissed` file beside the brainstorm hides it from the open list while the file is the newer of the two
// (isDismissed): an agent that carries the brainstorm on brings it back without anyone removing the marker.
export async function dismissBrainstorm(brainstormFile: string): Promise<void> {
    await tauriSendIO.write(dismissedMarkerPath(brainstormFile), new Uint8Array());
}

function listsBoards(f: BrainstormFile): boolean {
    return f.parts.some((p) => p.boards != null && p.boards.length > 0);
}

// the thumbnails take their sizes from the canvas's canvas.json, re-read on each change of the brainstorm file
async function readBoards(
    s: BrainstormState,
    f: BrainstormFile,
    io: BrainstormIO
): Promise<Pick<BrainstormState, "base" | "boards"> | null> {
    if (f.canvas == null || !listsBoards(f)) {
        return null;
    }
    const base = s.base ?? (await io.serve(canvasDesignDir(s.cwd)));
    if (base == null) {
        return null;
    }
    return { base, boards: boardsFromCanvasJson(await io.canvasJson(boardUrl(base, f.canvas, CANVAS_JSON))) };
}

async function readFile(path: string, io: BrainstormIO): Promise<{ file: BrainstormFile } | { error: string }> {
    let text: string;
    try {
        text = await io.read(path);
    } catch (e) {
        return { error: `brainstorm.json could not be read: ${e instanceof Error ? e.message : String(e)}` };
    }
    const parsed = parseBrainstorm(text);
    return "file" in parsed ? { file: parsed.file } : { error: parsed.error };
}

export async function pollBrainstormOnce(s: BrainstormState, io: BrainstormIO): Promise<Partial<BrainstormState>> {
    const st = await io.stat(s.path);
    if (!st.exists) {
        return { removed: true };
    }
    if (st.modifiedMs != null && st.modifiedMs === s.modifiedMs && s.failedReads === 0 && !s.removed) {
        return {};
    }
    const read = await readFile(s.path, io);
    if ("error" in read) {
        const failedReads = s.failedReads + 1;
        return failedReads >= FAILED_READS_FOR_ERROR ? { failedReads, error: read.error } : { failedReads };
    }
    const patch: Partial<BrainstormState> = {
        file: read.file,
        error: null,
        failedReads: 0,
        removed: false,
        modifiedMs: st.modifiedMs,
    };
    return { ...patch, ...(await readBoards(s, read.file, io)), ...(await readHandedOff(s, read.file, io)) };
}

// A kickoff read while Arc does not know it handed off asks the initiative's record, once per change of the file: after
// a reload, or a hand off made elsewhere, the record is what says Hand off is spent. Once handed off it stays so (wavesrv
// refuses a second hand off). A record that cannot be read leaves the kickoff as it was, Hand off lit.
async function readHandedOff(
    s: BrainstormState,
    f: BrainstormFile,
    io: BrainstormIO
): Promise<Pick<BrainstormState, "handedOff"> | null> {
    if (f.kickoff == null || s.handedOff === true || io.handedOff == null) {
        return null;
    }
    try {
        return (await io.handedOff(f.kickoff.effort)) ? { handedOff: true } : null;
    } catch (e) {
        console.warn("brainstorm poll: reading the kickoff's initiative failed", f.kickoff.effort, e);
        return null;
    }
}

export function reconcileBrainstorms(
    attached: Record<string, Pick<BrainstormState, "path">>,
    roster: { id: string; brainstormFile?: string }[]
): { attach: { agentId: string; topic: string; cwd: string }[]; detach: string[] } {
    const attach: { agentId: string; topic: string; cwd: string }[] = [];
    for (const r of roster) {
        const parsed = r.brainstormFile ? parseBrainstormPath(r.brainstormFile) : null;
        // compared through brainstormFilePath, which is how an attached state spells its path
        if (parsed != null && attached[r.id]?.path !== brainstormFilePath(parsed.cwd, parsed.topic)) {
            attach.push({ agentId: r.id, ...parsed });
        }
    }
    // an empty roster is the boot window before the sidebar loads, not every agent gone
    const ids = new Set(roster.map((r) => r.id));
    const detach = roster.length === 0 ? [] : Object.keys(attached).filter((id) => !ids.has(id));
    return { attach, detach };
}

export const tauriBrainstormIO: BrainstormIO = {
    async stat(path) {
        const info = await RpcApi.FileInfoCommand(TabRpcClient, { info: { path } });
        return info == null || info.notfound
            ? { exists: false, modifiedMs: null }
            : { exists: true, modifiedMs: info.modtime ?? null };
    },
    async read(path) {
        const data = await RpcApi.FileReadCommand(TabRpcClient, { info: { path } });
        return data?.data64 ? base64ToString(data.data64) : "";
    },
    serve: tauriCanvasIO.serve,
    async canvasJson(url) {
        const res = await tauriCanvasIO.get(url);
        return res.status === HTTP_OK ? res.json : undefined;
    },
    async handedOff(effortOid) {
        const rtn = await RpcApi.EffortGetCommand(TabRpcClient, { effortoid: effortOid });
        return (rtn?.effort?.conductor?.handoffts ?? 0) > 0;
    },
};

export const tauriOpenBrainstormsIO: OpenBrainstormsIO = {
    stat: tauriBrainstormIO.stat,
    read: tauriBrainstormIO.read,
    list: tauriSendIO.list,
};

// `wsh agent-hook` stamps the agent's block on every prompt it submits, the terminal's included
function turnStartOf(agent: AgentVM | undefined): number | undefined {
    if (!agent?.blockId) {
        return undefined;
    }
    return globalStore.get(WOS.getWaveObjectAtom<Block>(WOS.makeORef("block", agent.blockId)))?.meta?.[
        "agent:turnstartts"
    ];
}

// the sent line after a poll, the check send it leaves behind once the agent has taken it, and Approve's start mark,
// which goes once the file records a run: kept, it would bring back a finished run's card (withStartingRun) after the
// agent set `run` back to null to keep designing, and that folded card hid every card after it
export function settleBrainstorm(
    cur: Pick<BrainstormState, "sent" | "sentCheckAt" | "file" | "modifiedMs" | "starting">,
    patch: Partial<BrainstormState>,
    agent: AgentVM | undefined,
    turnStartMs: number | undefined
): Pick<BrainstormState, "sent" | "sentCheckAt" | "starting" | "gap"> {
    const modifiedMs = patch.modifiedMs !== undefined ? patch.modifiedMs : cur.modifiedMs;
    const file = patch.file ?? cur.file;
    const settled = settleSent(cur.sent, modifiedMs, agent);
    const sent = settled ?? (file != null ? terminalAnswer(file, modifiedMs, agent, turnStartMs) : null);
    const starting = file?.run != null ? null : (cur.starting ?? null);
    return {
        sent,
        sentCheckAt: nextSentCheckAt(cur.sentCheckAt, cur.sent, settled, agent?.builderCheck, file),
        starting,
        // the gap after an answer counts as the talk phase only while the agent is at work (inTalkGap)
        gap: file != null && agent?.state === "working" && inTalkGap(file),
    };
}

// A result that lands after the brainstorm was detached or replaced is dropped rather than written over it. The
// sent line settles against the agent as the roster has it, before the overlay reads a question as asking. A read that
// returned a file also takes its board names as seen while the agent's Brainstorm tab is the one shown, so a board added
// while the user looks at the tab is not new once they leave; an agent in terminal mode (an unfocused split cell
// included) leaves them alone, which is what lets its band report the board as new.
export async function pollAndMerge(agentId: string, agent: AgentVM | undefined, io: BrainstormIO): Promise<void> {
    const s = getBrainstorm(agentId);
    if (s == null || s.removed) {
        return;
    }
    const patch = await pollBrainstormOnce(s, io);
    const cur = getBrainstorm(agentId);
    if (cur == null || cur.path !== s.path) {
        return;
    }
    const settled = settleBrainstorm(cur, patch, agent, turnStartOf(agent));
    if (
        Object.keys(patch).length > 0 ||
        settled.sent !== cur.sent ||
        settled.sentCheckAt !== cur.sentCheckAt ||
        settled.starting !== (cur.starting ?? null) ||
        settled.gap !== (cur.gap === true)
    ) {
        updateBrainstorm(agentId, (c) => (c.path === s.path ? { ...c, ...patch, ...settled } : c));
    }
    if (patch.file != null) {
        baselineBrainstormSeen(s.path, patch.file);
        const merged = getBrainstorm(agentId);
        if (merged != null && merged.path === s.path && merged.mode === "brainstorm") {
            markBoardsSeen(s.path, patch.file, Date.now());
        }
    }
}

// a poll can outlast the interval (a slow wavesrv), so one agent's reads never stack
const busy = new Set<string>();
// a reveal that lands mid-poll reads once more after it: that poll may have read the file before the write
const again = new Set<string>();

function pollAgent(model: AgentsViewModel, agentId: string): void {
    busy.add(agentId);
    (async () => {
        const agent = globalStore.get(model.baseRosterAtom).find((a) => a.id === agentId);
        await pollAndMerge(agentId, agent, tauriBrainstormIO);
    })()
        .catch((e) => console.warn("brainstorm poll failed", agentId, e))
        .finally(() => {
            busy.delete(agentId);
            if (again.delete(agentId)) {
                pollAgent(model, agentId);
            }
        });
}

// the agent's hook reveals the brainstorm after each write of its file, so reading it then, instead of on the
// next tick, shows the write as it lands; the interval stays for writes no hook reports
export function pollBrainstormNow(model: AgentsViewModel, agentId: string): void {
    if (busy.has(agentId)) {
        again.add(agentId);
        return;
    }
    pollAgent(model, agentId);
}

export function BrainstormPoller({ model }: { model: AgentsViewModel }): null {
    useEffect(() => {
        const tick = () => {
            const roster = [...globalStore.get(model.agentsAtom), ...globalStore.get(model.terminalsAtom)];
            const { attach, detach } = reconcileBrainstorms(globalStore.get(brainstormsAtom), roster);
            detach.forEach(detachBrainstorm);
            for (const a of attach) {
                attachBrainstorm(a.agentId, a, Date.now());
            }
            for (const id of Object.keys(globalStore.get(brainstormsAtom))) {
                if (!busy.has(id)) {
                    pollAgent(model, id);
                }
            }
        };
        tick();
        const t = setInterval(tick, BRAINSTORM_POLL_MS);
        return () => clearInterval(t);
    }, [model]);
    return null;
}
