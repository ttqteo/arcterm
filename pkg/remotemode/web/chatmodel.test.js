import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { describe, expect, it } from "vitest";
import {
    ASK_GONE_NOTICE,
    askInline,
    chatAskCard,
    chatItems,
    chatTab,
    composerFor,
    drawPlan,
    endedText,
    headerStateLabel,
    liveElapsed,
    permissionCard,
    replyTree,
    rowStateLabel,
    webHref,
} from "./static/chatmodel.js";

const MIN = 60 * 1000;
const NOW = 1_800_000_000_000;
const agent = (state, over = {}) => ({
    tab: "tab-1",
    name: "phone-chat",
    project: "waveterm",
    runtime: "claude",
    state,
    since: NOW - 4 * MIN,
    line: "Wants to run: ssh deploy@siem-236",
    ...over,
});
const editDetail = {
    kind: "edit",
    files: [
        { path: "a.go", badge: "M", adds: 12, dels: 2, lines: [] },
        { path: "b.go", badge: "A", adds: 6, dels: 0, lines: [] },
    ],
};

const text = (value) => ({ type: "text", value });
const para = (...children) => ({ type: "paragraph", children });
// a reply's blocks, or the inline nodes of its one paragraph
const blocks = (md) => replyTree(md).children;
const inline = (md) => blocks(md)[0].children;

describe("replyTree", () => {
    it("keeps a paragraph's line breaks and splits paragraphs on a blank line", () => {
        expect(blocks("one\ntwo\n\nthree")).toEqual([para(text("one\ntwo")), para(text("three"))]);
    });

    it("reads a fenced block with its language, as before", () => {
        expect(blocks("Run this:\n```bash\ngo test ./pkg/x\n```\nThen commit.")).toEqual([
            para(text("Run this:")),
            { type: "code", lang: "bash", meta: null, value: "go test ./pkg/x" },
            para(text("Then commit.")),
        ]);
        expect(blocks("```\nplain\n```")).toEqual([{ type: "code", lang: null, meta: null, value: "plain" }]);
    });

    it("runs an unclosed fence to the end as code", () => {
        expect(blocks("Start:\n```js\nconst a = 1;\nconst b = 2;")).toEqual([
            para(text("Start:")),
            { type: "code", lang: "js", meta: null, value: "const a = 1;\nconst b = 2;" },
        ]);
    });

    it("reads bold, italic, inline code and struck text", () => {
        expect(inline("**Deny** it, *then* run `go vet` ~~twice~~")).toEqual([
            { type: "strong", children: [text("Deny")] },
            text(" it, "),
            { type: "emphasis", children: [text("then")] },
            text(" run "),
            { type: "inlineCode", value: "go vet" },
            text(" "),
            { type: "delete", children: [text("twice")] },
        ]);
    });

    it("reads headings, a quote and a rule", () => {
        expect(blocks("## Plan\n\n> careful\n\n---")).toMatchObject([
            { type: "heading", depth: 2, children: [text("Plan")] },
            { type: "blockquote", children: [para(text("careful"))] },
            { type: "thematicBreak" },
        ]);
    });

    it("reads bulleted and numbered lists, one nested in the other, and task boxes", () => {
        const [list] = blocks("- one\n  1. first\n  2. second\n- [x] done");
        expect(list).toMatchObject({ type: "list", ordered: false });
        const [one, done] = list.children;
        expect(one.children[0]).toEqual(para(text("one")));
        expect(one.children[1]).toMatchObject({ type: "list", ordered: true, start: 1 });
        expect(one.children[1].children.map((li) => li.children[0])).toEqual([
            para(text("first")),
            para(text("second")),
        ]);
        expect(done).toMatchObject({ type: "listItem", checked: true, children: [para(text("done"))] });
        expect(blocks("3. third")[0]).toMatchObject({ type: "list", ordered: true, start: 3 });
    });

    it("reads a pipe table with its alignment", () => {
        expect(blocks("| a | b |\n|:-|-:|\n| `c` | d |")).toEqual([
            {
                type: "table",
                align: ["left", "right"],
                children: [
                    {
                        type: "tableRow",
                        children: [
                            { type: "tableCell", children: [text("a")] },
                            { type: "tableCell", children: [text("b")] },
                        ],
                    },
                    {
                        type: "tableRow",
                        children: [
                            { type: "tableCell", children: [{ type: "inlineCode", value: "c" }] },
                            { type: "tableCell", children: [text("d")] },
                        ],
                    },
                ],
            },
        ]);
    });

    it("links only http(s) addresses; any other link is its text", () => {
        expect(inline("[docs](https://ex.com/a) and www.ex.com")).toEqual([
            { type: "link", url: "https://ex.com/a", children: [text("docs")] },
            text(" and "),
            { type: "link", url: "http://www.ex.com/", children: [text("www.ex.com")] },
        ]);
        expect(inline("[x](javascript:alert(1)) [y](pkg/x.go) [z](data:text/html,hi)")).toEqual([text("x y z")]);
    });

    it("webHref passes only http and https", () => {
        expect(webHref("https://ex.com")).toBe("https://ex.com/");
        expect(webHref("HTTP://ex.com/a?b")).toBe("http://ex.com/a?b");
        expect(webHref("javascript:alert(1)")).toBeNull();
        expect(webHref("mailto:a@b.c")).toBeNull();
        expect(webHref("/relative")).toBeNull();
    });

    it("gives markup back as the exact text it was, and an image as its alt text", () => {
        const reply = "<img src=x onerror=alert(1)>";
        expect(blocks(reply)).toEqual([para(text(reply))]);
        expect(inline("a <b>bold</b> ![logo](https://ex.com/l.png)")).toEqual([text("a <b>bold</b> logo")]);
    });

    it("draws ==...== as a highlight, across inline marks", () => {
        expect(inline("Read ==this **now**==, then go.")).toEqual([
            text("Read "),
            { type: "highlight", children: [text("this "), { type: "strong", children: [text("now")] }] },
            text(", then go."),
        ]);
        expect(blocks("- ==one==")[0].children[0].children[0].children).toEqual([
            { type: "highlight", children: [text("one")] },
        ]);
    });

    it("leaves == as written where it marks nothing", () => {
        expect(inline("if x == y and z == w")).toEqual([text("if x == y and z == w")]);
        expect(inline("==open only")).toEqual([text("==open only")]);
        expect(inline("a ==== b")).toEqual([text("a ==== b")]);
        expect(inline("`a == b` ==c==")).toEqual([
            { type: "inlineCode", value: "a == b" },
            text(" "),
            { type: "highlight", children: [text("c")] },
        ]);
        expect(blocks("```\n==x==\n```")[0].value).toBe("==x==");
    });

    it("gives nothing for an empty reply", () => {
        expect(blocks("")).toEqual([]);
        expect(blocks(undefined)).toEqual([]);
    });
});

describe("chatItems", () => {
    it("draws users, replies and actions, and leaves out other entries", () => {
        const items = chatItems([
            { kind: "user", text: "add a heartbeat" },
            { kind: "action", verb: "read", target: "handler.go", summary: "193 lines" },
            { kind: "action", verb: "ran", target: "go test ./pkg/remotemode", outcome: "ok", summary: "31 passing" },
            { kind: "action", verb: "ran", target: "go vet", outcome: "fail" },
            { kind: "compaction" },
            { kind: "message", text: "Done." },
        ]);
        // every item carries its key (a content signature); the rest is what the row draws
        expect(items.map((item) => ({ ...item, key: undefined }))).toEqual([
            { kind: "user", text: "add a heartbeat" },
            { kind: "action", mark: "pending", verb: "Read", target: "handler.go", summary: "193 lines" },
            { kind: "action", mark: "ok", verb: "Ran", target: "go test ./pkg/remotemode", summary: "31 passing" },
            { kind: "action", mark: "fail", verb: "Ran", target: "go vet", summary: "" },
            { kind: "reply", text: "Done.", tree: { type: "root", children: [para(text("Done."))] } },
        ]);
        expect(items.every((i) => typeof i.key === "string" && i.key !== "")).toBe(true);
    });

    it("carries an edit's adds and dels from its detail", () => {
        const [item] = chatItems([{ kind: "action", verb: "edited", target: "handler.go", detail: editDetail }]);
        expect(item).toMatchObject({ kind: "action", verb: "Edited", target: "handler.go", adds: 18, dels: 2 });
    });

    it("marks an action with no outcome pending", () => {
        const [item] = chatItems([{ kind: "action", verb: "ran", target: "ssh deploy@siem-236" }]);
        expect(item.mark).toBe("pending");
    });

    it("gives a duration as the summary when there is no other", () => {
        const [item] = chatItems([
            { kind: "action", verb: "ran", target: "docker build", outcome: "ok", durationMs: 130_000 },
        ]);
        expect(item.summary).toBe("2m 10s");
    });
});

// what the stream's lines project to, as the entries chatItems reads
const transcript = [
    { kind: "user", text: "add a heartbeat" },
    { kind: "action", verb: "read", target: "handler.go", outcome: "ok", summary: "193 lines" },
    { kind: "action", verb: "edited", target: "handler.go", outcome: "ok", detail: editDetail },
    { kind: "message", text: "Added it." },
];
const keysOf = (entries) => chatItems(entries).map((i) => i.key);
// a deep copy, as projectFor hands back on every draw
const copy = (v) => JSON.parse(JSON.stringify(v));

describe("chatItems keys", () => {
    it("are equal across two projections of the same lines", () => {
        const again = copy(transcript);
        expect(keysOf(again)).toEqual(keysOf(transcript));
        expect(new Set(keysOf(transcript)).size).toBe(transcript.length);
    });

    it("keep the old items' keys when a line is appended", () => {
        const more = [...transcript, { kind: "user", text: "and a test" }];
        expect(keysOf(more).slice(0, transcript.length)).toEqual(keysOf(transcript));
    });

    it("change for a reply that grew, a call that got its outcome, and nothing else", () => {
        const grown = copy(transcript);
        grown[3].text = "Added it, and the test.";
        const [a, b, c, d] = keysOf(transcript);
        const [a2, b2, c2, d2] = keysOf(grown);
        expect([a2, b2, c2]).toEqual([a, b, c]);
        expect(d2).not.toBe(d);

        const pending = [{ kind: "action", verb: "ran", target: "go test" }];
        const done = [{ kind: "action", verb: "ran", target: "go test", outcome: "ok", summary: "31 passing" }];
        expect(keysOf(done)).not.toEqual(keysOf(pending));
    });

    it("do not depend on how long a running call has run", () => {
        const at = (startedAt) => keysOf([{ kind: "action", verb: "ran", target: "go test", startedAt }]);
        expect(at(1_000)).toEqual(at(9_000));
    });

    it("keep a reply's text on the item", () => {
        const [reply] = chatItems([{ kind: "message", text: "**Done.**" }]);
        expect(reply.text).toBe("**Done.**");
    });
});

describe("chatItems reply trees", () => {
    it("reuses the tree of a reply whose text is unchanged, and records every reply's tree for the next draw", () => {
        const first = new Map();
        const [a] = chatItems([{ kind: "message", text: "One **two**." }], new Map(), first);
        expect([...first.keys()]).toEqual(["One **two**."]);
        expect(first.get("One **two**.")).toBe(a.tree);

        const second = new Map();
        const items = chatItems(
            [
                { kind: "message", text: "One **two**." },
                { kind: "message", text: "Another." },
            ],
            first,
            second
        );
        // the old text came from prevTrees (the very same object), the new one was parsed
        expect(items[0].tree).toBe(a.tree);
        expect(items[1].tree).not.toBe(a.tree);
        expect([...second.keys()]).toEqual(["One **two**.", "Another."]);
    });

    it("parses a reply whose text changed, and leaves a reply that is gone out of the next draw's map", () => {
        const first = new Map();
        chatItems([{ kind: "message", text: "Part" }], new Map(), first);
        const second = new Map();
        const [grown] = chatItems([{ kind: "message", text: "Part, then more." }], first, second);
        expect(grown.tree).toEqual(replyTree("Part, then more."));
        expect([...second.keys()]).toEqual(["Part, then more."]);
    });

    it("works with no maps", () => {
        expect(chatItems([{ kind: "message", text: "Hi" }])[0].tree).toEqual(replyTree("Hi"));
    });
});

describe("drawPlan", () => {
    // the keys the page holds nodes for after applying a plan: the old head, the new middle, the old tail
    const apply = (oldKeys, newKeys, { head, tail }) => [
        ...oldKeys.slice(0, head),
        ...newKeys.slice(head, newKeys.length - tail),
        ...oldKeys.slice(oldKeys.length - tail),
    ];

    it("keeps every old node for an append", () => {
        expect(drawPlan(["a", "b"], ["a", "b", "c"])).toEqual({ head: 2, tail: 0 });
    });

    it("replaces only the last item when it grew", () => {
        expect(drawPlan(["a", "b", "c"], ["a", "b", "c2"])).toEqual({ head: 2, tail: 0 });
    });

    it("keeps the old nodes below an older page that was prepended", () => {
        expect(drawPlan(["c", "d"], ["a", "b", "c", "d"])).toEqual({ head: 0, tail: 2 });
    });

    it("keeps everything when a reconnect resent nothing new", () => {
        expect(drawPlan(["a", "b", "c"], ["a", "b", "c"])).toEqual({ head: 3, tail: 0 });
        expect(drawPlan([], [])).toEqual({ head: 0, tail: 0 });
    });

    it("keeps both ends of a change in the middle", () => {
        expect(drawPlan(["a", "b", "c"], ["a", "x", "y", "c"])).toEqual({ head: 1, tail: 1 });
    });

    it("draws everything for a first draw and drops everything for an empty list", () => {
        expect(drawPlan([], ["a", "b"])).toEqual({ head: 0, tail: 0 });
        expect(drawPlan(["a", "b"], [])).toEqual({ head: 0, tail: 0 });
    });

    it("never overlaps the head and the tail, and always lands on the new list, whatever repeats", () => {
        const cases = [
            [
                ["a", "a"],
                ["a", "a", "a"],
            ],
            [
                ["a", "a", "b"],
                ["a", "a", "a", "b"],
            ],
            [
                ["a", "b"],
                ["a", "a", "b"],
            ],
            [["a"], ["a", "a"]],
            [["a", "a", "a"], ["a"]],
            [
                ["x", "a", "a"],
                ["a", "a"],
            ],
            [
                ["a", "b", "a", "b"],
                ["a", "b", "a", "b", "a", "b"],
            ],
            [
                ["a", "b", "a", "b"],
                ["a", "b"],
            ],
        ];
        for (const [oldKeys, newKeys] of cases) {
            const plan = drawPlan(oldKeys, newKeys);
            expect(plan.head + plan.tail).toBeLessThanOrEqual(Math.min(oldKeys.length, newKeys.length));
            expect(apply(oldKeys, newKeys, plan)).toEqual(newKeys);
        }
    });

    it("keeps a repeated key's nodes where an append leaves them", () => {
        // three identical rows then a fourth: the first three stay, one is added
        expect(drawPlan(["a", "a", "a"], ["a", "a", "a", "a"])).toEqual({ head: 3, tail: 0 });
    });
});

describe("liveElapsed", () => {
    const START = Date.parse("2026-11-03T12:00:00Z");

    it("counts a running call from its start", () => {
        const [item] = chatItems([{ kind: "action", verb: "ran", target: "go test", startedAt: START }]);
        expect(liveElapsed(item, START + 48_000)).toBe("48s");
        expect(liveElapsed(item, START + 130_000)).toBe("2m 10s");
        expect(liveElapsed(item, START + 3_900_000)).toBe("1h 5m");
    });

    it("shows at least a second when the phone's clock is behind", () => {
        const [item] = chatItems([{ kind: "action", verb: "ran", target: "go test", startedAt: START }]);
        expect(liveElapsed(item, START - 5_000)).toBe("1s");
    });

    it("is empty when the start is unknown", () => {
        const [item] = chatItems([{ kind: "action", verb: "ran", target: "go test" }]);
        expect(liveElapsed(item, START)).toBe("");
    });
});

describe("permissionCard", () => {
    it("shows the whole pending Bash command", () => {
        const cmd = "ssh deploy@siem-236 'sudo systemctl restart ingest && journalctl -u ingest -n 50 --no-pager'";
        const entries = [
            { kind: "action", verb: "ran", target: "docker push", outcome: "ok" },
            { kind: "message", text: "Restarting next." },
            { kind: "action", verb: "ran", target: cmd },
        ];
        expect(permissionCard(entries, agent("permission"))).toEqual({
            tool: "Bash",
            ask: "Wants to run a command",
            target: cmd,
        });
    });

    it("shows a pending edit", () => {
        const entries = [{ kind: "action", verb: "edited", target: "handler.go" }];
        expect(permissionCard(entries, agent("permission"))).toEqual({
            tool: "Edit",
            ask: "Wants to edit a file",
            target: "handler.go",
        });
    });

    it("names another tool by its verb", () => {
        const entries = [{ kind: "action", verb: "webfetch", target: "https://example.test" }];
        expect(permissionCard(entries, agent("permission"))).toEqual({
            tool: "webfetch",
            ask: "Wants to use a tool",
            target: "https://example.test",
        });
    });

    it("falls back to the row's line when no action is pending", () => {
        const entries = [{ kind: "action", verb: "ran", target: "docker push", outcome: "ok" }];
        expect(permissionCard(entries, agent("permission"))).toEqual({
            tool: "",
            ask: "Wants your approval",
            target: "Wants to run: ssh deploy@siem-236",
        });
        expect(permissionCard([], agent("permission")).ask).toBe("Wants your approval");
    });
});

describe("composerFor", () => {
    it("messages an idle agent", () => {
        expect(composerFor(agent("idle"))).toEqual({
            label: "Message phone-chat",
            placeholder: "Message phone-chat",
            disabled: false,
            stop: false,
            permission: false,
        });
    });

    it("adds to a working agent's turn, with Stop", () => {
        expect(composerFor(agent("working"))).toEqual({
            label: "Add to this turn",
            placeholder: "Add to this turn",
            disabled: false,
            stop: true,
            permission: false,
        });
    });

    it("denies with a reason during a permission wait", () => {
        expect(composerFor(agent("permission"))).toEqual({
            label: "Deny and tell phone-chat why",
            placeholder: "Deny and say what to do instead",
            disabled: false,
            stop: false,
            permission: true,
        });
    });

    it("sends needs input to the desk with the box disabled", () => {
        expect(composerFor(agent("input"))).toEqual({
            label: "Message phone-chat",
            placeholder: "Message phone-chat",
            disabled: true,
            note: "Needs input · answer it at the desk",
            stop: false,
            permission: false,
        });
    });

    it("sends a question to the agent's row in the list with the box disabled", () => {
        expect(composerFor(agent("asking"))).toEqual({
            label: "Message phone-chat",
            placeholder: "Message phone-chat",
            disabled: true,
            note: "Asking you · answer it from its row in the list",
            stop: false,
            permission: false,
        });
        expect(composerFor(agent("asking"), { askInline: false }).note).toBe(
            "Asking you · answer it from its row in the list"
        );
    });

    it("points to the card above when the ask is answered in the chat", () => {
        expect(composerFor(agent("asking"), { askInline: true })).toEqual({
            label: "Message phone-chat",
            placeholder: "Message phone-chat",
            disabled: true,
            note: "Asking you · pick an answer above",
            stop: false,
            permission: false,
        });
    });

    it("reads askInline for an asking agent only", () => {
        expect(composerFor(agent("idle"), { askInline: true })).toEqual(composerFor(agent("idle")));
        expect(composerFor(agent("working"), { askInline: true })).toEqual(composerFor(agent("working")));
    });
});

// a Token burn card as tokengate.Question builds it
const burn = {
    header: "Token burn",
    question:
        "An agent wants to start 2 agents:\nopus: write the report\nsonnet: check it\n\nAbout 120k tokens.\n\nThe 5-hour window is 72% used and resets at 18:40.",
    options: [
        { label: "Allow", description: "Start this one. A later costly spawn asks again." },
        { label: "Allow this turn", description: "Start this and every later spawn until your next prompt." },
        { label: "Allow this session", description: "Don't ask again in this agent's session." },
        { label: "Don't spawn", description: "The agent does the work itself or asks you." },
    ],
};
const ask = (oref, questions, over = {}) => ({
    key: `ask:${oref}`,
    oref,
    askid: "ask-1",
    source: "phone-chat",
    project: "waveterm",
    runtime: "claude",
    waitingsince: NOW - 2 * MIN,
    prose: false,
    questions,
    ...over,
});
const asking = (over = {}) => agent("asking", { oref: "block:b-1", ...over });

describe("chatAskCard", () => {
    it("answers a Token burn card in the chat", () => {
        const waiting = { questions: [ask("block:b-1", [burn])] };
        const card = chatAskCard(waiting, asking());
        expect(card).toEqual({ question: waiting.questions[0], inline: true });
        expect(card.question.questions[0].options).toHaveLength(4);
    });

    it("answers any one single-select question with options in the chat", () => {
        const waiting = { questions: [ask("block:b-1", [{ question: "Which one?", options: [{ label: "A" }] }])] };
        expect(chatAskCard(waiting, asking())?.inline).toBe(true);
    });

    it("sends two questions to the list", () => {
        const waiting = { questions: [ask("block:b-1", [burn, { question: "And?", options: [{ label: "x" }] }])] };
        expect(chatAskCard(waiting, asking())).toEqual({ question: waiting.questions[0], inline: false });
    });

    it("sends a multi-select question to the list", () => {
        const waiting = { questions: [ask("block:b-1", [{ ...burn, multiselect: true }])] };
        expect(chatAskCard(waiting, asking())?.inline).toBe(false);
    });

    it("sends a question with no options (a typed answer) to the list", () => {
        const waiting = { questions: [ask("block:b-1", [{ question: "Name it?" }])] };
        expect(chatAskCard(waiting, asking())?.inline).toBe(false);
        const empty = { questions: [ask("block:b-1", [{ question: "Name it?", options: [] }])] };
        expect(chatAskCard(empty, asking())?.inline).toBe(false);
    });

    it("is null for another agent's ask", () => {
        const waiting = { questions: [ask("block:other", [burn])] };
        expect(chatAskCard(waiting, asking())).toBeNull();
    });

    it("picks the question of this agent's block among several", () => {
        const waiting = { questions: [ask("block:other", [burn]), ask("block:b-1", [burn], { askid: "mine" })] };
        expect(chatAskCard(waiting, asking())?.question.askid).toBe("mine");
    });

    it("is null with no oref on the agent, no agent, or nothing waiting", () => {
        const waiting = { questions: [ask("block:b-1", [burn])] };
        expect(chatAskCard(waiting, agent("asking"))).toBeNull();
        expect(chatAskCard(waiting, null)).toBeNull();
        expect(chatAskCard({ questions: [] }, asking())).toBeNull();
        expect(chatAskCard({}, asking())).toBeNull();
        expect(chatAskCard(null, asking())).toBeNull();
    });
});

describe("askInline", () => {
    const pending = (questions) => ask("block:b-1", questions);

    it("holds for one single-select question with options", () => {
        expect(askInline(pending([burn]))).toBe(true);
        expect(askInline(pending([{ question: "Which one?", options: [{ label: "A" }] }]))).toBe(true);
    });

    it("fails for several questions, a multi-select question, and one with no options", () => {
        expect(askInline(pending([burn, { question: "And?", options: [{ label: "x" }] }]))).toBe(false);
        expect(askInline(pending([{ ...burn, multiselect: true }]))).toBe(false);
        expect(askInline(pending([{ question: "Name it?" }]))).toBe(false);
        expect(askInline(pending([{ question: "Name it?", options: [] }]))).toBe(false);
    });

    it("fails for a question with no questions, and for nothing", () => {
        expect(askInline(pending([]))).toBe(false);
        expect(askInline({})).toBe(false);
        expect(askInline(null)).toBe(false);
        expect(askInline(undefined)).toBe(false);
    });

    it("is the rule chatAskCard answers with, so the chat and a list row never differ", () => {
        const cases = [[burn], [burn, burn], [{ ...burn, multiselect: true }], [{ question: "Name it?" }], []];
        for (const questions of cases) {
            const waiting = { questions: [pending(questions)] };
            expect(chatAskCard(waiting, asking())?.inline).toBe(askInline(waiting.questions[0]));
        }
    });
});

describe("ASK_GONE_NOTICE", () => {
    it("is the page's own gone text", () => {
        const page = readFileSync(new URL("./static/phone.js", import.meta.url), "utf8");
        const gone = /const GONE_NOTICE = "([^"]+)";/.exec(page)?.[1];
        expect(gone).toBeTruthy();
        expect(ASK_GONE_NOTICE).toBe(gone);
    });
});

describe("state labels", () => {
    const cases = [
        ["working", NOW - 1 * MIN, "working 1m", "working 1m"],
        ["idle", NOW - 6 * MIN, "idle 6m", "idle · replied 6m ago"],
        ["permission", NOW - 4 * MIN, "needs approval", "needs approval · 4m"],
        ["input", NOW - 4 * MIN, "needs input", "needs input · 4m"],
        ["asking", NOW - 3 * MIN, "asking you", "asking you · 3m"],
    ];
    it.each(cases)("labels %s", (state, since, row, header) => {
        expect(rowStateLabel(agent(state, { since }), NOW)).toBe(row);
        expect(headerStateLabel(agent(state, { since }), NOW)).toBe(header);
    });

    it("leaves the age out when since is unknown", () => {
        expect(rowStateLabel(agent("working", { since: 0 }), NOW)).toBe("working");
        expect(headerStateLabel(agent("idle", { since: 0 }), NOW)).toBe("idle");
    });

    it("has no exited label: the list holds live agents only", () => {
        expect(rowStateLabel(agent("ended", { since: NOW - 2 * MIN }), NOW)).not.toMatch(/exited/);
    });
});

describe("endedText", () => {
    it("says why the agent is back at the desk", () => {
        expect(endedText("phone-chat", "taken")).toBe(
            "phone-chat was taken back, here or at the desk, so it no longer takes messages from the phone. Hand it over again from the Agent surface."
        );
        expect(endedText("phone-chat", "exited")).toBe("phone-chat exited, so it is off the phone.");
    });

    it("reads an unknown reason as taken", () => {
        expect(endedText("x", "off")).toBe(endedText("x", "taken"));
    });
});

describe("chatTab", () => {
    it("reads the tab from an agent hash", () => {
        expect(chatTab("#agent/tab-1")).toBe("tab-1");
        expect(chatTab("#agent/a%2Fb")).toBe("a/b");
    });

    it("is null for anything else", () => {
        expect(chatTab("")).toBeNull();
        expect(chatTab("#agent/")).toBeNull();
        expect(chatTab("#other/tab-1")).toBeNull();
    });
});
