// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// English study mode's toggle in the row under the composer, beside the model and the permission mode: one word, `ENG`,
// an accent pill while English only is on and an inactive outlined badge while it is off (2026-12-17; it once drew the
// state in words, `English: off for today`, `English · until 18:00`, with the level beside the pill). The state's words
// still ride along for screen readers ([data-chat-study-text], [data-chat-study-level], both sr-only), and the tip names
// them with the level (studytoggle.ts studyChipTitle). A click flips it for every agent at once (wavesrv holds the one flag), and while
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
    ENGLISH_BADGE_TEXT,
    englishOnlyFor,
    isStudyAgentEnv,
    offProjectFor,
    studyAppliesTo,
    studyChipTitle,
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

// one size on and off, so a flip never moves the row: the border is there in both, clear while on
const BADGE =
    "flex h-[18px] flex-none items-center whitespace-nowrap rounded-[5px] border px-[5px] text-[10.5px] font-semibold tracking-[0.06em]";
// off: inactive, an outline in the row's muted ink; on: the accent tint, the only color in the row
const OFF = "border-edge-mid text-muted hover:bg-surface-hover hover:text-secondary";
const ON = "border-transparent bg-accentbg text-accent";

// what the badge holds: the word it draws, and the state's words and level for a screen reader
function BadgeWords({ view }: { view: StudyToggleView }) {
    return (
        <>
            <span aria-hidden data-chat-study-badge>
                {ENGLISH_BADGE_TEXT}
            </span>
            <span data-chat-study-text className="sr-only">
                {view.text}
            </span>
            {view.level != null ? (
                <span data-chat-study-level className="sr-only">
                    {view.level}
                </span>
            ) : null}
        </>
    );
}

export function StudyToggleChip({ view }: { view: StudyToggleView }) {
    if (view.fixed) {
        // always on: a label with the pill's look and no click, so it is no button and takes no focus
        return (
            <span
                data-chat-study="on"
                data-chat-study-fixed
                title={studyChipTitle(view)}
                className={cn(BADGE, "cursor-default", ON)}
            >
                <BadgeWords view={view} />
            </span>
        );
    }
    return (
        <button
            type="button"
            data-chat-study={view.on ? "on" : "off"}
            aria-pressed={view.on}
            title={studyChipTitle(view)}
            onClick={() =>
                fireAndForget(() => (view.project != null ? setStudyProjectOn(view.project) : setEnglishOnly(!view.on)))
            }
            className={cn(
                BADGE,
                "cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none",
                view.on ? ON : OFF
            )}
        >
            <BadgeWords view={view} />
        </button>
    );
}
