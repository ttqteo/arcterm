// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Cockpit's "Needs you" strip, as data. An ask is already a card in the Cockpit (a plain agent's, or a run
// card's answer bar), so the strip lists the other things that wait on you: a review gate, a blocked task, a run
// to acknowledge or land, an escalation. Each row carries what Jarvis's Waiting row does (attentionact.ts picks
// the one button), so the same item reads the same on both surfaces. Pure; needsyoustrip.tsx draws it.

import { attentionAct, attentionSecondAct, INITIATIVE_KINDS, type AttentionAct } from "@/app/view/jarvis/attentionact";
import type { AttentionRunRow } from "@/app/view/jarvis/attentionrun";
import { openAgentFor } from "@/app/view/jarvis/initiativework";
import { planReviewAgent } from "@/app/view/jarvis/planreviewtarget";
import { formatAge, projectOf, type AgentVM } from "./agentsviewmodel";
import { normProjectPath } from "./channelderive";
import { parseCardData } from "./jarviscards";

const KIND_LABEL: Record<string, string> = {
    "dag-gate": "Review task",
    "dag-blocked": "Blocked task",
    "run-unverified": "Run to confirm",
    "run-land-held": "Run to land",
    "run-queue-blocked": "Run to start",
    escalation: "Escalation",
    "chunk-due": "Due",
    "plan-review": "Plan to review",
    "learn-proposal": "Learned rule",
    council: "Council",
    "bug-reports": "Báo lỗi",
    "session-ideas": "Ideas",
    "clean-slate": "Clean Slate",
    "worker-orphan": "Worker's parent ended",
    "initiative-checkin": "Check-in",
    "initiative-paused": "Initiative paused",
    "initiative-done": "Initiative done",
    "initiative-review": "Initiative to review",
};

/** Pure: the strip's own word for an attention kind ("Review task", "Run to land"), or `fallback` for a kind it has no
 *  label for. The one word table: anything that names a wait the way the strip does (a run card's chip) reads it here. */
export function kindLabel(kind: string, fallback: string): string {
    return Object.prototype.hasOwnProperty.call(KIND_LABEL, kind) ? KIND_LABEL[kind] : fallback;
}

export type StripOpen =
    // an escalation whose asking agent is in the roster: its card, where the ask is answered
    | { kind: "agent"; agentId: string }
    // the run's sheet, or the channel's newest when the item names no run (what Jarvis's Open does)
    | { kind: "channel"; channelId: string; runId: string | null }
    // a chunk that came due, or a plan to review whose agent is gone: its initiative, which names no channel
    | { kind: "effort"; effortId: string }
    // a council paused after its first round: its Discussion, where Continue is pressed
    | { kind: "council"; councilId: string }
    // the ideas a scan found in the sessions: the Brief's From your sessions region (the `sessionideas` address)
    | { kind: "sessionideas" }
    // the Clean Slate in force: its report dialog (the `cleanslate` address)
    | { kind: "cleanslate" };

export interface StripRow {
    key: string;
    kindLabel: string;
    tone: "asking" | "error";
    source: string;
    text: string;
    why: string;
    waitingSince: number | null;
    act: AttentionAct;
    // the second button beside act, for the one kind that has a way out besides it: Remove on a blocked queue entry
    secondAct: AttentionAct | null;
    run: AttentionRunRow;
    open: StripOpen | null;
    // a proposed learned rule: the id Accept, Edit and Dismiss decide (LearnDecide); null on every other kind
    learnId: string | null;
}

const ESCALATION_PREFIX = "esc:";

// "tab:abc" -> "abc" when the oref is of that type
function idOf(oref: string | undefined, otype: string): string {
    return oref != null && oref.startsWith(otype + ":") ? oref.slice(otype.length + 1) : "";
}

/** Pure: the agent an escalation is about, if it is still in the roster. The server's item names the card's
 *  message (`esc:<message id>`); the card names the worker's tab and the ask's block, both of which the roster
 *  knows. A card older than the channel's message window, or an agent that has since ended, finds nothing. */
export function escalationAgent(
    item: AttentionItem,
    messages: ChannelMessage[] | undefined,
    roster: ReadonlyArray<AgentVM>
): AgentVM | undefined {
    if (item.kind !== "escalation" || !item.key.startsWith(ESCALATION_PREFIX)) {
        return undefined;
    }
    const id = item.key.slice(ESCALATION_PREFIX.length);
    const msg = (messages ?? []).find((m) => m.id === id);
    const card = msg != null ? parseCardData(msg) : null;
    if (card == null) {
        return undefined;
    }
    const tabId = idOf(card.workerORef, "tab");
    const blockId = idOf(card.askORef, "block");
    return (
        (tabId !== "" ? roster.find((a) => a.id === tabId) : undefined) ??
        (blockId !== "" ? roster.find((a) => a.blockId === blockId) : undefined)
    );
}

/** Pure: each registered project's name, by its normalized path (normProjectPath). */
export function projectsByPath(registry: Record<string, { path?: string }> | null | undefined): Map<string, string> {
    const byPath = new Map<string, string>();
    for (const [name, p] of Object.entries(registry ?? {})) {
        if (p?.path) {
            byPath.set(normProjectPath(p.path), name);
        }
    }
    return byPath;
}

/** Pure: each channel's registered project, by the project path the channel is bound to. A project filter is a
 *  registry name, so this join (and pathProject's, for an item that names its folder instead of a channel) is what
 *  scopes an item by project. A channel the registry cannot name (no path, an unregistered or since-removed project)
 *  is left out. */
export function channelProjects(
    channels: Channel[] | null | undefined,
    registry: Record<string, { path?: string }> | null | undefined
): Map<string, string> {
    const byPath = projectsByPath(registry);
    const out = new Map<string, string>();
    for (const c of channels ?? []) {
        const name = c.projectpath ? byPath.get(normProjectPath(c.projectpath)) : undefined;
        if (name != null) {
            out.set(c.oid, name);
        }
    }
    return out;
}

/** Pure: the strip's rows, in the server's order (gates, escalations, then runs to acknowledge), scoped by the
 *  Cockpit's project filter like its grid. Under one project an item that resolves to no project (its channel names
 *  none, and it carries no project of its own) is left out; under all it shows. */
export function buildNeedsYouRows(input: {
    attention: AttentionItem[];
    filter: string;
    channelProject: Map<string, string>;
    // registered project names by normalized path (projectsByPath): scopes an item that names its folder, a council's
    pathProject?: Map<string, string>;
    channelMessages: Record<string, ChannelMessage[]>;
    roster: AgentVM[];
    learn?: boolean; // false leaves learned rules out (a project's Overview: they belong to no one project); left out, they show
}): StripRow[] {
    const rows: StripRow[] = [];
    for (const a of input.attention ?? []) {
        if (!(a.kind in KIND_LABEL)) {
            continue;
        }
        const channelId = a.channelid ?? "";
        const learnId = a.kind === "learn-proposal" && a.learnid ? a.learnid : null;
        if (learnId != null && input.learn === false) {
            continue;
        }
        // a learned rule is tied to a skill or a project folder, never a channel, so the project filter keeps it. The
        // project of every other item, in order:
        //  - an orphaned worker's answer names no channel: its project is the worker's own, while its tab is in the roster;
        //  - an item read off an initiative (a conductor's, a due chunk, a plan to review) names no channel either, and
        //    the server gives it the initiative's registry name in `project`;
        //  - an item with no channel that names its folder (a council) is scoped by that folder's project;
        //  - else its channel's.
        const orphanAgent =
            a.kind === "worker-orphan" ? input.roster.find((r) => r.id === idOf(a.oref, "tab")) : undefined;
        const project =
            orphanAgent != null
                ? projectOf(orphanAgent)
                : a.project
                  ? a.project
                  : channelId === "" && a.projectpath
                    ? input.pathProject?.get(normProjectPath(a.projectpath))
                    : input.channelProject.get(channelId);
        if (learnId == null && input.filter !== "all" && project !== input.filter) {
            continue;
        }
        const effortId =
            a.kind === "chunk-due" || a.kind === "plan-review" || INITIATIVE_KINDS.has(a.kind)
                ? idOf(a.oref, "effort")
                : "";
        const councilId = a.kind === "council" ? idOf(a.oref, "council") : "";
        const run: AttentionRunRow = {
            wireKind: a.kind,
            channelId,
            runId: a.runid || null,
            taskId: a.taskid ?? "",
            retry: a.retry === true,
            queueId: a.queueid,
            // a held land whose final stage failed offers Land anyway, not a Land again that re-reads the failure; so
            // does one held by unsaved edits to the run's files, whose press carries them
            reason: a.kind === "run-land-held" ? a.reason : undefined,
            overlap: a.kind === "run-land-held" ? a.overlap : undefined,
            // a due chunk's Work on goes to the agent already open on its initiative, and says so
            agentOpen:
                (a.kind === "chunk-due" && effortId !== "" && openAgentFor(effortId, input.roster) != null) ||
                undefined,
            // the waiting bug reports' three forms (Xử lý, Chọn thư mục…, Mở agent) are told apart by these two
            ...(a.kind === "bug-reports" ? { oref: a.oref ?? "", projectPath: a.projectpath ?? "" } : {}),
            // an orphaned worker's Acknowledge reads the worker's tab from the item's oref ("tab:<id>")
            ...(a.kind === "worker-orphan" ? { oref: a.oref ?? "" } : {}),
            // a conductor item's Keep going, Stop, Resume and Acknowledge act on the initiative its oref names
            ...(INITIATIVE_KINDS.has(a.kind) ? { oref: a.oref ?? "" } : {}),
            source: a.source,
            title: a.text,
        };
        // a plan to review opens the agent that proposed it while one is open, else its initiative; the bug reports
        // open the agent that holds them (its tab id rides in the item's oref, "agent:<tab>"), so Mở agent is not dead;
        // an orphaned worker's row opens the worker's tab (its oref, "tab:<id>")
        const heldByAgentId =
            a.kind === "bug-reports" ? idOf(a.oref, "agent") : a.kind === "worker-orphan" ? idOf(a.oref, "tab") : "";
        const agent =
            escalationAgent(a, input.channelMessages[channelId], input.roster) ?? planReviewAgent(a, input.roster);
        rows.push({
            key: a.key,
            kindLabel: KIND_LABEL[a.kind],
            tone: a.kind === "dag-blocked" ? "error" : "asking",
            source: a.source,
            text: a.text,
            why: a.why ?? "",
            waitingSince: a.waitingsince > 0 ? a.waitingsince : null,
            act: attentionAct(run),
            secondAct: attentionSecondAct(run),
            run,
            open:
                agent != null
                    ? { kind: "agent", agentId: agent.id }
                    : heldByAgentId !== ""
                      ? { kind: "agent", agentId: heldByAgentId }
                      : effortId !== ""
                        ? { kind: "effort", effortId }
                        : councilId !== ""
                          ? { kind: "council", councilId }
                          : a.kind === "session-ideas"
                            ? { kind: "sessionideas" }
                            : a.kind === "clean-slate"
                              ? { kind: "cleanslate" }
                              : channelId !== ""
                                ? { kind: "channel", channelId, runId: run.runId }
                                : null,
            learnId,
        });
    }
    return rows;
}

const UNVERIFIED_PREFIX = "Not verified: ";
const ACK_HINT = /\.? Once read, accept it with `wsh runs ack [^`]*`\.$/;

/** Pure: what a row's expanded detail lists, one line each. A run to confirm names each thing left unverified
 *  (pkg/jarvis's run-unverified item joins them with "; " behind "Not verified: " and ends on the `wsh runs ack`
 *  hint, which the row's Accept stands in for); every other kind's why is one line. Empty when there is none. */
export function whyLines(row: Pick<StripRow, "why" | "run">): string[] {
    const why = row.why.trim();
    if (why === "") {
        return [];
    }
    if (row.run.wireKind !== "run-unverified" || !why.startsWith(UNVERIFIED_PREFIX)) {
        return [why];
    }
    return why
        .slice(UNVERIFIED_PREFIX.length)
        .replace(ACK_HINT, "")
        .split("; ")
        .map((s) => s.trim())
        .filter((s) => s !== "");
}

/** Pure: how long an item has waited, as the cockpit's other ages read ("just now", "5m", "3h"). */
export function stripAge(waitingSince: number | null, now: number): string {
    return waitingSince == null ? "" : formatAge(Math.max(0, now - waitingSince));
}

// three or more of a kind read as one row, "Run to confirm · 5 runs", that unfolds to them
export const FOLD_AT = 3;

export type NeedsYouEntry =
    | { kind: "row"; row: StripRow }
    | { kind: "group"; key: string; kindLabel: string; tone: StripRow["tone"]; rows: StripRow[] };

/** Pure: the rows with each kind that has FOLD_AT or more folded into one group, placed where its first row stood; the
 *  order is otherwise the server's. A learned rule never folds: each is decided on its own. */
export function foldNeedsYouRows(rows: StripRow[]): NeedsYouEntry[] {
    const byKind = new Map<string, StripRow[]>();
    for (const r of rows) {
        if (r.learnId == null) {
            byKind.set(r.kindLabel, [...(byKind.get(r.kindLabel) ?? []), r]);
        }
    }
    const out: NeedsYouEntry[] = [];
    const placed = new Set<string>();
    for (const r of rows) {
        const same = r.learnId == null ? (byKind.get(r.kindLabel) ?? []) : [];
        if (same.length < FOLD_AT) {
            out.push({ kind: "row", row: r });
        } else if (!placed.has(r.kindLabel)) {
            placed.add(r.kindLabel);
            out.push({ kind: "group", key: `group:${r.kindLabel}`, kindLabel: r.kindLabel, tone: r.tone, rows: same });
        }
    }
    return out;
}

/** Pure: a group's ages, newest to oldest ("4–5d", "3h–2d"), one age when both read the same; rows with no age are
 *  left out. */
export function groupAge(rows: readonly Pick<StripRow, "waitingSince">[], now: number): string {
    const since = rows.flatMap((r) => (r.waitingSince == null ? [] : [r.waitingSince]));
    if (since.length === 0) {
        return "";
    }
    const newest = stripAge(Math.max(...since), now);
    const oldest = stripAge(Math.min(...since), now);
    if (newest === oldest) {
        return newest;
    }
    const unit = (s: string) => s.match(/[a-z]+$/i)?.[0] ?? "";
    const head = unit(newest) !== "" && unit(newest) === unit(oldest) ? newest.slice(0, -unit(newest).length) : newest;
    return `${head}–${oldest}`;
}
