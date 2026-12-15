// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Whether the New agent dialog takes you to the agent it starts. One started with a task works in the background: you
// stay on the agent you were on, and a toast names the new one with an Open button. One started with no task opens,
// since it waits at its prompt for your first words, and so does any while no agent is in view, as there is nothing to stay
// on. Pure; launchfocus.test.ts covers it.

/** Pure: whether a New agent launch opens the new agent: one that starts with no task, or any while nothing is focused
 *  (`focusId`, the Agent surface's focusIdAtom). */
export function opensNewAgent(task: string, focusId: string | undefined): boolean {
    return task.trim() === "" || focusId == null;
}

/** Pure: the toast's words for an agent the New agent dialog started in the background. */
export function startedInBackgroundToast(name: string): { title: string; message: string } {
    const named = name.trim();
    return {
        title: named === "" ? "Started a new agent" : `Started “${named}”`,
        message: "It works in the background. Open it here or from its row.",
    };
}
