// zed-file-link: a Chat file link's right-click menu offers Zed (docs/superpowers/specs/2026-12-14-zed-file-view-design.md).
// Every place a file link shows shares PathLink (pathlinkcontext.tsx), so one Chat link is enough. One fixture Claude
// agent over a real tab, working in a temp folder that holds a git repository `repo/` and a plain folder `notes/`; its
// reply names `repo/main.go:3` and `notes/plan.md`. Zed is not started: the page's ZedFindCommand and ZedOpenCommand are
// stubbed, the first to say where Zed is, the second to record what a row asks of wavesrv.
//
//   file link   [data-path-link] in the agent's [data-agent-chat] layer
//   menu rows   [data-menu-item="<label>"] in the themed context menu, [aria-disabled] on a greyed one, its tooltip in
//               [title]

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const TAG = "zed-file-link";
const WAIT_MS = 15000;
const MODE_KEY = "agent.chatmode";
const REPLY = "The entry point is `repo/main.go:3`, and the plan sits in `notes/plan.md`.";
// the file manager's row is named for the OS (pathactions.ts revealLabel)
const REVEAL = "<reveal>";
const REVEAL_LABELS = ["Show in Explorer", "Reveal in Finder", "Open Containing Folder"];
const ROWS_WITH_ZED = ["Open beside the agent", REVEAL, "Open in Zed", "Open folder in Zed", "Show change in Zed", "Copy path"];
const ROWS_WITHOUT_ZED = ["Open beside the agent", REVEAL, "Copy path"];
const rowsRead = (rows, want) =>
    rows.length === want.length && rows.every((r, i) => (want[i] === REVEAL ? REVEAL_LABELS.includes(r.label) : r.label === want[i]));

// the stubs: ZedFindCommand answers as wavesrv does with Zed installed, ZedOpenCommand records each call and starts nothing
const STUBS = `
    const fx = (window.__zedFx ??= { calls: [] });
    const { RpcApi } = await mod("app/store/wshclientapi.ts");
    fx.find ??= RpcApi.ZedFindCommand;
    fx.open ??= RpcApi.ZedOpenCommand;
    RpcApi.ZedFindCommand = async () => ({ bin: "C:\\\\zed\\\\bin\\\\zed.exe" });
    RpcApi.ZedOpenCommand = async (_c, d) => { fx.calls.push(structuredClone(d)); return {}; };
`;

export default function (kit) {
    const { waveService, polishWaitFor, polishNap, ahReload, GRID_KEY, GRID_EMPTY } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService });

    const layer = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;
    const link = (id, tail) => `[...(${layer(id)}?.querySelectorAll("[data-path-link]") ?? [])].find((l) => l.dataset.pathLink.endsWith(${JSON.stringify(tail)}))`;
    const rightClick = (h, id, tail) =>
        h.ev(`(() => {
            const el = ${link(id, tail)};
            if (!el) return false;
            el.scrollIntoView({ block: "nearest" });
            const r = el.getBoundingClientRect();
            el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 8, clientY: r.top + r.height / 2, button: 2 }));
            return true;
        })()`);
    // the open menu's rows in order, each with whether it is greyed and its tooltip
    const menuRows = (h) =>
        h.ev(`[...document.querySelectorAll("[data-menu-item]")].map((r) => ({ label: r.getAttribute("data-menu-item"), disabled: r.getAttribute("aria-disabled") === "true", title: r.getAttribute("title") }))`);
    const rowDisabled = (label) => `document.querySelector('[data-menu-item="${label}"]')?.getAttribute("aria-disabled") === "true"`;
    const clickRow = (h, label) => h.ev(`(() => { const r = document.querySelector('[data-menu-item="${label}"]'); r?.click(); return !!r; })()`);
    const closeMenu = (h) => AC.agentPage(h, `const C = await mod("app/store/contextmenu.ts"); C.closeContextMenu(); return true;`);
    const setZedFound = (h, found) =>
        AC.agentPage(h, `${STUBS} const Z = await mod("app/view/agents/zedstore.ts"); globalStore.set(Z.zedFoundAtom, ${found}); return true;`);
    const calls = (h) => h.ev(`structuredClone(window.__zedFx?.calls ?? [])`);
    const norm = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

    return [
        {
            name: TAG,
            surface: "agent",
            async arrange(h) {
                const ctx = { dir: mkdtempSync(join(tmpdir(), `verify-${TAG}-`)), prev: {} };
                let at = "reading the keys";
                try {
                    ctx.prev[GRID_KEY] = await h.ev(`localStorage.getItem(${JSON.stringify(GRID_KEY)})`);
                    ctx.prev[MODE_KEY] = await h.ev(`localStorage.getItem(${JSON.stringify(MODE_KEY)})`);
                    at = "writing the folders";
                    mkdirSync(join(ctx.dir, "repo"));
                    mkdirSync(join(ctx.dir, "notes"));
                    writeFileSync(join(ctx.dir, "repo", "main.go"), "package main\n\nfunc main() {}\n");
                    writeFileSync(join(ctx.dir, "notes", "plan.md"), "# Plan\n");
                    execFileSync("git", ["-C", join(ctx.dir, "repo"), "init", "-q"]);
                    at = "writing the transcript";
                    const o = (sec) => ({ cwd: ctx.dir, ts: new Date(Date.now() - 600_000 + sec * 1000).toISOString() });
                    ctx.transcript = AC.writeTranscript(ctx.dir, TAG, [AC.userText("where does it start?", o(0)), AC.assistantText(REPLY, o(2))]);
                    at = "resetting the grid";
                    await h.ev(`localStorage.setItem(${JSON.stringify(GRID_KEY)}, ${JSON.stringify(JSON.stringify(GRID_EMPTY))})`);
                    await h.ev(`localStorage.removeItem(${JSON.stringify(MODE_KEY)})`);
                    if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                    await h.ev(`(() => { window.__chatSuggestFake = () => []; return true; })()`);
                    await h.goto("agent");
                    at = "stubbing Zed";
                    await AC.agentPage(h, `${STUBS} return true;`);
                    at = "making the tab";
                    ctx.tab = await makeTab(h, ctx, { label: "zed file link", blockMeta: { view: "term", "cmd:cwd": ctx.dir } });
                    at = "setting the roster";
                    await AC.setRoster(h, [
                        {
                            project: `verify-${TAG}`,
                            task: "",
                            agent: "claude",
                            model: "opus",
                            state: "idle",
                            idleSince: Date.now() - 60_000,
                            id: ctx.tab.tabId,
                            name: "zed file link",
                            blockId: ctx.tab.blockId,
                            transcriptPath: ctx.transcript,
                        },
                    ]);
                } catch (e) {
                    ctx.arrangeError = `${at}: ${String(e?.message ?? e)}`;
                }
                return ctx;
            },

            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) =>
                    steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec("0. the fixture agent, its folders and its transcript", false, ctx.arrangeError);
                    return steps;
                }
                const A = ctx.tab.tabId;
                await AC.focusAgent(h, A);
                await h.ev(`(() => { if (window.__arcChatMode?.get(${JSON.stringify(A)}) !== "chat") window.__arcChatMode?.set(${JSON.stringify(A)}, "chat"); return true; })()`);
                const up = await polishWaitFor(h, `!!(${link(A, "plan.md")}) && !!(${link(A, "main.go")})`, WAIT_MS);
                rec("0. Chat shows the reply's two file links", up, { up });
                if (!up) return steps;
                // the page asked where Zed is when the transcript showed; the answer is set here, after that ask
                await setZedFound(h, true);

                // 1. with Zed found, a file link's menu has Zed's three rows between Show in Explorer and Copy path
                await rightClick(h, A, "main.go");
                const opened1 = await polishWaitFor(h, `!!document.querySelector('[data-menu-item="Open in Zed"]')`, 3000);
                const rows1 = await menuRows(h);
                await h.shot("cdp-shots/zed-file-link-1-menu.png");
                rec(
                    "1. with Zed found, the menu reads Open beside the agent, Show in Explorer, Open in Zed, Open folder in Zed, Show change in Zed, Copy path",
                    opened1 && rowsRead(rows1, ROWS_WITH_ZED),
                    rows1
                );

                // 2. a file in a git repository keeps Show change in Zed on once the check answers, and the row asks for
                // the file's change
                await polishNap(1500);
                const repoOn = await h.ev(`!(${rowDisabled("Show change in Zed")})`);
                await clickRow(h, "Show change in Zed");
                const changed = await polishWaitFor(h, `(window.__zedFx?.calls ?? []).some((c) => c.kind === "change")`, 3000);
                const change = (await calls(h)).find((c) => c.kind === "change");
                rec(
                    "2. a file in a repository keeps Show change in Zed on; a click asks wavesrv for that file's change",
                    repoOn && changed && norm(change?.path).endsWith("/repo/main.go"),
                    { repoOn, change }
                );

                // 3. Open in Zed sends the file at its line with the agent's folder; Open folder in Zed sends the folder
                await rightClick(h, A, "main.go");
                await polishWaitFor(h, `!!document.querySelector('[data-menu-item="Open in Zed"]')`, 3000);
                await clickRow(h, "Open in Zed");
                await polishWaitFor(h, `(window.__zedFx?.calls ?? []).some((c) => c.kind === "file")`, 3000);
                await rightClick(h, A, "main.go");
                await polishWaitFor(h, `!!document.querySelector('[data-menu-item="Open folder in Zed"]')`, 3000);
                await clickRow(h, "Open folder in Zed");
                await polishWaitFor(h, `(window.__zedFx?.calls ?? []).some((c) => c.kind === "folder")`, 3000);
                const all3 = await calls(h);
                const file3 = all3.find((c) => c.kind === "file");
                const folder3 = all3.find((c) => c.kind === "folder");
                rec(
                    "3. Open in Zed asks for repo/main.go at line 3 with the agent's folder; Open folder in Zed asks for the folder alone",
                    norm(file3?.path).endsWith("/repo/main.go") &&
                        file3?.line === 3 &&
                        norm(file3?.folder) === norm(ctx.dir) &&
                        norm(folder3?.folder) === norm(ctx.dir) &&
                        folder3?.path == null,
                    { file3, folder3, dir: ctx.dir }
                );

                // 4. a file outside any repository: Show change in Zed greys in the menu still open once the check
                // answers, with its reason as the tooltip
                await rightClick(h, A, "plan.md");
                await polishWaitFor(h, `!!document.querySelector('[data-menu-item="Show change in Zed"]')`, 3000);
                const greyed = await polishWaitFor(h, rowDisabled("Show change in Zed"), 5000);
                const rows4 = await menuRows(h);
                await h.shot("cdp-shots/zed-file-link-4-not-in-repo.png");
                const before4 = (await calls(h)).length;
                await clickRow(h, "Show change in Zed");
                await polishNap(300);
                const after4 = (await calls(h)).length;
                await closeMenu(h);
                rec(
                    "4. outside any repository Show change in Zed greys in the open menu (tooltip: Not in a git repository) and a click asks nothing",
                    greyed && rows4.find((r) => r.label === "Show change in Zed")?.title === "Not in a git repository" && after4 === before4,
                    { greyed, rows4, before4, after4 }
                );

                // 5. with Zed not found, the menu is as it was before Zed
                await setZedFound(h, false);
                await rightClick(h, A, "main.go");
                await polishWaitFor(h, `!!document.querySelector('[data-menu-item="Copy path"]')`, 3000);
                const rows5 = await menuRows(h);
                await closeMenu(h);
                rec(
                    "5. with Zed not found, the menu reads Open beside the agent, Show in Explorer, Copy path",
                    rowsRead(rows5, ROWS_WITHOUT_ZED),
                    rows5
                );
                return steps;
            },

            async teardown(h, ctx) {
                const step = async (what, fn) => {
                    try {
                        await fn();
                    } catch (e) {
                        console.error(`${TAG} teardown: ${what} failed: ${e?.message ?? e}`);
                    }
                };
                await step("close the menu", () => closeMenu(h));
                await step("remove the stubs", () =>
                    AC.agentPage(
                        h,
                        `const fx = window.__zedFx;
                        const { RpcApi } = await mod("app/store/wshclientapi.ts");
                        if (fx?.find) RpcApi.ZedFindCommand = fx.find;
                        if (fx?.open) RpcApi.ZedOpenCommand = fx.open;
                        delete window.__zedFx;
                        delete window.__chatSuggestFake;
                        return true;`
                    )
                );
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
            },
        },
    ];
}
