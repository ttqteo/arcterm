// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: the words of a correlated subagent (SubagentVM) that Chat's Agent step, ChatBgLine and the subagent interior's
// header share: its outcome as one word, its elapsed time or duration, the call it waits on as its step row words it, and
// the facts line ("done · 1m 00s · 14 tools"). No React, no jotai, no store.

import { stepOf, type StepChip } from "./chatsteps";
import { toolCountLabel } from "./compacttimeline";
import { fmtDuration } from "./runcompletion";
import type { SubagentState, SubagentVM } from "./session-models/sessionviewmodel";

const SEP = " · ";

const OUTCOME_WORD: Record<SubagentState, string> = {
    working: "running",
    success: "done",
    done: "done",
    failure: "failed",
    stopped: "stopped",
};

/** Pure: a state as the one word the rail, Chat and the interior's header say. */
export function subagentOutcomeWord(state: SubagentState): string {
    return OUTCOME_WORD[state];
}

/** Pure: how long it has gone while it works (its start to `now`), the duration it took once it ended (its start to its
 *  last record, else to its file's last write); undefined when an end of that span is unknown. */
export function subagentElapsed(sub: SubagentVM, now: number): string | undefined {
    const end = sub.state === "working" ? now : (sub.endedAtMs ?? sub.lastWriteMs);
    if (sub.startedAtMs == null || end == null) {
        return undefined;
    }
    return fmtDuration(Math.max(0, end - sub.startedAtMs));
}

function baseName(path: string): string {
    return path.split(/[\\/]/).pop() || path;
}

function chipWords(chip: StepChip): string {
    return chip.kind === "file" ? baseName(chip.path) : chip.text;
}

/** Pure: the call it waits on, worded as its step row words it ("Searching parseplan", "Fetching apple.com", a command's
 *  text alone); null with no call. */
export function subagentCallWords(sub: SubagentVM): string | null {
    if (sub.currentCall == null) {
        return null;
    }
    const step = stepOf(sub.currentCall, true);
    const words = [step.verb, ...step.chips.map(chipWords), step.more > 0 ? `+${step.more}` : ""];
    return words.filter((w) => w !== "").join(" ");
}

// the words after a head: its elapsed time or duration, then "N tools" when the listing counted them
function tail(sub: SubagentVM, now: number): string[] {
    const parts: string[] = [];
    const elapsed = subagentElapsed(sub, now);
    if (elapsed != null) {
        parts.push(elapsed);
    }
    if (sub.toolCount != null) {
        parts.push(toolCountLabel(sub.toolCount));
    }
    return parts;
}

/** Pure: "outcome · elapsed · N tools": the elapsed time or duration only when known, the count only when the listing
 *  counted. */
export function subagentFacts(sub: SubagentVM, now: number): string {
    return [subagentOutcomeWord(sub.state), ...tail(sub, now)].join(SEP);
}

/** Pure: the second line of a subagent's Agent step: its call while it works, else its outcome word, then the same elapsed
 *  time and count as its facts. A call a stopped child still carries is not shown as running. */
export function subagentLineText(sub: SubagentVM, now: number): string {
    const head = (sub.state === "working" ? subagentCallWords(sub) : null) ?? subagentOutcomeWord(sub.state);
    return [head, ...tail(sub, now)].join(SEP);
}
