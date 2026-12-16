import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    agentPage,
    assistantText,
    focusAgent,
    interrupted,
    makeQuiet,
    quietUntil,
    restoreRoster,
    setRoster,
    tabFixtures,
    taskNotification,
    toolResult,
    toolUse,
    usage,
    userText,
    writeSubagent,
    writeSubagentMeta,
    writeTranscript,
} from "./agent-page-fixtures.mjs";
import { SESSION, SUBAGENTS, advanceFind, finishFind, writeSubagentsFixture } from "./transcript-subagents-fixture.mjs";

const dirs = [];
const tmp = () => {
    const dir = mkdtempSync(join(tmpdir(), "arc-agent-fixtures-"));
    dirs.push(dir);
    return dir;
};
afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
    vi.restoreAllMocks();
});

describe("record builders", () => {
    it("each builder emits one parseable JSON line", () => {
        const lines = [
            userText("hi"),
            assistantText("hello"),
            toolUse("toolu_1", "Bash", { command: "ls" }),
            toolResult("toolu_1", "ok"),
            taskNotification({ taskId: "t1", toolUseId: "toolu_1", status: "completed", summary: "done" }),
            interrupted(),
            usage({ input: 1, output: 2 }),
        ];
        for (const line of lines) {
            expect(line).not.toContain("\n");
            const rec = JSON.parse(line);
            expect(rec.timestamp).toBeTruthy();
            expect(rec.cwd).toBeTruthy();
            expect(rec.sessionId).toBeTruthy();
        }
    });

    it("honours the cwd, sessionId and ts options", () => {
        const rec = JSON.parse(userText("hi", { cwd: "C:\\x", sessionId: "s1", ts: "2026-11-05T00:00:00.000Z" }));
        expect(rec).toMatchObject({ cwd: "C:\\x", sessionId: "s1", timestamp: "2026-11-05T00:00:00.000Z" });
    });

    // Chat's Fork from here cuts a transcript at a record's uuid; an old transcript's records have none
    it("carries the uuid option as the record's own id, and leaves it off a record given none", () => {
        expect(JSON.parse(userText("hi", { uuid: "u-1" })).uuid).toBe("u-1");
        expect(JSON.parse(assistantText("ok", { uuid: "a-1" })).uuid).toBe("a-1");
        expect("uuid" in JSON.parse(userText("hi"))).toBe(false);
        expect("uuid" in JSON.parse(userText("hi", { uuid: "" }))).toBe(false);
    });

    it("taskNotification carries task-id, tool-use-id and status", () => {
        const text = JSON.parse(
            taskNotification({ taskId: "t1", toolUseId: "toolu_9", status: "killed", summary: "stopped" })
        ).message.content;
        expect(text).toContain("<task-notification>");
        expect(text).toContain("<task-id>t1</task-id>");
        expect(text).toContain("<tool-use-id>toolu_9</tool-use-id>");
        expect(text).toContain("<status>killed</status>");
        expect(text).toContain("<summary>stopped</summary>");
    });

    it("toolResult keeps toolUseResult", () => {
        const rec = JSON.parse(toolResult("toolu_1", "ack", { toolUseResult: { agentId: "a1" }, isError: true }));
        expect(rec.toolUseResult).toEqual({ agentId: "a1" });
        expect(rec.message.content[0]).toMatchObject({ type: "tool_result", tool_use_id: "toolu_1", is_error: true });
        expect(JSON.parse(toolResult("toolu_1", "ack"))).not.toHaveProperty("toolUseResult");
    });

    it("usage carries the token counts and model", () => {
        const rec = JSON.parse(usage({ input: 1, output: 2, cacheRead: 3, cacheWrite: 4, model: "m" }));
        expect(rec.message.model).toBe("m");
        expect(rec.message.usage).toEqual({
            input_tokens: 1,
            output_tokens: 2,
            cache_read_input_tokens: 3,
            cache_creation_input_tokens: 4,
        });
    });
});

describe("writers", () => {
    it("writeTranscript writes <dir>/<name>.jsonl", () => {
        const dir = tmp();
        const path = writeTranscript(dir, "parent", [userText("a"), assistantText("b")]);
        expect(path).toBe(join(dir, "parent.jsonl"));
        expect(readFileSync(path, "utf8").trim().split("\n")).toHaveLength(2);
    });

    it("writeSubagent puts the child under <name>/subagents", () => {
        const dir = tmp();
        const path = writeSubagent(dir, "parent", "a1", [userText("child")]);
        expect(path).toBe(join(dir, "parent", "subagents", "agent-a1.jsonl"));
        expect(JSON.parse(readFileSync(path, "utf8").trim()).message.content).toBe("child");
    });

    // the meta file Claude Code writes beside a child's transcript, where the reader looks for it
    it("writeSubagentMeta puts <name>/subagents/agent-<id>.meta.json beside the child, holding the meta as JSON", () => {
        const dir = tmp();
        const meta = { agentType: "Explore", description: "Find it", toolUseId: "toolu_1", stoppedByUser: true };
        const path = writeSubagentMeta(dir, "parent", "a1", meta);
        expect(path).toBe(join(dir, "parent", "subagents", "agent-a1.meta.json"));
        expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(meta);
        // the transcript and its meta share the folder, whichever is written first
        expect(path.startsWith(dirname(writeSubagent(dir, "parent", "a1", [userText("child")])))).toBe(true);
    });
});

// A fake page: h.ev records each expression and answers it. The expressions are page code that only the dev app can
// run, so what these tests can pin is that each one parses (a template-literal escape slip would not) and that the
// values a scenario passes reach it as JSON.
function fakePage(answer = () => true) {
    const exprs = [];
    return {
        exprs,
        ev: async (expr) => {
            exprs.push(expr);
            return answer(expr);
        },
        rpc: vi.fn(async (command) => (command === "workspacelist" ? [] : null)),
    };
}
const parses = (expr) => expect(() => new Function(`return ${expr}`)).not.toThrow();

describe("page helpers", () => {
    it("agentPage wraps the body in an async function after the module lookup and the model finder", () => {
        const h = fakePage();
        void agentPage(h, "return 1;");
        const [expr] = h.exprs;
        parses(expr);
        expect(expr).toContain('mod("app/store/jotaiStore.ts")');
        expect(expr).toContain("const agentsModel = ()");
        expect(expr.indexOf("return 1;")).toBeGreaterThan(expr.indexOf("agentsModel"));
        // the whitespace regex survives the template literal as \s, not as a bare s
        expect(expr).toContain('.replace(/\\s+/g, " ")');
    });

    it("setRoster puts the roster on the dev mock atom and keeps the first roster to restore", () => {
        const h = fakePage();
        const roster = [{ id: "fx-1", name: "one's agent", task: 'say "hi"', state: "idle" }];
        void setRoster(h, roster);
        const [expr] = h.exprs;
        parses(expr);
        expect(expr).toContain('mod("app/view/agents/devmock.ts")');
        expect(expr).toContain(`globalStore.set(D.devMockAgentsAtom, ${JSON.stringify(roster)})`);
        expect(expr).toContain('if (!("__agentFixturePrev" in window))');
    });

    it("restoreRoster puts back the saved roster and forgets it", () => {
        const h = fakePage();
        void restoreRoster(h);
        parses(h.exprs[0]);
        expect(h.exprs[0]).toContain("globalStore.set(D.devMockAgentsAtom, window.__agentFixturePrev)");
        expect(h.exprs[0]).toContain("delete window.__agentFixturePrev");
    });

    it("focusAgent focuses the id on the Agent surface", () => {
        const h = fakePage();
        void focusAgent(h, 'fx-"1"');
        parses(h.exprs[0]);
        expect(h.exprs[0]).toContain('globalStore.set(model.focusIdAtom, "fx-\\"1\\"")');
        expect(h.exprs[0]).toContain('globalStore.set(model.surfaceAtom, "agent")');
    });

    it("makeQuiet stamps the block's last output back and sets the structural clock with it", () => {
        const h = fakePage();
        void makeQuiet(h, "blk-1", 7);
        parses(h.exprs[0]);
        expect(h.exprs[0]).toContain('mod("app/view/agents/agentcontrollerstore.ts")');
        expect(h.exprs[0]).toContain('getLastOutputAtom("blk-1")');
        expect(h.exprs[0]).toContain("globalStore.set(stamp, now - 7 * 60000)");
        expect(h.exprs[0]).toContain("globalStore.set(agentsModel().structuralNowAtom, now)");
    });

    it("quietUntil stamps again until seen() holds, and stops at three attempts", async () => {
        let seenAfter = 2;
        const h = fakePage();
        expect(await quietUntil(h, "b", 5, async () => --seenAfter <= 0)).toBe(2);
        expect(h.exprs).toHaveLength(2);

        const never = fakePage();
        expect(await quietUntil(never, "b", 5, async () => false)).toBe(3);
        expect(never.exprs).toHaveLength(3);
    });
});

describe("tabFixtures", () => {
    it("needs the kit's waveService", () => {
        expect(() => tabFixtures({})).toThrow(/waveService/);
    });

    // the wavesrv service route, answered by method
    function fakeService() {
        const calls = [];
        const fn = async (_h, service, method, args) => {
            calls.push([service, method, args]);
            if (method === "CreateTab") return `tab-${calls.filter((c) => c[1] === "CreateTab").length}`;
            if (method === "GetObject") return { blockids: [`blk-of-${args[0].slice(4)}`] };
            return null;
        };
        return { calls, fn };
    }
    const pageFor = () => {
        const h = fakePage((expr) => (expr.includes("TabRpcClient.routeId") ? "tab:boot" : true));
        h.rpc = vi.fn(async (command) =>
            command === "workspacelist"
                ? [
                      { workspacedata: { oid: "ws-other", tabids: ["x"] } },
                      { workspacedata: { oid: "ws-boot", tabids: ["boot"] } },
                  ]
                : null
        );
        return h;
    };

    it("makeTab creates the tab in the workspace of the page's own tab, then sets block and tab meta", async () => {
        const svc = fakeService();
        const { makeTab } = tabFixtures({ waveService: svc.fn });
        const h = pageFor();
        const ctx = {};
        const made = await makeTab(h, ctx, { label: "fx-proj", tabMeta: { "session:label": "L" } });
        expect(made).toEqual({ tabId: "tab-1", blockId: "blk-of-tab-1" });
        expect(ctx).toEqual({ workspaceId: "ws-boot", tabIds: ["tab-1"] });
        expect(svc.calls[0]).toEqual(["workspace", "CreateTab", ["ws-boot", "fx-proj", false]]);
        expect(h.rpc).toHaveBeenCalledWith("setmeta", { oref: "block:blk-of-tab-1", meta: { view: "term" } });
        expect(h.rpc).toHaveBeenCalledWith("setmeta", {
            oref: "tab:tab-1",
            meta: { "session:agent": "claude", "session:project": "fx-proj", "session:label": "L" },
        });
        // no pending launch unless asked, and the block is reloaded so the roster sees its meta
        const page = h.exprs.at(-1);
        parses(page);
        expect(page).toContain('WOS.reloadWaveObject(WOS.makeORef("block", "blk-of-tab-1"))');
        expect(page).toContain("if (false) {");
    });

    it("makeTab with pending adds a launch shaped like PendingLaunch, with no runtime field", async () => {
        const { makeTab } = tabFixtures({ waveService: fakeService().fn });
        const h = pageFor();
        await makeTab(h, {}, { label: "booting", pending: true });
        const page = h.exprs.at(-1);
        parses(page);
        expect(page).toContain("if (true) {");
        expect(page).toContain('const launch = { tabId: "tab-1", blockId: "blk-of-tab-1", name: "booting"');
        expect(page).toContain("ts: Date.now() };");
        expect(page).not.toContain("runtime");
    });

    it("makeTab looks the workspace up once for a ctx and reuses it", async () => {
        const svc = fakeService();
        const { makeTab } = tabFixtures({ waveService: svc.fn });
        const h = pageFor();
        const ctx = {};
        await makeTab(h, ctx, { label: "a" });
        await makeTab(h, ctx, { label: "b" });
        expect(h.rpc.mock.calls.filter(([c]) => c === "workspacelist")).toHaveLength(1);
        expect(ctx.tabIds).toEqual(["tab-1", "tab-2"]);
    });

    it("makeTab fails when the new tab has no block", async () => {
        const { makeTab } = tabFixtures({ waveService: async (_h, _s, method) => (method === "CreateTab" ? "t" : {}) });
        await expect(makeTab(pageFor(), {}, { label: "empty" })).rejects.toThrow(/has no block/);
    });

    // a service whose GetObject answers from `answers` in turn (an Error is thrown, anything else returned)
    const getObjectAnswers = (answers) => {
        const asked = [];
        const fn = async (_h, _s, method, args) => {
            if (method === "CreateTab") return "t1";
            if (method !== "GetObject") return null;
            asked.push(args[0]);
            const next = answers[asked.length - 1];
            if (next instanceof Error) throw next;
            return next;
        };
        return { asked, fn };
    };
    const DEADLINE = () => new Error("object.GetObject: error getting object: context deadline exceeded");

    it("makeTab asks GetObject once more when the backend timed out, and goes on with the second answer", async () => {
        const svc = getObjectAnswers([DEADLINE(), { blockids: ["blk-1"] }]);
        const { makeTab } = tabFixtures({ waveService: svc.fn });
        const made = await makeTab(pageFor(), {}, { label: "slow" });
        expect(made).toEqual({ tabId: "t1", blockId: "blk-1" });
        expect(svc.asked).toEqual(["tab:t1", "tab:t1"]);
    });

    it("makeTab throws both errors when the retry times out too, and asks no third time", async () => {
        const svc = getObjectAnswers([DEADLINE(), new Error("object.GetObject: error getting object: context deadline exceeded (2)")]);
        const { makeTab } = tabFixtures({ waveService: svc.fn });
        const err = await makeTab(pageFor(), {}, { label: "slow" }).catch((e) => e);
        expect(err).toBeInstanceOf(Error);
        expect(err.message).toContain("context deadline exceeded;");
        expect(err.message).toContain("context deadline exceeded (2)");
        expect(svc.asked).toHaveLength(2);
    });

    it("makeTab does not retry any other GetObject error", async () => {
        const svc = getObjectAnswers([new Error("object.GetObject: error getting object: not found"), { blockids: ["b"] }]);
        const { makeTab } = tabFixtures({ waveService: svc.fn });
        await expect(makeTab(pageFor(), {}, { label: "gone" })).rejects.toThrow(/not found/);
        expect(svc.asked).toHaveLength(1);
    });

    it("closeTabs drops the pending launches, closes every tab and clears the list; one failure strands none", async () => {
        const closed = [];
        vi.spyOn(console, "error").mockImplementation(() => {});
        const { closeTabs } = tabFixtures({
            waveService: async (_h, _s, method, args) => {
                if (method === "CloseTab") {
                    closed.push(args[1]);
                    if (args[1] === "t1") throw new Error("already gone");
                }
                return null;
            },
        });
        const h = fakePage();
        const ctx = { workspaceId: "ws", tabIds: ["t1", "t2"] };
        await closeTabs(h, ctx);
        expect(closed).toEqual(["t1", "t2"]);
        expect(ctx.tabIds).toEqual([]);
        parses(h.exprs[0]);
        expect(h.exprs[0]).toContain('const ids = ["t1","t2"];');
        expect(console.error).toHaveBeenCalledTimes(1);
    });

    it("closeTabs with no tabs made is a no-op that still resolves", async () => {
        const { closeTabs } = tabFixtures({ waveService: async () => null });
        const ctx = {};
        await closeTabs(fakePage(), ctx);
        expect(ctx.tabIds).toEqual([]);
    });
});

// the fixture behind agent-subagents-transcript (transcript-subagents-fixture.mjs): what its scenario's steps read must be
// what it writes
describe("transcript-subagents fixture", () => {
    const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);
    const records = (path) =>
        readFileSync(path, "utf8")
            .trim()
            .split("\n")
            .map((l) => JSON.parse(l));
    const blocks = (path) =>
        records(path).flatMap((r) => (Array.isArray(r.message?.content) ? r.message.content : []));
    const toolCalls = (path) => blocks(path).filter((b) => b.type === "tool_use");
    const answered = (path) => new Set(blocks(path).filter((b) => b.type === "tool_result").map((b) => b.tool_use_id));
    const metaOf = (dir, sub) =>
        JSON.parse(readFileSync(join(dir, SESSION, "subagents", `agent-${sub.agentId}.meta.json`), "utf8"));
    const write = () => {
        const dir = tmp();
        return { dir, ...writeSubagentsFixture(dir, { now: NOW }) };
    };

    it("writes the parent and six children, each child's meta naming its spawn and its type", () => {
        const f = write();
        expect(Object.keys(f.childPaths).sort()).toEqual(Object.keys(SUBAGENTS).sort());
        const spawns = toolCalls(f.parentPath).filter((c) => c.name === "Agent");
        expect(spawns).toHaveLength(6);
        for (const sub of Object.values(SUBAGENTS)) {
            const spawn = spawns.find((c) => c.id === sub.toolUseId);
            expect(spawn.input).toMatchObject({ subagent_type: sub.type, description: sub.description });
            expect(spawn.input.run_in_background === true).toBe(sub.background);
            expect(metaOf(f.dir, sub)).toMatchObject({
                agentType: sub.type,
                description: sub.description,
                toolUseId: sub.toolUseId,
                requestShape: sub.background ? "background" : "foreground",
            });
        }
    });

    it("each child's file holds the tool calls its table says, the running one included", () => {
        const f = write();
        for (const [key, sub] of Object.entries(SUBAGENTS)) {
            expect(toolCalls(f.childPaths[key]), key).toHaveLength(sub.tools);
        }
        // the running ones end on an unanswered call, named by the table
        for (const key of ["find", "research", "audit"]) {
            const calls = toolCalls(f.childPaths[key]);
            const last = calls.at(-1);
            expect(last.name).toBe(SUBAGENTS[key].current.name);
            expect(answered(f.childPaths[key]).has(last.id)).toBe(false);
        }
    });

    it("the audit child's first prompt differs from its spawn's, so only its meta joins it", () => {
        const f = write();
        const spawn = toolCalls(f.parentPath).find((c) => c.id === SUBAGENTS.audit.toolUseId);
        const first = records(f.childPaths.audit)[0].message.content;
        expect(first).toBe(SUBAGENTS.audit.childPrompt);
        expect(first).not.toBe(spawn.input.prompt);
        // every other child starts with its spawn's own prompt
        for (const key of ["find", "tests", "research", "guide", "stopped"]) {
            expect(records(f.childPaths[key])[0].message.content).toBe(SUBAGENTS[key].prompt);
        }
    });

    it("the stopped child ends on the interrupt marker with meta stoppedByUser, and its spawn is never answered", () => {
        const f = write();
        const last = records(f.childPaths.stopped).at(-1);
        expect(last.message.content[0].text).toBe("[Request interrupted by user]");
        expect(metaOf(f.dir, SUBAGENTS.stopped)).toMatchObject({ stoppedByUser: true });
        expect(metaOf(f.dir, SUBAGENTS.stopped)).not.toHaveProperty("finished");
        expect(answered(f.parentPath).has(SUBAGENTS.stopped.toolUseId)).toBe(false);
    });

    it("only the guide and the tests child are finished, and only the guide's spawn is notified", () => {
        const f = write();
        for (const [key, sub] of Object.entries(SUBAGENTS)) {
            const finished = key === "guide" || key === "tests";
            expect("finished" in metaOf(f.dir, sub), key).toBe(finished);
        }
        const notices = records(f.parentPath).filter(
            (r) => typeof r.message?.content === "string" && r.message.content.includes("<task-notification>")
        );
        expect(notices).toHaveLength(1);
        expect(notices[0].message.content).toContain(`<tool-use-id>${SUBAGENTS.guide.toolUseId}</tool-use-id>`);
        expect(notices[0].message.content).toContain("<status>completed</status>");
        // the foreground Explore answered; the running foreground one did not
        expect(answered(f.parentPath).has(SUBAGENTS.tests.toolUseId)).toBe(true);
        expect(answered(f.parentPath).has(SUBAGENTS.find.toolUseId)).toBe(false);
    });

    it("every record is stamped off `now`, in order, so writing again with the same now changes nothing", () => {
        const f = write();
        for (const path of [f.parentPath, ...Object.values(f.childPaths)]) {
            const stamps = records(path).map((r) => Date.parse(r.timestamp));
            expect(stamps.every((t) => Number.isFinite(t) && t <= NOW), path).toBe(true);
            expect(stamps, path).toEqual([...stamps].sort((a, b) => a - b));
        }
        const before = [f.parentPath, ...Object.values(f.childPaths)].map((p) => readFileSync(p, "utf8"));
        writeSubagentsFixture(f.dir, { now: NOW });
        expect([f.parentPath, ...Object.values(f.childPaths)].map((p) => readFileSync(p, "utf8"))).toEqual(before);
    });

    it("advanceFind answers the Grep and starts a Read, for 10 tools; finishFind answers it and ends the child", () => {
        const f = write();
        const path = f.childPaths.find;
        advanceFind(path, NOW + 5_000);
        const calls = toolCalls(path);
        expect(calls).toHaveLength(SUBAGENTS.find.tools + 1);
        expect(calls.at(-1)).toMatchObject({ name: "Read", input: SUBAGENTS.find.next.input });
        expect(answered(path).has(calls.at(-2).id)).toBe(true);
        expect(answered(path).has(calls.at(-1).id)).toBe(false);

        finishFind(path, NOW + 9_000);
        expect(toolCalls(path)).toHaveLength(SUBAGENTS.find.tools + 1);
        expect(answered(path).has(calls.at(-1).id)).toBe(true);
        const last = records(path).at(-1);
        expect(last).toMatchObject({ type: "assistant" });
        expect(last.message.content[0].type).toBe("text");
        // the file stays in time order after both appends
        const stamps = records(path).map((r) => Date.parse(r.timestamp));
        expect(stamps).toEqual([...stamps].sort((a, b) => a - b));
    });
});
