// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// How a run token in Chat (`run:deadbeef`, or a bare id in an agent's code span) finds its run without reading the
// project's whole run list (docs/superpowers/specs/2026-12-09-large-launch-answers-design.md, decision 5). A token of 8
// characters or more is looked up by its id with `getrun`, once per session: the run's own row, not the 5 MB list of
// every run the project's channels hold that an unresolved hex token (a commit's hash) used to load. A run whose channel
// is bound to the chat's project joins a per-project list that the badge resolves against beside the project's list
// (projectRunsAtom); the rest, and a miss, are remembered so the same token is not asked again. A token under 8
// characters is a prefix only the list can match (`getrun` takes 8 or more), so it reads the list as before. The pure
// half decides and shapes; the store half asks.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type PrimitiveAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { normProjectPath } from "./channelderive";
import { RUN_GOAL_MAX } from "./channelruns";

/** the shortest id `getrun` looks a run up by (wstore.FindRun matches a prefix of 8 or more) */
export const RUN_LOOKUP_MIN = 8;

/** The run a badge needs from a lookup: its id and the start of its goal, which names it. */
export interface LookedUpRun {
    oid: string;
    goal: string;
}

/** Pure: how an unresolved run token is looked for. A token of 8 or more characters is looked up by its id and never
 *  reads the project's list ("lookup"); a shorter one reads the list while it is unread ("list") and has nothing more
 *  to ask once it is read (null). */
export function runTokenRead(id: string, { listUnread }: { listUnread: boolean }): "lookup" | "list" | null {
    if (id.length >= RUN_LOOKUP_MIN) {
        return "lookup";
    }
    return listUnread ? "list" : null;
}

const projectKey = (path: string) => normProjectPath(path).toLowerCase();

/** Pure: whether two paths are one project: separators, a trailing slash and case aside (projecthistorystore.ts's rule). */
export function sameProject(a: string, b: string): boolean {
    return a !== "" && b !== "" && projectKey(a) === projectKey(b);
}

// the first `max` characters of s, never cutting inside one
function head(s: string, max: number): string {
    const chars = Array.from(s);
    return chars.length <= max ? s : chars.slice(0, max).join("");
}

/** Pure: the run a `getrun` answer names, as the badge holds it, when its channel is bound to `project`; else null (no
 *  run, a run with no channel, or another project's). The goal is cut as the run lists cut it: a badge names a run by its
 *  first line, and a plan a run started from can be 240 KB. */
export function lookedUpRun(
    answer: { run?: Pick<Run, "oid" | "goal">; channel?: Pick<Channel, "projectpath"> } | null | undefined,
    project: string
): LookedUpRun | null {
    const run = answer?.run;
    const path = answer?.channel?.projectpath;
    if (run == null || !path || !sameProject(path, project)) {
        return null;
    }
    return { oid: run.oid, goal: head(run.goal ?? "", RUN_GOAL_MAX) };
}

/** Pure: the runs a badge resolves against: the project's list, then the looked-up runs it does not hold. A run in both
 *  counts once (resolveRef reads two copies of one id as two runs). The list itself when nothing was looked up. */
export function badgeRuns<T extends { oid: string }>(listed: readonly T[] | null, looked: readonly T[]): readonly T[] {
    if (listed == null) {
        return looked;
    }
    if (looked.length === 0) {
        return listed;
    }
    const held = new Set(listed.map((r) => r.oid));
    const extra = looked.filter((r) => !held.has(r.oid));
    return extra.length === 0 ? listed : [...listed, ...extra];
}

const lookedUpFamily = atomFamily((_key: string) => atom<LookedUpRun[]>([]) as PrimitiveAtom<LookedUpRun[]>);

/** The runs looked up for a project's Chats by their ids, in the project's own spelling-independent key. */
export const lookedUpRunsAtom = (project: string): PrimitiveAtom<LookedUpRun[]> => lookedUpFamily(projectKey(project));

// every token asked, per project: a miss, another project's run and a failed read stand as answered for the session
const asked = new Map<string, Promise<void>>();

/** Looks `id` up with `getrun` once per project and token; a run of the project joins `lookedUpRunsAtom(project)`. A
 *  token under 8 characters asks nothing. Resolves once the answer is in (or at once when it was asked before). */
export function lookUpRun(project: string, id: string): Promise<void> {
    if (project === "" || id.length < RUN_LOOKUP_MIN) {
        return Promise.resolve();
    }
    const key = `${projectKey(project)}\n${id.toLowerCase()}`;
    const held = asked.get(key);
    if (held != null) {
        return held;
    }
    const ask = RpcApi.GetRunCommand(TabRpcClient, { runid: id }).then(
        (answer) => {
            const run = lookedUpRun(answer, project);
            if (run != null) {
                globalStore.set(lookedUpRunsAtom(project), (prev) =>
                    prev.some((r) => r.oid === run.oid) ? prev : [...prev, run]
                );
            }
        },
        // an ambiguous prefix or a failed read: nothing to name, and asking again would answer the same
        () => {}
    );
    asked.set(key, ask);
    return ask;
}

/** lookUpRun for a render's effect: asks, and never throws. */
export function lookUpRunOnce(project: string, id: string): void {
    void lookUpRun(project, id);
}
