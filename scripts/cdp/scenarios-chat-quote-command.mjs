// A Reply's quote and a sent command in Chat (docs/superpowers/specs/2026-12-02-quote-pill-redesign-design.md), two scenarios:
//
//   chat-quote-block:  the box draws a Reply's passage as a block the box's whole width (chateditorquotepill.tsx): two lines
//     at most and "N lines" on a long one; the question typed under it sits on its own line with no empty line between (the
//     board's 4 px gap); and with more quotes than fit the box stops at ChatMaxH and scrolls.
//   chat-command-pill: a slash command or skill is one pill (commandbadge.tsx) wherever Chat draws it: in the box once a
//     space follows it, in your bubble with its args in sans, in the header of its output card, and in the pending copy of a
//     panel command. A built-in is the accent colour with the `/` icon; a skill (anything Claude Code does not define) is the
//     skill colour with a ✦.
//
// One fixture Claude agent over a real tab, a fixture roster row for it (the page's dev mock roster) and a fixture transcript,
// as scenarios-chat-code-box.mjs makes them; kit holds scenarios.mjs's helpers. The quote scenario puts the draft in the box
// the way Reply does (chatinsert.ts replaceChatBox, which is how Reply's text reaches it, so the quotes fold) instead of
// selecting text: chat-quote is the selection-to-Reply path. The command scenario writes the transcript's command records raw
// (scripts/cdp has no helper for them: Claude's `<command-name>` carries the `/`, what a command printed is a
// `<local-command-stdout>` record straight after it) and mocks wavesrv for the agent's block only where a step would otherwise
// reach it: the live `/` list, the text typed into the block, the disk list.

import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const WAIT_MS = 15000;
const SHORT_MS = 5000;
const MODE_KEY = "agent.chatmode";
const MOCK_KEY = "__chatCommandPillMock";
// the height the message box grows to (chatcomposer.tsx), read from there so the two stay one number
const CHAT_MAX_H =
    Number(/const ChatMaxH\s*=\s*(\d+)/.exec(readFileSync(new URL("../../frontend/app/view/agents/chatcomposer.tsx", import.meta.url), "utf8"))?.[1]) || 200;

// --- chat-quote-block's draft ---------------------------------------------------------------------------------------------

// a passage of 6 lines whose first line runs long enough to wrap in the box, so the block's two-line clamp has something to cut
const LONG = [
    "The oracle is the one real gate for every number we report: a wrong oracle passes a wrong fix and fails a right one, and no amount of later testing finds it, because every later test is scored against that same oracle, so the first job is to check it by hand on a sample before anyone trusts the rest of the table.",
    "Pick thirty cases at random.",
    "Rerun each one in a clean tree.",
    "Compare the verdicts with the oracle's.",
    "Write down every case where they differ.",
    "Only then read the table.",
];
const SHORT = ["Not yet: today only the tests check it."];
const MID = ["It reads the table back,", "line by line, and stops at the first row that differs.", "Nothing runs the cases again."];
const QUESTION = "is the oracle checked by hand?";
// what a Reply leaves in the box: each quote's lines start with `> `. The question stands under its block after one blank
// line, and the second quote right under the question
const quoted = (lines) => lines.map((l) => `> ${l}`).join("\n");
const DRAFT_TWO = `${quoted(LONG)}\n\n${QUESTION}\n${quoted(SHORT)}\n\n`;
// five quotes, four questions between them: more than the box holds at 200 px
const FIVE = [LONG, SHORT, MID, SHORT, LONG];
const FIVE_QUESTIONS = ["why is that?", "who checks it?", "how long would that take?", "and the table?"];
const DRAFT_FIVE = FIVE.map((q, i) => `${quoted(q)}\n\n${i < FIVE_QUESTIONS.length ? `${FIVE_QUESTIONS[i]}\n` : ""}`).join("");

// --- chat-command-pill's fixture ------------------------------------------------------------------------------------------

// a skill that is no built-in (commandIsSkill: not one of Claude Code's names), a built-in with args, a built-in that printed
const SKILL = "superpowers:brainstorming";
const SKILL_ARGS = "idea";
const BUILTIN = "compact";
const BUILTIN_ARGS = "keep the API notes";
const PRINTER = "cost";
const PRINTED = "Total cost:            $0.42\nTotal duration (API):  12s";
// what the mocked GetClaudeLiveCommandsCommand answers for the agent's block (the arc mod's list, pkg/claudecmds/live.go): the
// skill the box badges in step 1, compact, and the panel command step 5 sends
const LIVE_COMMANDS = [
    { name: "clear", description: "Start a new session with empty context", source: "builtin" },
    { name: "compact", description: "Free up context by summarizing the conversation so far", source: "builtin" },
    { name: "cost", description: "Show session cost, plan usage, and activity stats", source: "builtin" },
    { name: "theme", description: "Change the theme", source: "builtin" },
    { name: SKILL, description: "Explore intent and design before building", source: "plugin", plugin: "superpowers" },
];
// the records Claude Code writes for a command typed in its box: the name with its slash, the message, the args
const commandRecord = (name, args, o) =>
    AC.userText(`<command-message>${name}</command-message>\n<command-name>/${name}</command-name>\n<command-args>${args}</command-args>`, o);
const stdoutRecord = (text, o) => AC.userText(`<local-command-stdout>${text}</local-command-stdout>`, o);

// --- page expressions -----------------------------------------------------------------------------------------------------

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
const inputOf = (id) => `${layerOf(id)}?.querySelector("[data-chat-input]")`;
// the sent command in the conversation whose pill names `name`: the plain bubble (no output under it) or the card (output)
const sentOf = (id, name, card) =>
    `[...(${layerOf(id)}?.querySelectorAll("[data-chat-you][data-chat-command]") ?? [])].find((b) => b.querySelector("[data-command-badge]")?.lastElementChild?.textContent.trim() === ${JSON.stringify(name)} && (b.querySelector("[data-chat-shell-output]") != null) === ${card})`;
// what a pill looks like, to compare the box's with the sent one
const LOOK = `((b) => {
    if (!b) return null;
    const s = getComputedStyle(b);
    return { color: s.color, border: s.borderTopColor, bg: s.backgroundColor };
})`;

const KEYS = {
    backspace: { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 },
    enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 },
};

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    // --- input and reading ------------------------------------------------------------------------------------------------

    async function key(h, k) {
        for (const type of ["keyDown", "keyUp"]) await h.cdp("Input.dispatchKeyEvent", { type, ...k });
    }
    const boxText = (h, id) => AC.agentPage(h, `const I = await mod("app/view/agents/chatinsert.ts"); return I.chatBoxText(${JSON.stringify(id)});`);
    // the box's whole text becomes `text`, the folded quotes drawn: the path Reply's text takes into the box
    const putInBox = (h, id, text) =>
        AC.agentPage(h, `const I = await mod("app/view/agents/chatinsert.ts"); return I.replaceChatBox(${JSON.stringify(id)}, ${JSON.stringify(text)});`);
    // select all and delete, as a person empties the box
    async function clearBox(h, id) {
        await h.ev(`(${inputOf(id)})?.focus()`);
        const mac = await h.ev(`/Mac/i.test(navigator.platform)`);
        for (const type of ["keyDown", "keyUp"]) {
            await h.cdp("Input.dispatchKeyEvent", { type, key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: mac ? 4 : 2, commands: ["selectAll"] });
        }
        await key(h, KEYS.backspace);
        await polishNap(150);
    }
    async function typeIn(h, id, text) {
        await h.ev(`(${inputOf(id)})?.focus()`);
        await h.cdp("Input.insertText", { text });
        await polishNap(150);
    }
    // the box grows on a spring: a measure waits until its height has stopped
    async function settled(h, id) {
        let last = -1;
        let still = 0;
        for (let i = 0; i < 30 && still < 3; i++) {
            await polishNap(120);
            const now = await h.ev(`${inputOf(id)}?.clientHeight ?? -1`);
            still = now === last ? still + 1 : 0;
            last = now;
        }
        return last;
    }
    async function shot(h, name) {
        try {
            await h.shot(`cdp-shots/${name}.png`);
        } catch (e) {
            console.error(`${name}: the shot failed: ${e?.message ?? e}`);
        }
    }
    // the Agent surface on this agent, its Chat showing and its box mounted
    async function showChat(h, id) {
        await AC.focusAgent(h, id);
        await h.ev(`(() => { if (window.__arcChatMode?.get(${JSON.stringify(id)}) !== "chat") window.__arcChatMode?.set(${JSON.stringify(id)}, "chat"); return true; })()`);
        return polishWaitFor(h, `!!${inputOf(id)}`, WAIT_MS);
    }

    // --- the RPC mock (chat-command-pill) ---------------------------------------------------------------------------------

    // Stands in for wavesrv on what a step would otherwise ask or write for the agent's block only: the live `/` list, the text
    // typed into the block (recorded, never run: the fixture tab has no controller) and the disk list (empty, so what the box
    // knows never depends on the machine's own skills). Everything else goes on to whatever client was installed before.
    async function installMock(h, blockId) {
        const got = await AC.agentPage(
            h,
            `const api = (await mod("app/store/wshclientapi.ts")).RpcApi;
            if (!api || typeof api.setMockRpcClient !== "function") return "no-api";
            if (window.${MOCK_KEY}) return "already-installed";
            const block = ${JSON.stringify(blockId)};
            const live = ${JSON.stringify(LIVE_COMMANDS)};
            const prev = api.mockClient ?? null;
            const m = { api, prev, calls: [] };
            api.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    if (command === "controllerinput" && data?.blockid === block) {
                        m.calls.push({ command, input: atob(data.inputdata64 ?? "") });
                        return Promise.resolve(null);
                    }
                    if (command === "getclaudelivecommands" && data?.blockid === block) {
                        m.calls.push({ command });
                        return Promise.resolve(live);
                    }
                    if (command === "listclaudecommands") {
                        m.calls.push({ command });
                        return Promise.resolve([]);
                    }
                    return prev ? prev.mockWshRpcCall(client, command, data, opts) : client.wshRpcCall(command, data, opts);
                },
                mockWshRpcStream(client, command, data, opts) {
                    return prev ? prev.mockWshRpcStream(client, command, data, opts) : client.wshRpcStream(command, data, opts);
                },
            });
            window.${MOCK_KEY} = m;
            return "installed";`
        );
        if (got !== "installed") throw new Error(`the RPC mock: ${got}`);
    }
    const removeMock = (h) =>
        AC.agentPage(
            h,
            `const m = window.${MOCK_KEY};
            if (m) { m.api.setMockRpcClient(m.prev); delete window.${MOCK_KEY}; }
            return true;`
        );
    // what was typed into the block, in order, less the terminal's own focus reports once Terminal shows
    const typedInto = (h) =>
        h.ev(
            `(window.${MOCK_KEY}?.calls ?? []).filter((c) => c.command === "controllerinput" && c.input !== "" && !/^\\x1b\\[[IO]$/.test(c.input)).map((c) => c.input)`
        );

    // --- the fixture agent, shared by both scenarios ----------------------------------------------------------------------

    // The transcript is written, the grid reset (a clean Agent surface), the page reloaded, and one Claude agent made over a real
    // tab with a roster row pointing at the transcript. `records(o)` gives the transcript's lines, `o(sec)` the opts of one.
    async function arrangeFixture(h, { tag, label, records }) {
        const ctx = { dir: mkdtempSync(join(tmpdir(), `verify-${tag}-`)), prev: {} };
        let at = "reading the keys";
        try {
            ctx.prev[GRID_KEY] = await h.ev(`localStorage.getItem(${JSON.stringify(GRID_KEY)})`);
            ctx.prev[MODE_KEY] = await h.ev(`localStorage.getItem(${JSON.stringify(MODE_KEY)})`);
            at = "writing the transcript";
            const o = (sec) => ({ cwd: ctx.dir, ts: new Date(Date.now() - 600_000 + sec * 1000).toISOString() });
            ctx.transcript = AC.writeTranscript(ctx.dir, tag, records(o));
            at = "resetting the grid";
            await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
            await h.ev(`localStorage.removeItem(${JSON.stringify(MODE_KEY)})`);
            if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
            // no suggested replies over the box: nothing asks a model
            await h.ev(`(() => { window.__chatSuggestFake = () => []; return true; })()`);
            await h.goto("agent");
            at = "making the tab";
            ctx.tab = await makeTab(h, ctx, { label });
            at = "setting the roster";
            await AC.setRoster(h, [
                {
                    project: `verify-${tag}`,
                    task: "",
                    agent: "claude",
                    model: "opus",
                    state: "idle",
                    idleSince: Date.now() - 60_000,
                    id: ctx.tab.tabId,
                    name: label,
                    blockId: ctx.tab.blockId,
                    transcriptPath: ctx.transcript,
                },
            ]);
        } catch (e) {
            ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
        }
        return ctx;
    }

    async function teardownFixture(h, ctx, tag) {
        const step = async (what, fn) => {
            try {
                await fn();
            } catch (e) {
                console.error(`${tag} teardown: ${what} failed: ${e?.message ?? e}`);
            }
        };
        if (ctx.tab != null) await step("empty the box", () => clearBox(h, ctx.tab.tabId));
        await step("remove the RPC mock", () => removeMock(h));
        await step("remove the probe", () => h.ev(`(() => { delete window.__chatSuggestFake; return true; })()`));
        await step("restore the roster", () => AC.restoreRoster(h));
        await step("close the fixture tab", () => closeTabs(h, ctx));
        await step("restore the grid and the chat mode", () =>
            h.ev(`(() => {
                for (const [k, v] of Object.entries(${JSON.stringify(ctx.prev ?? {})})) {
                    if (v == null) localStorage.removeItem(k);
                    else localStorage.setItem(k, v);
                }
                return true;
            })()`)
        );
        await step("reload onto the live roster", () => ahReload(h));
        if (ctx.dir) await step(`remove ${ctx.dir}`, () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
        await step("go home", () => h.goto("cockpit"));
    }

    // a step that throws is a failed step, not the end of the run: the ones after it read what they need themselves
    function stepRunner(steps) {
        const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
        const run = async (name, fn) => {
            try {
                await fn(name);
            } catch (e) {
                rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
            }
        };
        return { rec, run };
    }

    // --- chat-quote-block -------------------------------------------------------------------------------------------------

    const QUOTE_TAG = "chat-quote-block";
    // every block of the box with how it is drawn: its width and left edge against the editor's, the rows of its clamped text,
    // and its "N lines"
    const measureQuotes = (id) => `(() => {
        const root = ${inputOf(id)};
        if (!root) return null;
        const rootRect = root.getBoundingClientRect();
        return {
            rootWidth: root.clientWidth,
            pills: [...root.querySelectorAll("[data-chat-quote-pill]")].map((p) => {
                const r = p.getBoundingClientRect();
                const text = p.children[1];
                const lh = parseFloat(getComputedStyle(text).lineHeight);
                return {
                    width: Math.round(r.width * 10) / 10,
                    left: Math.round((r.left - rootRect.left) * 10) / 10,
                    lh,
                    rows: Math.round(text.getBoundingClientRect().height / lh),
                    count: p.children.length > 2 ? p.lastElementChild.textContent.trim() : null,
                };
            }),
        };
    })()`;
    // where the question stands against the block above and the block below it
    const measureQuestion = (id) => `(() => {
        const root = ${inputOf(id)};
        if (!root) return null;
        const pills = [...root.querySelectorAll("[data-chat-quote-pill]")];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node = null;
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (n.parentElement?.closest("[data-chat-quote-pill]") == null && n.data.trim() === ${JSON.stringify(QUESTION)}) {
                node = n;
                break;
            }
        }
        if (!node || pills.length < 2) return { found: !!node, pills: pills.length };
        const range = document.createRange();
        range.selectNodeContents(node);
        const q = range.getBoundingClientRect();
        const first = pills[0].getBoundingClientRect();
        const second = pills[1].getBoundingClientRect();
        const rootRect = root.getBoundingClientRect();
        return {
            found: true,
            pills: pills.length,
            gapAbove: Math.round((q.top - first.bottom) * 10) / 10,
            gapBelow: Math.round((second.top - q.bottom) * 10) / 10,
            lineStart: Math.round((q.left - rootRect.left) * 10) / 10,
            lineHeight: Math.round(q.height * 10) / 10,
        };
    })()`;

    const quoteBlock = {
        name: QUOTE_TAG,
        surface: "agent",
        async arrange(h) {
            return arrangeFixture(h, {
                tag: QUOTE_TAG,
                label: "chat quote block",
                records: (o) => [
                    AC.userText("is the oracle checked by hand?", o(0)),
                    AC.assistantText(`${LONG.join("\n\n")}\n\n${SHORT[0]}`, o(5)),
                ],
            });
        },

        async assert(h, ctx) {
            const steps = [];
            if (ctx.arrangeError != null) {
                steps.push({ step: "0. the fixture agent and its transcript", ok: false, detail: ctx.arrangeError });
                return steps;
            }
            const { rec, run } = stepRunner(steps);
            const A = ctx.tab.tabId;
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
            const up = await showChat(h, A);

            // 1. two Reply quotes with a question between them: each is a block as wide as the editor, two lines at most, and
            // the long one says how many lines it has
            await run("1. each quote is a block the editor's width, two lines at most", async (name) => {
                const took = up && (await putInBox(h, A, DRAFT_TWO));
                const drawn = await polishWaitFor(h, `${inputOf(A)}?.querySelectorAll("[data-chat-quote-pill]").length === 2`, SHORT_MS);
                const height = await settled(h, A);
                const m = await h.ev(measureQuotes(A));
                await shot(h, "chat-quote-block-1-two-quotes");
                const [long, short] = m?.pills ?? [];
                rec(
                    `${name}: two [data-chat-quote-pill], each as wide as the editor (clientWidth) and from its left edge, at most 2 rows of text; the ${LONG.length}-line one is 2 rows and says "${LONG.length} lines", the 1-line one says nothing`,
                    took === true &&
                        drawn &&
                        m?.pills.length === 2 &&
                        m.pills.every((p) => Math.abs(p.width - m.rootWidth) <= 2 && Math.abs(p.left) <= 2 && p.rows >= 1 && p.rows <= 2) &&
                        long.rows === 2 &&
                        long.count === `${LONG.length} lines` &&
                        short.rows === 1 &&
                        short.count === null,
                    { up, took, drawn, height, ...m }
                );
            });

            // 2. the question is on its own line between the blocks, close under the first: no empty line drawn under a block
            await run("2. the question sits on its own line under the block, with no blank line", async (name) => {
                const text = await boxText(h, A);
                const m = await h.ev(measureQuestion(A));
                rec(
                    `${name}: the box's text is \`> …\\n\\nquestion\\n> …\` and the question's text starts within 12px under the first block (a blank line would be more), at the left edge, with the second block below it`,
                    text === DRAFT_TWO &&
                        m?.found === true &&
                        m.pills === 2 &&
                        m.gapAbove >= -1 &&
                        m.gapAbove <= 12 &&
                        m.lineStart <= 8 &&
                        m.gapBelow >= -1,
                    { text: text?.slice(0, 40), ...m }
                );
            });

            // 3. more quotes than fit: the box stops at ChatMaxH and scrolls
            await run("3. more quotes than fit: the box stops at its maximum height and scrolls", async (name) => {
                const took = await putInBox(h, A, DRAFT_FIVE);
                const drawn = await polishWaitFor(h, `${inputOf(A)}?.querySelectorAll("[data-chat-quote-pill]").length === ${FIVE.length}`, SHORT_MS);
                const height = await settled(h, A);
                const got = await h.ev(`(() => {
                    const root = ${inputOf(A)};
                    const cs = getComputedStyle(root);
                    const widths = [...root.querySelectorAll("[data-chat-quote-pill]")].map((p) => p.getBoundingClientRect().width);
                    const client = root.clientHeight;
                    const scroll = root.scrollHeight;
                    root.scrollTop = root.scrollHeight;
                    const moved = root.scrollTop;
                    return { client, scroll, max: cs.maxHeight, overflowY: cs.overflowY, moved, widthOk: widths.every((w) => Math.abs(w - root.clientWidth) <= 2) };
                })()`);
                await polishNap(200);
                await shot(h, "chat-quote-block-3-scrolls");
                rec(
                    `${name}: five quotes with a question between each: ${FIVE.length} blocks, the editor ${CHAT_MAX_H}px tall (its maximum) with more inside it, scrolling (overflow-y auto, scrollTop moves), the blocks still its width`,
                    took === true &&
                        drawn &&
                        Math.abs(got.client - CHAT_MAX_H) <= 1 &&
                        got.max === `${CHAT_MAX_H}px` &&
                        got.scroll > got.client &&
                        ["auto", "scroll"].includes(got.overflowY) &&
                        got.moved > 0 &&
                        got.widthOk,
                    { took, drawn, height, ...got }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            await teardownFixture(h, ctx, QUOTE_TAG);
        },
    };

    // --- chat-command-pill ------------------------------------------------------------------------------------------------

    const COMMAND_TAG = "chat-command-pill";
    // what the pills of step 1 looked like in the box, for steps 2 and 3 to compare the sent ones with
    const seen = {};

    const commandPill = {
        name: COMMAND_TAG,
        surface: "agent",
        async arrange(h) {
            const ctx = await arrangeFixture(h, {
                tag: COMMAND_TAG,
                label: "chat command pill",
                records: (o) => [
                    commandRecord(SKILL, SKILL_ARGS, o(0)),
                    AC.assistantText("What is the idea?", o(3)),
                    commandRecord(BUILTIN, BUILTIN_ARGS, o(10)),
                    AC.assistantText("Compacted, the API notes kept.", o(13)),
                    commandRecord(PRINTER, "", o(20)),
                    stdoutRecord(PRINTED, o(21)),
                    AC.assistantText("That is the cost so far.", o(25)),
                ],
            });
            if (ctx.arrangeError == null) {
                try {
                    await installMock(h, ctx.tab.blockId);
                } catch (e) {
                    ctx.arrangeError = `the RPC mock: ${String(e?.message ?? e)}`;
                }
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            if (ctx.arrangeError != null) {
                steps.push({ step: "0. the fixture agent and its transcript", ok: false, detail: ctx.arrangeError });
                return steps;
            }
            const { rec, run } = stepRunner(steps);
            const A = ctx.tab.tabId;
            await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
            const up = await showChat(h, A);
            await polishWaitFor(h, `!!${sentOf(A, SKILL, false)} && !!${sentOf(A, BUILTIN, false)} && !!${sentOf(A, PRINTER, true)}`, WAIT_MS);

            // what the box's pill shows for what was typed
            const readBoxPill = (h2) =>
                h2.ev(`(() => {
                    const b = ${inputOf(A)}?.querySelector("[data-command-badge]");
                    if (!b) return null;
                    return {
                        name: b.getAttribute("data-chat-command"),
                        skill: b.getAttribute("data-command-skill"),
                        star: b.textContent.includes("✦"),
                        icon: !!b.querySelector("svg"),
                        look: (${LOOK})(b),
                    };
                })()`);

            // 1. typing a command and a space in the box draws its pill: accent with the `/` icon for a built-in, the skill colour
            // with a ✦ for a skill
            await run("1. the box badges a built-in and a skill differently", async (name) => {
                // the live list is asked for while the `/` menu is open, so the name is typed first and the space after
                await typeIn(h, A, `/${BUILTIN}`);
                const listed = await polishWaitFor(h, `!!document.querySelector('[data-chat-slash-live="true"]')`, SHORT_MS);
                await typeIn(h, A, " ");
                const builtinUp = await polishWaitFor(h, `!!${inputOf(A)}?.querySelector("[data-command-badge]")`, SHORT_MS);
                const builtin = await readBoxPill(h);
                const builtinText = await boxText(h, A);
                await shot(h, "chat-command-pill-1a-box-builtin");
                await clearBox(h, A);
                const emptied = await polishWaitFor(h, `!${inputOf(A)}?.querySelector("[data-command-badge]")`, SHORT_MS);

                await typeIn(h, A, `/${SKILL}`);
                await polishWaitFor(h, `!!document.querySelector('[data-chat-slash-live="true"]')`, SHORT_MS);
                await typeIn(h, A, " ");
                const skillUp = await polishWaitFor(h, `!!${inputOf(A)}?.querySelector("[data-command-badge]")`, SHORT_MS);
                const skill = await readBoxPill(h);
                const skillText = await boxText(h, A);
                await shot(h, "chat-command-pill-1b-box-skill");
                seen.builtin = builtin?.look ?? null;
                seen.skill = skill?.look ?? null;
                rec(
                    `${name}: "/${BUILTIN} " draws a [data-command-badge] with data-command-skill="false" and the \`/\` icon (no ✦); "/${SKILL} " draws one with data-command-skill="true", a ✦ and no icon, in another colour; the box's text stays \`/name\``,
                    listed &&
                        builtinUp &&
                        builtin?.name === BUILTIN &&
                        builtin.skill === "false" &&
                        builtin.icon &&
                        !builtin.star &&
                        builtinText.trim() === `/${BUILTIN}` &&
                        emptied &&
                        skillUp &&
                        skill?.name === SKILL &&
                        skill.skill === "true" &&
                        skill.star &&
                        !skill.icon &&
                        skill.look.color !== builtin.look.color &&
                        skillText.trim() === `/${SKILL}`,
                    { up, listed, builtinUp, builtin, builtinText, emptied, skillUp, skill, skillText }
                );
                await clearBox(h, A);
            });

            // 2. the skill you sent: your bubble opens with the skill's pill, its args after it in sans, not in mono
            await run("2. a sent skill is a skill pill and its args in sans", async (name) => {
                const bubble = await polishWaitFor(h, `!!${sentOf(A, SKILL, false)}`, WAIT_MS);
                await h.ev(`(${sentOf(A, SKILL, false)})?.scrollIntoView({ block: "center" })`);
                const got = await h.ev(`(() => {
                    const b = ${sentOf(A, SKILL, false)};
                    const badge = b?.querySelector("[data-command-badge]");
                    const args = b?.querySelector("[data-chat-slash-args]");
                    return {
                        skill: badge?.getAttribute("data-command-skill") ?? null,
                        star: badge?.textContent.includes("✦") ?? false,
                        args: args?.textContent ?? null,
                        argsFont: args ? getComputedStyle(args).fontFamily : null,
                        bubbleFont: b ? getComputedStyle(b).fontFamily : null,
                        badgeFirst: !!(badge && args && badge.compareDocumentPosition(args) & Node.DOCUMENT_POSITION_FOLLOWING),
                        look: (${LOOK})(badge),
                    };
                })()`);
                await shot(h, "chat-command-pill-2-sent-bubbles");
                const sameAsBox = seen.skill == null ? null : JSON.stringify(got.look) === JSON.stringify(seen.skill);
                rec(
                    `${name}: the [data-chat-you][data-chat-command] bubble of /${SKILL} ${SKILL_ARGS} holds a badge with data-command-skill="true" and a ✦, then "${SKILL_ARGS}" in a font that is not monospace, the colours of the box's skill pill`,
                    bubble &&
                        got.skill === "true" &&
                        got.star &&
                        got.args === SKILL_ARGS &&
                        got.badgeFirst &&
                        got.argsFont != null &&
                        !/mono/i.test(got.argsFont) &&
                        !/mono/i.test(got.bubbleFont ?? "") &&
                        sameAsBox !== false,
                    { bubble, sameAsBox, ...got }
                );
            });

            // 3. the built-in you sent: the box's accent pill and its args
            await run("3. a sent built-in is the accent pill and its args", async (name) => {
                const bubble = await polishWaitFor(h, `!!${sentOf(A, BUILTIN, false)}`, WAIT_MS);
                const got = await h.ev(`(() => {
                    const b = ${sentOf(A, BUILTIN, false)};
                    const badge = b?.querySelector("[data-command-badge]");
                    const args = b?.querySelector("[data-chat-slash-args]");
                    return {
                        skill: badge?.getAttribute("data-command-skill") ?? null,
                        star: badge?.textContent.includes("✦") ?? false,
                        icon: !!badge?.querySelector("svg"),
                        args: args?.textContent ?? null,
                        argsFont: args ? getComputedStyle(args).fontFamily : null,
                        look: (${LOOK})(badge),
                    };
                })()`);
                const sameAsBox = seen.builtin == null ? null : JSON.stringify(got.look) === JSON.stringify(seen.builtin);
                rec(
                    `${name}: the bubble of /${BUILTIN} ${BUILTIN_ARGS} holds a badge with data-command-skill="false" and the \`/\` icon (no ✦), then "${BUILTIN_ARGS}" in sans, the colours of the box's built-in pill`,
                    bubble &&
                        got.skill === "false" &&
                        got.icon &&
                        !got.star &&
                        got.args === BUILTIN_ARGS &&
                        got.argsFont != null &&
                        !/mono/i.test(got.argsFont) &&
                        sameAsBox !== false,
                    { bubble, sameAsBox, ...got }
                );
            });

            // 4. a built-in that printed something is one card: its header the pill, the output under the rule
            await run("4. the output card's header is the pill, its output under the rule", async (name) => {
                const card = await polishWaitFor(h, `!!${sentOf(A, PRINTER, true)}`, WAIT_MS);
                await h.ev(`(${sentOf(A, PRINTER, true)})?.scrollIntoView({ block: "center" })`);
                await polishNap(200);
                const got = await h.ev(`(() => {
                    const c = ${sentOf(A, PRINTER, true)};
                    const head = c?.querySelector("[data-chat-slash]");
                    const badge = head?.querySelector("[data-command-badge]");
                    const out = c?.querySelector("[data-chat-shell-output]");
                    const h = head?.getBoundingClientRect();
                    const o = out?.getBoundingClientRect();
                    return {
                        skill: badge?.getAttribute("data-command-skill") ?? null,
                        args: head?.querySelector("[data-chat-slash-args]") != null,
                        output: out?.textContent.replace(/\\s+/g, " ").trim() ?? null,
                        under: h && o ? Math.round((o.top - h.bottom) * 10) / 10 : null,
                        rule: out ? getComputedStyle(out).borderTopWidth : null,
                        mono: out ? /mono/i.test(getComputedStyle(out).fontFamily) : null,
                    };
                })()`);
                await shot(h, "chat-command-pill-4-output-card");
                rec(
                    `${name}: the card of /${PRINTER} (it printed) has [data-chat-slash] holding a built-in badge named ${PRINTER} and no args, and its [data-chat-shell-output] under that header behind a rule (border-top), reading "${PRINTED.split("\n")[0].replace(/\s+/g, " ")} …" in mono`,
                    card &&
                        got.skill === "false" &&
                        got.args === false &&
                        (got.output ?? "").startsWith(PRINTED.split("\n")[0].replace(/\s+/g, " ")) &&
                        got.under != null &&
                        got.under >= -1 &&
                        got.rule != null &&
                        got.rule !== "0px" &&
                        got.mono === true,
                    { card, ...got }
                );
            });

            // 5. a bare panel command sent from the box (its row never lands in the fixture transcript): its pending copy wears the pill
            await run("5. the pending copy of a panel command wears the pill", async (name) => {
                const mark = (await typedInto(h)).length;
                await clearBox(h, A);
                await typeIn(h, A, "/theme");
                await polishWaitFor(h, `!!document.querySelector('[data-chat-slash-live="true"]')`, SHORT_MS);
                await key(h, KEYS.enter);
                // a panel shows on Claude Code's own screen, so the send flips the cell to Terminal; back to Chat the pending copy is there
                const flipped = await polishWaitFor(h, `window.__arcChatMode?.get(${JSON.stringify(A)}) === "terminal"`, SHORT_MS);
                await h.ev(`window.__arcChatMode?.set(${JSON.stringify(A)}, "chat")`);
                const find = `${layerOf(A)}?.querySelector('[data-chat-pending][data-chat-pending-kind="panel"]')`;
                const pending = await polishWaitFor(h, `!!${find}`, SHORT_MS);
                await polishNap(400);
                const got = await h.ev(`(() => {
                    const p = ${find};
                    const badge = p?.querySelector("[data-command-badge]");
                    return {
                        name: badge?.lastElementChild?.textContent.trim() ?? null,
                        skill: badge?.getAttribute("data-command-skill") ?? null,
                        args: p?.querySelector("[data-chat-slash-args]") != null,
                        look: (${LOOK})(badge),
                    };
                })()`);
                await h.ev(`(${find})?.scrollIntoView({ block: "center" })`);
                await shot(h, "chat-command-pill-5-pending-panel");
                const typed = (await typedInto(h)).slice(mark);
                rec(
                    `${name}: sending a bare /theme types it into the block and flips the cell to Terminal; back in Chat [data-chat-pending][data-chat-pending-kind="panel"] holds a [data-command-badge] named theme (built-in) and no args`,
                    flipped &&
                        pending &&
                        got.name === "theme" &&
                        got.skill === "false" &&
                        got.args === false &&
                        typed[0] === "/theme",
                    { flipped, pending, typed, ...got }
                );
            });

            return steps;
        },

        async teardown(h, ctx) {
            await teardownFixture(h, ctx, COMMAND_TAG);
        },
    };

    return [quoteBlock, commandPill];
}
