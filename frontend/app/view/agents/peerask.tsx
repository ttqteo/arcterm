// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The question an agent on another machine is asking, on its page (peerpane.tsx), answered from here with the same card a
// local agent's has. The far side claims the ask by its id, so an answer to a question that was answered or replaced
// meanwhile is refused and says so.

import { useRef, useState } from "react";
import { buildAskAnswers, canSubmitAsk, toAskQuestions, toggleSelection, withAsk } from "./agentsviewmodel";
import { AnswerBar } from "./answerbar";
import { peerAgentName } from "./peerblock";
import { answerPeerAsk } from "./peerblockstore";

/** Mount it with the ask's id as its key: a new question starts with nothing picked. */
export function PeerAsk({ machine, agent, ask }: { machine: string; agent: AgentInfo; ask: AgentAskData }) {
    const questions = toAskQuestions(ask.questions);
    const [selections, setSelections] = useState<Record<number, Set<number>>>({});
    const [texts, setTexts] = useState<Record<number, string>>({});
    const [active, setActive] = useState(0);
    const [sent, setSent] = useState(false);
    const [err, setErr] = useState("");
    // a click on a lone question's option picks and sends in one go, before the pick is drawn
    const picked = useRef({ selections, texts });
    picked.current = { selections, texts };
    const vm = withAsk({ id: agent.tabid, name: peerAgentName(agent), task: "", state: "asking" }, ask, Date.now());
    const submit = async () => {
        const { selections: sel, texts: txt } = picked.current;
        if (sent || !canSubmitAsk(questions, sel, txt)) {
            return;
        }
        setSent(true);
        setErr("");
        try {
            await answerPeerAsk(
                machine,
                agent.tabid,
                ask.askid,
                buildAskAnswers(questions, sel, txt, ask.prose === true)
            );
        } catch (e) {
            setSent(false);
            setErr(String(e).replace(/^Error:\s*/, ""));
        }
    };
    return (
        <section
            data-peer-ask={ask.askid}
            aria-label={`${vm.name} asks`}
            className="rounded-[12px] border border-warning/40 bg-surface px-[14px] py-[12px]"
        >
            <AnswerBar
                agent={vm}
                selections={selections}
                texts={texts}
                sent={sent}
                activeQuestion={active}
                onSelectQuestion={setActive}
                onToggle={(qi, oi) => {
                    const next = toggleSelection(
                        picked.current.selections,
                        qi,
                        oi,
                        questions[qi]?.multiSelect === true
                    );
                    picked.current = { ...picked.current, selections: next };
                    setSelections(next);
                }}
                onText={(qi, value) => {
                    const next = { ...picked.current.texts, [qi]: value };
                    picked.current = { ...picked.current, texts: next };
                    setTexts(next);
                }}
                onSubmit={() => void submit()}
            />
            {err !== "" ? (
                <div role="alert" data-peer-ask-err className="mt-2 text-[12px] text-error">
                    {err}
                </div>
            ) : null}
        </section>
    );
}
