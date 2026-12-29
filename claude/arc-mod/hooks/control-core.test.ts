import { describe, expect, it } from "vitest";
import type { Turn } from "./control-core";
import {
    controlMsg,
    deliver,
    dropReason,
    endTurn,
    isSessionMsg,
    MID_TURN_REFUSAL,
    steerNotice,
    takeLines,
    toggleMcp,
} from "./control-core";

const idle = (): Turn => ({ isOpen: false, unread: [] });
const running = (): Turn => ({ isOpen: true, unread: [] });

function recorder(compactError?: Error, steerError?: Error, commandError?: Error) {
    const calls: string[][] = [];
    return {
        calls,
        session: {
            submit: async (text: string) => void calls.push(["submit", text]),
            steer: async (text: string) => {
                calls.push(["steer", text]);
                if (steerError) {
                    throw steerError;
                }
            },
            command: async (name: string, args: string) => {
                calls.push(["command", name, args]);
                if (commandError) {
                    throw commandError;
                }
            },
            compact: async (instructions: string) => {
                calls.push(["compact", instructions]);
                if (compactError) {
                    throw compactError;
                }
            },
            side: async (key: string, prompt: string) => void calls.push(["side", key, prompt]),
        },
    };
}

describe("takeLines", () => {
    it("holds a line back until its newline arrives", () => {
        expect(takeLines('{"text":"a"}\n{"te')).toEqual({ lines: ['{"text":"a"}'], rest: '{"te' });
        expect(takeLines('{"te' + 'xt":"b"}\n')).toEqual({ lines: ['{"text":"b"}'], rest: "" });
    });

    it("drops blank lines and a windows line ending", () => {
        expect(takeLines('{"text":"a"}\r\n\n')).toEqual({ lines: ['{"text":"a"}'], rest: "" });
    });
});

describe("controlMsg", () => {
    it("reads a prompt, newlines kept", () => {
        expect(controlMsg('{"text":"wake: task 1 done\\nwsh jarvis dag status"}')).toEqual({
            text: "wake: task 1 done\nwsh jarvis dag status",
        });
    });

    it("reads a compaction with its instructions", () => {
        expect(controlMsg('{"compact":"Keep: the reasons."}')).toEqual({ compact: "Keep: the reasons." });
    });

    it("reads a compaction asked for now or not at all", () => {
        expect(controlMsg('{"text":"/compact Keep: x.","compact":"Keep: x.","compactnow":true}')).toEqual({
            compact: "Keep: x.",
            now: true,
        });
    });

    it("takes the compaction from a line that also carries its typed text", () => {
        expect(controlMsg('{"text":"/compact Keep: the reasons.","compact":"Keep: the reasons."}')).toEqual({
            compact: "Keep: the reasons.",
        });
    });

    it("reads a prompt that asks to join the running turn", () => {
        expect(controlMsg('{"text":"stop and rebase","midturn":true}')).toEqual({
            text: "stop and rebase",
            midTurn: true,
        });
    });

    it("reads a side question with its key and its whole prompt, which wins over a text on the same line", () => {
        expect(
            controlMsg('{"sidekey":"m1","sideprompt":"<system-reminder>rules</system-reminder>\\n\\nwhich file?"}')
        ).toEqual({
            side: { key: "m1", prompt: "<system-reminder>rules</system-reminder>\n\nwhich file?" },
        });
        expect(controlMsg('{"sidekey":"m1","sideprompt":"which file?","text":"/btw which file?"}')).toEqual({
            side: { key: "m1", prompt: "which file?" },
        });
    });

    // a half-built side line is dropped whole: its text, if any, must never run as the prompt it was not meant to be
    it("ignores a side line that holds only one of its two fields", () => {
        expect(controlMsg('{"sidekey":"m1"}')).toBeNull();
        expect(controlMsg('{"sideprompt":"which file?"}')).toBeNull();
        expect(controlMsg('{"sidekey":"","sideprompt":"which file?"}')).toBeNull();
        expect(controlMsg('{"sidekey":"m1","sideprompt":""}')).toBeNull();
        expect(controlMsg('{"sidekey":"m1","text":"hello"}')).toBeNull();
    });

    // the side question moved from `btw` to sidekey/sideprompt: a line the cockpit no longer sends is no side question
    it("no longer reads the old btw field", () => {
        expect(controlMsg('{"btw":"which file?"}')).toBeNull();
    });

    it("ignores a line that asks for nothing", () => {
        expect(controlMsg("not json")).toBeNull();
        expect(controlMsg('{"text":""}')).toBeNull();
        expect(controlMsg('{"other":1}')).toBeNull();
        expect(controlMsg("null")).toBeNull();
    });
});

describe("deliver", () => {
    it("answers a side question on the side, mid-turn or not, never as a prompt or a command", async () => {
        const { calls, session } = recorder();
        const turn = running();
        await deliver(session, { side: { key: "m1", prompt: "which file?" } }, turn);
        expect(calls).toEqual([["side", "m1", "which file?"]]);
        expect(turn.unread).toEqual([]);
        await deliver(session, { side: { key: "m2", prompt: "and which test?" } }, idle());
        expect(calls).toEqual([
            ["side", "m1", "which file?"],
            ["side", "m2", "and which test?"],
        ]);
    });

    // a /btw asked mid-turn is answered at once: the question must not wait in the queue behind the turn it is about
    it("hands a side question to side at once, without waiting for the open turn", async () => {
        const { calls, session } = recorder();
        const turn = running();
        const pending = deliver(session, { side: { key: "m1", prompt: "q" } }, turn);
        // synchronous: side was called before deliver returned, and nothing was steered or submitted
        expect(calls).toEqual([["side", "m1", "q"]]);
        await pending;
        expect(turn.isOpen).toBe(true);
    });

    it("submits plain text as a prompt", async () => {
        const { calls, session } = recorder();
        await deliver(session, { text: "wake: task 1 done\nmore" }, idle());
        expect(calls).toEqual([["submit", "wake: task 1 done\nmore"]]);
    });

    it("runs a leading slash as a command with its arguments", async () => {
        const { calls, session } = recorder();
        await deliver(session, { text: "/compact Keep: the reasons. Drop: tool output." }, idle());
        expect(calls).toEqual([["command", "compact", "Keep: the reasons. Drop: tool output."]]);
    });

    it("runs a bare command with no arguments", async () => {
        const { calls, session } = recorder();
        await deliver(session, { text: "/compact" }, idle());
        expect(calls).toEqual([["command", "compact", ""]]);
    });

    it("runs a plugin command by its namespaced name", async () => {
        const { calls, session } = recorder();
        await deliver(session, { text: "/arc:brainstorm the queue" }, idle());
        expect(calls).toEqual([["command", "arc:brainstorm", "the queue"]]);
    });

    it("submits a prompt that starts with a path as a prompt", async () => {
        const { calls, session } = recorder();
        await deliver(session, { text: "/tmp/build.log has the failing test, read it" }, idle());
        await deliver(session, { text: "/README.md is out of date" }, idle());
        expect(calls).toEqual([
            ["submit", "/tmp/build.log has the failing test, read it"],
            ["submit", "/README.md is out of date"],
        ]);
    });

    it("submits a slash text the session refuses to run as a command", async () => {
        const { calls, session } = recorder(undefined, undefined, new Error("Unknown command: src"));
        await deliver(session, { text: "/src needs a cleanup, start with the store" }, idle());
        expect(calls).toEqual([
            ["command", "src", "needs a cleanup, start with the store"],
            ["submit", "/src needs a cleanup, start with the store"],
        ]);
    });

    it("compacts through the session when asked for a compaction", async () => {
        const { calls, session } = recorder();
        await deliver(session, { compact: "Keep: the reasons." }, idle());
        expect(calls).toEqual([["compact", "Keep: the reasons."]]);
    });

    // 2026-12-15: the sleep's compaction, refused while a turn ran, went in as a queued /compact; it ran 8 minutes later
    // ahead of the person's answer, and Claude Code dropped the answer
    it("queues no compact command when a compaction asked for now is refused", async () => {
        const { calls, session } = recorder(new Error("a turn is running"));
        await expect(deliver(session, { compact: "Keep: the reasons.", now: true }, idle())).rejects.toThrow(
            "a turn is running"
        );
        expect(calls).toEqual([["compact", "Keep: the reasons."]]);
    });

    it("runs the compact command when the session refuses to compact", async () => {
        const { calls, session } = recorder(new Error("not available in a headless session"));
        await deliver(session, { compact: "Keep: the reasons." }, idle());
        expect(calls).toEqual([
            ["compact", "Keep: the reasons."],
            ["command", "compact", "Keep: the reasons."],
        ]);
    });

    it("joins a mid-turn text to the running turn and holds it as unread", async () => {
        const { calls, session } = recorder();
        const turn = running();
        await deliver(session, { text: "stop and rebase", midTurn: true }, turn);
        expect(calls).toEqual([["steer", "stop and rebase"]]);
        expect(turn.unread).toEqual(["stop and rebase"]);
    });

    it("submits a mid-turn text as a prompt when no turn is running", async () => {
        const { calls, session } = recorder();
        await deliver(session, { text: "stop and rebase", midTurn: true }, idle());
        expect(calls).toEqual([["submit", "stop and rebase"]]);
    });

    it("leaves a text that did not ask for the turn to wait for its end", async () => {
        const { calls, session } = recorder();
        await deliver(session, { text: "wake: task 1 done" }, running());
        expect(calls).toEqual([["submit", "wake: task 1 done"]]);
    });

    it("runs a mid-turn slash as a command", async () => {
        const { calls, session } = recorder();
        await deliver(session, { text: "/clear", midTurn: true }, running());
        expect(calls).toEqual([["command", "clear", ""]]);
    });

    it("submits a text the session refused to join, and no longer holds it", async () => {
        const { calls, session } = recorder(undefined, new Error("a run no plugin may shape"));
        const turn = running();
        await deliver(session, { text: "stop and rebase", midTurn: true }, turn);
        expect(calls).toEqual([
            ["steer", "stop and rebase"],
            ["submit", "stop and rebase"],
        ]);
        expect(turn.unread).toEqual([]);
    });
});

describe("steerNotice", () => {
    it("is one line however the text is broken", () => {
        expect(steerNotice("stop and rebase\n  onto main\n")).toBe("read mid-turn: stop and rebase onto main");
    });
});

describe("endTurn", () => {
    it("closes the turn and hands back what no request carried", () => {
        const turn: Turn = { isOpen: true, unread: ["stop and rebase"] };
        expect(endTurn(turn)).toEqual(["stop and rebase"]);
        expect(turn).toEqual({ isOpen: false, unread: [] });
    });
});

describe("session messages", () => {
    it("reads a measure request and an MCP toggle, which go before every other field", () => {
        expect(controlMsg('{"measure":true,"text":"hi"}')).toEqual({ measure: true });
        expect(controlMsg('{"mcpserver":"my server","mcpenable":true}')).toEqual({
            mcpServer: "my server",
            mcpEnable: true,
        });
        // the wire leaves mcpenable out for a disable (omitempty)
        expect(controlMsg('{"mcpserver":"x"}')).toEqual({ mcpServer: "x", mcpEnable: false });
        expect(controlMsg('{"measure":"yes"}')).toBeNull();
        expect(controlMsg('{"mcpserver":""}')).toBeNull();
    });

    it("tells a session message from a conversation one", () => {
        expect(isSessionMsg({ measure: true })).toBe(true);
        expect(isSessionMsg({ mcpServer: "x", mcpEnable: false })).toBe(true);
        expect(isSessionMsg({ text: "/mcp" })).toBe(false);
        expect(isSessionMsg({ side: { key: "m1", prompt: "why" } })).toBe(false);
    });
});

describe("toggleMcp", () => {
    it("runs /mcp enable or disable between turns", async () => {
        const { calls, session } = recorder();
        expect(await toggleMcp(session, { mcpServer: "claude.ai Gmail", mcpEnable: true }, false)).toBeNull();
        expect(await toggleMcp(session, { mcpServer: "fs", mcpEnable: false }, false)).toBeNull();
        expect(calls).toEqual([
            ["command", "mcp", "enable claude.ai Gmail"],
            ["command", "mcp", "disable fs"],
        ]);
    });

    it("refuses at once mid-turn, running nothing", async () => {
        const { calls, session } = recorder();
        expect(await toggleMcp(session, { mcpServer: "fs", mcpEnable: false }, true)).toBe(MID_TURN_REFUSAL);
        expect(calls).toEqual([]);
    });

    it("answers the command's failure as the reason, never as a prompt", async () => {
        const { calls, session } = recorder(undefined, undefined, new Error("no such server"));
        expect(await toggleMcp(session, { mcpServer: "fs", mcpEnable: true }, false)).toBe("no such server");
        expect(calls).toEqual([["command", "mcp", "enable fs"]]);
    });
});

describe("dropReason", () => {
    it("reads the reason of a prompt the session refused, and null for one it took", () => {
        // what Claude Code 2.1.358 resolves with after the person stopped the session
        const drop = "the session was stopped and nobody has sent input since";
        expect(dropReason({ drop })).toBe(drop);
        expect(dropReason({ text: "hi", origin: { kind: "plugin" } })).toBeNull();
        expect(dropReason(undefined)).toBeNull();
    });
});
