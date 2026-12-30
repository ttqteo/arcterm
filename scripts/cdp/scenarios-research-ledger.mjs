// research-ledger and research-window: a project's experiment ledger (.arc/research.yaml) and its paper check
// (docs/superpowers/specs/2026-12-29-research-hub-design.md). research-ledger drives the Agent panel's File tab, the
// project's Overview card, Code and Code's side column; research-window is a host: true scenario for a file window.
//
// The fixture is a temp git repo, registered as a project, with a fixture agent (a made-up block id, its cwd read from a
// one-line transcript) working in it: a preregistration with numbered headings and bold numbered parts, an HTML paper with
// entities, a .tex paper that loads a second file, and a ledger with a signed entry whose three questions differ (12.41),
// an unsigned one (12.40), a pending signed one (12.42), a draft (13.1), one in error (12.30), a limit put on another
// entry and a register with one heading left out (12.39). The signing commit comes before the result's.
//
// The paper check never calls a model: research-check-stub.json in the app's data dir stands in for the session, written
// before each check and removed in teardown. A state the backend cannot be put in on cue (loading, read-failed,
// start-refused, ignore-failed) replaces that one command in the page with stubRpc and puts it back with unstubRpc.
//
// Steps of research-ledger, in order: loading, ledger, keys, unsigned, pending, entry-error, rule-open, rule-changed,
// limit-from, register-problem, edited, read-failed, broken, empty, missing, never, start-refused, checking, stopped,
// reported, open-in-paper, ignore, ignore-failed, stale, board, clean, paper-missing, failed, many-papers, source,
// diff-switch, narrow, wide, card, card-broken, no-card, code, code-side. research-window: window, window-check,
// window-open-in-paper. `board` is the shot to hold against the prototype.
//
// The hooks it reads (data-ledger-*, data-paper-*, data-research-card-*) are set in frontend/app/view/research/*.tsx and
// frontend/app/view/agents/projectresearchcard.tsx.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";
import { attachByUrl, waitFor } from "./attach.mjs";
import { checks } from "./checks.mjs";
import { rejectStub, stubRpc, unstubRpc } from "./council/fixtures.mjs";

const NAME = "research-ledger";
const WINDOW_NAME = "research-window";
const PROJECT = "verify-research";
const OTHER_PROJECT = "verify-research-none";
const AGENT = "fx-research";
const BLOCK = "fx-blk-research";
const WAIT_MS = 15_000;
// an edit on disk is seen at the next 2 s poll
const POLL_MS = 8_000;
const VIEWPORT = { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false };
const FILES_PX = 780;
const WIDE_VIEWPORT = { ...VIEWPORT, width: 2200 };
const WIDE_PX = 1200;
// `board` alone: tall enough for both of 12.41's sentences, the width as it is
const TALL_VIEWPORT = { ...VIEWPORT, height: 1700 };

const LEDGER_REL = ".arc/research.yaml";
const PREREG_REL = "results/study/PREREG.md";
const PAPER = "paper.html";
const TEX = "main.tex";

const Q_RULE = "Một câu đạt khi p không quá 0,05 ở cả hai cách tính";
const Q_ALLOWED = "với bộ dữ liệu thứ hai, chưa thấy cách xếp mới trả lời đúng nhiều câu hơn cách cũ";
const LIMIT_41 = "Phải ghi rõ là chỉ thấy ở bộ A";
const OVERCLAIM = "Cách xếp mới trả lời đúng nhiều câu hơn cách cũ ở mọi bộ dữ liệu đã thử.";
const FINE = "Với bộ dữ liệu thứ hai, chưa thấy cách xếp mới trả lời đúng nhiều câu hơn cách cũ (61 và 58 câu).";
const OVERCLAIM_LINE = 6;

// ---- the fixture ------------------------------------------------------------------------------------------------------

const SECTION = (n, title, parts) => `### ${n} ${title}\n\n${parts.join("\n\n")}\n`;

const prereg = ({ result = false, threshold = "0,05" } = {}) => {
    const parts41 = [
        "**1.** Câu hỏi: cách xếp mới so với cách cũ, trên 80 câu để dành.",
        `**6.** Một câu đạt khi p không quá ${threshold} ở cả hai cách tính. Được viết: ${Q_ALLOWED}.\n\n| Cách tính | Ngưỡng |\n|---|---|\n| Dấu | ${threshold} |\n| Hoán vị | ${threshold} |`,
        "**11.** Không được viết: cách xếp mới tốt hơn cách cũ mà không nói là chỉ ở bộ A.",
    ];
    if (result) {
        const lines = Array.from({ length: 11 }, (_, i) => `- Ghi chú kết quả ${i + 1}: đã đối chiếu với tệp kết quả.`);
        parts41.push(`**22.** Kết quả: cách xếp mới được 61 và 58 câu, p 0,31 và 0,27.\n${lines.join("\n")}`);
    }
    return [
        "# Preregistration",
        "",
        SECTION("12.30", "Bản đầu của cách xếp", ["**1.** Bản đầu hơn bản gốc trên câu phát triển."]),
        SECTION("12.39", "Đo thử ngưỡng", ["**1.** Một phép đo chưa vào sổ."]),
        SECTION("12.40", "Đo trên bộ A", ["**1.** Cách xếp mới trên bộ A."]),
        SECTION("12.41", "Đo lại với bộ dữ liệu thứ hai", ["> Chữ ký.", ...parts41]),
        SECTION("12.42", "Đo chi phí", ["**1.** Đạt khi chi phí không quá hai lần cách cũ."]),
    ].join("\n");
};

const paperHtml = (extra = "") =>
    [
        "<!doctype html>",
        '<html lang="vi"><head><meta charset="utf-8"><title>Bản nháp</title></head><body>',
        "<h1>Đánh giá cách xếp hạng</h1>",
        "<h2>Kết quả</h2>",
        "<p>Chúng tôi đo trên hai bộ dữ liệu.</p>",
        `<p>${OVERCLAIM}</p>`,
        `<p>${FINE.replace("(61 và 58 câu)", "&#8239;(61 v&#224; 58 câu)")}</p>`,
        "<p>Bảng 3 ghi chi phí mỗi câu &amp; số lượt gọi.</p>",
        extra,
        "</body></html>",
        "",
    ].join("\n");

const yamlString = (s) => JSON.stringify(s);

// the ledger file's text. opts.papers lists the papers, opts.titles renames entries, opts.badRegister adds a register
// naming no file
export function ledgerYaml(ctx, opts = {}) {
    const { papers = [PAPER], titles = {}, badRegister = false } = opts;
    const ptr = (section, part) => `{ file: ${PREREG_REL}, section: "${section}", part: "${part}" }`;
    const title = (id, fallback) => yamlString(titles[id] ?? fallback);
    return [
        "experiments:",
        '  - id: "12.41"',
        `    title: ${title("12.41", "Đo lại với bộ dữ liệu thứ hai: bộ B, 80 câu để dành")}`,
        "    questions:",
        "      - ask: Cách xếp mới so với cách cũ",
        "        result: not_met",
        "        numbers: 61 và 58 câu, p 0,31 và 0,27",
        `        rule: ${yamlString(Q_RULE)}`,
        `        allowed: ${yamlString(Q_ALLOWED)}`,
        "      - { ask: Cách cũ chạy ba lượt, result: described }",
        "      - { ask: Chi phí mỗi câu không quá hai lần, result: met }",
        "    limits:",
        `      - { text: ${yamlString(LIMIT_41)}, applies_to: ["12.40"] }`,
        '      - "Mới có hai bộ dữ liệu"',
        `    conclusion: ${ptr("12.41", "22")}`,
        `    signed: ${ctx.signed}`,
        "    rule:",
        `      - ${ptr("12.41", "1")}`,
        `      - ${ptr("12.41", "6")}`,
        `    forbidden: ${ptr("12.41", "11")}`,
        "    results: results/reserved_b.json",
        "    labels: local/handoff/labels_1241.json",
        '    read_on: "2026-12-28 09:33"',
        '  - id: "12.40"',
        `    title: ${title("12.40", "Đo trên bộ A")}`,
        "    questions: [{ ask: Cách xếp mới trên bộ A, result: met }]",
        '    limits: ["Chỉ trên 60 câu phát triển"]',
        `    conclusion: { commit: ${ctx.conclusion} }`,
        '    read_on: "2026-12-24"',
        '  - id: "12.42"',
        `    title: ${title("12.42", "Đo chi phí")}`,
        "    questions: [{ ask: Chi phí không quá hai lần, result: pending }]",
        `    signed: ${ctx.signed}`,
        `    rule: ${ptr("12.42", "1")}`,
        '  - id: "13.1"',
        `    title: ${title("13.1", "Bản nháp: đo trên câu khó")}`,
        "    questions: [{ ask: Câu khó có hơn không, result: pending }]",
        '  - id: "12.30"',
        `    title: ${title("12.30", "Bản đầu của cách xếp")}`,
        "    questions: [{ ask: Bản đầu hơn bản gốc, result: not_met }]",
        '    limits: ["Chỉ trên câu phát triển"]',
        `    conclusion: ${ptr("12.30", "1")}`,
        "    signed: deadbeef",
        `    rule: ${ptr("12.30", "1")}`,
        '    read_on: "2026-12-18"',
        `papers: [${papers.join(", ")}]`,
        "registers:",
        `  - { file: ${PREREG_REL}, heading: '^### (12\\.\\d+)' }`,
        ...(badRegister ? ["  - { file: nope.md, heading: '^### (\\d+)' }"] : []),
        "",
    ].join("\n");
}

// The repo's commits: the signed rules, then the result, then a commit whose message is 12.40's conclusion, then the
// ledger. Dated, so the list's days and the signing line do not follow the clock
export function seed(base) {
    const repo = join(base, "repo");
    mkdirSync(repo, { recursive: true });
    const put = (rel, data) => {
        mkdirSync(dirname(join(repo, rel)), { recursive: true });
        writeFileSync(join(repo, rel), data);
    };
    const git = (date, ...args) =>
        execFileSync("git", ["-C", repo, "-c", "user.email=v@v", "-c", "user.name=v", "-c", "core.autocrlf=false", ...args], {
            stdio: "pipe",
            encoding: "utf8",
            env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
        }).trim();
    const commit = (date, message, ...extra) => {
        git(date, "add", "-A");
        git(date, "commit", "-q", ...extra, "-m", message);
        return git(date, "rev-parse", "--short=9", "HEAD");
    };
    git("", "init", "-q", "--initial-branch=main");
    put("README.md", "# research fixture\n");
    put(PREREG_REL, prereg());
    put(PAPER, paperHtml());
    put(TEX, "\\documentclass{article}\n\\begin{document}\n\\input{numbers}\nWe measured two models.\n\\end{document}\n");
    put("numbers.tex", "\\newcommand{\\cases}{80}\n");
    put("notes.txt", "not a paper\n");
    put("results/reserved_b.json", '{ "cases": 80 }\n');
    const signed = commit("2026-12-20T10:00:00+07:00", "sign the rules of 12.41 and 12.42");
    put(PREREG_REL, prereg({ result: true }));
    commit("2026-12-26T09:00:00+07:00", "12.41: the result");
    const conclusion = commit("2026-12-23T09:00:00+07:00", "12.40: the new ranking answers more questions than the old one\n\nSeen on dataset A, on 60 development questions.", "--allow-empty");
    const ctx = { repo, signed, conclusion };
    put(LEDGER_REL, ledgerYaml(ctx));
    commit("2026-12-28T09:00:00+07:00", "the ledger");
    return ctx;
}

// what the stubbed session answers for PAPER. t3 is 12.41's limit about set A: texts are numbered in the order of the
// prompt (check.go checkPrompt), 12.41 first with its rule quote, its allowed sentence, then that limit
export const REPLY = JSON.stringify({
    reported: [
        { quote: OVERCLAIM, entry: "12.40", breaks: "t3", missing: "Chưa ghi là chỉ thấy ở bộ A." },
        { quote: "Câu này không có trong bài báo.", entry: "12.41", breaks: "t3", missing: "Không tìm thấy." },
    ],
    fine: [{ quote: FINE, entry: "12.41" }],
});
const CLEAN_REPLY = JSON.stringify({ reported: [], fine: [] });

// ---- the harness ------------------------------------------------------------------------------------------------------

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const ASIDE = `document.querySelector('aside[aria-label="Agent details"]')`;
// the element under a host hook that holds the view
const TAB = `${ASIDE}?.querySelector("[data-file-ledger]")`;
const CODE = `document.querySelector("[data-code-ledger]")`;
const SIDE = `document.querySelector("[data-code-side-ledger]")`;
const WIN = `document.querySelector("[data-file-window-body] [data-file-ledger]")`;
const CARD = `document.querySelector("[data-research-card]")`;

// everything a step reads of the view under `host`, null while it is not on the page
const probeJs = (host) => `(() => {
    const root = ${host}?.querySelector("[data-ledger]");
    if (!root) return null;
    const text = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const all = (sel) => [...root.querySelectorAll(sel)];
    const detail = root.querySelector("[data-ledger-detail]");
    return {
        state: root.getAttribute("data-ledger-state"),
        skeleton: !!root.querySelector('[aria-label="Reading the ledger"]'),
        parse: text(root.querySelector("[data-ledger-error]")),
        readError: text(root.querySelector("[data-ledger-read-error]")),
        all: text(root),
        rows: all("[data-ledger-row]").map((r) => ({
            id: r.getAttribute("data-ledger-row"),
            state: r.getAttribute("data-ledger-row-state"),
            status: text(r.querySelector("[data-ledger-row-status]")),
            selected: r.getAttribute("aria-selected") === "true",
            title: text(r),
        })),
        gaps: all("[data-ledger-gap]").map(text),
        problems: all("[data-ledger-problem]").map(text),
        detail: detail?.getAttribute("data-ledger-detail") ?? null,
        ruleCheck: root.querySelector("[data-ledger-rule-check]")?.getAttribute("data-ledger-rule-check") ?? null,
        ruleCheckText: text(root.querySelector("[data-ledger-rule-check]")),
        detailText: text(detail),
        results: all("[data-ledger-question]").map((q) => q.getAttribute("data-ledger-result")),
        quoted: all("[data-ledger-quoted-rule]").map(text),
        allowed: all("[data-ledger-allowed]").map(text),
        forbidden: all("[data-ledger-forbidden]").map(text),
        limits: all("[data-ledger-limit]").map((l) => ({ text: text(l), from: l.getAttribute("data-ledger-limit-from") })),
        ruleTexts: all("[data-ledger-rule-text]").map((r) => ({ kind: r.getAttribute("data-ledger-rule-text"), text: text(r) })),
        conclusion: text(root.querySelector("[data-ledger-conclusion]")),
        conclusionToggle: text(root.querySelector("[data-ledger-conclusion-toggle]")),
        entryErrors: all("[data-ledger-entry-error]").map(text),
        links: all("[data-ledger-link]").map((l) => ({
            kind: l.getAttribute("data-ledger-link"),
            missing: l.hasAttribute("data-ledger-link-missing"),
            text: text(l),
        })),
        papers: all("[data-paper-check]").map((p) => ({
            path: p.getAttribute("data-paper-check"),
            state: p.getAttribute("data-paper-check-state"),
            stale: p.hasAttribute("data-paper-check-stale"),
            text: text(p),
            run: text(p.querySelector("[data-paper-check-run]")),
            stop: !!p.querySelector("[data-paper-check-stop]"),
            notes: [...p.querySelectorAll("[data-paper-check-note]")].map(text),
            refused: text(p.querySelector("[data-paper-check-refused]")),
        })),
        sentences: all("[data-paper-sentence]").map((s) => ({
            kind: s.getAttribute("data-paper-sentence-kind"),
            text: text(s),
            error: text(s.querySelector("[data-paper-sentence-error]")),
        })),
        ignoredToggle: text(root.querySelector("[data-paper-ignored-toggle]")),
    };
})()`;

const probe = (page, host) => page.ev(probeJs(host));
async function until(page, host, condition, ms = WAIT_MS) {
    const ok = await waitFor(page.ev, `(() => { const s = ${probeJs(host)}; return !!s && (${condition}); })()`, ms, 250);
    return { ok, s: await probe(page, host) };
}
const shown = (page, host, ms) => until(page, host, `s.state === "shown"`, ms);

async function mouse(page, type, x, y, extra = {}) {
    await page.cdp("Input.dispatchMouseEvent", { type, x, y, ...extra });
}
// a real click in the middle of the element `expr` names, false when it is not on the page
async function click(page, expr) {
    const at = await page.ev(`(() => {
        const el = ${expr};
        if (!el) return null;
        el.scrollIntoView({ block: "center", inline: "nearest" });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (at == null) return false;
    await mouse(page, "mousePressed", at.x, at.y, { button: "left", buttons: 1, clickCount: 1 });
    await mouse(page, "mouseReleased", at.x, at.y, { button: "left", buttons: 0, clickCount: 1 });
    await sleep(350); // a disclosure's reveal
    return true;
}
// the click must find its element: a step that cannot click says so
async function press(page, expr) {
    if (!(await click(page, expr))) throw new Error(`nothing to click: ${expr}`);
}
const inView = (host, selector) => `${host}?.querySelector(${JSON.stringify(selector)})`;
const row = (host, id) => inView(host, `[data-ledger-row="${id}"]`);
async function select(page, host, id) {
    await press(page, row(host, id));
    return until(page, host, `s.detail === ${JSON.stringify(id)}`);
}
async function key(page, name, vk) {
    const e = { key: name, code: name, windowsVirtualKeyCode: vk };
    await page.cdp("Input.dispatchKeyEvent", { type: "rawKeyDown", ...e });
    await page.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...e });
    await sleep(250);
}
// the caret's line in the visible editor under `scope`, the Code side column's left out; null while there is none
const caretLine = (scope) =>
    `(() => {
        const found = [...(${scope}?.querySelectorAll(".monaco-editor .active-line-number") ?? [])]
            .find((n) => n.offsetParent != null && !n.closest("[data-code-side]"));
        return found ? Number(found.textContent.trim()) : null;
    })()`;
async function onLine(page, scope, line, ms = 20_000) {
    const ok = await waitFor(page.ev, `${caretLine(scope)} === ${line}`, ms, 250);
    return { ok, got: await page.ev(caretLine(scope)) };
}
const codeMode = (mode) => `document.querySelector('[data-code-view-mode="${mode}"]')?.getAttribute("aria-pressed") === "true"`;
const tabView = (mode) => `${ASIDE}?.querySelector('[data-file-view="${mode}"]')`;
const paperRow = (host, path) => inView(host, `[data-paper-check="${path}"]`);
const paperOf = (s, path) => s?.papers.find((p) => p.path === path);
const paperState = (page, host, path, state, ms) =>
    until(page, host, `s.papers.some((p) => p.path === ${JSON.stringify(path)} && p.state === ${JSON.stringify(state)})`, ms);
const runCheck = (page, host, path) => press(page, `${paperRow(host, path)}?.querySelector("[data-paper-check-run]")`);

const writeStub = (ctx, stub) => writeFileSync(ctx.stubFile, JSON.stringify(stub));

// one step: its checks, its shot (of `page`), and a throw as a failed check
const stepper = (h, name, steps) => async (stepName, fn, page = () => h) => {
    const c = checks();
    let detail = null;
    try {
        detail = await fn(c);
    } catch (e) {
        c.is("the step ran to the end", false, String(e?.message ?? e));
    }
    try {
        await page()?.shot(`cdp-shots/${name}-${stepName}.png`);
    } catch (e) {
        c.is("the step's shot was taken", false, String(e?.message ?? e));
    }
    steps.push({ step: stepName, ok: c.ok, detail: JSON.stringify(detail) ?? null, checks: c.list });
};

// what runs between two steps: a throw is a failed step naming what was being done, and the run goes on
const betweenSteps = (steps) => async (what, fn) => {
    try {
        await fn();
    } catch (e) {
        const error = String(e?.message ?? e);
        const c = checks();
        c.is(what, false, error);
        steps.push({ step: what, ok: false, detail: JSON.stringify(error), checks: c.list });
    }
};

const teardownStep = (name) => async (what, fn) => {
    try {
        await fn();
    } catch (e) {
        console.error(`${name} teardown: ${what} failed: ${e?.message ?? e}`);
    }
};

async function removeProject(h, name, repo) {
    await h.rpc("deleteproject", { name });
    // deleteproject leaves the channel createproject made, so that goes too
    const norm = (p) => (p || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
    for (const c of ((await h.rpc("getchannels", null))?.channels ?? []).filter((c) => norm(c.projectpath) === norm(repo))) {
        await h.rpc("deletechannel", { channelid: c.oid });
    }
}

const removeBase = (base) => rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });

// ---- the scenarios ----------------------------------------------------------------------------------------------------

export default function (kit) {
    const { waitForProjectInConfig, UI_ROUTE } = kit;

    const openInTab = (h, ctx, rel, extra = {}) =>
        AC.agentPage(
            h,
            `const store = await mod("app/view/agents/agentrailstore.ts");
            store.openFileInPanel(agentsModel(), ${JSON.stringify(AGENT)}, ${JSON.stringify({ abs: join(ctx.repo, rel), root: ctx.repo, ...extra })});
            return true;`
        );
    const openInCode = (h, ctx, rel) => h.rpc("eventpublish", { event: "openfile", data: { path: join(ctx.repo, rel) } });
    const overview = (h, name) =>
        AC.agentPage(h, `const center = await mod("app/view/agents/agentcenter.ts"); center.showProjectOverview(${JSON.stringify(name)}, agentsModel()); return true;`);
    const setRail = (h, body) =>
        AC.agentPage(h, `const rail = await mod("app/view/agents/agentrailstore.ts"); ${body}`);
    const treeShown = (h, on) => setRail(h, `globalStore.set(rail.railFilesTreeAtom, ${on}); return true;`);
    const filesWidth = (h, px) => setRail(h, `globalStore.set(rail.railFilesWidthAtom, ${px}); return true;`);

    const ledgerScenario = {
        name: NAME,
        surface: "agent",
        async arrange(h) {
            const base = mkdtempSync(join(tmpdir(), "vrl-"));
            const ctx = { base, projects: [], stubFile: null };
            try {
                Object.assign(ctx, seed(base));
                const other = join(base, "other");
                mkdirSync(other);
                writeFileSync(join(other, "README.md"), "# no ledger here\n");
                const transcript = join(base, "research.jsonl");
                const prompt = { type: "user", message: { role: "user", content: [{ type: "text", text: "keep the ledger" }] } };
                writeFileSync(transcript, JSON.stringify({ cwd: ctx.repo, ...prompt }) + "\n");
                ctx.stubFile = join((await h.rpc("waveinfo", null)).datadir, "research-check-stub.json");
                for (const [name, path] of [[PROJECT, ctx.repo], [OTHER_PROJECT, other]]) {
                    await h.rpc("deleteproject", { name }).catch(() => {});
                    await h.rpc("createproject", { name, path });
                    ctx.projects.push({ name, path });
                    await waitForProjectInConfig(h, name);
                }
                await h.cdp("Emulation.setDeviceMetricsOverride", VIEWPORT);
                ctx.emulated = true;
                await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
                await AC.setRoster(h, [
                    {
                        id: AGENT,
                        name: "research agent",
                        blockId: BLOCK,
                        transcriptPath: transcript,
                        project: PROJECT,
                        task: "keep the ledger",
                        state: "idle",
                        agent: "claude",
                        model: "opus",
                        idleSince: Date.now() - 60_000,
                    },
                ]);
                ctx.rosterSet = true;
                await h.goto("agent");
                if (!(await waitFor(h.ev, `!!document.querySelector('[data-agent-terminal="${AGENT}"]')`, WAIT_MS, 200))) {
                    throw new Error("the fixture agent never showed its terminal");
                }
                await h.rpc("uireveal", { address: `agent:${AGENT}` }, UI_ROUTE);
                Object.assign(
                    ctx,
                    await AC.agentPage(
                        h,
                        `const rail = await mod("app/view/agents/agentrailstore.ts");
                        const { railVisibleAtom } = await mod("app/view/agents/railstore.ts");
                        const code = await mod("app/view/code/codestore.ts");
                        const prev = {
                            prevTree: globalStore.get(rail.railFilesTreeAtom),
                            prevWidth: globalStore.get(rail.railFilesWidthAtom),
                            prevProject: globalStore.get(code.codeProjectAtom) ?? null,
                        };
                        globalStore.set(rail.railFilesTreeAtom, false);
                        globalStore.set(rail.railFilesWidthAtom, ${FILES_PX});
                        globalStore.set(railVisibleAtom, true);
                        return prev;`
                    )
                );
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },
        async assert(h, ctx) {
            const steps = [];
            if (ctx.arrangeError != null) {
                return [{ step: "0. the fixture repo, its projects and the agent", ok: false, detail: ctx.arrangeError }];
            }
            const step = stepper(h, NAME, steps);
            const between = betweenSteps(steps);
            const ledgerFile = join(ctx.repo, LEDGER_REL);
            const put = (rel, data) => writeFileSync(join(ctx.repo, rel), data);
            const putLedger = (opts) => put(LEDGER_REL, ledgerYaml(ctx, opts));
            const rowsDone = `s.rows.length === 5`;

            await step("loading", async (c) => {
                await stubRpc(h, ["ResearchLedgerCommand"], { ResearchLedgerCommand: { pending: true } });
                await openInTab(h, ctx, LEDGER_REL);
                const { ok, s } = await until(h, TAB, `s.state === "loading" && s.skeleton`);
                c.is("the view reads loading with its skeleton while the read is held", ok, s);
                c.eq("and no row yet", s?.rows.length, 0);
                return s?.state;
            });
            // the held read is settled before the stand-in goes, or the view waits on it for ever
            await between("settle the held read", () => rejectStub(h, "ResearchLedgerCommand", "held for the loading step"));
            await between("put the ledger command back", () => unstubRpc(h));

            await step("ledger", async (c) => {
                const { ok, s } = await until(h, TAB, `s.state === "shown" && ${rowsDone} && s.detail === "12.41" && !s.readError`);
                c.is("the ledger is shown with 12.41 selected", ok, s);
                c.eq("the rows, newest day first", s.rows.map((r) => r.id), ["12.41", "12.40", "12.42", "12.30", "13.1"]);
                c.eq("the gap line", s.gaps, ["12.39 is in PREREG.md but not in the ledger"]);
                c.eq("three questions", s.results, ["not_met", "described", "met"]);
                c.eq("the quoted rule", s.quoted, [Q_RULE]);
                c.has("what may be written", s.allowed.join(), Q_ALLOWED);
                c.has("what must not be", s.forbidden.join(), "Không được viết");
                c.eq("its own limits", s.limits.map((l) => l.from), [null, null]);
                c.eq("the rule is unchanged", s.ruleCheck, "unchanged");
                c.is(
                    "the results link, and a label file not on this machine",
                    s.links.length === 2 && !s.links[0].missing && s.links[1].missing && s.links[1].text.includes("not on this machine"),
                    s.links
                );
                c.eq("nothing checked yet", paperOf(s, PAPER)?.state, "never");
                c.eq(
                    "the switch is in words",
                    await h.ev(`[...${ASIDE}.querySelectorAll("[data-file-view]")].map((b) => b.textContent.trim())`),
                    ["Ledger", "Source"]
                );
                return s.rows.map((r) => `${r.id} ${r.status}`);
            });

            await step("keys", async (c) => {
                await select(h, TAB, "12.41");
                c.is("the list takes focus", await h.ev(`(() => { const l = ${inView(TAB, '[role="listbox"]')}; l?.focus(); return document.activeElement === l; })()`));
                const seen = [];
                for (const [name, vk, id] of [["ArrowDown", 40, "12.40"], ["ArrowUp", 38, "12.41"], ["End", 35, "13.1"], ["Home", 36, "12.41"]]) {
                    await key(h, name, vk);
                    const { ok, s } = await until(h, TAB, `s.detail === ${JSON.stringify(id)} && s.rows.some((r) => r.id === ${JSON.stringify(id)} && r.selected)`, 5000);
                    c.is(`${name} selects ${id} and the detail follows`, ok, s?.detail);
                    seen.push(s?.detail);
                }
                // the ring shows on the shot
                await key(h, "ArrowDown", 40);
                return seen;
            });

            await step("unsigned", async (c) => {
                const { s } = await select(h, TAB, "12.40");
                c.eq("the check", s.ruleCheck, "unsigned");
                c.eq("its words", s.ruleCheckText, "Limits written after the result was seen");
                c.has("the conclusion is the commit's message", s.conclusion, "Seen on dataset A");
                return s.detail;
            });

            await step("pending", async (c) => {
                const signed = (await select(h, TAB, "12.42")).s;
                c.eq("a signed one says it is signed with no result", signed.rows.find((r) => r.id === "12.42")?.status, "Signed, no result yet");
                c.has("under its title too", signed.detailText, "Signed, no result yet");
                const draft = (await select(h, TAB, "13.1")).s;
                c.eq("a draft says so", draft.rows.find((r) => r.id === "13.1")?.status, "Draft, no result yet");
                c.eq("its check", draft.ruleCheck, "draft");
                await select(h, TAB, "12.42");
                return [signed.ruleCheck, draft.ruleCheck];
            });

            await step("entry-error", async (c) => {
                const { s } = await select(h, TAB, "12.30");
                c.eq("the row says it has an error", s.rows.find((r) => r.id === "12.30")?.state, "error");
                c.eq("the other rows still read", s.rows.filter((r) => r.state !== "error").length, 4);
                const errors = s.entryErrors.join(" ");
                c.has("the error names the commit", errors, "there is no commit deadbeef in this repository");
                c.is("and shows no git command", !errors.includes("git log"), errors);
                c.eq("the rule could not be compared", s.ruleCheck, "unknown");
                c.eq("and says so", s.ruleCheckText, "The signed rule could not be compared");
                c.is("and not that its limits came after", !s.detailText.includes("Limits written after"), s.detailText);
                return s.entryErrors;
            });

            await step("rule-open", async (c) => {
                await select(h, TAB, "12.41");
                await press(h, inView(TAB, "[data-ledger-rule-toggle]"));
                const open = await until(h, TAB, `s.ruleTexts.length === 1`);
                c.is("the whole rule opens", open.ok && open.s.ruleTexts[0].kind === "signed", open.s?.ruleTexts);
                c.has("with its table", open.s?.ruleTexts[0]?.text, "Dấu");
                c.eq("the conclusion is folded", open.s?.conclusionToggle, "Show all");
                await press(h, inView(TAB, "[data-ledger-conclusion-toggle]"));
                const whole = await until(h, TAB, `s.conclusionToggle === "Show less" && s.conclusion.includes("kết quả 11")`);
                c.is("and opens to its last line", whole.ok, whole.s?.conclusion);
                return whole.s?.conclusionToggle;
            });

            await step("rule-changed", async (c) => {
                put(PREREG_REL, prereg({ result: true, threshold: "0,01" }));
                const { ok, s } = await until(h, TAB, `s.ruleCheck === "changed"`, POLL_MS);
                c.is("an edited preregistration reads as changed", ok, s?.ruleCheck);
                if (s.ruleTexts.length === 0) await press(h, inView(TAB, "[data-ledger-rule-toggle]"));
                const both = await until(h, TAB, `s.ruleTexts.length === 2`);
                c.eq("both texts", both.s?.ruleTexts.map((r) => r.kind), ["signed", "now"]);
                c.has("as signed", both.s?.ruleTexts[0]?.text, "0,05");
                c.has("as it is now", both.s?.ruleTexts[1]?.text, "0,01");
                return both.s?.ruleCheckText;
            });
            await between("put the preregistration back", async () => {
                put(PREREG_REL, prereg({ result: true }));
                await until(h, TAB, `s.ruleCheck === "unchanged"`, POLL_MS);
            });

            await step("limit-from", async (c) => {
                const { s } = await select(h, TAB, "12.40");
                const foreign = s.limits.filter((l) => l.from === "12.41");
                c.is("12.41's limit shows on 12.40, saying where it is from", foreign.length === 1 && foreign[0].text.includes(LIMIT_41), s.limits);
                await press(h, `${inView(TAB, '[data-ledger-limit-from="12.41"]')}?.querySelector("button")`);
                const to = await until(h, TAB, `s.detail === "12.41"`);
                c.is("pressed, it selects the entry that set it", to.ok, to.s?.detail);
                await select(h, TAB, "12.40");
                return s.limits;
            });

            await step("register-problem", async (c) => {
                putLedger({ badRegister: true });
                const { ok, s } = await until(h, TAB, `s.problems.length === 1`, POLL_MS);
                c.is("the register naming no file says so", ok && s.problems[0].includes("nope.md"), s?.problems);
                c.eq("the gap line stays", s?.gaps.length, 1);
                return s?.problems;
            });
            await between("take the bad register out", async () => {
                putLedger();
                await until(h, TAB, `s.problems.length === 0`, POLL_MS);
            });

            await step("edited", async (c) => {
                putLedger({ titles: { "12.40": "Đo trên bộ A, sửa trên đĩa" } });
                const { ok, s } = await until(h, TAB, `s.rows.some((r) => r.id === "12.40" && r.title.includes("sửa trên đĩa"))`, POLL_MS);
                c.is("the open ledger is read again", ok, s?.rows);
                return s?.rows.length;
            });
            await between("put the titles back", async () => {
                putLedger();
                await until(h, TAB, `!s.all.includes("sửa trên đĩa")`, POLL_MS);
            });

            await step("read-failed", async (c) => {
                // a view opened while the read fails
                await openInTab(h, ctx, "README.md");
                await stubRpc(h, ["ResearchLedgerCommand"], { ResearchLedgerCommand: { reject: "the store is busy" } });
                await openInTab(h, ctx, LEDGER_REL);
                const failed = await until(h, TAB, `s.state === "failed"`);
                c.is("a first read that fails says so", failed.ok && failed.s.readError.includes("the store is busy"), failed.s);
                c.eq("with no skeleton", failed.s?.skeleton, false);
                await h.shot(`cdp-shots/${NAME}-read-failed-first.png`);
                await unstubRpc(h);
                const back = await until(h, TAB, `s.state === "shown" && !s.readError`, POLL_MS);
                c.is("the ledger comes once the command is back", back.ok, back.s);
                // a read that fails over a ledger on show
                await stubRpc(h, ["ResearchLedgerCommand"], { ResearchLedgerCommand: { reject: "the store went away" } });
                const over = await until(h, TAB, `s.readError.includes("the store went away")`, POLL_MS);
                c.is("the ledger stays on show under the message", over.ok && over.s.state === "shown" && over.s.rows.length === 5, over.s);
                return over.s?.readError;
            });
            await between("put the ledger command back after the failed reads", () => unstubRpc(h));
            await between("wait for the read error to clear", () => until(h, TAB, `!s.readError`, POLL_MS));

            const brokenText = ledgerYaml(ctx).replace('\n    title: "Bản đầu của cách xếp"', '\n   title: "Bản đầu của cách xếp"');
            const brokenLine = brokenText.split("\n").findIndex((l) => l.startsWith("   title:")) + 1;
            await step("broken", async (c) => {
                c.is("the mistake is well below the top", brokenLine > 30, brokenLine);
                put(LEDGER_REL, brokenText);
                const { ok, s } = await until(h, TAB, `s.state === "broken"`, POLL_MS);
                c.is("a file that does not parse says so", ok, s);
                c.is("and names the line once", s?.parse?.startsWith(`Line ${brokenLine}: `) && !s.parse.includes("yaml:"), s?.parse);
                await h.shot(`cdp-shots/${NAME}-broken-message.png`);
                await press(h, `${TAB}?.querySelector("[data-ledger-error]")?.parentElement?.querySelector("button")`);
                const at = await onLine(h, ASIDE, brokenLine);
                c.is("Source opens at that line", at.ok, at.got);
                await press(h, tabView("preview"));
                return brokenLine;
            });
            await between("mend the broken ledger", async () => {
                putLedger();
                await until(h, TAB, `s.state === "shown"`, POLL_MS);
            });

            await step("empty", async (c) => {
                put(LEDGER_REL, `experiments: []\npapers: [${PAPER}]\n`);
                const { ok, s } = await until(h, TAB, `s.state === "empty"`, POLL_MS);
                c.is("a ledger with no experiments says so", ok && s.all.includes("No experiments yet"), s);
                return s?.all;
            });
            await between("put the experiments back", async () => {
                putLedger();
                await until(h, TAB, `s.state === "shown"`, POLL_MS);
            });

            await step("missing", async (c) => {
                unlinkSync(ledgerFile);
                const gone = await waitFor(h.ev, `!!${ASIDE}?.querySelector('[data-file-state="missing"]')`, POLL_MS, 250);
                c.is("a deleted file is the File tab's own missing block", gone);
                c.eq("and no ledger view", await probe(h, TAB), null);
                await h.shot(`cdp-shots/${NAME}-missing-block.png`);
                putLedger();
                const back = await shown(h, TAB, POLL_MS);
                c.is("written back, the ledger is there again", back.ok, back.s?.state);
                return back.s?.state;
            });

            await step("never", async (c) => {
                await select(h, TAB, "12.41");
                const s = await probe(h, TAB);
                const paper = paperOf(s, PAPER);
                c.eq("never checked", paper?.state, "never");
                c.eq("its button", paper?.run, "Check the paper");
                c.has("the entry says so", s.detailText, "The paper was not checked.");
                return paper?.text;
            });

            await step("start-refused", async (c) => {
                await stubRpc(h, ["ResearchCheckStartCommand"], { ResearchCheckStartCommand: { reject: "the ledger has no entry to check against" } });
                await runCheck(h, TAB, PAPER);
                const { ok, s } = await until(h, TAB, `s.papers.some((p) => p.refused)`);
                c.has("the message on that paper's line", paperOf(s, PAPER)?.refused, "no entry to check against");
                return ok && paperOf(s, PAPER)?.refused;
            });
            await between("put the check command back", () => unstubRpc(h));

            await step("checking", async (c) => {
                writeStub(ctx, { reply: REPLY, delayms: 120_000 });
                await runCheck(h, TAB, PAPER);
                const { ok, s } = await until(h, TAB, `s.papers.some((p) => p.state === "checking" && /, [1-9]\\d* s/.test(p.text))`);
                const paper = paperOf(s, PAPER);
                c.is("checking counts the seconds", ok, paper?.text);
                c.is("with Stop and no Check button", paper?.stop === true && paper.run === "", paper);
                c.eq("the refusal is gone", paper?.refused, "");
                return paper?.text;
            });

            await step("stopped", async (c) => {
                await press(h, `${paperRow(TAB, PAPER)}?.querySelector("[data-paper-check-stop]")`);
                const { ok, s } = await paperState(h, TAB, PAPER, "stopped");
                c.has("the check says it was stopped", paperOf(s, PAPER)?.text, "The check was stopped");
                c.is("and can run again", ok && paperOf(s, PAPER)?.run === "Check the paper", paperOf(s, PAPER));
                return paperOf(s, PAPER)?.text;
            });

            const reportedChecks = (c, s, under) => {
                const reported = s.sentences.filter((x) => x.kind === "reported");
                c.eq(`one reported sentence under ${under}`, reported.length, 1);
                c.has("the sentence", reported[0]?.text, OVERCLAIM);
                c.has("beside the limit it breaks", reported[0]?.text, "Limit of 12.41");
                c.has("with the limit's text", reported[0]?.text, LIMIT_41);
            };
            await step("reported", async (c) => {
                writeStub(ctx, { reply: REPLY, delayms: 500 });
                await runCheck(h, TAB, PAPER);
                const { ok, s } = await paperState(h, TAB, PAPER, "reported", 30_000);
                c.is("the check ends with a reported sentence", ok, paperOf(s, PAPER));
                const paper = paperOf(s, PAPER);
                c.has("counted once", paper?.text, "1 overclaim");
                c.hasAll("the left-out line and the entry not checked against", paper?.notes, [
                    "1 left out: not found in the paper",
                    "Not checked against 12.30: it has an error",
                ]);
                const here = await until(h, TAB, `s.sentences.length === 2`);
                reportedChecks(c, here.s, "12.41");
                c.eq("and a fine one under 12.41", here.s.sentences.filter((x) => x.kind === "fine").length, 1);
                reportedChecks(c, (await select(h, TAB, "12.40")).s, "12.40 too");
                await select(h, TAB, "12.41");
                return paper?.text;
            });

            await step("open-in-paper", async (c) => {
                await press(h, inView(TAB, "[data-paper-sentence-open]"));
                const at = await onLine(h, ASIDE, OVERCLAIM_LINE);
                c.is("Source at the sentence's line", at.ok, at.got);
                c.has("on the paper", await h.ev(`${ASIDE}.querySelector("[data-file-head]")?.textContent ?? ""`), PAPER);
                await h.shot(`cdp-shots/${NAME}-open-in-paper-source.png`);
                await press(h, `${ASIDE}.querySelector('[data-rail-file] button[aria-label="Back"]')`);
                const back = await shown(h, TAB);
                c.is("Back returns to the ledger", back.ok, back.s?.state);
                return at.got;
            });

            await step("ignore", async (c) => {
                await select(h, TAB, "12.41");
                await press(h, inView(TAB, "[data-paper-sentence-ignore]"));
                const gone = await until(h, TAB, `s.sentences.every((x) => x.kind === "fine") && !!s.ignoredToggle`);
                c.is("the sentence is gone from the list", gone.ok, gone.s?.sentences);
                c.has("and from the count", paperOf(gone.s, PAPER)?.text, "No sentence was reported");
                c.has("kept under the fold", gone.s?.ignoredToggle, "1 ignored");
                writeStub(ctx, { reply: REPLY, delayms: 3000 });
                await runCheck(h, TAB, PAPER);
                c.is("a second check runs", (await paperState(h, TAB, PAPER, "checking")).ok);
                const again = await paperState(h, TAB, PAPER, "clean", 30_000);
                c.is("it stays ignored after it", again.ok && !!again.s.ignoredToggle, paperOf(again.s, PAPER)?.text);
                await press(h, inView(TAB, "[data-paper-ignored-toggle]"));
                const open = await until(h, TAB, `s.sentences.some((x) => x.kind === "reported" && x.text.includes("Stop ignoring"))`);
                c.is("the fold lists it", open.ok, open.s?.sentences);
                await h.shot(`cdp-shots/${NAME}-ignore-unfolded.png`);
                await press(h, `[...${TAB}.querySelectorAll("[data-paper-sentence-ignore]")].find((b) => b.textContent.trim() === "Stop ignoring")`);
                const back = await paperState(h, TAB, PAPER, "reported");
                c.is("brought back", back.ok && paperOf(back.s, PAPER).text.includes("1 overclaim"), paperOf(back.s, PAPER)?.text);
                return paperOf(back.s, PAPER)?.text;
            });

            await step("ignore-failed", async (c) => {
                await stubRpc(h, ["ResearchIgnoreCommand"], { ResearchIgnoreCommand: { reject: "the disk is full" } });
                await press(h, inView(TAB, "[data-paper-sentence-ignore]"));
                const { ok, s } = await until(h, TAB, `s.sentences.some((x) => x.error)`);
                const failed = s?.sentences.find((x) => x.error);
                c.is("it says so", ok && failed.error.includes("the disk is full"), failed?.error);
                c.has("and the sentence stays", failed?.text, OVERCLAIM);
                return failed?.error;
            });
            await between("put the ignore command back", () => unstubRpc(h));

            await step("stale", async (c) => {
                put(PAPER, paperHtml("<p>Một đoạn mới thêm vào sau khi kiểm tra.</p>"));
                const { ok, s } = await until(h, TAB, `s.papers.some((p) => p.stale)`, POLL_MS);
                const paper = paperOf(s, PAPER);
                c.is("an edited paper is out of date", ok, paper);
                c.has("saying what changed", paper?.text, "Out of date: the paper changed after");
                return paper?.text;
            });

            // the list's and the detail's boxes, null while either is not on the page
            const boxes = `(() => {
                const list = ${inView(TAB, '[role="listbox"]')};
                const detail = ${inView(TAB, "[data-ledger-detail]")};
                if (!list || !detail) return null;
                const l = list.getBoundingClientRect();
                const d = detail.getBoundingClientRect();
                return { width: ${TAB}.getBoundingClientRect().width, listBottom: l.bottom, detailTop: d.top, listRight: l.right, detailLeft: d.left };
            })()`;
            // the panel wide enough for the list to stand beside the detail
            const widen = async () => {
                await h.cdp("Emulation.setDeviceMetricsOverride", WIDE_VIEWPORT);
                await filesWidth(h, WIDE_PX);
                return waitFor(h.ev, `(() => { const b = ${boxes}; return !!b && b.width > 1000 && b.listRight <= b.detailLeft + 1; })()`, 10_000, 200);
            };
            const toDetail = `${inView(TAB, "[data-ledger-detail]")}?.scrollIntoView({ block: "start" })`;
            const sentences = `[...(${TAB}?.querySelectorAll("[data-paper-sentence]") ?? [])]`;
            const sentencesInWindow = `(() => {
                const found = ${sentences};
                return found.length === 2 && found.every((el) => {
                    const r = el.getBoundingClientRect();
                    return r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight && r.right <= window.innerWidth;
                });
            })()`;

            // the strip of checks, against the view it shares with the list and the detail under it
            const stripBoxes = `(() => {
                const root = ${TAB}?.querySelector("[data-ledger]");
                const strip = root?.querySelector("[data-paper-check]")?.parentElement;
                const rest = strip?.nextElementSibling;
                if (!rest) return null;
                const height = (el) => el.getBoundingClientRect().height;
                return { view: height(root), rest: height(rest), scroll: strip.scrollHeight, client: strip.clientHeight };
            })()`;

            await step("board", async (c) => {
                const { s } = await select(h, TAB, "12.41");
                const paper = paperOf(s, PAPER);
                c.has("1 overclaim", paper?.text, "1 overclaim");
                c.is("out of date", paper?.stale === true, paper);
                c.eq("both sentences under 12.41", s.sentences.map((x) => x.kind), ["reported", "fine"]);
                try {
                    await widen();
                    await h.ev(toDetail);
                    await h.whatsnewShot(NAME, { selector: "[data-file-ledger]", pad: 0, size: { width: 1200, height: 600 } });
                } catch (e) {
                    console.log(`whatsnew shot ${NAME}: ${e.message}`);
                }
                await filesWidth(h, FILES_PX);
                await h.cdp("Emulation.setDeviceMetricsOverride", TALL_VIEWPORT);
                await h.ev(toDetail);
                const whole = await waitFor(h.ev, sentencesInWindow, 5000, 200);
                const at = `${sentences}.map((el) => { const r = el.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; })`;
                c.is("both sentences lie whole inside the window", whole, await h.ev(at));
                return paper?.text;
            });
            // the panel too, in case the step threw before it put it back
            await between("put the viewport back after board", async () => {
                await h.cdp("Emulation.setDeviceMetricsOverride", VIEWPORT);
                await filesWidth(h, FILES_PX);
            });

            await step("clean", async (c) => {
                putLedger({ papers: [PAPER, TEX] });
                await until(h, TAB, `s.papers.length === 2`, POLL_MS);
                writeStub(ctx, { reply: CLEAN_REPLY, delayms: 500 });
                await runCheck(h, TAB, TEX);
                const { ok, s } = await paperState(h, TAB, TEX, "clean", 30_000);
                const tex = paperOf(s, TEX);
                c.is("no sentence was reported", ok && tex.text.includes("No sentence was reported"), tex);
                c.hasAll("with the loaded file named", tex?.notes, ["Not checked: numbers"]);
                const strip = await h.ev(stripBoxes);
                c.is("two papers' lines do not scroll", !!strip && strip.scroll <= strip.client + 1, strip);
                return tex?.notes;
            });

            await step("paper-missing", async (c) => {
                putLedger({ papers: [PAPER, TEX, "gone.html", "notes.txt"] });
                const { ok, s } = await until(h, TAB, `s.papers.length === 4`, POLL_MS);
                c.eq("a listed paper that is not there", [paperOf(s, "gone.html")?.state, ok], ["unavailable", true]);
                c.has("says so", paperOf(s, "gone.html")?.text, "the file is missing");
                c.has("one of another kind says which it reads", paperOf(s, "notes.txt")?.text, "not .html, .htm, .tex or .md");
                c.eq("neither offers a check", [paperOf(s, "gone.html")?.run, paperOf(s, "notes.txt")?.run], ["", ""]);
                // px from each Check button's right edge to its own line's
                const gaps = await h.ev(`[...(${TAB}?.querySelectorAll("[data-paper-check-run]") ?? [])]
                    .map((b) => Math.round(b.closest("[data-paper-check]").getBoundingClientRect().right - b.getBoundingClientRect().right))`);
                c.is("each Check button ends at its line's right", gaps.length === 2 && gaps.every((g) => g >= 0 && g <= 24), gaps);
                return s?.papers.map((p) => p.state);
            });

            await step("failed", async (c) => {
                writeStub(ctx, { error: "the model was unavailable" });
                await runCheck(h, TAB, PAPER);
                const { ok, s } = await paperState(h, TAB, PAPER, "failed", 30_000);
                const paper = paperOf(s, PAPER);
                c.is("the check says it failed, and why", ok && paper.text.includes("the model was unavailable"), paper);
                c.has("the earlier result is kept", paper?.text, "1 overclaim");
                c.is("with its sentences", s.sentences.some((x) => x.kind === "reported"), s.sentences);
                return paper?.text;
            });

            const chapters = Array.from({ length: 8 }, (_, i) => `chapters/c${i + 1}.tex`);
            const fourPapers = [PAPER, TEX, "gone.html", "notes.txt"];
            await step("many-papers", async (c) => {
                mkdirSync(join(ctx.repo, "chapters"), { recursive: true });
                chapters.forEach((rel, i) => put(rel, `We measured two models in chapter ${i + 1}.\n`));
                putLedger({ papers: [PAPER, TEX, ...chapters] });
                const listed = await until(h, TAB, `s.papers.length === 10`, POLL_MS);
                c.is("ten papers are listed", listed.ok, listed.s?.papers.length);
                const halves = async (width) => {
                    const box = await h.ev(stripBoxes);
                    c.is(`${width}: the lines scroll`, !!box && box.scroll > box.client, box);
                    c.is(`${width}: the list and detail keep half of the view`, !!box && box.rest >= box.view / 2 - 1, box);
                };
                await halves("at 780px");
                await h.ev(`${TAB}?.style.setProperty("max-width", "500px")`);
                await waitFor(h.ev, `${TAB}?.getBoundingClientRect().width <= 501`, 5000, 200);
                await halves("at 500px");
                await h.ev(`${TAB}?.style.removeProperty("max-width")`);
                const last = chapters.at(-1);
                writeStub(ctx, { reply: CLEAN_REPLY, delayms: 500 });
                await runCheck(h, TAB, last);
                const { ok, s } = await paperState(h, TAB, last, "clean", 30_000);
                c.is("the last paper is reached and checked", ok, paperOf(s, last));
                return await h.ev(stripBoxes);
            });
            await between("put the four papers back after many-papers", async () => {
                // the step may have thrown with the view still narrowed
                await h.ev(`${TAB}?.style.removeProperty("max-width")`);
                putLedger({ papers: fourPapers });
                rmSync(join(ctx.repo, "chapters"), { recursive: true, force: true });
                await until(h, TAB, `s.papers.length === 4`, POLL_MS);
            });

            await step("source", async (c) => {
                await press(h, tabView("source"));
                const source = await waitFor(h.ev, `!!${ASIDE}.querySelector(".monaco-editor") && !${TAB}`, 20_000, 250);
                c.is("Source from the switch", source);
                await openInTab(h, ctx, "README.md");
                await treeShown(h, true);
                const treeRow = (path) => `${ASIDE}.querySelector('[data-rail-tree-row="${path}"]')`;
                c.is("the tree lists the .arc folder", await waitFor(h.ev, `!!${treeRow(".arc")}`, WAIT_MS, 250));
                if (!(await h.ev(`!!${treeRow(LEDGER_REL)}`))) await press(h, treeRow(".arc"));
                await waitFor(h.ev, `!!${treeRow(LEDGER_REL)}`, WAIT_MS, 250);
                await press(h, treeRow(LEDGER_REL));
                const again = await shown(h, TAB);
                c.is("opened again from the tree, it is on Ledger", again.ok, again.s?.state);
                await h.shot(`cdp-shots/${NAME}-source-reopened.png`);
                await treeShown(h, false);
                await openInTab(h, ctx, LEDGER_REL, { line: 5 });
                const at = await onLine(h, ASIDE, 5);
                c.is("opened at a line, Source at it", at.ok, at.got);
                return at.got;
            });

            await step("diff-switch", async (c) => {
                await openInTab(h, ctx, LEDGER_REL, { diff: { rel: LEDGER_REL, base: "HEAD", cwd: ctx.repo } });
                const words = `[...${ASIDE}.querySelectorAll("[data-file-view]")].map((b) => b.textContent.trim())`;
                await waitFor(h.ev, `${words}.length === 3`, WAIT_MS, 250);
                c.eq("Ledger, Source and Diff in words", await h.ev(words), ["Ledger", "Source", "Diff"]);
                const pressed = (v) => `${tabView(v)}?.getAttribute("aria-pressed") === "true"`;
                const views = {
                    preview: `${TAB}?.querySelector("[data-ledger]")`,
                    source: `${ASIDE}.querySelector(".monaco-editor") && !${TAB}`,
                    diff: `${ASIDE}.querySelector(".monaco-diff-editor")`,
                };
                for (const [view, drawn] of Object.entries(views)) {
                    await press(h, tabView(view));
                    c.is(`${view} pressed shows it`, await waitFor(h.ev, `${pressed(view)} && !!(${drawn})`, 20_000, 250));
                    await h.shot(`cdp-shots/${NAME}-diff-switch-${view}.png`);
                }
                await press(h, tabView("preview"));
                await openInTab(h, ctx, LEDGER_REL);
                return true;
            });
            await between("list the two papers again", async () => {
                putLedger({ papers: [PAPER, TEX] });
                await shown(h, TAB);
            });

            // nothing in the view reaches past its right edge, a table's own scroller aside
            const overflow = `(() => {
                const root = ${TAB}?.querySelector("[data-ledger]");
                if (!root) return null;
                const right = root.getBoundingClientRect().right + 1;
                return [...root.querySelectorAll("*")]
                    .filter((el) => !el.closest("pre") && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > right)
                    .map((el) => el.tagName + " " + (el.textContent ?? "").slice(0, 40));
            })()`;
            await step("narrow", async (c) => {
                await select(h, TAB, "12.41");
                await h.ev(`${TAB}?.style.setProperty("max-width", "320px")`);
                const stacked = await waitFor(h.ev, `(() => { const b = ${boxes}; return !!b && b.width <= 321 && b.listBottom <= b.detailTop + 1; })()`, 5000, 200);
                c.is("at 320px the list stands above the detail", stacked, await h.ev(boxes));
                c.eq("nothing is wider than the pane", await h.ev(overflow), []);
                return await h.ev(boxes);
            });
            await between("clear the narrow width", () => h.ev(`${TAB}?.style.removeProperty("max-width")`));

            await step("wide", async (c) => {
                const side = await widen();
                c.is("wide, the list stands beside the detail", side, await h.ev(boxes));
                c.eq("nothing is wider than the pane", await h.ev(overflow), []);
                return await h.ev(boxes);
            });
            await between("put the panel width back after wide", () => filesWidth(h, FILES_PX));
            await between("put the viewport back after wide", () => h.cdp("Emulation.setDeviceMetricsOverride", VIEWPORT));

            const cardProbe = `(() => {
                const card = ${CARD};
                if (!card) return null;
                const text = (sel) => (card.querySelector(sel)?.textContent ?? "").replace(/\\s+/g, " ").trim();
                return {
                    project: card.getAttribute("data-research-card"),
                    count: text("[data-research-card-count]"),
                    reported: text("[data-research-card-reported]"),
                    stale: text("[data-research-card-stale]"),
                    error: text("[data-research-card-error]"),
                };
            })()`;
            const card = async (condition, ms) => {
                const ok = await waitFor(h.ev, `(() => { const s = ${cardProbe}; return !!s && (${condition}); })()`, ms ?? WAIT_MS, 250);
                return { ok, s: await h.ev(cardProbe) };
            };
            await step("card", async (c) => {
                await overview(h, PROJECT);
                const { ok, s } = await card(`!!s.count && !!s.reported && !!s.stale`);
                c.is("the project's Overview has the Research card", ok, s);
                c.eq("its count", s?.count, "5 experiments");
                c.eq("the overclaim", s?.reported, "1 overclaim");
                c.has("out of date", s?.stale, "Out of date since");
                return s;
            });

            await step("card-broken", async (c) => {
                put(LEDGER_REL, brokenText);
                const { ok, s } = await card(`!!s.error`, POLL_MS);
                c.is("a ledger that does not parse says so on the card", ok && s.error.includes("does not parse"), s);
                return s?.error;
            });
            await between("mend the ledger after card-broken", () => putLedger({ papers: [PAPER, TEX] }));

            await step("no-card", async (c) => {
                await overview(h, OTHER_PROJECT);
                c.is("the other project's Overview is up", await waitFor(h.ev, `!!document.querySelector('[data-project-overview="${OTHER_PROJECT}"]')`, WAIT_MS, 250));
                await sleep(3000);
                c.eq("with no card", await h.ev(cardProbe), null);
                return true;
            });

            await step("code", async (c) => {
                await h.goto("code");
                await openInCode(h, ctx, LEDGER_REL);
                const open = await shown(h, CODE, 30_000);
                c.is("Code's main view shows the ledger", open.ok, open.s?.state);
                await select(h, CODE, "12.40");
                await h.shot(`cdp-shots/${NAME}-code-ledger.png`);
                await press(h, inView(CODE, "[data-paper-sentence-open]"));
                const at = await onLine(h, "document", OVERCLAIM_LINE);
                c.is("Open in paper lands on Source at the sentence's line", at.ok && (await h.ev(codeMode("source"))), at.got);
                await h.shot(`cdp-shots/${NAME}-code-paper.png`);
                // the Agent surface stays mounted, so its File tab's Back and Forward are left out
                const walk = (label) =>
                    press(h, `[...document.querySelectorAll('button[aria-label="${label}"]:not([disabled])')].find((b) => b.offsetParent != null && !b.closest("[data-rail-file]"))`);
                await walk("Back");
                const back = await shown(h, CODE);
                c.is("Back returns to the ledger, on Ledger", back.ok && (await h.ev(codeMode("preview"))), back.s?.state);
                await walk("Forward");
                const again = await onLine(h, "document", OVERCLAIM_LINE);
                c.is("Forward returns to the paper in Source at the sentence's line", again.ok && (await h.ev(codeMode("source"))), again.got);
                await walk("Back");
                const twice = await shown(h, CODE);
                c.is("and Back to the ledger again, on Ledger", twice.ok && (await h.ev(codeMode("preview"))), twice.s?.state);
                await select(h, CODE, "12.40");
                unlinkSync(ledgerFile);
                const gone = await until(h, CODE, `s.state === "gone"`, POLL_MS);
                c.is("a ledger deleted while open says it is gone", gone.ok, gone.s?.state);
                await h.shot(`cdp-shots/${NAME}-code-gone.png`);
                putLedger({ papers: [PAPER, TEX] });
                const restored = await until(h, CODE, `s.state === "shown"`, POLL_MS);
                c.eq("written back, the same entry is selected", [restored.ok, restored.s?.detail], [true, "12.40"]);
                return restored.s?.detail;
            });

            await step("code-side", async (c) => {
                await openInCode(h, ctx, PAPER);
                c.is("the main column shows the paper's Preview", await waitFor(h.ev, `!!document.querySelector('[data-code-html="${PAPER}"]')`, WAIT_MS, 250));
                await AC.agentPage(h, `const side = await mod("app/view/code/codeside.ts"); side.openSide(${JSON.stringify(LEDGER_REL)}); return true;`);
                const side = await shown(h, SIDE, 30_000);
                c.is("the side column draws the ledger", side.ok, side.s?.state);
                await select(h, SIDE, "12.41");
                await h.shot(`cdp-shots/${NAME}-code-side-ledger.png`);
                await press(h, inView(SIDE, "[data-paper-sentence-open]"));
                const at = await onLine(h, "document", OVERCLAIM_LINE);
                c.is("the main column ends in Source at the sentence's line", at.ok && (await h.ev(codeMode("source"))), at.got);
                c.is("the side column keeps the ledger", (await probe(h, SIDE))?.state === "shown");
                return at.got;
            });
            return steps;
        },
        async teardown(h, ctx) {
            const step = teardownStep(NAME);
            await step("restore the RpcApi commands", () => unstubRpc(h));
            if (ctx.stubFile) await step("remove the check stub", () => rmSync(ctx.stubFile, { force: true }));
            await step("close the side column, restore the panel and Code", () =>
                AC.agentPage(
                    h,
                    `const rail = await mod("app/view/agents/agentrailstore.ts");
                    const side = await mod("app/view/code/codeside.ts");
                    const code = await mod("app/view/code/codestore.ts");
                    side.closeSide();
                    if (${JSON.stringify(ctx.prevTree ?? null)} != null) globalStore.set(rail.railFilesTreeAtom, ${JSON.stringify(ctx.prevTree ?? null)});
                    if (${JSON.stringify(ctx.prevWidth ?? null)} != null) globalStore.set(rail.railFilesWidthAtom, ${JSON.stringify(ctx.prevWidth ?? null)});
                    const prev = ${JSON.stringify(ctx.prevProject ?? null)};
                    if (prev != null) await code.selectProject(prev);
                    return true;`
                )
            );
            if (ctx.rosterSet) await step("put the roster back", () => AC.restoreRoster(h));
            if (ctx.emulated) {
                await step("clear the viewport", async () => {
                    await h.cdp("Emulation.clearDeviceMetricsOverride");
                    await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: false });
                });
            }
            await step("leave the agent and Code", () => h.goto("cockpit"));
            for (const p of ctx.projects) {
                await step(`remove the project ${p.name}`, () => removeProject(h, p.name, p.path));
            }
            await step("remove the temp dir", () => removeBase(ctx.base));
        },
    };

    const windowScenario = {
        name: WINDOW_NAME,
        surface: "agent",
        host: true,
        gotoShot: false,
        async arrange(h) {
            const base = mkdtempSync(join(tmpdir(), "vrw-"));
            const ctx = { base, tag: basename(base), win: null, stubFile: null };
            try {
                Object.assign(ctx, seed(base));
                ctx.stubFile = join((await h.rpc("waveinfo", null)).datadir, "research-check-stub.json");
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },
        async assert(h, ctx) {
            const steps = [];
            if (ctx.arrangeError != null) {
                return [{ step: "0. the fixture repo", ok: false, detail: ctx.arrangeError }];
            }
            const step = stepper(h, WINDOW_NAME, steps);
            const page = () => ctx.win;

            await step(
                "window",
                async (c) => {
                    const q = new URLSearchParams({ abs: join(ctx.repo, LEDGER_REL), root: ctx.repo, view: "preview" });
                    await h.ev(`window.__TAURI_INTERNALS__.invoke("open_file_window", { query: ${JSON.stringify(q.toString())} })`);
                    ctx.win = await attachByUrl(new RegExp(`/filewindow\\.html\\?[^#]*${ctx.tag}[^#]*research\\.yaml`, "i"), {
                        pageReady: `!!document.querySelector("[data-file-window-titlebar]")`,
                        shots: h.shots,
                        waitMs: 20_000,
                    });
                    await ctx.win.cdp("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
                    const { ok, s } = await shown(ctx.win, WIN, 30_000);
                    c.is("the file window shows the ledger", ok, s?.state);
                    c.eq("with its rows", s?.rows.length, 5);
                    c.eq("12.41 selected", s?.detail, "12.41");
                    return s?.rows.map((r) => r.id);
                },
                page
            );

            await step(
                "window-check",
                async (c) => {
                    writeStub(ctx, { reply: REPLY, delayms: 500 });
                    await runCheck(ctx.win, WIN, PAPER);
                    const { ok, s } = await paperState(ctx.win, WIN, PAPER, "reported", 30_000);
                    c.is("the check runs from the window", ok && paperOf(s, PAPER).text.includes("1 overclaim"), paperOf(s, PAPER));
                    c.is("with its sentences", s.sentences.some((x) => x.kind === "reported"), s.sentences);
                    return paperOf(s, PAPER)?.text;
                },
                page
            );

            await step(
                "window-open-in-paper",
                async (c) => {
                    await press(ctx.win, inView(WIN, "[data-paper-sentence-open]"));
                    const hit = `document.querySelector("[data-file-source] [data-src-hit]")?.getAttribute("data-src-line")`;
                    const ok = await waitFor(ctx.win.ev, `${hit} === "${OVERCLAIM_LINE}"`, WAIT_MS, 200);
                    c.is("the paper's Source at the sentence's line", ok, await ctx.win.ev(hit));
                    await ctx.win.shot(`cdp-shots/${WINDOW_NAME}-window-open-in-paper-source.png`);
                    await press(ctx.win, `document.querySelector("[data-file-back]")`);
                    const back = await shown(ctx.win, WIN);
                    c.is("Back returns to the ledger", back.ok, back.s?.state);
                    return ok;
                },
                page
            );
            return steps;
        },
        async teardown(h, ctx) {
            const step = teardownStep(WINDOW_NAME);
            if (ctx.win != null) {
                await step("close the file window", async () => {
                    await ctx.win.ev(`document.querySelector("[data-file-window-close]")?.click()`).catch(() => {});
                    ctx.win.close();
                });
            }
            if (ctx.stubFile) await step("remove the check stub", () => rmSync(ctx.stubFile, { force: true }));
            await step("remove the temp dir", () => removeBase(ctx.base));
        },
    };

    return [ledgerScenario, windowScenario];
}
