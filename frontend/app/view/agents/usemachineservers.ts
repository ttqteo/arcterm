// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Servers view, built once for whoever reads it: the popover lists its groups, the warning chip counts the servers
// nothing holds. Both read the same six atoms and hand them to buildMachineServers.

import { useAtomValue } from "jotai";
import { useEffect, useMemo } from "react";
import type { AgentsViewModel } from "./agents";
import { projectOf } from "./agentsviewmodel";
import { buildMachineServers, withProjectRoots, type MachineView } from "./machineservers";
import { machineServersReadingAtom } from "./machineserversstore";
import { projectsAtom } from "./projectsstore";
import { ensureServicesFeed, servicesAtom } from "./servicesstore";
import { backgroundTasksByIdAtom } from "./subagentsstore";

/** What buildMachineServers makes of the last reading; null while there is none (no reading yet, or only a failed first
 * one). After a failed poll it builds from the rows of the poll before. */
export function useMachineServersView(model: AgentsViewModel): MachineView | null {
    const reading = useAtomValue(machineServersReadingAtom);
    const agents = useAtomValue(model.agentsAtom);
    const terminals = useAtomValue(model.terminalsAtom);
    const bgTasks = useAtomValue(backgroundTasksByIdAtom);
    const services = useAtomValue(servicesAtom);
    const projects = useAtomValue(projectsAtom);
    useEffect(() => ensureServicesFeed(), []);
    return useMemo(
        () =>
            reading.servers == null
                ? null
                : buildMachineServers(
                      reading.servers,
                      withProjectRoots([...agents, ...terminals], projectOf, projects),
                      bgTasks,
                      (services ?? []).map((s) => ({ id: s.id, name: s.name, tabid: s.tabid }))
                  ),
        [reading.servers, agents, terminals, bgTasks, services, projects]
    );
}
