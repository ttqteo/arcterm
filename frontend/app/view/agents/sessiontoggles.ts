// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Skills and MCP servers parts of the Agent rail's session breakdown (sessiontogglespart.tsx): a Claude agent's own
// skills and MCP servers, each with a switch, so one turns on or off without flipping to /skills or /mcp in the TUI.
// They read the snapshot the arc mod publishes when asked (RequestClaudeSessionCommand, `wsh claudesession set`;
// claude/arc-mod/hooks/session-core.ts does the joins), so this only parses it and works out what each row shows. A
// skill switch writes skillOverrides (SetClaudeSkillOverrideCommand); an MCP switch asks the mod to run /mcp
// enable|disable (SetClaudeMcpServerCommand). The Context part above them (ctxbreakdown.ts) is what a fresh session
// in the folder loads, read from /context; these are the agent's own session's state.

// how long a taken request, or a toggle, waits on the mod's snapshot before the rail says it did not answer. the mod
// holds an MCP refusal as long (REFUSAL_HOLD_MS in session-core.ts)
export const SESSION_ANSWER_MS = 15000;

export type SkillState = "on" | "off" | "user-invocable-only";

// the settings sources in Claude's merge order, highest first
export type SkillScope = "policy" | "flag" | "local" | "project" | "user";

export type SessionSkill = {
    name: string;
    description: string;
    source: string;
    plugin?: string;
    state: SkillState;
    tokens?: number;
    // the highest-precedence source whose skillOverrides names the skill
    scope?: SkillScope;
};

export type SessionMcpServer = {
    name: string;
    connected: boolean;
    reason?: string;
    message?: string;
    // the name /mcp enable|disable takes, and the row's name when set. a claude.ai connector's row is named by its
    // toggle name when the mod can rebuild it from the tool spelling, else it keeps the tool spelling and has none
    toggleName?: string;
    tools: { name: string; tokens: number; loaded: boolean }[];
};

export type SessionSnapshot = {
    cwd: string;
    skills: SessionSkill[];
    mcp: SessionMcpServer[];
    errors?: Record<string, string>;
    // keyed by toggleName, with when the mod noted it. the mod repeats a refusal in each snapshot until that server
    // is toggled again or SESSION_ANSWER_MS passes
    mcpRefused?: Record<string, { reason: string; at: number }>;
};

function isObject(v: unknown): v is Record<string, unknown> {
    return v != null && typeof v === "object" && !Array.isArray(v);
}

// a part the mod failed to gather falls back to its empty value, so each part draws what arrived
export function parseSessionSnapshot(text: string): SessionSnapshot | null {
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch {
        return null;
    }
    if (!isObject(raw)) {
        return null;
    }
    return {
        cwd: typeof raw.cwd === "string" ? raw.cwd : "",
        skills: Array.isArray(raw.skills) ? (raw.skills as SessionSkill[]) : [],
        mcp: Array.isArray(raw.mcp) ? (raw.mcp as SessionMcpServer[]) : [],
        ...(isObject(raw.errors) && { errors: raw.errors as Record<string, string> }),
        ...(isObject(raw.mcpRefused) && { mcpRefused: raw.mcpRefused as SessionSnapshot["mcpRefused"] }),
    };
}

export type SessionView = "waiting" | "unanswered" | "ready";

// requestedAt and snapshotTs are both unix ms on this machine's clock (wavesrv stamps the snapshot when it is set)
export function sessionView(requestedAt: number, taken: boolean, snapshotTs: number, now: number): SessionView {
    if (!taken) {
        return "unanswered";
    }
    if (snapshotTs >= requestedAt) {
        return "ready";
    }
    return now < requestedAt + SESSION_ANSWER_MS ? "waiting" : "unanswered";
}

export const NO_STREAM_REASON = "The session's arcterm mod is not listening, so no change could be confirmed.";
export const NO_TOGGLE_NAME_REASON = "The session did not report the name /mcp takes for this server.";
export const SCOPE_LOCKED_REASON: Record<"policy" | "flag", string> = {
    policy: "Set by managed policy settings, which override any change here.",
    flag: "Set by the session's --settings flag, which overrides any change here.",
};
export const NOT_SHOWN_NOTE = "The session has not shown this change.";

export function skillOn(s: SessionSkill): boolean {
    return s.state === "on";
}

// "disabled" is what the session reports for a server /mcp disable turned off; any other reason is a failed connect
export function mcpOn(s: SessionMcpServer): boolean {
    return s.reason !== "disabled";
}

// taken: whether the last snapshot request reached the mod; null while none has answered
export function skillSwitchBlock(taken: boolean | null, s: SessionSkill): string | null {
    if (taken === false) {
        return NO_STREAM_REASON;
    }
    return s.scope === "policy" || s.scope === "flag" ? SCOPE_LOCKED_REASON[s.scope] : null;
}

export function mcpSwitchBlock(taken: boolean | null, s: SessionMcpServer): string | null {
    if (taken === false) {
        return NO_STREAM_REASON;
    }
    return s.toggleName ? null : NO_TOGGLE_NAME_REASON;
}

// a skill the user settings turned off is turned back on there; anything else is turned off there
export function everyProjectAsk(s: SessionSkill): { on: boolean; title: string } {
    const on = s.scope === "user" && s.state === "off";
    return { on, title: on ? "Turn back on in every project" : "Turn off in every project" };
}

// a part heading's figure: how many of the part's rows are on
export function onCount<T>(rows: readonly T[], isOn: (row: T) => boolean): string {
    return rows.length === 0 ? "none" : `${rows.filter(isOn).length} of ${rows.length} on`;
}

// a skill row is keyed by its name, an MCP row by its toggleName
export type TogglePart = "skills" | "mcp";
export type ToggleAsk = { part: TogglePart; name: string; on: boolean; at: number };
export type ToggleAnswer =
    | { kind: "pending" }
    | { kind: "settled" }
    | { kind: "refused"; reason: string }
    | { kind: "timedout" };

function shownOn(ask: ToggleAsk, snapshot: SessionSnapshot): boolean | null {
    if (ask.part === "mcp") {
        const server = snapshot.mcp.find((s) => s.toggleName === ask.name);
        return server ? mcpOn(server) : null;
    }
    const skill = snapshot.skills.find((s) => s.name === ask.name);
    return skill ? skillOn(skill) : null;
}

// only a snapshot stamped at or after the toggle answers it: an earlier one can predate the session seeing the write.
// a refusal noted before the toggle is a previous one, which a snapshot gathered before the re-toggle reached the mod
// can still carry
export function toggleAnswer(
    ask: ToggleAsk,
    snapshotTs: number,
    snapshot: SessionSnapshot | null,
    now: number
): ToggleAnswer {
    if (snapshot != null && snapshotTs >= ask.at) {
        const refused = ask.part === "mcp" ? snapshot.mcpRefused?.[ask.name] : undefined;
        if (refused != null && refused.at >= ask.at) {
            return { kind: "refused", reason: refused.reason };
        }
        if (shownOn(ask, snapshot) === ask.on) {
            return { kind: "settled" };
        }
    }
    return now < ask.at + SESSION_ANSWER_MS ? { kind: "pending" } : { kind: "timedout" };
}

// what a toggled row shows beside the session's state: waiting on it, why it did not land, or that it never showed
export type RowChange =
    | { phase: "pending"; ask: ToggleAsk }
    | { phase: "failed"; text: string }
    | { phase: "timedout" };

export const changeKey = (part: TogglePart, name: string) => `${part}:${name}`;

// a refusal is held only until its server is toggled again or SESSION_ANSWER_MS passes, so an answered change is
// stored as the row's note rather than re-derived. the same object comes back when nothing was answered
export function settleChanges(
    changes: Record<string, RowChange>,
    snapshotTs: number,
    snapshot: SessionSnapshot | null,
    now: number
): Record<string, RowChange> {
    let next = changes;
    for (const [key, change] of Object.entries(changes)) {
        const answer = change.phase === "pending" ? toggleAnswer(change.ask, snapshotTs, snapshot, now) : null;
        if (answer == null || answer.kind === "pending") {
            continue;
        }
        next = next === changes ? { ...changes } : next;
        if (answer.kind === "settled") {
            delete next[key];
        } else {
            next[key] = answer.kind === "refused" ? { phase: "failed", text: answer.reason } : { phase: "timedout" };
        }
    }
    return next;
}

export function isPending(changes: Record<string, RowChange>): boolean {
    return Object.values(changes).some((c) => c.phase === "pending");
}

// the snapshot parts each rail part draws from, as the mod names them in errors
const PART_SOURCES: Record<TogglePart, string[]> = {
    mcp: ["usage", "mcp"],
    skills: ["usage", "command.list", "settings.read"],
};

export function partErrors(errors: Record<string, string> | undefined, part: TogglePart): string[] {
    return PART_SOURCES[part].flatMap((src) => (errors?.[src] ? [errors[src]] : []));
}
