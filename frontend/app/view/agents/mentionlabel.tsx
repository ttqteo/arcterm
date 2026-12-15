// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The folders a file pill counts as the agent's own (its working folder and its project's), for the pill's label
// (filementiontokens.ts mentionLabel): a file in them shows its name, one outside them its whole path. The transcript's
// pills get them from AgentPathLinks, the message box's from the box; with none given every absolute path is named whole.

import * as WOS from "@/app/store/wos";
import { atom, useAtomValue, type Atom } from "jotai";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AgentVM } from "./agentsviewmodel";
import { mentionLabel, type MentionLabel } from "./filementiontokens";
import { homeDir, knownHomeDir } from "./pathlinkroute";
import { projectsAtom } from "./projectsstore";

const MentionRootsContext = createContext<readonly string[]>([]);

const NO_BLOCK: Atom<Block | undefined> = atom(undefined as Block | undefined);

export function MentionRoots({ roots, children }: { roots: readonly (string | undefined)[]; children: ReactNode }) {
    const key = roots.filter((r) => r != null && r !== "").join("\n");
    const value = useMemo(() => (key === "" ? [] : key.split("\n")), [key]);
    return <MentionRootsContext.Provider value={value}>{children}</MentionRootsContext.Provider>;
}

/** An agent's own folders: its terminal's working folder, its own cwd, its project's folder. */
export function useAgentMentionRoots(agent: Pick<AgentVM, "blockId" | "cwd" | "project">): (string | undefined)[] {
    const block = useAtomValue(
        agent.blockId ? WOS.getWaveObjectAtom<Block>(WOS.makeORef("block", agent.blockId)) : NO_BLOCK
    );
    const projects = useAtomValue(projectsAtom);
    return [block?.meta?.["cmd:cwd"], agent.cwd, projects[agent.project ?? ""]?.path];
}

/** The label of the pill for `path`; a path in the home folder reads `~/…` once the home folder is known. */
export function useMentionLabel(path: string): MentionLabel {
    const roots = useContext(MentionRootsContext);
    const [home, setHome] = useState(knownHomeDir);
    useEffect(() => {
        if (home !== "") {
            return;
        }
        let live = true;
        homeDir().then((h) => live && h !== "" && setHome(h));
        return () => {
            live = false;
        };
    }, [home]);
    return mentionLabel(path, roots, home);
}
