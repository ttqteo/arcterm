// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { AgentActionEntry, AgentEntry, EditFile } from "./agentsviewmodel";
import { SWITCH_NOTE, withResultLines } from "./chatinitiative";
import { sameChatItem } from "./chatitemeq";
import {
    agentWentOn,
    bashMode,
    canSendNow,
    CHAT_EARLIER_TURNS,
    CHAT_RENDER_STEP,
    chatItems,
    compactingNow,
    earlierTurnStart,
    SEND_NOW_KEYS,
    shownItems,
    slashParts,
    turnStatsLabel,
    workingLine,
    type AgentPart,
    type ChatItem,
} from "./chatmodel";
import { runBlock } from "./chatsleepbash";

// the engine's own texts, written by pkg/orchestrate's TestViewModFixtures (the arc view mod reads them the same way)
const TESTDATA = fileURLToPath(new URL("../../../../claude/arc-view-mod/testdata/", import.meta.url));

function fixture(name: string): string {
    return readFileSync(`${TESTDATA}${name}.txt`, "utf8");
}

const action = (verb: string, extra: Partial<AgentActionEntry> = {}): AgentEntry => ({
    kind: "action",
    verb,
    target: `${verb}-target`,
    ...extra,
});

const file = (path: string, adds: number, dels: number): EditFile => ({
    path,
    badge: "M",
    adds,
    dels,
    lines: [{ sign: "+", text: `${path}:+${adds}` }],
});

const edit = (...files: EditFile[]): AgentEntry => action("edited", { detail: { kind: "edit", files } });

const you = (text: string): AgentEntry => ({ kind: "user", text });
const says = (text: string): AgentEntry => ({ kind: "message", text });

const POINTER =
    "Your instructions are in the file C:/work/app/.arc/prompts/run-1234-lead.md (too long for a command line). Read the whole file now and follow it exactly, as if it were this message.";

function agentOf(items: ChatItem[], at: number) {
    const item = items[at];
    if (item?.kind !== "agent") {
        throw new Error(`item ${at} is ${item?.kind}, not an agent group`);
    }
    return item;
}

describe("chatItems", () => {
    it("carries the record uuid onto your bubble and the agent's prose", () => {
        const items = chatItems([
            { kind: "user", text: "hello", uuid: "u1" },
            { kind: "message", text: "hi", uuid: "a1" },
        ]);
        expect(items[0]).toMatchObject({ kind: "you", text: "hello", uuid: "u1" });
        expect(items[1]).toMatchObject({ kind: "agent", parts: [{ kind: "prose", text: "hi", uuid: "a1" }] });
    });

    it("leaves the uuid off an item whose entry has none", () => {
        const items = chatItems([you("hello"), says("hi")]);
        expect(items[0]).not.toHaveProperty("uuid");
        expect(agentOf(items, 1).parts[0]).not.toHaveProperty("uuid");
    });

    it("turns an empty transcript into no items", () => {
        expect(chatItems([])).toEqual([]);
    });

    it("shows only what the person wrote when their message carried initiative result lines (result line)", () => {
        const sent = withResultLines(["initiative: added note to Auth (effort:ab12) › 2"], "now the tests");
        const wrapped = `<pasted_content id="45ce">\n${sent}\n</pasted_content id="45ce">`;
        for (const text of [sent, wrapped]) {
            const items = chatItems([{ kind: "user", text, uuid: "u1" }, says("ok")]);
            expect(items[0]).toMatchObject({ kind: "you", text: "now the tests", uuid: "u1" });
        }
        // a message that only mentions `initiative:` mid-text is left alone
        const mention = "see below\ninitiative: added by hand";
        expect(chatItems([you(mention)])[0]).toMatchObject({ kind: "you", text: mention });
    });

    it("draws the `!` runs a message carried from the agent's sleep as rows over its bubble", () => {
        const ran = runBlock({ command: "npm test", stdout: "1 failing\n", stderr: "boom\n", exit: 1 });
        const sent = withResultLines(["initiative: added note to Auth (effort:ab12)", ran], "fix it");
        const wrapped = `<pasted_content id="45ce">\n${sent}\n</pasted_content id="45ce">`;
        for (const text of [sent, wrapped]) {
            const items = chatItems([{ kind: "user", text, uuid: "u1" }, says("ok")]);
            expect(items[0]).toMatchObject({
                kind: "you",
                command: "! npm test",
                shell: { output: "1 failing", error: "boom" },
                asleep: "Ran while asleep · exit 1",
            });
            expect(items[1]).toMatchObject({ kind: "you", text: "fix it", uuid: "u1" });
        }
    });

    it("carries the chunk a message moved the agent to, and none on a plain message", () => {
        const sent = withResultLines(["initiative: switched you to chunk 3 Fix the gate (effort:e1)"], "go on");
        const items = chatItems([you(sent), says("ok"), you("next")]);
        expect(items[0]).toMatchObject({ kind: "you", text: "go on", chunk: { n: 3, label: "Fix the gate" } });
        expect(items[2]).not.toHaveProperty("chunk");
        expect(items[0]).not.toHaveProperty("switchNote");
    });

    it("marks the band's own switch message, and only behind a switched line", () => {
        const line = "initiative: switched you to chunk 32 Agent tree refetches (effort:e1)";
        const items = chatItems([you(withResultLines([line], SWITCH_NOTE)), says("ok"), you(SWITCH_NOTE)]);
        expect(items[0]).toMatchObject({ kind: "you", chunk: { n: 32 }, switchNote: true });
        expect(items[2]).not.toHaveProperty("switchNote");
    });

    it("gives a plain exchange one 'you' and one agent group of prose, work, prose: no file chips after the work", () => {
        const items = chatItems([
            you("fix the parser"),
            says("On it."),
            action("read"),
            edit(file("a.ts", 3, 1)),
            says("Done."),
        ]);
        expect(items.map((i) => i.kind)).toEqual(["you", "agent"]);
        expect(items[0]).toEqual({ kind: "you", key: expect.any(String), text: "fix the parser" });
        const group = agentOf(items, 1);
        expect(group.parts.map((p) => p.kind)).toEqual(["prose", "work", "prose"]);
        expect(group.parts[0]).toEqual({ kind: "prose", text: "On it." });
        const work = group.parts[1];
        expect(work.kind === "work" && work.work.actions.map((a) => a.verb)).toEqual(["read", "edited"]);
        expect(group.parts[2]).toEqual({ kind: "prose", text: "Done." });
    });

    it("is the work part alone for work that edited nothing", () => {
        const group = agentOf(chatItems([action("read"), action("grep")]), 0);
        expect(group.parts.map((p) => p.kind)).toEqual(["work"]);
    });

    it("starts a new agent group at each message of yours", () => {
        const items = chatItems([you("one"), says("a"), you("two"), action("bash"), says("b")]);
        expect(items.map((i) => i.kind)).toEqual(["you", "agent", "you", "agent"]);
        expect(agentOf(items, 3).parts.map((p) => p.kind)).toEqual(["work", "prose"]);
    });

    it("keeps your pasted images on the bubble", () => {
        const [item] = chatItems([{ kind: "user", text: "look", images: ["data:image/png;base64,AAAA"] }]);
        expect(item).toMatchObject({ kind: "you", text: "look", images: ["data:image/png;base64,AAAA"] });
    });

    it("keeps a bubble that is only an image, with no text", () => {
        const [item] = chatItems([{ kind: "user", text: "", images: ["data:image/png;base64,AAAA"] }]);
        expect(item).toMatchObject({ kind: "you", text: "", images: ["data:image/png;base64,AAAA"] });
    });

    it("leaves images off a bubble that had none", () => {
        const [item] = chatItems([you("hi")]);
        expect("images" in item).toBe(false);
    });

    it("turns a slash command you typed into a 'you' carrying the command", () => {
        const items = chatItems([
            { kind: "command", name: "/review", args: "PR #402" },
            { kind: "command", name: "/clear" },
            { kind: "command", name: "brainstorming", args: "design x", isSkill: true },
        ]);
        expect(items).toEqual([
            {
                kind: "you",
                key: expect.any(String),
                command: "/review PR #402",
                slash: { name: "review", args: "PR #402", isSkill: true },
            },
            {
                kind: "you",
                key: expect.any(String),
                command: "/clear",
                slash: { name: "clear", args: "", isSkill: false },
            },
            {
                kind: "you",
                key: expect.any(String),
                command: "/brainstorming design x",
                slash: { name: "brainstorming", args: "design x", isSkill: true },
            },
        ]);
    });

    it("splits a slash command into its name, its args and whether it is a skill, for the pill that draws it", () => {
        const slash = (entry: AgentEntry) => {
            const [item] = chatItems([entry]);
            return "command" in item ? item.slash : undefined;
        };
        // Claude's names carry the slash, which the pill does not: a built-in with args, a skill, a plugin's skill
        expect(slash({ kind: "command", name: "/compact", args: "keep the API notes" })).toEqual({
            name: "compact",
            args: "keep the API notes",
            isSkill: false,
        });
        expect(slash({ kind: "command", name: "/review" })).toEqual({ name: "review", args: "", isSkill: true });
        expect(slash({ kind: "command", name: "/superpowers:brainstorming", args: "idea" })).toEqual({
            name: "superpowers:brainstorming",
            args: "idea",
            isSkill: true,
        });
        // pi reports `isSkill` and its names carry no slash; a pi skill is one even under a built-in's name
        expect(slash({ kind: "command", name: "grilling", isSkill: true })).toEqual({
            name: "grilling",
            args: "",
            isSkill: true,
        });
        expect(slash({ kind: "command", name: "compact", isSkill: true })).toEqual({
            name: "compact",
            args: "",
            isSkill: true,
        });
        // the copy text stays what was typed
        const [item] = chatItems([{ kind: "command", name: "/compact", args: "keep the API notes" }]);
        expect("command" in item && item.command).toBe("/compact keep the API notes");
    });

    it("turns a bash-mode command you ran into a 'you' carrying the command and, once it lands, its output", () => {
        const items = chatItems([
            { kind: "command", name: "!", args: "task install", shell: { output: "done", error: "" } },
            { kind: "command", name: "!", args: "sleep 60" },
        ]);
        expect(items).toEqual([
            { kind: "you", key: expect.any(String), command: "! task install", shell: { output: "done", error: "" } },
            { kind: "you", key: expect.any(String), command: "! sleep 60" },
        ]);
        // toEqual ignores an undefined field: a bash-mode command has no `slash` at all, its branch draws no pill
        expect(items.some((i) => "slash" in i)).toBe(false);
    });

    it("carries a slash command's output, and says a panel that left nothing to show opened in the terminal", () => {
        const items = chatItems([
            {
                kind: "command",
                name: "/goal",
                args: "tests pass",
                shell: { output: "Goal set: tests pass", error: "" },
            },
            { kind: "command", name: "/config", shell: { output: "Config dialog dismissed", error: "" } },
            { kind: "command", name: "/usage" },
            { kind: "command", name: "/model", shell: { output: "Set model to Opus", error: "" } },
            { kind: "command", name: "/clear" },
        ]);
        expect(items).toEqual([
            {
                kind: "you",
                key: expect.any(String),
                command: "/goal tests pass",
                slash: { name: "goal", args: "tests pass", isSkill: false },
                shell: { output: "Goal set: tests pass", error: "" },
            },
            {
                kind: "you",
                key: expect.any(String),
                command: "/config",
                slash: { name: "config", args: "", isSkill: false },
                terminal: true,
            },
            {
                kind: "you",
                key: expect.any(String),
                command: "/usage",
                slash: { name: "usage", args: "", isSkill: false },
                terminal: true,
            },
            {
                kind: "you",
                key: expect.any(String),
                command: "/model",
                slash: { name: "model", args: "", isSkill: false },
                shell: { output: "Set model to Opus", error: "" },
            },
            {
                kind: "you",
                key: expect.any(String),
                command: "/clear",
                slash: { name: "clear", args: "", isSkill: false },
            },
        ]);
    });

    it("reads the pill's parts of a pending bare panel command the way a sent item's are", () => {
        expect(slashParts("/theme")).toEqual({ name: "theme", args: "", isSkill: false });
        expect(slashParts("/review", "PR #402")).toEqual({ name: "review", args: "PR #402", isSkill: true });
        expect(slashParts("brainstorming", undefined, true)).toEqual({
            name: "brainstorming",
            args: "",
            isSkill: true,
        });
    });

    it("gives a skill's printed output the skill's slash, so its card wears the skill pill", () => {
        const [item] = chatItems([
            { kind: "command", name: "/review", args: "PR #402", shell: { output: "No findings", error: "" } },
        ]);
        expect(item).toMatchObject({
            command: "/review PR #402",
            slash: { name: "review", args: "PR #402", isSkill: true },
            shell: { output: "No findings", error: "" },
        });
    });

    it("carries a /btw's side answer, or why there is none, on its command", () => {
        const items = chatItems([
            { kind: "command", name: "/btw", args: "which file?", btw: { answer: "`a.ts`" } },
            { kind: "command", name: "/btw", args: "why?", btw: { failure: "the reply was empty" } },
        ]);
        expect(items).toEqual([
            { kind: "you", key: expect.any(String), command: "/btw which file?", btw: { answer: "`a.ts`" } },
            { kind: "you", key: expect.any(String), command: "/btw why?", btw: { failure: "the reply was empty" } },
        ]);
        // a /btw is its own card, not a pill: no `slash` on it
        expect(items.some((i) => "slash" in i)).toBe(false);
    });

    it("draws compactions, interruptions and background notifications as markers between agent groups", () => {
        const items = chatItems([
            you("go"),
            says("working"),
            { kind: "interrupted" },
            says("resumed"),
            { kind: "compaction", trigger: "auto", preTokens: 100, postTokens: 10 },
            { kind: "notification", summary: "child done", status: "completed" },
        ]);
        expect(items.map((i) => i.kind)).toEqual(["you", "agent", "marker", "agent", "marker", "marker"]);
        expect(items[2]).toMatchObject({ kind: "marker", item: { kind: "interrupted" } });
        expect(items[4]).toMatchObject({
            kind: "marker",
            item: { kind: "compaction", trigger: "auto", preTokens: 100 },
        });
        expect(items[5]).toMatchObject({ kind: "marker", item: { kind: "notification", summary: "child done" } });
    });

    it("draws a memory lint notice as a marker and splits the agent's side at it", () => {
        const items = chatItems([
            says("hello"),
            { kind: "memlint", dir: "/m", problems: ["a.md is not in MEMORY.md"] },
            says("again"),
        ]);
        expect(items.map((i) => i.kind)).toEqual(["agent", "marker", "agent"]);
        expect(items[1]).toMatchObject({
            kind: "marker",
            item: { kind: "memlint", dir: "/m", problems: ["a.md is not in MEMORY.md"] },
        });
    });

    it("marks only the last memory lint notice newest, inside the marker's item", () => {
        const notice = (dir: string, n: number): AgentEntry => ({
            kind: "memlint",
            dir,
            problems: Array.from({ length: n }, (_, i) => `p${i}`),
        });
        const items = chatItems([notice("/m", 2), you("go"), says("ok"), notice("/m", 7), notice("/other", 1)]);
        const memlints = items.flatMap((i) => (i.kind === "marker" && i.item.kind === "memlint" ? [i.item] : []));
        expect(memlints.map((m) => m.problems.length)).toEqual([2, 7, 1]);
        expect(memlints.map((m) => "newest" in m && m.newest === true)).toEqual([false, false, true]);
        // a lone notice is the newest
        const lone = chatItems([notice("/m", 3)]);
        expect(lone[0]).toMatchObject({ kind: "marker", item: { kind: "memlint", newest: true } });
    });

    // ChatConversation keeps a drawn item while sameChatItem says it did not change, and a marker is compared by its item
    // (chatitemeq.ts): the flag has to be in the item for an older card to be redrawn read-only when a newer notice lands
    it("makes an older notice's marker differ from its kept copy once a newer notice lands", () => {
        const notice = (n: number): AgentEntry => ({ kind: "memlint", dir: "/m", problems: [`p${n}`] });
        const before = chatItems([notice(1), says("ok")]);
        const after = chatItems([notice(1), says("ok"), notice(2)]);
        expect(before[0]).toMatchObject({ kind: "marker", item: { newest: true } });
        expect(after[0]).toMatchObject({ kind: "marker", item: { problems: ["p1"] } });
        expect(sameChatItem(before[0], after[0])).toBe(false);
        // and a transcript that grew without a new notice leaves the card as it was
        expect(sameChatItem(before[0], chatItems([notice(1), says("ok"), says("more")])[0])).toBe(true);
    });

    it("leaves other markers without a newest flag", () => {
        const items = chatItems([{ kind: "interrupted" }, { kind: "memlint", dir: "/m", problems: ["p"] }]);
        const first = items[0];
        expect(first.kind === "marker" && "newest" in first.item).toBe(false);
    });
});

describe("what arcterm typed", () => {
    it("reads a run's launch prompt as a 'sent' card from the run, never a bubble", () => {
        const items = chatItems([you(fixture("plan-lead"))]);
        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({
            kind: "sent",
            from: "run",
            header: "run lead · plan submitted · 2 principles",
        });
        const lines = (items[0] as Extract<ChatItem, { kind: "sent" }>).lines;
        expect(lines).toContain("run run-1234");
        expect(lines).toContain("spec C:/work/app/docs/superpowers/specs/2026-11-04-coach-design.md");
        expect(lines).toContain("plan C:/work/app/docs/superpowers/plans/2026-11-04-coach.md");
        expect(lines).toContain("effort effort:eff-9");
    });

    it("reads the pointer line a prompt too long for a command line leaves, naming the file without reading it", () => {
        const [item] = chatItems([you(POINTER)]);
        expect(item).toMatchObject({
            kind: "sent",
            from: "run",
            header: "run prompt · from a file",
            lines: ["C:/work/app/.arc/prompts/run-1234-lead.md"],
        });
    });

    it("reads a message another agent sent through the cockpit as a 'sent' card from the cockpit", () => {
        const [item] = chatItems([you(fixture("agent-message"))]);
        expect(item).toMatchObject({
            kind: "sent",
            from: "cockpit",
            header: "message · from design lead",
            lines: ["tab tab-1234", "rename the helper", "and rerun the tests"],
            tabId: "tab-1234",
            markdown: "rename the helper\nand rerun the tests",
        });
    });

    it("keeps a message's whole text as written, past six lines and with its blank lines, for the card's Markdown", () => {
        const body = [
            "Diagnose §13:",
            "",
            "1. `crash_before_sink` in 6 cases",
            "2. second",
            "",
            ...Array(8).fill("more"),
        ];
        const text = `[Message from agent "mit-thesis" (tab t-9), sent with wsh agents send. Not typed by the user.]\n${body.join("\n")}\n`;
        const [item] = chatItems([you(text)]);
        expect((item as Extract<ChatItem, { kind: "sent" }>).markdown).toBe(body.join("\n"));
    });

    it("gives no Markdown to a sent card that is not a message from an agent", () => {
        const [item] = chatItems([you(fixture("child-done"))]);
        expect(item).not.toHaveProperty("markdown");
    });

    it("reads a wake as a 'sent' card from the cockpit, headed by what the wake holds, one line per event", () => {
        const [item] = chatItems([you(fixture("wake"))]);
        expect(item).toEqual({
            kind: "sent",
            key: expect.any(String),
            from: "cockpit",
            header: "1 event · 1 question",
            lines: ["task t-3 failed (dispatch-unrecorded): the worker exited, retry spent", "1 question waiting"],
        });
    });

    it("reads a prompt that ends on a newline, which a line anchored to its end would otherwise miss", () => {
        const text = fixture("child-done");
        expect(chatItems([you(text)])[0].kind).toBe("sent");
        expect(chatItems([you(`${text}\n`)])[0].kind).toBe("sent");
        expect(chatItems([you(`${fixture("quick")}\n\n`)])[0].kind).toBe("sent");
    });

    it("keeps the text a bubble was typed with, trailing newline and all", () => {
        const [item] = chatItems([you("hello\n")]);
        expect(item).toMatchObject({ kind: "you", text: "hello\n" });
    });

    it("never reads any of the engine's own texts as a bubble of yours", () => {
        const names = [
            "quick",
            "lead-goal",
            "lead-goal-autonomous",
            "plan-lead",
            "plan-lead-replacement",
            "worker",
            "worker-dag",
            "reviewer",
            "plan-reviewer",
            "plan-reviewer-second",
            "verifier",
            "builder-check",
            "judge",
            "agent-message",
            "child-done",
            "child-cancelled",
            "builder-questions",
            "judged",
            "judge-failed",
            "for-later",
            "review-note",
            "wake",
            "autonomous-on",
            "autonomous-off",
        ];
        for (const name of names) {
            const [item] = chatItems([you(fixture(name))]);
            expect(item.kind, name).toBe("sent");
        }
    });

    it("reads a `brainstorm:` line as your message, so it can pair with its send record, not as a sent card", () => {
        const items = chatItems([{ kind: "user", text: "brainstorm: check", uuid: "u9" }]);
        expect(items).toEqual([{ kind: "you", key: "you:0", text: "brainstorm: check", uuid: "u9" }]);
        for (const line of [
            "brainstorm: confirm every guess",
            "brainstorm: builder answer: Fade",
            "brainstorm: run 3fa2c1d4",
            "brainstorm: approved\n",
        ]) {
            expect(chatItems([you(line)])[0], line).toMatchObject({ kind: "you", text: line });
        }
    });

    it("still reads the lines wavesrv sends by itself under `brainstorm:` as sent cards from the cockpit", () => {
        for (const name of ["judged", "judge-failed", "builder-questions"]) {
            expect(chatItems([you(fixture(name))])[0], name).toMatchObject({ kind: "sent", from: "cockpit" });
        }
    });

    it("still reads another agent's message and a child run's line as sent cards", () => {
        expect(chatItems([you(fixture("agent-message"))])[0]).toMatchObject({ kind: "sent", from: "cockpit" });
        for (const name of ["child-done", "child-cancelled"]) {
            expect(chatItems([you(fixture(name))])[0], name).toMatchObject({ kind: "sent", from: "cockpit" });
        }
    });

    it("reads a message the pair relays as a sent item carrying the relay, not as the person's own text", () => {
        const [item] = chatItems([you(fixture("pair-message"))]);
        expect(item).toMatchObject({ kind: "sent", from: "cockpit" });
        const relay = (item as Extract<ChatItem, { kind: "sent" }>).relay;
        expect(relay).toMatchObject({ kind: "relay", messages: [{ from: "judge", name: "review", time: "14:02" }] });
        // it comes from the pair, not from an agent's tab: no tab on the item, the card finds the sender in the pair
        expect(item).not.toHaveProperty("tabId");
    });

    it("keeps the whole relay, past the six lines a sent card is cut to", () => {
        const [item] = chatItems([you(fixture("pair-relay-first"))]);
        const relay = (item as Extract<ChatItem, { kind: "sent" }>).relay;
        expect(relay?.kind === "relay" && relay.messages[0]?.text).toContain("```arc-judge");
    });

    it("reads the judge's brief and the end notice as relays too", () => {
        const kinds = ["pair-judge-brief", "pair-ended"].map(
            (name) => (chatItems([you(fixture(name))])[0] as Extract<ChatItem, { kind: "sent" }>).relay?.kind
        );
        expect(kinds).toEqual(["judgeBrief", "ended"]);
    });

    it("shows a pair text it cannot read whole, as Markdown", () => {
        const text = `[Message from agent "arcterm pair" (relayed by arcterm's pair of a working agent and its judge). Not typed by the user.]\nsomething new\n\nwith ${"a line ".repeat(3)}`;
        const [item] = chatItems([you(text)]);
        expect(item).toMatchObject({ kind: "sent", markdown: "something new\n\nwith a line a line a line" });
        expect(item).not.toHaveProperty("relay");
    });

    it("keeps a sent card to six lines", () => {
        const body = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join("\n");
        const text = `[Message from agent "lead" (tab tab-1), sent with wsh agents send. Not typed by the user. Its sender reads your reply with wsh agents read, so answer here and do not send one back.]\n${body}`;
        const [item] = chatItems([you(text)]);
        const lines = (item as Extract<ChatItem, { kind: "sent" }>).lines;
        expect(lines).toHaveLength(6);
        expect(lines[0]).toBe("tab tab-1");
        expect(lines[5]).toBe("line 5");
    });

    it("leaves a person's own text that merely mentions the engine as their bubble", () => {
        const [item] = chatItems([you("wake me when the run finished")]);
        expect(item).toMatchObject({ kind: "you", text: "wake me when the run finished" });
    });

    it("splits the exchange around a sent card: the card is neither you nor the agent", () => {
        const items = chatItems([you(POINTER), says("Reading it."), action("read"), you("thanks"), says("welcome")]);
        expect(items.map((i) => i.kind)).toEqual(["sent", "agent", "you", "agent"]);
    });
});

describe("keys", () => {
    it("are unique within a transcript", () => {
        const items = chatItems([
            you("a"),
            says("b"),
            action("read"),
            { kind: "interrupted" },
            { kind: "command", name: "/x" },
            you(POINTER),
            says("c"),
        ]);
        const keys = items.map((i) => i.key);
        expect(new Set(keys).size).toBe(keys.length);
    });

    it("stay the same when entries are appended", () => {
        const entries: AgentEntry[] = [you(POINTER), you("fix it"), says("On it."), action("read")];
        const before = chatItems(entries).map((i) => i.key);
        // more of the same work, a new reply, then a whole new exchange
        const longer = [...entries, action("grep"), says("Done."), you("again"), says("ok")];
        const after = chatItems(longer).map((i) => i.key);
        expect(after.slice(0, before.length)).toEqual(before);
        expect(after.length).toBeGreaterThan(before.length);
    });

    it("name an agent group by its first entry, so a tool landing before its prose still keeps the key", () => {
        const first = chatItems([you("go"), action("read")]);
        const later = chatItems([you("go"), action("read"), says("found it")]);
        expect(first.map((i) => i.key)).toEqual(later.map((i) => i.key));
    });
});

describe("turnStatsLabel", () => {
    const at = Date.parse("2026-11-10T14:30:00.000Z");

    it("reads as the TUI's: how long the turn has run, then its output tokens", () => {
        expect(turnStatsLabel({ startedAt: at, outputTokens: 860 }, at + 34_000)).toBe("34s · ↓ 860 tokens");
        expect(turnStatsLabel({ startedAt: at, outputTokens: 3_140 }, at + 71_000)).toBe("1m 11s · ↓ 3.1k tokens");
        expect(turnStatsLabel({ startedAt: at, outputTokens: 12_600 }, at + 3_725_000)).toBe("1h 2m · ↓ 13k tokens");
        expect(turnStatsLabel({ startedAt: at, outputTokens: 1_250_000 }, at + 5_000)).toBe("5s · ↓ 1.3M tokens");
    });

    it("leaves out tokens before the first reply lands, and a time it cannot know", () => {
        expect(turnStatsLabel({ startedAt: at, outputTokens: 0 }, at + 3_000)).toBe("3s");
        expect(turnStatsLabel({ startedAt: NaN, outputTokens: 42 }, at)).toBe("↓ 42 tokens");
        expect(turnStatsLabel({ startedAt: at, outputTokens: 1 }, at + 2_000)).toBe("2s · ↓ 1 token");
    });

    it("leaves out the time questions waited on you", () => {
        const waitedMs = 8 * 3_600_000 + 30 * 60_000;
        expect(turnStatsLabel({ startedAt: at, outputTokens: 22_000, waitedMs }, at + waitedMs + 540_000)).toBe(
            "9m 0s · ↓ 22k tokens"
        );
    });
});

describe("bashMode", () => {
    it("is on when the box starts with !, as Claude Code's own box reads it", () => {
        expect(bashMode("!")).toBe(true);
        expect(bashMode("! ls -la")).toBe(true);
        expect(bashMode("!git status")).toBe(true);
    });

    it("is off for text that only holds a ! later on, or starts with a space", () => {
        expect(bashMode("")).toBe(false);
        expect(bashMode("fix it!")).toBe(false);
        expect(bashMode(" !ls")).toBe(false);
        expect(bashMode("/clear")).toBe(false);
    });
});

describe("send now", () => {
    it("is Claude Code's ctrl+x ctrl+s chord, which every terminal sends as itself", () => {
        expect([...SEND_NOW_KEYS].map((c) => c.charCodeAt(0))).toEqual([0x18, 0x13]);
    });

    it("is offered only while Claude works, not while a prompt holds the keys or it waits", () => {
        expect(canSendNow("working")).toBe(true);
        expect(canSendNow("asking")).toBe(false);
        expect(canSendNow("idle")).toBe(false);
    });
});

describe("workingLine", () => {
    it("says Working while the agent works, whatever its activity", () => {
        expect(workingLine("working", undefined)).toBe("Working");
        expect(workingLine("working", "   ")).toBe("Working");
        // the running call is named by its stretch's own line, not again here
        expect(workingLine("working", "Bash: npm test")).toBe("Working");
    });

    it("says Compacting… while a compaction runs", () => {
        expect(workingLine("working", "compacting")).toBe("Compacting…");
        expect(compactingNow("working", "compacting")).toBe(true);
        expect(compactingNow("working", "running ls")).toBe(false);
        expect(compactingNow("idle", "compacting")).toBe(false);
    });

    it("is null when the agent is not working", () => {
        expect(workingLine("idle", "Bash: npm test")).toBeNull();
        expect(workingLine("asking", "Bash: npm test")).toBeNull();
        expect(workingLine("idle", undefined)).toBeNull();
    });
});

// the moments an agent item is cut at: a reviewer's verdict, the plan handoff, a `wsh runs start` call, a
// `wsh council start` call and a Doc review ask
describe("chatItems: verdict, handoff, run-start, council-start and Doc review parts", () => {
    const REVIEW = {
        kind: "code",
        reviewer: "code-reviewer",
        pass: false,
        note: "Two things to fix",
        findings: [{ severity: "Critical", file: "a.ts", line: 3, summary: "bad" }],
    };
    const block = (v: object = REVIEW): string => `\`\`\`arc-review\n${JSON.stringify(v)}\n\`\`\``;
    const kinds = (items: ChatItem[], at = 1): string[] => agentOf(items, at).parts.map((p) => p.kind);
    const part = (items: ChatItem[], p: number, at = 1) => agentOf(items, at).parts[p];

    // an Agent / Task call: the subagent it started
    const spawn = (description: string, subagentType?: string, toolUseId?: string): AgentEntry =>
        action("agent", { subagent: { description, ...(subagentType ? { subagentType } : {}), toolUseId } });
    const reported = (...summaries: string[]): AgentEntry =>
        action("reported", {
            outcome: "ok",
            findings: summaries.map((summary, i) => ({
                file: `f${i}.ts`,
                line: i + 1,
                summary,
                verdict: i === 0 ? "CONFIRMED" : "PLAUSIBLE",
            })),
        });
    const ask = (header: string, picked: string[] = [], extra: Partial<AgentActionEntry> = {}): AgentEntry =>
        action("asked", {
            outcome: picked.length > 0 ? "ok" : undefined,
            detail: {
                kind: "ask",
                questions: [
                    {
                        question: "Plan saved to `docs/plans/p.md`. How to run it?",
                        header,
                        options: [{ label: "Arc engine (Recommended)" }, { label: "Inline in this session" }],
                        picked,
                    },
                ],
            },
            ...extra,
        });
    const runsStart = (output: string, command = "wsh runs start --plan docs/plans/p.md"): AgentEntry =>
        action("bash", { outcome: "ok", detail: { kind: "bash", command, output, exit: 0 } });
    const councilStart = (output: string, command = 'wsh council start --feature "Scheduled tasks"'): AgentEntry =>
        action("bash", { outcome: "ok", detail: { kind: "bash", command, output, exit: 0 } });
    // a Doc review ask: `path` is the question's first line, which `parseDocReview` reads
    const docReview = (
        picked: string[] = [],
        typed?: string,
        path = "paper/intro.tex",
        header = "Doc review"
    ): AgentEntry =>
        action("asked", {
            outcome: picked.length > 0 ? "ok" : undefined,
            detail: {
                kind: "ask",
                questions: [
                    {
                        question: `${path}\n- the second paragraph is new`,
                        header,
                        options: [{ label: "Approve" }, { label: "Request changes" }],
                        picked,
                        ...(typed != null ? { typed } : {}),
                    },
                ],
            },
        });

    describe("an arc-review block in a reply", () => {
        it("cuts a reply with a block between two paragraphs into prose, verdict, prose", () => {
            const items = chatItems([
                you("review it"),
                { kind: "message", text: `Before.\n\n${block()}\n\nAfter.`, uuid: "m1" },
            ]);
            expect(kinds(items)).toEqual(["prose", "verdict", "prose"]);
            expect(part(items, 0)).toEqual({ kind: "prose", text: "Before.", uuid: "m1" });
            expect(part(items, 1)).toMatchObject({ kind: "verdict", key: "verdict:1", verdict: REVIEW });
            expect(part(items, 2)).toEqual({ kind: "prose", text: "After.", uuid: "m1" });
        });

        it("leaves no empty prose part when the block is the whole reply", () => {
            expect(kinds(chatItems([you("x"), says(block())]))).toEqual(["verdict"]);
        });

        it("leaves a block that does not parse in the prose, as one part with the text as written", () => {
            const broken = `Look:\n\n\`\`\`arc-review\n{ not json\n\`\`\`\n\nDone.`;
            const items = chatItems([you("x"), says(broken)]);
            expect(kinds(items)).toEqual(["prose"]);
            expect(part(items, 0)).toEqual({ kind: "prose", text: broken });
        });

        it("leaves a reply with no block exactly as it was written", () => {
            const text = "  A reply with trailing space.  \n\n";
            expect(part(chatItems([you("x"), says(text)]), 0)).toEqual({ kind: "prose", text });
        });

        it("keys one block by its message, and several blocks of one message by their order in it", () => {
            const one = chatItems([you("x"), says(`a\n\n${block()}`)]);
            expect(part(one, 1)).toMatchObject({ key: "verdict:1" });
            const two = chatItems([you("x"), says(`${block()}\n\nand\n\n${block({ ...REVIEW, kind: "plan" })}`)]);
            expect(kinds(two)).toEqual(["verdict", "prose", "verdict"]);
            expect(part(two, 0)).toMatchObject({ key: "verdict:1.0" });
            expect(part(two, 2)).toMatchObject({ key: "verdict:1.1" });
        });

        it("pairs the block with the reviewer call its subagent field names", () => {
            const items = chatItems([
                you("go"),
                spawn("Review the plan", "superpowers:code-reviewer", "toolu_plan"),
                spawn("Review the code", "superpowers:code-reviewer", "toolu_code"),
                says(block({ ...REVIEW, subagent: "review the plan" })),
            ]);
            expect(kinds(items)).toEqual(["work", "verdict"]);
            expect(part(items, 1)).toMatchObject({
                kind: "verdict",
                reviewer: {
                    description: "Review the plan",
                    subagentType: "superpowers:code-reviewer",
                    toolUseId: "toolu_plan",
                    index: 1,
                },
            });
        });

        it("pairs a block that names no subagent with the nearest reviewer call before it", () => {
            const items = chatItems([
                you("go"),
                spawn("Explore the repo", "Explore", "toolu_explore"),
                spawn("Check the diff", "superpowers:code-reviewer", "toolu_old"),
                says("Round one."),
                spawn("Re-check the diff", "superpowers:code-reviewer", "toolu_new"),
                says(block()),
            ]);
            const verdict = agentOf(items, 1).parts.find((p) => p.kind === "verdict");
            expect(verdict).toMatchObject({ reviewer: { toolUseId: "toolu_new", index: 4 } });
        });

        it("pairs nothing when the item holds no reviewer call, and never reaches into an earlier group", () => {
            const lone = chatItems([you("go"), says(block())]);
            expect(part(lone, 0)).not.toHaveProperty("reviewer");
            const earlier = chatItems([
                you("one"),
                spawn("Review it", "superpowers:code-reviewer", "toolu_1"),
                you("two"),
                says(block()),
            ]);
            expect(part(earlier, 0, 3)).not.toHaveProperty("reviewer");
        });
    });

    describe("a ReportFindings call", () => {
        it("cuts the call out of the middle of a work stretch: work, verdict, work", () => {
            const items = chatItems([
                you("review"),
                action("read"),
                action("grep"),
                reported("first", "second"),
                action("bash"),
                edit(file("a.ts", 1, 0)),
            ]);
            expect(kinds(items)).toEqual(["work", "verdict", "work"]);
            const before = part(items, 0);
            const after = part(items, 2);
            expect(before.kind === "work" && before.work.actions.map((a) => a.verb)).toEqual(["read", "grep"]);
            expect(before.kind === "work" && before.work.startIndex).toBe(1);
            expect(after.kind === "work" && after.work.actions.map((a) => a.verb)).toEqual(["bash", "edited"]);
            expect(after.kind === "work" && after.work.startIndex).toBe(4);
            const verdict = part(items, 1);
            expect(verdict).toMatchObject({
                kind: "verdict",
                key: "verdict:3",
                verdict: { kind: "code", reviewer: "code-review", pass: false, note: "2 findings, 1 confirmed" },
            });
            expect(verdict.kind === "verdict" && verdict.verdict.findings.map((f) => f.severity)).toEqual([
                "Important",
                "Minor",
            ]);
        });

        it("leaves no empty work part around a call that is the whole stretch", () => {
            expect(kinds(chatItems([you("review"), reported("only")]))).toEqual(["verdict"]);
        });

        it("reads a clean review as a pass, and never pairs it with a reviewer subagent", () => {
            const items = chatItems([
                you("go"),
                spawn("Review the diff", "superpowers:code-reviewer", "t1"),
                reported(),
            ]);
            expect(kinds(items)).toEqual(["work", "verdict"]);
            const verdict = part(items, 1);
            expect(verdict).toMatchObject({ verdict: { pass: true, note: "No findings" } });
            expect(verdict).not.toHaveProperty("reviewer");
        });

        it("keeps the edits each piece of a cut stretch made in that piece, with no file chips after it", () => {
            const items = chatItems([you("go"), edit(file("a.ts", 2, 1)), reported("x"), edit(file("b.ts", 4, 0))]);
            expect(kinds(items)).toEqual(["work", "verdict", "work"]);
            expect(part(items, 0)).toMatchObject({ kind: "work", work: { adds: 2, dels: 1 } });
            expect(part(items, 2)).toMatchObject({ kind: "work", work: { adds: 4, dels: 0 } });
        });
    });

    describe("a Handoff ask", () => {
        it("cuts an unanswered Handoff ask out of its stretch as a handoff part holding the question", () => {
            const items = chatItems([you("plan it"), action("read"), ask("Handoff")]);
            expect(kinds(items)).toEqual(["work", "handoff"]);
            expect(part(items, 1)).toMatchObject({
                kind: "handoff",
                key: "handoff:2",
                question: { header: "Handoff", picked: [] },
            });
        });

        it("keeps the answer on the part once it landed", () => {
            const items = chatItems([you("plan it"), ask("Handoff", ["Arc engine (Recommended)"])]);
            expect(kinds(items)).toEqual(["handoff"]);
            expect(part(items, 0)).toMatchObject({ question: { picked: ["Arc engine (Recommended)"] } });
        });

        it("splits the stretch around it: work, handoff, work", () => {
            const items = chatItems([you("x"), action("read"), ask("Handoff"), action("bash")]);
            expect(kinds(items)).toEqual(["work", "handoff", "work"]);
        });

        it("cuts an ask of several questions as a plain ask even when one is headed Handoff", () => {
            const two = action("asked", {
                detail: {
                    kind: "ask",
                    questions: [
                        { question: "A?", header: "Handoff", options: [], picked: [] },
                        { question: "B?", header: "Scope", options: [], picked: [] },
                    ],
                },
            });
            expect(kinds(chatItems([you("x"), two]))).toEqual(["ask"]);
        });
    });

    describe("a plain ask", () => {
        it("cuts it out of its stretch as an ask part of its own: work, ask, work", () => {
            const items = chatItems([you("x"), action("read"), ask("Scope"), action("bash")]);
            expect(kinds(items)).toEqual(["work", "ask", "work"]);
            const before = part(items, 0);
            expect(before.kind === "work" && before.work.actions).toHaveLength(1);
            expect(part(items, 1)).toMatchObject({
                kind: "ask",
                key: "ask:2",
                ended: false,
                questions: [{ header: "Scope", picked: [] }],
            });
        });

        it("holds your answer and marks the call ended once its result landed", () => {
            const items = chatItems([you("x"), ask("Scope", ["Inline in this session"])]);
            expect(part(items, 0)).toMatchObject({
                kind: "ask",
                ended: true,
                questions: [{ picked: ["Inline in this session"] }],
            });
        });

        it("marks an ask turned down ended with no answer", () => {
            const items = chatItems([you("x"), ask("Scope", [], { outcome: "fail" })]);
            expect(part(items, 0)).toMatchObject({ kind: "ask", ended: true, questions: [{ picked: [] }] });
        });

        it("leaves an ask with no questions a tool line", () => {
            const empty = action("asked", { outcome: "ok", detail: { kind: "ask", questions: [] } });
            expect(kinds(chatItems([you("x"), empty]))).toEqual(["work"]);
        });
    });

    describe("a message to another agent", () => {
        const sh = (command: string, output: string, exit = 0): AgentEntry =>
            action("ran", { outcome: "ok", detail: { kind: "bash", command, output, exit } });
        const SENT = "sent to 12e2f9e1: it started a turn\nread the answer with: wsh agents read 12e2f9e1\n";

        it("draws a send after its call, which stays a tool line, with its text", () => {
            const items = chatItems([you("tell it"), action("read"), sh(`wsh agents send 12e2 "go on"`, SENT)]);
            expect(kinds(items)).toEqual(["work", "agentsend"]);
            const work = part(items, 0);
            expect(work.kind === "work" && work.work.actions.map((a) => a.verb)).toEqual(["read", "ran"]);
            expect(part(items, 1)).toEqual({
                kind: "agentsend",
                key: "agentsend:2",
                send: { tab: "12e2", text: "go on", how: "started" },
            });
        });

        it("reads a --file message from the Write that made the file, the latest one", () => {
            const wrote = (text: string) =>
                action("wrote", {
                    path: "C:\\tmp\\scratch\\msg.md",
                    detail: {
                        kind: "edit",
                        files: [
                            {
                                path: "C:\\tmp\\scratch\\msg.md",
                                badge: "A",
                                adds: 1,
                                dels: 0,
                                lines: text.split("\n").map((t) => ({ sign: "+" as const, text: t })),
                            },
                        ],
                    },
                });
            const items = chatItems([
                you("tell it"),
                wrote("old"),
                wrote("1. first\n\n2. `second`"),
                sh(`wsh agents send 12e2 --file /c/tmp/scratch/msg.md`, SENT),
            ]);
            expect(part(items, 1)).toMatchObject({
                kind: "agentsend",
                send: { file: "/c/tmp/scratch/msg.md", text: "1. first\n\n2. `second`" },
            });
        });

        it("draws the answer a --wait printed under the send", () => {
            const items = chatItems([you("ask it"), sh(`wsh agents send 12e2 "x" --wait`, `${SENT}All done.`)]);
            expect(kinds(items)).toEqual(["work", "agentsend", "agentanswer"]);
            expect(part(items, 2)).toEqual({
                kind: "agentanswer",
                key: "agentanswer:1",
                answer: { tab: "12e2", text: "All done." },
            });
        });

        it("draws the answer of a read run in the background at the Read of its output file", () => {
            const out = "C:\\Users\\me\\tasks\\bq1.output";
            const items = chatItems([
                you("ask it"),
                sh(`wsh agents send 12e2 "x"`, SENT),
                sh(
                    `wsh agents wait 12e2 && wsh agents read 12e2`,
                    `Command running in background with ID: bq1. Output is being written to: ${out}`
                ),
                says("waiting"),
                action("read", {
                    path: out,
                    detail: {
                        kind: "read",
                        snippet: "     1\t12e2f9e1 (lead) stopped working: it is idle\n     2\tSix are error_before.",
                    },
                }),
            ]);
            const parts = agentOf(items, 1).parts;
            expect(parts.map((p) => p.kind)).toEqual(["work", "agentsend", "work", "prose", "work", "agentanswer"]);
            expect(parts[5]).toMatchObject({ answer: { tab: "12e2", text: "Six are error_before." } });
        });

        it("leaves a read of another file in the work", () => {
            const items = chatItems([
                you("x"),
                action("read", { path: "a.ts", detail: { kind: "read", snippet: "1\tx" } }),
            ]);
            expect(kinds(items)).toEqual(["work"]);
        });
    });

    describe("a wsh runs start call", () => {
        it("splits the stretch after the call, which stays a tool line in the work before it", () => {
            const items = chatItems([
                you("run it"),
                action("read"),
                runsStart("started run 3fa21b0c (orchestrator, running) in main\n"),
            ]);
            expect(kinds(items)).toEqual(["work", "runstart"]);
            const work = part(items, 0);
            expect(work.kind === "work" && work.work.actions.map((a) => a.verb)).toEqual(["read", "bash"]);
            expect(part(items, 1)).toEqual({
                kind: "runstart",
                key: "runstart:2",
                anchor: { kind: "started", runId: "3fa21b0c" },
            });
        });

        it("goes on with a work part when the stretch goes on", () => {
            const items = chatItems([
                you("run it"),
                runsStart("queued q-17 (#1 in line)\n"),
                action("read"),
                action("grep"),
            ]);
            expect(kinds(items)).toEqual(["work", "runstart", "work"]);
            expect(part(items, 1)).toMatchObject({ key: "runstart:1", anchor: { kind: "queued", entryId: "q-17" } });
            const after = part(items, 2);
            expect(after.kind === "work" && after.work.startIndex).toBe(2);
        });

        it("makes no part for a call whose output names no run, or a command that is not wsh runs start", () => {
            expect(kinds(chatItems([you("x"), runsStart("error: no plan file\n")]))).toEqual(["work"]);
            expect(kinds(chatItems([you("x"), runsStart("started run 3fa21b0c (x)\n", "wsh runs list")]))).toEqual([
                "work",
            ]);
            // a Bash call still running has no output yet, hence no part
            expect(kinds(chatItems([you("x"), action("bash")]))).toEqual(["work"]);
        });

        it("puts the run's card straight after the stretch that edited files before the call", () => {
            const items = chatItems([you("x"), edit(file("a.ts", 1, 0)), runsStart("started run 3fa21b0c (x)\n")]);
            expect(kinds(items)).toEqual(["work", "runstart"]);
        });
    });

    describe("a wsh council start call", () => {
        const STARTED =
            "council 9f3a1c04d27b58e6 started: Scheduled tasks · review · UI feature panel · 4 experts · ≈ 14 calls · ~0.9M tokens\n";
        const QUEUED =
            "Queued after 0a1b2c3d4e5f6071 (Paper) · council 9f3a1c04d27b58e6 starts by itself when it ends\n";
        const NOT_RUN =
            "Not run: the person chose not to start a council now.\ncouncil 9f3a1c04d27b58e6 saved as not run; Start council in the app runs it\n";

        it("splits the stretch after the call, which stays a tool line in the work before it", () => {
            const items = chatItems([you("ask a council"), action("read"), councilStart(STARTED)]);
            expect(kinds(items)).toEqual(["work", "councilstart"]);
            const work = part(items, 0);
            expect(work.kind === "work" && work.work.actions.map((a) => a.verb)).toEqual(["read", "bash"]);
            expect(part(items, 1)).toEqual({
                kind: "councilstart",
                key: "councilstart:2",
                anchor: { kind: "started", councilId: "9f3a1c04d27b58e6", estimate: "≈ 14 calls · ~0.9M tokens" },
            });
        });

        it("reads a queued start and a refusal into their anchors", () => {
            expect(part(chatItems([you("x"), councilStart(QUEUED)]), 1)).toMatchObject({
                kind: "councilstart",
                anchor: { kind: "queued", councilId: "9f3a1c04d27b58e6" },
            });
            expect(part(chatItems([you("x"), councilStart(NOT_RUN)]), 1)).toMatchObject({
                kind: "councilstart",
                anchor: {
                    kind: "notrun",
                    councilId: "9f3a1c04d27b58e6",
                    reason: "Not run: the person chose not to start a council now.",
                },
            });
        });

        it("goes on with a work part when the stretch goes on", () => {
            const items = chatItems([you("x"), councilStart(STARTED), action("read"), action("grep")]);
            expect(kinds(items)).toEqual(["work", "councilstart", "work"]);
            expect(part(items, 1)).toMatchObject({ key: "councilstart:1" });
            const after = part(items, 2);
            expect(after.kind === "work" && after.work.startIndex).toBe(2);
        });

        it("makes no part for a call whose output names no council, or a command that is not wsh council start", () => {
            expect(kinds(chatItems([you("x"), councilStart("error: --feature is required\n")]))).toEqual(["work"]);
            expect(kinds(chatItems([you("x"), councilStart(STARTED, "wsh council wait 9f3a1c04d27b58e6")]))).toEqual([
                "work",
            ]);
            // a Bash call still running has no output yet, hence no part
            expect(kinds(chatItems([you("x"), action("bash")]))).toEqual(["work"]);
        });

        it("puts the council's card straight after the stretch that edited files before the call", () => {
            const items = chatItems([you("x"), edit(file("a.ts", 1, 0)), councilStart(STARTED)]);
            expect(kinds(items)).toEqual(["work", "councilstart"]);
        });

        it("leaves a wsh runs start call to the run card", () => {
            const items = chatItems([you("x"), runsStart("started run 3fa21b0c (x)\n")]);
            expect(kinds(items)).toEqual(["work", "runstart"]);
        });
    });

    describe("a wsh board draw call", () => {
        const DRAWN = 'Drawn on board "wavesrv-startup": +9 shapes, 0 changed, 0 removed.';
        const COMMAND = 'wsh board draw --board wavesrv-startup --context "how wavesrv starts"';
        const boardDraw = (output: string | null, command = COMMAND): AgentEntry =>
            output == null
                ? // still running: a draw waits for the drawer, and a call with no result has no detail
                  action("ran", { target: command })
                : action("ran", { outcome: "ok", detail: { kind: "bash", command, output, exit: 0 } });

        it("adds a part naming the board, and leaves the call a tool line in its stretch", () => {
            const items = chatItems([you("draw it"), action("read"), boardDraw(DRAWN)]);
            expect(kinds(items)).toEqual(["boarddraw", "work"]);
            expect(part(items, 0)).toEqual({ kind: "boarddraw", key: "boarddraw:2", board: "wavesrv-startup" });
            const work = part(items, 1);
            // not cut: the read and the draw are one stretch, which is why the part sits before it
            expect(work.kind === "work" && work.work.actions.map((a) => a.verb)).toEqual(["read", "ran"]);
        });

        it("adds it while the call still runs, and keeps the stretch's work as the last part", () => {
            const items = chatItems([you("draw it"), boardDraw(null)]);
            expect(kinds(items)).toEqual(["boarddraw", "work"]);
            expect(part(items, 0)).toMatchObject({ board: "wavesrv-startup" });
        });

        it("adds a part for each call, so two draws on one board are two parts for the card to fold into one", () => {
            const items = chatItems([
                you("draw it"),
                boardDraw(DRAWN),
                action("read"),
                boardDraw("", 'wsh board draw --board "Wavesrv-Startup" --ask "add the key"'),
            ]);
            const draws = agentOf(items, 1).parts.filter((p) => p.kind === "boarddraw");
            expect(draws.map((p) => p.kind === "boarddraw" && p.board)).toEqual(["wavesrv-startup", "Wavesrv-Startup"]);
        });

        it("draws the call's part for a failed draw too: the board may exist, and the call's own output says what failed", () => {
            const items = chatItems([you("x"), boardDraw('Couldn\'t draw on board "startup": the drawer failed')]);
            expect(kinds(items)).toEqual(["boarddraw", "work"]);
        });

        it("makes no part for another command, a call that named no board, one that never ran, or another tool", () => {
            expect(kinds(chatItems([you("x"), boardDraw(DRAWN, "wsh board list")]))).toEqual(["work"]);
            expect(kinds(chatItems([you("x"), boardDraw(DRAWN, 'wsh board draw --ask "x"')]))).toEqual(["work"]);
            expect(kinds(chatItems([you("x"), boardDraw(DRAWN, "echo wsh board draw --board a")]))).toEqual(["work"]);
            expect(
                kinds(
                    chatItems([
                        you("x"),
                        action("blocked", { outcome: "blocked", target: "wsh board draw --board a --ask x" }),
                    ])
                )
            ).toEqual(["work"]);
            expect(
                kinds(chatItems([you("x"), action("grep", { target: "wsh board draw --board a --ask x" })]))
            ).toEqual(["work"]);
        });

        it("keeps its stretch whole: a draw does not split the tool line the way a run or a council does", () => {
            const items = chatItems([you("x"), action("read"), boardDraw(DRAWN), action("grep")]);
            expect(kinds(items)).toEqual(["boarddraw", "work"]);
            const work = part(items, 1);
            expect(work.kind === "work" && work.work.actions).toHaveLength(3);
        });

        it("keeps the key of a draw as entries append after it", () => {
            const entries: AgentEntry[] = [you("go"), action("read"), boardDraw(DRAWN)];
            const keysOf = (es: AgentEntry[]): string[] =>
                agentOf(chatItems(es), 1)
                    .parts.filter((p) => p.kind === "boarddraw")
                    .map((p) => (p as { key: string }).key);
            expect(keysOf(entries)).toEqual(["boarddraw:2"]);
            expect(keysOf([...entries, says("Here it is."), action("grep")])).toEqual(["boarddraw:2"]);
        });

        it("leaves a wsh council start and a wsh runs start call to their own cards", () => {
            const items = chatItems([
                you("x"),
                councilStart("council 9f3a1c04d27b58e6 started: x · review · g · 4 experts · ≈ 1 calls · ~1k tokens\n"),
                runsStart("started run 3fa21b0c (x)\n"),
            ]);
            expect(kinds(items)).toEqual(["work", "councilstart", "work", "runstart"]);
        });
    });

    describe("a message forwarded from a board", () => {
        const FORWARD = '[From board "wavesrv-startup" · on wavesrv, SQLite · turn t-9]\nwhy two stores?';

        it("stays your message, with the marker as the text: a bubble draws the chip, not a card of arcterm's", () => {
            const items = chatItems([you(FORWARD), says("Because…")]);
            expect(items[0]).toMatchObject({ kind: "you", text: FORWARD });
            expect(items[0]).not.toHaveProperty("command");
        });
    });

    describe("a Doc review ask", () => {
        it("cuts a Doc review ask out of its stretch as a docreview part holding the question, with no tool line", () => {
            const items = chatItems([you("review it"), action("read"), docReview()]);
            expect(kinds(items)).toEqual(["work", "docreview"]);
            expect(part(items, 1)).toMatchObject({
                kind: "docreview",
                key: "docreview:2",
                question: { header: "Doc review", picked: [] },
            });
            const work = part(items, 0);
            expect(work.kind === "work" && work.work.actions.map((a) => a.verb)).toEqual(["read"]);
        });

        it("leaves no empty work part when the ask is the whole stretch", () => {
            expect(kinds(chatItems([you("x"), docReview()]))).toEqual(["docreview"]);
        });

        it("keeps the answer on the part once it landed", () => {
            const items = chatItems([you("x"), docReview(["Request changes"], "1. [intro] shorter")]);
            expect(kinds(items)).toEqual(["docreview"]);
            expect(part(items, 0)).toMatchObject({
                question: { picked: ["Request changes"], typed: "1. [intro] shorter" },
            });
        });

        it("splits the stretch around it: work, docreview, work", () => {
            const items = chatItems([you("x"), action("read"), docReview(), action("bash")]);
            expect(kinds(items)).toEqual(["work", "docreview", "work"]);
        });

        it("reads a markdown note as well as a LaTeX source", () => {
            expect(kinds(chatItems([you("x"), docReview([], undefined, "docs/notes/ideas.md")]))).toEqual([
                "docreview",
            ]);
        });

        it("takes a Spec review, a Plan review, a bad path and a plain ask for a plain ask", () => {
            for (const items of [
                chatItems([you("x"), action("read"), docReview([], undefined, "docs/specs/x.md", "Spec review")]),
                chatItems([you("x"), action("read"), docReview([], undefined, "docs/plans/p.md", "Plan review")]),
                chatItems([you("x"), action("read"), docReview([], undefined, "notes/intro.txt")]),
                chatItems([you("x"), action("read"), ask("Scope")]),
            ]) {
                expect(kinds(items)).toEqual(["work", "ask"]);
            }
        });

        it("takes an ask of several questions for a plain ask even when one is a Doc review", () => {
            const two = action("asked", {
                detail: {
                    kind: "ask",
                    questions: [
                        { question: "paper/intro.tex", header: "Doc review", options: [], picked: [] },
                        { question: "B?", header: "Scope", options: [], picked: [] },
                    ],
                },
            });
            expect(kinds(chatItems([you("x"), two]))).toEqual(["ask"]);
        });
    });

    describe("keys as the transcript grows", () => {
        it("keeps the key of each part when entries append after it", () => {
            const entries: AgentEntry[] = [
                you("go"),
                says(`Looking.\n\n${block()}`),
                action("read"),
                ask("Handoff"),
                runsStart("started run 3fa21b0c (x)\n"),
            ];
            const keysOf = (es: AgentEntry[]): string[] =>
                agentOf(chatItems(es), 1)
                    .parts.filter((p) => p.kind === "verdict" || p.kind === "handoff" || p.kind === "runstart")
                    .map((p) => (p as { key: string }).key);
            const before = keysOf(entries);
            expect(before).toEqual(["verdict:1", "handoff:3", "runstart:4"]);
            const after = keysOf([...entries, says("More."), action("grep"), reported("late")]);
            expect(after.slice(0, 3)).toEqual(before);
            expect(after).toEqual([...before, "verdict:7"]);
        });

        it("keeps the key of a council start and a Doc review as entries append after them", () => {
            const entries: AgentEntry[] = [
                you("go"),
                action("read"),
                councilStart("council 9f3a1c04d27b58e6 started: x · review · g · 4 experts · ≈ 1 calls · ~1k tokens\n"),
                docReview(),
            ];
            const keysOf = (es: AgentEntry[]): string[] =>
                agentOf(chatItems(es), 1)
                    .parts.filter((p) => p.kind === "councilstart" || p.kind === "docreview")
                    .map((p) => (p as { key: string }).key);
            const before = keysOf(entries);
            expect(before).toEqual(["councilstart:2", "docreview:3"]);
            expect(keysOf([...entries, says("More."), action("grep")])).toEqual(before);
        });
    });

    // when the agent has gone on (its verdict card folds) and when it has not (the card still waits on you)
    describe("agentWentOn", () => {
        const went = (entries: AgentEntry[], p: number): boolean =>
            agentWentOn(entries, agentOf(chatItems(entries), 1).parts, p);

        it("is not the closing words of the reply that holds the block", () => {
            const entries = [you("review"), says(`Here.\n\n${block()}\n\nTell me which of these to fix.`)];
            expect(kinds(chatItems(entries))).toEqual(["prose", "verdict", "prose"]);
            expect(went(entries, 1)).toBe(false);
        });

        it("is a later reply, or a later call, after a block", () => {
            expect(went([you("review"), says(block()), says("I went ahead.")], 0)).toBe(true);
            expect(went([you("review"), says(block()), action("edited")], 0)).toBe(true);
        });

        it("is anything the agent did after a ReportFindings call, closing words or not", () => {
            expect(went([you("review"), reported("one"), says("Taking the first.")], 0)).toBe(true);
            expect(went([you("review"), reported("one")], 0)).toBe(false);
        });

        it("is a reply still being written, which the transcript does not hold yet", () => {
            const entries = [you("review"), says(block())];
            const parts: AgentPart[] = [
                ...agentOf(chatItems(entries), 1).parts,
                { kind: "prose", text: "So", live: true },
            ];
            expect(agentWentOn(entries, parts, 0)).toBe(true);
        });

        it("is not a task notification or an interruption, which the agent did not write", () => {
            expect(went([you("review"), says(block()), { kind: "notification", summary: "done" }], 0)).toBe(false);
        });

        it("is false for a part that is no verdict", () => {
            const entries = [you("review"), says(`Here.\n\n${block()}`), says("More.")];
            expect(agentWentOn(entries, agentOf(chatItems(entries), 1).parts, 0)).toBe(false);
        });
    });
});

describe("earlierTurnStart", () => {
    // y: a turn's prompt, a: what the agent did after it
    const items = "yaayayaaayaa".split("");
    const isTurn = (c: string) => c === "y";

    it("starts at the n-th turn above the first drawn item, its replies drawn with it", () => {
        expect(earlierTurnStart(items, 9, 1, isTurn)).toBe(5);
        expect(earlierTurnStart(items, 9, 2, isTurn)).toBe(3);
        expect(earlierTurnStart(items, 9, 3, isTurn)).toBe(0);
    });

    it("counts the turn the drawn part starts inside of as one of them", () => {
        expect(earlierTurnStart(items, 7, 1, isTurn)).toBe(5);
    });

    it("is null when fewer turns are loaded above, so the caller reads earlier lines first", () => {
        expect(earlierTurnStart(items, 9, 4, isTurn)).toBeNull();
        expect(earlierTurnStart(items, 0, 1, isTurn)).toBeNull();
        expect(earlierTurnStart("aaa".split(""), 3, 1, isTurn)).toBeNull();
    });

    it("steps by ten turns", () => {
        expect(CHAT_EARLIER_TURNS).toBe(10);
    });
});

describe("shownItems", () => {
    const items = Array.from({ length: 300 }, (_, i) => ({ kind: "marker", key: `m${i}` }) as unknown as ChatItem);

    it("starts at 120 items", () => {
        expect(CHAT_RENDER_STEP).toBe(120);
    });

    it("keeps the last N items, the newest at the end", () => {
        const shown = shownItems(items, CHAT_RENDER_STEP);
        expect(shown).toHaveLength(120);
        expect(shown[0].key).toBe("m180");
        expect(shown[119].key).toBe("m299");
    });

    it("returns everything when N covers it all", () => {
        expect(shownItems(items.slice(0, 5), 120)).toHaveLength(5);
        expect(shownItems(items, 300)).toHaveLength(300);
        expect(shownItems(items, 1000)).toHaveLength(300);
    });

    it("returns nothing for zero rather than everything", () => {
        expect(shownItems(items, 0)).toEqual([]);
        expect(shownItems(items, -3)).toEqual([]);
    });
});
