import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { describe, expect, it } from "vitest";
import {
    cardKey,
    foldKey,
    isBlank,
    isOpen,
    itemSignature,
    itemView,
    liveAction,
    OUTPUT_LINES,
    partLine,
    shortCount,
    stableKeys,
    stepKey,
    tailMode,
} from "./static/chatstepsmodel.js";
import { chatItemsFor } from "./static/projectors.js";

const L = JSON.stringify;
const FIXTURE = readFileSync(
    new URL("../../../cmd/remotepreview/testdata/transcript-kinds.jsonl", import.meta.url),
    "utf8"
)
    .split("\n")
    .filter(Boolean);

// a page of older lines, as the phone pages them in: prompt and reply pairs with their own record uuids
const older = (pairs, tag = "old") =>
    Array.from({ length: pairs }, (_, i) => [
        L({
            type: "user",
            uuid: `${tag}-u-${i}`,
            timestamp: "2026-12-03T10:00:00.000Z",
            message: { role: "user", content: `${tag} prompt ${i}` },
        }),
        L({
            type: "assistant",
            uuid: `${tag}-a-${i}`,
            timestamp: "2026-12-03T10:00:05.000Z",
            message: { content: [{ type: "text", text: `${tag} reply ${i}` }] },
        }),
    ]).flat();

const toolUse = (id, name, input, at = "2026-12-04T05:00:00.000Z") =>
    L({
        type: "assistant",
        uuid: `use-${id}`,
        timestamp: at,
        message: { content: [{ type: "tool_use", id, name, input }] },
    });
const toolResult = (id, content, at = "2026-12-04T05:00:02.000Z") =>
    L({
        type: "user",
        uuid: `res-${id}`,
        timestamp: at,
        message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] },
    });
const prompt = (text) =>
    L({
        type: "user",
        uuid: `p-${text}`,
        timestamp: "2026-12-04T04:59:00.000Z",
        message: { role: "user", content: text },
    });

const build = (lines) => {
    const { entries, items } = chatItemsFor("claude", lines);
    return { entries, items, stable: stableKeys(items, entries) };
};
const kinds = build(FIXTURE);
const byKey = (b, key) => b.items.find((i) => i.key === key);
const sig = (b, i, mode = "", open = new Map()) => itemSignature(b.items[i], b.stable[i], mode, open);
const workOf = (item) => itemView(item).parts.find((p) => p.type === "work");

describe("stableKeys", () => {
    it("keys an item by its first record's uuid, and the others by what they hold", () => {
        const keys = kinds.stable;
        expect(new Set(keys).size).toBe(keys.length);
        // the prompt, a reply and the message Arc typed carry a uuid
        expect(keys[kinds.items.findIndex((i) => i.key === "you:0")]).toContain("4b1c9a00-0000-4000-8000-000000000001");
        expect(keys[kinds.items.findIndex((i) => i.key === "sent:26")]).toContain(
            "4b1c9a00-0000-4000-8000-000000000044"
        );
        // the fold starts with a call that has no id: its key says no position (the desk's `agent:4`)
        const fold = keys[kinds.items.findIndex((i) => i.key === "agent:4")];
        expect(fold.startsWith("agent:")).toBe(true);
        expect(fold).not.toBe("agent:4");
    });

    it("uses the tool-use id of a subagent call when the item starts with one", () => {
        const items = [{ kind: "agent", key: "agent:0", parts: [] }];
        const entries = [
            { kind: "action", verb: "spawned", target: "x", subagent: { toolUseId: "toolu_9", description: "x" } },
        ];
        expect(stableKeys(items, entries)).toEqual(["agent:t-toolu_9"]);
    });

    it("falls back to a signature of the first entry's content", () => {
        const items = [{ kind: "you", key: "you:0", command: "/compact" }];
        const [a] = stableKeys(items, [{ kind: "command", name: "/compact" }]);
        const [b] = stableKeys(items, [{ kind: "command", name: "/compact" }]);
        const [c] = stableKeys(items, [{ kind: "command", name: "/clear" }]);
        expect(a).toBe(b);
        expect(a).not.toBe(c);
    });

    it("keeps the .ran suffix, so a `!` command that ran asleep and its bubble do not share a key", () => {
        const items = [
            { kind: "you", key: "you:0.ran0", command: "! ls" },
            { kind: "you", key: "you:0", text: "hello", uuid: "u-1" },
        ];
        const entries = [{ kind: "user", text: "hello", uuid: "u-1" }];
        const [ran, bubble] = stableKeys(items, entries);
        expect(ran).toBe(`${bubble}.ran0`);
    });

    it("tells two identical items apart, the first keeping the plain key", () => {
        const items = [
            { kind: "you", key: "you:0", command: "! ls" },
            { kind: "you", key: "you:1", command: "! ls" },
        ];
        const entries = [
            { kind: "command", name: "!" },
            { kind: "command", name: "!" },
        ];
        const [a, b] = stableKeys(items, entries);
        expect(b).toBe(`${a}#2`);
    });

    it("survives an older page prepended in front", () => {
        const page = older(100);
        expect(page).toHaveLength(200);
        const more = build([...page, ...FIXTURE]);
        expect(more.stable.slice(-kinds.stable.length)).toEqual(kinds.stable);
    });

    it("survives the cap trimming the oldest lines", () => {
        const big = [...older(1000), ...FIXTURE];
        const trimmed = big.slice(-2000);
        expect(trimmed).toHaveLength(2000);
        const a = build(big);
        const b = build(trimmed);
        expect(a.stable.slice(-kinds.stable.length)).toEqual(kinds.stable);
        expect(b.stable.slice(-kinds.stable.length)).toEqual(kinds.stable);
    });
});

describe("itemView over the kinds fixture", () => {
    it("draws a slash command and a skill as chips with their name and args", () => {
        expect(itemView(byKey(kinds, "you:1"))).toMatchObject({
            kind: "you",
            type: "command",
            name: "add-dir",
            args: "../mit-obsidian",
            isSkill: false,
        });
        expect(itemView(byKey(kinds, "you:2"))).toMatchObject({
            type: "command",
            name: "arc:ux-check",
            args: "phone chat folds",
            isSkill: true,
        });
    });

    it("draws a `!` command as a card with its output folded", () => {
        const v = itemView(byKey(kinds, "you:3"));
        expect(v).toMatchObject({ type: "bang", command: "git log --oneline -5" });
        expect(v.output.text.split("\n")).toHaveLength(5);
        expect(v.output.hidden).toBe(0);
    });

    it("draws a `!` command that ran asleep as its own card with its note, in front of the message it rode", () => {
        const at = kinds.items.findIndex((i) => i.key === "you:22.ran0");
        expect(kinds.items[at + 1].key).toBe("you:22");
        const v = itemView(kinds.items[at]);
        expect(v).toMatchObject({ type: "bang", command: "git status --short", note: "Ran while asleep · exit 0" });
        expect(v.output.text.split("\n")).toHaveLength(3);
        expect(kinds.stable[at]).toBe(`${kinds.stable[at + 1]}.ran0`);
        // the bubble keeps only the message, not the run it carried
        expect(itemView(kinds.items[at + 1])).toMatchObject({
            type: "bubble",
            text: "commit those three, then draw the fold row",
        });
    });

    it("draws the folded stretch with its summary, time and edit counts", () => {
        const work = workOf(byKey(kinds, "agent:4"));
        expect(work.fold.text).toBe(
            "Edited 3 files, ran a command, spawned an agent, read 6 files and searched 4 times"
        );
        expect(work.fold.time).toBe("35s");
        expect(work.fold.edits).toEqual({ adds: 9, dels: 5 });
        // 16 calls, the two edits of one file folded into one row
        expect(work.rows).toHaveLength(15);
        expect(work.single).toBe(false);
    });

    it("keeps an edit to one line: a folded row with its counts and nothing to open", () => {
        const work = workOf(byKey(kinds, "agent:4"));
        const edit = work.rows.find((r) => r.kind === "edit" && r.count === 2);
        expect(edit).toMatchObject({ verb: "Edited", target: "chat.js", mark: "ok", output: null });
        expect(edit.tail).toMatchObject({ kind: "edits" });
        // no row of a read, a search or an edit opens
        for (const row of work.rows.filter((r) => r.kind !== "command")) {
            expect(row.output).toBe(null);
        }
    });

    it("opens the Bash step to its output", () => {
        const row = workOf(byKey(kinds, "agent:4")).rows.find((r) => r.kind === "command");
        expect(row).toMatchObject({ verb: "", target: "Run the chat model tests", mark: "ok" });
        expect(row.output.text).toContain("PASS");
        expect(row.command).toBe("npx vitest run pkg/remotemode/web/chatmodel.test.js");
        expect(row.tail).toEqual({ kind: "text", text: "6s" });
    });

    it("reads the subagent step's type and description", () => {
        const row = workOf(byKey(kinds, "agent:4")).rows.find((r) => r.kind === "subagent");
        expect(row).toMatchObject({
            verb: "Spawned",
            target: "Explore",
            subagent: { type: "Explore", description: "Map how the desk draws a stretch's steps" },
            output: null,
        });
    });

    it("draws the finished-task notice as one row with its outcome", () => {
        expect(itemView(byKey(kinds, "marker:20"))).toEqual({
            kind: "marker",
            type: "notice",
            text: 'Agent "Map how the desk draws a stretch\'s steps" finished',
            status: "completed",
            ok: true,
        });
    });

    it("draws the compaction and interrupted dividers, one line each", () => {
        expect(itemView(byKey(kinds, "marker:24"))).toEqual({
            kind: "marker",
            type: "divider",
            variant: "compaction",
            text: "Compacted · 148k → 9.9k tokens · auto",
        });
        expect(itemView(byKey(kinds, "marker:25"))).toEqual({
            kind: "marker",
            type: "divider",
            variant: "interrupted",
            text: "Interrupted",
        });
    });

    it("draws the message Arc typed as Arc's card with the tab it came from", () => {
        const v = itemView(byKey(kinds, "sent:26"));
        expect(v).toMatchObject({ kind: "sent", from: "cockpit", header: "message · from lead", tab: "fx-lead" });
        expect(v.markdown).toContain("The scenario reads the fold's summary");
    });

    it("draws a reply as prose", () => {
        expect(itemView(byKey(kinds, "agent:21")).parts).toEqual([
            { type: "prose", text: expect.stringContaining("") },
        ]);
    });

    it("leaves the memory lint marker out", () => {
        const memlint = { kind: "marker", key: "marker:1", item: { kind: "memlint", dir: "x", problems: [] } };
        expect(isBlank(itemView(memlint))).toBe(true);
        expect(isBlank(itemView(byKey(kinds, "marker:24")))).toBe(false);
    });
});

describe("itemView for the other you items", () => {
    const you = (over) => ({ kind: "you", key: "you:0", ...over });

    it("draws a panel command as its chip with no output", () => {
        const v = itemView(
            you({ command: "/config", slash: { name: "config", args: "", isSkill: false }, terminal: true })
        );
        expect(v).toMatchObject({ type: "command", name: "config", terminal: true, output: null });
    });

    it("draws a /btw as its chip with the side answer under it", () => {
        const v = itemView(you({ command: "/btw what is a fold", btw: { answer: "A fold is **one row**." } }));
        expect(v).toMatchObject({ type: "btw", question: "what is a fold", answer: "A fold is **one row**." });
        const failed = itemView(you({ command: "/btw why", btw: { failure: "no session" } }));
        expect(failed).toMatchObject({ type: "btw", answer: null, failure: "no session" });
    });

    it("puts a chunk divider over the bubble", () => {
        const v = itemView(you({ text: "go", chunk: { n: 3, label: "Fold rows" } }));
        expect(v).toMatchObject({ type: "bubble", text: "go", chunk: { n: 3, label: "Fold rows" } });
    });

    it("draws the switch note as Arc's card, not the person's bubble", () => {
        const v = itemView(
            you({ text: "Go on with this chunk.", chunk: { n: 3, label: "Fold rows" }, switchNote: true })
        );
        expect(v).toMatchObject({
            type: "arc",
            chunk: { n: 3, label: "Fold rows" },
            note: "Moved to chunk 3 · sent by arcterm",
        });
    });

    it("draws a command that ran asleep as the `!` card with its note", () => {
        const v = itemView(
            you({
                key: "you:3.ran0",
                command: "! ls",
                shell: { output: "a\nb", error: "" },
                asleep: "Ran while asleep · exit 0",
            })
        );
        expect(v).toMatchObject({ type: "bang", command: "ls", note: "Ran while asleep · exit 0" });
        expect(v.output.text).toBe("a\nb");
    });

    it("cuts a long output to a screenful and says how many lines it left out", () => {
        const output = Array.from({ length: OUTPUT_LINES + 12 }, (_, i) => `line ${i}`).join("\n");
        const v = itemView(you({ command: "! seq 100", shell: { output, error: "" } }));
        expect(v.output.text.split("\n")).toHaveLength(OUTPUT_LINES);
        expect(v.output.hidden).toBe(12);
    });

    it("draws a `!` command that printed nothing with no output to open", () => {
        expect(itemView(you({ command: "! true", shell: { output: "", error: "" } })).output).toBe(null);
        expect(itemView(you({ command: "! true" })).output).toBe(null);
    });
});

describe("partLine", () => {
    it("names each part with no card of its own, and what it holds", () => {
        const q = (header, picked) => ({ question: "Which?", header, options: [], picked });
        const cases = [
            [
                { kind: "verdict", verdict: { kind: "code", reviewer: "Agent", pass: true, note: "", findings: [] } },
                "Code review · passed",
            ],
            [
                {
                    kind: "verdict",
                    verdict: { kind: "plan", reviewer: "Agent", pass: false, note: "", findings: [{}, {}] },
                },
                "Plan review · 2 findings",
            ],
            [{ kind: "handoff", question: q("Handoff", ["Subagents"]) }, "Handoff · Subagents"],
            [{ kind: "handoff", question: q("Handoff", []) }, "Handoff · waiting for your choice"],
            [{ kind: "runstart", anchor: { kind: "started", runId: "run-77" } }, "Started run run-77"],
            [{ kind: "runstart", anchor: { kind: "queued", entryId: "q-3" } }, "Queued run q-3"],
            [{ kind: "councilstart", anchor: { kind: "started", councilId: "c-9" } }, "Started council c-9"],
            [{ kind: "councilstart", anchor: { kind: "queued", councilId: "c-9" } }, "Queued council c-9"],
            [
                { kind: "councilstart", anchor: { kind: "notrun", councilId: "c-9", reason: "Not run: token gate" } },
                "Council not run · Not run: token gate",
            ],
            [{ kind: "boarddraw", board: "Phone chat plan" }, "Drawing board Phone chat plan"],
            [{ kind: "agentsend", send: { tab: "fx-lead-123456", how: "started" } }, "Sent to agent fx-lead-"],
            [
                { kind: "agentsend", send: { tab: "fx-lead-123456", failed: "no such tab" } },
                "Send to agent fx-lead- failed · no such tab",
            ],
            [{ kind: "agentanswer", answer: { tab: "fx-lead-123456", text: "Done." } }, "Answer from agent fx-lead-"],
            [{ kind: "docreview", question: q("Doc review", ["Looks good"]) }, "Doc review · Looks good"],
            [{ kind: "docreview", question: q("Doc review", []) }, "Doc review · waiting for you"],
        ];
        for (const [part, text] of cases) {
            expect(partLine(part)).toEqual({ kind: part.kind, text });
        }
    });

    it("says what an answered ask held, and draws nothing for one the ask card holds", () => {
        const ask = (ended, picked) => ({
            kind: "ask",
            ended,
            questions: [{ question: "Keep the fold open?", header: "Fold", options: [], picked }],
        });
        expect(partLine(ask(true, ["Yes"]))).toEqual({ kind: "ask", text: "Asked · Fold · Yes" });
        expect(partLine(ask(false, []))).toBe(null);
    });
});

describe("itemSignature", () => {
    const pair = [
        prompt("read it"),
        toolUse("t1", "Read", { file_path: "/p/a.go" }),
        toolResult("t1", "package a\n"),
        L({ type: "assistant", uuid: "r1", message: { content: [{ type: "text", text: "Read it." }] } }),
    ];

    it("is the same for two projections of the same lines", () => {
        const a = build(pair);
        const b = build([...pair]);
        expect(a.items.map((_, i) => sig(a, i))).toEqual(b.items.map((_, i) => sig(b, i)));
    });

    it("changes for an agent item that gained a step, and for no other", () => {
        const before = build([
            prompt("read it"),
            toolUse("t1", "Read", { file_path: "/p/a.go" }),
            toolResult("t1", "x\n"),
        ]);
        const after = build([
            prompt("read it"),
            toolUse("t1", "Read", { file_path: "/p/a.go" }),
            toolResult("t1", "x\n"),
            toolUse("t2", "Read", { file_path: "/p/b.go" }, "2026-12-04T05:00:03.000Z"),
        ]);
        expect(after.stable).toEqual(before.stable);
        expect(sig(after, 0)).toBe(sig(before, 0));
        expect(sig(after, 1)).not.toBe(sig(before, 1));
    });

    it("changes when a fold of the item opens, and only that item's", () => {
        const work = [
            prompt("one"),
            toolUse("t1", "Read", { file_path: "/p/a.go" }),
            toolResult("t1", "x\n"),
            toolUse("t2", "Read", { file_path: "/p/b.go" }, "2026-12-04T05:00:03.000Z"),
            toolResult("t2", "y\n", "2026-12-04T05:00:04.000Z"),
            L({ type: "assistant", uuid: "r1", message: { content: [{ type: "text", text: "Done." }] } }),
            prompt("two"),
            toolUse("t3", "Read", { file_path: "/p/c.go" }, "2026-12-04T05:01:00.000Z"),
            toolResult("t3", "z\n", "2026-12-04T05:01:01.000Z"),
            toolUse("t4", "Read", { file_path: "/p/d.go" }, "2026-12-04T05:01:02.000Z"),
            toolResult("t4", "w\n", "2026-12-04T05:01:03.000Z"),
        ];
        const b = build(work);
        const first = b.items.findIndex((i) => i.kind === "agent");
        const second = b.items.findLastIndex((i) => i.kind === "agent");
        expect(first).not.toBe(second);
        const closed = new Map();
        const open = new Map([[foldKey(b.stable[first], 0), true]]);
        expect(sig(b, first, "", open)).not.toBe(sig(b, first, "", closed));
        expect(sig(b, second, "", open)).toBe(sig(b, second, "", closed));
        // an explicit close of a fold that is closed anyway changes nothing drawn
        const shut = new Map([[foldKey(b.stable[first], 0), false]]);
        expect(sig(b, first, "", shut)).toBe(sig(b, first, "", closed));
    });

    it("changes with the live stretch and with the step left out for the permission card", () => {
        const run = [
            prompt("go"),
            toolUse("t1", "Read", { file_path: "/p/a.go" }),
            toolResult("t1", "x\n"),
            toolUse("t2", "Bash", { command: "ssh deploy@siem" }, "2026-12-04T05:00:03.000Z"),
        ];
        const b = build(run);
        const last = b.items.length - 1;
        expect(new Set([sig(b, last, ""), sig(b, last, "live"), sig(b, last, "permission")]).size).toBe(3);
    });

    it("keeps an open fold open when the lines are rebuilt", () => {
        const open = new Map();
        const a = build(FIXTURE);
        const at = a.items.findIndex((i) => i.key === "agent:4");
        open.set(foldKey(a.stable[at], 0), true);
        const b = build([...older(5), ...FIXTURE]);
        const bt = b.stable.indexOf(a.stable[at]);
        expect(bt).toBeGreaterThan(at);
        expect(isOpen(open, foldKey(b.stable[bt], 0))).toBe(true);
        // drawn open after the rebuild, closed without the open state
        expect(sig(b, bt, "", open)).not.toBe(sig(b, bt, "", new Map()));
    });
});

describe("open state keys", () => {
    it("reads a toggled value over the default, and the default otherwise", () => {
        const open = new Map([
            ["k1", true],
            ["k2", false],
        ]);
        expect(isOpen(open, "k1", false)).toBe(true);
        expect(isOpen(open, "k2", true)).toBe(false);
        expect(isOpen(open, "k3", true)).toBe(true);
        expect(isOpen(open, "k3")).toBe(false);
    });

    it("keys a fold by its part, a step by its place in the stretch, and a card by its item", () => {
        expect(foldKey("agent:abc", 2)).toBe("agent:abc#2");
        expect(stepKey("agent:abc", 2, 5)).toBe("agent:abc#2.5");
        expect(cardKey("you:abc")).toBe("you:abc#card");
    });
});

describe("tailMode", () => {
    const tail = (state, extra = []) => {
        const b = build([
            prompt("go"),
            toolUse("t1", "Read", { file_path: "/p/a.go" }),
            toolResult("t1", "x\n"),
            ...extra,
        ]);
        return { b, mode: tailMode(b.items, state) };
    };

    it("is live while the agent works and the turn ends in a stretch of tools", () => {
        expect(tail("working").mode).toBe("live");
        expect(tail("idle").mode).toBe("");
    });

    it("is not live when the turn ends in prose", () => {
        const reply = L({ type: "assistant", uuid: "r1", message: { content: [{ type: "text", text: "Done." }] } });
        expect(tail("working", [reply]).mode).toBe("");
    });

    it("leaves the pending call out when the agent waits on permission for it", () => {
        const pending = toolUse("t2", "Bash", { command: "ssh deploy@siem" }, "2026-12-04T05:00:03.000Z");
        expect(tail("permission", [pending]).mode).toBe("permission");
        // a finished last call is not what the card asks about
        expect(tail("permission").mode).toBe("");
    });

    it("finds the running call only while it is live and has no result", () => {
        const pending = toolUse("t2", "Bash", { command: "go test" }, "2026-12-04T05:00:03.000Z");
        const { b } = tail("working", [pending]);
        expect(liveAction(b.items, "live")).toMatchObject({ verb: "ran", target: "go test" });
        expect(liveAction(b.items, "")).toBe(null);
        expect(liveAction(tail("working").b.items, "live")).toBe(null);
    });

    it("draws the live stretch open with its last call running, and the permission one without it", () => {
        const pending = toolUse("t2", "Bash", { command: "go test" }, "2026-12-04T05:00:03.000Z");
        const { b } = tail("working", [pending]);
        const last = b.items[b.items.length - 1];
        const live = itemView(last, "live").parts.at(-1);
        expect(live).toMatchObject({ type: "work", live: true });
        expect(live.fold.text).toBe("Running go test");
        const running = live.rows.at(-1);
        expect(running).toMatchObject({ running: true, mark: "pending", startedAt: expect.any(Number) });

        const left = itemView(last, "permission").parts.at(-1);
        expect(left.rows).toHaveLength(1);
        expect(left.rows[0]).toMatchObject({ verb: "Read" });
        expect(left.live).toBe(false);
    });

    it("leaves an item blank when the permission card holds its only call", () => {
        const b = build([prompt("go"), toolUse("t1", "Bash", { command: "ssh deploy@siem" })]);
        const last = b.items[b.items.length - 1];
        expect(isBlank(itemView(last, "permission"))).toBe(true);
        expect(isBlank(itemView(last, ""))).toBe(false);
    });
});

describe("a row's mark", () => {
    const VAULT_SYNC = readFileSync(
        new URL("../../../cmd/remotepreview/testdata/vault-sync.jsonl", import.meta.url),
        "utf8"
    )
        .split("\n")
        .filter(Boolean);
    const piBuild = (lines) => {
        const { items } = chatItemsFor("pi", lines);
        return items;
    };
    const marksOf = (items, mode = "") =>
        items.flatMap((item) =>
            item.kind === "agent"
                ? itemView(item, mode)
                      .parts.filter((p) => p.type === "work")
                      .flatMap((p) => p.rows.map((r) => r.mark))
                : []
        );

    it("is settled for a pi read and grep that came back with no outcome in a finished chat", () => {
        // pi sets an outcome only for bash and for failures: a read and a grep that succeeded have none
        const view = piBuild(VAULT_SYNC).flatMap((i) => (i.kind === "agent" ? itemView(i).parts : []));
        const rows = view.filter((p) => p.type === "work").flatMap((p) => p.rows);
        expect(rows.map((r) => [r.verb, r.mark])).toEqual([
            ["Searched", "settled"],
            ["Read", "settled"],
            ["", "ok"],
            ["", "ok"],
        ]);
    });

    it("is settled for a claude call an interrupt cut off in a finished turn", () => {
        const b = build([
            prompt("go"),
            toolUse("t1", "Read", { file_path: "/p/a.go" }),
            toolResult("t1", "x\n"),
            toolUse("t2", "Bash", { command: "go test ./..." }, "2026-12-04T05:00:03.000Z"),
            L({
                type: "user",
                uuid: "int-1",
                timestamp: "2026-12-04T05:00:04.000Z",
                message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user]" }] },
            }),
        ]);
        const rows = b.items.flatMap((i) => (i.kind === "agent" ? itemView(i, "").parts : []));
        const marks = rows.filter((p) => p.type === "work").flatMap((p) => p.rows.map((r) => r.mark));
        expect(marks).toContain("settled");
        expect(marks).not.toContain("pending");
    });

    it("stays pending for a live stretch's call that has no result yet", () => {
        const b = build([
            prompt("go"),
            toolUse("t1", "Read", { file_path: "/p/a.go" }),
            toolResult("t1", "x\n"),
            toolUse("t2", "Bash", { command: "go test" }, "2026-12-04T05:00:03.000Z"),
        ]);
        const last = b.items[b.items.length - 1];
        const live = itemView(last, "live").parts.at(-1);
        expect(live.rows.at(-1)).toMatchObject({ running: true, mark: "pending" });
        // the permission card's left-out call keeps the rest of its stretch as it was drawn
        const left = itemView(last, "permission").parts.at(-1);
        expect(left.rows.map((r) => r.mark)).toEqual(["ok"]);
    });

    it("is settled for a fold that mixes ok and no-outcome calls in a finished stretch", () => {
        // two reads of one file are one row: the first came back (ok), the second was cut off by the interrupt
        const b = build([
            prompt("go"),
            toolUse("t1", "Read", { file_path: "/p/a.go" }),
            toolResult("t1", "x\n"),
            toolUse("t2", "Read", { file_path: "/p/a.go" }, "2026-12-04T05:00:03.000Z"),
            L({
                type: "user",
                uuid: "int-1",
                timestamp: "2026-12-04T05:00:04.000Z",
                message: { role: "user", content: [{ type: "text", text: "[Request interrupted by user]" }] },
            }),
        ]);
        const actions = b.items
            .flatMap((i) => (i.kind === "agent" ? i.parts : []))
            .flatMap((p) => p.work?.actions ?? []);
        expect(actions.map((a) => a.outcome ?? null)).toEqual(["ok", null]);
        expect(marksOf(b.items)).toEqual(["settled"]);
        // the same row of a live stretch is still waiting on its second call
        expect(marksOf(b.items, "live")).toEqual(["pending"]);
    });

    it("is fail when any call of a row failed or was blocked", () => {
        const b = build([
            prompt("go"),
            toolUse("t1", "Bash", { command: "go test" }),
            L({
                type: "user",
                uuid: "res-t1",
                timestamp: "2026-12-04T05:00:02.000Z",
                message: {
                    role: "user",
                    content: [{ type: "tool_result", tool_use_id: "t1", content: "boom", is_error: true }],
                },
            }),
            toolUse("t2", "Read", { file_path: "/p/a.go" }, "2026-12-04T05:00:03.000Z"),
        ]);
        const marks = marksOf(b.items);
        expect(marks).toContain("fail");
        expect(marksOf(b.items, "live")).toContain("fail");
    });
});

describe("shortCount", () => {
    it("reads a token count as the desk does", () => {
        expect(shortCount(860)).toBe("860");
        expect(shortCount(9871)).toBe("9.9k");
        expect(shortCount(148213)).toBe("148k");
        expect(shortCount(1_300_000)).toBe("1.3M");
    });
});
