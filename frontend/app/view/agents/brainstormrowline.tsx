// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A brainstorm's sidebar row answering its approve, as a permission prompt's row answers Allow and Deny
// (permissionrow.tsx): once the builder check is reviewed and Approve is on, a third line under the row holds Approve
// and Keep talking (Hand off and Keep talking for a kickoff), with no need to open the agent. The buttons do what the
// Chat card's and the Brainstorm tab's do (brainstormsend.ts); when the row offers them is brainstormmodel.ts's
// rowApproveAction.

import type { AgentsViewModel } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import { queuedForBrainstorm, rowApproveAction, type BrainstormFile } from "./brainstormmodel";
import { approveAndOpenRun, handOffKickoff, sendBrainstorm } from "./brainstormsend";
import type { BrainstormState } from "./brainstormstore";
import { useAction } from "./brainstormui";
import { ALLOW_BTN, DENY_BTN, RowButtonLine, rowButtonClick } from "./permissionrow";
import { useBrainstormQueue } from "./runqueuestore";

/** The third line of a brainstorm's row: Approve (or Hand off) and Keep talking while the row offers them, with the
 *  error of a press that failed at the right, nothing otherwise (an error goes with its buttons). `f` is the file as the row shows it (shownBrainstormFile);
 *  `waiting` is its agent asking with the file waiting on the user, as the row's tree line reads it. */
export function BrainstormRowLine({
    model,
    agent,
    state,
    f,
    waiting,
}: {
    model: AgentsViewModel;
    agent: AgentVM;
    state: BrainstormState;
    f: BrainstormFile;
    waiting: boolean;
}) {
    const act = useAction();
    const queue = useBrainstormQueue(state.path);
    const queued =
        queue != null
            ? queuedForBrainstorm(queue.entries, queue.started, queue.path, state.starting, queue.afterRuns)
            : null;
    const action = rowApproveAction(f, waiting, state.starting, queued);
    const errorLine =
        act.error != null ? (
            <span
                data-agent-brainstorm-error
                role="alert"
                title={act.error}
                className="min-w-0 truncate text-[10.5px] text-error"
            >
                {act.error}
            </span>
        ) : null;
    const body =
        action != null ? (
            <>
                <button
                    type="button"
                    data-agent-brainstorm-approve
                    disabled={act.busy}
                    title={
                        action === "handoff"
                            ? "Hand the initiative to its conductor"
                            : "Approve the design and open the run launcher"
                    }
                    className={ALLOW_BTN}
                    onClick={rowButtonClick(
                        () =>
                            void act.run(() =>
                                action === "handoff"
                                    ? handOffKickoff(agent, state)
                                    : approveAndOpenRun(model, agent, state)
                            )
                    )}
                >
                    {action === "handoff" ? "Hand off" : "Approve"}
                </button>
                <button
                    type="button"
                    data-agent-brainstorm-keep-talking
                    disabled={act.busy}
                    title="Tell the agent you want to talk the design over more"
                    className={DENY_BTN}
                    onClick={rowButtonClick(() => void act.run(() => sendBrainstorm(agent, { kind: "keep-talking" })))}
                >
                    Keep talking
                </button>
                <span className="min-w-0 flex-1" />
                {errorLine}
            </>
        ) : null;
    return (
        <RowButtonLine lineKey="brainstorm" attrs={{ "data-agent-brainstorm-line": agent.id }}>
            {body}
        </RowButtonLine>
    );
}
