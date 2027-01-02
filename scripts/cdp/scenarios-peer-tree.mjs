// peer-tree: another machine's agents in the Agent list and on their page (frontend/app/view/agents/peerblockview.tsx, peertree.ts,
// peerpane.tsx, peerask.tsx). The machine is a fixture: what it would send live is handed to notePeerAgents, and the page's reads and
// answers are RpcApi stand-ins, so nothing crosses the tailnet and no agent runs.
//
// 1 the block draws a folder per project with what belongs to an agent under it; 2 a change arrives by itself, as a new state
// and an unread count; 3 a folder folds at once and keeps the agent asking drawn; 3b a pinned agent and one marked for
// later show so, the menu and the ribbon set and clear the marks on that machine, and an asleep row closes from its ×; 3c a folded
// folder keeps the agent at work and the unread one drawn, until it is read; 4 the page follows a live answer and clears
// the count, and its rail lists the changes, opens one as hunks, and opens a file from the tree; 5 a question is answered from the page; 5b a permission prompt is allowed from the page; 5c an agent is started from
// the block and its page opens; 5d a page opens where it was left; 5d2 the prompt being answered stays pinned at the top, counted among the prompts read, and a click goes back to it; 5d5 Tab, with the focus off the box, goes to the page's box; 5d3 a message has Copy, Pin and its time under it, and one is pinned from there or its right-click menu and unpinned from the list; 5d4 picking a pin the page has not read yet reads back to it; 5e a working agent's turn shows as it goes; 5e1 a background task's end has its row between the two answers; 5e3 a page reopened after a turn nobody watched reads again; 5e4 a prompt sent from the page is drawn at once with one Working line until the turn ends, and one that failed goes back in the box; 5e2 a reply's diagram, checklist and verdict draw as in Chat, and a picture is named with its machine; 5f an agent being woken keeps its page; 5h what is typed stays with the agent when another page opens, a letter typed off the box goes into it, and a pasted file is copied to that machine; 5i Stop and Esc stop a working agent there, and ↓ goes back to the newest message; 6 a machine that goes quiet leaves the page up and says so.

import { agentPage } from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";

const NAME = "peer-tree";
const MACHINE = "fx-peer-mac";
const LS_KEYS = ["chat.drafts", "chat.pins", "agent.peer.folded", "agent.peer.hidden", "agent.peer.project", "agent.peer.rail", "agent.peer.railtab"];
const q = JSON.stringify;
const id = (n) => `fx-peer-${n}`;
const STORE = `const P = await mod("app/view/agents/peerblockstore.ts");`;

const agent = (name, state, extra = {}) => ({
    tabid: id(name),
    name,
    title: `The ${name} agent`,
    project: "SIEM",
    projectpath: "/fx/SIEM",
    cwd: "D:\\fx",
    runid: "",
    harness: "claude",
    state,
    ...extra,
});
const ASK = {
    oref: "block:fx-peer",
    askid: "fx-ask-1",
    questions: [{ question: "Which index do I drop?", options: [{ label: "The old one" }, { label: "Neither" }] }],
};
const roster = (over = {}) => [
    agent("notes", over.notes ?? "working", { project: "thesis", turnts: over.turnts }),
    agent("lead", "idle", { runid: "e3585c0f-1" }),
    agent("worker", over.worker ?? "working", {
        runid: "f7de45d5-1",
        under: id("lead"),
        line: "Status file",
        quiet: true,
        ...(over.worker === "asking" ? { ask: ASK } : {}),
    }),
    agent("old", "sleeping", { sleptat: 1000 }),
];
const say = (h, p) => agentPage(h, `${STORE} P.notePeerAgents(${q({ machine: MACHINE, live: true, agents: [], ...p })}); return true;`);

const ROWS = `[...document.querySelectorAll('[data-peer-block="${MACHINE}"] [data-peer-folder], [data-peer-block="${MACHINE}"] [data-peer-agent]')].map((e) =>
    e.dataset.peerFolder != null ? "/" + e.dataset.peerFolder : e.dataset.peerDepth + " " + e.dataset.peerAgent.replace("fx-peer-", ""))`;
// in parentheses: a caller compares it, and `a ?? null === "1"` reads as `a ?? (null === "1")`
const unread = (n) => `(document.querySelector('[data-peer-agent="${id(n)}"] [data-peer-unread]')?.dataset.peerUnread ?? null)`;

// a real click (press and release) at the element's centre
const centerOf = (h, selector) =>
    h.ev(`(() => {
        const el = document.querySelector(${q(selector)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`);
async function click(h, selector) {
    const at = await centerOf(h, selector);
    if (at == null) return false;
    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
    for (const type of ["mousePressed", "mouseReleased"]) {
        await h.cdp("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 });
    }
    return true;
}

export default function (kit) {
    const { polishNap, polishWaitFor } = kit;
    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { prev: {} };
                try {
                    for (const k of LS_KEYS) ctx.prev[k] = await h.ev(`localStorage.getItem(${q(k)})`);
                    await h.goto("agent");
                    await agentPage(
                        h,
                        `${STORE}
                        const { RpcApi } = await mod("app/store/wshclientapi.ts");
                        window.__peerAnswers = [];
                        window.__peerTurn = { messages: [] };
                        window.__peerSaid = [{ role: "user", text: "write it up", ts: 1 }, { role: "assistant", text: "First answer. The page is \`D:\\\\fx\\\\local\\\\page.html\`, its source \`src/app.ts:2\`, and \`D:\\\\other\\\\b.ts\` is elsewhere.", ts: 2 }];
                        RpcApi.PeerAgentsReadCommand = async (_c, d) => {
                            if (window.__peerLost) throw new Error("${MACHINE} could not be reached (no answer in 10s): it may be asleep, off, or have its peer port off");
                            const said = window.__peerSaid;
                            const last = said.at(-1);
                            // a machine that sends a page at a time, the cursor being how many messages are before it
                            const size = window.__peerPage ?? said.length;
                            const end = d.messages?.before > 0 ? d.messages.before : said.length;
                            const from = Math.max(0, end - size);
                            return { tabid: d.tab, state: window.__peerState ?? "idle", answer: last.role === "assistant" ? last.text : "", answerts: last.ts, messages: { messages: said.slice(from, end), capped: false, before: from, answered: false } };
                        };
                        // held until the scenario lets it through: the time a send takes to cross
                        window.__peerSendGo = null;
                        RpcApi.PeerAgentsSendCommand = async (_c, d) => {
                            while (window.__peerSendGo == null) await new Promise((r) => setTimeout(r, 50));
                            if (window.__peerSendGo === "fail") throw new Error("the send did not cross");
                            return { tabid: d.tab, sentts: window.__peerSendGo, midturn: false };
                        };
                        window.__peerFiles = [];
                        RpcApi.PeerAgentsFilesCommand = async (_c, d) => {
                            window.__peerFiles.push(d.what);
                            const patch = "diff --git a/src/app.ts b/src/app.ts\\n--- a/src/app.ts\\n+++ b/src/app.ts\\n@@ -1 +1 @@\\n-const a = 1;\\n+const a = 2;\\n";
                            if (d.what === "changes") return { cwd: "/fx", changes: { branch: "main", statusz: "M  src/app.ts\\0", numstat: "1\\t1\\tsrc/app.ts\\n", isrepo: true }, patch: { patch, isrepo: true } };
                            if (d.what === "list") return { cwd: "/fx", list: { files: ["README.md", "src/app.ts"], ignored: ["local/", "run.log"], isrepo: true } };
                            if (d.what === "dir") return { cwd: "/fx", dir: [d.path + "/deep/", d.path + "/page.html"] };
                            if (d.path === "local/page.html") return { cwd: "/fx", file: { content: "", isrepo: true, toolarge: true, size: 577055 } };
                            return { cwd: "/fx", file: { content: "const a = 2;\\nconst b = 3;\\n", isrepo: true } };
                        };
                        window.__peerDownloads = [];
                        RpcApi.PeerAgentsDownloadCommand = async (_c, d) => { window.__peerDownloads.push(d); return { path: "/fx/Downloads/page (1).html" }; };
                        const R = await mod("app/view/agents/peerrailstore.ts");
                        globalStore.set(R.peerRailOpenAtom, true);
                        globalStore.set(R.peerRailTabAtom, "changes");
                        window.__peerActs = [];
                        RpcApi.PeerAgentsActCommand = async (_c, d) => { window.__peerActs.push(d); return {}; };
                        window.__peerPermits = [];
                        RpcApi.PeerAgentsPermitCommand = async (_c, d) => { window.__peerPermits.push(d); };
                        RpcApi.PeerStartOptionsCommand = async () => ({ projects: [{ name: "SIEM", path: "/fx/SIEM", model: "opus" }], models: [{ id: "opus", label: "Opus" }] });
                        window.__peerStarts = [];
                        window.__peerFollows = 0;
                        RpcApi.PeerAgentsFollowCommand = () => {
                            window.__peerFollows++;
                            let open = true;
                            const gen = (async function* () {
                                let sent = null;
                                while (open) {
                                    if (window.__peerTurn !== sent) yield (sent = window.__peerTurn);
                                    await new Promise((r) => setTimeout(r, 50));
                                }
                            })();
                            // a return ends the request at once, as a real stream's does (wshrpcutil-base.ts): the generator's own waits
                            // for its next message
                            const back = gen.return.bind(gen);
                            gen.return = (v) => {
                                if (open) window.__peerFollows--;
                                open = false;
                                return back(v);
                            };
                            return gen;
                        };
                        RpcApi.PeerAgentsStartCommand = async (_c, d) => { window.__peerStarts.push(d); return { tab: "fx-peer-new" }; };
                        RpcApi.PeerAgentsAnswerCommand = async (_c, d) => { window.__peerAnswers.push(d); };
                        globalStore.set(P.peerFoldedAtom, []);
                        globalStore.set(P.peerHiddenAtom, []);
                        globalStore.set(P.peerMachinesAtom, [${q(MACHINE)}]);
                        P.notePeerAgents(${q({ machine: MACHINE, live: true, agents: roster() })});
                        globalStore.set(P.peerOpenAtom, new Set([${q(MACHINE)}]));
                        return true;`
                    );
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, c, detail) => steps.push({ step, ok: c.ok, detail: JSON.stringify(detail), checks: c.list });
                const until = (expr, ms = 8000) => polishWaitFor(h, expr, ms);
                const shot = (n) => h.shot(`cdp-shots/${NAME}-${n}.png`);
                if (ctx.arrangeError != null) {
                    return [{ step: "arrange the fixture machine", ok: false, detail: ctx.arrangeError }];
                }
                try {
                    await until(`${ROWS}.length > 0`);
                    await polishNap(600);
                    await h.ev(`document.querySelector('[data-peer-block="${MACHINE}"]').scrollIntoView({ block: "center" })`);
                    const rows = await h.ev(ROWS);
                    const refresh = await h.ev(`document.querySelector('[data-peer-refresh="${MACHINE}"]') != null`);
                    await shot("1-tree");
                    const c1 = checks();
                    c1.eq("a folder per project, the worker under its lead", rows, ["/SIEM", "0 lead", "1 worker", "0 old", "/thesis", "0 notes"]);
                    c1.eq("a machine that is live has no refresh", refresh, false);
                    const head = await h.ev(`(() => {
                        const block = document.querySelector('[data-peer-block="${MACHINE}"]');
                        const div = block.querySelector("[data-peer-divider]");
                        const px = (el) => parseFloat(getComputedStyle(el).fontSize);
                        const scroll = div.closest("[data-agent-scroll]");
                        return {
                            line: parseFloat(getComputedStyle(div).borderTopWidth) > 0,
                            wide: Math.abs(div.getBoundingClientRect().width - scroll.clientWidth) <= 1,
                            sideways: scroll.scrollWidth > scroll.clientWidth,
                            larger: px(div.querySelector("[data-block-label]")) > px(block.querySelector("[data-peer-folder] span")),
                            rule: div.querySelector("[data-block-rule]") != null,
                        };
                    })()`);
                    c1.eq("the machine stands a level above its folders", head, { line: true, wide: true, sideways: false, larger: true, rule: false });
                    rec("1. The block is a tree: folders, and a run's worker under its lead", c1, { rows, refresh });

                    await say(h, { agents: roster({ notes: "idle" }) });
                    await until(`${unread("notes")} === "1"`);
                    const c2 = checks();
                    c2.eq("the turn that ended is unread", await h.ev(unread("notes")), "1");
                    await shot("2-unread");
                    await say(h, { agents: roster({ notes: "idle", worker: "idle" }) });
                    await polishNap(200);
                    c2.eq("a run's worker counts none", await h.ev(unread("worker")), null);
                    rec("2. A change arrives by itself: a finished turn is unread, a run's worker's is not", c2, {});

                    await say(h, { agents: roster({ notes: "idle", worker: "asking" }) });
                    await click(h, `[data-peer-block="${MACHINE}"] [data-peer-folder="SIEM"]`);
                    await polishNap(150);
                    const folded = await h.ev(ROWS);
                    await shot("3-folded");
                    await click(h, `[data-peer-block="${MACHINE}"] [data-peer-folder="SIEM"]`);
                    await polishNap(150);
                    const c3 = checks();
                    c3.eq("folded, only the one asking stays", folded, ["/SIEM", "1 worker", "/thesis", "0 notes"]);
                    c3.eq("open again, every row is back", (await h.ev(ROWS)).length, 6);
                    rec("3. A folder folds and opens at once, keeping the agent that asks", c3, { folded });

                    const row = (n) => `[data-peer-agent="${id(n)}"]`;
                    const marked = roster({ notes: "idle", worker: "asking" }).map((a) =>
                        a.name === "old" ? { ...a, pinnedts: 5 } : a.name === "lead" ? { ...a, laterts: Date.now() - 2 * 86_400_000 } : a
                    );
                    await say(h, { agents: marked });
                    await until(`document.querySelector('${row("old")} [data-agent-pinned]') != null`, 3000);
                    const order = await h.ev(ROWS);
                    const at = await centerOf(h, row("old"));
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
                    await polishNap(300);
                    const cross = await h.ev(`document.querySelector('${row("old")} [data-peer-close]')?.getBoundingClientRect().width ?? 0`);
                    await shot("3b-marks");
                    await click(h, `${row("old")} [data-peer-close]`);
                    const asksFirst = await until(`document.body.textContent.includes("Close agent on ${MACHINE}")`, 3000);
                    await shot("3b-close");
                    // the button's text ends in its key hint, so it is matched by how it starts
                    await h.ev(`[...document.querySelectorAll('[role="dialog"] button, [role="alertdialog"] button')].find((b) => b.textContent.trim().startsWith("Close agent"))?.click()`);
                    await until(`window.__peerActs.length === 1`, 3000);
                    // the dialog would take the next press
                    await until(`document.querySelector('[role="dialog"], [role="alertdialog"]') == null`, 3000);
                    await click(h, `${row("lead")} [data-agent-later]`);
                    await until(`window.__peerActs.length === 2`, 3000);
                    // a row skips presses this soon after a ribbon's (agenttree.tsx LATER_PRESS_GUARD_MS)
                    await polishNap(600);
                    for (const type of ["mousePressed", "mouseReleased"]) {
                        const on = await centerOf(h, row("notes"));
                        await h.cdp("Input.dispatchMouseEvent", { type, x: on.x, y: on.y, button: "right", buttons: type === "mousePressed" ? 2 : 0, clickCount: 1 });
                    }
                    await until(`document.querySelector('[data-context-menu] [data-menu-item="Pin to top"]') != null`, 3000);
                    await shot("3b-menu");
                    await click(h, '[data-context-menu] [data-menu-item="Pin to top"]');
                    await until(`window.__peerActs.length === 3`, 3000);
                    const acts = await h.ev(`window.__peerActs`);
                    const c3b = checks();
                    c3b.eq("the pinned agent is first in its folder", order.slice(0, 3), ["/SIEM", "0 old", "0 lead"]);
                    c3b.is("the hovered asleep row shows its ×", cross > 10, cross);
                    c3b.is("the × asks first", asksFirst, asksFirst);
                    c3b.eq("each press went to that machine", acts, [
                        { machine: MACHINE, tab: id("old"), act: "close" },
                        { machine: MACHINE, tab: id("lead"), act: "done" },
                        { machine: MACHINE, tab: id("notes"), act: "pin" },
                    ]);
                    c3b.is("the ribbon's press opened no page", await h.ev(`document.querySelector("[data-peer-pane]") == null`), "no page");
                    rec("3b. Pins and later marks show, and are set and cleared from here", c3b, { order, acts });

                    const leadIs = (state) => say(h, { agents: roster({ notes: "idle", worker: "idle" }).map((a) => (a.name === "lead" ? { ...a, state } : a)) });
                    await leadIs("working");
                    await click(h, `[data-peer-block="${MACHINE}"] [data-peer-folder="SIEM"]`);
                    await polishNap(150);
                    const atWork = await h.ev(ROWS);
                    await leadIs("idle");
                    await until(`${unread("lead")} === "1"`, 3000);
                    const whose = await h.ev(ROWS);
                    await shot("3c-folded-unread");
                    for (const type of ["mousePressed", "mouseReleased"]) {
                        const on = await centerOf(h, row("lead"));
                        await h.cdp("Input.dispatchMouseEvent", { type, x: on.x, y: on.y, button: "right", buttons: type === "mousePressed" ? 2 : 0, clickCount: 1 });
                    }
                    await until(`document.querySelector('[data-context-menu] [data-menu-item="Mark as read"]') != null`, 3000);
                    await click(h, '[data-context-menu] [data-menu-item="Mark as read"]');
                    await until(`document.querySelector('${row("lead")}') == null`, 3000);
                    const once = await h.ev(ROWS);
                    await click(h, `[data-peer-block="${MACHINE}"] [data-peer-folder="SIEM"]`);
                    await polishNap(150);
                    const c3c = checks();
                    c3c.eq("the agent at work stays drawn in the folded folder", atWork, ["/SIEM", "0 lead", "/thesis", "0 notes"]);
                    c3c.eq("so does the one with an unread turn", whose, ["/SIEM", "0 lead", "/thesis", "0 notes"]);
                    c3c.eq("once read, it folds away", once, ["/SIEM", "/thesis", "0 notes"]);
                    rec("3c. A folded folder shows whose the unread turns are", c3c, { atWork, whose, once });
                    await say(h, { agents: roster({ notes: "idle", worker: "asking" }) });

                    await click(h, `[data-peer-agent="${id("notes")}"]`);
                    await until(`document.querySelector('[data-peer-msg="assistant"]')?.textContent.includes("First answer.")`);
                    const read = await until(`${unread("notes")} === null`, 3000);
                    await h.ev(`window.__peerSaid = [...window.__peerSaid, { role: "user", text: "and shorter", ts: 3 }, { role: "assistant", text: "Second answer.", ts: 4 }]`);
                    await say(h, { agents: roster({ worker: "asking" }) });
                    await say(h, { agents: roster({ notes: "idle", worker: "asking" }) });
                    const followed = await until(`[...document.querySelectorAll('[data-peer-msg="assistant"]')].at(-1)?.textContent.includes("Second answer.")`, 4000);
                    await shot("4-page");
                    const c4 = checks();
                    c4.is("opening the page read its turns", read, read);
                    c4.is("the next answer came with no press", followed, followed);
                    c4.eq("and is not unread", await h.ev(unread("notes")), null);
                    rec("4. The open page follows the agent, and what it shows is read", c4, {});

                    const CHANGE = '[data-peer-change="src/app.ts"]';
                    await until(`document.querySelector('${CHANGE}') != null`);
                    await click(h, `${CHANGE} button[aria-expanded]`);
                    const hunk = await until(`document.querySelector('${CHANGE}')?.textContent.includes("const a = 2;")`, 3000);
                    await polishNap(300);
                    await shot("4b-changes");
                    await click(h, `[data-peer-rail-tab="files"]`);
                    await until(`document.querySelector('[data-peer-file="src"]') != null`);
                    await click(h, `[data-peer-file="src"]`);
                    await until(`document.querySelector('[data-peer-file="src/app.ts"]') != null`, 3000);
                    await shot("4c-files");
                    await click(h, `[data-peer-file="src/app.ts"]`);
                    const text = await until(`document.querySelector('[data-peer-file-view="src/app.ts"]')?.textContent.includes("const a = 2;")`, 3000);
                    await shot("4d-file");
                    const reads = await h.ev(`window.__peerFiles`);
                    const c4b = checks();
                    c4b.is("a changed file opens as its hunks", hunk, hunk);
                    c4b.is("a file opens from the tree", text, text);
                    c4b.is("the list and the file were each read once", reads.filter((w) => w === "list").length === 1 && reads.filter((w) => w === "file").length === 1, reads);
                    rec("4b. The rail shows the agent's changes and its folder's files", c4b, { reads });

                    await click(h, "[data-peer-file-back]");
                    await until(`document.querySelector('[data-peer-file="local"][data-ignored]') != null`, 3000);
                    const closed = await h.ev(`window.__peerFiles.includes("dir")`);
                    await click(h, `[data-peer-file="local"]`);
                    const inside = await until(`document.querySelector('[data-peer-file="local/page.html"][data-ignored]') != null`, 3000);
                    await shot("4e-ignored");
                    const link = (end) => `[data-peer-msg="assistant"] [data-path-link$="${end}"]`;
                    const links = await h.ev(`[...document.querySelectorAll('[data-peer-msg="assistant"] [data-path-link]')].map((e) => e.textContent)`);
                    await click(h, link("app.ts"));
                    const line = await until(`document.querySelector('[data-peer-file-view="src/app.ts"] [data-at-line]')?.textContent.includes("const b = 3;")`, 3000);
                    await shot("4f-link-line");
                    await click(h, link("page.html"));
                    await until(`document.querySelector('[data-peer-file-view="local/page.html"]')?.textContent.includes("Too large to show here, 564 KB")`, 3000);
                    await shot("4g-too-large");
                    await click(h, "[data-peer-file-download]");
                    const saved = await until(`document.querySelector("[data-peer-download]")?.textContent.includes("Downloaded page (1).html")`, 3000);
                    await shot("4h-downloaded");
                    const downloads = await h.ev(`window.__peerDownloads`);
                    const c4c = checks();
                    c4c.eq("an ignored folder is not read before it is opened", closed, false);
                    c4c.is("open, it shows what it holds, dimmed", inside, inside);
                    c4c.eq("a path in its folder is a link, one outside is text", links, ["D:\\fx\\local\\page.html", "src/app.ts:2"]);
                    c4c.is("a link opens the file at its line", line, line);
                    c4c.eq("one download went, for that file", downloads, [{ machine: MACHINE, tab: id("notes"), path: "local/page.html" }]);
                    c4c.is("the page says what it was saved as", saved, saved);
                    rec("4c. Ignored files show dimmed, a path in a reply opens, and a file downloads", c4c, { links, downloads });
                    await click(h, `[data-peer-rail-tab="changes"]`);

                    await click(h, `[data-peer-agent="${id("worker")}"]`);
                    await until(`document.querySelector('[data-peer-ask="fx-ask-1"] button') != null`);
                    await polishNap(300);
                    await shot("5-ask");
                    await h.ev(`[...document.querySelectorAll('[data-peer-ask="fx-ask-1"] button')].find((b) => b.textContent.includes("Neither")).click()`);
                    await until(`window.__peerAnswers.length === 1`, 4000);
                    const answers = await h.ev(`window.__peerAnswers`);
                    const c5 = checks();
                    c5.eq("one answer went, to that question", answers, [{ machine: MACHINE, tab: id("worker"), askid: "fx-ask-1", answers: [{ selectedindexes: [1] }] }]);
                    c5.is("the card says it is answered", await h.ev(`document.querySelector('[data-peer-ask="fx-ask-1"]')?.textContent.includes("Answered")`), "Answered");
                    rec("5. A question is answered from this machine", c5, { answers });

                    const perm = { id: "fx-perm-1", toolname: "Bash", summary: "make release", answerable: true, ts: 1 };
                    const asks = roster({ notes: "idle" }).map((a) => (a.name === "worker" ? { ...a, state: "asking", perm } : a));
                    await say(h, { agents: asks });
                    const card = await until(`document.querySelector('[data-peer-perm="fx-perm-1"]')?.textContent.includes("make release")`, 4000);
                    await polishNap(300);
                    await shot("5b-permission");
                    await click(h, "[data-peer-perm-allow]");
                    await until(`window.__peerPermits.length === 1`, 3000);
                    const permits = await h.ev(`window.__peerPermits`);
                    const c5b = checks();
                    c5b.is("the page shows the command it asks for", card, card);
                    c5b.eq("one Allow went, to that prompt", permits, [{ machine: MACHINE, tab: id("worker"), id: "fx-perm-1", allow: true }]);
                    rec("5b. A permission prompt is allowed from this machine", c5b, { permits });

                    await click(h, `[data-peer-new="${MACHINE}"]`);
                    await until(`document.querySelector('[data-peer-start-pick="project"]')?.textContent.includes("SIEM")`, 4000);
                    await h.cdp("Input.insertText", { text: "tidy the tests" });
                    await polishNap(300);
                    await shot("5c-start");
                    await click(h, "[data-peer-start-go]");
                    await until(`window.__peerStarts.length === 1`, 3000);
                    await say(h, { agents: [...roster({ notes: "idle" }), agent("new", "working")] });
                    const opened = await until(`document.querySelector('[data-peer-pane="${MACHINE}:fx-peer-new"]') != null`, 4000);
                    const starts = await h.ev(`window.__peerStarts`);
                    const c5c = checks();
                    c5c.eq("one start went, in the project shown", starts, [{ machine: MACHINE, path: "/fx/SIEM", goal: "tidy the tests", model: "" }]);
                    c5c.is("its page opened once the machine listed it", opened, opened);
                    c5c.is("the form is gone", await h.ev(`document.querySelector("[data-peer-start]") == null`), "gone");
                    rec("5c. An agent is started on that machine from its block", c5c, { starts });

                    await h.ev(`window.__peerSaid = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: "Message " + i + ". " + "words ".repeat(60), ts: 100 + i })); true`);
                    await say(h, { agents: roster({ notes: "working" }) });
                    await click(h, `[data-peer-agent="${id("notes")}"]`);
                    await until(`document.querySelectorAll("[data-peer-msg-key]").length === 40`, 4000);
                    const KEPT = `Math.round(document.querySelector('[data-peer-msg-key="112:user"]')?.getBoundingClientRect().top ?? -1)`;
                    await h.ev(`document.querySelector('[data-peer-msg-key="112:user"]').scrollIntoView({ block: "start" })`);
                    await polishNap(300);
                    const left = await h.ev(KEPT);
                    await click(h, `[data-peer-agent="${id("worker")}"]`);
                    await until(`document.querySelector('[data-peer-pane="${MACHINE}:${id("worker")}"]') != null`, 4000);
                    await click(h, `[data-peer-agent="${id("notes")}"]`);
                    await until(`document.querySelector('[data-peer-pane="${MACHINE}:${id("notes")}"] [data-peer-msg-key="112:user"]') != null`, 4000);
                    await polishNap(300);
                    const back = await h.ev(KEPT);
                    await shot("5d-place");
                    const c5d = checks();
                    c5d.is("the message read last is where it was", Math.abs(back - left) <= 2, { left, back });
                    rec("5d. A page opens where it was left", c5d, { left, back });

                    const PIN = `document.querySelector("[data-peer-scroll] [data-pinned-prompt]")`;
                    await h.ev(`document.querySelector('[data-peer-msg-key="113:assistant"]').scrollIntoView({ block: "start" })`);
                    const pinUp = await until(`${PIN}?.textContent.includes("Message 12.") === true`, 3000);
                    await polishNap(500);
                    const pinText = await h.ev(`${PIN}?.textContent.trim() ?? ""`);
                    await shot("5d2-pinned");
                    await click(h, "[data-peer-scroll] [data-pinned-prompt] button");
                    const wentBack = await until(`(() => { const s = document.querySelector("[data-peer-scroll]"); const m = document.querySelector('[data-peer-msg-key="112:user"]'); return Math.abs(m.getBoundingClientRect().top - s.getBoundingClientRect().top) < 60; })()`, 3000);
                    await h.ev(`(() => { const s = document.querySelector("[data-peer-scroll]"); s.scrollTop = s.scrollHeight; })()`);
                    await polishNap(300);
                    const c5d2 = checks();
                    c5d2.is("the prompt being answered is pinned", pinUp, pinText.slice(0, 40));
                    c5d2.is("it is counted among the prompts read", /7\/20/.test(pinText), pinText.slice(-20));
                    c5d2.is("a click goes back to the prompt", wentBack, wentBack);
                    rec("5d2. The prompt being answered stays pinned", c5d2, {});

                    // reading the page, the focus left the box: Tab puts it back
                    await h.ev(`document.activeElement?.blur?.(); true`);
                    const offBox = await h.ev(`document.activeElement?.hasAttribute("data-peer-send-box") !== true`);
                    for (const type of ["keyDown", "keyUp"]) {
                        await h.cdp("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
                    }
                    const inBox = await until(`document.activeElement?.hasAttribute("data-peer-send-box") === true`, 2000);
                    const c5d5 = checks();
                    c5d5.is("the focus was off the box", offBox, offBox);
                    c5d5.is("Tab puts it in the page's box", inBox, inBox);
                    rec("5d5. Tab goes to the page's box", c5d5, {});

                    // the row under a message, and pins: made here, kept here
                    const MSG = (key) => `document.querySelector('[data-peer-msg-key="${key}"]')`;
                    const CHIP = `[...document.querySelectorAll("[data-peer-scroll] [data-chat-pins]")].at(-1)`;
                    const count = (n) => until(`(${CHIP}?.getAttribute("data-chat-pins") ?? "0") === "${n}"`, 4000);
                    const pinned = () => h.ev(`[...document.querySelectorAll("[data-pin-list] [data-pin-item]")].map((e) => e.dataset.pinItem)`);
                    const rowOf = (key) => h.ev(`(() => {
                        const r = ${MSG(key)}?.querySelector("[data-chat-copy]");
                        return r && { kinds: [...r.querySelectorAll("button")].map((b) => (b.hasAttribute("data-chat-pin") ? "pin" : b.title)).join(), ago: r.querySelector("[data-chat-sent-ago]") != null, shown: Number(getComputedStyle(r).opacity) };
                    })()`);
                    const spot = await centerOf(h, '[data-peer-msg-key="139:assistant"]');
                    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", ...spot });
                    await polishNap(400);
                    const replyRow = await rowOf("139:assistant");
                    const promptRow = await rowOf("138:user");
                    await shot("5d3-row");
                    await click(h, '[data-peer-msg-key="139:assistant"] [data-chat-pin]');
                    const one = await count(1);
                    await h.ev(`(() => { const r = ${MSG("138:user")}.querySelector(".group").getBoundingClientRect(); document.elementFromPoint(r.x + 20, r.y + 12).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.x + 20, clientY: r.y + 12, button: 2 })); return true; })()`);
                    await until(`document.querySelectorAll("[data-context-menu] [data-menu-item]").length > 0`, 3000);
                    const menu = await h.ev(`[...document.querySelectorAll("[data-context-menu] [data-menu-item]")].map((e) => e.dataset.menuItem)`);
                    await h.ev(`document.querySelector('[data-context-menu] [data-menu-item="Pin"]')?.click()`);
                    const two = await count(2);
                    await click(h, "[data-peer-scroll] [data-chat-pins]");
                    await until(`document.querySelectorAll("[data-pin-list] [data-pin-item]").length === 2`, 3000);
                    await polishNap(400);
                    const list = await pinned();
                    await shot("5d3-list");
                    await click(h, '[data-pin-remove="138:user"]');
                    const less = await count(1);
                    await click(h, '[data-pin-remove="139:assistant"]');
                    const none = await count(0);
                    const c5d3 = checks();
                    c5d3.eq("a reply has Copy, Pin and its time, shown on hover", replyRow, { kinds: "Copy,pin", ago: true, shown: 1 });
                    c5d3.eq("a prompt has them too, hidden away from it", promptRow, { kinds: "Copy,pin", ago: true, shown: 0 });
                    c5d3.is("Pin counts it on the band", one, one);
                    c5d3.eq("a right-click offers to copy and to pin", menu, ["Copy text", "Pin"]);
                    c5d3.is("and pins it too", two, two);
                    c5d3.eq("the list is in the order they were sent", list, ["138:user", "139:assistant"]);
                    c5d3.is("× takes each out, and the count goes with the last", less && none, { less, none });
                    rec("5d3. A message is copied and pinned from the page", c5d3, { replyRow, promptRow, menu, list });

                    // a pin far above what the page read: another agent's page, read ten messages at a time
                    await h.ev(`window.__peerPage = 10; true`);
                    await agentPage(h, `const S = await mod("app/view/agents/chatpinsstore.ts"); S.toggleChatPin(${q(`peer:${MACHINE}:${id("old")}`)}, { uuid: "103:assistant", who: "agent", text: "Message 3.", at: 103 }); return true;`);
                    await click(h, `[data-peer-agent="${id("old")}"]`);
                    await until(`document.querySelector('[data-peer-pane="${MACHINE}:${id("old")}"]') != null && document.querySelectorAll("[data-peer-msg-key]").length === 10`, 4000);
                    const unreadYet = await h.ev(`${MSG("103:assistant")} == null`);
                    const counted = await count(1);
                    await polishNap(400);
                    await click(h, "[data-peer-scroll] [data-chat-pins]");
                    await until(`document.querySelector('[data-pin-item="103:assistant"]') != null`, 3000);
                    await polishNap(300);
                    await click(h, '[data-pin-item="103:assistant"]');
                    const reached = await until(`${MSG("103:assistant")} != null`, 6000);
                    await polishNap(1500);
                    const landed = await h.ev(`(() => {
                        const s = document.querySelector("[data-peer-scroll]").getBoundingClientRect();
                        const c = ${CHIP}?.getBoundingClientRect();
                        const on = c && document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2);
                        return { below: Math.round(${MSG("103:assistant")}.getBoundingClientRect().top - s.top), countSeen: !!on?.closest("[data-chat-pins]") };
                    })()`);
                    await shot("5d4-jump");
                    await h.ev(`window.__peerPage = null; true`);
                    await click(h, `[data-peer-agent="${id("notes")}"]`);
                    await until(`document.querySelector('[data-peer-pane="${MACHINE}:${id("notes")}"]') != null`, 4000);
                    await h.ev(`(() => { const s = document.querySelector("[data-peer-scroll]"); s.scrollTop = s.scrollHeight; })()`);
                    const c5d4 = checks();
                    c5d4.is("the page opens without the message, its pin counted", unreadYet && counted, { unreadYet, counted });
                    c5d4.is("picking it reads back to it", reached, reached);
                    c5d4.is("its top is under the band, the count in sight", landed.below > 30 && landed.below < 110 && landed.countSeen, landed);
                    rec("5d4. A pin the page has not read yet is read back to", c5d4, { landed });

                    await h.ev(`window.__peerTurn = { messages: [{ role: "user", text: "Message 38. go on", ts: 138 }, { role: "assistant", text: "Checking the tests first.", ts: 200 }], live: "The first one fails bec", tool: "Bash", toolarg: "npm test" }; true`);
                    // the words of a message, without the row of buttons and the time under it
                    const LAST = `[...document.querySelectorAll('[data-peer-msg]')].slice(-2).map((m) => { const c = m.cloneNode(true); c.querySelectorAll("[data-chat-copy]").forEach((x) => x.remove()); return c.textContent.trim(); })`;
                    const going = await until(`${LAST}.join("|") === "Checking the tests first.|The first one fails bec"`, 4000);
                    const doing = await h.ev(`(() => { const w = document.querySelector("[data-peer-working]"); return [w?.textContent.trim(), w?.title]; })()`);
                    await shot("5e-turn");
                    await h.ev(`window.__peerSaid = [...window.__peerSaid.slice(0, 39), { role: "assistant", text: "Fixed.", ts: 300 }]; true`);
                    await say(h, { agents: roster({ notes: "idle" }) });
                    const finished = await until(`${LAST}.at(-1) === "Fixed." && !document.body.textContent.includes("Checking the tests first.")`, 4000);
                    await polishNap(200);
                    const c5e = checks();
                    c5e.is("what it said and the reply it is writing are drawn", going, await h.ev(LAST));
                    c5e.eq("one line says it works, the command it runs on hover", doing, ["Working", "$ npm test"]);
                    c5e.is("the finished turn is its answer", finished, await h.ev(LAST));
                    c5e.eq("nothing is followed once it is done", await h.ev(`window.__peerFollows`), 0);
                    rec("5e. A working agent's turn shows as it goes", c5e, { doing });

                    // a background task's end starts a turn: its row stands between the two answers
                    await h.ev(`window.__peerSaid = [{ role: "user", text: "build it", ts: 390 }, { role: "assistant", text: "It is building.", ts: 391 }, { role: "task", text: 'Background command "Build" completed (exit code 0)', status: "completed", ts: 392 }, { role: "assistant", text: "It is built.", ts: 393 }]; true`);
                    await say(h, { agents: roster({ notes: "working" }) });
                    await polishNap(300);
                    await say(h, { agents: roster({ notes: "idle" }) });
                    const taskRow = await until(`[...document.querySelectorAll('[data-peer-msg]')].slice(-3).map((m) => m.dataset.peerMsg).join() === "assistant,task,assistant"`, 4000);
                    const taskText = await h.ev(`document.querySelector('[data-peer-msg="task"] [data-task-notification]')?.textContent ?? ""`);
                    await shot("5e1-task");
                    const c5e1 = checks();
                    c5e1.is("the task's row stands between the answers", taskRow, await h.ev(LAST));
                    c5e1.is("it says what ended and how", taskText.includes('"Build" completed') && /completed$/.test(taskText), taskText);
                    rec("5e1. A background task's end between two answers", c5e1, {});

                    // a turn that began and ended while another page was open: both times the machine said idle
                    await say(h, { agents: roster({ notes: "idle", turnts: 1 }) });
                    await polishNap(300);
                    await click(h, `[data-peer-agent="${id("worker")}"]`);
                    await until(`document.querySelector('[data-peer-pane="${MACHINE}:${id("worker")}"]') != null`, 4000);
                    await polishNap(300);
                    await h.ev(`window.__peerSaid = [...window.__peerSaid, { role: "user", text: "and the tests?", ts: 394 }, { role: "assistant", text: "They pass.", ts: 395 }]; true`);
                    await say(h, { agents: roster({ notes: "idle", turnts: 2 }) });
                    await click(h, `[data-peer-agent="${id("notes")}"]`);
                    const caughtUp = await until(`document.querySelector('[data-peer-pane="${MACHINE}:${id("notes")}"]') != null && ${LAST}.join("|") === "and the tests?|They pass."`, 4000);
                    const c5e3 = checks();
                    c5e3.is("the answer given meanwhile is drawn", caughtUp, await h.ev(LAST));
                    rec("5e3. A page reopened after a turn nobody watched reads again", c5e3, {});

                    // the same words as the prompt before it: that one is not taken for the one just sent
                    const AGAIN = "and the tests?";
                    const SENT = `({ box: document.querySelector("[data-peer-send-box]").value, bubble: document.querySelector("[data-peer-sent]")?.textContent.trim() ?? null, line: document.querySelector("[data-peer-working]")?.textContent.trim() ?? null })`;
                    const pressEnter = async () => {
                        for (const type of ["keyDown", "keyUp"]) {
                            await h.cdp("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
                        }
                    };
                    // every status the page shows from the send to the end of the turn, each time it changes
                    await h.ev(`(() => {
                        window.__peerWords = [];
                        const look = () => {
                            if (window.__peerWords == null) return;
                            const now = [...document.querySelectorAll("[data-peer-working], [data-peer-sent-note]")].map((e) => e.textContent.trim()).join("+");
                            if (window.__peerWords.at(-1) !== now) window.__peerWords.push(now);
                            requestAnimationFrame(look);
                        };
                        look();
                        return true;
                    })()`);
                    await click(h, "[data-peer-send-box]");
                    await h.cdp("Input.insertText", { text: AGAIN });
                    await pressEnter();
                    await until(`document.querySelector("[data-peer-sent]") != null`, 2000);
                    const crossing = await h.ev(SENT);
                    await polishNap(400);
                    await shot("5e4-sent");
                    await h.ev(`window.__peerTurn = { messages: [{ role: "user", text: ${q(AGAIN)}, ts: 397 }, { role: "assistant", text: "Running them.", ts: 398 }], tool: "Bash", toolarg: "npm test" }; window.__peerState = "working"; window.__peerSendGo = 396; true`);
                    await say(h, { agents: roster({ notes: "working", turnts: 2 }) });
                    const taken = await until(`${LAST}.join("|") === ${q(`${AGAIN}|Running them.`)} && document.querySelector("[data-peer-sent]") == null`, 4000);
                    await polishNap(300);
                    await shot("5e4-working");
                    await h.ev(`window.__peerSaid = [...window.__peerSaid, { role: "user", text: ${q(AGAIN)}, ts: 397 }, { role: "assistant", text: "They still pass.", ts: 399 }]; window.__peerState = "idle"; true`);
                    await say(h, { agents: roster({ notes: "idle", turnts: 3 }) });
                    const ended = await until(`${LAST}.at(-1) === "They still pass."`, 4000);
                    // past the page's own look at the agent, every 3 s after a send (PEER_WAIT_POLL_MS)
                    await polishNap(3500);
                    const words = await h.ev(`(() => { const w = window.__peerWords; window.__peerWords = null; return w; })()`);
                    await h.ev(`window.__peerSendGo = "fail"; true`);
                    await click(h, "[data-peer-send-box]");
                    await h.cdp("Input.insertText", { text: "one more" });
                    await pressEnter();
                    await until(`document.querySelector("[data-peer-send-err]") != null`, 3000);
                    const failedSend = await h.ev(SENT);
                    await shot("5e4-failed");
                    const c5e4 = checks();
                    c5e4.eq("the prompt is drawn as sent while it crosses", crossing, { box: "", bubble: AGAIN, line: "Working" });
                    c5e4.is("the conversation takes the bubble's place once it is read", taken, await h.ev(LAST));
                    c5e4.is("the finished turn is its answer", ended, await h.ev(LAST));
                    c5e4.eq("one status from the send to the end of the turn", words, ["", "Working", ""]);
                    c5e4.eq("a send that failed puts the prompt back", failedSend, { box: "one more", bubble: null, line: null });
                    rec("5e4. A prompt sent from the page shows one status, as in Chat", c5e4, { words });

                    const fence = (lang, body) => "```" + lang + "\n" + body + "\n```";
                    const rich = [
                        fence("mermaid", "flowchart LR\n  A[One] --> B[Two]"),
                        fence("arc-steps", "[x] First step\n[ ] Second step"),
                        fence("arc-review", JSON.stringify({ kind: "code", pass: false, findings: [{ severity: "Minor", file: "a.ts", summary: "Rename it" }] })),
                        "A ==marked== word. ![shot](/fx/shot.png)",
                    ].join("\n\n");
                    await h.ev(`window.__peerSaid = [{ role: "user", text: "draw it", ts: 400 }, { role: "assistant", text: ${q(rich)}, ts: 401 }]; true`);
                    await say(h, { agents: roster({ notes: "working" }) });
                    await polishNap(300);
                    await say(h, { agents: roster({ notes: "idle" }) });
                    const PANE = `document.querySelector("[data-peer-scroll]")`;
                    const diagram = await until(`${PANE}.querySelector(".mermaid svg") != null`, 15000);
                    await polishNap(300);
                    await shot("5e2-rich");
                    const drawn = await h.ev(`({ code: ${PANE}.querySelectorAll("[data-code-head]").length, card: ${PANE}.querySelector("[data-chat-vcard]") != null, steps: ${PANE}.textContent.includes("Second step") && !${PANE}.textContent.includes("[ ] Second step"), mark: ${PANE}.querySelector("mark")?.textContent, picture: ${PANE}.querySelector("[data-prompt-image-gone]")?.textContent.trim() })`);
                    const c5e2 = checks();
                    c5e2.is("the diagram is drawn", diagram, diagram);
                    c5e2.eq("nothing is left as code", drawn.code, 0);
                    c5e2.is("the verdict is a card", drawn.card, drawn.card);
                    c5e2.is("the steps are a checklist", drawn.steps, drawn.steps);
                    c5e2.eq("the mark is drawn", drawn.mark, "marked");
                    c5e2.eq("the picture says where it is", drawn.picture, `shot.png · on ${MACHINE}`);
                    rec("5e2. A reply draws as it does in Chat", c5e2, drawn);

                    await say(h, { agents: roster({ notes: "sleeping" }) });
                    await polishNap(200);
                    await say(h, { agents: roster({ notes: "sleeping" }).filter((a) => a.name !== "notes") });
                    await polishNap(1000);
                    const c5f = checks();
                    c5f.is("the page stays while its machine wakes it", await h.ev(`document.querySelector('[data-peer-pane="${MACHINE}:${id("notes")}"]') != null`), "open");
                    await say(h, { agents: roster({ notes: "idle" }) });
                    rec("5f. An agent being woken keeps its page", c5f, {});

                    // the machine still sends its changes, but a read of an agent never read before gets no answer
                    await h.ev(`window.__peerLost = true`);
                    await click(h, `[data-peer-agent="${id("lead")}"]`);
                    const lostAlert = await until(`document.querySelector('[data-peer-pane="${MACHINE}:${id("lead")}"] [data-peer-alert]') != null`, 4000);
                    await polishNap(400);
                    await shot("5g-read-lost");
                    const c5g = checks();
                    const lostText = await h.ev(`document.querySelector('[data-peer-pane="${MACHINE}:${id("lead")}"]')?.textContent ?? ""`);
                    c5g.is("the page says the machine did not answer", lostAlert && lostText.includes(`${MACHINE} did not answer in 10s.`), lostText.slice(0, 300));
                    c5g.is("it does not say the agent has not answered", !lostText.includes("It has not answered yet"), lostText.slice(0, 300));
                    c5g.is("Read again is offered", await h.ev(`document.querySelector("[data-peer-reread]") != null`), "offered");
                    await h.ev(`window.__peerLost = false`);
                    await say(h, { agents: roster({ notes: "idle" }) });
                    const readBack = await until(`document.querySelector("[data-peer-alert]") == null && document.querySelector("[data-peer-answer] [data-peer-msg]") != null`, 4000);
                    c5g.is("the same roster said again reads the page", readBack, readBack);
                    c5g.is("Read again is gone", await h.ev(`document.querySelector("[data-peer-reread]") == null`), "gone");
                    rec("5g. A read that got no answer says so, and is made again when the machine is heard from", c5g, { lostText: lostText.slice(0, 300) });

                    const NOTES = `document.querySelector('[data-peer-pane="${MACHINE}:${id("notes")}"]')`;
                    const BOX = `document.querySelector("[data-peer-send-box]")`;
                    const press = async (key, code, vk, text) => {
                        for (const type of ["keyDown", "keyUp"]) {
                            await h.cdp("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, ...(type === "keyDown" && text ? { text } : {}) });
                        }
                    };
                    await agentPage(
                        h,
                        `const { RpcApi } = await mod("app/store/wshclientapi.ts");
                        window.__peerAttached = [];
                        RpcApi.PeerAgentsAttachCommand = async (_c, d) => { window.__peerAttached.push(d); return { path: "C:\\\\fx\\\\attachments\\\\" + d.filename }; };
                        return true;`
                    );
                    await click(h, `[data-peer-agent="${id("notes")}"]`);
                    await until(`${NOTES} != null`, 4000);
                    // 5e4's prompt that failed is still in the box, after the lead's page was open
                    const keptText = await h.ev(`${BOX}.value`);
                    const wordOnRow = await h.ev(`document.querySelector('[data-peer-agent="${id("notes")}"] [data-agent-draft]') != null`);
                    await h.ev(`document.activeElement?.blur?.(); true`);
                    await press("s", "KeyS", 83, "s");
                    const typedIn = await until(`${BOX}.value === "one mores" && document.activeElement === ${BOX}`, 2000);
                    await h.ev(`(() => {
                        const dt = new DataTransfer();
                        dt.items.add(new File(["x"], "shot.png", { type: "image/png" }));
                        ${BOX}.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
                        return true;
                    })()`);
                    const copied = await until(`document.querySelector('[data-peer-attachments] [data-attachment-chip="ready"]') != null`, 4000);
                    const went = await h.ev(`window.__peerAttached.map((d) => [d.machine, d.filename, d.data64])`);
                    await polishNap(200);
                    await shot("5h-box");
                    const c5h = checks();
                    c5h.eq("what was typed is still there", keptText, "one more");
                    c5h.is("the agent's row says it holds a draft", wordOnRow, wordOnRow);
                    c5h.is("a letter typed off the box goes into it", typedIn, await h.ev(`${BOX}.value`));
                    c5h.is("the pasted file has its copy there", copied, copied);
                    c5h.eq("it went to that machine", went, [[MACHINE, "shot.png", "eA=="]]);
                    rec("5h. The box keeps a draft, takes a letter typed off it, and copies a file there", c5h, { went });

                    // emptied, here and for the store the app keeps
                    await agentPage(
                        h,
                        `const W = await mod("app/view/agents/wakingstore.ts");
                        const A = await mod("app/view/agents/composerattachments.ts");
                        const box = ${q(`peer:${MACHINE}:${id("notes")}`)};
                        W.setWakeDraft(box, "");
                        A.clearDraftAttachments(box);
                        window.__peerActs = [];
                        window.__peerSaid = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: "Line " + i + ".\\n\\nMore of it.", ts: 500 + i }));
                        return true;`
                    );
                    await say(h, { agents: roster({ notes: "working", turnts: 8 }) });
                    const stopShown = await until(`document.querySelector("[data-peer-stop]") != null`, 3000);
                    await shot("5i-stop");
                    await click(h, "[data-peer-stop]");
                    await until(`window.__peerActs.length === 1`, 3000);
                    await h.ev(`document.activeElement?.blur?.(); true`);
                    await press("Escape", "Escape", 27);
                    await until(`window.__peerActs.length === 2`, 3000);
                    const stops = await h.ev(`window.__peerActs.map((d) => d.act + " " + d.tab)`);
                    const stayed = await h.ev(`${NOTES} != null`);
                    await say(h, { agents: roster({ notes: "idle", turnts: 9 }) });
                    await until(`${NOTES}?.textContent.includes("Line 39.")`, 4000);
                    await polishNap(300);
                    await h.ev(`${PANE}.scrollTop = Math.round(${PANE}.scrollHeight / 3); true`);
                    const jumpShown = await until(`document.querySelector("[data-peer-jump]") != null`, 3000);
                    await polishNap(300);
                    await shot("5i-jump");
                    await click(h, "[data-peer-jump]");
                    const atEnd = await until(`${PANE}.scrollHeight - ${PANE}.scrollTop - ${PANE}.clientHeight < 4 && document.querySelector("[data-peer-jump]") == null`, 4000);
                    const c5i = checks();
                    c5i.is("Stop stands for Send while the agent works and the box is empty", stopShown, stopShown);
                    c5i.eq("the press and Esc each stop it there", stops, [`stop ${id("notes")}`, `stop ${id("notes")}`]);
                    c5i.is("Esc left the page open", stayed, stayed);
                    c5i.is("read from above the end, the page offers ↓", jumpShown, jumpShown);
                    c5i.is("which goes to the newest message, and goes", atEnd, atEnd);
                    rec("5i. Stop, Esc and ↓ work as in Chat", c5i, { stops });

                    await say(h, { live: false, err: `${MACHINE} could not be reached` });
                    const alert = await until(`document.querySelector("[data-peer-alert]") != null`, 4000);
                    await polishNap(400);
                    await shot("6-offline");
                    const c6 = checks();
                    c6.is("the page stays and says the machine is out of reach", alert, alert);
                    c6.is("the block offers to try again", await h.ev(`document.querySelector('[data-peer-unreachable="${MACHINE}"]') != null`), "unreachable");
                    rec("6. A machine that goes quiet leaves the page up and says so", c6, {});
                } catch (e) {
                    steps.push({ step: "the scenario ran to its end", ok: false, detail: String(e?.message ?? e) });
                }
                return steps;
            },
            async teardown(h, ctx) {
                try {
                    for (const k of LS_KEYS) {
                        const prev = ctx.prev?.[k];
                        await h.ev(prev == null ? `localStorage.removeItem(${q(k)})` : `localStorage.setItem(${q(k)}, ${q(prev)})`);
                    }
                    // the reload drops the stand-ins and the fixture machine with the rest of the page's state
                    await kit.ahReload(h);
                    await h.goto("cockpit");
                } catch (e) {
                    console.error(`${NAME} teardown: ${e?.message ?? e}`);
                }
            },
        },
    ];
}
