// Side questions (a /btw typed in Chat, a question asked in the Ask tab), which the cockpit hands this mod over the control
// stream (control-core.ts): how the session's fork's answer goes back to wavesrv (`wsh sidechat end`), what it cost, and
// why a fork gave none. wavesrv writes the whole prompt (pkg/sidechat), so the mod holds none of its own. Also the reader
// of the notices an older mod wrote into sessions in place of a hand-back: a system row the model never reads, which
// arcterm's Chat reads back with parseBtwNotice (frontend transcriptprojection.ts) and draws as a card. Kept free of the
// engine so vitest runs it and the frontend imports it.

// an old notice's first line: the command as it was asked, its question on one line
const HEAD = "/btw ";
// the one line an old notice holds in place of an answer, around why there is none
const NONE = "(no side answer: ";

export type BtwReply = { answer: string } | { failure: string };
export type BtwNotice = { question: string } & BtwReply;

const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();

/** The side question an old notice's text holds, or null for any other notice. */
export function parseBtwNotice(text: string): BtwNotice | null {
    if (!text.startsWith(HEAD)) {
        return null;
    }
    const nl = text.indexOf("\n");
    const question = nl < 0 ? "" : text.slice(HEAD.length, nl).trim();
    if (question === "") {
        return null;
    }
    const body = text.slice(nl + 1).trim();
    if (body.startsWith(NONE) && body.endsWith(")") && !body.includes("\n")) {
        return { question, failure: body.slice(NONE.length, -1) };
    }
    return { question, answer: body };
}

/** Why the fork gave no answer, in words for the person: `$.model.fork`'s reasons. */
export function forkFailure(r: { reason: string; status?: number | null }): string {
    switch (r.reason) {
        case "nothing-to-fork":
            return "this session has not finished a turn since it started or was cleared; ask after its next turn, or in the Terminal";
        case "api-error":
            return r.status != null ? `the API answered an error (${r.status})` : "the API answered an error";
        case "empty-reply":
            return "the reply was empty";
        case "aborted":
            return "it was cut off";
        default:
            return r.reason;
    }
}

/** What a fork came to: its answer, or why there is none, and what it spent. */
export type SideOutcome = ({ answer: string } | { failure: string }) & { tokens?: number };

/** The arguments of `wsh sidechat end` for a fork's outcome. An answer goes on stdin (the caller writes it there); a
 *  failure is `--error`, on one line and never empty, since `--error ""` reads as no error and would end the message as an
 *  empty answer. `--tokens` only when the fork spent any. */
export function sideEndArgs(key: string, outcome: SideOutcome): string[] {
    const args = ["sidechat", "end", "--key", key];
    if ("failure" in outcome) {
        args.push("--error", oneLine(outcome.failure) || "the fork gave no answer");
    }
    if (outcome.tokens != null && outcome.tokens > 0) {
        args.push("--tokens", String(Math.round(outcome.tokens)));
    }
    return args;
}

/** What `$.model.fork` reports of a call's cost (the engine's ModelUsage), each part optional here. */
export type ForkUsage = {
    input_tokens?: number | null;
    output_tokens?: number | null;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
};

const count = (n: number | null | undefined): number => (typeof n === "number" && Number.isFinite(n) ? n : 0);

/** The fork's tokens as the 2026-11-19 council counts a call: input + cache read + cache write + output. A fork pays for
 *  the whole conversation it copies, almost all of it cache read, so the sum is what the 5-hour clock sees. */
export function forkTokens(usage: ForkUsage | null | undefined): number {
    if (usage == null) {
        return 0;
    }
    return (
        count(usage.input_tokens) +
        count(usage.cache_read_input_tokens) +
        count(usage.cache_creation_input_tokens) +
        count(usage.output_tokens)
    );
}
