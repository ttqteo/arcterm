// new-agent-background: the New agent dialog leaves you on the agent in view when it starts an agent with a task
// (launchfocus.ts, launchermodal.tsx launchAgentRow). A mock roster of one agent in PROJECT, focused, is the agent in
// view. The dialog starts claude on Home with its command swapped for a node process that idles and never reports in,
// so nothing real starts and the new agent's row stays a booting launch; the machine reads calm through the DEV seam
// window.__arcMachineBusy, so Launch agent starts rather than holds.
// Steps: 1, with a task, the dialog closes, the focus stays on the mock agent, the new agent has its row, and a toast
// names it with Open; 2, Open takes the focus to it; 3, with no task, the new agent takes the focus at once and no toast
// names it. Teardown closes the tabs the steps opened and puts the roster, the machine reading and the dialog's command back.
// kit is unused: this scenario imports nothing from scenarios.mjs.

import { agentPage, focusAgent, restoreRoster, setRoster } from "./agent-page-fixtures.mjs";
import { checks } from "./checks.mjs";

const NAME = "new-agent-background";
const PROJECT = "fx-newbg";
const MOCK = "fx-newbg-agent";
const TASK = "Sort the board list by name\nkeep pinned boards first";
// the new agent's name: the task's first line (agentsviewmodel.ts launchTitle)
const TITLE = "Sort the board list by name";
// claude's command for these launches: node idling, with no quote and no space in its program, so the command line
// splits into one argument for it (launch.ts splitCommandLine); the task and the launch flags ride after it as its argv
const IDLE = "node -e setInterval(Date.now,100000)";
const WAIT_MS = 8_000;
// the dialog can launch: No folder is picked and Launch agent is enabled. The No folder path comes from wavesrv after
// the dialog opens, and the button stays disabled until then (launchermodal.tsx primaryDisabled)
const READY = `(() => {
    const primary = document.querySelector('[data-launcher-primary]');
    return primary?.dataset.launcherPrimary === 'start' && !primary.disabled
        && document.querySelector('[data-launcher-home]')?.getAttribute('aria-checked') === 'true';
})()`;

const nap = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(h, expr, ms = WAIT_MS) {
    let last = null;
    for (let waited = 0; waited < ms; waited += 150) {
        last = await h.ev(expr).catch(() => null);
        if (last) return last;
        await nap(150);
    }
    return last;
}

const setCalm = (h, reason) =>
    h.ev(
        `(() => { window.__arcMachineBusy?.set(${reason === undefined ? "undefined" : JSON.stringify(reason)}); return !!window.__arcMachineBusy; })()`
    );

// the New dialog on the agent half: claude on Home, its command the idling node, `task` in the Task box
const openDialog = (h, task) =>
    agentPage(
        h,
        `const L = await mod("app/view/agents/launcherstore.ts");
        const model = agentsModel();
        L.clearLauncherDraft();
        L.openLauncher(model, "agent");
        L.pickLauncherRuntime("claude");
        L.pickLauncherProject("~", globalStore.get(L.launcherProjectAtom));
        globalStore.set(L.launcherCommandAtom, { claude: ${JSON.stringify(IDLE)} });
        globalStore.set(L.launcherTaskAtom, ${JSON.stringify(task)});
        return true;`
    );

const closeDialog = (h) =>
    agentPage(
        h,
        `const L = await mod("app/view/agents/launcherstore.ts");
        L.clearLauncherDraft();
        globalStore.set(L.launcherCommandAtom, {});
        L.closeLauncher(agentsModel());
        return true;`
    );

// what the steps read: the focus, the launches still booting, and the toasts as drawn
const readState = (h) =>
    agentPage(
        h,
        `const model = agentsModel();
        return {
            focus: globalStore.get(model.focusIdAtom) ?? null,
            launches: globalStore.get(model.pendingLaunchesAtom).map((p) => ({ id: p.tabId, name: p.name })),
            dialog: !!document.querySelector("[data-launcher]"),
            toasts: [...document.querySelectorAll("[data-notification-item]")].map((t) => ({
                text: flat(t),
                actions: [...t.querySelectorAll("[data-notification-action]")].map(flat),
            })),
        };`
    );

const closeTab = (h, tabId) =>
    agentPage(
        h,
        `const { WorkspaceService } = await mod("app/store/services.ts");
        const { atoms } = await mod("app/store/global-atoms.ts");
        await WorkspaceService.CloseTab(globalStore.get(atoms.workspace).oid, ${JSON.stringify(tabId)}, false);
        return true;`
    );

const startedToast = (s) => s?.toasts.find((t) => t.text.includes(`Started “${TITLE}”`));

export default function () {
    const newAgentBackground = {
        name: NAME,
        surface: "agent",
        async arrange(h) {
            const ctx = { tabs: [] };
            try {
                await setRoster(h, [
                    {
                        id: MOCK,
                        name: "agent in view",
                        project: PROJECT,
                        task: "the agent you were on",
                        state: "idle",
                        agent: "claude",
                        model: "opus",
                    },
                ]);
                ctx.roster = true;
                if (!(await setCalm(h, null))) throw new Error("no window.__arcMachineBusy: not a DEV build");
                ctx.calm = true;
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },
        async assert(h, ctx) {
            const steps = [];
            // ok is a boolean, or a checks() list (checks.mjs): its verdict, and its named conditions for the report
            const rec = (step, ok, detail) => {
                const c = typeof ok === "object" && ok != null ? ok : null;
                steps.push({
                    step,
                    ok: c ? c.ok : ok === true,
                    detail: typeof detail === "string" ? detail : JSON.stringify(detail),
                    ...(c ? { checks: c.list } : {}),
                });
            };
            if (ctx.arrangeError != null) {
                rec("0. the mock roster and the calm machine are ready", false, ctx.arrangeError);
                return steps;
            }
            await h.goto("agent");
            await focusAgent(h, MOCK);
            await waitFor(h, `!!document.querySelector('[data-agent-row="${MOCK}"]')`);

            // 1. with a task: it starts in the background, the focus stays, and a toast names it with Open
            await openDialog(h, TASK);
            await waitFor(h, READY);
            await h.ev(`document.querySelector('[data-launcher-primary]')?.click()`);
            await waitFor(
                h,
                `!document.querySelector('[data-launcher]') && [...document.querySelectorAll('[data-notification-item]')].some((t) => t.textContent.includes("Started"))`
            );
            const started = await readState(h);
            const launched = started?.launches.find((l) => l.name === TITLE);
            if (launched != null) {
                ctx.tabs.push(launched.id);
            }
            const toast = startedToast(started);
            const row = launched != null ? await waitFor(h, `!!document.querySelector('[data-agent-row="${launched.id}"]')`) : false;
            await h.shot(`cdp-shots/${NAME}-1-started-in-background.png`);
            const c1 = checks();
            c1.is("dialog closed", started?.dialog === false, started?.dialog);
            c1.eq("focus stays on the agent in view", started?.focus, MOCK);
            c1.is("the new agent is launching", launched != null, started?.launches);
            c1.is("its row is in the tree", row === true, row);
            c1.is("a toast names it", toast != null, started?.toasts);
            c1.eq("the toast's button", toast?.actions, ["Open"]);
            rec(
                "1. with a task, Launch agent closes the dialog and leaves the focus on the agent in view; the new agent has its row, and a toast \"Started “…”\" has Open",
                c1,
                started
            );

            // 2. Open on the toast takes the focus to the new agent
            if (launched != null) {
                await h.ev(
                    `[...document.querySelectorAll('[data-notification-item]')].find((t) => t.textContent.includes(${JSON.stringify(`Started “${TITLE}”`)}))?.querySelector('[data-notification-action]')?.click()`
                );
                const opened = await (async () => {
                    for (let waited = 0; waited < WAIT_MS; waited += 150) {
                        const s = await readState(h);
                        if (s?.focus === launched.id) return s;
                        await nap(150);
                    }
                    return readState(h);
                })();
                await h.shot(`cdp-shots/${NAME}-2-opened-from-toast.png`);
                const c2 = checks();
                c2.eq("focus on the new agent", opened?.focus, launched.id);
                rec("2. Open on the toast takes the focus to the new agent", c2, opened);
            } else {
                rec("2. Open on the toast takes the focus to the new agent", false, "no launch from step 1 to open");
            }

            // 3. with no task: the new agent takes the focus at once, and no toast names it
            await focusAgent(h, MOCK);
            await waitFor(h, `!document.querySelector('[data-notification-item]')`, 7_000);
            const before = new Set(((await readState(h))?.launches ?? []).map((l) => l.id));
            await openDialog(h, "");
            await waitFor(h, READY);
            await h.ev(`document.querySelector('[data-launcher-primary]')?.click()`);
            await waitFor(h, `!document.querySelector('[data-launcher]')`);
            let opened = null;
            for (let waited = 0; waited < WAIT_MS; waited += 150) {
                opened = await readState(h);
                if (opened?.launches.some((l) => !before.has(l.id))) break;
                await nap(150);
            }
            const fresh = opened?.launches.find((l) => !before.has(l.id));
            if (fresh != null) {
                ctx.tabs.push(fresh.id);
            }
            await nap(500);
            const after = await readState(h);
            await h.shot(`cdp-shots/${NAME}-3-no-task-opens.png`);
            const c3 = checks();
            c3.is("the new agent is launching", fresh != null, opened?.launches);
            c3.eq("focus on the new agent", after?.focus, fresh?.id ?? "(none)");
            c3.is(
                "no Started toast",
                !(after?.toasts ?? []).some((t) => t.text.includes("Started")),
                after?.toasts
            );
            rec("3. with no task, the new agent takes the focus at once and no toast names it", c3, after);
            return steps;
        },
        async teardown(h, ctx) {
            await closeDialog(h).catch(() => {});
            for (const id of ctx.tabs ?? []) {
                await closeTab(h, id).catch(() => {});
            }
            if (ctx.calm) {
                await setCalm(h, undefined).catch(() => {});
            }
            if (ctx.roster) {
                await restoreRoster(h).catch(() => {});
            }
            await h.goto("cockpit");
        },
    };

    return [newAgentBackground];
}
