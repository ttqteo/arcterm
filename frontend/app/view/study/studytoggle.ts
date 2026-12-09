// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// English study mode's toggle under the composer (docs/superpowers/specs/2026-12-09-english-study-mode-design.md, board
// Toggle.dc.html): its words, its tip and which agents it reaches. Pure, so the label and the placeholder flag are one
// tested table and studytoggle.tsx only draws them.

export const ENGLISH_OFF_TEXT = "English: off";
export const ENGLISH_ON_TEXT = "English only · all agents";

export interface StudyToggleView {
    on: boolean;
    /** the chip's words */
    text: string;
    /** the level drawn inside the on pill; null when off, or when wavesrv named none (none is guessed) */
    level: string | null;
    /** the hover tip: a heading, a blank line, its detail (DESIGN.md Tooltips) */
    title: string;
}

/** What the toggle shows for the state wavesrv holds; null until a read has succeeded, so a label that is still loading
 *  never flashes `English: off` at someone who has it on. */
export function studyToggleView(state: Pick<StudyState, "englishonly" | "level"> | null): StudyToggleView | null {
    if (state == null) {
        return null;
    }
    if (!state.englishonly) {
        return {
            on: false,
            text: ENGLISH_OFF_TEXT,
            level: null,
            title: "English only is off\n\nTurn it on for every agent: replies in English at your level, your messages corrected, from your next message.",
        };
    }
    return {
        on: true,
        text: ENGLISH_ON_TEXT,
        level: state.level !== "" ? state.level : null,
        title: "English only is on for every agent\n\nReplies in English at your level, your messages corrected. The level changes every Monday. Click to turn it off.",
    };
}

/** The slice of an agent row the toggle looks at. */
export interface StudyAgentFacts {
    agent?: string;
    runId?: string;
    kind?: string;
}

/** Whether study mode reaches this agent's Chat: a Claude agent the person opens and types into. An agent a run started
 *  (`runId`, from the tab's or the block's run mark; ARC_RUN_AGENT in its environment) is left out, as are another
 *  harness's agents, a plain terminal and the Background lane. */
export function studyAppliesTo(agent: StudyAgentFacts): boolean {
    return (
        (agent.agent || "claude") === "claude" && agent.runId == null && (agent.kind == null || agent.kind === "agent")
    );
}

/** The flag the composer's placeholder takes: the toggle is on and this agent is one it reaches. */
export function englishOnlyFor(agent: StudyAgentFacts, state: Pick<StudyState, "englishonly"> | null): boolean {
    return state?.englishonly === true && studyAppliesTo(agent);
}
