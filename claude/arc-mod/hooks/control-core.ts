// what the cockpit asks of this session, as `wsh agentctl` streams it: one JSON line each. kept free
// of the engine so vitest can run it; register.ts holds the stream and the engine calls.

// what the session can be asked to do. closures over the engine: the validator follows `$` only into a
// function of the hooks file itself
export type Session = {
    submit: (text: string) => Promise<unknown>;
    // joins text to the turn the session is running
    steer: (text: string) => Promise<unknown>;
    command: (name: string, args: string) => Promise<unknown>;
    compact: (instructions: string) => Promise<unknown>;
    // answers a side question (a /btw or a question in the Ask tab) off the conversation: `prompt` is the whole text
    // the session's fork answers, and the answer goes back to wavesrv under `key`, never into the session
    side: (key: string, prompt: string) => Promise<unknown>;
};

// the whole lines a chunk completed, and what is left of the last one
export function takeLines(buffered: string): { lines: string[]; rest: string } {
    const parts = buffered.split("\n");
    const rest = parts.pop() ?? "";
    return { lines: parts.map((l) => l.trim()).filter(Boolean), rest };
}

// an MCP server to turn on or off, by the name /mcp takes
export type McpToggle = { mcpServer: string; mcpEnable: boolean };

// what the cockpit asks for that never goes into the conversation: a snapshot of the session's skills and MCP
// servers for the Agent rail, or an MCP server turned on or off
export type SessionMsg = { measure: true } | McpToggle;

// a side question: wavesrv's key for the message it answers, and the whole prompt it wrote for the fork
export type SideMsg = { key: string; prompt: string };

// one thing the cockpit asked for: a prompt, which midTurn asks to join the running turn instead of
// waiting for it to end, a compaction with these instructions (now: run it now or not at all), a side
// question, or a SessionMsg
export type ControlMsg =
    | { text: string; midTurn?: boolean }
    | { compact: string; now?: boolean }
    | { side: SideMsg }
    | SessionMsg;

// the session's own turn as the mod has seen it: whether one is running, and the texts joined to it
// that no model request has carried yet
export type Turn = { isOpen: boolean; unread: string[] };

const filled = (v: unknown): v is string => typeof v === "string" && v !== "";

// one stream line's message; null for a line that asks for nothing
export function controlMsg(line: string): ControlMsg | null {
    try {
        const msg = JSON.parse(line);
        if (msg?.measure === true) {
            return { measure: true };
        }
        if (filled(msg?.mcpserver)) {
            return { mcpServer: msg.mcpserver, mcpEnable: msg.mcpenable === true };
        }
        // a side question needs both its key (the answer comes back under it) and its prompt. a line with only one is
        // half-built and dropped whole: its text, if it has one, must not run as the prompt it was not meant to be
        if (msg?.sidekey != null || msg?.sideprompt != null) {
            return filled(msg.sidekey) && filled(msg.sideprompt)
                ? { side: { key: msg.sidekey, prompt: msg.sideprompt } }
                : null;
        }
        if (filled(msg?.compact)) {
            return msg.compactnow === true ? { compact: msg.compact, now: true } : { compact: msg.compact };
        }
        if (!filled(msg?.text)) {
            return null;
        }
        return msg.midturn === true ? { text: msg.text, midTurn: true } : { text: msg.text };
    } catch {
        return null;
    }
}

// a command name is letters, digits, _, - and a plugin's ":"; a leading word with / or . in it is a path the
// prompt starts with, which $.command.run would reject and the prompt be lost
const SLASH = /^\/([\w:-]+)(?:\s+([\s\S]*))?$/;

const COMPACT = "compact";

// runs a prompt as typing it would: a leading slash is a command (a prompt when the session refuses it),
// anything else a prompt. a side question is answered at once, beside the turn whether one runs or not: it is
// never held behind the turn, and never joins it. a compaction is
// the session's own call, which echoes no command into the transcript; a session that refuses it (a
// headless one, or one whose turn runs) runs the command, which the engine queues behind the turn. a
// compaction asked for now (a sleep's) is dropped instead: queued, it ran ahead of the next prompt typed,
// minutes later, and Claude Code dropped that prompt (2026-12-15). a mid-turn text joins the running turn,
// and is a prompt when no turn runs or the session refuses the row
export function deliver(session: Session, msg: Exclude<ControlMsg, SessionMsg>, turn: Turn): Promise<unknown> {
    if ("side" in msg) {
        return session.side(msg.side.key, msg.side.prompt);
    }
    if ("compact" in msg) {
        const compacted = session.compact(msg.compact);
        return msg.now ? compacted : compacted.catch(() => session.command(COMPACT, msg.compact));
    }
    const { text } = msg;
    const [, name, args = ""] = SLASH.exec(text) ?? [];
    if (name) {
        // the engine's rejection does not tell an unknown name from a command that refused its args, so
        // any refusal is sent as the prompt it may have been rather than lost
        return session.command(name, args).catch(() => session.submit(text));
    }
    if (!msg.midTurn || !turn.isOpen) {
        return session.submit(text);
    }
    turn.unread.push(text);
    return session.steer(text).catch(() => {
        turn.unread = turn.unread.filter((t) => t !== text);
        return session.submit(text);
    });
}

// why the session refused a submitted prompt, null when it took it. Claude Code refuses every prompt a mod submits once
// the person has stopped the session, until they send input themselves, and says so in the result, not by throwing
export function dropReason(submitted: unknown): string | null {
    const drop = (submitted as { drop?: unknown } | null | undefined)?.drop;
    return filled(drop) ? drop : null;
}

// closes the turn and returns the texts joined to it too late for any request to carry: the model never
// read them, so they are owed as prompts
export function endTurn(turn: Turn): string[] {
    const unread = turn.unread;
    turn.isOpen = false;
    turn.unread = [];
    return unread;
}

// the one transcript line for a text that joined the running turn, whose own row draws nothing. the
// engine leads it with the plugin's name
export function steerNotice(text: string): string {
    return `read mid-turn: ${text.replace(/\s+/g, " ").trim()}`;
}

// whether a message is for the session's state rather than its conversation: register.ts answers it at once, never
// held behind a turn
export function isSessionMsg(msg: ControlMsg): msg is SessionMsg {
    return "measure" in msg || "mcpServer" in msg;
}

// the engine holds a command run mid-turn until the turn ends (probed on Claude Code 2.1.332), so a toggle then is
// refused at once rather than queued
export const MID_TURN_REFUSAL = "Claude runs /mcp only between turns: try again when the turn ends.";

// runs /mcp enable|disable for the server at once; the reason it did not run, or null when it ran. a refusal is
// only answered, never submitted as the prompt it would read as. /mcp answers an unknown name without failing,
// so only the next snapshot shows whether it took
export async function toggleMcp(session: Session, msg: McpToggle, isTurnOpen: boolean): Promise<string | null> {
    if (isTurnOpen) {
        return MID_TURN_REFUSAL;
    }
    try {
        await session.command("mcp", `${msg.mcpEnable ? "enable" : "disable"} ${msg.mcpServer}`);
        return null;
    } catch (err) {
        return err instanceof Error ? err.message : String(err);
    }
}
