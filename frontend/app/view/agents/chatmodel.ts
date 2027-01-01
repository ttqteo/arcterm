// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The conversation of a Claude agent as chat draws it: your messages as bubbles, the agent's prose and the work between
// two pieces of it as one group behind its avatar, and a prompt arcterm typed (a run's launch prompt, a wake, a message
// from another agent) as a card of its own naming who sent it, never as something you said. Built on groupCompact
// (compacttimeline.ts), so a stretch of tools folds into one "Worked for 38s · 5 tools" line and a file edited many
// times into one `+a −d` count exactly as the compact view does. Pure; chatview.tsx draws it.
//
// The prompts are recognized by their opening, with the arc view mod's own readers (claude/arc-view-mod/hooks, pure and
// import-free), so the engine's wording is pinned once, by the fixtures in that mod's testdata.

import {
    cardHeader,
    parseRunPrompt,
    parseStreamPrompt,
    pointerPath,
    type Card,
} from "../../../../claude/arc-view-mod/hooks/prompt-core";
import { parseWake, recapLine, wakeSummary, type Wake } from "../../../../claude/arc-view-mod/hooks/wake-core";
import type {
    AgentActionEntry,
    AgentEntry,
    AgentState,
    AskQuestionDetail,
    BtwAnswer,
    ShellResult,
} from "./agentsviewmodel";
import {
    agentAnswerOf,
    agentSendOf,
    answerFileOf,
    readText,
    samePath,
    type AgentAnswer,
    type AgentSend,
} from "./chatagentsend";
import { boardDrawAnchor } from "./chatboard";
import { councilStartAnchor, type CouncilAnchor } from "./chatcouncil";
import { isDocReviewAsk } from "./chatdocreview";
import { isHandoffAsk } from "./chathandoff";
import { sentSleepRuns, sentSwitch, SWITCH_NOTE } from "./chatinitiative";
import { pickOf } from "./chatpicks";
import { runStartAnchor, type RunAnchor } from "./chatruncards";
import { runShell, runStatus } from "./chatsleepbash";
import {
    pairReviewer,
    REVIEW_LANG,
    splitReviewBlocks,
    verdictFromFindings,
    type ReviewerCall,
    type Verdict,
} from "./chatverdict";
import { groupCompact, workOf, type CompactItem, type WorkItem } from "./compacttimeline";
import { pairEnvelopeText, parsePairRelay, type PairRelay } from "./pairrelay";
import { commandIsSkill, opensPanel } from "./slashcommands";
import type { TurnStats } from "./transcriptprojection";

/** One piece of what the agent did between two of your messages. */
export type AgentPart =
    // `uuid`: the transcript record the prose came from, which Fork from here cuts at. `live`: a reply still being
    // written, which the transcript does not hold yet (chatlive.ts)
    // `at`: UnixMilli of the record, when it carried a timestamp (the row under the text says how long ago)
    | { kind: "prose"; text: string; uuid?: string; at?: number; live?: true }
    | { kind: "work"; work: WorkItem }
    // Five moments Chat draws as cards of their own (chatverdict.ts, chathandoff.ts, chatruncards.ts, chatcouncil.ts,
    // chatdocreview.ts); each `key` is `<kind>:<entry index>` of the message or call it came from, so it holds as entries
    // append. A reviewer's verdict: an ```arc-review block cut out of a reply, or a `ReportFindings` call (`reviewer`: the
    // Agent / Task call a block judges, when one pairs; `live`: its reply is still being written, as for prose)
    | { kind: "verdict"; key: string; verdict: Verdict; reviewer?: ReviewerCall; live?: true }
    // the plan handoff: an AskUserQuestion with the header `Handoff`, answered or not (`question.picked` / `typed`)
    | { kind: "handoff"; key: string; question: AskQuestionDetail }
    // a `wsh runs start` call's run: where that run's card sits (the call itself stays a tool line in the work before it)
    | { kind: "runstart"; key: string; anchor: RunAnchor }
    // a `wsh council start` call's council: where its card or row sits (the call itself stays a tool line before it)
    | { kind: "councilstart"; key: string; anchor: CouncilAnchor }
    // a Doc review: an AskUserQuestion `isDocReviewAsk` reads, answered or not (`question.picked` / `typed`)
    | { kind: "docreview"; key: string; question: AskQuestionDetail }
    // any other AskUserQuestion: its questions and what you answered (`picked` / `typed` on each), drawn as a card of its
    // own rather than folded into the tools around it. `ended`: the call has its result, answered or turned down; one
    // still waiting is the dock's (chatpane.tsx ChatAsk)
    | { kind: "ask"; key: string; questions: AskQuestionDetail[]; ended: boolean }
    // a `wsh board draw` call and the board it names, as the call spells it: it draws nothing where it is (the call stays a
    // tool line), the turn ends in one card per board (chatboard.ts boardsDrawn, chatboardcard.tsx)
    | { kind: "boarddraw"; key: string; board: string }
    // a message this agent sent another with `wsh agents send`, after the call (which stays a tool line), and the answer
    // a `--wait` or a `wsh agents read` brought back, after the call or the Read that holds it (chatagentsend.ts)
    | { kind: "agentsend"; key: string; send: AgentSend }
    | { kind: "agentanswer"; key: string; answer: AgentAnswer };

/** A slash command or skill you sent, as its pill draws it: `name` has no leading `/`, `args` is what followed it ("" for
 *  none), `isSkill` is what `commandIsSkill` made of it (purple pill) rather than a built-in (accent pill). */
export type SlashCommandParts = { name: string; args: string; isSkill: boolean };

/** Who sent a prompt arcterm typed into the session. */
export type SentFrom = "run" | "cockpit";

/** What stands between two agent groups without being said by either: a compaction, an interruption, a finished task. */
export type ChatMarker = Extract<CompactItem, { kind: "compaction" | "interrupted" | "notification" }>;

/** Pure: whether an item is a notice that set the agent working: a finished background task, or a message another
 *  session sent. A message this agent sent (SendMessage) sits inside its own turn. */
export function wakesAgent(item: ChatItem): boolean {
    return item.kind === "marker" && item.item.kind === "notification" && item.item.peer?.dir !== "out";
}

export type ChatItem =
    // a message you typed; `images` is what you pasted with it (data URLs), left off when there were none; `uuid` the
    // transcript record it came from, which Fork from here cuts at; `chunk` the initiative chunk the message moved the agent
    // to (its switched result line, chatinitiative.ts sentSwitch), drawn as a divider over it
    | {
          kind: "you";
          key: string;
          text: string;
          images?: string[];
          uuid?: string;
          // when it was sent (UnixMilli), when its record carried a timestamp
          at?: number;
          chunk?: { n: number; label: string };
          // the message is arcterm's SWITCH_NOTE behind a switched line: the band sent it, not you
          switchNote?: true;
      }
    // a slash command or skill you typed, as "/name args" (check with `"command" in item`), or a bash-mode command, which
    // reads "! cmd"; `shell` is what it printed once that lands. `terminal`: a panel only Claude Code's own screen drew
    // (/config, /usage…), which left nothing here to show. `btw`: a /btw's side answer (an old transcript's notice)
    // `slash`: the same slash command or skill split for the pill that draws it (commandbadge.tsx): its name without the
    // `/`, its args, and whether it is a skill (commandIsSkill); `command` stays its copy text. A `!` command and a /btw
    // have none: their cards draw no pill
    // `asleep`: a `!` command that ran while the agent slept and rode the message after it (chatsleepbash.ts), the
    // status line it ended with. `lost`: a `!` command arcterm's restart cut short, which the transcript never got
    // (chatlostbash.ts), the note saying so
    // `sideChat`: the one-line link to the side chat a /btw started (chatbtwlink.ts), drawn where it was typed; it is not
    // in the transcript, so no turn begins or ends at it
    | {
          kind: "you";
          key: string;
          command: string;
          slash?: SlashCommandParts;
          shell?: ShellResult;
          terminal?: true;
          btw?: BtwAnswer;
          asleep?: string;
          lost?: string;
          sideChat?: { chatId: string; question: string };
      }
    // a prompt arcterm typed: `header` names it, `lines` are its fields as "label value" and its body (at most SENT_LINES);
    // `tabId` the tab of the agent that sent it with `wsh agents send`, which the card opens. Such a message also carries
    // `markdown`, its whole text as the agent wrote it, which the card draws in place of `lines` (the tab is the head's link)
    // a pair's prompt (pairrelay.ts) carries `relay`, what it holds, which the card draws in place of `lines`
    // `uuid`: the transcript record it came from, which a /btw's link is placed after (chatbtwlink.ts)
    | {
          kind: "sent";
          key: string;
          from: SentFrom;
          header: string;
          lines: string[];
          tabId?: string;
          markdown?: string;
          relay?: PairRelay;
          uuid?: string;
      }
    // everything the agent said and did between two of the items around it
    | { kind: "agent"; key: string; parts: AgentPart[] }
    | { kind: "marker"; key: string; item: ChatMarker };

/** The most lines a sent card carries. */
export const SENT_LINES = 6;

/** Header of the card for a launch prompt too long for a command line, which reached the session as a pointer to a file. */
const POINTER_HEADER = "run prompt · from a file";

/** Header of the card for a pair's prompt, kept for one the pair's parser cannot read. */
const PAIR_HEADER = "message · from arcterm pair";

// a key is the first entry's index (entries are append-only, so it never changes as the transcript grows), prefixed by
// the item's kind so a glance at a key says what it is
function keyOf(kind: ChatItem["kind"], index: number): string {
    return `${kind}:${index}`;
}

function cardLines(card: Card): string[] {
    return [...card.fields.map((f) => `${f.label} ${f.value}`), ...card.body].slice(0, SENT_LINES);
}

// a wake draws as one line per event, what passed unverified, and the recaps it folds away, as its row in the TUI does
function wakeLines(wake: Wake): string[] {
    return [
        ...wake.events.map((e) => e.headline),
        ...wake.caveats.map((c) => `unverified ${c}`),
        ...(wake.recaps > 0 ? [recapLine(wake.recaps)] : []),
    ].slice(0, SENT_LINES);
}

type Sent = {
    from: SentFrom;
    header: string;
    lines: string[];
    tabId?: string;
    markdown?: string;
    relay?: PairRelay;
};

// the tab of the agent a `wsh agents send` message came from, or undefined for any other prompt
function senderTab(card: Card): string | undefined {
    return card.role === "message" ? card.fields.find((f) => f.label === "tab")?.value : undefined;
}

// a `wsh agents send` message's own text, whole and as written: everything under its one-line `[Message from agent …]`
// opening (prompt-core.ts MESSAGE), its blank lines kept, so its paragraphs, lists and code read as Markdown
function messageText(prompt: string): string {
    const nl = prompt.indexOf("\n");
    return nl < 0 ? "" : prompt.slice(nl + 1).trim();
}

// what arcterm typed, or null for text a person wrote. The text is trimmed to be read only: a trailing newline must not
// hide a line the parsers anchor to its end, and the bubble keeps the text as it was.
function readSent(text: string): Sent | null {
    const t = text.trim();
    const run = parseRunPrompt(t);
    if (run != null) {
        return { from: "run", header: cardHeader(run), lines: cardLines(run) };
    }
    const file = pointerPath(t);
    if (file != null) {
        return { from: "run", header: POINTER_HEADER, lines: [file] };
    }
    const wake = parseWake(t);
    if (wake != null) {
        return { from: "cockpit", header: wakeSummary(wake), lines: wakeLines(wake) };
    }
    // what arcterm's pair relays: the sender's turn whole (pairrelay.ts), or, for a text it cannot read, the text whole
    const pair = pairEnvelopeText(t);
    if (pair != null) {
        const relay = parsePairRelay(pair);
        return relay != null
            ? { from: "cockpit", header: PAIR_HEADER, lines: [], relay }
            : { from: "cockpit", header: PAIR_HEADER, lines: [], markdown: pair.trim() };
    }
    const sent = parseStreamPrompt(t);
    if (sent != null && !isBrainstormLineOfYours(sent)) {
        const tabId = senderTab(sent);
        return {
            from: "cockpit",
            header: cardHeader(sent),
            lines: cardLines(sent),
            ...(tabId != null ? { tabId, markdown: messageText(t) } : {}),
        };
    }
    return null;
}

// The three `brainstorm:` lines wavesrv sends by itself (pkg/brainstormcheck: the judge's result, its failure, the builder
// check's questions). They have no send record, and nothing in Chat's own box or cards can produce them.
const SERVER_BRAINSTORM_LINE = /^(?:judged |judge failed:|builder questions )/;

// A `brainstorm: …` line is your message in Chat, unlike in Claude Code's own transcript, where the view mod draws it as a
// card: the cards and the box send these lines (confirm, check, run <id>, a builder's answer…), and Chat judges one by its
// send record (chatbrainstormwire.ts answerMessages offers `you` items to pairAnswers). A paired line is hidden or folded
// into its ✓ row; an unpaired one is the user's own words, a bubble.
function isBrainstormLineOfYours(card: Card): boolean {
    return card.role === "brainstorm" && !SERVER_BRAINSTORM_LINE.test(card.body[0] ?? "");
}

// "/review PR #402"; a skill's name carries no slash of its own, a slash command's does
function commandText(c: { name: string; args?: string; isSkill?: boolean }): string {
    const name = c.isSkill ? `/${c.name}` : c.name;
    return c.args ? `${name} ${c.args}` : name;
}

// a panel's closing line ("Config dialog dismissed", "Theme picker dismissed"): it says nothing a reader needs
const DISMISSED = /^[^\n]* dismissed$/;

/** Pure: the pill's parts of a command given as the transcript names it: Claude's name carries the `/` (`/compact`), a pi
 *  skill's has none (and `isSkill` says what it is). The pending copy of a bare panel command (chatpane.tsx) reads its
 *  `/theme` through this too, so it wears the pill its row will. */
export function slashParts(name: string, args?: string, isSkill?: boolean): SlashCommandParts {
    return {
        name: name.startsWith("/") ? name.slice(1) : name,
        args: args ?? "",
        isSkill: commandIsSkill(name, isSkill),
    };
}

// the pill's parts of a slash command or skill, or undefined for the two that draw no pill: a bash-mode `!` command (a
// shell card) and a /btw with its side answer (its own card)
function slashOf(c: Extract<CompactItem, { kind: "command" }>): SlashCommandParts | undefined {
    return c.name === "!" || c.btw != null ? undefined : slashParts(c.name, c.args, c.isSkill);
}

// a command as your side of chat: what it printed under it, or, for a panel that printed nothing but its closing line,
// a mark that it opened on Claude Code's own screen
function commandItem(c: Extract<CompactItem, { kind: "command" }>): Extract<ChatItem, { kind: "you" }> {
    const key = keyOf("you", c.index);
    const command = commandText(c);
    const slash = slashOf(c);
    const shell = c.shell;
    const said = shell != null && (shell.error !== "" || !DISMISSED.test(shell.output));
    if (!c.isSkill && c.name.startsWith("/") && !said && opensPanel(c.name.slice(1))) {
        return { kind: "you", key, command, ...(slash != null ? { slash } : {}), terminal: true };
    }
    return {
        kind: "you",
        key,
        command,
        ...(slash != null ? { slash } : {}),
        ...(shell != null ? { shell } : {}),
        ...(c.btw != null ? { btw: c.btw } : {}),
    };
}

// the transcript record a message of yours or a reply came from: a timeline item holds its entry's index, not its uuid
function recordUuid(entry: AgentEntry | undefined): string | undefined {
    return entry != null && (entry.kind === "user" || entry.kind === "message") ? entry.uuid : undefined;
}

// when that record was written, as `{ at }` to spread into the item, or nothing when it carried no timestamp
function recordAt(entry: AgentEntry | undefined): { at?: number } {
    const at = entry != null && (entry.kind === "user" || entry.kind === "message") ? entry.at : undefined;
    return at != null ? { at } : {};
}

// What a tool call is to Chat when it is more than a tool line: the review a `ReportFindings` call reports, the plan
// handoff, a Doc review ask, any other ask, a run `wsh runs start` began, a council `wsh council start` began, or a board
// a `wsh board draw` call drew on.
type Moment =
    | { kind: "verdict"; verdict: Verdict }
    | { kind: "handoff"; question: AskQuestionDetail }
    | { kind: "docreview"; question: AskQuestionDetail }
    | { kind: "ask"; questions: AskQuestionDetail[]; ended: boolean }
    | { kind: "runstart"; anchor: RunAnchor }
    | { kind: "councilstart"; anchor: CouncilAnchor }
    | { kind: "boarddraw"; board: string };

function momentOf(action: AgentActionEntry): Moment | null {
    if (action.findings != null) {
        const verdict = verdictFromFindings({ findings: action.findings });
        return verdict != null ? { kind: "verdict", verdict } : null;
    }
    const detail = action.detail;
    if (detail?.kind === "ask") {
        if (isHandoffAsk(detail.questions)) {
            return { kind: "handoff", question: detail.questions[0] };
        }
        if (isDocReviewAsk(detail.questions)) {
            return { kind: "docreview", question: detail.questions[0] };
        }
        return detail.questions.length > 0
            ? { kind: "ask", questions: detail.questions, ended: action.outcome != null }
            : null;
    }
    if (detail?.kind === "bash") {
        const command = detail.command ?? "";
        const run = runStartAnchor(command, detail.output);
        if (run != null) {
            return { kind: "runstart", anchor: run };
        }
        const council = councilStartAnchor(command, detail.output);
        if (council != null) {
            return { kind: "councilstart", anchor: council };
        }
    }
    // a draw waits for the drawer, so the call is mostly seen while it runs, with no result and so no detail yet
    const board = boardDrawAnchor(action);
    return board != null ? { kind: "boarddraw", board: board.board } : null;
}

type VerdictPart = Extract<AgentPart, { kind: "verdict" }>;

// the last item that matches, or null (the lib this repo compiles against has no findLast)
function lastOf<T>(items: readonly T[], match: (t: T) => boolean): T | null {
    for (let i = items.length - 1; i >= 0; i--) {
        if (match(items[i])) {
            return items[i];
        }
    }
    return null;
}

/**
 * Pure: the transcript as chat items. Every agent-side item (a message, a stretch of tools) between two of your
 * messages, a sent card or a marker joins one group; a marker splits the agent's side in two, since it is a point in the
 * conversation of its own.
 *
 * A group is cut at six moments, each a part of its own: a reply holding an ```arc-review block (the prose before and
 * after it kept as parts), a `ReportFindings` call, a `Handoff` ask, a Doc review ask and any other ask (all cut out of the
 * stretch of tools they sit in, no tool line left for them), and a `wsh runs start` or `wsh council start` call whose output names a
 * run or a council (the stretch is split after the call, which stays a tool line). A `wsh board draw` call cuts nothing:
 * it adds a `boarddraw` part before its stretch and stays a tool line in it.
 */
export function chatItems(entries: AgentEntry[]): ChatItem[] {
    const out: ChatItem[] = [];
    let group: Extract<ChatItem, { kind: "agent" }> | null = null;
    // the Agent / Task calls of the group so far, which a reply's review block pairs with; a block is paired once the
    // group is complete, since the call it names may come after it
    let calls: ReviewerCall[] = [];
    const unpaired: { part: VerdictPart; blockIndex: number; calls: ReviewerCall[] }[] = [];
    // the files the conversation wrote (Write), the latest last, whose text a `wsh agents send --file` sent
    const written: { path: string; text: string }[] = [];
    // the output files of `wsh agents send --wait` and `wsh agents read` calls run in the background: the Read of one
    // holds the answer
    const answerFiles: { path: string; command: string }[] = [];
    // a message to another agent and its answer, as parts (chatagentsend.ts), or none for any other call
    const agentsParts = (a: AgentActionEntry, index: number): AgentPart[] => {
        const d = a.detail;
        if (a.verb === "wrote" && d?.kind === "edit" && a.path != null) {
            const lines = d.files[0]?.lines ?? [];
            written.push({ path: a.path, text: lines.map((l) => l.text).join("\n") });
            return [];
        }
        if (d?.kind === "bash") {
            const command = d.command ?? "";
            const out: AgentPart[] = [];
            const send = agentSendOf(command, d.output, d.exit);
            if (send != null) {
                const file = send.file;
                const wrote = file != null && send.text == null ? lastOf(written, (w) => samePath(file, w.path)) : null;
                out.push({
                    kind: "agentsend",
                    key: `agentsend:${index}`,
                    send: wrote != null ? { ...send, text: wrote.text } : send,
                });
            }
            const file = answerFileOf(command, d.output);
            if (file != null) {
                answerFiles.push({ path: file, command });
            }
            const answer = agentAnswerOf(command, d.output);
            if (answer != null) {
                out.push({ kind: "agentanswer", key: `agentanswer:${index}`, answer });
            }
            return out;
        }
        const path = a.path;
        if (d?.kind === "read" && path != null) {
            const from = lastOf(answerFiles, (f) => samePath(path, f.path));
            const answer = from != null ? agentAnswerOf(from.command, readText(d.snippet)) : null;
            return answer != null ? [{ kind: "agentanswer", key: `agentanswer:${index}`, answer }] : [];
        }
        return [];
    };
    // the group the next agent-side item joins, opened by that item's own entry index
    const agentParts = (index: number): AgentPart[] => {
        if (group == null) {
            group = { kind: "agent", key: keyOf("agent", index), parts: [] };
            calls = [];
            out.push(group);
        }
        return group.parts;
    };
    for (const item of groupCompact(entries)) {
        switch (item.kind) {
            case "user": {
                group = null;
                const sent = readSent(item.text);
                if (sent != null) {
                    const sentUuid = recordUuid(entries[item.index]);
                    out.push({
                        kind: "sent",
                        key: keyOf("sent", item.index),
                        ...sent,
                        ...(sentUuid ? { uuid: sentUuid } : {}),
                    });
                } else {
                    const entry = entries[item.index];
                    const uuid = recordUuid(entry);
                    // the item's text has its result lines stripped: the switched one is read from the entry
                    const chunk = entry?.kind === "user" ? sentSwitch(entry.text) : null;
                    // the `!` commands that ran while the agent slept, which this message carried: each its own row
                    // over the bubble, as it showed before the message went
                    const ran = entry?.kind === "user" ? sentSleepRuns(entry.text) : [];
                    ran.forEach((r, n) =>
                        out.push({
                            kind: "you",
                            key: `you:${item.index}.ran${n}`,
                            command: `! ${r.command}`,
                            shell: runShell(r),
                            asleep: `Ran while asleep · ${runStatus(r)}`,
                        })
                    );
                    out.push({
                        kind: "you",
                        key: keyOf("you", item.index),
                        text: item.text,
                        ...(item.images != null ? { images: item.images } : {}),
                        ...(uuid != null ? { uuid } : {}),
                        ...recordAt(entry),
                        ...(chunk != null ? { chunk } : {}),
                        ...(chunk != null && item.text.trim() === SWITCH_NOTE ? { switchNote: true as const } : {}),
                    });
                }
                break;
            }
            case "command":
                // a /model or /effort that worked draws nothing: the model chip under the box shows it (chatpicks.ts)
                if (pickOf(item) != null) {
                    break;
                }
                group = null;
                out.push(commandItem(item));
                break;
            case "message": {
                const uuid = recordUuid(entries[item.index]);
                const at = recordAt(entries[item.index]);
                const parts = agentParts(item.index);
                // a reply with no review block is kept as it was written (the split trims the prose around a block)
                const pieces = item.text.includes(REVIEW_LANG) ? splitReviewBlocks(item.text) : [];
                const blocks = pieces.filter((p) => p.kind === "verdict").length;
                if (blocks === 0) {
                    parts.push({ kind: "prose", text: item.text, ...(uuid != null ? { uuid } : {}), ...at });
                    break;
                }
                let n = 0;
                for (const piece of pieces) {
                    if (piece.kind === "prose") {
                        parts.push({ kind: "prose", text: piece.text, ...(uuid != null ? { uuid } : {}), ...at });
                        continue;
                    }
                    const key = blocks > 1 ? `verdict:${item.index}.${n}` : `verdict:${item.index}`;
                    n++;
                    const part: VerdictPart = { kind: "verdict", key, verdict: piece.verdict };
                    parts.push(part);
                    unpaired.push({ part, blockIndex: item.index, calls });
                }
                break;
            }
            case "work": {
                const parts = agentParts(item.startIndex);
                item.actions.forEach((a, k) => {
                    if (a.subagent != null) {
                        calls.push({
                            description: a.subagent.description,
                            ...(a.subagent.subagentType != null ? { subagentType: a.subagent.subagentType } : {}),
                            ...(a.subagent.toolUseId != null ? { toolUseId: a.subagent.toolUseId } : {}),
                            index: item.startIndex + k,
                        });
                    }
                });
                // the tools [from, to) as a work part; the stretch itself when nothing cuts it
                let from = 0;
                const cut = (to: number): void => {
                    if (to > from) {
                        const whole = from === 0 && to === item.actions.length;
                        // its edit rows carry the files it edited and their counts: no file chips follow it
                        const work = whole ? item : workOf(item.startIndex + from, item.actions.slice(from, to));
                        parts.push({ kind: "work", work });
                    }
                    from = to;
                };
                // the stretch's `wsh board draw` calls, which cut nothing: the call stays a tool line in the stretch, and the
                // turn's card is at its end, so the part goes before the stretch's work. A stretch of that call alone,
                // still running, is drawn differently while it grows, which it only does as the last part of its item.
                const before = parts.length;
                const draws: Extract<AgentPart, { kind: "boarddraw" }>[] = [];
                item.actions.forEach((a, k) => {
                    const index = item.startIndex + k;
                    const said = agentsParts(a, index);
                    if (said.length > 0) {
                        cut(k + 1);
                        parts.push(...said);
                        return;
                    }
                    const moment = momentOf(a);
                    if (moment == null) {
                        return;
                    }
                    if (moment.kind === "boarddraw") {
                        draws.push({ kind: "boarddraw", key: `boarddraw:${index}`, board: moment.board });
                        return;
                    }
                    if (moment.kind === "runstart") {
                        cut(k + 1);
                        parts.push({ kind: "runstart", key: `runstart:${index}`, anchor: moment.anchor });
                        return;
                    }
                    if (moment.kind === "councilstart") {
                        cut(k + 1);
                        parts.push({ kind: "councilstart", key: `councilstart:${index}`, anchor: moment.anchor });
                        return;
                    }
                    cut(k);
                    from = k + 1;
                    switch (moment.kind) {
                        case "verdict":
                            parts.push({ kind: "verdict", key: `verdict:${index}`, verdict: moment.verdict });
                            break;
                        case "handoff":
                            parts.push({ kind: "handoff", key: `handoff:${index}`, question: moment.question });
                            break;
                        case "docreview":
                            parts.push({ kind: "docreview", key: `docreview:${index}`, question: moment.question });
                            break;
                        case "ask":
                            parts.push({
                                kind: "ask",
                                key: `ask:${index}`,
                                questions: moment.questions,
                                ended: moment.ended,
                            });
                            break;
                    }
                });
                cut(item.actions.length);
                parts.splice(before, 0, ...draws);
                break;
            }
            case "compaction":
            case "interrupted":
            case "notification":
                group = null;
                out.push({ kind: "marker", key: keyOf("marker", item.index), item });
                break;
        }
    }
    for (const { part, blockIndex, calls: groupCalls } of unpaired) {
        const reviewer = pairReviewer(part.verdict, groupCalls, blockIndex);
        if (reviewer != null) {
            part.reviewer = reviewer;
        }
    }
    return out;
}

/**
 * Pure: whether the agent went on after the verdict at `parts[p]` of an agent item, which is when its card stops waiting
 * on you and folds. It did when it wrote another reply or made another call after the entry the verdict came from (the key
 * holds that entry's index), or is writing one now (a `live` prose part after it). The closing words of the reply that
 * holds a block ("Tell me which of these to fix.") are the same entry, so they are no sign of it: the card waits while
 * nothing but those follows it. The live prose after a `live` verdict is those closing words too. `entries` are the ones
 * `chatItems` was given.
 */
export function agentWentOn(entries: readonly AgentEntry[], parts: readonly AgentPart[], p: number): boolean {
    const part = parts[p];
    if (part?.kind !== "verdict" || part.live) {
        return false;
    }
    if (parts.slice(p + 1).some((q) => q.kind === "prose" && q.live)) {
        return true;
    }
    const at = parseInt(part.key.slice(part.key.indexOf(":") + 1), 10);
    return entries.slice(at + 1).some((e) => e.kind === "message" || e.kind === "action");
}

// "860", "3.1k", "13k", "1.3M": one decimal while the number is short, as the TUI's counter reads
function shortCount(n: number): string {
    if (n >= 1_000_000) {
        return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
    }
    if (n >= 10_000) {
        return `${Math.round(n / 1_000)}k`;
    }
    if (n >= 1_000) {
        return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
    }
    return String(n);
}

// "34s", "1m 11s", "1h 2m"
function shortDuration(ms: number): string {
    const secs = Math.max(0, Math.floor(ms / 1000));
    if (secs < 60) {
        return `${secs}s`;
    }
    const mins = Math.floor(secs / 60);
    if (mins < 60) {
        return `${mins}m ${secs % 60}s`;
    }
    return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

/** Pure: what the working line adds of the turn under way, as the TUI's "(1m 11s · ↓ 3.1k tokens)": how long it has
 *  run, less the time its questions waited on the person, and the output tokens of its replies so far
 *  (transcriptprojection.ts turnStats). The tokens are left out before
 *  the first reply lands, and the time when the prompt carried none. */
export function turnStatsLabel(stats: TurnStats, now: number): string {
    const parts: string[] = [];
    if (Number.isFinite(stats.startedAt)) {
        parts.push(shortDuration(now - stats.startedAt - (stats.waitedMs ?? 0)));
    }
    if (stats.outputTokens > 0) {
        parts.push(`↓ ${shortCount(stats.outputTokens)} ${stats.outputTokens === 1 ? "token" : "tokens"}`);
    }
    return parts.join(" · ");
}

/** Pure: whether the box's text runs as a bash command: it starts with `!`, which Claude Code's own box reads as bash
 *  mode when the text is typed into it, so the command runs in the agent's shell and its output joins the
 *  conversation. A `!` after a leading space is plain text there too. */
export function bashMode(text: string): boolean {
    return text.startsWith("!");
}

/** Claude Code's send-now chord, ctrl+x ctrl+s (its other key, ctrl+enter, reaches it as a plain Enter from some
 *  terminals): it sends every queued message at once, moving the running tools to the background instead of ending
 *  the turn (v2.1.281 on). */
export const SEND_NOW_KEYS = "\x18\x13";

/** Pure: whether a queued message offers Send now: only while Claude works. While it asks, a permission or question
 *  prompt holds the keys, and the chord would land in the prompt instead. */
export function canSendNow(state: AgentState): boolean {
    return state === "working";
}

/** The activity a typed /compact reports while it runs (baseds.AgentDetail_Compacting, from the PreCompact hook); the
 *  SessionStart that follows the compaction reads idle and clears it. */
export const COMPACTING_ACTIVITY = "compacting";

/** Pure: whether the agent is compacting its conversation: no turn of its own is under way, so the working line says
 *  Compacting… with no turn time, which would count from the last prompt. */
export function compactingNow(state: AgentState, activity: string | undefined): boolean {
    return state === "working" && activity?.trim() === COMPACTING_ACTIVITY;
}

/** Pure: the agent side's "working" line while the agent works, null otherwise: "Working", its turn stats after it
 *  (turnStatsLabel). It names neither the activity nor the running tool: the running stretch's own line names it
 *  (chatstepsummary.ts), and saying it twice more read as noise. */
export function workingLine(state: AgentState, activity: string | undefined): string | null {
    if (state !== "working") {
        return null;
    }
    return compactingNow(state, activity) ? "Compacting…" : "Working";
}

/** How many items the view starts with. */
export const CHAT_RENDER_STEP = 120;

/** How many of your turns a "Show earlier" draws above the ones drawn: a step the reader can follow, where a step of
 *  items or of transcript lines drew dozens of turns at once in a session heavy with tool calls (2026-12-09). */
export const CHAT_EARLIER_TURNS = 10;

/** How many of your turns a Chat followed at its end draws before it lets go of the ones above its last CHAT_EARLIER_TURNS
 *  (chatwindow.ts letGo). A turn is ~165 DOM nodes, and nothing bounded them: one agent followed for 90 minutes drew 48
 *  turns in 9,094 nodes, its webview at 1.6 GB (2026-12-30). Of the censuses at 100-400 minutes up, the webview held
 *  385 MB in a run never over 4,000 nodes and 1.3 GB in one that had been, after the Chat was left too, so what counts is
 *  not drawing them. CHAT_RENDER_STEP does not bound it: a turn is one or two items whatever it holds. */
export const CHAT_FOLLOW_TURNS = 16;

/** Pure: the index the drawn items start at once `turns` more turns are drawn above the item at `from`: the `turns`-th
 *  item before it that starts a turn (`isTurn`), or null when fewer are loaded above it (the caller reads earlier lines,
 *  or, with none left, draws from the first item). */
export function earlierTurnStart<T>(
    items: readonly T[],
    from: number,
    turns: number,
    isTurn: (item: T) => boolean
): number | null {
    let found = 0;
    for (let i = Math.min(from, items.length) - 1; i >= 0; i--) {
        if (isTurn(items[i])) {
            found++;
            if (found >= turns) {
                return i;
            }
        }
    }
    return null;
}

/** Pure: the last `shown` items, so a long conversation draws its newest part and reveals earlier ones on request. */
export function shownItems<T>(items: T[], shown: number): T[] {
    const n = Math.floor(shown);
    if (!(n > 0)) {
        return [];
    }
    return n >= items.length ? items : items.slice(items.length - n);
}
