// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The Claude account word of each open agent (agentaccountbadge.ts), read by the chat footer. It
// reads the roster the sidebar draws (devRosterAtom: the live one, or a dev fixture standing in for it).

import { atom, useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import { useMemo } from "react";
import { agentAccountBadges, type AccountBadge } from "./agentaccountbadge";
import { devRosterAtom } from "./devmock";
import { projectsAtom } from "./projectsstore";
import { activeClaudeAccountAtom, claudeIdentityAtom } from "./ratelimitstore";
import { agentProject } from "./runlineage";
import { lineageAtomFor } from "./runlineagestore";

// a run's worker sits in an engine tree: its project is its lead's (agentProject), as Chat's usage strip reads it
const lineageAtom = lineageAtomFor(devRosterAtom);

export const agentAccountBadgesAtom = atom((get) => {
    const agents = get(devRosterAtom);
    const lineage = get(lineageAtom);
    const projects = get(projectsAtom);
    return agentAccountBadges(
        agents,
        get(claudeIdentityAtom),
        get(activeClaudeAccountAtom),
        (a) => projects[agentProject(lineage, agents, a)]?.claudeaccount
    );
});

function sameBadge(a: AccountBadge | undefined, b: AccountBadge | undefined): boolean {
    return a?.text === b?.text && a?.title === b?.title;
}

// One agent's badge, or undefined while there is nothing to tell apart; a change to another agent's badge does not
// redraw this one.
export function useAccountBadge(agentId: string): AccountBadge | undefined {
    const a = useMemo(() => selectAtom(agentAccountBadgesAtom, (all) => all[agentId], sameBadge), [agentId]);
    return useAtomValue(a);
}
