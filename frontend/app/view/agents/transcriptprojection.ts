// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure projection of a Claude Code transcript (JSONL lines) into AgentEntry[].
// No React, no Wave runtime imports. Deterministic; no LLM (spec §5.3).

import { parseBtwNotice } from "../../../../claude/arc-mod/hooks/btw-core";
import { parseMemlintNotice } from "../../../../claude/arc-mod/hooks/memlint-core";
import type { AgentActionEntry, AgentEntry, CardTask, ReportedFinding, SubagentCall } from "./agentsviewmodel";
import { plainText } from "./ansitext";
import { lastStepsOf } from "./chatsteplist";
import { answerAsk, askQuestions, buildEditDiff, parseGrep, sliceRead, toolResultText } from "./tooldetail";
import { parseWebFetch, parseWebSearch } from "./webresult";

const READ_MODAL_MAX_LINES = 400; // bound stored Read body (modal view); inline uses the per-kind budget

// Claude Code (2.1.299+) also writes each message it sent the API as an api-request-blob record, a copy that repeats
// tool_use and tool_result blocks already in the transcript: a reader that does not check a record's type reads them
// again, and a tool_use read after its result starts over
function isRequestCopy(rec: any): boolean {
    return rec?.type === "api-request-blob";
}

// With thinkingDisplay "updates", what the model writes to the person between tool calls can reach the transcript as a
// thinking block holding a summary of it (a "narration" block; the TUI draws it with "· summary"), not as a text block,
// and the full text is not written anywhere. Its thinking text is never empty, while a real thinking block's always is
// in that mode (260 of 260 in the last 40 sessions on 2026-11-12), so it is drawn as what the agent said.
function isNarration(rec: any, block: any): block is { thinking: string } {
    return (
        rec?.thinkingDisplay === "updates" &&
        block?.type === "thinking" &&
        typeof block.thinking === "string" &&
        block.thinking.trim() !== ""
    );
}

const VERB_BY_TOOL: Record<string, string> = {
    Read: "read",
    Edit: "edited",
    Write: "wrote",
    Bash: "ran",
    PowerShell: "ran",
    Grep: "grep",
    Glob: "glob",
    Task: "spawned",
    Agent: "spawned", // Claude Code's name for Task since it renamed the tool
    Skill: "skill",
    AskUserQuestion: "asked",
};

/** Pure: did an errored Bash result come back without the command ever running? One that ran and failed starts with its
 *  exit code (`Exit code 1`; a timeout is `Exit code 143`), and one stopped mid-run says it was interrupted, so it may have
 *  run. Every other error is Claude Code refusing the call before it started: a hook (`Refused by arcterm: …`), a
 *  permission rule or the auto mode classifier, the person declining it, a malformed call. An empty body stays a failure. */
export function bashNeverRan(body: string): boolean {
    const t = body.trimStart();
    return t !== "" && !/^Exit code \d+/.test(t) && !/^(Interrupted\b|\[Tool call interrupted)/.test(t);
}

const MAX_ERROR_LINE = 160;

/** Pure: the issues of a call Claude Code refused on its input schema, `InputValidationError: [ {"path": [...],
 *  "message": "..."} ]` (pretty-printed over several lines), as one line: "InputValidationError: exactly one of command or
 *  ws", a field's issue named by its path ("file_path: Required"). null when the text is not one. */
function inputValidationLine(text: string): string | null {
    const m = text.match(/^\s*InputValidationError:\s*(\[[\s\S]*\])\s*$/);
    if (m == null) {
        return null;
    }
    let issues: unknown;
    try {
        issues = JSON.parse(m[1]);
    } catch {
        return null;
    }
    if (!Array.isArray(issues)) {
        return null;
    }
    const parts = issues
        .map((issue: any) => {
            const msg = typeof issue?.message === "string" ? issue.message.trim() : "";
            if (msg === "") {
                return "";
            }
            const path = Array.isArray(issue.path) ? issue.path.join(".") : "";
            return path === "" ? msg : `${path}: ${msg}`;
        })
        .filter((p) => p !== "");
    return parts.length === 0 ? null : `InputValidationError: ${parts.join("; ")}`;
}

/** Pure: the first line of a failed tool's result, its `<tool_use_error>` tags dropped and cut at MAX_ERROR_LINE: "String
 *  to replace not found in file.". An input-validation refusal, whose first line is only "InputValidationError: [", reads
 *  as its issues instead. "" for an empty result. */
export function errorLine(body: string): string {
    const text = body.replace(/<\/?tool_use_error>/g, "");
    const line =
        inputValidationLine(text) ??
        text
            .split("\n")
            .map((l) => l.trim())
            .find((l) => l !== "") ??
        "";
    return line.length > MAX_ERROR_LINE ? `${line.slice(0, MAX_ERROR_LINE - 1)}…` : line;
}

function verbFor(name: string): string {
    return VERB_BY_TOOL[name] ?? name.toLowerCase();
}

function baseName(p: string): string {
    const parts = p.split(/[/\\]/);
    return parts[parts.length - 1] || p;
}

// the most salient input field, in priority order
function targetFor(input: any): string {
    if (input == null) {
        return "";
    }
    if (typeof input.file_path === "string") {
        return baseName(input.file_path);
    }
    if (typeof input.pattern === "string") {
        return input.pattern;
    }
    if (typeof input.description === "string") {
        return input.description;
    }
    if (typeof input.command === "string") {
        return input.command;
    }
    if (typeof input.skill === "string") {
        return input.skill;
    }
    // WebSearch and ToolSearch name what they looked for, WebFetch the page it read
    if (typeof input.query === "string") {
        return input.query;
    }
    if (typeof input.url === "string") {
        return input.url;
    }
    if (typeof input.questions?.[0]?.question === "string") {
        return input.questions[0].question;
    }
    return "";
}

type ActionEntry = AgentEntry & { kind: "action" };

const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";

/** Pure: a `ReportFindings` call's findings, from its input; its line, verdict and category are kept only when typed. `[]`
 *  is a clean review. Undefined when the input has no findings array or any finding has no file or no summary: a malformed
 *  call is left a plain tool line, never a verdict card that hides a finding (or reads as clean). */
function reportedFindings(input: any): ReportedFinding[] | undefined {
    const raw = input?.findings;
    if (!Array.isArray(raw)) {
        return undefined;
    }
    const findings: ReportedFinding[] = [];
    for (const f of raw) {
        if (!nonEmpty(f?.file) || !nonEmpty(f?.summary)) {
            return undefined;
        }
        const finding: ReportedFinding = { file: f.file, summary: f.summary };
        if (typeof f.line === "number" && Number.isFinite(f.line)) {
            finding.line = f.line;
        }
        if (nonEmpty(f.verdict)) {
            finding.verdict = f.verdict;
        }
        if (nonEmpty(f.category)) {
            finding.category = f.category;
        }
        findings.push(finding);
    }
    return findings;
}

/** Pure: the subagent a `Task` / `Agent` call started, from its input and tool call id. Undefined without a description. */
function subagentCall(input: any, toolUseId: unknown): SubagentCall | undefined {
    if (!nonEmpty(input?.description)) {
        return undefined;
    }
    const call: SubagentCall = { description: input.description };
    if (nonEmpty(input.subagent_type)) {
        call.subagentType = input.subagent_type;
    }
    if (typeof toolUseId === "string" && toolUseId !== "") {
        call.toolUseId = toolUseId;
    }
    return call;
}

// the tool a background subagent reports back with: plumbing, not work it did
const HANDBACK_TOOL = "SubagentHandback";

function parseCommand(content: string): { name: string; args?: string } | null {
    const nameMatch = /<command-name>([^]*?)<\/command-name>/.exec(content);
    if (nameMatch == null) {
        return null;
    }
    const raw = nameMatch[1].trim();
    const name = raw.startsWith("/") ? raw : "/" + raw;
    const argsMatch = /<command-args>([^]*?)<\/command-args>/.exec(content);
    const args = argsMatch ? argsMatch[1].trim() : "";
    return args !== "" ? { name, args } : { name };
}

// `! cmd` typed in Claude Code's box (bash mode) is written as a user record holding <bash-input>, then one holding
// <bash-stdout>…</bash-stdout><bash-stderr>…</bash-stderr> once it finishes
const BASH_INPUT = /^\s*<bash-input>([^]*)<\/bash-input>\s*$/;
const BASH_STDOUT = /<bash-stdout>([^]*?)<\/bash-stdout>/;
const BASH_STDERR = /<bash-stderr>([^]*?)<\/bash-stderr>/;
// what Claude Code writes as the stdout of a command that printed nothing: no output of the command's own
const BASH_NO_OUTPUT = "(Bash completed with no output)";

// captured output as plain text: the colours and cursor moves a terminal would draw, dropped
function plainOutput(text: string): string {
    return plainText(text).trim();
}

// Claude Code writes a bash-mode record's text HTML-escaped (`&amp;&amp;` for `&&`); the person typed and the command
// printed the characters themselves. `&amp;` last, so an escaped entity (`&amp;lt;`) comes back as written (`&lt;`).
export function unescapeBashText(text: string): string {
    return text
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&amp;/g, "&");
}

// a `!` command's output as Chat draws it: unescaped, its colours kept for the bubble to draw (commandtext.tsx)
function bashOutput(text: string): string {
    return unescapeBashText(text).trim();
}

// What a slash command printed comes after its command as a record of its own: a user string, or a system record of
// subtype local_command (a panel command such as /login writes its name that way too, and only once it closes)
const LOCAL_STDOUT = /<local-command-stdout>([^]*?)<\/local-command-stdout>/;
const LOCAL_STDERR = /<local-command-stderr>([^]*?)<\/local-command-stderr>/;

function isLocalOutput(content: string): boolean {
    return content.includes("<local-command-stdout>") || content.includes("<local-command-stderr>");
}

function joinOutput(a: string, b: string): string {
    return a === "" ? b : b === "" ? a : `${a}\n${b}`;
}

// puts a slash command's output on the command right before it, as bash mode's goes on its `!` command. One whose
// command is not in the lines read, follows a bash command, or printed nothing is dropped, never a bubble.
function attachLocalOutput(entries: AgentEntry[], content: string): void {
    const last = entries[entries.length - 1];
    if (last?.kind !== "command" || last.name === "!" || last.isSkill) {
        return;
    }
    const output = plainOutput(LOCAL_STDOUT.exec(content)?.[1] ?? "");
    const error = plainOutput(LOCAL_STDERR.exec(content)?.[1] ?? "");
    if (output === "" && error === "") {
        return;
    }
    last.shell =
        last.shell == null
            ? { output, error }
            : { output: joinOutput(last.shell.output, output), error: joinOutput(last.shell.error, error) };
}

// Claude interruption marker, both "[Request interrupted by user]" and the "...for tool use]" variant.
const DROPPED_PREFIX = "Prompt dropped by a hook:";

/** The hook's reason when `rec` is Claude Code's notice for a prompt a hook dropped (`promptSubmitEnding.ending.kind`
 *  `dropped_by_hook`; the content's prefix where an older Claude Code wrote no ending), else null. "" when it gave none. */
export function droppedReason(rec: any): string | null {
    const ending = rec?.promptSubmitEnding?.ending;
    if (ending?.kind === "dropped_by_hook") {
        return typeof ending.reason === "string" ? ending.reason.trim() : "";
    }
    if (rec?.subtype === "informational" && typeof rec.content === "string" && rec.content.startsWith(DROPPED_PREFIX)) {
        return rec.content.slice(DROPPED_PREFIX.length).trim();
    }
    return null;
}

function isInterrupted(text: string): boolean {
    return text.trimStart().startsWith("[Request interrupted by user");
}

// A finished background Task/subagent arrives as a user-role record whose string content is a
// <task-notification> XML block. Parse the human-facing fields; the full <result> is the child's report.
function parseTaskNotification(content: string): Extract<AgentEntry, { kind: "notification" }> | null {
    if (!content.includes("<task-notification>")) {
        return null;
    }
    const grab = (tag: string): string | undefined => {
        const m = new RegExp(`<${tag}>([^]*?)</${tag}>`).exec(content);
        return m ? m[1].trim() : undefined;
    };
    const result = grab("result");
    const toolUseId = grab("tool-use-id");
    return {
        kind: "notification",
        summary: grab("summary") ?? "",
        status: grab("status"),
        ...(result ? { result } : {}),
        ...(toolUseId ? { toolUseId } : {}),
    };
}

// Claude Code wraps a compaction summary in text meant for the model: a preamble, a <system-reminder> block that runs
// straight into "Summary:" (markdown reads both as one raw HTML block up to the next blank line), and closing
// instructions with the transcript path. Only the summary itself is for the person.
const COMPACT_PREAMBLE = "This session is being continued from a previous conversation that ran out of context.";
const COMPACT_TAIL_MARKERS = [
    "If you need specific details from before compaction",
    "Continue the conversation from where it left off",
    "Please continue the conversation from where we left it off",
    "The messages after this summary are the most recent messages",
];

/** Pure: the part of a compaction summary a person reads, with the model-facing wrapper removed. */
export function compactSummaryText(raw: string): string {
    let text = raw.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "");
    const cut = Math.min(...COMPACT_TAIL_MARKERS.map((m) => text.indexOf(m)).filter((i) => i > 0));
    if (Number.isFinite(cut)) {
        text = text.slice(0, cut);
    }
    text = text.trim();
    if (text.startsWith(COMPACT_PREAMBLE)) {
        const para = text.indexOf("\n\n");
        text = para < 0 ? "" : text.slice(para).trim();
    }
    return text.replace(/^Summary:[ \t]*\n/, "").trim();
}

function mergeCompaction(entries: AgentEntry[], patch: Partial<Extract<AgentEntry, { kind: "compaction" }>>): void {
    const last = entries[entries.length - 1];
    if (last != null && last.kind === "compaction") {
        Object.assign(last, patch);
        return;
    }
    entries.push({ kind: "compaction", ...patch });
}

/** The turn under way: when its prompt was sent (NaN when the record has no time) and the output tokens of the model's
 *  replies since, as the TUI's "(1m 11s · ↓ 3.1k tokens)" counts them. */
export interface TurnStats {
    startedAt: number;
    outputTokens: number;
    // the time AskUserQuestion calls waited on the person, ask to answer; absent when none was answered
    waitedMs?: number;
}

// a prompt you sent: a user record of your text, not a tool's result, a meta record or a compaction's summary (a
// message queued mid-turn is an attachment record, which joins the turn under way as the TUI's counter does)
function isPrompt(rec: any): boolean {
    if (rec?.type !== "user" || rec.isMeta === true || rec.isCompactSummary === true) {
        return false;
    }
    const content = rec.message?.content;
    if (typeof content === "string") {
        return content.trim() !== "";
    }
    return Array.isArray(content) && content.some((b: any) => b?.type === "text" && typeof b.text === "string");
}

// a question's wait: an AskUserQuestion call's time to its answer's, which the person spent and the agent did not. A
// user record notes its tool results' times for the calls before it; a permission's wait is not told apart from the
// command's run, so only questions count
function questionWait(rec: any, answeredAt: Map<string, number>): number {
    const content = rec?.message?.content;
    if (!Array.isArray(content) || typeof rec.timestamp !== "string") {
        return 0;
    }
    const at = Date.parse(rec.timestamp);
    if (!Number.isFinite(at)) {
        return 0;
    }
    let waited = 0;
    for (const b of content) {
        if (rec.type === "user" && b?.type === "tool_result" && typeof b.tool_use_id === "string") {
            answeredAt.set(b.tool_use_id, at);
        } else if (rec.type === "assistant" && b?.type === "tool_use" && b.name === "AskUserQuestion") {
            const answered = answeredAt.get(b.id);
            if (answered != null && answered > at) {
                waited += answered - at;
                answeredAt.delete(b.id);
            }
        }
    }
    return waited;
}

/** Pure: the turn at the end of a Claude transcript, read back from its last line to its prompt: each reply's output
 *  tokens once (Claude Code writes every block of a reply as its own record, repeating the reply's usage; a request's
 *  copy is skipped). Null when the lines hold no prompt, and when a turn's end (the system turn_duration Claude Code
 *  writes after its Stop hooks, which wavesrv's wshserver_turnend.go reads too) comes before one: no turn is under way,
 *  and an agent that reads working then (one resumed or woken, before it reports in) would count last night's turn. */
export function turnStats(lines: string[]): TurnStats | null {
    const byReply = new Map<string, number>();
    // tool results by tool_use_id: read before their call, since the walk goes back from the end
    const answeredAt = new Map<string, number>();
    let waitedMs = 0;
    for (let i = lines.length - 1; i >= 0; i--) {
        let rec: any;
        try {
            rec = JSON.parse(lines[i]);
        } catch {
            continue;
        }
        if (isPrompt(rec)) {
            const startedAt = typeof rec.timestamp === "string" ? Date.parse(rec.timestamp) : NaN;
            let outputTokens = 0;
            for (const n of byReply.values()) {
                outputTokens += n;
            }
            return waitedMs > 0 ? { startedAt, outputTokens, waitedMs } : { startedAt, outputTokens };
        }
        if (rec?.type === "system" && rec.subtype === "turn_duration") {
            return null;
        }
        waitedMs += questionWait(rec, answeredAt);
        const out = rec?.message?.usage?.output_tokens;
        if (rec?.type === "assistant" && !isRequestCopy(rec) && typeof out === "number") {
            const id = typeof rec.message.id === "string" ? rec.message.id : `line:${i}`;
            byReply.set(id, Math.max(byReply.get(id) ?? 0, out));
        }
    }
    return null;
}

/** Pure: when the turn at the end of a Claude transcript started (its prompt's time), or null when none is under way: the
 *  last one ended (turn_duration), was stopped (Claude Code writes the interruption as your text and no end), or the lines
 *  hold no prompt. NaN for a prompt with no time. */
export function openTurnStart(lines: readonly string[]): number | null {
    for (let i = lines.length - 1; i >= 0; i--) {
        let rec: any;
        try {
            rec = JSON.parse(lines[i]);
        } catch {
            continue;
        }
        if (rec?.type === "system" && rec.subtype === "turn_duration") {
            return null;
        }
        if (isPrompt(rec)) {
            const content = rec.message.content;
            const text = typeof content === "string" ? content : content.find((b: any) => b?.type === "text").text;
            return isInterrupted(text) ? null : Date.parse(rec.timestamp);
        }
    }
    return null;
}

/** Pure: when the transcript's newest record with a time was written, or null when none has one. */
export function lastRecordAt(lines: readonly string[]): number | null {
    for (let i = lines.length - 1; i >= 0; i--) {
        try {
            const at = Date.parse(JSON.parse(lines[i])?.timestamp);
            if (Number.isFinite(at)) {
                return at;
            }
        } catch {
            continue;
        }
    }
    return null;
}

// a message of yours as Claude Code writes it on the chain: your text, never a tool's result riding in a user record
function isTypedPrompt(rec: any): boolean {
    const content = rec?.message?.content;
    return isPrompt(rec) && !(Array.isArray(content) && content.some((b: any) => b?.type === "tool_result"));
}

/** Pure: the uuids of the records on a branch Claude Code left. Esc before any reply takes your message back into its
 *  box, and the message you send next is written with the parent the taken-back one had (Esc Esc's rewind does the same
 *  further back); the file keeps the old branch, the TUI draws only the live one. So a message of yours that a later one
 *  under the same parent replaced is dead, with every record under it (through a compaction's logical parent too). Only
 *  two messages of yours are compared: records sharing a parent are common otherwise (parallel tool results, hooks). */
function deadBranchUuids(recs: readonly any[]): Set<string> {
    const lastByParent = new Map<string, string>();
    const prompts: { uuid: string; parent: string }[] = [];
    for (const rec of recs) {
        if (typeof rec?.uuid === "string" && typeof rec.parentUuid === "string" && isTypedPrompt(rec)) {
            prompts.push({ uuid: rec.uuid, parent: rec.parentUuid });
            lastByParent.set(rec.parentUuid, rec.uuid);
        }
    }
    const dead = new Set(prompts.filter((p) => lastByParent.get(p.parent) !== p.uuid).map((p) => p.uuid));
    if (dead.size === 0) {
        return dead;
    }
    // a record follows its parent in the file, so one pass in order reaches the whole subtree
    for (const rec of recs) {
        const parent = rec?.parentUuid ?? rec?.logicalParentUuid;
        if (typeof rec?.uuid === "string" && typeof parent === "string" && dead.has(parent)) {
            dead.add(rec.uuid);
        }
    }
    return dead;
}

const AGENT_MESSAGE_WRAP = /^\s*<agent-message\b[^>]*>\s*([^]*?)\s*(?:<\/agent-message>\s*)?$/;

/** A message another agent sent this session, queued the way yours is: a subagent's hand-back report (origin.handback,
 *  its report in handbackReportText) or another session's message, wrapped in <agent-message>. It is the agent's, so it
 *  is drawn as a report row, never as your bubble. null for a message of yours. */
function agentMessage(origin: any, prompt: unknown): Extract<AgentEntry, { kind: "notification" }> | null {
    const wrapped = AGENT_MESSAGE_WRAP.exec(typeof prompt === "string" ? prompt : "");
    if (origin?.kind !== "peer" && wrapped == null) {
        return null;
    }
    const name = typeof origin?.name === "string" && origin.name.trim() !== "" ? origin.name.trim() : null;
    const handback = origin?.handback === true;
    const own = handback ? origin?.handbackReportText : origin?.body;
    const text = (typeof own === "string" && own.trim() !== "" ? own : (wrapped?.[1] ?? "")).trim();
    const summary = handback ? `${name ?? "A subagent"} reported back` : `Message from ${name ?? "another agent"}`;
    return {
        kind: "notification",
        summary,
        ...(text !== "" ? { result: text } : {}),
        // a hand-back is a subagent's report, drawn as one; any other is a session talking to this one
        ...(handback ? {} : { peer: { dir: "in" as const, ...(name != null ? { name } : {}) } }),
    };
}

const SEND_MESSAGE_TOOL = "SendMessage";

// the address of another session's inbox, which an agent answers a message by: no name to show a person
const PEER_ADDRESS = /^uds:/i;
// a subagent's id, which SendMessage takes to resume it
const SUBAGENT_ID = /^a[0-9a-f]{16}$/;
// a send that reached no one is no error result: its JSON says so
const SEND_REFUSED = /^\s*\{\s*"success"\s*:\s*false\b/;
// what a send that resumed a subagent answers with
const SEND_RESUMED = /"resumedAgentId"\s*:/;

/** Pure: the names of the sessions that wrote to this one, by the address each wrote from. The last name wins: a
 *  session's title changes as it works. */
function peerNamesByAddress(recs: readonly any[]): Map<string, string> {
    const names = new Map<string, string>();
    for (const rec of recs) {
        const origin = rec?.origin ?? rec?.attachment?.origin;
        if (origin?.kind !== "peer" || typeof origin.from !== "string" || typeof origin.name !== "string") {
            continue;
        }
        const name = origin.name.trim();
        if (name !== "") {
            names.set(origin.from, name);
        }
    }
    return names;
}

/** A SendMessage call that carries text: the message this agent wrote to another one, to the name it used without the
 *  " [ref]" a listing adds. One sent to an address takes the name of the session that wrote from it (`names`), or none.
 *  null for a call with no text (an idle subscription), which stays a step. */
function sentMessage(
    input: any,
    names: ReadonlyMap<string, string>
): Extract<AgentEntry, { kind: "notification" }> | null {
    const text = typeof input?.message === "string" ? input.message.trim() : "";
    if (text === "") {
        return null;
    }
    const target = typeof input?.to === "string" ? input.to.replace(/\s*\[[0-9a-f]+\]\s*$/i, "").trim() : "";
    const to = names.get(target) ?? (PEER_ADDRESS.test(target) ? "" : target);
    return {
        kind: "notification",
        summary: `Message to ${to !== "" ? to : "another agent"}`,
        result: text,
        peer: {
            dir: "out",
            ...(to !== "" ? { name: to } : {}),
            ...(SUBAGENT_ID.test(target) ? { subagent: true as const } : {}),
        },
    };
}

/** Pure: project transcript JSONL lines into ordered previous-info entries.
 *  assistant text -> message; tool_use -> action; tool_result -> outcome on the matching
 *  action (ok, fail on error, or blocked for a Bash refused before it ran; see bashNeverRan).
 *  Unparseable lines and unknown record types are skipped, and so is a branch Claude Code left (deadBranchUuids). */
export function projectTranscript(lines: string[]): AgentEntry[] {
    const entries: AgentEntry[] = [];
    const actionById = new Map<string, ActionEntry>();
    // the messages SendMessage calls wrote, by tool-use id, which their result marks when the send was refused
    const sentById = new Map<string, Extract<AgentEntry, { kind: "notification" }>>();
    const recs: any[] = [];
    for (const line of lines) {
        try {
            recs.push(JSON.parse(line));
        } catch {
            continue;
        }
    }
    const dead = deadBranchUuids(recs);
    const peerNames = peerNamesByAddress(recs);
    for (let rec of recs) {
        if (dead.size > 0 && typeof rec?.uuid === "string" && dead.has(rec.uuid)) {
            continue;
        }
        // A message queued while Claude worked and taken in mid-turn is written as an attachment, not a user record. Only
        // its `prompt` mode is a message of yours (a task-notification is drawn from its own record), and not when
        // another agent sent it; it then goes the user record's way, so text rules, task notifications and pasted
        // images stay one code path.
        if (rec?.type === "attachment") {
            const queued = rec.attachment;
            if (queued?.type !== "queued_command" || queued.commandMode !== "prompt") {
                continue;
            }
            const fromAgent = agentMessage(queued.origin, queued.prompt);
            if (fromAgent != null) {
                entries.push(fromAgent);
                continue;
            }
            rec = { type: "user", message: { content: queued.prompt }, timestamp: rec.timestamp, uuid: rec.uuid };
        }
        // the record's own id, which a message of yours or a reply carries so Fork from here can cut the transcript at it
        // and when it was written, which Chat's row under it says as "3 minutes ago"
        const uuid = typeof rec?.uuid === "string" ? rec.uuid : undefined;
        const at = typeof rec?.timestamp === "string" ? Date.parse(rec.timestamp) : NaN;
        const tag = { ...(uuid != null ? { uuid } : {}), ...(Number.isFinite(at) ? { at } : {}) };
        if (rec.type === "assistant") {
            const content = rec?.message?.content;
            if (!Array.isArray(content)) {
                continue;
            }
            for (const block of content) {
                if (block?.type === "text" && typeof block.text === "string" && block.text.trim() !== "") {
                    entries.push({
                        kind: "message",
                        text: block.text,
                        ...tag,
                        ...(rec.isApiErrorMessage === true ? { apiError: true as const } : {}),
                    });
                    continue;
                }
                if (isNarration(rec, block)) {
                    entries.push({ kind: "message", text: block.thinking, ...tag });
                    continue;
                }
                if (block?.type === "tool_use" && typeof block.name === "string") {
                    // no action is made for it, so its tool_result below finds none and is dropped too
                    if (block.name === HANDBACK_TOOL) {
                        continue;
                    }
                    // a message to another agent is drawn with its text in place of a step; its result only says
                    // whether it went
                    const sent = block.name === SEND_MESSAGE_TOOL ? sentMessage(block.input, peerNames) : null;
                    if (sent != null) {
                        entries.push(sent);
                        if (typeof block.id === "string") {
                            sentById.set(block.id, sent);
                        }
                        continue;
                    }
                    // a Skill call is the agent's own step, drawn as a skill action: Claude Code writes caller "direct" on
                    // every tool call the model makes, and a skill you run arrives as a <command-name> user record
                    const action: ActionEntry = { kind: "action", verb: verbFor(block.name), target: targetFor(block.input) };
                    if (typeof block.input?.file_path === "string" && block.input.file_path !== "") {
                        action.path = block.input.file_path;
                    }
                    if (block.name === "Edit" && block.input && typeof block.input.old_string === "string") {
                        action.detail = {
                            kind: "edit",
                            files: [buildEditDiff(String(block.input.file_path ?? ""), block.input.old_string, String(block.input.new_string ?? ""))],
                        };
                    } else if (block.name === "Write" && block.input && typeof block.input.content === "string") {
                        action.detail = {
                            kind: "edit",
                            files: [buildEditDiff(String(block.input.file_path ?? ""), "", block.input.content)],
                        };
                    } else if (block.name === "Skill" && block.input && typeof block.input.skill === "string") {
                        const args = typeof block.input.args === "string" ? block.input.args.trim() : "";
                        action.detail = { kind: "skill", name: block.input.skill, args: args !== "" ? args : undefined };
                    } else if (block.name === "AskUserQuestion" && Array.isArray(block.input?.questions)) {
                        action.detail = { kind: "ask", questions: askQuestions(block.input.questions) };
                    } else if (block.name === "ReportFindings") {
                        const findings = reportedFindings(block.input);
                        if (findings != null) {
                            action.findings = findings;
                        }
                    } else if (block.name === "Task" || block.name === "Agent") {
                        const subagent = subagentCall(block.input, block.id);
                        if (subagent != null) {
                            action.subagent = subagent;
                        }
                    }
                    // scratch fields (stripped before return): tool_use timestamp for duration, tool name for result
                    // routing, and the raw shell command, Bash or PowerShell (the target line shows the human description instead).
                    (action as any)._useTs = typeof rec.timestamp === "string" ? Date.parse(rec.timestamp) : NaN;
                    if (Number.isFinite((action as any)._useTs)) {
                        action.startedAt = (action as any)._useTs;
                    }
                    (action as any)._tool = block.name;
                    if (SHELL_TOOLS.has(block.name) && typeof block.input?.command === "string") {
                        (action as any)._command = block.input.command;
                        if (action.target.trim() !== "" && action.target.trim() !== block.input.command.trim()) {
                            action.command = block.input.command;
                        }
                        if (block.input.run_in_background === true && typeof block.id === "string") {
                            (action as any)._bgId = block.id;
                        }
                    }
                    entries.push(action);
                    if (typeof block.id === "string") {
                        // same object lives in entries and the map; a later tool_result mutates
                        // outcome/detail through the map reference and the entries copy updates with it
                        actionById.set(block.id, action);
                    }
                }
            }
            continue;
        }
        if (rec.type === "user") {
            if (rec.isMeta === true) {
                // a message from another session that reached this one idle: written as a meta record, with the
                // origin a queued one carries. Any other meta record (the idle notice among them) is for the model
                const fromAgent = rec.origin?.kind === "peer" ? agentMessage(rec.origin, null) : null;
                if (fromAgent != null) {
                    entries.push(fromAgent);
                }
                continue;
            }
            if (rec.isCompactSummary === true) {
                const raw = rec?.message?.content;
                const summary =
                    typeof raw === "string"
                        ? raw
                        : Array.isArray(raw)
                          ? raw
                                .filter((b: any) => b?.type === "text")
                                .map((b: any) => b.text)
                                .join("\n")
                          : "";
                const text = compactSummaryText(summary);
                mergeCompaction(entries, text !== "" ? { summary: text } : {});
                continue;
            }
            const content = rec?.message?.content;
            if (typeof content === "string") {
                const note = parseTaskNotification(content);
                if (note != null) {
                    entries.push(note);
                } else if (isLocalOutput(content)) {
                    // a slash command's output ("Compacted …", with raw ANSI): it goes on its command, never a bubble
                    attachLocalOutput(entries, content);
                } else if (BASH_INPUT.test(content)) {
                    entries.push({
                        kind: "command",
                        name: "!",
                        args: unescapeBashText(BASH_INPUT.exec(content)![1].trim()),
                    });
                } else if (BASH_STDOUT.test(content) || BASH_STDERR.test(content)) {
                    // it goes on its command; one whose command is not in the lines read is dropped, never a bubble
                    const last = entries[entries.length - 1];
                    if (last?.kind === "command" && last.name === "!" && last.shell == null) {
                        const output = bashOutput(BASH_STDOUT.exec(content)?.[1] ?? "");
                        last.shell = {
                            output: output === BASH_NO_OUTPUT ? "" : output,
                            error: bashOutput(BASH_STDERR.exec(content)?.[1] ?? ""),
                        };
                    }
                } else if (isInterrupted(content)) {
                    entries.push({ kind: "interrupted" });
                } else {
                    const cmd = parseCommand(content);
                    if (cmd != null) {
                        entries.push({ kind: "command", ...cmd });
                    } else if (content.trim() !== "") {
                        entries.push({ kind: "user", text: content, ...tag });
                    }
                }
                continue;
            }
            if (!Array.isArray(content)) {
                continue;
            }
            // a pasted image rides in the same record as the prompt's text: it goes on that prompt, or is one alone
            const images = content.flatMap((b: any) =>
                b?.type === "image" && b.source?.type === "base64" && typeof b.source.data === "string"
                    ? [`data:${b.source.media_type ?? "image/png"};base64,${b.source.data}`]
                    : []
            );
            let prompt: { kind: "user"; text: string; images?: string[]; uuid?: string; at?: number } | undefined;
            for (const block of content) {
                if (block?.type === "text" && typeof block.text === "string" && block.text.trim() !== "") {
                    if (isInterrupted(block.text)) {
                        entries.push({ kind: "interrupted" });
                    } else {
                        prompt = { kind: "user", text: block.text, ...tag };
                        entries.push(prompt);
                    }
                    continue;
                }
                if (block?.type !== "tool_result" || typeof block.tool_use_id !== "string") {
                    continue;
                }
                const sent = sentById.get(block.tool_use_id);
                if (sent?.peer != null) {
                    const said = toolResultText(block.content);
                    if (block.is_error === true || SEND_REFUSED.test(said)) {
                        sent.peer.failed = true;
                    } else if (SEND_RESUMED.test(said)) {
                        sent.peer.subagent = true;
                    }
                }
                const action = actionById.get(block.tool_use_id);
                if (action == null) {
                    continue;
                }
                const body = toolResultText(block.content);
                const tool = (action as any)._tool as string | undefined;
                // a refused command reads as blocked, not ran: it never started, and it is no failure of the work
                const shell = tool != null && SHELL_TOOLS.has(tool);
                const blocked = shell && block.is_error === true && bashNeverRan(body);
                if (blocked) {
                    action.verb = "blocked";
                }
                if (tool === "Grep" && body) {
                    const matches = parseGrep(body);
                    action.detail = { kind: "grep", matches };
                    action.summary = `${matches.length} match${matches.length === 1 ? "" : "es"}`;
                } else if ((tool === "Read" || tool === "Glob") && body) {
                    const { snippet, truncated } = sliceRead(body, READ_MODAL_MAX_LINES);
                    action.detail = { kind: "read", snippet, truncated };
                    action.summary = `${body.split("\n").length} lines`;
                } else if ((tool === "WebSearch" || tool === "WebFetch") && body && block.is_error !== true) {
                    const web = tool === "WebSearch" ? parseWebSearch(body) : parseWebFetch(body);
                    // a result with neither links nor words has nothing to open to
                    if (web.links.length > 0 || web.text !== "") {
                        action.detail = { kind: "web", ...web };
                    }
                    if (web.links.length > 0) {
                        action.summary = `${web.links.length} link${web.links.length === 1 ? "" : "s"}`;
                    }
                } else if (shell && body) {
                    // a foreground command Claude Code moved to the background at its timeout comes back through a
                    // <task-notification> like one started with run_in_background: its record names the task
                    if (typeof rec.toolUseResult?.backgroundTaskId === "string") {
                        (action as any)._bgId = block.tool_use_id;
                    }
                    action.detail = {
                        kind: "bash",
                        command: (action as any)._command,
                        output: body,
                        exit: blocked ? null : block.is_error === true ? 1 : 0,
                        ...((action as any)._bgId != null ? { bgToolUseId: (action as any)._bgId } : {}),
                    };
                } else if (action.detail?.kind === "ask" && typeof rec.toolUseResult?.answers === "object") {
                    // the answers ride on the record, keyed by question text; a rejected call carries a string there
                    action.summary = answerAsk(action.detail.questions, rec.toolUseResult.answers ?? {});
                }
                const resTs = typeof rec.timestamp === "string" ? Date.parse(rec.timestamp) : NaN;
                const useTs = (action as any)._useTs as number;
                if (Number.isFinite(resTs) && Number.isFinite(useTs) && resTs >= useTs) {
                    action.durationMs = resTs - useTs;
                }
                // a result that landed is an outcome, whatever the tool: a tool with none is still running (inFlight)
                action.outcome = blocked ? "blocked" : block.is_error === true ? "fail" : "ok";
                // a failed call's error, as Chat's row says it after the verb ("Edit failed · String to replace not
                // found"); a command's output already says what went wrong
                const error = action.outcome === "fail" && !shell ? errorLine(body) : "";
                if (error !== "") {
                    action.note = error;
                }
            }
            if (images.length > 0) {
                if (prompt != null) {
                    prompt.images = images;
                } else if (!content.some((b: any) => b?.type === "tool_result")) {
                    entries.push({ kind: "user", text: "", images });
                }
            }
            continue;
        }
        // a /btw sent from Chat, which the arc mod answered with a fork of the session and wrote as a notice the model
        // never reads (stored as a system record of subtype informational): a /btw of yours, carrying its side answer
        const btw = rec.type === "system" && typeof rec.content === "string" ? parseBtwNotice(rec.content) : null;
        if (btw != null) {
            const { question, ...answer } = btw;
            entries.push({ kind: "command", name: "/btw", args: question, btw: answer });
            continue;
        }
        // the memory lint notice an older arc mod wrote inside arcterm, stored the same way: a system row the model never
        // read. Chat drew it as a card and no longer does (Setup's Memory tab holds the lint now), so it is left out.
        // Only a system record is skipped: the outside-arcterm lint row is a user one
        if (rec.type === "system" && typeof rec.content === "string" && parseMemlintNotice(rec.content) != null) {
            continue;
        }
        // a prompt a hook dropped before it reached the model (an arc @mention that went nowhere, another plugin's
        // refusal): Claude Code writes no user record for it, only this notice, so without it Chat showed the message as
        // sent and the agent as silent
        const dropped = rec.type === "system" ? droppedReason(rec) : null;
        if (dropped != null) {
            entries.push({ kind: "interrupted", dropped });
            continue;
        }
        if (rec.type === "system" && rec.subtype === "local_command" && typeof rec.content === "string") {
            if (isLocalOutput(rec.content)) {
                attachLocalOutput(entries, rec.content);
            } else {
                const cmd = parseCommand(rec.content);
                if (cmd != null) {
                    entries.push({ kind: "command", ...cmd });
                }
            }
            continue;
        }
        if (rec.type === "system" && rec.subtype === "compact_boundary") {
            const m = rec.compactMetadata ?? {};
            const patch: Partial<Extract<AgentEntry, { kind: "compaction" }>> = {};
            if (typeof m.trigger === "string") {
                patch.trigger = m.trigger;
            }
            if (typeof m.preTokens === "number") {
                patch.preTokens = m.preTokens;
            }
            if (typeof m.postTokens === "number") {
                patch.postTokens = m.postTokens;
            }
            mergeCompaction(entries, patch);
            continue;
        }
    }
    // strip private scratch fields so they never leak into the AgentEntry contract
    for (const e of entries) {
        if (e.kind === "action") {
            delete (e as any)._useTs;
            delete (e as any)._tool;
            delete (e as any)._command;
            delete (e as any)._bgId;
        }
    }
    return entries;
}

// "Task #3 created successfully: Patch the handler", what TaskCreate answers (pi's pi-tasks answers the same)
export const TASK_CREATED_RE = /^Task #(\d+) created successfully: (.+)$/;

function todoTasks(todos: unknown[]): CardTask[] {
    const tasks: CardTask[] = [];
    for (const todo of todos) {
        const t = todo as any;
        if (typeof t?.content !== "string") {
            continue;
        }
        tasks.push({ text: t.content, done: t.status === "completed" });
    }
    return tasks;
}

/** Pure: the card's task list from whichever of three lists the agent wrote last, or undefined if it wrote none: the
 *  LATEST TodoWrite tool_use (`completed` -> done, every other status not-done; malformed todos skipped, an empty list
 *  []); the TaskCreate / TaskUpdate tools, matched by task id (a TaskUpdate to `deleted` drops the task); or the latest
 *  ```arc-steps block in a reply (chatsteplist.ts: `[x]` done, a skipped `[-]` left out, every other not). */
export function extractTasks(lines: string[]): CardTask[] | undefined {
    let latest: CardTask[] | undefined;
    // the TaskCreate / TaskUpdate list, by task id in creation order; the subject each pending TaskCreate call asked for
    const byId = new Map<string, CardTask>();
    const creating = new Map<string, string>();
    // a copy, so a later TaskUpdate does not change a list already handed out
    const snapshot = (): CardTask[] => [...byId.values()].map((t) => ({ ...t }));
    for (const line of lines) {
        let rec: any;
        try {
            rec = JSON.parse(line);
        } catch {
            continue;
        }
        const content = rec?.message?.content;
        if (!Array.isArray(content)) {
            continue;
        }
        if (rec.type === "user") {
            for (const block of content) {
                const subject = block?.type === "tool_result" ? creating.get(block.tool_use_id) : undefined;
                if (subject == null) {
                    continue;
                }
                creating.delete(block.tool_use_id);
                const m = TASK_CREATED_RE.exec(toolResultText(block.content).trim());
                if (m != null && !byId.has(m[1])) {
                    byId.set(m[1], { text: subject !== "" ? subject : m[2].trim(), done: false });
                    latest = snapshot();
                }
            }
            continue;
        }
        if (rec.type !== "assistant") {
            continue;
        }
        for (const block of content) {
            if (block?.type === "text" && typeof block.text === "string") {
                const steps = lastStepsOf(block.text);
                if (steps != null) {
                    // a skipped step will never be done: counted, it would hold a finished list below its total
                    latest = steps
                        .filter((s) => s.state !== "skipped")
                        .map((s) => ({ text: s.text, done: s.state === "done" }));
                }
                continue;
            }
            if (block?.type !== "tool_use") {
                continue;
            }
            if (block.name === "TodoWrite" && Array.isArray(block.input?.todos)) {
                latest = todoTasks(block.input.todos);
            } else if (block.name === "TaskCreate" && typeof block.id === "string") {
                creating.set(block.id, typeof block.input?.subject === "string" ? block.input.subject.trim() : "");
            } else if (block.name === "TaskUpdate" && typeof block.input?.status === "string") {
                const id = String(block.input.taskId ?? "");
                const task = byId.get(id);
                if (task == null) {
                    continue;
                }
                if (block.input.status === "deleted") {
                    byId.delete(id);
                } else {
                    task.done = block.input.status === "completed";
                }
                latest = snapshot();
            }
        }
    }
    return latest;
}

/** Pure: the most recent ai-title in the transcript, or undefined. Claude Code emits multiple
 *  `{type:"ai-title", aiTitle}` records as the title is refined; the last one is current. */
export function extractAiTitle(lines: string[]): string | undefined {
    let title: string | undefined;
    for (const line of lines) {
        let rec: any;
        try {
            rec = JSON.parse(line);
        } catch {
            continue;
        }
        if (rec?.type === "ai-title" && typeof rec.aiTitle === "string" && rec.aiTitle.trim() !== "") {
            title = rec.aiTitle;
        }
    }
    return title;
}

export interface SubagentSpawn {
    toolUseId: string;
    subagentType: string;
    prompt: string;
    done: boolean;
    failed: boolean;
    // a background agent: its tool_result was only the launch ack, so it is done (and failed or not) when a
    // <task-notification> names it; until then its own transcript is all that says whether it ended
    async?: true;
    // a background agent whose notification says killed or stopped: the person or a session end stopped it, which is not
    // the failure a failed one is (done is true and failed false)
    stopped?: true;
    startMs?: number; // when the parent called it: its tool_use record's timestamp
}

// how claude answers the tool_use of an agent it starts in the background, before the agent has done anything: the
// result's text is a receipt, and its record's toolUseResult says the agent went async
const ASYNC_LAUNCH_RECEIPT = "Async agent launched successfully";

// a tool_result that is that ack: either mark is enough, since the receipt's wording is not ours to rely on
function isAsyncLaunchAck(block: any, rec: any): boolean {
    return (
        block.is_error !== true &&
        (rec?.toolUseResult?.isAsync === true ||
            rec?.toolUseResult?.status === "async_launched" ||
            toolResultText(block.content).startsWith(ASYNC_LAUNCH_RECEIPT))
    );
}

// Ends the background spawns the <task-notification>s in a record name. A completed one is a success, a failed one a
// failure, and a killed or stopped one is stopped; a "running" one ends nothing. A foreground spawn is ended by its
// tool_result alone, so a notification that names one changes nothing.
function endBackgroundSpawns(spawns: Map<string, SubagentSpawn>, rec: any): void {
    for (const text of notificationTexts(rec)) {
        for (const note of text.matchAll(/<task-notification>[^]*?<\/task-notification>/g)) {
            const toolUseId = /<tool-use-id>([^<]+)<\/tool-use-id>/.exec(note[0])?.[1]?.trim();
            const status = NOTIFIED_STATUS[/<status>([^<]+)<\/status>/.exec(note[0])?.[1]?.trim() ?? ""];
            const s = toolUseId ? spawns.get(toolUseId) : undefined;
            if (s?.async && status != null && status !== "running") {
                s.done = true;
                s.failed = status === "failed";
                if (status === "stopped") {
                    s.stopped = true;
                } else {
                    delete s.stopped;
                }
            }
        }
    }
}

/** Pure: Task/Agent tool_use blocks in a Claude transcript -> subagent spawns, each joined to its
 *  tool_result by tool_use_id (done + failed via is_error). A spawn with no matching result is still
 *  running (done=false), and so is a background one whose result was only its launch ack (async) until a
 *  <task-notification> naming its tool-use id ends it: completed is done, failed is failed, killed and stopped are stopped.
 *  Spawns keep first-seen order; non-Task tools are ignored. */
export function extractSubagentSpawns(lines: string[]): SubagentSpawn[] {
    const spawns = new Map<string, SubagentSpawn>();
    const order: string[] = [];
    for (const line of lines) {
        let rec: any;
        try {
            rec = JSON.parse(line);
        } catch {
            continue;
        }
        if (isRequestCopy(rec)) {
            continue;
        }
        const content = rec?.message?.content;
        for (const block of Array.isArray(content) ? content : []) {
            if (
                block?.type === "tool_use" &&
                (block.name === "Task" || block.name === "Agent") &&
                typeof block.id === "string"
            ) {
                const input = block.input ?? {};
                const ts = typeof rec.timestamp === "string" ? Date.parse(rec.timestamp) : NaN;
                spawns.set(block.id, {
                    toolUseId: block.id,
                    subagentType: typeof input.subagent_type === "string" ? input.subagent_type : "",
                    prompt: typeof input.prompt === "string" ? input.prompt : "",
                    done: false,
                    failed: false,
                    ...(Number.isFinite(ts) ? { startMs: ts } : {}),
                });
                order.push(block.id);
            } else if (block?.type === "tool_result" && typeof block.tool_use_id === "string") {
                const s = spawns.get(block.tool_use_id);
                if (s && isAsyncLaunchAck(block, rec)) {
                    s.async = true;
                } else if (s) {
                    s.done = true;
                    s.failed = block.is_error === true;
                }
            }
        }
        if (line.includes("<task-notification>")) {
            endBackgroundSpawns(spawns, rec);
        }
    }
    return order.map((id) => spawns.get(id)!);
}

/** Pure: a subagent's running call (from its listing) as the pending action its own transcript would draw, run through
 *  projectTranscript as one assistant tool_use record so it is named by the same verb, target and title code as a step
 *  row. Undefined for a call with no name, and for the handback, which the projection never draws. */
export function subagentCallEntry(call: SubagentLiveCall): AgentActionEntry | undefined {
    if (call.name == null || call.name === "") {
        return undefined;
    }
    const rec = {
        type: "assistant",
        ...(call.startedatms ? { timestamp: new Date(call.startedatms).toISOString() } : {}),
        message: { content: [{ type: "tool_use", id: "live", name: call.name, input: call.input ?? {} }] },
    };
    const entry = projectTranscript([JSON.stringify(rec)])[0];
    return entry?.kind === "action" ? entry : undefined;
}

export type BackgroundTaskStatus = "running" | "completed" | "failed" | "stopped";

/** One thing a Monitor reported: its notification's <event> body. */
export interface MonitorEvent {
    ts?: number; // when it was delivered: its record's timestamp
    lines: string[]; // its text, a line each
}

export interface BackgroundTask {
    toolUseId: string;
    taskId?: string;
    label: string;
    command?: string;
    status: BackgroundTaskStatus;
    outputFile?: string; // where Claude Code writes the command's output, from its start result or its notification
    monitor?: true; // a Monitor, which only watches, not a shell command
    startMs?: number; // when the agent ran the command: its tool_use record's timestamp
    endMs?: number; // when it ended: the first notification that gave it an end status
    // a Monitor only
    timeoutMs?: number; // how long it runs before it expires, from its start result
    persistent?: boolean; // it never expires, from its start result
    events?: MonitorEvent[]; // what it has reported so far, oldest first; empty until it reports
}

/** Pure: when a Monitor expires, or null for a shell task, a persistent Monitor, or one whose start or timeout is not
 *  known. */
export function monitorExpiresAt(
    t: Pick<BackgroundTask, "monitor" | "persistent" | "startMs" | "timeoutMs">
): number | null {
    if (!t.monitor || t.persistent || t.startMs == null || t.timeoutMs == null) {
        return null;
    }
    return t.startMs + t.timeoutMs;
}

/** Pure: the tasks of an agent still running, which ending its process would end too. */
export function runningBackgroundTasks(tasks: BackgroundTask[] | undefined): BackgroundTask[] {
    return (tasks ?? []).filter((t) => t.status === "running");
}

// the shell tools that take run_in_background (PowerShell is Claude Code's Windows shell tool)
const SHELL_TOOLS = new Set(["Bash", "PowerShell"]);

// a start result opens with it; a foreground command whose output only quotes one (a grep of a transcript) is no task
const BG_ID_TEXT = /^\s*Command running in background with ID: ([A-Za-z0-9_-]+)/;
// a Monitor's start result: "Monitor started (task <id>, expires in 30m…"
const MONITOR_ID_TEXT = /Monitor started \(task ([A-Za-z0-9_-]+)/;
// a Monitor's expiry comes as one of its events, which name only its task id and carry no status
const MONITOR_EXPIRED = /<event>\s*\[Monitor expired\b/;
// the start result's "Output is being written to: <path>. You will be notified…"; the path runs to the sentence's end
const BG_OUTPUT_TEXT = /Output is being written to: (.+?)\.(?:\s|$)/;

// <task-notification> status -> ours; "killed" and "stopped" are the same thing to the reader
const NOTIFIED_STATUS: Record<string, BackgroundTaskStatus> = {
    running: "running",
    completed: "completed",
    failed: "failed",
    killed: "stopped",
    stopped: "stopped",
};

// A notification can arrive as a user message, a queue-operation's content or a queued-command attachment, so
// every string in the record that carries the tag is read rather than one known field.
function notificationTexts(rec: any): string[] {
    const out: string[] = [];
    const visit = (v: any, depth: number): void => {
        if (typeof v === "string") {
            if (v.includes("<task-notification>")) {
                out.push(v);
            }
            return;
        }
        if (depth >= 5 || v == null || typeof v !== "object") {
            return;
        }
        for (const k of Object.keys(v)) {
            visit(v[k], depth + 1);
        }
    };
    visit(rec, 0);
    return out;
}

// a Monitor's event: a notification for a task id with an <event> body and no status. Its expiry notice is one too,
// but it ends the Monitor and reports nothing from it.
function monitorEventOf(text: string): { id: string; body: string } | undefined {
    if (text.includes("<status>") || MONITOR_EXPIRED.test(text)) {
        return undefined;
    }
    const id = /<task-id>([^<]+)<\/task-id>/.exec(text)?.[1]?.trim();
    const body = /<event>([^]*?)<\/event>/.exec(text)?.[1]?.trim();
    return id && body !== undefined ? { id, body } : undefined;
}

/** Pure: the shell (Bash/PowerShell) commands a Claude transcript ran in the background — started with
 *  run_in_background, or a foreground command auto-backgrounded at its timeout (its result carries a
 *  backgroundTaskId) — and the Monitors it armed (a task once its result names the task id), each with the
 *  status its <task-notification> (joined by tool-use-id), a Monitor's expiry notice or a later TaskStop/KillShell
 *  gave it. Unresolved tasks stay "running"; the caller decides what that means for a session that is no longer
 *  live. First-seen order. Background subagents are left to extractSubagentSpawns.
 *
 *  A Monitor also carries its timeout and what it reported: its events are its status-less notifications, each
 *  written as an enqueue and then as a user record or a queued_command attachment, so a copy counts only when no
 *  enqueue of the same body is waiting for it. A Monitor past its timeout writes no record, so with `now` a
 *  running one that is past its expiry reads stopped at the expiry; without it the clock is not consulted.
 *
 *  A Monitor's start result names no output file, and only its end notification does, so with `tasksDir` (the
 *  session's Claude Code tasks folder, GetAgentTranscriptCommand's TasksDir) a Monitor with a task id and no file yet
 *  reads `<tasksDir>/<task id>.output`, where Claude Code writes it while it runs. */
export function extractBackgroundTasks(
    lines: string[],
    opts: { now?: number; tasksDir?: string } = {}
): BackgroundTask[] {
    const calls = new Map<string, { label: string; command?: string; ts: number; monitor: boolean }>();
    const tasks = new Map<string, BackgroundTask>();
    const byTaskId = new Map<string, BackgroundTask>();
    // per Monitor task id, the enqueued event bodies whose copy is still to come
    const pendingEvents = new Map<string, string[]>();
    const startTask = (toolUseId: string): BackgroundTask | undefined => {
        const existing = tasks.get(toolUseId);
        const call = calls.get(toolUseId);
        if (existing || !call) {
            return existing;
        }
        const t: BackgroundTask = { toolUseId, label: call.label, status: "running" };
        if (call.command !== undefined) {
            t.command = call.command;
        }
        if (!Number.isNaN(call.ts)) {
            t.startMs = call.ts;
        }
        if (call.monitor) {
            t.monitor = true;
            t.events = [];
        }
        tasks.set(toolUseId, t);
        return t;
    };
    const addMonitorEvent = (task: BackgroundTask | undefined, body: string, rec: any, ts: number): void => {
        if (!task?.monitor || !task.taskId) {
            return;
        }
        const pending = pendingEvents.get(task.taskId) ?? [];
        if (rec?.type === "queue-operation") {
            pendingEvents.set(task.taskId, [...pending, body]);
        } else {
            const copyOf = pending.indexOf(body);
            if (copyOf >= 0) {
                pending.splice(copyOf, 1);
                return;
            }
        }
        task.events!.push({ ...(Number.isNaN(ts) ? {} : { ts }), lines: body.split(/\r?\n/) });
    };
    for (const line of lines) {
        let rec: any;
        try {
            rec = JSON.parse(line);
        } catch {
            continue;
        }
        if (isRequestCopy(rec)) {
            continue;
        }
        const ts = typeof rec?.timestamp === "string" ? Date.parse(rec.timestamp) : NaN;
        const content = rec?.message?.content;
        if (Array.isArray(content)) {
            for (const block of content) {
                if (block?.type === "tool_use" && typeof block.id === "string") {
                    const input = block.input ?? {};
                    if (SHELL_TOOLS.has(block.name) || block.name === "Monitor") {
                        const command = typeof input.command === "string" ? input.command : undefined;
                        const desc = typeof input.description === "string" ? input.description.trim() : "";
                        const monitor = block.name === "Monitor";
                        calls.set(block.id, { label: desc || command || "background command", command, ts, monitor });
                        if (input.run_in_background === true) {
                            startTask(block.id);
                        }
                    } else if (block.name === "TaskStop" || block.name === "KillShell") {
                        const id = typeof input.task_id === "string" ? input.task_id : input.shell_id;
                        const t = typeof id === "string" ? byTaskId.get(id) : undefined;
                        if (t) {
                            t.status = "stopped";
                        }
                    }
                } else if (block?.type === "tool_result" && typeof block.tool_use_id === "string") {
                    const call = calls.get(block.tool_use_id);
                    if (!call) {
                        continue;
                    }
                    const fromRecord = call.monitor ? rec?.toolUseResult?.taskId : rec?.toolUseResult?.backgroundTaskId;
                    const taskId =
                        typeof fromRecord === "string"
                            ? fromRecord
                            : (call.monitor ? MONITOR_ID_TEXT : BG_ID_TEXT).exec(toolResultText(block.content))?.[1];
                    if (taskId) {
                        const t = startTask(block.tool_use_id)!;
                        t.taskId = taskId;
                        byTaskId.set(taskId, t);
                        if (call.monitor && typeof rec?.toolUseResult?.timeoutMs === "number") {
                            t.timeoutMs = rec.toolUseResult.timeoutMs;
                            t.persistent = rec.toolUseResult.persistent === true;
                        }
                        const outputFile = BG_OUTPUT_TEXT.exec(toolResultText(block.content))?.[1]?.trim();
                        if (outputFile) {
                            t.outputFile = outputFile;
                        }
                    } else if (block.is_error === true) {
                        // refused before it started (a hook's deny, a bad input): it never ran
                        tasks.delete(block.tool_use_id);
                    }
                }
            }
        }
        if (line.includes("<task-notification>")) {
            for (const text of notificationTexts(rec)) {
                const event = monitorEventOf(text);
                if (event) {
                    addMonitorEvent(byTaskId.get(event.id), event.body, rec, ts);
                    continue;
                }
                const toolUseId = /<tool-use-id>([^<]+)<\/tool-use-id>/.exec(text)?.[1]?.trim();
                const status =
                    NOTIFIED_STATUS[/<status>([^<]+)<\/status>/.exec(text)?.[1]?.trim() ?? ""] ??
                    (MONITOR_EXPIRED.test(text) ? "stopped" : undefined);
                const outputFile = /<output-file>([^<]+)<\/output-file>/.exec(text)?.[1]?.trim();
                // a resumed session's orphan summary carries no tool-use-id, only one <task-id> per unfinished task
                const targets = toolUseId
                    ? [tasks.get(toolUseId)]
                    : [...text.matchAll(/<task-id>([^<]+)<\/task-id>/g)].map((m) => byTaskId.get(m[1].trim()));
                for (const t of targets) {
                    if (t && status) {
                        t.status = status;
                        // one notification is written several times (queued, then dequeued): the earliest is the end
                        if (status !== "running" && !Number.isNaN(ts) && (t.endMs == null || ts < t.endMs)) {
                            t.endMs = ts;
                        }
                    }
                    if (t && outputFile) {
                        t.outputFile = outputFile;
                    }
                }
            }
        }
    }
    if (opts.tasksDir) {
        // the folder's own separator, so the path reads like the ones Claude Code prints
        const sep = opts.tasksDir.includes("\\") ? "\\" : "/";
        const dir = opts.tasksDir.replace(/[\\/]+$/, "");
        for (const t of tasks.values()) {
            if (t.monitor && t.taskId && t.outputFile == null) {
                t.outputFile = `${dir}${sep}${t.taskId}.output`;
            }
        }
    }
    if (opts.now != null) {
        for (const t of tasks.values()) {
            const expires = t.status === "running" ? monitorExpiresAt(t) : null;
            if (expires != null && opts.now >= expires) {
                t.status = "stopped";
                t.endMs = expires;
            }
        }
    }
    return [...tasks.values()];
}
