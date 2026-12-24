import { describe, expect, it, vi } from "vitest";

// the Claude Code runtime module register.ts imports; only claude provides it
vi.mock("claude-code", () => ({ atom: () => ({}), read: () => undefined, update: () => undefined }));

import { register } from "./register";

type Handler = (...args: any[]) => Promise<unknown>;

// each hook under `event` or `event:tool`, and a hook's .catch handler under the same key plus ".catch"
function registered(): Map<string, Handler> {
    const handlers = new Map<string, Handler>();
    register(((event: string, filterOrHandler: unknown, handler?: Handler) => {
        const tool = handler ? (filterOrHandler as { tool?: string }).tool : undefined;
        const key = tool ? `${event}:${tool}` : event;
        handlers.set(key, handler ?? (filterOrHandler as Handler));
        return { catch: (caught: Handler) => handlers.set(`${key}.catch`, caught) };
    }) as never);
    return handlers;
}

// the `next` a .catch handler gets: why the hook failed and whether it had called next
function caughtNext<T>(answer: T, called: boolean, kind: "throw" | "timeout" = "throw") {
    return Object.assign(
        vi.fn(async () => answer),
        { called, error: { kind, message: "boom", budget: 1000 } }
    );
}

describe("a gating hook that fails", () => {
    it("refuses a shell command whose guard threw before it went on", async () => {
        const handlers = registered();
        for (const tool of ["Bash", "PowerShell"]) {
            const caught = handlers.get(`tool.call:${tool}.catch`)!;
            const next = caughtNext("ran", false);
            const out = (await caught({}, { command: "ls" }, next)) as { deny?: string };
            expect(next).not.toHaveBeenCalled();
            expect(out.deny).toMatch(/^Refused by arcterm: its command check failed \(boom\)/);
        }
    });

    it("keeps a shell command that already ran, or outwaited its budget in the job queue", async () => {
        const handlers = registered();
        const caught = handlers.get("tool.call:Bash.catch")!;
        expect(await caught({}, { command: "ls" }, caughtNext("ran", true))).toBe("ran");
        expect(await caught({}, { command: "ls" }, caughtNext("ran", false, "timeout"))).toBe("ran");
    });

    it("asks before an edit whose foreign-repo check failed, and keeps a deny", async () => {
        const handlers = registered();
        for (const tool of ["Edit", "Write", "NotebookEdit"]) {
            const caught = handlers.get(`tool.check:${tool}.catch`)!;
            const asked = (await caught({}, { input: {} }, caughtNext({ decision: "allow" }, true))) as {
                decision: string;
                reason?: string;
            };
            expect(asked.decision).toBe("ask");
            expect(asked.reason).toMatch(/could not check whether this file is in another repo/);
            const denied = { decision: "deny", reason: "rule" };
            expect(await caught({}, { input: {} }, caughtNext(denied, true))).toBe(denied);
        }
    });

    it("keeps an @mention that failed on its way from this session's model", async () => {
        const handlers = registered();
        await handlers.get("session.start")!(arcEngine([]), { cwd: "/repo" }, async () => undefined);
        const caught = handlers.get("prompt.submit.catch")!;
        const fill = vi.fn(async () => undefined);
        const $ = { prompt: { fill } };
        const mention = { text: "@3f2a91bc review this", origin: { kind: "composer" } };
        const next = caughtNext("kept", false);
        expect(await caught($, mention, next)).toEqual({ drop: "arc: not sent to @3f2a91bc: boom" });
        expect(next).not.toHaveBeenCalled();
        expect(fill).toHaveBeenCalledWith({ text: "@3f2a91bc review this" });
        const plain = { text: "review this", origin: { kind: "composer" } };
        expect(await caught($, plain, caughtNext("kept", false))).toBe("kept");
    });

    it("lets every other gating hook go on as if it were absent", async () => {
        const handlers = registered();
        for (const key of ["tool.call:Agent", "tool.call:Edit", "tool.check:Bash", "tool.call:AskUserQuestion"]) {
            const next = caughtNext("beneath", false);
            expect(await handlers.get(`${key}.catch`)!({}, {}, next)).toBe("beneath");
            expect(next).toHaveBeenCalledOnce();
        }
    });
});

describe("the board on screen beside the chat", () => {
    const VIEW = JSON.stringify({
        boardid: "3f2a1b9c",
        name: "evopov",
        drawings: 6,
        drawing: { id: "frame003", n: 3, title: "Results" },
        shapes: ["rect0001 K1"],
    });
    // sends one prompt through the hook, `wsh board view` answering with `ran`; the context it went on with
    async function send(handlers: Map<string, Handler>, ran: object | Error, prompt: object = {}): Promise<string> {
        const base = arcEngine([]);
        const $ = {
            ...base,
            process: {
                ...base.process,
                run: async (argv: string[]) => {
                    if (argv[1] !== "board" || argv[2] !== "view") {
                        return { exitCode: 0, stdout: "", stderr: "" };
                    }
                    if (ran instanceof Error) {
                        throw ran;
                    }
                    return ran;
                },
            },
        };
        await handlers.get("session.start")!($, { cwd: "/repo", isInteractive: true }, async () => undefined);
        const next = vi.fn(async (_e: { context?: string[] }) => "sent");
        await handlers.get("prompt.submit")!($, { text: "drop K1?", origin: { kind: "composer" }, ...prompt }, next);
        expect(next).toHaveBeenCalledOnce();
        return (next.mock.calls[0][0].context ?? []).join("\n");
    }

    it("rides the person's prompt, its text again after a compaction", async () => {
        const handlers = registered();
        await handlers.get("session.compact")!({}, {}, async () => undefined);
        expect(await send(handlers, { exitCode: 0, stdout: VIEW, stderr: "" })).toContain("rect0001 K1");
        const again = await send(handlers, { exitCode: 0, stdout: VIEW, stderr: "" });
        expect(again).toContain('drawing 3 "Results"');
        expect(again).not.toContain("rect0001 K1");
        await handlers.get("session.compact")!({}, {}, async () => undefined);
        expect(await send(handlers, { exitCode: 0, stdout: VIEW, stderr: "" })).toContain("rect0001 K1");
    });

    it("lets the prompt go on without it when wsh fails or says nothing", async () => {
        const handlers = registered();
        for (const ran of [
            new Error("timed out"),
            { exitCode: 1, stdout: "", stderr: "x" },
            { exitCode: 0, stdout: "", stderr: "" },
        ]) {
            expect(await send(handlers, ran)).not.toContain("arc: the person has the board");
        }
    });

    it("leaves a slash command alone", async () => {
        const ran = { exitCode: 0, stdout: VIEW, stderr: "" };
        expect(await send(registered(), ran, { command: { name: "x" } })).not.toContain("evopov");
    });
});

// an engine inside an arcterm block whose wsh answers every jobslot with {"run":true}
function arcEngine(spawned: string[][]) {
    return {
        env: { get: async (k: string) => (k === "WAVETERM_BLOCKID" || k === "WAVETERM_JWT" ? "x" : undefined) },
        session: { cwd: async () => "/repo", append: async () => ({}) },
        fs: { exists: async () => false, list: async () => [], read: async () => "" },
        ui: { log: () => undefined, toast: () => undefined },
        // the Token burn gate gathers parallel spawns on the hook's clock: a mod has no setTimeout
        clock: { sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) },
        process: {
            spawn: ({ argv }: { argv: string[] }) => {
                spawned.push(argv);
                const lines = argv[1] === "jobslot" ? ['{"run":true}\n'] : [];
                return (async function* () {
                    for (const text of lines) {
                        yield { stream: "stdout", text };
                    }
                })();
            },
            run: async () => ({ code: 0, stdout: "", stderr: "" }),
        },
    };
}

describe("shell tool calls", () => {
    for (const tool of ["Bash", "PowerShell"]) {
        it(`${tool} waits for a job slot before it runs`, async () => {
            const handlers = registered();
            const spawned: string[][] = [];
            const $ = arcEngine(spawned);
            await handlers.get("session.start")!($, { cwd: "/repo" }, async () => undefined);
            const next = vi.fn(async () => "ran");
            const out = await handlers.get(`tool.call:${tool}`)!($, { command: "task check:ts" }, next);
            expect(out).toBe("ran");
            expect(spawned).toContainEqual(["__WSH_PATH__", "jobslot", "--", "task check:ts"]);
        });
    }

    // Esc while the command waits its turn: wsh is let go (which frees its place) and the command never runs, even
    // where the engine has not ended the stream yet
    it("never runs a command interrupted while it waits in the queue", async () => {
        const handlers = registered();
        const stop = new AbortController();
        let returned = false;
        const $ = arcEngine([]);
        const engine = {
            ...$,
            process: {
                ...$.process,
                spawn: () => {
                    let pulls = 0;
                    return {
                        next: () =>
                            pulls++ === 0
                                ? Promise.resolve({
                                      done: false,
                                      value: { stream: "stdout", text: '{"queued":1,"behind":"task check:ts"}\n' },
                                  })
                                : new Promise(() => undefined), // queued for good
                        return: async () => {
                            returned = true;
                            return { done: true, value: undefined };
                        },
                        [Symbol.asyncIterator]() {
                            return this;
                        },
                    };
                },
            },
        };
        await handlers.get("session.start")!(engine, { cwd: "/repo" }, async () => undefined);
        const next = Object.assign(
            vi.fn(async () => "ran"),
            { signal: stop.signal }
        );
        const out = handlers.get("tool.call:Bash")!(engine, { command: "task check:ts" }, next);
        await new Promise((resolve) => setTimeout(resolve, 10));
        stop.abort();
        const result = (await out) as { deny?: string };
        expect(next).not.toHaveBeenCalled();
        expect(result.deny).toMatch(/interrupted/i);
        expect(returned).toBe(true);
    });
});

describe("a background Bash command", () => {
    // wsh says task check:ts takes a slot and nothing else does
    function backgroundEngine(spawned: string[][], ran: string[][]) {
        const $ = arcEngine(spawned);
        return {
            ...$,
            process: {
                ...$.process,
                run: async (argv: string[]) => {
                    ran.push(argv);
                    const heavy = argv[1] === "jobslot" && argv[2] === "--heavy" && argv[4] === "task check:ts";
                    return { exitCode: heavy ? 0 : 1, stdout: "", stderr: "" };
                },
            },
        };
    }

    it("runs a heavy one behind wsh in its own shell, holding no slot around the call", async () => {
        const handlers = registered();
        const spawned: string[][] = [];
        const ran: string[][] = [];
        const $ = backgroundEngine(spawned, ran);
        await handlers.get("session.start")!($, { cwd: "/repo" }, async () => undefined);
        const next = vi.fn(async (_e: { command: string; run_in_background?: boolean }) => ({ result: {} }));
        await handlers.get("tool.call:Bash")!($, { command: "task check:ts", run_in_background: true }, next);
        expect(ran).toContainEqual(["__WSH_PATH__", "jobslot", "--heavy", "--", "task check:ts"]);
        expect(next.mock.calls[0][0]).toEqual({
            command: "'__WSH_PATH__' jobslot --hold-parent -- 'task check:ts'; [ $? -ne 75 ] || exit 75\ntask check:ts",
            run_in_background: true,
        });
        expect(spawned.filter((argv) => argv[1] === "jobslot")).toEqual([]);
    });

    it("leaves a light one as written", async () => {
        const handlers = registered();
        const $ = backgroundEngine([], []);
        await handlers.get("session.start")!($, { cwd: "/repo" }, async () => undefined);
        const next = vi.fn(async (_e: { command: string }) => ({ result: {} }));
        await handlers.get("tool.call:Bash")!($, { command: "wsh agents wait e9f6", run_in_background: true }, next);
        expect(next.mock.calls[0][0].command).toBe("wsh agents wait e9f6");
    });

    it("is put to the permission check as the model wrote it", async () => {
        const handlers = registered();
        const check = handlers.get("tool.check:Bash")!;
        const next = vi.fn(async (_e: { input: { command: string } }) => ({ decision: "allow" }));
        const held = "'__WSH_PATH__' jobslot --hold-parent -- 'task check:ts'; [ $? -ne 75 ] || exit 75\ntask check:ts";
        await check({}, { tool: "Bash", input: { command: held, description: "typecheck" } }, next);
        expect(next.mock.calls[0][0].input).toEqual({ command: "task check:ts", description: "typecheck" });
        await check({}, { tool: "Bash", input: { command: "ls" } }, next);
        expect(next.mock.calls[1][0].input).toEqual({ command: "ls" });
    });
});

describe("the verify gate before a merge", () => {
    type Answer = { exitCode: number; stdout: string; stderr: string };
    const ask = '{"ask":true,"reason":"Verify: rail-verify failed steps 7, 8. Merge anyway?"}\n';
    const reason = "Verify: rail-verify failed steps 7, 8. Merge anyway?";
    const merge = "git merge --no-ff feat/x";

    // an engine in an arcterm block whose wsh answers with `answer` (or throws), logging what it is asked and what it logs
    async function gateEngine(answer: Answer | Error) {
        const ran: string[][] = [];
        const logged: string[] = [];
        const $ = arcEngine([]);
        const engine = {
            ...$,
            ui: { ...$.ui, log: (line: string) => logged.push(line) },
            process: {
                ...$.process,
                run: async (argv: string[]) => {
                    ran.push(argv);
                    if (answer instanceof Error) {
                        throw answer;
                    }
                    return answer;
                },
            },
        };
        const handlers = registered();
        await handlers.get("session.start")!(engine, { cwd: "/repo" }, async () => undefined);
        ran.length = 0;
        logged.length = 0;
        return { engine, handlers, ran, logged };
    }

    for (const tool of ["Bash", "PowerShell"]) {
        it(`${tool} asks the person where the gate asks, over an allow`, async () => {
            const { engine, handlers, ran } = await gateEngine({ exitCode: 0, stdout: ask, stderr: "" });
            const next = vi.fn(async () => ({ decision: "allow" }));
            const e = { tool, input: { command: merge }, approver: "person" };
            expect(await handlers.get(`tool.check:${tool}`)!(engine, e, next)).toEqual({ decision: "ask", reason });
            expect(ran).toEqual([["__WSH_PATH__", "verify", "gate", "--cwd", "/repo", "--command", merge]]);
        });

        it(`${tool} tells the model to ask where nobody can be asked (no approver)`, async () => {
            const { engine, handlers } = await gateEngine({ exitCode: 0, stdout: ask, stderr: "" });
            const next = vi.fn(async () => ({ decision: "allow" }));
            const out = (await handlers.get(`tool.check:${tool}`)!(
                engine,
                { tool, input: { command: merge } },
                next
            )) as { decision: string; reason: string };
            expect(out.decision).toBe("ask");
            expect(out.reason.startsWith(reason)).toBe(true);
            expect(out.reason).toMatch(/ask the person before merging/);
        });
    }

    it("asks for the directory the command merges in", async () => {
        const { engine, handlers, ran } = await gateEngine({ exitCode: 0, stdout: ask, stderr: "" });
        const next = vi.fn(async () => ({ decision: "allow" }));
        const command = "cd ../main && git merge x";
        await handlers.get("tool.check:Bash")!(engine, { tool: "Bash", input: { command }, approver: "person" }, next);
        expect(ran).toEqual([["__WSH_PATH__", "verify", "gate", "--cwd", "/main", "--command", command]]);
    });

    it("keeps a deny without running the gate, and the verdict of a gate that does not ask", async () => {
        const { engine, handlers, ran } = await gateEngine({ exitCode: 0, stdout: '{"ask":false}', stderr: "" });
        const denied = { decision: "deny", reason: "rule" };
        const e = { tool: "Bash", input: { command: merge }, approver: "person" };
        expect(await handlers.get("tool.check:Bash")!(engine, e, async () => denied)).toBe(denied);
        expect(ran).toEqual([]);
        const allowed = { decision: "allow" };
        expect(await handlers.get("tool.check:Bash")!(engine, e, async () => allowed)).toBe(allowed);
        expect(ran).toHaveLength(1);
    });

    it.each(["git status", "git merge --abort", "git log --merges", "echo 'git merge x'", "ls"])(
        "runs no wsh for %s",
        async (command) => {
            const { engine, handlers, ran } = await gateEngine({ exitCode: 0, stdout: ask, stderr: "" });
            const allowed = { decision: "allow" };
            const e = { tool: "Bash", input: { command }, approver: "person" };
            expect(await handlers.get("tool.check:Bash")!(engine, e, async () => allowed)).toBe(allowed);
            expect(ran).toEqual([]);
        }
    );

    it.each<[string, Answer | Error, RegExp | null]>([
        ["a gate that exits nonzero", { exitCode: 1, stdout: "", stderr: "no block" }, /exited 1: no block/],
        ["a gate that throws", new Error("wsh gone"), /verify gate failed: Error: wsh gone/],
        ["a gate that prints no JSON", { exitCode: 0, stdout: "oops", stderr: "" }, null],
    ])("lets the merge through on %s", async (_name, answer, log) => {
        const { engine, handlers, logged } = await gateEngine(answer);
        const allowed = { decision: "allow" };
        const e = { tool: "Bash", input: { command: merge }, approver: "person" };
        expect(await handlers.get("tool.check:Bash")!(engine, e, async () => allowed)).toBe(allowed);
        // a failure is logged for debugging; output the gate never gave as JSON is no failure of wsh's, so nothing
        if (log === null) {
            expect(logged).toEqual([]);
        } else {
            expect(logged.join("\n")).toMatch(log);
        }
    });

    it("stays out of a session outside arcterm", async () => {
        const ran: string[][] = [];
        const $ = arcEngine([]);
        const outside = {
            ...$,
            env: { get: async () => undefined },
            process: {
                ...$.process,
                run: async (argv: string[]) => {
                    ran.push(argv);
                    return { exitCode: 0, stdout: ask, stderr: "" };
                },
            },
        };
        const handlers = registered();
        await handlers.get("session.start")!(outside, { cwd: "/repo" }, async () => undefined);
        ran.length = 0;
        const allowed = { decision: "allow" };
        const e = { tool: "Bash", input: { command: merge }, approver: "person" };
        expect(await handlers.get("tool.check:Bash")!(outside, e, async () => allowed)).toBe(allowed);
        expect(ran).toEqual([]);
    });
});

// an engine in arcterm's repo (or another, isArcRepo false) whose git moves HEAD from a1 to b2 on a commit and
// lists files as the commit's paths
function repoEngine(files: string[], isArcRepo = true) {
    let head = "a1";
    const ran: string[][] = [];
    const $ = {
        ...arcEngine([]),
        fs: { exists: async (p: string) => isArcRepo && p === "scripts/cdp/scenarios.mjs" },
        process: {
            ...arcEngine([]).process,
            run: async (argv: string[]) => {
                ran.push(argv);
                const stdout = argv[1] === "rev-parse" ? `${head}\n` : files.join("\n") + "\n";
                return { exitCode: 0, stdout, stderr: "" };
            },
        },
    };
    const commit = vi.fn(async () => {
        head = head === "a1" ? "b2" : "c3";
        return { result: { stdout: "[main b2] fix" }, text: "[main b2] fix" };
    });
    return { $, ran, commit };
}

describe("the ui check after a commit", () => {
    const ui = ["frontend/app/cockpit/traypage.tsx", "CHANGELOG.md"];

    it("reminds the model when the commit changed UI no one tried in the app", async () => {
        const handlers = registered();
        const { $, commit } = repoEngine(ui);
        const out = (await handlers.get("tool.call:Bash")!($, { command: 'git commit -m "x" -- a' }, commit)) as {
            context?: string[];
            text: string;
        };
        expect(out.text).toBe("[main b2] fix");
        expect(out.context).toHaveLength(1);
        expect(out.context![0]).toContain("frontend/app/cockpit/traypage.tsx");
    });

    it("lets a commit pass after a live check, then asks again for the next UI commit", async () => {
        const handlers = registered();
        const { $, commit } = repoEngine(ui);
        const bash = handlers.get("tool.call:PowerShell")!;
        await bash($, { command: "node scripts/cdp-shot.mjs tray.png" }, async () => ({ result: {}, text: "ok" }));
        const first = (await bash($, { command: "git commit -- a" }, commit)) as { context?: string[] };
        expect(first.context).toBeUndefined();
        const second = (await bash($, { command: "git commit -- a" }, commit)) as { context?: string[] };
        expect(second.context).toHaveLength(1);
    });

    it("stays out of another repo and runs no git there", async () => {
        const handlers = registered();
        const { $, ran, commit } = repoEngine(ui, false);
        const out = (await handlers.get("tool.call:Bash")!($, { command: "git commit -- a" }, commit)) as {
            context?: string[];
        };
        expect(out.context).toBeUndefined();
        expect(ran).toEqual([]);
    });
});

describe("a spawn that joins another's Token burn card", () => {
    // seen 2026-10-20: the joiner awaited the card bare, Claude Code skipped its hook at the 10 s budget, and it ran
    // ungated. it now waits inside a `wsh tokengate hold` of its own, which it ends once the card is answered
    it("waits inside its own wsh tokengate hold and ends it at the verdict", async () => {
        const handlers = registered();
        const spawned: string[][] = [];
        let answer: () => void = () => {};
        const answered = new Promise<void>((resolve) => (answer = resolve));
        let holdEnded = false;
        const base = arcEngine(spawned);
        const $ = {
            ...base,
            process: {
                ...base.process,
                spawn: ({ argv }: { argv: string[] }) => {
                    spawned.push(argv);
                    if (argv[1] === "tokengate" && argv[2] === "hold") {
                        let release: (r: IteratorResult<never>) => void = () => {};
                        return {
                            [Symbol.asyncIterator]() {
                                return this;
                            },
                            next: () => new Promise<IteratorResult<never>>((resolve) => (release = resolve)),
                            return: async () => {
                                holdEnded = true;
                                release({ done: true, value: undefined as never });
                                return { done: true, value: undefined as never };
                            },
                        };
                    }
                    return (async function* () {
                        yield { stream: "stdout", text: '{"hold":"Token burn: asking"}\n' };
                        await answered;
                        yield { stream: "stdout", text: '{"run":false,"reason":"Not run: no"}\n' };
                    })();
                },
            },
        };
        await handlers.get("session.start")!($, { cwd: "/repo" }, async () => undefined);
        const next = vi.fn(async () => "ran");
        const agent = handlers.get("tool.call:Agent")!;
        const a = agent($, { tool_use_id: "toolu_a", prompt: "x" }, next);
        await new Promise((resolve) => setTimeout(resolve, 600)); // past the gather: the card is up
        const b = agent($, { tool_use_id: "toolu_b", prompt: "y" }, next);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(spawned).toContainEqual(["__WSH_PATH__", "tokengate", "hold"]);
        expect(holdEnded).toBe(false);
        answer();
        expect(await Promise.all([a, b])).toEqual([{ deny: "Not run: no" }, { deny: "Not run: no" }]);
        expect(holdEnded).toBe(true);
        expect(next).not.toHaveBeenCalled();
    });
});

describe("the live reply (turn.step)", () => {
    // an arcterm session whose home is /home/me and whose id is sess-1, recording each file write
    function liveEngine(writes: { path: string; text: string }[]) {
        const $ = arcEngine([]);
        return {
            ...$,
            env: {
                get: async (k: string) =>
                    k === "WAVETERM_BLOCKID" || k === "WAVETERM_JWT" ? "x" : k === "HOME" ? "/home/me" : undefined,
            },
            session: { ...$.session, id: async () => "sess-1" },
            clock: {
                after: (ms: number, fn: () => void) => {
                    const t = setTimeout(fn, ms);
                    return { cancel: () => clearTimeout(t) };
                },
            },
            fs: {
                ...$.fs,
                write: async (path: string, text: string) => {
                    writes.push({ path, text });
                },
            },
        };
    }

    const CHUNKS = [
        { kind: "thinking", index: 0, text: "" },
        { kind: "text", index: 1, text: "Hel" },
        { kind: "text", index: 1, text: "lo" },
        { kind: "tool", index: 2, name: "Bash", id: "t1" },
        { kind: "stop", stopReason: "tool_use", usage: null },
    ];

    async function step(
        event: Record<string, unknown>,
        writes: { path: string; text: string }[],
        chunks: () => AsyncGenerator<unknown> = async function* () {
            yield* CHUNKS;
        }
    ) {
        const handlers = registered();
        const $ = liveEngine(writes);
        await handlers.get("session.start")!($, { cwd: "/repo" }, async () => undefined);
        const next = chunks;
        const out: unknown[] = [];
        for await (const c of handlers.get("turn.step")!($, event, next) as unknown as AsyncIterable<unknown>) {
            out.push(c);
        }
        await new Promise((resolve) => setTimeout(resolve, 0));
        return out;
    }

    it("passes every chunk on as it came and writes the text beside the session, done at the end", async () => {
        const writes: { path: string; text: string }[] = [];
        expect(await step({ turnId: "turn-1", index: 0 }, writes)).toEqual(CHUNKS);
        expect(writes.length).toBeGreaterThan(0);
        const last = writes[writes.length - 1];
        expect(last.path).toBe("/home/me/.arc/live/sess-1.json");
        expect(JSON.parse(last.text)).toMatchObject({
            turn: "turn-1",
            step: 0,
            done: true,
            blocks: [{ index: 1, kind: "text", text: "Hello" }],
        });
    });

    it("writes the end of a block that landed inside the write window while a tool call's input still streams", async () => {
        const writes: { path: string; text: string }[] = [];
        let midStream: unknown[] = [];
        await step({ turnId: "turn-1", index: 0 }, writes, async function* () {
            yield { kind: "text", index: 0, text: "Writ" };
            yield { kind: "text", index: 0, text: "ing the tests." };
            yield { kind: "tool", index: 1, name: "Write", id: "t1" };
            // the tool's input streams for a while, with no text chunk
            await new Promise((resolve) => setTimeout(resolve, 300));
            midStream = writes.map((w) => JSON.parse(w.text));
            yield { kind: "stop", stopReason: "tool_use", usage: null };
        });
        expect(midStream[midStream.length - 1]).toMatchObject({
            done: false,
            blocks: [{ index: 0, kind: "text", text: "Writing the tests." }],
        });
    });

    it("writes nothing for a subagent's step", async () => {
        const writes: { path: string; text: string }[] = [];
        expect(await step({ turnId: "turn-1", index: 0, agentId: "a1" }, writes)).toEqual(CHUNKS);
        expect(writes).toEqual([]);
    });
});

describe("a side question from the cockpit", () => {
    // an interactive arcterm session whose control stream carries `lines`, whose fork is `fork`, and which records each
    // `wsh sidechat` call; `exitCode` is what that call answers
    function sideEngine(lines: string[], fork: () => Promise<unknown>, exitCode = 0) {
        const base = arcEngine([]);
        const handedBack: { argv: string[]; stdin?: string }[] = [];
        const logged: string[] = [];
        const append = vi.fn(async () => ({}));
        const model = { fork: vi.fn(fork) };
        const $ = {
            ...base,
            session: { ...base.session, append },
            ui: { log: (message: string) => void logged.push(message), toast: () => undefined },
            model,
            process: {
                spawn: ({ argv }: { argv: string[] }) =>
                    (async function* () {
                        if (argv[1] === "agentctl") {
                            for (const text of lines) {
                                yield { stream: "stdout", text };
                            }
                        }
                    })(),
                run: async (argv: string[], opts?: { stdin?: string }) => {
                    if (argv[1] === "sidechat") {
                        handedBack.push({ argv, stdin: opts?.stdin });
                    }
                    return { exitCode, stdout: "", stderr: "refused" };
                },
            },
        };
        return { $, handedBack, logged, append, model };
    }

    const SIDE = (key: string, prompt: string) => JSON.stringify({ sidekey: key, sideprompt: prompt }) + "\n";

    async function ask(engine: ReturnType<typeof sideEngine>) {
        const handlers = registered();
        await handlers.get("session.start")!(engine.$, { cwd: "/repo", isInteractive: true }, async () => undefined);
        await vi.waitFor(() => expect(engine.handedBack).toHaveLength(1));
        return engine.handedBack[0]!;
    }

    it("forks the prompt as it came and hands the answer back on stdin, with the fork's tokens", async () => {
        const engine = sideEngine(
            [SIDE("m1", "<system-reminder>rules</system-reminder>\n\nwhich file?")],
            async () => ({
                isAnswered: true,
                text: "It is goal-band.tsx.",
                usage: {
                    input_tokens: 10,
                    output_tokens: 20,
                    cache_read_input_tokens: 1000,
                    cache_creation_input_tokens: 5,
                },
            })
        );
        const back = await ask(engine);
        expect(engine.model.fork).toHaveBeenCalledWith({
            prompt: "<system-reminder>rules</system-reminder>\n\nwhich file?",
        });
        expect(back.argv).toEqual(["__WSH_PATH__", "sidechat", "end", "--key", "m1", "--tokens", "1035"]);
        expect(back.stdin).toBe("It is goal-band.tsx.");
        // the answer is wavesrv's: nothing is written into the session
        expect(engine.append).not.toHaveBeenCalled();
    });

    it("hands back why a fork gave no answer, with what it still spent", async () => {
        const usage = {
            input_tokens: 1,
            output_tokens: 0,
            cache_read_input_tokens: 99,
            cache_creation_input_tokens: 0,
        };
        const back = await ask(
            sideEngine([SIDE("m2", "q")], async () => ({ isAnswered: false, reason: "api-error", status: 529, usage }))
        );
        expect(back.argv).toEqual([
            "__WSH_PATH__",
            "sidechat",
            "end",
            "--key",
            "m2",
            "--error",
            "the API answered an error (529)",
            "--tokens",
            "100",
        ]);
    });

    it("hands back nothing-to-fork in words, with no tokens", async () => {
        const back = await ask(
            sideEngine([SIDE("m3", "q")], async () => ({ isAnswered: false, reason: "nothing-to-fork" }))
        );
        expect(back.argv.slice(0, 6)).toEqual(["__WSH_PATH__", "sidechat", "end", "--key", "m3", "--error"]);
        expect(back.argv[6]).toMatch(/not finished a turn/);
        expect(back.argv).not.toContain("--tokens");
    });

    it("takes an answer with no text as the empty reply it is, never as an empty answer", async () => {
        const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
        const back = await ask(sideEngine([SIDE("m4", "q")], async () => ({ isAnswered: true, text: "  \n", usage })));
        expect(back.argv).toEqual(["__WSH_PATH__", "sidechat", "end", "--key", "m4", "--error", "the reply was empty"]);
    });

    it("hands back a throwing fork's message", async () => {
        const back = await ask(
            sideEngine([SIDE("m5", "q")], async () => {
                throw new Error("fork exploded");
            })
        );
        expect(back.argv).toEqual(["__WSH_PATH__", "sidechat", "end", "--key", "m5", "--error", "fork exploded"]);
    });

    it("logs a hand-back wsh refused to the debug log and goes on", async () => {
        const engine = sideEngine(
            [SIDE("m6", "q")],
            async () => ({ isAnswered: false, reason: "aborted", usage: {} }),
            1
        );
        await ask(engine);
        await vi.waitFor(() => expect(engine.logged).toContain("arc: wsh sidechat end exited 1: refused"));
    });
});
