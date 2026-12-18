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
import { homeDir, knownHomeDir, pathIsDir } from "./pathlinkroute";
import { resolvePath } from "./pathlinks";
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

// a last segment with an extension (`a.ts`, `notes.md`) is taken for a file without asking the disk
const HAS_EXT = /\.[A-Za-z0-9]{1,8}$/;

/** Whether the pill for `path` stands for a folder: one written with its closing separator (`@src/`), or one the disk
 *  says is a folder (`@D:\x\snapshots`, dropped or pasted without the separator), a relative path read under the first
 *  of the agent's folders. A name with an extension is a file, with no ask. */
export function useMentionIsDir(path: string): boolean {
    const roots = useContext(MentionRootsContext);
    const slashed = /[\\/]$/.test(path);
    const ask = !slashed && !HAS_EXT.test(path);
    const [found, setFound] = useState<{ path: string; dir: boolean } | null>(null);
    const root = roots[0];
    useEffect(() => {
        if (!ask) {
            return;
        }
        let live = true;
        homeDir().then((h) => {
            const abs = resolvePath(root ?? null, path, h);
            if (abs == null) {
                return;
            }
            return pathIsDir(abs).then((dir) => live && setFound({ path, dir }));
        });
        return () => {
            live = false;
        };
    }, [ask, path, root]);
    return slashed || (ask && found?.path === path && found.dir);
}
