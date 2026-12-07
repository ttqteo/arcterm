// The fixture behind agent-subagents-transcript: one claude parent ("fix-plan-parse") whose transcript spawns six
// subagents, each child with its transcript and meta file under <session>/subagents/. Ported from the fork's
// scripts/cdp/transcript-subagents-fixture.mjs onto agent-page-fixtures.mjs's writers; pure Node (the page side, arrange and
// teardown, is the scenario's).
//
//   turn 1  the user asks for a guide check; a background general-purpose child ("Check the plan guide is current")
//   turn 2  its completed task notification, and the parent's reply
//   turn 3  the user asks for the fix, and the parent spawns, in this order:
//           a finished foreground Explore ("List the plan format tests", 14 tools),
//           a foreground Plan the user stopped ("Draft the parse fix plan", 4 tools, its file ends on the interrupt marker
//           and its meta says stoppedByUser; the parent never got a result for it),
//           two running background general-purpose children ("Research app store gaps" on a WebFetch, then "Audit the
//           release notes" on a Read), and a running foreground Explore ("Find where plans are parsed", on a Grep, 9 tools)
//
// The audit child's first prompt differs from its spawn's, so only its meta's toolUseId joins it. The parent only works: it
// has no turn end, so every unanswered Agent call is a live one. advanceFind moves the Explore on to its next call (a
// Read after its Grep), finishFind ends it. Every time is fixed off `now`, so writing again with the same `now` rewrites
// the same files.

import { appendFileSync } from "node:fs";
import {
    assistantText,
    interrupted,
    taskNotification,
    toolResult,
    toolUse,
    userText,
    writeSubagent,
    writeSubagentMeta,
    writeTranscript,
} from "./agent-page-fixtures.mjs";

export const PARENT_NAME = "fix-plan-parse";
export const SESSION = "fix-plan-parse";
const SEC = 1_000;
const MIN = 60 * SEC;

const EXPLORE = "Explore";
const PLAN = "Plan";
const GENERAL = "general-purpose";

// each child: its id, its spawn's Agent call, and what its own transcript holds. tools counts every tool call in the
// file, the running one included; current is the running call
export const SUBAGENTS = {
    tests: {
        agentId: "fxlisttests",
        toolUseId: "toolu_fx_list_tests",
        type: EXPLORE,
        description: "List the plan format tests",
        prompt: "List the tests that cover the plan format in pkg/jarvis.",
        background: false,
        tools: 14,
    },
    find: {
        agentId: "fxfindparse",
        toolUseId: "toolu_fx_find_parse",
        type: EXPLORE,
        description: "Find where plans are parsed",
        prompt: "Find every place a plan file is parsed.",
        background: false,
        tools: 9,
        current: { name: "Grep", input: { pattern: "parsePlan(", path: "pkg/" } },
        // the call advanceFind starts after the Grep
        next: { name: "Read", input: { file_path: "C:\\arc-verify-agent-fixture\\planparse.go" } },
    },
    stopped: {
        agentId: "fxstopped",
        toolUseId: "toolu_fx_stopped",
        type: PLAN,
        description: "Draft the parse fix plan",
        prompt: "Draft a plan for the plan parse fix.",
        background: false,
        tools: 4,
        stopped: true,
    },
    research: {
        agentId: "fxresearch",
        toolUseId: "toolu_fx_research",
        type: GENERAL,
        description: "Research app store gaps",
        prompt: "Research which app store review rules the release could trip.",
        background: true,
        tools: 5,
        current: {
            name: "WebFetch",
            input: {
                url: "https://developer.apple.com/app-store/review/guidelines/",
                prompt: "List the rules on plan files.",
            },
        },
    },
    audit: {
        agentId: "fxaudit",
        toolUseId: "toolu_fx_audit",
        type: GENERAL,
        description: "Audit the release notes",
        prompt: "Audit the release notes against the merged changes.",
        // the child's own first prompt, reworded from its spawn's
        childPrompt: "Check each release note entry against the merged pull requests.",
        background: true,
        tools: 3,
        current: { name: "Read", input: { file_path: "C:\\arc-verify-agent-fixture\\RELEASE_NOTES.md" } },
    },
    guide: {
        agentId: "fxguide",
        toolUseId: "toolu_fx_guide",
        type: GENERAL,
        description: "Check the plan guide is current",
        prompt: "Check docs/orchestrator-guide.md still matches the plan format.",
        background: true,
        tools: 6,
    },
};

// a finished child's report, and its last words
const REPORT = (sub) => `${sub.description}: done.`;
const iso = (ms) => new Date(ms).toISOString();

// the id of a child's running call, and of the one advanceFind starts after it
const currentId = (sub) => `${sub.toolUseId}_current`;
const nextId = (sub) => `${sub.toolUseId}_next`;

// the completed calls before a child's running one or its end: reads of numbered files, spaced over [from, to)
function completedCalls(sub, n, from, to) {
    const step = (to - from) / Math.max(n, 1);
    return Array.from({ length: n }, (_, i) => {
        const id = `${sub.toolUseId}_c${i}`;
        const at = from + i * step;
        return [
            toolUse(id, "Read", { file_path: `C:\\arc-verify-agent-fixture\\${sub.agentId}-${i}.go` }, { ts: iso(at) }),
            toolResult(id, `package jarvis // ${i}`, { ts: iso(at + step / 2) }),
        ];
    }).flat();
}

// a child's transcript: its prompt and calls, then (one with a current call) its running call, then (finished) a
// terminal reply, or (stopped) the interrupt marker
function childLines(sub, { start, end, finished, currentAt }) {
    const lines = [userText(sub.childPrompt ?? sub.prompt, { ts: iso(start) })];
    if (currentAt == null) {
        lines.push(...completedCalls(sub, sub.tools, start + SEC, end - SEC));
    } else {
        lines.push(...completedCalls(sub, sub.tools - 1, start + SEC, currentAt - SEC));
        lines.push(toolUse(currentId(sub), sub.current.name, sub.current.input, { ts: iso(currentAt) }));
    }
    if (sub.stopped) {
        lines.push(interrupted({ ts: iso(end) }));
    } else if (finished) {
        lines.push(assistantText(REPORT(sub), { ts: iso(end) }));
    }
    return lines;
}

const spawnCall = (sub, at) =>
    toolUse(
        sub.toolUseId,
        "Agent",
        {
            subagent_type: sub.type,
            description: sub.description,
            prompt: sub.prompt,
            ...(sub.background ? { run_in_background: true } : {}),
        },
        { ts: iso(at) }
    );

const launchAck = (sub, at) =>
    toolResult(sub.toolUseId, `Async agent launched successfully.\nagentId: ${sub.agentId}`, {
        ts: iso(at),
        toolUseResult: { isAsync: true, status: "async_launched", agentId: sub.agentId },
    });

const report = (sub, at) =>
    toolResult(sub.toolUseId, REPORT(sub), {
        ts: iso(at),
        toolUseResult: { status: "completed", agentId: sub.agentId },
    });

// the child's transcript and its meta file, as Claude Code writes them. A finished child's meta says so; a stopped one's
// says stoppedByUser instead
function writeChild(dir, sub, times) {
    const path = writeSubagent(dir, SESSION, sub.agentId, childLines(sub, times));
    writeSubagentMeta(dir, SESSION, sub.agentId, {
        agentType: sub.type,
        description: sub.description,
        toolUseId: sub.toolUseId,
        requestShape: sub.background ? "background" : "foreground",
        ...(times.finished ? { finished: true } : {}),
        ...(sub.stopped ? { stoppedByUser: true } : {}),
    });
    return path;
}

/** Write the parent and its six children under dir. Returns their paths, keyed like SUBAGENTS, and the `now` every time
 *  is fixed off. */
export function writeSubagentsFixture(dir, { now = Date.now() } = {}) {
    const S = SUBAGENTS;
    const t1 = now - 20 * MIN;
    const guideEnd = t1 + 6 * MIN;
    const t3 = now - 8 * MIN;
    const at = {
        tests: { spawn: t3 + 10 * SEC, end: now - 5 * MIN },
        stopped: { spawn: now - 4 * MIN - 55 * SEC, end: now - 4 * MIN - 10 * SEC },
        research: { spawn: now - 4 * MIN - 50 * SEC, current: now - 30 * SEC },
        audit: { spawn: now - 4 * MIN, current: now - 20 * SEC },
        find: { spawn: now - 3 * MIN - 50 * SEC, current: now - 10 * SEC },
    };
    const parentPath = writeTranscript(dir, SESSION, [
        userText("Check the plan guide is current, in the background.", { ts: iso(t1) }),
        spawnCall(S.guide, t1 + 5 * SEC),
        launchAck(S.guide, t1 + 6 * SEC),
        assistantText("The guide check runs in the background.", { ts: iso(t1 + 10 * SEC) }),
        taskNotification({
            taskId: S.guide.agentId,
            toolUseId: S.guide.toolUseId,
            status: "completed",
            summary: `Agent "${S.guide.description}" completed`,
            ts: iso(guideEnd + 2 * SEC),
        }),
        assistantText("The plan guide is current.", { ts: iso(guideEnd + 10 * SEC) }),
        userText("Fix the plan parse bug.", { ts: iso(t3) }),
        spawnCall(S.tests, at.tests.spawn),
        report(S.tests, at.tests.end + SEC),
        spawnCall(S.stopped, at.stopped.spawn),
        spawnCall(S.research, at.research.spawn),
        launchAck(S.research, at.research.spawn + SEC),
        spawnCall(S.audit, at.audit.spawn),
        launchAck(S.audit, at.audit.spawn + SEC),
        spawnCall(S.find, at.find.spawn),
    ]);
    const childPaths = {
        guide: writeChild(dir, S.guide, { start: t1 + 6 * SEC, end: guideEnd, finished: true }),
        tests: writeChild(dir, S.tests, { start: at.tests.spawn + SEC, end: at.tests.end, finished: true }),
        stopped: writeChild(dir, S.stopped, { start: at.stopped.spawn + SEC, end: at.stopped.end }),
        research: writeChild(dir, S.research, { start: at.research.spawn + SEC, currentAt: at.research.current }),
        audit: writeChild(dir, S.audit, { start: at.audit.spawn + SEC, currentAt: at.audit.current }),
        find: writeChild(dir, S.find, { start: at.find.spawn + SEC, currentAt: at.find.current }),
    };
    return { parentPath, childPaths, now };
}

/** The running Explore moves on: its Grep gets a result and a Read starts after it, so its listing reads 10 tools and
 *  names the Read. */
export function advanceFind(childPath, at = Date.now()) {
    const next = SUBAGENTS.find.next;
    appendFileSync(
        childPath,
        [
            toolResult(currentId(SUBAGENTS.find), "ok", { ts: iso(at) }),
            toolUse(nextId(SUBAGENTS.find), next.name, next.input, { ts: iso(at + 1) }),
        ].join("\n") + "\n"
    );
}

/** The Explore ends, after advanceFind: its Read gets a result and a terminal reply ends the child, so its listing reads
 *  done. The parent's spawn stays unanswered, so only the child's own file says it ended. */
export function finishFind(childPath, at = Date.now()) {
    appendFileSync(
        childPath,
        [
            toolResult(nextId(SUBAGENTS.find), "ok", { ts: iso(at) }),
            assistantText(REPORT(SUBAGENTS.find), { ts: iso(at + 1) }),
        ].join("\n") + "\n"
    );
}
