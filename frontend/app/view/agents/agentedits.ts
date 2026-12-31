// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Agent's edits: the files one agent changed itself, rebuilt by the backend (GitAgentEditsCommand) from its
// transcript. Only Claude Code writes the file-history backups that rebuild needs, so only a claude agent has
// the range; the AgentVM's `agent` field is its runtime, absent meaning claude.
export function editsApply(runtime: string | undefined): boolean {
    return (runtime || "claude") === "claude";
}

export type EditFlag = "approximate" | "outside";

// What a claude agent's shell calls may have changed. A file written by a Bash or PowerShell command (a script, sed, a
// heredoc) leaves no edit in the transcript, so the agent's own list misses it, and an agent that only works that way
// lists nothing at all.
export interface ShellEdits {
    calls: number;
    // the files changed in the checkout since the session started, whoever changed them; read only for an agent with no
    // edit of its own
    sinceStart?: number;
}

// undefined: nothing to say. No shell call was made, or the checkout has no change one could have left
export function shellEditsOf(calls: number, sinceStart?: number): ShellEdits | undefined {
    if (calls <= 0 || sinceStart === 0) {
        return undefined;
    }
    return sinceStart == null ? { calls } : { calls, sinceStart };
}

export function shellCallsMayHaveChanged(calls: number): string {
    return `${calls} shell ${calls === 1 ? "call" : "calls"} may have changed files`;
}

export function shellEditsNote(s: ShellEdits): string {
    const may = shellCallsMayHaveChanged(s.calls);
    return s.sinceStart == null ? `${may} not shown` : `${may}. arcterm can't tell which are this agent's.`;
}

export function sinceStartLabel(files: number): string {
    return `${files} ${files === 1 ? "file" : "files"} changed since session start`;
}
