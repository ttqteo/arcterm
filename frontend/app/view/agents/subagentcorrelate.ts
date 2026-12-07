// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: join on-disk subagent files (SubagentFileInfo, from GetSubagentsCommand) to the parent's Task
// spawns (SubagentSpawn). A file joins the spawn its meta's toolUseId names; a spawn claimed that way leaves the
// prompt pool, and prompt match is the fallback for a file with no meta. type + state come from the matched spawn and
// the file's own facts; an unmatched file (spawn not in the tailed parent window, or a fallback) takes its meta's agent
// type, else a prompt-derived label, and its state from the file (finished, or ended by a parent notification) — see
// resolveState.
// The model comes from the file itself (its latest assistant turn), matched or not. Whether it runs in the background
// (async) comes from the spawn or the meta, and when it started from the spawn; an unmatched file's start is its first
// record's time (else its last write), and every file carries its last write, about when a finished child ended. The call
// that started it (toolUseId) is the link from an Agent / Task call to the subagent it started: the meta's, else the
// matched spawn's.
// No React, no store. SubagentFileInfo is a generated global type (gotypes.d.ts).
//
// Prompt match (Phase 0 spike, 2026-07-09): normalized-exact prompt equality. 582/606 (96%) of real
// child files match this way; the 24 that don't are workflow-orchestrated subagents whose parent has no
// Task tool_use (16) or a substantively-different prompt (7) — a prefix compare would rescue only 1 while
// risking false-positive collisions, so it was rejected. Unmatched files degrade to the fallback label.

import type { SubagentState, SubagentVM } from "./session-models/sessionviewmodel";
import { subagentCallEntry, type SubagentSpawn } from "./transcriptprojection";

const FALLBACK_LABEL_MAX = 40;

function normPrompt(p: string): string {
    return p.trim().replace(/\s+/g, " ");
}

function firstLineLabel(prompt: string): string {
    const line = prompt.split("\n").find((l) => l.trim() !== "")?.trim() ?? "";
    return line.length > FALLBACK_LABEL_MAX ? line.slice(0, FALLBACK_LABEL_MAX) : line;
}

// the state a parent's <task-notification> names for the child (SubagentFileInfo.endstatus): killed and stopped are the
// person or a session end stopping it, not a failure to chase
function endStatusState(endstatus: string): SubagentState {
    if (endstatus === "completed") {
        return "success";
    }
    return endstatus === "failed" ? "failure" : "stopped";
}

// Outcome precedence, first that applies:
//   1. a stopped file (the person stopped it) is stopped;
//   2. a spawn's end — its tool_result, or a background spawn's <task-notification> in the tailed window — is success,
//      failure or stopped, and so is the parent's EndStatus for the child (listSubagents reads the whole parent, and joins
//      a notice that names only the task id, such as a resumed session's "didn't finish before the previous session
//      ended"). The spawn is the authority over EndStatus;
//   3. a finished file is the neutral "done", never a green success: a finished child ends its step before the parent's
//      result lands, so no spinner freezes;
//   4. an unfinished child of a parent that ended (asleep, or its process gone) is stopped: nothing will finish it;
//   5. else it works.
function resolveState(spawn: SubagentSpawn | undefined, f: SubagentFileInfo, parentEnded: boolean): SubagentState {
    if (f.stopped) {
        return "stopped";
    }
    if (spawn?.done) {
        return spawn.stopped ? "stopped" : spawn.failed ? "failure" : "success";
    }
    if (f.endstatus) {
        return endStatusState(f.endstatus);
    }
    if (f.done) {
        return "done";
    }
    return parentEnded ? "stopped" : "working";
}

// each file's spawn: the one its meta names (none when that spawn is out of the window), else, for a file with no meta,
// the first unclaimed spawn with its prompt
function matchSpawns(spawns: SubagentSpawn[], files: SubagentFileInfo[]): (SubagentSpawn | undefined)[] {
    const byId = new Map(spawns.map((s) => [s.toolUseId, s]));
    const claimed = new Set(files.map((f) => f.tooluseid).filter((id): id is string => !!id));
    const byPrompt = new Map<string, SubagentSpawn[]>();
    for (const s of spawns) {
        if (claimed.has(s.toolUseId)) {
            continue;
        }
        const key = normPrompt(s.prompt);
        const bucket = byPrompt.get(key);
        if (bucket) {
            bucket.push(s);
        } else {
            byPrompt.set(key, [s]);
        }
    }
    // shift() consumes the match so parallel same-prompt spawns pair 1:1 with files in order
    return files.map((f) => (f.tooluseid ? byId.get(f.tooluseid) : byPrompt.get(normPrompt(f.firstprompt))?.shift()));
}

/** parentEnded: the parent is asleep or its process exited, so a child that has not finished is lost with it. */
export function correlateSubagents(
    spawns: SubagentSpawn[],
    files: SubagentFileInfo[],
    opts: { parentEnded?: boolean } = {}
): SubagentVM[] {
    const matched = matchSpawns(spawns, files);
    return files.map((f, i) => {
        const spawn = matched[i];
        const state = resolveState(spawn, f, opts.parentEnded === true);
        const agentType = spawn?.subagentType || f.agenttype;
        const sub: SubagentVM = {
            id: f.agentid,
            type: agentType || firstLineLabel(f.firstprompt) || "subagent",
            state,
            model: f.model || undefined,
            transcriptPath: f.transcriptpath,
        };
        if (agentType) {
            sub.agentType = agentType;
        }
        if (spawn?.async || f.background) {
            sub.async = true;
        }
        const startedAtMs = spawn?.startMs ?? (f.startedatms > 0 ? f.startedatms : undefined);
        if (startedAtMs != null) {
            sub.startedAtMs = startedAtMs;
        }
        if (f.lastwritems > 0) {
            sub.lastWriteMs = f.lastwritems;
        }
        // the call that started it, which a reviewer card and Chat's step find its subagent by; an unmatched file with no
        // meta has none
        const toolUseId = f.tooluseid || spawn?.toolUseId;
        if (toolUseId) {
            sub.toolUseId = toolUseId;
        }
        if (f.description) {
            sub.description = f.description;
        }
        if (f.endedatms) {
            sub.endedAtMs = f.endedatms;
        }
        if (f.toolcount != null) {
            sub.toolCount = f.toolcount;
        }
        // the call it waits on a result for: only while it works, so a child the parent saw end never shows one
        if (state === "working" && f.currentcall != null) {
            const currentCall = subagentCallEntry(f.currentcall);
            if (currentCall != null) {
                sub.currentCall = currentCall;
            }
        }
        return sub;
    });
}
