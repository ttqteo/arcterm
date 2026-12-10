// English study mode's corrections and reply summaries, worked out in this claude (pkg/study): `wsh study begin` hands
// back the completion to run (wavesrv's prompt for the message's kind), `$.model.complete` runs it on haiku in this
// process, and `wsh study end` brings the answer back, which Chat then draws under the message or the reply. Same shape
// as suggest-core.ts. Anything that goes wrong here leaves the note failed, or Chat's own fallback to run the call.
//
// The call's key is opaque: wavesrv makes it in `begin`, and it goes back to `end` as it came. Nothing here computes it.

import { endsTurnSay } from "./tokengate-core";

/** the model the calls run on: a correction or a summary of a few lines is a short job */
export const STUDY_MODEL = "haiku";

/** how hard it thinks first: low, as for the suggested replies (suggest-core.ts), where it cut the call from ~2 s to ~1.3 s */
export const STUDY_EFFORT = "low";

/** the answer's cap: up to three FIX lines, or a summary with a few WORD lines, in the line-tagged format */
export const STUDY_MAX_TOKENS = 1_500;

/** how long the completion may take before it is cut (`timeoutMs` abandons the request): well inside the 10 s wavesrv
 *  waits for the end, so a slow call ends the note as failed instead of leaving Chat to wait out wavesrv's limit */
export const STUDY_TIMEOUT_MS = 5_000;

/** what a call is for: the person's own message gets a correction, an agent's reply gets its summary */
export type StudyCallKind = "user" | "reply";

/** Pure: whether the person's prompt gets a correction worked out here: their own typed prompt to the main loop, in an
 *  arcterm block, not a slash command, and not in an engine run's tree (a run's worker: nobody reads its Chat). Whether
 *  study mode is on is wavesrv's to say: `begin` prints nothing when it is off or the message is not worth a call. */
export function wantsStudy(c: {
    inArc: boolean;
    engineTree: boolean;
    agentId?: string;
    originKind: string;
    isCommand: boolean;
}): boolean {
    return c.inArc && !c.engineTree && c.agentId === undefined && !c.isCommand && endsTurnSay(c.originKind);
}

/** A turn with this many tool steps or more is work, not an answer: its reply gets no summary unless it is long. The
 *  frontend draws by the same rule (frontend/app/view/study/chatstudy.ts WORK_TURN_TOOLS); keep the two equal. */
export const WORK_TURN_TOOLS = 5;

/** A work turn's reply longer than this many words still gets its summary: a long report is as hard to read as an
 *  answer. Equal to chatstudy.ts LONG_REPLY_WORDS. */
export const LONG_REPLY_WORDS = 200;

/** Pure: the words of a reply, counted as runs of non-space. */
export function wordCount(text: string): number {
    return text.split(/\s+/).filter((w) => w !== "").length;
}

/** Pure: whether a reply is worth its "In short" and Vietnamese summary: an answer (fewer than WORK_TURN_TOOLS tool steps
 *  in its turn), or a work turn's reply of more than LONG_REPLY_WORDS words. */
export function replyWorthSummary(toolSteps: number, answer: string): boolean {
    return toolSteps < WORK_TURN_TOOLS || wordCount(answer) > LONG_REPLY_WORDS;
}

/** Pure: whether a turn's end gets its reply summary worked out here: the main loop's answer, with text, in an arcterm
 *  block, not in an engine run's tree, and worth a summary (replyWorthSummary, `toolSteps` being the main loop's tool
 *  steps in the turn). Whether the prompt that began the turn was a study message is wavesrv's to say, in `begin`. */
export function wantsStudyReply(
    e: { agentId?: string; reason: string; answer: string },
    inArc: boolean,
    engineTree: boolean,
    toolSteps = 0
): boolean {
    return (
        inArc &&
        !engineTree &&
        e.agentId === undefined &&
        e.reason === "answer" &&
        e.answer.trim() !== "" &&
        replyWorthSummary(toolSteps, e.answer)
    );
}

/** What `wsh study begin` reads on stdin. */
export function beginPayload(kind: StudyCallKind, session: string, text: string): string {
    return JSON.stringify({ kind, session, text });
}

/** The completion `wsh study begin` hands back. */
export interface StudyCall {
    key: string;
    system: string;
    prompt: string;
}

/** Pure: begin's stdout read: one JSON line `{key, system, prompt}`; nothing printed (wavesrv has nothing to do) and
 *  anything else is null. */
export function parseBegin(stdout: string): StudyCall | null {
    try {
        const v: unknown = JSON.parse(stdout.trim());
        if (v == null || typeof v !== "object") {
            return null;
        }
        const { key, system, prompt } = v as Record<string, unknown>;
        if (typeof key !== "string" || key === "" || typeof system !== "string" || typeof prompt !== "string") {
            return null;
        }
        return { key, system, prompt };
    } catch {
        return null;
    }
}

/** The arguments of `wsh study begin`. */
export function beginArgs(): string[] {
    return ["study", "begin"];
}

/** The arguments of `wsh study end`: `failed` when the completion gave no text, and stdin is then not read. */
export function endArgs(key: string, failed: boolean): string[] {
    return failed ? ["study", "end", "--key", key, "--failed"] : ["study", "end", "--key", key];
}
