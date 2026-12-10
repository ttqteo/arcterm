// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// English study mode's toggle in the row under the composer, beside the model and the permission mode (board
// Toggle.dc.html): plain words `English: off`, or an accent pill `English only · all agents` with the level. The English
// hours add `· until 18:00` to the pill inside them, and `English: off for today` after a turn-off inside them (the words
// and the tip come from studytoggle.ts). A click flips it for every agent at once (wavesrv holds the one flag), and while
// it is off for today turns it on, in force from the next message. In a project left out (`English: off in <project>`)
// a click puts that project back in instead. ChatFooter draws the chip inside
// its own Fold, so this file does not import the footer back. It is not `studytoggle.tsx` because that name beside
// studytoggle.ts (the pure label logic) would shadow the .tsx in every extensionless import.
//
// The study agent (studyagent.ts) is always in English mode: its block carries ARC_STUDY_AGENT=1 in its cmd:env, which this
// file reads (the block's meta atom, by the agent's blockId). Its chip is the fixed pill `English · tutor`, drawn with no
// click, since the switch does not decide for it, and its composer asks for English whatever the toggle says.
//
// The Chat that shows it is on the always-mounted Agent surface, so it is the one that keeps the study feed running; the
// composer's placeholder reads the same atom through useEnglishOnly.

import * as WOS from "@/app/store/wos";
import { cn, fireAndForget } from "@/util/util";
import { atom, useAtomValue, type Atom } from "jotai";
import { useEffect } from "react";
import { setEnglishOnly, setStudyProjectOn, startStudyFeed, studyStateAtom } from "./studystore";
import {
    englishOnlyFor,
    isStudyAgentEnv,
    offProjectFor,
    studyAppliesTo,
    studyToggleView,
    type StudyAgentFacts,
    type StudyToggleView,
} from "./studytoggle";

const NO_BLOCK: Atom<Block | undefined> = atom(undefined as Block | undefined);

// whether the agent's block was launched as the study agent: the mark is in its cmd:env, set at launch
function useStudyMark(agent: StudyAgentFacts): boolean {
    const block = useAtomValue(
        agent.blockId ? WOS.getWaveObjectAtom<Block>(WOS.makeORef("block", agent.blockId)) : NO_BLOCK
    );
    return isStudyAgentEnv(block?.meta?.["cmd:env"]);
}

// the state wavesrv holds, kept current for as long as an agent the mode reaches is shown
function useStudyState(agent: StudyAgentFacts): StudyState | null {
    const applies = studyAppliesTo(agent);
    useEffect(() => (applies ? startStudyFeed() : undefined), [applies]);
    return useAtomValue(studyStateAtom);
}

/** What the toggle draws for this agent: the fixed English · tutor pill for the study agent; null for an agent the mode does
 *  not reach, and until the state is read. */
export function useStudyToggleView(agent: StudyAgentFacts): StudyToggleView | null {
    const study = useStudyMark(agent);
    const state = useStudyState(agent);
    return studyAppliesTo(agent) ? studyToggleView(state, { study }, offProjectFor(agent, state?.offprojects)) : null;
}

/** Whether the composer asks for English: this agent is one the mode reaches, and it is the study agent, or the toggle is
 *  on and its project is not left out. */
export function useEnglishOnly(agent: StudyAgentFacts): boolean {
    const study = useStudyMark(agent);
    const state = useStudyState(agent);
    return englishOnlyFor({ ...agent, study }, state);
}

// plain text while off, as the model and mode chips are; the pill's accent tint is the only color in the row
const OFF = "rounded-[6px] px-1 text-muted hover:bg-surface-hover";
const ON = "rounded-full bg-accentbg px-[9px] text-accent";

export function StudyToggleChip({ view }: { view: StudyToggleView }) {
    if (view.fixed) {
        // always on: a label with the pill's look and no click, so it is no button and takes no focus
        return (
            <span
                data-chat-study="on"
                data-chat-study-fixed
                title={view.title}
                className={cn(
                    "flex h-[22px] flex-none cursor-default items-center gap-1.5 whitespace-nowrap text-[12.5px]",
                    ON
                )}
            >
                <span data-chat-study-text>{view.text}</span>
                {view.level != null ? (
                    <span data-chat-study-level className="text-muted">
                        {view.level}
                    </span>
                ) : null}
            </span>
        );
    }
    return (
        <button
            type="button"
            data-chat-study={view.on ? "on" : "off"}
            aria-pressed={view.on}
            title={view.title}
            onClick={() =>
                fireAndForget(() => (view.project != null ? setStudyProjectOn(view.project) : setEnglishOnly(!view.on)))
            }
            className={cn(
                "flex h-[22px] flex-none cursor-pointer items-center gap-1.5 whitespace-nowrap text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                view.on ? ON : OFF
            )}
        >
            <span data-chat-study-text>{view.text}</span>
            {view.level != null ? (
                <span data-chat-study-level className="text-muted">
                    {view.level}
                </span>
            ) : null}
        </button>
    );
}
