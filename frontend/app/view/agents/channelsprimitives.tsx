// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Shared pieces for the run views: the live-ask answer row, and the jump to an agent's own surface.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { useEffect, useMemo } from "react";
import { showTerminal } from "./agentcenter";
import { landOn } from "../jarvis/returnsurface";
import type { AgentsViewModel } from "./agents";
import { askSentKey, type AgentVM } from "./agentsviewmodel";
import { AnswerBar } from "./answerbar";
import { writesVietnamese } from "./chatsuggest";
import { fillFromPick, firstFill, pickForAsk, pickNotes } from "./pairaskpick";
import { usePairs } from "./pairstore";

export function jumpToAgent(model: AgentsViewModel, id: string) {
    globalStore.set(model.focusIdAtom, id);
    landOn(model.surfaceAtom, "agent");
    showTerminal();
}

// An asking worker's answer row, reusing the cockpit's AnswerBar + model answer state.
// `alert` tints the card amber: a held command's card sits on the terminal's dark fill, where the grey lane card
// did not stand out.
export function AskRow({ model, agent, alert }: { model: AgentsViewModel; agent: AgentVM; alert?: boolean }) {
    const answerSel = useAtomValue(model.answerSelAtom);
    const answerText = useAtomValue(model.answerTextAtom);
    const sentIds = useAtomValue(model.sentIdsAtom);
    // the shown question of a multi-question ask: the same per-agent tab the keys and the lead card read
    const answerTab = useAtomValue(model.answerTabAtom);
    const dismiss = agent.ask?.oref
        ? () => fireAndForget(() => RpcApi.AgentAskClearCommand(TabRpcClient, agent.ask!.oref!))
        : undefined;
    const notes = useJudgePick(model, agent);
    return (
        <div
            className={
                alert
                    ? "rounded-[9px] border border-asking/45 bg-askingbg p-3"
                    : "rounded-[9px] border border-edge-mid bg-lane p-3"
            }
        >
            <AnswerBar
                model={model}
                agent={agent}
                selections={answerSel[agent.id] ?? {}}
                texts={answerText[agent.id] ?? {}}
                sent={sentIds.has(askSentKey(agent) ?? "")}
                numbered
                activeQuestion={answerTab[agent.id] ?? 0}
                onSelectQuestion={(qi) => globalStore.set(model.answerTabAtom, (prev) => ({ ...prev, [agent.id]: qi }))}
                onToggle={(qi, oi) => model.toggleAnswer(agent.id, qi, oi)}
                onText={(qi, value) => model.setAnswerText(agent.id, qi, value)}
                onSubmit={() => model.submitAnswer(agent.id)}
                onDismiss={dismiss}
                notes={notes}
            />
        </div>
    );
}

/** A pair judge's answer to the agent's open card: it is pre-filled once into the card's answers (a question the person
 *  answered keeps theirs), and the line under each question says what the judge chose and why. The person submits. */
function useJudgePick(model: AgentsViewModel, agent: AgentVM): Record<number, string> | undefined {
    const pairs = usePairs();
    const pick = pickForAsk(pairs, agent.id, agent.ask?.askId);
    const questions = agent.ask?.questions;
    useEffect(() => {
        if (pick == null || questions == null || !firstFill(agent.id, pick)) {
            return;
        }
        const fill = fillFromPick(
            pick,
            questions,
            globalStore.get(model.answerSelAtom)[agent.id] ?? {},
            globalStore.get(model.answerTextAtom)[agent.id] ?? {}
        );
        if (fill != null) {
            globalStore.set(model.answerSelAtom, (prev) => ({ ...prev, [agent.id]: fill.sel }));
            globalStore.set(model.answerTextAtom, (prev) => ({ ...prev, [agent.id]: fill.texts }));
        }
    }, [pick, questions, agent.id, model]);
    return useMemo(() => {
        if (pick == null) {
            return undefined;
        }
        return pickNotes(pick, writesVietnamese((questions ?? []).map((q) => q.question ?? "")));
    }, [pick, questions]);
}
