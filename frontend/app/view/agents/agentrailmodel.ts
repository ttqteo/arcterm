// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: what the Agent details rail says in its context row, its state line and action, its files summary and the
// worktree line under its branch. No React.

import { usageLevel, type AgentVM } from "./agentsviewmodel";
import type { ShownState } from "./bgactivity";

function tokensLabel(n: number): string {
    if (n >= 1_000_000) {
        return `${+(n / 1_000_000).toFixed(1)}M`;
    }
    return `${Math.round(n / 1000)}k`;
}

type Level = ReturnType<typeof usageLevel>;

// every turn re-reads the whole context from cache, so its size is the per-turn cost however much window is left:
// a 1M window at 18% is as costly as a 200k window at 91%. 150k and 200k are from 30 days of transcripts (2026-11-20):
// every session that reached 60M tokens in all kept an average context above 150k.
const CONTEXT_WARN_TOKENS = 150_000;
const CONTEXT_HOT_TOKENS = 200_000;
const LEVEL_RANK: Record<Level, number> = { ok: 0, warn: 1, hot: 2 };

function tokenLevel(tokens: number): Level {
    if (tokens >= CONTEXT_HOT_TOKENS) {
        return "hot";
    }
    return tokens >= CONTEXT_WARN_TOKENS ? "warn" : "ok";
}

// contextLevel colors the context gauge: the worse of how full the window is and how many tokens every turn
// re-reads. Fullness alone when the window size is unknown.
export function contextLevel(pct: number, max: number | undefined): Level {
    const byFullness = usageLevel(pct);
    if (!max) {
        return byFullness;
    }
    const byTokens = tokenLevel((pct / 100) * max);
    return LEVEL_RANK[byTokens] > LEVEL_RANK[byFullness] ? byTokens : byFullness;
}

// usageAfterCompaction is the usage every context meter reads. Claude Code's statusLine keeps the last turn's reading
// through a compaction until the next reply (a /compact of 455k left the ring at 45% of 1M), so while the agent's status
// carries the tokens the compaction left (`compacttokens`, which wavesrv holds until a reply or a tool call), the window
// holds those: the usage with its context percent set to them. The usage unchanged when there are none or the window's
// size is unknown.
export function usageAfterCompaction(
    usage: AgentUsage | undefined,
    compactTokens: number | undefined
): AgentUsage | undefined {
    if (usage == null || !compactTokens || compactTokens <= 0 || !usage.contextmax) {
        return usage;
    }
    return { ...usage, contextpct: Math.min(100, (compactTokens / usage.contextmax) * 100) };
}

// contextTokens labels how many tokens are in context. Undefined when the window size is unknown.
export function contextTokens(pct: number, max: number | undefined): string | undefined {
    return max ? tokensLabel((pct / 100) * max) : undefined;
}

// contextNote is the line under the context bar: a warning once the window is nearly full, what every turn re-reads
// once that is costly, else how much of the window is used. Empty when the window size is unknown.
export function contextNote(pct: number, max: number | undefined): string {
    if (usageLevel(pct) === "hot") {
        return "Near the limit.";
    }
    if (!max) {
        return "";
    }
    const tokens = (pct / 100) * max;
    if (tokenLevel(tokens) !== "ok") {
        return `${tokensLabel(tokens)} re-read every turn`;
    }
    return `${tokensLabel(tokens)} of ${tokensLabel(max)} tokens`;
}

// offersContextReset says when the rail offers Compact and Clear: they type a slash command into the terminal, which
// only Claude takes and which mid-turn would queue into the agent's input instead of running.
export function offersContextReset(o: {
    isClaude: boolean;
    state: AgentVM["state"];
    level: Level;
    live: boolean;
}): boolean {
    return o.isClaude && o.live && o.state === "idle" && o.level !== "ok";
}

// cacheRewriteTitle is the Session line's tooltip: an expired cache makes the next turn write the whole context again.
export function cacheRewriteTitle(pct: number | undefined, max: number | undefined): string | undefined {
    const tokens = pct != null ? contextTokens(pct, max) : undefined;
    return tokens ? `if the cache expires, the next turn rewrites ~${tokens}` : undefined;
}

export type RailAction = { kind: "resume" | "stop" };

// railAction is the session block's one control: Resume nudges an idle agent, Stop interrupts a turn. An idle agent
// whose background work still runs (`activity`, bgactivity.ts: a Monitor, a build) wakes on its own when that work
// reports, so it offers neither: Resume would only spend a turn re-reading the context, and there is no turn to stop.
// An agent with no live terminal has nothing to drive.
export function railAction(
    state: AgentVM["state"],
    activity: "working" | "waiting" | null,
    live: boolean
): RailAction | null {
    if (!live) {
        return null;
    }
    if (state !== "idle") {
        return { kind: "stop" };
    }
    return activity == null ? { kind: "resume" } : null;
}

// railStatusLine is the session block's state line: the session's shown state and how long it has held it, and how
// long the prompt cache has left (formatCacheCountdown's "—" is a cache nobody has read yet, which the line leaves out).
// An ended session has no cache to keep warm.
export function railStatusLine(o: { state: ShownState; age: string; ended: boolean; cache: string }): string {
    if (o.ended) {
        return `ended ${o.age} ago`;
    }
    const base = `${o.state} ${o.age}`;
    return o.cache === "—" ? base : `${base} · cache ${o.cache}`;
}

export function fileTotals(files: { adds: number; dels: number }[]): { count: string; adds: number; dels: number } {
    return {
        count: `${files.length} ${files.length === 1 ? "file" : "files"}`,
        adds: files.reduce((n, f) => n + f.adds, 0),
        dels: files.reduce((n, f) => n + f.dels, 0),
    };
}

// counted false: the line counts are not read (yet), where +0 −0 would claim an empty change
export function filesSummary(files: { adds: number; dels: number }[], counted = true): string {
    const { count, adds, dels } = fileTotals(files);
    if (!counted) {
        return count;
    }
    return `${count} · +${adds} −${dels}`;
}

const slashed = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
// windows paths compare case-insensitively
const samePath = (p: string) => slashed(p).toLowerCase();
const isUnder = (p: string, root: string) => samePath(p).startsWith(samePath(root) + "/");

// containingWorktree is the deepest worktree whose path is cwd or contains it: a linked worktree under the main
// checkout's directory wins over the main checkout. Undefined outside every listed worktree.
export function containingWorktree<W extends { path: string }>(cwd: string, worktrees: W[]): W | undefined {
    return worktrees
        .filter((wt) => samePath(cwd) === samePath(wt.path) || isUnder(cwd, wt.path))
        .sort((a, b) => b.path.length - a.path.length)[0];
}

// worktreeRelPath names a worktree by its path from the main checkout when it sits under it, else by its full path.
export function worktreeRelPath(wt: { path: string }, main: { path: string } | undefined): string {
    if (main == null || !isUnder(wt.path, main.path)) {
        return slashed(wt.path);
    }
    return slashed(wt.path).slice(slashed(main.path).length + 1);
}

// linkedWorktree names the linked worktree cwd is inside (worktreeRelPath). Undefined in the main checkout or
// outside every listed worktree.
export function linkedWorktree(cwd: string, worktrees: GitWorktree[]): string | undefined {
    const own = containingWorktree(cwd, worktrees);
    if (own == null || own.ismain) {
        return undefined;
    }
    return worktreeRelPath(
        own,
        worktrees.find((wt) => wt.ismain)
    );
}

const UUID_RE = /\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

// shortIds cuts each UUID in a name to its first 8 hex digits, as a short commit hash reads: an engine run's branch
// and worktree both carry its 36-character id, which crowds the rail's facts line out of a 296px column.
export function shortIds(s: string): string {
    return s.replace(UUID_RE, "$1");
}

// worktreeName is the rail's short name for a linked worktree: its last path segment, ids shortened. The folder icon
// says it is a worktree and the tooltip holds the full path.
export function worktreeName(rel: string): string {
    return shortIds(slashed(rel).split("/").pop() ?? rel);
}
