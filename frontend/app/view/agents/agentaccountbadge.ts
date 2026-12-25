// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: the Claude account word an agent shows beside its model, in the chat footer. Every
// claude agent names its account, also while all of them run on one: the /login (Default) account and the active
// account can differ, and the word is how the person sees which one an agent took.

import { agentAccountId } from "./chatlimitstrip";
import { CLAUDE_ACCOUNT_META, defaultAccountName } from "./claudeaccount";
import type { ClaudeIdentity } from "./ratelimitstore";

export interface AccountBadge {
    text: string; // the account as named: its label, or the /login account's name or full email; a long one truncates where drawn
    title: string; // the tooltip: the account in full
}

// what a badge needs of an agent (AgentVM's fields)
export interface AccountBadgeAgent {
    id: string;
    agent?: string;
    usage?: { account?: string } | null;
    accountPick?: string; // the block's agent:claudeaccount, the account its launch picked
    loginEmail?: string;
}

// The badge of each claude agent, by agent id; an agent of another harness has none. `projectAccount` is the account an
// agent's project is tied to (its claudeaccount): an agent that has not reported yet, or sleeps, runs on that one before
// the active one, as wavesrv starts it.
export function agentAccountBadges<T extends AccountBadgeAgent>(
    agents: T[],
    identity: ClaudeIdentity,
    activeId: string,
    projectAccount: (agent: T) => string | undefined = () => undefined
): Record<string, AccountBadge> {
    const out: Record<string, AccountBadge> = {};
    for (const a of agents) {
        if (a.agent !== "claude") {
            continue;
        }
        const meta = a.accountPick ? { [CLAUDE_ACCOUNT_META]: a.accountPick } : undefined;
        const accountId = agentAccountId(a.usage, meta, activeId, {
            account: projectAccount(a),
            accounts: identity.accounts,
        });
        const label =
            accountId === ""
                ? defaultAccountName(identity, a.loginEmail)
                : (identity.accounts.find((x) => x.id === accountId)?.label ?? accountId);
        const email = accountId === "" ? a.loginEmail || identity.loginEmail : "";
        const named = email !== "" && email !== label;
        out[a.id] = { text: label, title: `Claude account: ${label}${named ? ` (${email})` : ""}` };
    }
    return out;
}
