// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// English study mode's toggle under the composer (docs/superpowers/specs/2026-12-09-english-study-mode-design.md, board
// Toggle.dc.html): its words, its tip and which agents it reaches. Pure, so the label and the placeholder flag are one
// tested table and studytoggle.tsx only draws them.

export const ENGLISH_OFF_TEXT = "English: off";
export const ENGLISH_ON_TEXT = "English only · all agents";
/** Off after a turn-off inside the English hours: the schedule leaves it off until the next working day (decision 17). */
export const ENGLISH_OFF_TODAY_TEXT = "English: off for today";

export interface StudyToggleView {
    on: boolean;
    /** the chip's words */
    text: string;
    /** the level drawn inside the on pill; null when off, or when wavesrv named none (none is guessed) */
    level: string | null;
    /** the hover tip: a heading, a blank line, its detail (DESIGN.md Tooltips) */
    title: string;
}

/** The start of the day's English hours (`09:00`) out of the resolved setting wavesrv sends (`mon-fri 09:00-18:00`);
 *  null for `off`, an empty or an unreadable one, so a tip never names a time it was not given. */
function hoursStart(hours: string | undefined): string | null {
    const m = /^[a-z]{3}-[a-z]{3} (\d{2}:\d{2})-\d{2}:\d{2}$/.exec(hours ?? "");
    return m != null ? m[1] : null;
}

/** What the toggle shows for the state wavesrv holds; null until a read has succeeded, so a label that is still loading
 *  never flashes `English: off` at someone who has it on.
 *
 *  Decision 17: on inside the English hours (`until` is the end of them) the pill adds `until 18:00`; off after a
 *  turn-off inside them (`offtoday`, only sent while off with the schedule on) reads `English: off for today`, and its
 *  tip says when the schedule turns it back on. Every other state keeps the labels it had before the schedule. */
export function studyToggleView(
    state: Pick<StudyState, "englishonly" | "level" | "until" | "offtoday" | "hours"> | null
): StudyToggleView | null {
    if (state == null) {
        return null;
    }
    if (!state.englishonly) {
        if (state.offtoday === true) {
            const start = hoursStart(state.hours);
            const back = start != null ? `at ${start} on your next working day` : "when your English hours next start";
            return {
                on: false,
                text: ENGLISH_OFF_TODAY_TEXT,
                level: null,
                title: `English only is off for today\n\nYou turned it off during your English hours, so it stays off until your next working day. It turns back on ${back}. Click to turn it on now: replies in English at your level, your messages corrected, from your next message.`,
            };
        }
        return {
            on: false,
            text: ENGLISH_OFF_TEXT,
            level: null,
            title: "English only is off\n\nTurn it on for every agent: replies in English at your level, your messages corrected, from your next message.",
        };
    }
    const level = state.level !== "" ? state.level : null;
    if (state.until != null && state.until !== "") {
        return {
            on: true,
            text: `${ENGLISH_ON_TEXT} · until ${state.until}`,
            level,
            title: `English only is on for every agent\n\nReplies in English at your level, your messages corrected. It stays on until your English hours end at ${state.until}. The level changes every Monday. Click to turn it off: it then stays off until your next working day.`,
        };
    }
    return {
        on: true,
        text: ENGLISH_ON_TEXT,
        level,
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
