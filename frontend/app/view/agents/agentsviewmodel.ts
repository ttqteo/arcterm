// Pure view-model logic for the Agents view. No React, no Wave runtime imports.

import { modelLabel } from "@/app/view/agents/session-models/sessionviewmodel";
import type { BuilderCheckRecord } from "./brainstormmodel";
import { stripResultLines } from "./chatinitiative";
import { sessionIdFromTranscript } from "./launch";
import { withoutPairBlocks } from "./pairblocks";
import { projectNameFromTranscriptPath } from "./projectname";
import type { WebLink } from "./webresult";

export type AgentState = "asking" | "working" | "idle";

// Detail captured from a tool call's result / input (Wave-transcript-feed.dc.html). All optional:
// absent detail renders exactly as today (bare verb + target line).
export interface GrepMatch {
    loc: string;
    code: string;
}
export interface DiffLine {
    sign: "+" | "-" | "";
    text: string;
    // a git diff's @@ line, drawn as a separator rather than code
    hunk?: true;
    // the line's number on each side, known from an @@ header; absent, the diff has no gutter
    oldNo?: number;
    newNo?: number;
}
export interface EditFile {
    path: string;
    badge: "M" | "A";
    adds: number;
    dels: number;
    lines: DiffLine[];
    // the patch said "Binary files ... differ": there are no lines to draw
    binary?: true;
}

export type ActionDetail =
    | { kind: "grep"; matches: GrepMatch[]; more?: string }
    | { kind: "read"; snippet: string; truncated?: boolean }
    // exit null: the call never ran (refused before it started), so it has no exit code
    // `bgToolUseId`: a call run with run_in_background, its tool-use id, which the <task-notification> of its end names
    | { kind: "bash"; command?: string; output: string; exit: number | null; bgToolUseId?: string }
    | { kind: "skill"; name: string; args?: string }
    | { kind: "edit"; files: EditFile[] }
    | { kind: "ask"; questions: AskQuestionDetail[] }
    // a WebSearch's links and the answer it wrote about them, a WebFetch's answer about its page (webresult.ts)
    | { kind: "web"; links: WebLink[]; text: string };

// a question the agent asked: `picked` holds the chosen option labels, `typed` the text entered under "Other"
export interface AskQuestionDetail {
    question: string;
    header?: string;
    options: AgentAskOption[];
    picked: string[];
    typed?: string;
}

/** One finding of a `ReportFindings` call (the tool `/code-review` reports through), from its input. `verdict` is the
 *  verifier's CONFIRMED / PLAUSIBLE when the review checked it. */
export interface ReportedFinding {
    file: string;
    line?: number;
    summary: string;
    verdict?: string;
    category?: string;
}

/** The subagent a `Task` / `Agent` call started: its `description` (what a review's `arc-review` block names it by),
 *  its `subagent_type`, and the tool call's id (which names its transcript). */
export interface SubagentCall {
    description: string;
    subagentType?: string;
    toolUseId?: string;
}

/** What a bash-mode command (`! cmd`) or a slash command printed, its ANSI codes dropped: stdout and stderr, either
 *  possibly empty. */
export interface ShellResult {
    output: string;
    error: string;
}

/** A /btw's side answer, which the arc mod wrote as a notice the model never reads (btw-core.ts), or why there is none. */
export type BtwAnswer = { answer: string } | { failure: string };

/** A message between this session and another agent's (SendMessage, Claude Code's peer messaging): `in` came from it,
 *  `out` this agent sent. `name` is the other session's, absent when the record names none; `failed`, an `out` one the
 *  send refused; `subagent`, an `out` one that went to a subagent of this session, not to a session of its own. */
export interface PeerMessage {
    dir: "in" | "out";
    name?: string;
    failed?: true;
    subagent?: true;
}

// One item of "previous info": something the agent said, or something it did.
export type AgentEntry =
    // `uuid` (on a message and on your text messages): the transcript record it came from, which Fork from here cuts at.
    // `apiError`: the text is Claude Code's own line for an API error that ended the turn (the usage limit), not a reply.
    // `at` (on a message and on your text messages): UnixMilli of its record's timestamp, when it carried one
    | { kind: "message"; text: string; uuid?: string; at?: number; apiError?: true }
    | { kind: "user"; text: string; images?: string[]; uuid?: string; at?: number } // images: what was pasted with it, as data URLs
    // a slash command or skill you ran, or (name "!") a bash-mode command you typed; `shell` is what it printed, once that
    // lands (a slash command that printed nothing has none); `btw` a /btw's side answer
    | { kind: "command"; name: string; args?: string; isSkill?: boolean; shell?: ShellResult; btw?: BtwAnswer }
    | { kind: "compaction"; trigger?: string; preTokens?: number; postTokens?: number; summary?: string }
    // a background Task/subagent finished (Claude's <task-notification>): summary + optional full result, and the
    // tool-use id of the call it names when it carries one. With `peer`, a message between this session and another
    // one (a Claude Code or Claude Desktop session): `result` is its text
    | {
          kind: "notification";
          summary: string;
          status?: string;
          result?: string;
          toolUseId?: string;
          peer?: PeerMessage;
      }
    // the human interrupted the agent mid-turn ([Request interrupted by user]); with `dropped`, a prompt of yours a hook
    // dropped before the model saw it, and the hook's reason ("" when it gave none)
    | { kind: "interrupted"; dropped?: string }
    | {
          kind: "action";
          verb: string;
          target: string;
          // a command call's command line when `target` is its description instead (Claude's Bash with a `description`), so
          // the step line can tell the two apart before the result lands; absent when the target is the command itself
          command?: string;
          path?: string; // the file the tool touched, in full, when it names one; target keeps the base name
          // blocked: refused before it ran (a hook, a permission rule, the person declining it), which is not a failure
          outcome?: "ok" | "fail" | "blocked";
          note?: string;
          summary?: string; // e.g. "14 matches", "80 lines", "24 passing"
          durationMs?: number; // tool_use → tool_result wall time, when timestamps present
          startedAt?: number; // UnixMilli of the tool_use record, when it carried a timestamp: a tool in flight counts from it
          detail?: ActionDetail; // rich, expandable detail; absent = bare line
          findings?: ReportedFinding[]; // a ReportFindings call: what it reported, [] for a clean review; absent on any other call
          subagent?: SubagentCall; // a Task / Agent call: the subagent it started; absent on any other call
      };

export interface AgentAskOption {
    label: string;
    description?: string;
    preview?: string;
}

export interface AgentAskQuestion {
    question: string;
    header?: string;
    multiSelect?: boolean;
    options?: AgentAskOption[];
}

export interface AgentAsk {
    questions: AgentAskQuestion[];
    askId?: string;
    oref?: string;
    replySuggestions?: string[]; // free-form quick-replies (populated by test-data scenarios; undefined on the live path)
    prose?: boolean; // projected prose question (pi bridge): chips submit as text answers
    note?: string; // why the ask is back in front of the human (e.g. a typed answer that never cleared)
    hold?: boolean; // a held card (an `AskCommand` with Hold): answered on the card, not in the agent's terminal
}

export interface AgentVM {
    id: string; // tabId — stable key + open/answer target
    name: string; // e.g. "loom"
    task: string; // e.g. "Fix duplicate-session race"
    state: AgentState;
    agent?: string; // coding-agent identity (claude | codex | …) — selects the transcript projector
    model?: string; // family and version label (e.g. "opus 5.5"; modelLabel)
    effort?: string; // the reasoning effort its Claude hooks last reported (low … max), which Chat's model chip names
    safeguard?: AgentSafeguardSwitch; // Claude's safeguards moved the session to the model it runs on (safeguardmark.ts)
    project?: string; // explicit project name; preferred over the lossy transcript-path derivation
    activity?: string; // working: live activity line; idle: reason
    blockedMs?: number; // asking: how long blocked (sort + age)
    activeMs?: number; // working: elapsed (sort)
    stateSince?: number; // working/asking: when that state began (UnixMilli); fixed, where the two ages above grow with now
    previousInfo?: AgentEntry[]; // asking: messages + actions leading to the question
    ask?: AgentAsk; // present iff state === "asking"
    askFromFile?: boolean; // asking only because its brainstorm file waits on the user (withBrainstorm): no picker in its terminal
    transcriptPath?: string; // source for on-demand previous-info (not rendered directly)
    blockId?: string; // terminal block OID — target for ControllerInputCommand
    idleSince?: number; // idle: when it went idle (UnixMilli) — drives the keep-as-panel grace window
    usage?: AgentUsage; // latest context %, cost, and plan rate-limit snapshot (from the statusLine reporter)
    kind?: "agent" | "terminal" | "background"; // undefined = agent (roster); "terminal" = plain shell; "background" = detached claude agent
    needsInput?: boolean; // background agent parked on input (claude state "blocked") — drives the needs-input badge
    cwd?: string; // background agent working dir — the resume target for Attach; a terminal's live cwd
    toolId?: string; // a terminal opened from the tool library (block meta tool:id): names its tool and icon
    sessionId?: string; // pi control-channel session id (agentstatus --session-id)
    runId?: string; // the run this agent works for, when a run spawned it: a lead's own run, a worker's child run
    effortId?: string; // the initiative this agent works on: launched from it, or last read or wrote through `wsh effort`
    conductor?: boolean; // session:conductor on the tab: this agent is the conductor of the initiative effortId names
    brainstormFile?: string; // session:brainstorm on the tab: the attached brainstorm.json's absolute path
    forkOf?: string; // session:forkof on the tab: the transcript a Chat fork resumes (chatfork.ts forkShowsSource)
    forkedAt?: number; // session:forkedat on the tab: when that fork was made (UnixMilli; chatfork.ts turnInFork)
    parentTabId?: string; // agent:parenttab on the tab: the agent that started this one as its worker (`wsh agents start`); the tree nests it under that agent (runlineage.ts lineageOf)
    builderCheck?: BuilderCheckRecord; // brainstorm:check* on the tab: Arc's record of the brainstorm's builder check
    brainstormJudge?: BuilderCheckRecord; // brainstorm:judge* on the tab: Arc's record of the brainstorm's judge
    atPrompt?: boolean; // the raw status was waiting or idle, whatever state it folds to: a lead between wakes
    startError?: string; // its controller refused to start: it reads idle, not booting, with this reason
    exitedBeforeSession?: true; // its process ended before it reported a session (chatempty.ts withExitedBeforeSession sets it): a dead launch, never a finished turn
    resuming?: boolean; // a resume with no message, still loading: it reads idle (nothing works yet), worded "resuming"
    step?: string; // idle or asking: the "n/m" part its last message or question stopped on ("1/3"), until you reply
    committed?: boolean; // idle: its last turn ended on a git commit, so the cockpit offers to close it (donesuggest.ts)
    edited?: boolean; // idle: its last turn changed files no later commit took, so the cockpit offers to ship it (shipmodel.ts)
    question?: boolean; // idle: its last message ends on a question written in prose, until you reply (waitsOnYou)
    woken?: boolean; // idle: a background task's <task-notification> started its last turn, not you or arcterm (unreadagents.ts nextUnread)
    notice?: boolean; // idle: Arc's notice of a brainstorm's run (`brainstorm: run <id>`, `queued <id>`) or of its Save for later (`brainstorm: saved <initiative>`) started its last turn: never unread
    loginEmail?: string; // a Default claude agent: the /login account its process started on (block meta agent:loginemail)
    accountPick?: string; // a claude agent's launch pick (block meta agent:claudeaccount): an account id, or "login" for Default
    running?: boolean; // a plain terminal: its shell is running a command, not waiting at its prompt
    // Asleep (block meta agent:sleeping): its process is gone to free RAM, its row, output and conversation stay. The
    // state stays idle; wakeFailed is why the last wake did not come back (the agent stays asleep while it is set).
    // asking (block meta agent:sleepasking): it was asleep while it waited on you, so its question stays on the row
    // (liveAsk) and its permission request on the card (permissionReadOnly); an answer is held for its wake.
    // crashed (block meta agent:crashed): its process crashed and wavesrv kept it asleep on its session instead of closing
    // its tab; the exit code. Wake resumes it, telling it to carry on when the crash cut a turn short.
    sleeping?: { since: number; freedBytes: number; wakeFailed?: string; asking?: boolean; crashed?: number };
}

const STATE_RANK: Record<AgentState, number> = { asking: 0, working: 1, idle: 2 };

/** Pure: asking -> working -> idle; within asking, longest-blocked first;
 *  within working, longest-running first; idle keeps input order. Never mutates input. */
export function sortAgents(agents: AgentVM[]): AgentVM[] {
    return [...agents].sort((a, b) => {
        const rank = STATE_RANK[a.state] - STATE_RANK[b.state];
        if (rank !== 0) {
            return rank;
        }
        // when each state began, where both say: the two ages were read off the clock at different moments once an
        // unchanged agent keeps its object (rostershare.ts), so they compare only to the minute
        if (a.state !== "idle" && a.stateSince != null && b.stateSince != null) {
            return a.stateSince - b.stateSince;
        }
        if (a.state === "asking") {
            return (b.blockedMs ?? 0) - (a.blockedMs ?? 0);
        }
        if (a.state === "working") {
            return (b.activeMs ?? 0) - (a.activeMs ?? 0);
        }
        return 0;
    });
}

/** Pure: number of agents currently asking (drives the sidebar badge). */
export function askingCount(agents: AgentVM[]): number {
    return agents.filter((a) => a.state === "asking").length;
}

export function workingCount(agents: AgentVM[]): number {
    return agents.filter((a) => a.state === "working").length;
}

// within this many px of the end, a scroll region counts as "stuck to bottom": new lines
// auto-scroll and the jump-to-latest pill hides. Past it, the user is reading history.
export const STICK_THRESHOLD_PX = 24;

/** Pure: is a scroll region within `threshold` px of its bottom edge? */
export function isNearBottom(
    m: { scrollTop: number; scrollHeight: number; clientHeight: number },
    threshold = STICK_THRESHOLD_PX
): boolean {
    return m.scrollHeight - m.scrollTop - m.clientHeight < threshold;
}

export interface AgentSections {
    asking: AgentVM[];
    working: AgentVM[];
    idle: AgentVM[];
}

/** Pure: the three rendered sections, each already sorted by sortAgents. */
export function groupAgents(agents: AgentVM[]): AgentSections {
    const sorted = sortAgents(agents);
    return {
        asking: sorted.filter((a) => a.state === "asking"),
        working: sorted.filter((a) => a.state === "working"),
        idle: sorted.filter((a) => a.state === "idle"),
    };
}

/** Pure: the text of the most recent message-kind entry, or undefined. Drives the working row's
 *  current-activity line and the focus view's accented "now" message. */
export function latestMessageText(entries: AgentEntry[]): string | undefined {
    for (let i = entries.length - 1; i >= 0; i--) {
        const e = entries[i];
        if (e.kind === "message") {
            return e.text;
        }
    }
    return undefined;
}

export type AgentActionEntry = Extract<AgentEntry, { kind: "action" }>;

/** Pure: the last `max` action-kind entries, oldest-first. Drives the working row's steps column. */
export function recentActions(entries: AgentEntry[], max: number): AgentActionEntry[] {
    const actions = entries.filter((e): e is AgentActionEntry => e.kind === "action");
    return max > 0 ? actions.slice(-max) : actions;
}

export const CollapseRunThreshold = 3;

// Per-kind inline line budget (Wave-transcript-feed.dc.html DCLogic `capped`). At or under the
// budget the detail expands inline; over it, the row opens the modal instead.
export const DETAIL_INLINE_MAX: Record<ActionDetail["kind"], number> = {
    grep: 6,
    read: 9,
    bash: 8,
    skill: 6,
    edit: 9,
    ask: 12,
    web: 12,
};

// Pure: number of lines a detail would render inline (drives inline-vs-modal routing).
export function detailLineCount(d: ActionDetail): number {
    switch (d.kind) {
        case "grep":
            return d.matches.length;
        case "read":
            return d.snippet.split("\n").length;
        case "bash":
            return d.output.split("\n").length + (d.command ? 1 : 0);
        case "skill":
            return d.args ? d.args.split("\n").length + 1 : 1;
        case "edit":
            return d.files.reduce((n, f) => n + f.lines.length + 1, 0);
        case "ask":
            return d.questions.reduce((n, q) => n + 1 + q.options.length + (q.typed ? 1 : 0), 0);
        case "web":
            return d.links.length + (d.text !== "" ? d.text.split("\n").length : 0);
    }
}

// Pure: true when detail exceeds its inline budget and a click should open the modal directly.
export function detailExceedsInline(d: ActionDetail): boolean {
    return detailLineCount(d) > DETAIL_INLINE_MAX[d.kind];
}

// A timeline render item: prose/user pass through inline; a maximal run of >= threshold
// consecutive actions folds into one `group` (keyed by the run's first entry index, which
// is stable because entries are append-only). Shorter runs stay as inline `action` items.
export type TimelineItem =
    | { kind: "message"; text: string; index: number }
    | { kind: "user"; text: string; images?: string[]; index: number }
    | {
          kind: "command";
          name: string;
          args?: string;
          isSkill?: boolean;
          shell?: ShellResult;
          btw?: BtwAnswer;
          index: number;
      }
    | { kind: "compaction"; trigger?: string; preTokens?: number; postTokens?: number; summary?: string; index: number }
    | {
          kind: "notification";
          summary: string;
          status?: string;
          result?: string;
          toolUseId?: string;
          peer?: PeerMessage;
          index: number;
      }
    | { kind: "interrupted"; dropped?: string; index: number }
    | { kind: "action"; action: AgentActionEntry; index: number }
    | { kind: "group"; startIndex: number; actions: AgentActionEntry[] }
    | { kind: "edit-burst"; startIndex: number; files: EditFile[]; adds: number; dels: number };

// Pure: fold a run of edit actions (verb "edited"/"wrote" carrying an edit detail) into one burst.
export function aggregateEditBurst(
    actions: AgentActionEntry[],
    startIndex: number
): Extract<TimelineItem, { kind: "edit-burst" }> {
    const files: EditFile[] = [];
    for (const a of actions) {
        if (a.detail?.kind === "edit") {
            files.push(...a.detail.files);
        }
    }
    const adds = files.reduce((n, f) => n + f.adds, 0);
    const dels = files.reduce((n, f) => n + f.dels, 0);
    return { kind: "edit-burst", startIndex, files, adds, dels };
}

// Pure: does this action participate in an edit burst?
export function isEditAction(e: AgentEntry): boolean {
    return e.kind === "action" && (e.verb === "edited" || e.verb === "wrote") && e.detail?.kind === "edit";
}

/** Pure: collapse bursts of consecutive actions into groups while preserving chronology. */
export function groupTimeline(entries: AgentEntry[], threshold = CollapseRunThreshold): TimelineItem[] {
    const items: TimelineItem[] = [];
    let runStart = -1;
    let run: AgentActionEntry[] = [];
    const flush = () => {
        if (run.length === 0) {
            return;
        }
        if (run.length >= threshold && run.every((a) => isEditAction(a))) {
            items.push(aggregateEditBurst(run, runStart));
        } else if (run.length >= threshold) {
            items.push({ kind: "group", startIndex: runStart, actions: run });
        } else {
            run.forEach((action, k) => items.push({ kind: "action", action, index: runStart + k }));
        }
        run = [];
        runStart = -1;
    };
    entries.forEach((e, i) => {
        if (e.kind === "action") {
            if (run.length === 0) {
                runStart = i;
            }
            run.push(e);
            return;
        }
        flush();
        if (e.kind === "message") {
            items.push({ kind: "message", text: e.text, index: i });
        } else if (e.kind === "user") {
            // the result lines Arc put in front of the message (chatinitiative.ts) are the agent's to read, never drawn: this
            // is the one place the Chat bubble, the Terminal-side transcript and the narration take your text from
            const text = stripResultLines(e.text);
            items.push(
                e.images ? { kind: "user", text, images: e.images, index: i } : { kind: "user", text, index: i }
            );
        } else if (e.kind === "command") {
            items.push({
                kind: "command",
                name: e.name,
                args: e.args,
                isSkill: e.isSkill,
                shell: e.shell,
                ...(e.btw != null ? { btw: e.btw } : {}),
                index: i,
            });
        } else if (e.kind === "compaction") {
            items.push({
                kind: "compaction",
                trigger: e.trigger,
                preTokens: e.preTokens,
                postTokens: e.postTokens,
                summary: e.summary,
                index: i,
            });
        } else if (e.kind === "notification") {
            items.push({
                kind: "notification",
                summary: e.summary,
                status: e.status,
                result: e.result,
                ...(e.toolUseId != null ? { toolUseId: e.toolUseId } : {}),
                ...(e.peer != null ? { peer: e.peer } : {}),
                index: i,
            });
        } else if (e.kind === "interrupted") {
            items.push(
                e.dropped != null
                    ? { kind: "interrupted", dropped: e.dropped, index: i }
                    : { kind: "interrupted", index: i }
            );
        }
    });
    flush();
    return items;
}

// Pure: how a collapsed action group renders. "reveal" = the user expanded a historical burst, so
// it animates open. "open" = the auto-open trailing burst during live streaming — plain, never
// animated (the burst guard: a streaming run must not strobe, even if the user had also expanded it).
// "collapsed" = show the summary button. `userClosed` = the user folded the auto-open burst by hand; it only counts
// while the burst is the auto-open one, so once the agent stops the burst falls back to its own fold.
export function burstRenderMode(o: {
    userOpened: boolean;
    autoOpen: boolean;
    userClosed?: boolean;
}): "reveal" | "open" | "collapsed" {
    if (o.autoOpen) {
        return o.userClosed ? "collapsed" : "open";
    }
    return o.userOpened ? "reveal" : "collapsed";
}

// Joins the prose (message + user) entries of a transcript into one copyable string. Tool actions
// are omitted — they are not conversational content, nor are a pair's arc-pair / arc-judge cards.
export function conversationText(entries: AgentEntry[]): string {
    const out: string[] = [];
    for (const e of entries) {
        if (e.kind === "message") {
            // the pair list and judge marks Chat draws as cards stay out; a reply that was only one adds nothing
            const text = withoutPairBlocks(e.text);
            if (text !== "") {
                out.push(text);
            }
        } else if (e.kind === "user") {
            out.push(stripResultLines(e.text));
        } else if (e.kind === "command") {
            const name = e.isSkill ? "/" + e.name : e.name;
            out.push(e.args ? `${name} ${e.args}` : name);
        }
    }
    return out.join("\n\n");
}

export interface ActionsSummary {
    total: number;
    byVerb: { verb: string; count: number }[];
    outcome: "ok" | "fail";
    failed: number;
}

/** Pure: per-verb counts (count desc, then first appearance), the number of failed actions, and the aggregate
 *  outcome (fail if any action failed). Drives a collapsed group's summary label. */
export function summarizeActions(actions: AgentActionEntry[]): ActionsSummary {
    const order: string[] = [];
    const counts = new Map<string, number>();
    let failed = 0;
    for (const a of actions) {
        if (!counts.has(a.verb)) {
            order.push(a.verb);
        }
        counts.set(a.verb, (counts.get(a.verb) ?? 0) + 1);
        if (a.outcome === "fail") {
            failed++;
        }
    }
    const byVerb = order.map((verb) => ({ verb, count: counts.get(verb)! })).sort((x, y) => y.count - x.count);
    return { total: actions.length, byVerb, outcome: failed > 0 ? "fail" : "ok", failed };
}

/**
 * Pure: a millisecond duration -> short age label ("just now" / "4m" / "2h" / "8d").
 *
 * The days tier exists because this is also the age on a record row, and a dossier last touched a week ago
 * read as "192h". Agents and sessions gain it too — an hour count past a day is no easier to read there.
 */
export function formatAge(ms?: number): string {
    if (ms == null || ms < 60_000) {
        return "just now";
    }
    const mins = Math.floor(ms / 60_000);
    if (mins < 60) {
        return `${mins}m`;
    }
    const hours = Math.floor(mins / 60);
    if (hours < 24) {
        return `${hours}h`;
    }
    return `${Math.floor(hours / 24)}d`;
}

/** Pure: formatAge for a line that must fit a narrow column, where "just now" crowds out what follows. */
// an age as a time in the past: formatAge says "just now" under a minute, which takes no "ago"
export function formatAgo(ms: number | undefined): string {
    return ms == null || ms < 60_000 ? "just now" : `${formatAge(ms)} ago`;
}

export function formatAgeShort(ms?: number): string {
    return ms == null || ms < 60_000 ? "<1m" : formatAge(ms);
}

/**
 * Pure: the age a card should render for this agent — the field that is actually populated for its
 * state. agentVMFromInput writes exactly one of activeMs | blockedMs | idleSince depending on state,
 * so a reader that always reaches for activeMs renders "just now" forever on an asking or idle agent
 * (formatAge(undefined) === "just now"). `now` is only consulted for idle, because idleSince is an
 * absolute stamp rather than a duration; callers that render a provably-asking row may omit it.
 */
export function displayAgeMs(agent: AgentVM, now?: number): number | undefined {
    if (agent.state === "asking") {
        return agent.blockedMs;
    }
    if (agent.state === "idle") {
        return agent.idleSince != null && now != null ? Math.max(0, now - agent.idleSince) : undefined;
    }
    return agent.activeMs;
}

/** Pure: usage percentage -> threshold band for color (shared by the plan strip and context bars). */
export function usageLevel(pct: number): "ok" | "warn" | "hot" {
    if (pct > 85) {
        return "hot";
    }
    if (pct > 60) {
        return "warn";
    }
    return "ok";
}

// the level -> color map for a quota meter that reads a quota under the warning line as the accent, not as a
// status (the Usage surface's By work cards). The app bar's meters (usagemeters.tsx) and the Usage surface's
// Live limits keep the maps they already draw with.
export const USAGE_LEVEL_FILL: Record<ReturnType<typeof usageLevel>, string> = {
    ok: "bg-accent",
    warn: "bg-warning",
    hot: "bg-error",
};
export const USAGE_LEVEL_TEXT: Record<ReturnType<typeof usageLevel>, string> = {
    ok: "text-accent",
    warn: "text-warning",
    hot: "text-error",
};

/** Pure: a token count -> short label ("38k" / "142k" / "1.0M"). */
export function formatTokens(n: number): string {
    if (n >= 1_000_000) {
        return `${(n / 1_000_000).toFixed(1)}M`;
    }
    if (n >= 1_000) {
        return `${Math.round(n / 1_000)}k`;
    }
    return String(n);
}

/** Pure: an epoch-seconds reset time -> short countdown ("now" / "44m" / "2h 11m"). */
export function formatReset(resetSec: number, now: number): string {
    const mins = Math.floor((resetSec * 1000 - now) / 60_000);
    if (mins <= 0) {
        return "now";
    }
    if (mins < 60) {
        return `${mins}m`;
    }
    const hours = Math.floor(mins / 60);
    // a weekly window is days out: "3d 13h" reads at a glance where "85h 57m" makes you divide
    if (hours >= 24) {
        return `${Math.floor(hours / 24)}d ${hours % 24}h`;
    }
    return `${hours}h ${mins % 60}m`;
}

const PROVIDER_RANK: Record<string, number> = { claude: 0, codex: 1, opencode: 2, pi: 3, agy: 4 };

/** Pure: one plan-limit usage row per agent that carries rate data (no per-provider collapse), so
 *  multiple concurrent agents each show a row. Sorted claude-first, then codex, then others in
 *  first-seen order. */
export function providerPlanUsage(
    agents: AgentVM[]
): { agentId: string; name: string; provider: string; usage: AgentUsage }[] {
    const rows: { agentId: string; name: string; provider: string; usage: AgentUsage }[] = [];
    for (const a of agents) {
        const u = a.usage;
        if (!u || (u.fivehourpct == null && u.weekpct == null)) {
            continue;
        }
        rows.push({ agentId: a.id, name: a.name, provider: a.agent || "claude", usage: u });
    }
    // stable sort keeps active-first input order within a provider; claude before codex across providers
    return rows.sort((x, y) => (PROVIDER_RANK[x.provider] ?? 99) - (PROVIDER_RANK[y.provider] ?? 99));
}

/** Pure: agents whose live rate-limit window reading is current. Rate limits are account-level, so
 *  every active session of a provider reports the same window; an idle agent instead keeps a frozen
 *  snapshot from its last turn. Feeding that as "live" lets a stale idle reading override a fresher
 *  active one when providerPlanUsage rows collapse per-provider. Excluding idle agents lets them fall
 *  through to the persisted (continuously-updated) saved reading. The Usage surface's Provider limits
 *  and the cockpit rail take this so they show the same, current account window. */
export function liveWindowAgents(agents: AgentVM[]): AgentVM[] {
    return agents.filter((a) => a.state !== "idle");
}

/** Minimal per-agent inputs the live roster feeds the pure mapping. `status` is the sidebar's
 *  SessionStatus string ("working" | "waiting" | "idle"); `ts` is the status event's UnixMilli. */
export interface LiveAgentInput {
    id: string; // tabId — open target + stable key
    name: string;
    status: string;
    detail?: string;
    agent?: string; // coding-agent identity (claude | codex | …)
    model?: string; // raw model id
    effort?: string; // the status event's effort, retained across events that carry none
    safeguard?: AgentSafeguardSwitch; // the status event's safeguard switch, kept while it runs on the model it moved to
    ts?: number; // last status change (UnixMilli)
    transcriptPath?: string;
    blockId?: string;
    project?: string; // launch-time project name (session:project); groups the roster without the lossy path derivation
    sessionId?: string; // pi control-channel session id (agentstatus --session-id)
    runORef?: string; // jarvis:runoref on the tab: "run:<id>"
    effortORef?: string; // session:effort on the tab: "effort:<oid>"
    conductor?: boolean; // session:conductor on the tab
    brainstormFile?: string; // session:brainstorm on the tab
    forkOf?: string; // session:forkof on the tab
    forkedAt?: number; // session:forkedat on the tab
    parentTabId?: string; // agent:parenttab on the tab
    builderCheck?: BuilderCheckRecord; // brainstorm:check* on the tab
    brainstormJudge?: BuilderCheckRecord; // brainstorm:judge* on the tab
    step?: string; // the status event's step: the "n/m" part an idle turn or a pending AskUserQuestion stopped on
    committed?: boolean; // the status event's committed: an idle turn that ended on a git commit
    edited?: boolean; // the status event's edited: an idle turn that left file changes no commit took
    question?: boolean; // the status event's question: an idle turn whose last message ends on a question
    woken?: boolean; // the status event's woken: an idle turn a background task's <task-notification> started
    notice?: boolean; // the status event's notice: an idle turn Arc's notice of a brainstorm's run started
    loginEmail?: string; // the block's agent:loginemail, lowercased; "" when it has none
    accountPick?: string; // the block's agent:claudeaccount; absent when its launch picked none
    sleeping?: AgentVM["sleeping"]; // the block's agent:sleeping keys (sleepingOf), absent when it is awake
}

/** Pure: one live row -> an AgentVM. `asking` (a pending AskUserQuestion) maps straight to asking so
 *  the badge is amber even when the ask fell back to the terminal (no structured agent:ask). `waiting`
 *  (a permission prompt or another input request; an idle prompt reports idle) maps to asking too:
 *  either way the agent is blocked on you. withAsk later overlays the answer UI when a
 *  live agent:ask arrives; working age -> activeMs. task/ask filled later (async). */
export function agentVMFromInput(input: LiveAgentInput, now: number): AgentVM {
    const state: AgentState =
        input.status === "asking" || input.status === "waiting"
            ? "asking"
            : input.status === "working"
              ? "working"
              : "idle";
    const age = input.ts != null ? Math.max(0, now - input.ts) : undefined;
    const vm: AgentVM = {
        id: input.id,
        name: input.name,
        task: "",
        state,
        agent: input.agent,
        model: modelLabel(input.model),
        activity: input.detail,
        transcriptPath: input.transcriptPath,
        blockId: input.blockId,
        project: input.project,
        sessionId: input.sessionId,
    };
    if (input.loginEmail) {
        vm.loginEmail = input.loginEmail;
    }
    if (input.accountPick) {
        vm.accountPick = input.accountPick;
    }
    if (input.sleeping) {
        vm.sleeping = input.sleeping;
    }
    if (input.effort) {
        vm.effort = input.effort;
    }
    if (input.safeguard) {
        vm.safeguard = input.safeguard;
    }
    if (input.runORef?.startsWith("run:")) {
        vm.runId = input.runORef.slice("run:".length);
    }
    if (input.effortORef?.startsWith("effort:")) {
        vm.effortId = input.effortORef.slice("effort:".length);
    }
    if (input.conductor) {
        vm.conductor = true;
    }
    if (input.brainstormFile) {
        vm.brainstormFile = input.brainstormFile;
    }
    if (input.forkOf) {
        vm.forkOf = input.forkOf;
    }
    if (input.forkedAt) {
        vm.forkedAt = input.forkedAt;
    }
    if (input.parentTabId) {
        vm.parentTabId = input.parentTabId;
    }
    if (input.builderCheck) {
        vm.builderCheck = input.builderCheck;
    }
    if (input.brainstormJudge) {
        vm.brainstormJudge = input.brainstormJudge;
    }
    if (input.status === "waiting" || input.status === "idle") {
        vm.atPrompt = true;
    }
    if ((state === "working" || state === "asking") && input.ts != null) {
        vm.stateSince = input.ts;
    }
    if (state === "working") {
        vm.activeMs = age;
    } else if (state === "asking") {
        // blocked since the question appeared; withAsk refines this from ask.ts when a structured ask exists
        vm.blockedMs = age;
    } else if (input.ts != null) {
        vm.idleSince = input.ts;
    }
    // a permission prompt (waiting) folds to asking too, but only a question can stop on a part
    if ((state === "idle" || input.status === "asking") && input.step) {
        vm.step = input.step;
    }
    if (input.status === "idle" && input.committed) {
        vm.committed = true;
    }
    if (input.status === "idle" && input.edited) {
        vm.edited = true;
    }
    if (input.status === "idle" && input.question) {
        vm.question = true;
    }
    if (input.status === "idle" && input.woken) {
        vm.woken = true;
    }
    if (input.status === "idle" && input.notice) {
        vm.notice = true;
    }
    return vm;
}

// the word the card adds for a conductor held by a brake, by conductor.Phase's name for it (pkg/conductor)
const CONDUCTOR_BRAKE_WORD: Record<string, string> = { paused: "paused", checkin: "check-in", stopping: "stopping" };

/** Pure: the line a conductor's agent card carries under its name: "Conductor: <initiative title>", with " · paused",
 *  " · check-in" or " · stopping" while a brake holds it (the phase of the summary's conductor). "" for any agent that
 *  is not a conductor, and for one whose initiative no summary names (none loaded yet, or the initiative is gone). */
export function conductorLine(vm: AgentVM, summaries: EffortSummary[]): string {
    if (!vm.conductor || vm.effortId == null) {
        return "";
    }
    const oref = `effort:${vm.effortId}`;
    const summary = summaries.find((s) => s.oref === oref);
    if (summary == null) {
        return "";
    }
    const word = CONDUCTOR_BRAKE_WORD[summary.conductor?.phase ?? ""];
    return word != null ? `Conductor: ${summary.title} · ${word}` : `Conductor: ${summary.title}`;
}

/** A session-sidebar row, narrowed to the fields terminal-derivation needs. */
export interface TerminalRowInput {
    tabId: string;
    label: string;
    termBlockOref?: string;
    isAgentsTab?: boolean;
    agent?: string; // session:agent runtime, set at launch for agent tabs (never for terminals)
    projectLabel?: string; // session:project, stamped at launch (launchAgent writes it for a terminal too)
    cwd?: string; // the session terminal's cwd: the registered project it sits in names its project first
    customLabel?: string; // session:label, the user's rename
    brainstormFile?: string; // session:brainstorm on the tab
    builderCheck?: BuilderCheckRecord; // brainstorm:check* on the tab
    brainstormJudge?: BuilderCheckRecord; // brainstorm:judge* on the tab
}

/** Pure: a terminal's name. A rename wins; otherwise the first line of the command it last ran, which tells two shells
 *  in one repo apart where the launch-time project label they share cannot; with neither, its place among the
 *  terminals ("Terminal 2"). */
export function terminalName(
    customLabel: string | undefined,
    lastCommand: string | undefined,
    ordinal: number
): string {
    const custom = customLabel?.trim();
    if (custom) {
        return custom;
    }
    const line = (lastCommand ?? "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.length > 0);
    return line ? line.replace(/\s+/g, " ") : `Terminal ${ordinal}`;
}

/** Pure: the plain-terminal sessions — rows that own a term block but never emitted an agent status
 *  (so they're not in the agent roster) and aren't the Agents tab itself. These are the "background"
 *  terminals launched via New Agent; the Agent surface lists + renders them separately from agents.
 *  `hasAgentStatus(oref)` reports whether that block has a live agent:status (i.e. it's a real agent).
 *  A terminal's project follows its live cwd's registered project first, then the launch-time label, so a `cd`
 *  into another registered repo moves it. `registeredProject` defaults to "no registry" for callers that have none. The
 *  VM also carries the terminal's cwd and, for one opened from the tool library, its tool id. */
export function deriveTerminalVMs(
    rows: TerminalRowInput[],
    hasAgentStatus: (termBlockOref: string) => boolean,
    // the registry's project for a cwd; the launch-time label covers a terminal outside every registered project
    registeredProject: (cwd: string) => string = () => "",
    // the command the terminal's block last ran, as its shell reported it
    lastCommand: (blockId: string) => string | undefined = () => undefined,
    // whether the terminal's block is running a command rather than sitting at its prompt
    running: (blockId: string) => boolean = () => false,
    // the tool the terminal's block was opened for (block meta tool:id), undefined for a plain shell
    toolId: (blockId: string) => string | undefined = () => undefined
): AgentVM[] {
    const out: AgentVM[] = [];
    for (const row of rows) {
        // An agent tab (session:agent set) is never a terminal, even in the window before its status
        // reporter fires — otherwise a just-launched agent renders as BOTH a pending agent and a terminal.
        const isAgentSession = row.agent != null && row.agent !== "terminal";
        if (row.isAgentsTab || isAgentSession || !row.termBlockOref || hasAgentStatus(row.termBlockOref)) {
            continue;
        }
        const project = registeredProject(row.cwd ?? "") || row.projectLabel?.trim() || undefined;
        const blockId = row.termBlockOref.split(":")[1];
        const tool = toolId(blockId);
        out.push({
            id: row.tabId,
            name: terminalName(row.customLabel, lastCommand(blockId), out.length + 1),
            task: "",
            state: "idle",
            kind: "terminal",
            agent: "terminal", // selects the "Terminal" pill in the header (runtimeMeta)
            blockId,
            ...(project != null ? { project } : {}),
            ...(row.cwd ? { cwd: row.cwd } : {}),
            ...(tool ? { toolId: tool } : {}),
            ...(running(blockId) ? { running: true } : {}),
            ...(row.brainstormFile ? { brainstormFile: row.brainstormFile } : {}),
            ...(row.builderCheck ? { builderCheck: row.builderCheck } : {}),
            ...(row.brainstormJudge ? { brainstormJudge: row.brainstormJudge } : {}),
        });
    }
    return out;
}

/** Pure: reconcile a stable order list against the current id set. Kept ids retain their existing
 *  slot regardless of `ids` order (anchored ordering); new ids append in `ids` order; absent ids
 *  drop. This is why a working->asking transition never moves a panel: the id stays in the set. */
export function mergeOrder(prev: string[], ids: string[]): string[] {
    const present = new Set(ids);
    const kept = prev.filter((id) => present.has(id));
    const keptSet = new Set(kept);
    const added = ids.filter((id) => !keptSet.has(id));
    return [...kept, ...added];
}

/** pure: the stored card order (orderAtom) after a sync, anchored over the whole roster. The Cockpit renders only its
 *  active agents, but the sidebar's Active section reads this same order, so an agent that goes idle must keep its slot:
 *  syncing over the active set alone dropped it, and every visit to the Cockpit moved the sidebar's rows. */
export function syncCardOrder(prev: string[], roster: AgentVM[]): string[] {
    return mergeOrder(
        prev,
        roster.map((a) => a.id)
    );
}

/** pure: apply stored card order without hiding agents that appeared before orderAtom updated. */
export function applyAgentOrder(order: string[], agents: AgentVM[]): AgentVM[] {
    const byId = new Map(agents.map((a) => [a.id, a]));
    return mergeOrder(
        order,
        agents.map((a) => a.id)
    )
        .map((id) => byId.get(id))
        .filter(Boolean) as AgentVM[];
}

/** Pure: split working-state agents into the active set (rendered in the working region) and the
 *  backgrounded set (collapsed lane). An id in `backgroundedIds` goes to backgrounded; order within
 *  each is preserved. Asking agents are never passed here (they live in the asks region), so a
 *  backgrounded agent that starts asking naturally re-surfaces. */
export function partitionBackgrounded(
    working: AgentVM[],
    backgroundedIds: Set<string>
): { active: AgentVM[]; backgrounded: AgentVM[] } {
    const active: AgentVM[] = [];
    const backgrounded: AgentVM[] = [];
    for (const a of working) {
        (backgroundedIds.has(a.id) ? backgrounded : active).push(a);
    }
    return { active, backgrounded };
}

/** Pure: the asking agent whose body is expanded in the spotlight. The cursor's ask wins when the
 *  cursor is on an ask; otherwise the first ask. Undefined when nothing is asking. */
export function focusedAskId(askingIds: string[], cursorId: string | undefined): string | undefined {
    if (askingIds.length === 0) {
        return undefined;
    }
    if (cursorId != null && askingIds.includes(cursorId)) {
        return cursorId;
    }
    return askingIds[0];
}

/** Pure: the ask to jump to after `current`, cycling with wrap. Defaults to the first ask when
 *  `current` is absent or no longer in the list. Undefined for an empty list. */
export function nextAskId(ids: string[], current?: string): string | undefined {
    if (ids.length === 0) {
        return undefined;
    }
    const idx = current != null ? ids.indexOf(current) : -1;
    return ids[(idx + 1) % ids.length];
}

/** Pure: the id `delta` steps from `current` in `ids`, clamped at both ends (no wrap). Falls back to
 *  the first id when `current` is absent/unknown. Undefined for an empty list. Drives j/k cursor moves. */
export function moveCursor(ids: string[], current: string | undefined, delta: number): string | undefined {
    if (ids.length === 0) {
        return undefined;
    }
    const idx = current != null ? ids.indexOf(current) : -1;
    if (idx === -1) {
        return ids[0];
    }
    return ids[Math.max(0, Math.min(ids.length - 1, idx + delta))];
}

/** Pure: is the agent asking a question its terminal answers (Claude Code's picker, driven by ↑/↓, Enter and digits)?
 *  A held card (an `AskCommand` with Hold) is answered on the card above the terminal instead, and a question only
 *  its brainstorm file asks leaves the terminal at a prompt. */
export function asksInTerminal(agent: Pick<AgentVM, "state" | "ask" | "askFromFile"> | undefined): boolean {
    return agent?.state === "asking" && !agent.ask?.hold && !agent.askFromFile;
}

/** Pure: one AgentAnswerItem per question. A non-empty trimmed text wins over the selection and
 *  emits { text }; otherwise emits { selectedindexes } (ascending). */
export function buildAskAnswers(
    questions: AgentAskQuestion[],
    selections: Record<number, Set<number>>,
    texts: Record<number, string> = {},
    prose = false
): AgentAnswerItem[] {
    return questions.map((_, qi) => {
        const text = (texts[qi] ?? "").trim();
        if (text !== "") {
            return { text };
        }
        if (prose) {
            // prose cards have no native picker: a chip click means "type this label".
            const idxs = Array.from(selections[qi] ?? []);
            if (idxs.length !== 1) {
                return { text: "" };
            }
            return { text: questions[qi].options?.[idxs[0]]?.label ?? "" };
        }
        return { selectedindexes: Array.from(selections[qi] ?? []).sort((a, b) => a - b) };
    });
}

/** Pure: toggle option `oi` of question `qi` in a selection map. Single-select replaces the
 *  question's choice; multi-select toggles membership. Never mutates `prev` (clones the map and
 *  the affected set). Mirrors the AnswerBar's interaction. */
export function toggleSelection(
    prev: Record<number, Set<number>>,
    qi: number,
    oi: number,
    multiSelect: boolean
): Record<number, Set<number>> {
    const next = { ...prev };
    const set = new Set(next[qi] ?? []);
    if (multiSelect) {
        if (set.has(oi)) {
            set.delete(oi);
        } else {
            set.add(oi);
        }
    } else {
        set.clear();
        set.add(oi);
    }
    next[qi] = set;
    return next;
}

/** Pure: map a 1-9 keyboard digit to the (question, option) it toggles for an asking agent, given the
 *  active question tab. Returns null when the agent isn't asking or the digit has no matching option.
 *  Shared by the cockpit grid keymap and the Channels ask rows so both number keys behave identically. */
export function answerDigitTarget(agent: AgentVM, activeTab: number, digit: number): { qi: number; oi: number } | null {
    if (agent.state !== "asking") {
        return null;
    }
    const questions = agent.ask?.questions ?? [];
    if (questions.length === 0) {
        return null;
    }
    const qi = Math.min(Math.max(activeTab, 0), questions.length - 1);
    const oi = digit - 1;
    const opts = questions[qi]?.options ?? [];
    return oi >= 0 && oi < opts.length ? { qi, oi } : null;
}

/** Pure: submittable only when every question has at least one selected option or non-empty text. */
export function canSubmitAsk(
    questions: AgentAskQuestion[],
    selections: Record<number, Set<number>>,
    texts: Record<number, string> = {}
): boolean {
    return (
        questions.length > 0 &&
        questions.every((_, qi) => (selections[qi]?.size ?? 0) >= 1 || (texts[qi] ?? "").trim() !== "")
    );
}

/** Pure: whether an ask's card needs a Submit button: a click sends on its own only for one single-select question
 *  with nothing typed. A multi-select question, several questions or a typed answer wait for a confirm, which in Chat
 *  Enter never gives (the box has the key), so without the button the card could not be sent. */
export function askNeedsSubmit(questions: AgentAskQuestion[], texts: Record<number, string> = {}): boolean {
    if (questions.length === 0) {
        return false;
    }
    return (
        questions.length > 1 ||
        questions.some((q) => q.multiSelect) ||
        questions.some((_, qi) => (texts[qi] ?? "").trim() !== "")
    );
}

/** Pure: the single muted footer hint for an ask. It never says "press Enter to submit": in Chat the box holds Enter,
 *  so a card that waits for a confirm has a Submit button (one question) or a Submit tab (several), and the hint points
 *  there.
 *  - one single-select question, no typed text: prompt to answer (mentions 1–9 only when the picker is numbered)
 *  - one question with a typed answer: "press Enter to send" (the field sends on its own Enter)
 *  - one multi-select question: "pick one or more, then Submit"
 *  - several questions: "N/M answered" (typed text counts as answered) */
export function answerHint(
    questions: AgentAskQuestion[],
    selections: Record<number, Set<number>>,
    numbered: boolean,
    texts: Record<number, string> = {}
): string {
    if (questions.length === 0) {
        return "";
    }
    const isAnswered = (qi: number) => (selections[qi]?.size ?? 0) > 0 || (texts[qi] ?? "").trim() !== "";
    if (questions.length > 1) {
        return `${questions.filter((_, qi) => isAnswered(qi)).length}/${questions.length} answered`;
    }
    if ((texts[0] ?? "").trim() !== "") {
        return "press Enter to send";
    }
    if (questions[0].multiSelect) {
        return "pick one or more, then Submit";
    }
    return numbered ? "Press 1–9 or click to answer" : "Click to answer";
}

/** One row of a multi-question ask's Submit tab: the question's short name and its answer so far (the typed text, or
 *  the picked options' labels), or undefined when it has none yet. */
export interface AskReviewRow {
    qi: number;
    label: string;
    answer?: string;
}

/** Pure: the rows of the Submit tab, one per question in order; `cleanLabel` strips the "(Recommended)" marker. */
export function askReviewRows(
    questions: AgentAskQuestion[],
    selections: Record<number, Set<number>>,
    texts: Record<number, string>,
    cleanLabel: (label: string) => string
): AskReviewRow[] {
    return questions.map((q, qi) => {
        const label = q.header || `Q${qi + 1}`;
        const typed = (texts[qi] ?? "").trim();
        if (typed) {
            return { qi, label, answer: typed };
        }
        const picked = Array.from(selections[qi] ?? [])
            .sort((a, b) => a - b)
            .map((oi) => cleanLabel(q.options?.[oi]?.label ?? ""))
            .filter(Boolean);
        return { qi, label, answer: picked.length ? picked.join(", ") : undefined };
    });
}

/** Pure: the question to move to once question `qi` has an answer, or -1 when every other question has one (a
 *  selection or typed text) and the ask can go. Shared by an option click and Enter in the typed-answer field. */
export function nextUnansweredQuestion(
    questions: AgentAskQuestion[],
    selections: Record<number, Set<number>>,
    texts: Record<number, string>,
    qi: number
): number {
    return questions.findIndex(
        (_, j) => j !== qi && (selections[j]?.size ?? 0) === 0 && (texts[j] ?? "").trim() === ""
    );
}

/** Pure: whether the agent has a structured ask (with options) to answer. The amber "asking" status and
 *  a structured ask are decoupled — the reporter can mark an agent "waiting" for a plain-text question
 *  (e.g. "Proceed? (yes/no)") that never produced an AskUserQuestion payload. Drives the choice between
 *  the option-picker AnswerBar (true) and the free-text composer (false); without it an asking agent
 *  with no questions would show neither. */
export function hasAnswerableAsk(agent: AgentVM): boolean {
    return (agent.ask?.questions?.length ?? 0) > 0;
}

/** Pure: what an asking agent with nothing for the card to draw is waiting on, so the card can send you to its
 *  terminal instead of saying "waiting on you" over no choices. A permission prompt reports `waiting` (atPrompt);
 *  a question that never reached a structured ask reports `asking`. Undefined when the card can answer it. */
export function terminalAskNote(agent: AgentVM): string | undefined {
    if (agent.state !== "asking" || hasAnswerableAsk(agent)) {
        return undefined;
    }
    return agent.atPrompt
        ? "A permission prompt is waiting in its terminal."
        : "It asked in its terminal; the choices are there.";
}

/** Pure: the identity of an agent's *current ask* — the stable per-ask id, NOT the block oref (which is
 *  reused across successive asks from the same block). Single source for "which ask was answered", so a
 *  second ask from the same agent is never locked by the first. Undefined when the agent is not asking. */
export function askSentKey(agent: AgentVM): string | undefined {
    return agent.ask?.askId;
}

/** Pure: a working agent is "quiet" when no new narration has arrived for thresholdMs. */
export function isQuiet(lastActivityMs: number | undefined, now: number, thresholdMs = 45_000): boolean {
    return lastActivityMs != null && now - lastActivityMs > thresholdMs;
}

/** Single source of truth for how long a just-finished agent keeps its full panel (so you can
 *  reply) before it collapses into the Idle list. */
export const IDLE_GRACE_MS = 300_000;

/** Pure: a just-finished idle agent still warrants a full panel until graceMs after it went idle.
 *  False for non-idle agents, those past the window, or those with no idleSince. */
export function isRecentlyIdle(agent: AgentVM, now: number, graceMs = IDLE_GRACE_MS): boolean {
    return agent.state === "idle" && agent.idleSince != null && now - agent.idleSince < graceMs;
}

/** pure: agents whose transcript stays streamed, on every surface. just-finished agents keep streaming through the
 *  idle grace window, so a fast final Codex/Claude write cannot race the stop event; the focused agent streams so the
 *  Agent surface's rail has live entries for it. `keptIds` are agents whose card the grid keeps while they idle (the leads
 *  of runs `runCardKept` keeps): they stream past the grace too, so the card's transcript stays live instead of falling
 *  back to its last saved lines. A plain idle agent has no card past the grace and is not in it. roster order, no
 *  duplicates. */
export function streamableTranscriptAgents(
    agents: AgentVM[],
    now: number,
    opts: { focusId?: string; keptIds?: Iterable<string> } = {}
): AgentVM[] {
    const seen = new Set<string>();
    const kept = new Set(opts.keptIds);
    return agents.filter((a) => {
        if (!a.transcriptPath || seen.has(a.id)) {
            return false;
        }
        const wanted =
            a.state === "asking" ||
            a.state === "working" ||
            isRecentlyIdle(a, now) ||
            (a.id === opts.focusId && a.kind !== "terminal") ||
            kept.has(a.id);
        if (wanted) {
            seen.add(a.id);
        }
        return wanted;
    });
}

/** Pure: overlay a pending ask onto an agent. A live ask makes the agent `asking` regardless of
 *  the reporter's status (a blocked AskCommand RPC may still report "working"); blockedMs is
 *  derived from now - ask.ts. A null/cleared ask leaves the agent untouched. */
/** Pure: the ask a row overlays (withAsk), or null. A sleeping agent's process is gone, so nothing can be waiting on
 *  an answer from it: an ask its block still holds is one whose clear never reached the cockpit, and overlaying it
 *  read a parked session as asking above the agent that really was. One that was put to sleep while it waited on you
 *  (`sleeping.asking`, block meta agent:sleepasking) is the exception: wavesrv kept its question on purpose, for you to
 *  answer while it sleeps (the answer is held for its wake).
 *  A working status does not drop it here: a background subagent's tool calls report working on the same block while
 *  the question waits. wavesrv decides when the agent has moved past a question (retireAskOnResume, which reads the
 *  transcript to see the question still open) and publishes the clear. */
export function liveAsk(ask: AgentAskData | null | undefined, sleeping: AgentVM["sleeping"]): AgentAskData | null {
    if (ask == null || (sleeping != null && sleeping.asking !== true)) {
        return null;
    }
    return ask;
}

/** Pure: wire ask questions (lowercase Go json tags) in the view model's shape. Shared by the session ask
 *  and the dag child-ask card, so both render one question shape. */
export function toAskQuestions(questions: AgentAskData["questions"]): AgentAskQuestion[] {
    return (questions ?? []).map((q) => ({
        question: q.question,
        header: q.header,
        multiSelect: q.multiselect,
        options: q.options?.map((o) => ({ label: o.label, description: o.description, preview: o.preview })),
    }));
}

export function withAsk(vm: AgentVM, ask: AgentAskData | null, now: number): AgentVM {
    if (ask == null || ask.cleared) {
        return vm;
    }
    return {
        ...vm,
        state: "asking",
        activeMs: undefined,
        blockedMs: ask.ts != null ? Math.max(0, now - ask.ts) : vm.blockedMs,
        stateSince: ask.ts ?? vm.stateSince,
        ask: {
            questions: toAskQuestions(ask.questions),
            askId: ask.askid,
            oref: ask.oref,
            prose: ask.prose,
            note: ask.note,
            hold: ask.hold,
        },
    };
}

/** Pure: the word an asking agent's status reads as. A held card (the Token burn card, an Antigravity question) is not a
 *  question the agent asked in its terminal, so it reads as its card's header instead of "asking". */
export function askingLabel(a: Pick<AgentVM, "ask">): string {
    if (a.ask?.hold) {
        return a.ask.questions[0]?.header || "held";
    }
    return "asking";
}

export interface ProjectInfo {
    name: string;
    agentCount: number;
    askingCount: number;
}

/** Pure: an agent's project — the explicit `project` field if set, else derived from its transcript
 *  path. The derivation is lossy (last hyphen segment only), so an explicit field is the only way to
 *  carry hyphenated names like "payments-api". Single source for every project read in the cockpit. */
export function projectOf(a: AgentVM): string {
    return a.project || projectNameFromTranscriptPath(a.transcriptPath ?? "");
}

/** Pure: distinct projects across agents, each with its agent + asking counts.
 *  Agents with no resolvable project name are skipped. Sorted by project name. */
export function projectsFromAgents(agents: AgentVM[]): ProjectInfo[] {
    const byName = new Map<string, ProjectInfo>();
    for (const a of agents) {
        const name = projectOf(a);
        if (!name) {
            continue;
        }
        const cur = byName.get(name) ?? { name, agentCount: 0, askingCount: 0 };
        cur.agentCount++;
        if (a.state === "asking") {
            cur.askingCount++;
        }
        byName.set(name, cur);
    }
    return [...byName.values()].sort((x, y) => x.name.localeCompare(y.name));
}

/** Pure: does an agent fall within the current project scope? "all" matches everything. */
export function matchesProjectFilter(agent: AgentVM, filter: string): boolean {
    if (filter === "all") {
        return true;
    }
    return projectOf(agent) === filter;
}

/** Pure: apply the project scope + live-only (hide idle) filters, preserving input order. The chip
 *  filter is applied separately by the caller so the live-section counts can ignore it. */
export function filterAgents(agents: AgentVM[], projectFilter: string, liveOnly: boolean): AgentVM[] {
    return agents.filter((a) => matchesProjectFilter(a, projectFilter) && (!liveOnly || a.state !== "idle"));
}

/** Pure: the highest reported 5-hour plan pct across agents, or undefined if none report one. */
export function topFiveHourPct(agents: AgentVM[]): number | undefined {
    let top: number | undefined;
    for (const a of agents) {
        const p = a.usage?.fivehourpct;
        if (p == null) {
            continue;
        }
        if (top == null || p > top) {
            top = p;
        }
    }
    return top;
}

// --- card data types --------------------------------------------------------
// Real sources: diff stats from cardgitstore.ts (GitChangesCommand per card); task list from the
// transcript's latest list: a TodoWrite, the TaskCreate/TaskUpdate tools or an ```arc-steps block
// (transcriptprojection.extractTasks, streamed via
// livetranscript.tasksByIdAtom).

export interface DiffStats {
    files: number;
    adds: number;
    dels: number;
}

export interface CardTask {
    text: string;
    done: boolean;
}

/** Pure: done/total/percent for a task list. */
export function taskProgress(tasks: CardTask[]): { done: number; total: number; pct: number } {
    const total = tasks.length;
    const done = tasks.filter((t) => t.done).length;
    return { done, total, pct: total === 0 ? 0 : Math.round((done / total) * 100) };
}

/** A just-launched agent that doesn't exist in the roster yet (the reporter hasn't emitted a status).
 *  `tabId` is the session tab we created — the SAME id the real roster row will use (`row.tabId`),
 *  so supersede needs no id migration. */
export interface PendingLaunch {
    tabId: string;
    blockId: string;
    name: string;
    project: string;
    ts: number; // launch time (UnixMilli) — drives the booting row's age
    runtime?: string; // so the booting header names its runtime rather than Unknown
    // a resume's transcript, which is on disk before the agent reports in: Chat reads the conversation from it while
    // the harness loads (a resume can take a minute to report), instead of "No messages yet"
    transcriptPath?: string;
    // a resume sent no message: it waits at its prompt once loaded, so the booting row reads resuming, not working (a
    // resume reports idle from its SessionStart, which can take a minute; read as working it showed Stop and a working dot
    // on a session nothing was asked of, then counted as a finished turn)
    resuming?: boolean;
}

/** Pure: the name a session launched on `task` goes by until Claude Code's ai-title reaches it: the task's first line,
 *  as `wsh agent-hook` titles a session with no ai-title (titleFromPrompt, 72 characters), so the header and the tree
 *  read what you asked rather than the project name the header already shows beside it. "" for no task or a
 *  /command (its name says nothing about the work). */
export function launchTitle(task: string | undefined): string {
    const line = (task ?? "")
        .split("\n")
        .map((l) => l.trim())
        .find((l) => l !== "");
    if (line == null || line.startsWith("/")) {
        return "";
    }
    const chars = Array.from(line);
    return chars.length <= 72 ? line : chars.slice(0, 72).join("");
}

/** Pure: a pending launch -> a "booting" AgentVM: working, or idle and resuming for a resume that sent no message. A
 *  fresh launch has no transcriptPath (none exists yet); a resume carries the one it resumes. The Agent surface shows
 *  its live terminal until the real row arrives. */
export function pendingToVM(p: PendingLaunch, now: number): AgentVM {
    return {
        id: p.tabId,
        name: p.name,
        task: "",
        state: p.resuming ? "idle" : "working",
        ...(p.resuming ? { resuming: true } : {}),
        agent: p.runtime,
        project: p.project,
        blockId: p.blockId,
        activeMs: Math.max(0, now - p.ts),
        stateSince: p.ts,
        ...(p.transcriptPath ? { transcriptPath: p.transcriptPath } : {}),
    };
}

/** Pure: an agent whose controller refused to start reads idle with the reason, never as still booting. */
export function withStartError(agent: AgentVM, err: string | undefined): AgentVM {
    if (!err) {
        return agent;
    }
    return { ...agent, state: "idle", startError: err };
}

/** Pure: overlay booting launches onto the base roster. A pending entry whose tabId already exists in
 *  base is dropped (the real row supersedes it). Never mutates input. */
export function mergePendingLaunches(base: AgentVM[], pending: PendingLaunch[], now: number): AgentVM[] {
    const baseIds = new Set(base.map((a) => a.id));
    const overlay = pending.filter((p) => !baseIds.has(p.tabId)).map((p) => pendingToVM(p, now));
    return [...base, ...overlay];
}

/** Pure: one `claude agents --json` entry -> an AgentVM in the background lane. `blocked` (parked on
 *  input) maps to working + needsInput so it reads as live and flags for attention; `idle` stays idle;
 *  everything else is working. id IS the sessionId (the resume target); no transcriptPath/blockId
 *  exists for a detached agent, so it never enters the transcript-stream or block-input paths. */
export function backgroundAgentToVM(bg: BackgroundAgentData, projectName: string, now: number): AgentVM {
    const state: AgentState = bg.state === "idle" ? "idle" : "working";
    return {
        id: bg.sessionid,
        name: bg.name || "background agent",
        task: "",
        state,
        kind: "background",
        agent: "claude",
        project: projectName,
        cwd: bg.cwd,
        needsInput: bg.state === "blocked",
        activeMs: bg.startedts ? Math.max(0, now - bg.startedts) : undefined,
        stateSince: bg.startedts || undefined,
    };
}

/** Pure: the command that opens background session `sessionId` in a tab. `claude attach <short id>` opens the
 *  daemon's own session there, so the daemon keeps running it and its listed state moves on to done; a
 *  `claude --resume` would run the conversation outside the daemon and leave the listing frozen at its last
 *  state ("needs input" forever). An entry with no short id falls back to the resume. */
export function backgroundAttachCommand(listing: BackgroundAgentData[], sessionId: string): string {
    const shortId = listing.find((a) => a.sessionid === sessionId)?.id;
    return shortId ? `claude attach ${shortId}` : `claude --resume ${sessionId}`;
}

/** Pure: drop background agents that are already tracked as live hook-fed agents. A live agent's
 *  session id is the stem of its transcript filename (sessionIdFromTranscript); a background agent's
 *  id IS its session id. Same id => same session => show it once (the live, richer one wins). */
export function dedupBackgroundAgents(background: AgentVM[], liveAgents: AgentVM[]): AgentVM[] {
    const liveSessionIds = new Set(liveAgents.map((a) => sessionIdFromTranscript(a.transcriptPath)).filter(Boolean));
    return background.filter((b) => !liveSessionIds.has(b.id));
}
