// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: what is worth telling you, and where. diffEvents turns two snapshots of the roster and the attention list into
// edge events (an agent starts asking, finishes a turn, a decision item appears; a launch that died, refused or ended
// before its session, finished no turn and gives none); routeNotify sends each to an OS toast
// while arcterm is in the background, an in-app toast or Sprout's bubble while it is focused, Sprout's bubble while
// folded, or nowhere for the agent you are looking at; coalesce folds a burst into one summary. NotifySync (notifysync.tsx) wires it up. No React, no store.

import type { ToastEyebrow, ToastNotification } from "@/app/cockpit/notificationstore";
import type { PetEvent } from "@/app/view/jarvis/petvoice";
import type { AgentState, AgentVM } from "./agentsviewmodel";
import { peerBoxId } from "./peerblock";
import type { WindowSize } from "./windowsize";

export type NotifyTarget =
    | { kind: "agent"; agentId: string }
    // an agent on another machine (peernotify.ts)
    | { kind: "peer"; machine: string; tab: string }
    | { kind: "attention"; key: string }
    | { kind: "cockpit" }
    | { kind: "none" };

// how an event reads at a glance: amber for something blocked on you, green for a finished turn
export type NotifyTone = "asking" | "done" | "info";

export interface NotifyEvent {
    kind: "request" | "reply" | "attention" | "notify" | "summary";
    target: NotifyTarget;
    // the kind in words ("Needs you", "Finished"), shown above the title so the title is only the agent or item
    label: string;
    tone: NotifyTone;
    title: string;
    body: string;
    // where it comes from: the agent's project, or the channel
    meta?: string;
    // the agent's harness (claude, pi, …), for its mark beside the project
    runtime?: string;
    // a Dock bounce (a taskbar flash on Windows): something is blocked on you
    loud: boolean;
    // a request from an agent stopped at a prompt (a permission prompt): no agent:ask carries it to the pet
    atPrompt?: boolean;
}

interface AgentSnap {
    state: AgentState;
    name: string;
    task: string;
    project?: string;
    runtime?: string;
    runId?: string;
    question?: string;
    atPrompt?: boolean;
    // its launch died: the controller refused to start (startError) or its process ended before it reported a session
    // (exitedBeforeSession, the roster overlay's mark). It folds from working to idle without a turn ever ending.
    launchDied?: boolean;
}

export interface NotifySnapshot {
    agents: ReadonlyMap<string, AgentSnap>;
    attention: ReadonlyMap<string, AttentionItem>;
    // false until the first attention poll lands, so the list it brings is a baseline rather than news
    attentionLoaded: boolean;
}

// attention kinds that wait on a decision of yours. An ask is left to the roster (its agent turns asking). A chunk that came due is a decision you dated yourself, told once when it comes;
// a plan an agent proposed waits on you to accept it, told once when its initiative first has one to review. A worker
// whose parent ended has its answer waiting on you, told once when it is raised. A conductor's check-in, finished report
// and branch to review are told once each when raised, naming the initiative. Its pause is not: only your own Pause
// raises it (conductor.Act), so a toast would tell you what you just did; its card still waits in the lists.
export const DECISION_KINDS: ReadonlySet<string> = new Set([
    "gate",
    "escalation",
    "dag-gate",
    "dag-blocked",
    "run-land-held",
    "run-queue-blocked",
    "run-unverified",
    "chunk-due",
    "plan-review",
    "worker-orphan",
    "initiative-checkin",
    "initiative-done",
    "initiative-review",
]);

const INITIATIVE_LABEL: Readonly<Record<string, string | undefined>> = {
    "initiative-checkin": "Check-in",
    "initiative-done": "Initiative done",
    "initiative-review": "Initiative to review",
};

export function snapshotOf(
    agents: readonly AgentVM[],
    attention: readonly AttentionItem[],
    loaded: boolean
): NotifySnapshot {
    return {
        agents: new Map(
            agents.map((a) => [
                a.id,
                {
                    state: a.state,
                    name: a.name,
                    task: a.task,
                    project: a.project,
                    runtime: a.agent,
                    runId: a.runId,
                    question: a.ask?.questions?.[0]?.question?.split("\n")[0],
                    atPrompt: a.atPrompt,
                    launchDied: !!a.startError || a.exitedBeforeSession === true,
                },
            ])
        ),
        attention: new Map(attention.filter((i) => DECISION_KINDS.has(i.kind)).map((i) => [i.key, i])),
        attentionLoaded: loaded,
    };
}

/** Pure: the events between two snapshots. The first snapshot is a baseline, and so is an agent seen for the first
 *  time: a reload or a websocket reconnect refills the roster, and that is not news. */
export function diffEvents(prev: NotifySnapshot | null, next: NotifySnapshot): NotifyEvent[] {
    if (prev == null) {
        return [];
    }
    const out: NotifyEvent[] = [];
    for (const [id, a] of next.agents) {
        const before = prev.agents.get(id);
        if (before == null) {
            continue;
        }
        if (a.state === "asking" && before.state !== "asking") {
            out.push({
                kind: "request",
                target: { kind: "agent", agentId: id },
                label: "Needs you",
                tone: "asking",
                title: a.name,
                body: a.question ?? "Waiting for your input",
                meta: a.project,
                runtime: a.runtime,
                loud: true,
                atPrompt: a.atPrompt,
            });
        } else if (a.state === "idle" && before.state === "working" && a.runId == null && !a.launchDied) {
            out.push({
                kind: "reply",
                target: { kind: "agent", agentId: id },
                label: "Finished",
                tone: "done",
                title: a.name,
                body: a.task && a.task !== a.name ? a.task : "",
                meta: a.project,
                runtime: a.runtime,
                loud: false,
            });
        }
    }
    if (prev.attentionLoaded) {
        for (const [key, i] of next.attention) {
            if (!prev.attention.has(key)) {
                // a due chunk's text is the chunk and a plan's a count: the initiative they belong to says more than
                // a date or a why. A queued start that did not start has the plan's title for its source, which its
                // text (the reason) leaves out
                const due = i.kind === "chunk-due";
                const plan = i.kind === "plan-review";
                // the orphan's text names the worker and carries the first line of its answer; its source, the worker's short
                // tab ("Worker <8 characters>"), is the body
                const orphan = i.kind === "worker-orphan";
                // a conductor's item names its initiative as the source, and its text says what waits
                const label = INITIATIVE_LABEL[i.kind];
                const named = due || plan || orphan || label != null || i.kind === "run-queue-blocked";
                out.push({
                    kind: "attention",
                    target: { kind: "attention", key },
                    label:
                        label ??
                        (due ? "Due" : plan ? "Plan to review" : orphan ? "Worker's parent ended" : "Decision"),
                    tone: "asking",
                    title: i.text,
                    body: named ? i.source : (i.why ?? i.source),
                    meta: i.channelname ? `#${i.channelname}` : undefined,
                    loud: true,
                });
            }
        }
    }
    return out;
}

/** Pure: a `wsh notify` as an event; null for one with nothing to say. */
export function notifyEventOf(data: NotifyCommandData | undefined): NotifyEvent | null {
    if (data == null || (!data.title && !data.message)) {
        return null;
    }
    return {
        kind: "notify",
        target: { kind: "none" },
        label: "Message",
        tone: "info",
        title: data.title || data.message,
        body: data.title ? data.message : "",
        loud: false,
    };
}

/** Pure: the target an OS toast hands back on click (notify.rs emits the JSON notify_os was given); none for anything
 *  unreadable. */
export function parseTarget(raw: unknown): NotifyTarget {
    try {
        const t = JSON.parse(String(raw)) as NotifyTarget | null;
        return t?.kind ? t : { kind: "none" };
    } catch {
        return { kind: "none" };
    }
}

export interface RouteCtx {
    focused: boolean;
    // the window's size (windowsize.ts): in Float and folded, Sprout says what a toast said
    size: WindowSize;
    viewing: ReadonlySet<string>;
    settings: { os: boolean; toast: boolean; reply: boolean };
}

// "os-later": Sprout says it now, and the OS only if it still waits on you after FOLDED_OS_DELAY_MS
export type NotifyRoute = "os" | "os-later" | "toast" | "avatar" | "none";

// how long a folded Sprout's "needs you" waits for you before the OS repeats it: long enough that you answer from the
// bubble, short enough that one hidden under a fullscreen app or on another Space still reaches you
export const FOLDED_OS_DELAY_MS = 30_000;

// the id an event's agent is in view under (RouteCtx.viewing), undefined for an event of no agent
function viewId(t: NotifyTarget): string | undefined {
    return t.kind === "agent" ? t.agentId : t.kind === "peer" ? peerBoxId(t.machine, t.tab) : undefined;
}

/** Pure: where one event goes. While focused, a `wsh notify` and anything that needs you are the avatar's (Sprout's
 *  bubble, petsources.tsx), so the two never say the same thing in the same corner; in Float, where Sprout walks the
 *  ledge, a finished turn is too. Folded, Sprout floats over every app, so it says everything, whichever app is in
 *  front, and the hidden terminal is not in view. An agent on another machine that needs you is a toast in the full window:
 *  nothing else there says it, since Sprout hears the questions of this machine's agents only. */
export function routeNotify(e: NotifyEvent, ctx: RouteCtx): NotifyRoute {
    if (e.kind === "reply" && !ctx.settings.reply) {
        return "none";
    }
    if (ctx.size === "sprout") {
        // in the background, Sprout may be on another Space or under a fullscreen app: what needs you reaches the OS
        // too, but late, so the OS toast does not land on the bubble saying the same thing (saysOnSprout keeps it)
        return !ctx.focused && e.loud && ctx.settings.os ? "os-later" : "avatar";
    }
    if (!ctx.focused) {
        return ctx.settings.os ? "os" : "none";
    }
    const seen = viewId(e.target);
    if (seen != null && ctx.viewing.has(seen)) {
        return "none";
    }
    const pets = e.kind === "notify" || (e.kind === "request" && e.target.kind !== "peer") || e.kind === "attention";
    if (pets || ctx.size === "float") {
        return "avatar";
    }
    return ctx.settings.toast ? "toast" : "none";
}

/** Pure: what Sprout says in place of a toast. A decision, and (in Float and folded) a finished turn, which opens its
 *  agent, and a permission prompt. An agent's question is not one: it reaches the pet from its own agent:ask event,
 *  which also retracts it once answered; a `wsh notify` from its own notify event. */
export function petEventOf(e: NotifyEvent, nowMs: number, size: WindowSize): PetEvent | null {
    if (e.kind === "attention" && e.target.kind === "attention") {
        return { id: `needs:${e.target.key}`, at: nowMs, kind: "ask", text: e.title };
    }
    if (e.kind === "reply" && e.target.kind === "agent") {
        return {
            id: `reply:${e.target.agentId}:${nowMs}`,
            at: nowMs,
            kind: "notify",
            text: `${e.title} finished`,
            detail: e.body || undefined,
            project: e.meta,
            sources: [{ ref: `agent:${e.target.agentId}`, title: e.title, sourceType: "" }],
        };
    }
    // a permission prompt: in Full the agent's row and the nav badge say it, in Float and folded only Sprout can
    if (e.kind === "request" && e.atPrompt && size !== "full" && e.target.kind === "agent") {
        return {
            id: `request:${e.target.agentId}:${nowMs}`,
            at: nowMs,
            kind: "ask",
            text: e.body,
            project: e.meta,
            sources: [{ ref: `agent:${e.target.agentId}`, title: e.title, sourceType: "" }],
        };
    }
    // another machine's agent: no agent:ask of it reaches the pet, and its page is not one a source opens
    if (e.target.kind === "peer" && (e.kind === "reply" || e.kind === "request")) {
        const asks = e.kind === "request";
        return {
            id: `${e.kind}:${viewId(e.target)}:${nowMs}`,
            at: nowMs,
            kind: asks ? "ask" : "notify",
            text: asks ? `${e.title}: ${e.body}` : `${e.title} finished`,
            project: e.meta,
        };
    }
    return null;
}

/** Pure: whether Sprout says an event: what routeNotify gave it, and folded anything not dropped, since the bubble is
 *  how a folded window speaks even when the OS speaks too. */
export function saysOnSprout(route: NotifyRoute, size: WindowSize): boolean {
    return route === "avatar" || (size === "sprout" && route !== "none");
}

/** Pure: whether a held "os-later" event still waits on you: its agent still asks (`peerAsks` for one on another machine),
 *  its decision is still listed. Anything else was said once and is not held. */
export function stillWaiting(
    e: NotifyEvent,
    agents: readonly Pick<AgentVM, "id" | "state">[],
    attention: readonly Pick<AttentionItem, "key">[],
    peerAsks: (machine: string, tab: string) => boolean = () => false
): boolean {
    if (e.kind === "request" && e.target.kind === "peer") {
        return peerAsks(e.target.machine, e.target.tab);
    }
    if (e.kind === "request" && e.target.kind === "agent") {
        const id = e.target.agentId;
        return agents.some((a) => a.id === id && a.state === "asking");
    }
    if (e.kind === "attention" && e.target.kind === "attention") {
        const key = e.target.key;
        return attention.some((i) => i.key === key);
    }
    return false;
}

export const COALESCE_MS = 2000;
const SUMMARY_AT = 3;

function plural(n: number, one: string, many: string): string {
    return `${n} ${n === 1 ? one : many}`;
}

/** Pure: a burst of three or more events becomes one summary that opens the Cockpit. */
export function coalesce(events: NotifyEvent[]): NotifyEvent[] {
    if (events.length < SUMMARY_AT) {
        return events;
    }
    const waiting = events.filter((e) => e.kind === "request" || e.kind === "attention").length;
    const replied = events.filter((e) => e.kind === "reply").length;
    const messages = events.length - waiting - replied;
    const parts = [
        waiting > 0 ? `${waiting} waiting on you` : "",
        replied > 0 ? `${replied} replied` : "",
        messages > 0 ? plural(messages, "message", "messages") : "",
    ].filter(Boolean);
    return [
        {
            kind: "summary",
            target: { kind: "cockpit" },
            label: waiting > 0 ? "Needs you" : replied > 0 ? "Finished" : "Messages",
            tone: waiting > 0 ? "asking" : replied > 0 ? "done" : "info",
            title: parts.join(" · "),
            body: "",
            loud: events.some((e) => e.loud),
        },
    ];
}

/** Pure: an OS toast has no eyebrow row, so the project and the kind lead its title ("[arcterm] Finished: <agent>").
 *  The line below is the agent's answer when NotifySync could read one (answerLine), else the event's body. */
export function osText(e: NotifyEvent, answer?: string): { title: string; body: string } {
    if (e.kind === "summary") {
        return { title: e.title, body: [e.body, e.meta].filter(Boolean).join(" · ") };
    }
    const project = e.meta ? `[${e.meta}] ` : "";
    return { title: `${project}${e.label}: ${e.title}`, body: answer || e.body };
}

const ANSWER_LINE_MAX = 80;

/** Pure: what an OS toast shows of an agent's last answer: the first sentence of its first line with text, markdown
 *  marks dropped, cut at a word past ANSWER_LINE_MAX characters, so the banner stays one line. */
export function answerLine(answer: string): string {
    for (const raw of answer.split("\n")) {
        if (raw.trim().startsWith("```")) {
            continue;
        }
        const line = raw
            .replace(/^\s*(?:#+\s+|>\s*)*/, "")
            .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")
            .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
            .replace(/\*\*|__|`/g, "")
            .trim();
        if (line === "") {
            continue;
        }
        // a sentence ends at . ! or ? followed by a space, so v0.15.4 and notifyevents.ts stay whole
        const sentence = line.match(/^.*?[.!?](?=\s)/)?.[0] ?? line;
        if (sentence.length <= ANSWER_LINE_MAX) {
            return sentence;
        }
        const cut = sentence.slice(0, ANSWER_LINE_MAX);
        const space = cut.lastIndexOf(" ");
        return (space > 0 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "") + "…";
    }
    return "";
}

const TOAST_ICON: Record<NotifyEvent["kind"], ToastEyebrow["icon"]> = {
    request: "ask",
    reply: "done",
    attention: "decision",
    notify: "message",
    summary: "summary",
};

// something blocked on you stays up long enough to be read; a finished turn is the default six seconds
export const ASKING_TOAST_TTL_MS = 15000;

/** Pure: the in-app toast for an event, short of its open action. */
export function toastOf(e: NotifyEvent): Omit<ToastNotification, "id" | "onOpen"> {
    return {
        title: e.title,
        message: e.body,
        level: "info",
        eyebrow: { label: e.label, tone: e.tone, icon: TOAST_ICON[e.kind], meta: e.meta, runtime: e.runtime },
        ttlMs: e.tone === "asking" ? ASKING_TOAST_TTL_MS : undefined,
    };
}
