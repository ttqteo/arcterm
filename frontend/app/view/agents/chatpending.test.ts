import { describe, expect, it } from "vitest";
import type { AgentEntry } from "./agentsviewmodel";
import { withResultLines } from "./chatinitiative";
import {
    ECHO_ABSENT_MAX_MS,
    ECHO_WAIT_MAX_MS,
    PASTE_OVER,
    PENDING_IDLE_MS,
    PENDING_MAX_MS,
    PENDING_QUEUED_MAX_MS,
    PENDING_UNSEEN_MS,
    REPEAT_SEND_MS,
    SubmitError,
    WAKING_LINE,
    btwQuestion,
    delivered,
    droppedCount,
    droppedIds,
    echoStep,
    exitedFailure,
    holdLine,
    idledOutIds,
    isSendNowKey,
    landedIds,
    pastesBody,
    pendingIdleSince,
    pendingKind,
    pendingLine,
    pendingMessage,
    pendingStill,
    pendsAsBubble,
    permissionHolds,
    processGone,
    pushSent,
    queuedBubbleUp,
    recall,
    releasesHeld,
    repeatsSend,
    sendFailLogLine,
    sendFailure,
    sendHold,
    submitDelayMs,
    submitSteps,
    userTextCount,
    wakeFailure,
    wakeHoldLine,
    wakingBubbleUp,
    type PendingMessage,
} from "./chatpending";

const user = (text: string): AgentEntry => ({ kind: "user", text });
const msg = (text: string): AgentEntry => ({ kind: "message", text });

// a message that landed is done with: its bubble must not come back when its record later leaves the conversation (a
// rewind made it a dead branch, 2026-11-16: "làm đi" stood under the conversation again for half an hour)
// a prompt a hook dropped leaves no user record, only a Not sent marker: its bubble stood as sent while the agent slept
// on (2026-11-24, "@5186f93c44bfd00f có visualize ko")
describe("droppedIds", () => {
    const notSent: AgentEntry = { kind: "interrupted", dropped: "arc: not sent" };
    const at = (id: string, sentAt: number, drops: number | undefined, text = id): PendingMessage => ({
        id,
        text,
        sentAt,
        seen: 0,
        ...(drops != null ? { drops } : {}),
    });

    it("counts only the Not sent markers, never an interruption", () => {
        expect(droppedCount([user("a"), { kind: "interrupted" }, notSent, msg("b"), notSent])).toBe(2);
        expect(pendingMessage("a", "x", [user("a"), notSent], 0, false).drops).toBe(1);
        expect(pendingMessage("a", "x", [], 0, false).drops).toBeUndefined();
    });

    it("names a message sent before a new marker, and none while the count stands", () => {
        const before = [user("go on"), notSent];
        expect(droppedIds([at("a", 1, 1)], before)).toEqual([]);
        expect(droppedIds([at("a", 1, 1)], [...before, notSent])).toEqual(["a"]);
    });

    it("hands one marker to one message, oldest first", () => {
        const pending = [at("b", 2, 0), at("a", 1, 0)];
        expect(droppedIds(pending, [user("x"), notSent])).toEqual(["a"]);
        expect(droppedIds(pending, [user("x"), notSent, notSent])).toEqual(["a", "b"]);
    });

    it("leaves a command's card and a message with no count to measure from", () => {
        const panel: PendingMessage = { ...at("q", 1, 0), kind: "panel" };
        expect(droppedIds([panel, at("l", 1, undefined)], [notSent])).toEqual([]);
    });
});

describe("landedIds", () => {
    const sent = (id: string, text: string, seen = 0): PendingMessage => ({ id, text, sentAt: 0, seen });
    it("names the pending messages the transcript holds more often than when they were sent", () => {
        const pending = [sent("a", "làm đi", 1), sent("b", "báo council đi")];
        expect(landedIds(pending, [user("làm đi")])).toEqual([]);
        expect(landedIds(pending, [user("làm đi"), user("làm đi")])).toEqual(["a"]);
        expect(landedIds(pending, [user("làm đi"), user("báo council đi")])).toEqual(["b"]);
        expect(landedIds([], [user("x")])).toEqual([]);
    });

    // text left in Claude Code's own box is sent in front of the next message, as one prompt: the message lands inside
    // another, never as itself, and its bubble stood while the agent worked on (2026-11-16, "làm đibáo council đi")
    it("names a message that landed inside a longer prompt, not one an earlier prompt already held", () => {
        const before = [user("làm đi")];
        const queued = pendingMessage("b", "báo council đi", before, 0, true);
        expect(landedIds([queued], [...before, user("làm đibáo council đi")])).toEqual(["b"]);
        // an earlier prompt that held the text was there at the send: not this message
        const held = [user("đã báo council đi rồi")];
        const again = pendingMessage("c", "báo council đi", held, 0, true);
        expect(landedIds([again], held)).toEqual([]);
        expect(pendingStill([queued], [...before, user("làm đibáo council đi")], 1)).toEqual([]);
    });

    // a short text is too easily part of another message: it lands only at the end of a prompt, behind a whole message
    // the box sent before, which is what was left in Claude Code's box
    it("names a short message only behind a message the box sent", () => {
        const history = ["làm đi", "ok"];
        const ok = pendingMessage("d", "ok", [user("làm đi")], 0, true, false, history);
        expect(landedIds([ok], [user("làm đi"), user("làm điok")], history)).toEqual(["d"]);
        expect(landedIds([ok], [user("làm đi"), user("làm đi\nok")], history)).toEqual(["d"]);
        expect(pendingStill([ok], [user("làm đi"), user("làm điok")], 1, null, history)).toEqual([]);
        // inside or at the end of a message that is not one sent before: still waiting
        for (const other of ["okay, go on", "look", "please say ok"]) {
            expect(landedIds([ok], [user("làm đi"), user(other)], history)).toEqual([]);
        }
        // with no history at all only its own record lands it
        expect(landedIds([ok], [user("làm đi"), user("làm điok")])).toEqual([]);
        // a prompt that already held it behind a sent message at the send is not this one
        const old = [user("làm điok")];
        const again = pendingMessage("e", "ok", old, 0, true, false, history);
        expect(landedIds([again], old, history)).toEqual([]);
    });
});

describe("userTextCount", () => {
    it("counts the user entries holding exactly that text, ignoring edge whitespace and Claude's messages", () => {
        const entries = [user("hello"), msg("hello"), user(" hello\n"), user("other")];
        expect(userTextCount(entries, "hello")).toBe(2);
        expect(userTextCount(entries, "nope")).toBe(0);
    });

    it("counts a message whose tabs Claude Code wrote as spaces (a row pasted from a sheet), 2026-11-15", () => {
        const sent = "bài Y Khoa IT2039\tXử lý tín hiệu\t3\t—\t9";
        const entries = [user("bài Y Khoa IT2039    Xử lý tín hiệu    3    —    9")];
        expect(userTextCount(entries, sent)).toBe(1);
        expect(userTextCount(entries, "bài Y Khoa IT2039")).toBe(0);
    });

    // the gap between two words was gone from the record, so the bubble stood under newer messages (2026-12-23)
    it("counts a message whose record lost the whitespace between two words", () => {
        const recorded = "COREA* của AAMAS là đã từng thôi mà";
        for (const gap of ["\t", "  ", "\u00a0"]) {
            const sent = `CORE${gap}A* của AAMAS là đã từng thôi mà`;
            expect(userTextCount([user(recorded)], sent)).toBe(1);
            expect(landedIds([pendingMessage("p", sent, [], 0, true)], [user(recorded)])).toEqual(["p"]);
        }
        expect(userTextCount([user(recorded)], "CORE B* của AAMAS là đã từng thôi mà")).toBe(0);
    });

    it("counts a command entry as the text it was typed as, whitespace runs aside", () => {
        const entries: AgentEntry[] = [
            { kind: "command", name: "/config", shell: { output: "Config dialog dismissed", error: "" } },
            { kind: "command", name: "/btw", args: "which file now?", btw: { answer: "a.ts" } },
            user("/config"),
        ];
        expect(userTextCount(entries, "/config")).toBe(2);
        expect(userTextCount(entries, "/btw which  file\nnow?")).toBe(1);
        expect(userTextCount(entries, "/btw other")).toBe(0);
    });

    it("counts a `! cmd` as the bash row the projection makes of it (name !, the command as args)", () => {
        const entries: AgentEntry[] = [
            { kind: "command", name: "!", args: "git status", shell: { output: "clean", error: "" } },
            { kind: "command", name: "!", args: "ls" },
        ];
        expect(userTextCount(entries, "!git status")).toBe(1);
        expect(userTextCount(entries, "! git  status")).toBe(1);
        expect(userTextCount(entries, "!ls")).toBe(1);
        expect(userTextCount(entries, "!pwd")).toBe(0);
    });

    it("counts a message sent with Claude Code's wrapper in it, which it wrapped a second time (2026-11-23)", () => {
        // an Esc take-back put Claude Code's wrapped text in the box, and it went again as it was: wrapped twice, the
        // tags inside escaped once more, so its bubble stood under the conversation for 30 minutes
        const esc = (s: string) => s.replace(/<(\/?pasted_content\b)/g, "<\\$1");
        const sent = `> quote\nnovelty\n\n<pasted_content from="chat">\nbody\n</pasted_content>`;
        const once = `<pasted_content id="0234">\n${esc(sent)}\n</pasted_content id="0234">`;
        const twice = `\n\n<pasted_content id="0234">\n${esc(once)}\n</pasted_content id="0234">`;
        expect(userTextCount([user(twice)], once)).toBe(1);
        expect(userTextCount([user(twice)], sent)).toBe(1);
        expect(userTextCount([user(once)], "novelty")).toBe(0);
    });

    it("counts a message Claude Code wrapped whole as a paste (a send with a picture or a line break goes in so)", () => {
        const sent = "bash mode không đẹp lắm\n\nAttached images:\n- C:\\a\\image.png";
        const entries = [user(`<pasted_content id="45ce">\n${sent}\n</pasted_content id="45ce">`)];
        expect(userTextCount(entries, sent)).toBe(1);
        expect(userTextCount(entries, "bash mode không đẹp lắm")).toBe(0);
    });

    it("counts a wrapped message whose folded paste Claude Code escaped, so its Queued bubble goes", () => {
        const sent = 'test\n\n<pasted_content from="chat">\nline one\nline two\n</pasted_content>';
        const escaped = sent
            .replace("<pasted_content", "<\\pasted_content")
            .replace("</pasted_content", "<\\/pasted_content");
        const entries = [user(`<pasted_content id="f994">\n${escaped}\n</pasted_content id="f994">`)];
        expect(userTextCount(entries, sent)).toBe(1);
    });

    it("counts a message whose hidden characters Claude Code took out, so its bubble goes (2026-12-21)", () => {
        // a paste copied from a web page held zero-width characters; an interactive Claude Code drops them (and a soft
        // hyphen, a BOM, a word joiner) from the prompt it records, so the transcript's copy never matched the bubble
        const sent =
            'cho tôi 2 comment\n\n<pasted_content from="chat">\nA\u200bB\u200dC\u00adD\uFEFFE\u2060F\n</pasted_content>';
        const recorded = 'cho tôi 2 comment\n\n<\\pasted_content from="chat">\nABCDEF\n<\\/pasted_content>';
        expect(userTextCount([user(recorded)], sent)).toBe(1);
        const p = pendingMessage("p1", sent, [], 0, false);
        expect(landedIds([p], [user(recorded)])).toEqual(["p1"]);
        // letters are still compared: a different word is another message
        expect(userTextCount([user(recorded.replace("ABCDEF", "ABCDEX"))], sent)).toBe(0);
    });

    it("counts a message that carries initiative result lines as the person's own text (result line)", () => {
        const lines = ["initiative: added note to Auth (effort:ab12) › 2", "initiative: dismissed chunk for Auth"];
        const sent = withResultLines(lines, "now the tests");
        // the transcript holds the lines and the text, as sent; the pending twin holds only what the person wrote
        expect(userTextCount([user(sent)], "now the tests")).toBe(1);
        // Claude Code wraps a multi-line message whole as a paste: the lines are inside the wrapper
        const wrapped = `<pasted_content id="45ce">\n${sent}\n</pasted_content id="45ce">`;
        expect(userTextCount([user(wrapped)], "now the tests")).toBe(1);
        // a different text still does not match
        expect(userTextCount([user(sent)], "another text")).toBe(0);
    });

    it("leaves a message that only mentions `initiative:` mid-text as it was (result line)", () => {
        const text = "see below\ninitiative: added the thing myself";
        expect(userTextCount([user(text)], text)).toBe(1);
    });
});

describe("btwQuestion and pendingKind", () => {
    it("reads the question of a /btw, and nothing else", () => {
        expect(btwQuestion("/btw which file?")).toBe("which file?");
        expect(btwQuestion("  /btw  two\nlines \n")).toBe("two\nlines");
        expect(btwQuestion("/btw")).toBeNull();
        expect(btwQuestion("/btw   ")).toBeNull();
        expect(btwQuestion("/btwx q")).toBeNull();
        expect(btwQuestion("btw q")).toBeNull();
    });

    // a /btw is asked of wavesrv's side chat and answered in the rail's Ask tab: Chat holds nothing for it
    it("has no kind for a side question, and panel for a bare panel command; nothing for the rest", () => {
        expect(pendingKind("/btw which file?")).toBeUndefined();
        expect(pendingKind("/btw")).toBeUndefined();
        expect(pendingKind("/config")).toBe("panel");
        expect(pendingKind("/usage\n")).toBe("panel");
        expect(pendingKind("/model opus")).toBeUndefined();
        expect(pendingKind("/compact")).toBeUndefined();
        expect(pendingKind("hello")).toBeUndefined();
    });

    it("is bash for a bash-mode `! cmd`, and nothing for a bare ! or a message ending in one", () => {
        expect(pendingKind("!git status")).toBe("bash");
        expect(pendingKind("! ls -la")).toBe("bash");
        expect(pendingKind("!")).toBeUndefined();
        expect(pendingKind("great!")).toBeUndefined();
    });
});

describe("pendingStill", () => {
    const p = (over: Partial<PendingMessage> = {}): PendingMessage => ({
        id: "a",
        text: "hello",
        sentAt: 1000,
        seen: 1,
        ...over,
    });
    it("keeps a pending whose text the entries hold `seen` times", () => {
        expect(pendingStill([p()], [user("hello")], 2000)).toHaveLength(1);
    });
    it("drops it once the entries hold the text one more time", () => {
        expect(pendingStill([p()], [user("hello"), user("hello")], 2000)).toEqual([]);
    });
    it("drops a message older than PENDING_QUEUED_MAX_MS", () => {
        expect(pendingStill([p()], [user("hello")], 1000 + PENDING_QUEUED_MAX_MS - 1)).toHaveLength(1);
        expect(pendingStill([p()], [user("hello")], 1000 + PENDING_QUEUED_MAX_MS)).toEqual([]);
    });
    it("drops one the agent has sat idle on for PENDING_UNSEEN_MS since it was sent", () => {
        // idle from 3000; sent at 1000 (queued before the turn ended)
        expect(pendingStill([p()], [user("hello")], 3000 + PENDING_UNSEEN_MS - 1, 3000)).toHaveLength(1);
        expect(pendingStill([p()], [user("hello")], 3000 + PENDING_UNSEEN_MS, 3000)).toEqual([]);
    });
    it("counts the idle wait from the send when it was sent to an idle agent", () => {
        // idle since 500, sent at 1000
        expect(pendingStill([p()], [user("hello")], 1000 + PENDING_UNSEEN_MS - 1, 500)).toHaveLength(1);
        expect(pendingStill([p()], [user("hello")], 1000 + PENDING_UNSEEN_MS, 500)).toEqual([]);
    });
    it("keeps a queued message past two minutes while the agent works: a long tool call holds the queue that long", () => {
        // queued 02:30:56, taken 02:34:17, while a 400 s typecheck ran
        expect(pendingStill([p()], [user("hello")], 1000 + 201_000, null)).toHaveLength(1);
        expect(pendingStill([p()], [user("hello")], 1000 + PENDING_MAX_MS, null)).toHaveLength(1);
    });
    it("keeps an open panel or a running command while the agent sits idle, up to PENDING_MAX_MS", () => {
        for (const kind of ["panel", "bash"] as const) {
            const q = p({ kind, text: "/config", seen: 0 });
            expect(pendingStill([q], [], 3000 + PENDING_UNSEEN_MS + 1, 3000)).toHaveLength(1);
            expect(pendingStill([q], [], 1000 + PENDING_MAX_MS, 3000)).toEqual([]);
        }
    });

    // hidden by the idle rule but kept, a bubble came back at the agent's next turn (2026-12-23)
    it("names the messages the idle rule ends, which the store forgets", () => {
        const at = 3000 + PENDING_UNSEEN_MS;
        expect(idledOutIds([p()], at - 1, 3000)).toEqual([]);
        expect(idledOutIds([p()], at, 3000)).toEqual(["a"]);
        // while it works nothing is idled out, however old; nor is one still on its way, a panel or a running command
        expect(idledOutIds([p()], at + 60_000, null)).toEqual([]);
        const waits = [p({ waking: true }), p({ sending: true }), p({ kind: "panel" }), p({ kind: "bash" })];
        expect(idledOutIds(waits, at, 3000)).toEqual([]);
        expect(idledOutIds(waits, at, 3000, () => true)).toEqual([]);
    });
    it("ends one whose text Claude Code's box holds after PENDING_IDLE_MS: it never went in", () => {
        // cleared with Esc in the terminal, or typed in and never submitted
        const at = 3000 + PENDING_IDLE_MS;
        const boxed = (q: PendingMessage) => q.id === "a";
        const two = [p(), p({ id: "b", text: "two", seen: 0 })];
        expect(idledOutIds(two, at - 1, 3000, boxed)).toEqual([]);
        expect(idledOutIds(two, at, 3000, boxed)).toEqual(["a"]);
    });

    it("matches each pending against its own text", () => {
        const out = pendingStill(
            [p({ id: "a" }), p({ id: "b", text: "two", seen: 0 })],
            [user("hello"), user("two")],
            2000
        );
        expect(out.map((x) => x.id)).toEqual(["a"]);
    });
});

// Whether a message is queued is decided when it is sent. Read from the agent's state as it drew, a message sent to an
// idle agent flashed a caption, then Queued with Send now as the turn it started set the agent working, then went as the
// transcript took it.
// A message sent to a sleeping agent reaches it only once the wake has relaunched it, seconds later. Its bubble shows from
// the press with Waking… under it; the agent reads idle the whole time, which must not drop the bubble.
describe("a message a wake carries", () => {
    const entries: AgentEntry[] = [];
    it("reads Waking… under its bubble, never Queued", () => {
        const p = pendingMessage("w1", "pick up where we left off", entries, 1_000, false, true);
        expect(p.waking).toBe(true);
        expect(pendingLine([p])).toBe(WAKING_LINE);
        expect(wakingBubbleUp([p])).toBe(true);
        expect(queuedBubbleUp([p])).toBe(false);
    });
    it("lets the harness's starting line stand in for Waking…", () => {
        const p = pendingMessage("w2", "go", entries, 1_000, false, true);
        expect(pendingLine([p], "Starting Claude Code…")).toBe("Starting Claude Code…");
    });
    it("stays while the agent sits idle asleep, however long the wake takes", () => {
        const p = pendingMessage("w3", "go on", entries, 1_000, false, true);
        expect(pendingStill([p], entries, 1_000 + 20_000, 0)).toHaveLength(1);
    });
    it("once delivered loses the mark and waits on the idle agent from the delivery", () => {
        const p = delivered(pendingMessage("w4", "go on", entries, 1_000, false, true), 21_000);
        expect(p.waking).toBeUndefined();
        expect(p.sentAt).toBe(21_000);
        expect(pendingLine([p])).toBeNull();
        expect(pendingStill([p], entries, 21_000 + PENDING_UNSEEN_MS - 1, 0)).toHaveLength(1);
        expect(pendingStill([p], entries, 21_000 + PENDING_UNSEEN_MS, 0)).toEqual([]);
    });
    it("goes once the transcript holds it", () => {
        const p = pendingMessage("w5", "go on", entries, 1_000, false, true);
        expect(pendingStill([p], [user("go on")], 2_000, 0)).toEqual([]);
    });
});

// 2026-12-25, agent dbb4e3cc: the UserPromptSubmit hook hung and Claude Code killed it. Claude Code writes a prompt only
// once its hooks are done, so "sau đó đổi được ko" (13:13:33) reached the transcript at 13:13:58, and the hook's working
// reached arcterm no sooner: for 25 s the agent read idle with the message nowhere, and its bubble went after five. "which
// one", sent at 13:13:50 into that same turn, went the same way and was drawn again at 13:15:06.
describe("a message whose hook hangs", () => {
    const T = (hms: string) => Date.parse(`2026-12-25T${hms}Z`);
    const L = (o: unknown) => JSON.stringify(o);
    const ended = L({ type: "system", subtype: "turn_duration", timestamp: "2026-12-25T06:12:19.215Z" });
    const enqueued = L({ type: "queue-operation", operation: "enqueue", timestamp: "2026-12-25T06:13:50.619Z" });
    const prompt = L({
        type: "user",
        timestamp: "2026-12-25T06:13:33.932Z",
        message: { content: "sau đó đổi được ko" },
    });
    const reply = L({
        type: "assistant",
        timestamp: "2026-12-25T06:14:22.601Z",
        message: { content: [{ type: "text" }] },
    });
    const ended2 = L({ type: "system", subtype: "turn_duration", timestamp: "2026-12-25T06:14:36.916Z" });
    const idleSince = T("06:12:20.000");
    const first = pendingMessage("h1", "sau đó đổi được ko", [], T("06:13:33.000"), false);
    const second = pendingMessage("h2", "which one", [], T("06:13:50.500"), false);
    const still = (p: PendingMessage, at: string, lines: string[]) =>
        pendingStill([p], [], T(at), pendingIdleSince(idleSince, lines, undefined)).length === 1;

    it("keeps its bubble until the transcript takes it, 25 s on", () => {
        expect(still(first, "06:13:39.000", [ended])).toBe(true);
        expect(still(first, "06:13:57.900", [ended, enqueued])).toBe(true);
    });
    it("keeps the one sent into that turn for as long as the transcript shows the turn under way", () => {
        expect(still(second, "06:13:57.900", [ended, enqueued])).toBe(true);
        expect(pendingIdleSince(idleSince, [ended, enqueued, prompt], undefined)).toBeNull();
        expect(still(second, "06:16:00.000", [ended, enqueued, prompt])).toBe(true);
    });
    it("counts the wait from the transcript's last record once the turn ended, as its own hook hangs too", () => {
        const lines = [ended, enqueued, prompt, reply, ended2];
        expect(pendingIdleSince(idleSince, lines, undefined)).toBe(T("06:14:36.916"));
        expect(still(second, "06:15:06.400", lines)).toBe(true);
        expect(still(second, "06:15:37.000", lines)).toBe(false);
    });
    it("reads the agent's own idle where the transcript is older, is not read, or ends on a stopped turn", () => {
        expect(pendingIdleSince(idleSince, [ended], undefined)).toBe(idleSince);
        expect(pendingIdleSince(idleSince, undefined, undefined)).toBe(idleSince);
        const stopped = L({
            type: "user",
            timestamp: "2026-12-25T06:11:00.000Z",
            message: { content: [{ type: "text", text: "[Request interrupted by user]" }] },
        });
        expect(pendingIdleSince(idleSince, [prompt, stopped], undefined)).toBe(idleSince);
    });
    it("takes no turn from the history a fork copied, and none while the agent works", () => {
        expect(pendingIdleSince(idleSince, [prompt], T("07:00:00.000"))).toBe(T("06:13:33.932"));
        expect(pendingIdleSince(null, [ended], undefined)).toBeNull();
    });
});

describe("a message still on its way to an awake agent (sending)", () => {
    const entries: AgentEntry[] = [];
    it("is marked only when sent awake: a waking one is the wake's", () => {
        expect(pendingMessage("s1", "go on", entries, 1_000, false, false, [], true).sending).toBe(true);
        expect(pendingMessage("s2", "go on", entries, 1_000, false, true, [], true).sending).toBeUndefined();
        expect(pendingMessage("s3", "go on", entries, 1_000, false).sending).toBeUndefined();
    });
    it("stays while the idle agent's box has not shown it yet, past PENDING_UNSEEN_MS", () => {
        const p = pendingMessage("s4", "go on", entries, 1_000, false, false, [], true);
        expect(pendingStill([p], entries, 1_000 + PENDING_UNSEEN_MS + 3_000, 0)).toHaveLength(1);
        // and draws as a message sent to an idle agent: no line under it
        expect(pendingLine([p])).toBeNull();
    });
    it("once delivered waits on the idle agent from the Enter", () => {
        const p = delivered(pendingMessage("s5", "go on", entries, 1_000, false, false, [], true), 7_000);
        expect(p.sending).toBeUndefined();
        expect(p.sentAt).toBe(7_000);
        expect(pendingStill([p], entries, 7_000 + PENDING_UNSEEN_MS - 1, 0)).toHaveLength(1);
        expect(pendingStill([p], entries, 7_000 + PENDING_UNSEEN_MS, 0)).toEqual([]);
    });
    it("goes once the transcript holds it, delivered or not", () => {
        const p = pendingMessage("s6", "go on", entries, 1_000, false, false, [], true);
        expect(pendingStill([p], [user("go on")], 2_000, 0)).toEqual([]);
    });
});

describe("pendingMessage and the line under it", () => {
    const entries: AgentEntry[] = [];
    it("gives a message sent to an idle agent no line while the turn it started runs", () => {
        const p = pendingMessage("p1", "fix the chip", entries, 1_000, false);
        expect(p.queued).toBe(false);
        expect(pendingLine([p])).toBeNull();
        expect(queuedBubbleUp([p])).toBe(false);
    });
    it("has a line with no words under one message sent while the agent works: its dimmed bubble says it waits, and Send now can push it", () => {
        const p = pendingMessage("p2", "and the tray", entries, 1_000, true);
        expect(pendingLine([p])).toBe("");
        expect(queuedBubbleUp([p])).toBe(true);
    });
    it("counts the queued messages in one line", () => {
        const ps = [
            pendingMessage("p5", "one", entries, 1_000, true),
            pendingMessage("p6", "two", entries, 1_100, true),
            pendingMessage("p7", "three", entries, 1_200, false),
        ];
        expect(pendingLine(ps)).toBe("2 queued");
    });
    it("lets the harness's starting line stand in for either", () => {
        expect(pendingLine([pendingMessage("p3", "go", entries, 1_000, true)], "Starting Claude Code…")).toBe(
            "Starting Claude Code…"
        );
        expect(pendingLine([pendingMessage("p8", "go", entries, 1_000, false)], "Starting Claude Code…")).toBe(
            "Starting Claude Code…"
        );
    });
    it("has no line for commands alone, nor for nothing pending", () => {
        expect(
            pendingLine([pendingMessage("p9", "/config", entries, 1_000, true)], "Starting Claude Code…")
        ).toBeNull();
        expect(pendingLine([])).toBeNull();
    });
    it("counts no command card as a queued bubble", () => {
        const p = pendingMessage("p4", "/config", entries, 1_000, true);
        expect(p.kind).toBe("panel");
        expect(queuedBubbleUp([p])).toBe(false);
    });
    it("gives a /btw no kind: it is asked of the side chat and leaves no pending message", () => {
        expect(pendingMessage("p10", "/btw why", entries, 1_000, true).kind).toBeUndefined();
    });
    it("records how often the transcript already held the text, and when it was sent", () => {
        const held: AgentEntry[] = [{ kind: "user", text: "again" } as AgentEntry];
        const p = pendingMessage("p5", "again", held, 42, false);
        expect(p.seen).toBe(1);
        expect(p.sentAt).toBe(42);
    });
});

describe("pushSent", () => {
    it("appends, skips a repeat of the newest, and keeps the last 20", () => {
        expect(pushSent(["a"], "b")).toEqual(["a", "b"]);
        expect(pushSent(["a", "b"], "b")).toEqual(["a", "b"]);
        expect(pushSent(["a", "b"], "a")).toEqual(["a", "b", "a"]);
        let h: string[] = [];
        for (let i = 0; i < 25; i++) {
            h = pushSent(h, `m${i}`);
        }
        expect(h).toHaveLength(20);
        expect(h[0]).toBe("m5");
        expect(h[19]).toBe("m24");
    });
});

describe("recall", () => {
    const h = ["one", "two", "three"];
    it("goes up from nothing to the newest, then back through the older ones", () => {
        const a = recall(h, null, "up");
        expect(a).toEqual({ at: 2, text: "three" });
        const b = recall(h, a.at, "up");
        expect(b).toEqual({ at: 1, text: "two" });
        expect(recall(h, 0, "up")).toEqual({ at: 0, text: "one" });
    });
    it("goes down and from the newest to empty", () => {
        expect(recall(h, 0, "down")).toEqual({ at: 1, text: "two" });
        expect(recall(h, 2, "down")).toEqual({ at: null, text: "" });
        expect(recall(h, null, "down")).toEqual({ at: null, text: "" });
    });
    it("with no history stays empty", () => {
        expect(recall([], null, "up")).toEqual({ at: null, text: "" });
    });
});

describe("isSendNowKey", () => {
    const k = (over: Partial<Parameters<typeof isSendNowKey>[0]> = {}) => ({
        key: "Enter",
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        altKey: false,
        ...over,
    });
    it("is Ctrl+Enter, and Cmd+Enter on a Mac", () => {
        expect(isSendNowKey(k({ ctrlKey: true }), false)).toBe(true);
        expect(isSendNowKey(k({ metaKey: true }), true)).toBe(true);
        expect(isSendNowKey(k({ metaKey: true }), false)).toBe(false);
        expect(isSendNowKey(k({ ctrlKey: true }), true)).toBe(false);
    });
    it("is not a plain Enter, nor one with Shift or Alt held too", () => {
        expect(isSendNowKey(k(), false)).toBe(false);
        expect(isSendNowKey(k({ ctrlKey: true, shiftKey: true }), false)).toBe(false);
        expect(isSendNowKey(k({ ctrlKey: true, altKey: true }), false)).toBe(false);
        expect(isSendNowKey(k({ key: "s", ctrlKey: true }), false)).toBe(false);
    });
});

describe("sendHold", () => {
    it("names why a send waits", () => {
        expect(sendHold(true, false)).toBe("Answer the permission prompt first");
        expect(sendHold(false, true)).toBe("Answer Claude's question first");
        expect(sendHold(true, true)).toBe("Answer the permission prompt first");
        expect(sendHold(false, false)).toBeNull();
    });

    // 2026-12-11: a message typed while Claude Code's "Held peer message" select was up went into the select, never
    // into Claude Code's queue, and its bubble read Queued until the turn ended
    it("waits behind a dialog on Claude Code's screen that no hook reports", () => {
        expect(sendHold(false, false, true)).toBe("Answer the dialog first");
        expect(sendHold(true, false, true)).toBe("Answer the permission prompt first");
        expect(sendHold(false, true, true)).toBe("Answer Claude's question first");
    });
});

describe("permissionHolds", () => {
    const ask = { toolname: "AskUserQuestion" };
    const bash = { toolname: "Bash" };

    it("leaves the question dialog's own request to the ask while the ask is live", () => {
        expect(permissionHolds([ask], true)).toBe(false);
        expect(permissionHolds([], true)).toBe(false);
    });

    it("holds for a question request the ask has not arrived for yet", () => {
        expect(permissionHolds([ask], false)).toBe(true);
    });

    it("holds for any other permission prompt", () => {
        expect(permissionHolds([bash], false)).toBe(true);
        expect(permissionHolds([bash], true)).toBe(true);
        expect(permissionHolds([ask, bash], true)).toBe(true);
    });
});

describe("holdLine", () => {
    it("says what to answer and that Send queues, then that the queued message waits", () => {
        const hold = sendHold(false, true);
        expect(holdLine(hold, false)).toBe("Answer Claude's question first · Send queues your message");
        expect(holdLine(hold, true)).toBe("Queued · sends once you answer");
    });

    it("draws nothing when no prompt holds the send", () => {
        expect(holdLine(null, false)).toBeNull();
        expect(holdLine(null, true)).toBeNull();
    });
});

describe("wakeHoldLine", () => {
    it("says a queued message goes once the agent is awake, and nothing before Send is pressed", () => {
        expect(wakeHoldLine("Atlas", true)).toBe("Queued · sends once Atlas is awake");
        expect(wakeHoldLine("Atlas", false)).toBeNull();
    });
});

describe("releasesHeld", () => {
    it("sends a queued message once the prompt is answered and the box can send", () => {
        expect(releasesHeld(true, null, true)).toBe(true);
    });

    it("keeps it while the prompt is up or the box cannot send, and has nothing to send unqueued", () => {
        expect(releasesHeld(true, "Answer the permission prompt first", false)).toBe(false);
        expect(releasesHeld(true, null, false)).toBe(false);
        expect(releasesHeld(false, null, true)).toBe(false);
    });
});

describe("repeatsSend", () => {
    const last = { text: "trong ngân sách nhưng max 64k nhé", at: 10_000 };

    it("is the same text to the same agent again within REPEAT_SEND_MS (the 2026-11-14 double send came 2.4 s after)", () => {
        expect(repeatsSend(last, last.text, 12_360)).toBe(true);
        expect(repeatsSend(last, last.text, 10_000 + REPEAT_SEND_MS - 1)).toBe(true);
    });

    it("lets a different text, a later one, or a first send go", () => {
        expect(repeatsSend(last, "khác", 11_000)).toBe(false);
        expect(repeatsSend(last, last.text, 10_000 + REPEAT_SEND_MS)).toBe(false);
        expect(repeatsSend(undefined, last.text, 11_000)).toBe(false);
    });

    it("compares the text as sent, so spaces around it do not make it a new one", () => {
        expect(repeatsSend(last, `  ${last.text}\n`, 11_000)).toBe(true);
    });

    it("never takes a clock that went back for a repeat", () => {
        expect(repeatsSend(last, last.text, 9_000)).toBe(false);
    });
});

describe("pendsAsBubble", () => {
    it("is true for a message, false for a /command (the projection draws it as a command entry, never your bubble)", () => {
        expect(pendsAsBubble("hello")).toBe(true);
        expect(pendsAsBubble("use src/app and/or lib")).toBe(true);
        expect(pendsAsBubble("/compact")).toBe(false);
        expect(pendsAsBubble("  /model opus\n")).toBe(false);
    });

    it("is true for a bare panel command, which the chat shows until its row lands", () => {
        expect(pendsAsBubble("/config")).toBe(true);
    });

    // a /btw goes to the side chat, where its answer is drawn: nothing of it stands in Chat
    it("is false for a /btw, with its question or without", () => {
        expect(pendsAsBubble("/btw which file?")).toBe(false);
        expect(pendsAsBubble("/btw")).toBe(false);
    });

    // Claude Code writes a `! cmd`'s row only once it finishes (or goes to the background at 120 s)
    it("is true for a `! cmd`, which shows nothing in the transcript while it runs; false for a bare !", () => {
        expect(pendsAsBubble("! ls")).toBe(true);
        expect(pendsAsBubble("!git status")).toBe(true);
        expect(pendsAsBubble("!")).toBe(false);
        expect(pendsAsBubble("!  ")).toBe(false);
        expect(pendsAsBubble("great!")).toBe(true);
    });
});

describe("pastesBody", () => {
    it("pastes a message with a line break, or one longer than a typed line", () => {
        expect(pastesBody(["one", "two"].join("\n"))).toBe(true);
        expect(pastesBody("x".repeat(PASTE_OVER + 1))).toBe(true);
        expect(pastesBody("x".repeat(PASTE_OVER))).toBe(false);
        expect(pastesBody("hello")).toBe(false);
    });
});

// Claude Code reads "\r" as Enter only when it arrives as its own chunk: "text\r" in one write is one text token, its "\r"
// a line break in the box, and the message sat unsent (seen with a 165-character line from Chat)
describe("submitSteps", () => {
    it("types a short line, then presses Enter on its own once the box shows it", () => {
        expect(submitSteps("máy windows đang chạy PREREG")).toEqual([
            { kind: "type", text: "máy windows đang chạy PREREG" },
            { kind: "wait", ms: 80, echo: "máy windows đang chạy PREREG" },
            { kind: "enter" },
        ]);
    });

    it("pastes a message with a line break or a long one, then Enter on its own", () => {
        const long = "x".repeat(PASTE_OVER + 1);
        expect(submitSteps("one\ntwo")[0]).toEqual({ kind: "paste", text: "one\ntwo" });
        expect(submitSteps(long)).toEqual([
            { kind: "paste", text: long },
            { kind: "wait", ms: submitDelayMs(long.length), echo: long },
            { kind: "enter" },
        ]);
    });

    it("never sends Enter in the same write as text", () => {
        for (const text of ["/clear", "continue", "! ls", "a\nb", "x".repeat(5000)]) {
            for (const step of submitSteps(text)) {
                if (step.kind === "type" || step.kind === "paste") {
                    expect(step.text.includes("\r")).toBe(false);
                }
            }
        }
    });

    it("presses Enter alone for an empty line", () => {
        expect(submitSteps("")).toEqual([{ kind: "enter" }]);
    });

    // A message that ends on `@word` left Claude Code's @ suggestions open, so the Enter took the suggestion (writing
    // `@path ` back) and the message sat in its box until the next send joined it (2026-11-16)
    it("types a space after a message that ends on an @ mention, so the Enter submits it", () => {
        const path = "@results/study/audit_prefill.json";
        expect(submitSteps(path)).toEqual([
            { kind: "type", text: `${path} ` },
            { kind: "wait", ms: 80, echo: `${path} ` },
            { kind: "enter" },
        ]);
        expect(submitSteps(`read this ${path}`)[0]).toEqual({ kind: "type", text: `read this ${path} ` });
        expect(submitSteps(`a\n${path}`)[0]).toEqual({ kind: "paste", text: `a\n${path} ` });
    });

    // Claude Code reads `\` then Enter as a line break, so a message ending on `\` sat in its box on two lines
    // (2026-12-09)
    it("types a space after a trailing backslash so the Enter submits", () => {
        expect(submitSteps("bả build rồi\\")).toEqual([
            { kind: "type", text: "bả build rồi\\ " },
            { kind: "wait", ms: 80, echo: "bả build rồi\\ " },
            { kind: "enter" },
        ]);
        expect(submitSteps("a\nb\\")[0]).toEqual({ kind: "paste", text: "a\nb\\ " });
        expect(submitSteps("C:\\tmp\\x")[0]).toEqual({ kind: "type", text: "C:\\tmp\\x" });
    });

    // typed, a tab is the Tab key to a TUI, not a character of the message
    it("types a tab as four spaces, and leaves the tabs of a paste alone", () => {
        expect(submitSteps("CORE\tA* của AAMAS")).toEqual([
            { kind: "type", text: "CORE    A* của AAMAS" },
            { kind: "wait", ms: 80, echo: "CORE    A* của AAMAS" },
            { kind: "enter" },
        ]);
        expect(submitSteps("a\tb\nc")[0]).toEqual({ kind: "paste", text: "a\tb\nc" });
        // never past PASTE_OVER as a typed line: the spaces can take it there
        const wide = "x\t".repeat(PASTE_OVER / 2);
        expect(submitSteps(wide)[0].kind).toBe("paste");
    });

    it("adds nothing when the @ mention is not the last word", () => {
        const text = "@src/app.ts read it";
        expect(submitSteps(text)[0]).toEqual({ kind: "type", text });
        expect(submitSteps("mail me at a@b.co")[0]).toEqual({ kind: "type", text: "mail me at a@b.co" });
    });
});

describe("submitDelayMs", () => {
    it("waits at least the keystroke gap, more for a long paste, never past the cap", () => {
        expect(submitDelayMs(5)).toBe(80);
        expect(submitDelayMs(20_000)).toBeGreaterThan(submitDelayMs(2_000));
        expect(submitDelayMs(10_000_000)).toBe(600);
    });
});

describe("echoStep", () => {
    it("presses Enter at once when the box shows the text or cannot be read", () => {
        expect(echoStep("shown", 0)).toBe("enter");
        expect(echoStep("unknown", 0)).toBe("enter");
    });
    it("waits on a box holding something else, then presses Enter anyway, as before", () => {
        expect(echoStep("other", ECHO_WAIT_MAX_MS - 1)).toBe("wait");
        expect(echoStep("other", ECHO_WAIT_MAX_MS)).toBe("enter");
    });
    it("gives up without Enter on a box that stays empty: the text never reached Claude Code", () => {
        expect(echoStep("absent", ECHO_WAIT_MAX_MS)).toBe("wait");
        expect(echoStep("absent", ECHO_ABSENT_MAX_MS - 1)).toBe("wait");
        expect(echoStep("absent", ECHO_ABSENT_MAX_MS)).toBe("fail");
        expect(ECHO_ABSENT_MAX_MS).toBeGreaterThan(ECHO_WAIT_MAX_MS);
    });
});

describe("sendFailure", () => {
    it("puts the text back when nothing of it is in Claude Code's box", () => {
        expect(sendFailure(new SubmitError("type", "shell input buffer full"))).toMatchObject({
            restore: true,
            reason: "shell input buffer full",
        });
        expect(sendFailure(new SubmitError("echo", "the box stayed empty")).restore).toBe(true);
    });
    it("leaves the text where it is when only the Enter failed: it waits in Claude Code's box", () => {
        const f = sendFailure(new SubmitError("enter", "timeout"));
        expect(f.restore).toBe(false);
        expect(f.message).toMatch(/press Enter in the terminal/);
    });
    it("reads any other error as a failed typing", () => {
        expect(sendFailure(new Error("no controller found for block b1"))).toMatchObject({
            stage: "type",
            restore: true,
            reason: "no controller found for block b1",
        });
        expect(sendFailure("boom").reason).toBe("boom");
    });
});

describe("processGone", () => {
    it("reads a terminal with no process as an agent to start again", () => {
        expect(processGone(sendFailure(new Error("no controller found for block 6022bf5d")))).toBe(true);
        expect(processGone(sendFailure(new SubmitError("type", "no shell input chan")))).toBe(true);
    });
    it("reads an Enter with no controller as one too: the paste before it was refused without an error", () => {
        const f = sendFailure(new SubmitError("enter", "no controller found for block 6b03660c-2ea3"));
        expect(processGone(f)).toBe(true);
    });
    it("reads an exited agent's two send stages alike: a typed line fails at type, a paste at its Enter", () => {
        // a kept-exited block keeps its controller with no input chan: a one-line message of 200 characters or fewer is
        // typed (stage type), a longer or multi-line one goes in as a paste that reports no error and then fails at enter
        expect(processGone(sendFailure(new SubmitError("type", "no shell input chan")))).toBe(true);
        expect(processGone(sendFailure(new SubmitError("enter", "no shell input chan")))).toBe(true);
    });
    it("leaves every other failure to its toast", () => {
        expect(processGone(sendFailure(new SubmitError("type", "shell input buffer full")))).toBe(false);
        expect(processGone(sendFailure(new SubmitError("enter", "shell input buffer full")))).toBe(false);
        expect(processGone(sendFailure(new SubmitError("enter", "timeout")))).toBe(false);
        expect(processGone(sendFailure(new SubmitError("echo", "the box stayed empty")))).toBe(false);
        expect(processGone(sendFailure(new SubmitError("echo", "no shell input chan")))).toBe(false);
    });
});

describe("wakeFailure", () => {
    it("puts the text back whichever stage found the process gone: none of it is in any terminal", () => {
        const enter = sendFailure(new SubmitError("enter", "no shell input chan"));
        expect(enter.restore).toBe(false);
        const f = wakeFailure(enter, 'agent "Lumen": it exited (code 3) before it came back');
        expect(f.restore).toBe(true);
        expect(f.message).toContain("could not be started again");
        expect(f.message).toContain('agent "Lumen": it exited (code 3) before it came back');
        expect(f.message).toContain("back in the chat box");
        expect(wakeFailure(sendFailure(new SubmitError("type", "no shell input chan")), "x").restore).toBe(true);
    });
    it("keeps the failure it was made from: the stage and reason the log line names", () => {
        const f = wakeFailure(sendFailure(new SubmitError("enter", "no shell input chan")), "timed out");
        expect(f).toMatchObject({ stage: "enter", reason: "no shell input chan" });
        expect(f.restart).toBeFalsy();
    });
    it("reads a wake refused as not asleep as an agent still starting: send again once it is up", () => {
        // a controller with no input chan yet whose process has not ended: AgentsWakeCommand answers "not asleep"
        const f = wakeFailure(
            sendFailure(new SubmitError("type", "no shell input chan")),
            'agent "Lumen" is not asleep'
        );
        expect(f.restore).toBe(true);
        expect(f.message).toContain("still starting");
        expect(f.message).toContain("send it again once it is up");
        expect(f.message).not.toContain("exited");
        expect(f.message).not.toContain("could not be started again");
        expect(f.message).not.toContain("not asleep");
        expect(f.restart).toBeFalsy();
    });
    it("shows nothing of the roster's refusal and offers Restart instead", () => {
        const f = wakeFailure(
            sendFailure(new SubmitError("type", "no shell input chan")),
            'tab "6904fb40-cf3e-4554-8484-e0d8d0f424d7" is not a live agent session; wsh agents list shows the live agents'
        );
        expect(f.restore).toBe(true);
        expect(f.restart).toBe(true);
        expect(f.message).toContain("restart it, then send it again");
        expect(f.message).not.toContain("not a live agent session");
        expect(f.message).not.toContain("6904fb40");
        expect(f.message).not.toContain("wsh");
    });
});

describe("exitedFailure", () => {
    it("puts the text back and points at Restart, whichever stage found the process gone", () => {
        const enter = sendFailure(new SubmitError("enter", "no shell input chan"));
        expect(enter.restore).toBe(false);
        for (const f of [enter, sendFailure(new SubmitError("type", "no shell input chan"))]) {
            const e = exitedFailure(f, "Claude Code");
            expect(e.restore).toBe(true);
            expect(e.message).toContain("Claude Code exited before it started a session");
            expect(e.message).toContain("nothing was sent");
            expect(e.message).toContain("restart it, then send it again");
            expect(e.message).toContain("back in the chat box");
            // the toast offers Restart itself: a compact composer has no Restart of its own
            expect(e.restart).toBe(true);
        }
    });
    it("names the harness as given, capitalised, and says the agent when it knows none", () => {
        const f = sendFailure(new SubmitError("type", "no shell input chan"));
        expect(exitedFailure(f, "Pi").message).toMatch(/^Pi exited before/);
        expect(exitedFailure(f, "the agent").message).toMatch(/^The agent exited before/);
    });
    it("tells the person nothing of wavesrv, the tab or the CLI", () => {
        const f = sendFailure(
            new SubmitError("enter", 'tab "6904fb40-cf3e-4554-8484-e0d8d0f424d7" is not a live agent session')
        );
        const e = exitedFailure(f, "Claude Code");
        expect(e.message).not.toContain("not a live agent session");
        expect(e.message).not.toContain("6904fb40");
        expect(e.message).not.toContain("wsh");
        expect(e.message).not.toContain("no shell input chan");
    });
    it("keeps the failure it was made from: the stage and reason the log line names", () => {
        const f = exitedFailure(sendFailure(new SubmitError("enter", "no shell input chan")), "Claude Code");
        expect(f).toMatchObject({ stage: "enter", reason: "no shell input chan" });
    });
});

describe("sendFailLogLine", () => {
    it("names the block, the stage, the length and the reason on one line", () => {
        const line = sendFailLogLine(
            "333e3a90-de29-46c6-9a5c-2eeeff4ad293",
            "thiếu chọn effort",
            sendFailure(new SubmitError("type", 'bad "x"\nmore'))
        );
        expect(line).toBe('[chat-send] fail block=333e3a90 stage=type len=17 err="bad \\"x\\" more"');
    });
});
