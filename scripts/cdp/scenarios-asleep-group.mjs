// asleep-group: a folder of the Agent tree gathers its sleeping agents into one "N asleep" row at its foot
// (docs/superpowers/specs/2026-12-01-hide-sleeping-agents-design.md; frontend/app/view/agents/agentsidebarmodel.ts
// sleeperIds / gatherSleepers, agenttree.tsx AsleepGroupRow). Two real tabs with no controller in a folder of their own,
// each block carrying cmd claude, cmd:cwd (what makes it a session terminal, so a roster row) and agent:sleeping, the
// mark wavesrv writes when it puts an agent to sleep: nothing starts a process for a sleeping block, and nothing here
// wakes one. A third tab, an awake agent, keeps the folder from being sleepers only until step 5 closes it: a folder of
// sleepers only draws no asleep row, its folder row carries the count and folds as the group does. The group's fold
// (openAsleepAtom) is set folded for the folder before the steps and put back after.
// The second sleeper carries a transcript path (agent:transcriptpath, which a sleeping block's status reads) and is marked
// for later in step 1b, as its row menu marks it: the folded group and, in step 5, the folded folder count the mark. The
// mark is cleared in teardown. Nothing is written to disk. kit is scenarios.mjs's RT_KIT (waveService, polishWaitFor,
// polishNap).
//
// Steps 6-9 are an agent that handed its work to a run (docs/superpowers/specs/2026-12-02-run-origin-asleep-design.md;
// runoriginasleep.ts, sleeperIds' `runs`). A fresh sleeper (asleep a minute, so the 5-minute rule alone keeps its row),
// a new awake agent so the folder draws its asleep row again, and a lead tab in a folder of its own whose run, seeded in
// the page's object cache only (wavesrv never sees it), names the sleeper as its origin (origintabid) and the lead tab
// as its lead (jarvis:runoref on the tab). The run running gathers the sleeper at once; hovering the lead's row lights
// the folded "N asleep" row; the run ended (status done, completedts) brings the sleeper out, where the hover lights its
// own row, and it stays out though its sleep is then set 30 minutes old; opened, it is a sleeper like any other and the
// folder gathers it. The window's focus is emulated, since opening counts only with the window focused.

import { agentPage, focusAgent, tabFixtures } from "./agent-page-fixtures.mjs";

const NAME = "asleep-group";
const PROJECT = "arc-verify-asleep";
const WAIT_MS = 15_000;
// the fold's motion (foldmotion.ts: the short exit, then the fade in after FOLD_IN_DELAY) is well over before this
const SETTLE_MS = 700;
// past ASLEEP_GATHER_MS (5 minutes): one asleep for less stays a row of its folder
const SLEPT_FOR_MS = 30 * 60_000;
const shot = (h, step) => h.shot(`cdp-shots/${NAME}-${step}.png`);
// the lead's folder, apart from the sleepers' so step 5's folder of sleepers only is left as it was
const RUN_PROJECT = "arc-verify-asleep-run";
const RUN_ID = "fx-asleep-run";

// the transcript the marked sleeper writes: its file name is the session id the mark is filed under
const LATER_TRANSCRIPT = "C:/arc-verify/arc-verify-asleep-two.jsonl";

const GROUP = `[data-agent-tree] [data-asleep-group="${PROJECT}"]`;
const FOLDER = `[data-agent-tree] [data-agent-folder="${PROJECT}"]`;

// the folder's open asleep groups, read or set through the app's own store
const asleepOpen = (h, next) =>
  agentPage(
    h,
    `const { openAsleepAtom } = await mod("app/view/agents/projectfoldstore.ts");
        const next = ${JSON.stringify(next ?? null)};
        if (next != null) globalStore.set(openAsleepAtom, next);
        return globalStore.get(openAsleepAtom);`
  );

// mark the sleeper for later, or clear it, as its row menu does (laterstore.ts); the write lands a round trip later
const markLater = (h, on) =>
  agentPage(
    h,
    `const { setLater } = await mod("app/view/agents/laterstore.ts");
        setLater(${JSON.stringify(LATER_TRANSCRIPT)}, ${on});
        return true;`
  );
// how many marks for later a fold shows inside `selector`, or null when it shows none
const foldedLater = (selector) =>
  `document.querySelector(${JSON.stringify(selector)})?.querySelector("[data-folded-later]")?.getAttribute("data-folded-later") ?? null`;

// what the tree draws of the folder's group and the two sleepers: the group row, and each sleeper's row with its level,
// whether it is lit as the selected row, and where it stands against the group row (above or below it)
const treeState = (ids) => `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const group = document.querySelector(${JSON.stringify(GROUP)});
    const rows = {};
    for (const id of ${JSON.stringify(ids)}) {
        const row = document.querySelector('[data-agent-tree] [data-agent-row="' + id + '"]');
        if (!row) { rows[id] = null; continue; }
        rows[id] = {
            depth: row.getAttribute("data-tree-depth"),
            selected: row.classList.contains("bg-surface-selected"),
            moon: row.querySelector("[data-agent-sleeping]") != null,
            where: group == null ? null : group.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING ? "below" : "above",
        };
    }
    return {
        group: group != null,
        label: flat(group),
        open: group?.hasAttribute("data-asleep-open") ?? null,
        rows,
    };
})()`;

// the run the lead tab works for, seeded in the page's object cache: an orchestrator run started from `origin`'s tab
const seedRun = (h, run) =>
  agentPage(
    h,
    `const obj = ${JSON.stringify(run)};
        const oref = WOS.makeORef(obj.otype, obj.oid);
        await WOS.loadAndPinWaveObject(oref).catch(() => null);
        WOS.setObjectValue(obj);
        return true;`
  );
const leadRun = (origin, lead, over = {}) => ({
  otype: "run",
  oid: RUN_ID,
  version: 1,
  goal: "fixture run handed off by a sleeper",
  mode: "orchestrator",
  status: "executing",
  phases: [{ kind: "lead", state: "running", workerorefs: [`tab:${lead}`] }],
  createdts: Date.now(),
  origintabid: origin,
  ...over,
});

// the pointer moved onto the element's centre, or off every row (to the window's corner), as the person's mouse
async function hover(h, selector) {
  const at =
    selector == null
      ? { x: 1, y: 1 }
      : await h.ev(`(() => {
        const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    })()`);
  if (at == null) return false;
  await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
  return true;
}

// which rows of the tree carry the wash a hovered run puts on its origin: an agent's id, asleep:<folder> or the folder
const LIT = `[...document.querySelectorAll("[data-agent-tree] [data-origin-lit]")].map((w) => {
    const row = w.parentElement;
    return row.getAttribute("data-agent-row") ?? (row.hasAttribute("data-asleep-group") ? "asleep:" + row.getAttribute("data-asleep-group") : row.getAttribute("data-agent-folder") ?? "?");
})`;

// the run marks the tree reads (runoriginasleepstore.ts) for one agent: gathered at once, or held out until opened
const marksOf = (h, id) =>
  agentPage(
    h,
    `const { runOriginStateAtom } = await mod("app/view/agents/runoriginasleepstore.ts");
        const m = globalStore.get(runOriginStateAtom(agentsModel())).marks;
        return { running: m.running.has(${JSON.stringify(id)}), held: m.held.has(${JSON.stringify(id)}) };`
  );

// a real click at the element's centre: press and release, as the person's mouse
async function mouse(h, selector) {
  const at = await h.ev(`(() => {
        const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    })()`);
  if (at == null) return false;
  await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: at.x, y: at.y });
  for (const type of ["mousePressed", "mouseReleased"]) {
    await h.cdp("Input.dispatchMouseEvent", {
      type,
      x: at.x,
      y: at.y,
      button: "left",
      buttons: type === "mousePressed" ? 1 : 0,
      clickCount: 1,
    });
  }
  return true;
}

export default function (kit) {
  const { polishWaitFor, polishNap } = kit;
  const { makeTab, closeTabs } = tabFixtures(kit);

  return [
    {
      name: NAME,
      surface: "agent",
      async arrange(h) {
        const ctx = {};
        // a throw past this point still returns ctx, so teardown undoes whatever was already set
        try {
          await h.goto("agent");
          ctx.focusBefore = await agentPage(h, `return globalStore.get(agentsModel().focusIdAtom) ?? null;`);
          const since = Date.now() - SLEPT_FOR_MS;
          ctx.ids = [];
          for (const label of ["asleep-one", "asleep-two"]) {
            const tab = await makeTab(h, ctx, {
              label,
              blockMeta: {
                view: "term",
                cmd: "claude",
                "cmd:cwd": "~",
                "cmd:args": ["--resume", `arc-verify-${label}`],
                "agent:sleeping": since,
                "agent:sleepfreed": 200 * 2 ** 20,
                ...(label === "asleep-two" ? { "agent:transcriptpath": LATER_TRANSCRIPT } : {}),
              },
              tabMeta: { "session:project": PROJECT },
            });
            ctx.ids.push(tab.tabId);
          }
          // the awake agent that keeps the folder from being sleepers only (closed in step 5)
          const awake = await makeTab(h, ctx, {
            label: "asleep-awake",
            blockMeta: { view: "term", cmd: "claude", "cmd:cwd": "~", "cmd:args": ["--resume", "arc-verify-asleep-awake"] },
            tabMeta: { "session:project": PROJECT },
          });
          ctx.awakeId = awake.tabId;
          // the group starts folded: the folder is taken off the open list, and put back in teardown
          ctx.openBefore = await asleepOpen(h);
          await asleepOpen(
            h,
            ctx.openBefore.filter((p) => p !== PROJECT)
          );
          if (!(await polishWaitFor(h, `!!document.querySelector(${JSON.stringify(GROUP)})`, WAIT_MS))) {
            ctx.arrangeError = `the folder's asleep group never drew (${GROUP}): the tabs are no roster rows, or they landed in another folder than ${PROJECT}`;
          }
        } catch (e) {
          ctx.arrangeError = String(e?.message ?? e);
        }
        return ctx;
      },
      async assert(h, ctx) {
        const steps = [];
        const rec = (step, ok, detail) => steps.push({ step, ok, detail });
        if (ctx.arrangeError != null) {
          rec("arrange two sleeping agents in a folder of their own", false, ctx.arrangeError);
          return steps;
        }
        const [one, two] = ctx.ids;
        const read = () => h.ev(treeState(ctx.ids));
        try {
          // 1. folded: the group row reads "2 asleep", and neither sleeper is drawn but the one open on the
          //    surface (none of them yet, unless the app opened one of the new tabs on its own)
          await polishNap(SETTLE_MS);
          const s1 = await read();
          await shot(h, "1-folded");
          const focus1 = await agentPage(h, `return globalStore.get(agentsModel().focusIdAtom) ?? null;`);
          rec(
            "1. The folder ends in one folded `2 asleep` row, and its sleepers are not drawn (save the one open on the surface, above the row)",
            s1.group &&
              s1.label === "2 asleep" &&
              s1.open === false &&
              ctx.ids.every((id) => (id === focus1 ? s1.rows[id]?.where === "above" : s1.rows[id] == null)),
            JSON.stringify({ ...s1, focus1 })
          );

          // 1b. the second sleeper marked for later: the folded group shows the amber ribbon and 1; open, the mark is
          //     its row's own and the group shows none
          ctx.marked = await markLater(h, true);
          const later1 = await polishWaitFor(h, `${foldedLater(GROUP)} === "1"`, WAIT_MS);
          await shot(h, "1b-folded-later");
          rec(
            "1b. A sleeper marked for later puts the ribbon and 1 on its folded `2 asleep` row",
            ctx.marked && later1,
            JSON.stringify({ marked: ctx.marked, later: await h.ev(foldedLater(GROUP)) })
          );

          // 2. a click on the row unfolds it: both sleepers one level in under it, each with its moon
          const clicked2 = await mouse(h, GROUP);
          await polishWaitFor(
            h,
            `!!document.querySelector('${GROUP}[data-asleep-open]') && ${JSON.stringify(ctx.ids)}.every((id) => document.querySelector('[data-agent-tree] [data-agent-row="' + id + '"]'))`,
            WAIT_MS
          );
          await polishNap(SETTLE_MS);
          const s2 = await read();
          const open2 = await asleepOpen(h);
          const later2 = await h.ev(`({
            group: ${foldedLater(GROUP)},
            row: !!document.querySelector('[data-agent-tree] [data-agent-row="${two}"] [data-agent-later]'),
          })`);
          await shot(h, "2-open");
          rec(
            "2. A click on the row unfolds it: both sleepers show under it one level in with their moon, the marked one with its own ribbon and the group with none, and the folder is remembered as open",
            clicked2 &&
              s2.open === true &&
              ctx.ids.every(
                (id) => s2.rows[id]?.where === "below" && s2.rows[id]?.depth === "1" && s2.rows[id]?.moon
              ) &&
              later2.group == null &&
              later2.row &&
              open2.includes(PROJECT),
            JSON.stringify({ ...s2, open2, later2 })
          );

          // 3. a sleeper clicked opens its Chat (no resume: it stays asleep); the group folded again keeps that
          //    one drawn just above the row, lit as the selected row, and hides the other
          const clicked3 = await mouse(h, `[data-agent-tree] [data-agent-row="${two}"]`);
          const chat = await polishWaitFor(h, `!!document.querySelector('[data-agent-chat="${two}"]')`, WAIT_MS);
          await mouse(h, GROUP);
          await polishWaitFor(h, `!document.querySelector('${GROUP}[data-asleep-open]')`, WAIT_MS);
          await polishNap(SETTLE_MS);
          const s3 = await read();
          await shot(h, "3-open-sleeper-outside");
          rec(
            "3. The sleeper open on the surface stays drawn just above its folded group, lit as selected and still asleep; the other sleeper is folded away",
            clicked3 &&
              chat &&
              s3.open === false &&
              s3.label === "2 asleep" &&
              s3.rows[two]?.where === "above" &&
              s3.rows[two]?.depth === "0" &&
              s3.rows[two]?.selected &&
              s3.rows[two]?.moon &&
              s3.rows[one] == null,
            JSON.stringify(s3)
          );

          // 4. another agent opened, the sleeper goes back into the folded group
          await focusAgent(h, ctx.focusBefore && !ctx.ids.includes(ctx.focusBefore) ? ctx.focusBefore : one);
          await polishNap(SETTLE_MS);
          const s4 = await read();
          const moved = ctx.focusBefore && !ctx.ids.includes(ctx.focusBefore);
          await shot(h, "4-back-in-group");
          rec(
            "4. Opening another agent sends the sleeper back into the folded group",
            s4.rows[two] == null && (moved ? s4.rows[one] == null : s4.rows[one]?.where === "above"),
            JSON.stringify(s4)
          );

          // 5. the awake agent closed, the folder holds sleepers only: no asleep row, the folder row carries the count
          //    (moon and 2) and is folded as the group was, so neither sleeper shows save the one open on the surface
          await kit.waveService(h, "workspace", "CloseTab", [ctx.workspaceId, ctx.awakeId, false]);
          ctx.tabIds = ctx.tabIds.filter((id) => id !== ctx.awakeId);
          await polishWaitFor(h, `!document.querySelector(${JSON.stringify(GROUP)})`, WAIT_MS);
          await polishNap(SETTLE_MS);
          const s5 = await read();
          const folder5 = await h.ev(`(() => {
            const f = document.querySelector(${JSON.stringify(FOLDER)});
            return f == null ? null : {
                count: f.querySelector("[data-folder-asleep]")?.getAttribute("data-folder-asleep") ?? null,
                later: f.querySelector("[data-folded-later]")?.getAttribute("data-folded-later") ?? null,
                open: f.getAttribute("aria-expanded") ?? f.querySelector("[aria-expanded]")?.getAttribute("aria-expanded") ?? null,
            };
          })()`);
          const focus5 = await agentPage(h, `return globalStore.get(agentsModel().focusIdAtom) ?? null;`);
          await shot(h, "5-sleepers-only");
          rec(
            "5. A folder of sleepers only draws no asleep row: its folder row shows the moon and 2 and the marked one's ribbon and 1, folded, its sleepers hidden save the one open on the surface",
            !s5.group &&
              folder5?.count === "2" &&
              folder5?.later === "1" &&
              folder5?.open === "false" &&
              ctx.ids.every((id) => id === focus5 || s5.rows[id] == null),
            JSON.stringify({ ...s5, folder5, focus5 })
          );

          // 6. a fresh sleeper whose run still goes joins the folded group at once, though it slept only a minute
          const sleeperTab = await makeTab(h, ctx, {
            label: "asleep-run",
            blockMeta: {
              view: "term",
              cmd: "claude",
              "cmd:cwd": "~",
              "cmd:args": ["--resume", "arc-verify-asleep-run"],
              "agent:sleeping": Date.now() - 60_000,
              "agent:sleepfreed": 200 * 2 ** 20,
            },
            tabMeta: { "session:project": PROJECT },
          });
          ctx.runSleeper = sleeperTab.tabId;
          await makeTab(h, ctx, {
            label: "asleep-awake-2",
            blockMeta: { view: "term", cmd: "claude", "cmd:cwd": "~", "cmd:args": ["--resume", "arc-verify-asleep-awake-2"] },
            tabMeta: { "session:project": PROJECT },
          });
          ctx.lead = (
            await makeTab(h, ctx, {
              label: "asleep-run-lead",
              blockMeta: { view: "term", cmd: "claude", "cmd:cwd": "~", "cmd:args": ["--resume", "arc-verify-asleep-run-lead"] },
              tabMeta: { "session:project": RUN_PROJECT, "jarvis:runoref": `run:${RUN_ID}` },
            })
          ).tabId;
          await seedRun(h, leadRun(ctx.runSleeper, ctx.lead));
          await focusAgent(h, one);
          const LEAD_ROW = `[data-agent-tree] [data-agent-row="${ctx.lead}"]`;
          const SLEEPER_ROW = `[data-agent-tree] [data-agent-row="${ctx.runSleeper}"]`;
          const gathered6 = await polishWaitFor(
            h,
            `(${treeState(ctx.ids)}).label === "3 asleep" && !document.querySelector(${JSON.stringify(SLEEPER_ROW)}) && !!document.querySelector(${JSON.stringify(LEAD_ROW)})`,
            WAIT_MS
          );
          await polishNap(SETTLE_MS);
          const s6 = await read();
          const marks6 = await marksOf(h, ctx.runSleeper);
          await shot(h, "6-run-running-gathered");
          rec(
            "6. A sleeper asleep a minute whose run still goes joins the folded group at once (`3 asleep`), its row not drawn; the run's lead row shows in its own folder",
            gathered6 && s6.label === "3 asleep" && s6.open === false && marks6.running && !marks6.held,
            JSON.stringify({ ...s6, marks6 })
          );

          // 7. hovering the run's lead row lights the folded asleep row that holds its origin; leaving clears it
          const hovered7 = await hover(h, LEAD_ROW);
          const lit7 = await polishWaitFor(
            h,
            `JSON.stringify(${LIT}) === ${JSON.stringify(JSON.stringify([`asleep:${PROJECT}`]))}`,
            WAIT_MS
          );
          await shot(h, "7-hover-lights-group");
          const litOn7 = await h.ev(LIT);
          await hover(h, null);
          const cleared7 = await polishWaitFor(h, `${LIT}.length === 0`, WAIT_MS);
          rec(
            "7. Hovering the run's row lights the folded `3 asleep` row its origin is gathered in, and only it; the pointer leaving clears it",
            hovered7 && lit7 && cleared7,
            JSON.stringify({ litOn7, cleared7 })
          );

          // 8. the run ended: the sleeper comes out of the group and stays out, though its sleep is now 30 minutes old;
          //    the hover lights its own row
          await seedRun(h, leadRun(ctx.runSleeper, ctx.lead, { status: "done", completedts: Date.now() }));
          await h.rpc("setmeta", {
            oref: `block:${sleeperTab.blockId}`,
            meta: { "agent:sleeping": Date.now() - SLEPT_FOR_MS },
          });
          await agentPage(
            h,
            `await WOS.reloadWaveObject(WOS.makeORef("block", ${JSON.stringify(sleeperTab.blockId)}));
            return true;`
          );
          const out8 = await polishWaitFor(
            h,
            `(${treeState(ctx.ids)}).label === "2 asleep" && !!document.querySelector(${JSON.stringify(SLEEPER_ROW)})`,
            WAIT_MS
          );
          await polishNap(SETTLE_MS);
          const s8 = await read();
          const row8 = await h.ev(`(() => {
            const row = document.querySelector(${JSON.stringify(SLEEPER_ROW)});
            const group = document.querySelector(${JSON.stringify(GROUP)});
            return row == null ? null : {
                depth: row.getAttribute("data-tree-depth"),
                moon: row.querySelector("[data-agent-sleeping]") != null,
                where: group == null ? null : group.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING ? "below" : "above",
            };
          })()`);
          const marks8 = await marksOf(h, ctx.runSleeper);
          await hover(h, LEAD_ROW);
          const lit8 = await polishWaitFor(
            h,
            `JSON.stringify(${LIT}) === ${JSON.stringify(JSON.stringify([ctx.runSleeper]))}`,
            WAIT_MS
          );
          await shot(h, "8-run-ended-out");
          const litOn8 = await h.ev(LIT);
          await hover(h, null);
          rec(
            "8. The run ended, the sleeper leaves the group (`2 asleep`) as a row of its folder with its moon, and stays out though it slept 30 minutes; hovering the run's row lights that row",
            out8 && s8.label === "2 asleep" && row8?.depth === "0" && row8?.where === "above" && row8?.moon && marks8.held && lit8,
            JSON.stringify({ label: s8.label, row8, marks8, litOn8 })
          );

          // 9. opened (the window focused), it is a sleeper like any other: once another agent is open, the folder
          //    gathers it again
          await h.cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
          ctx.focusEmulated = true;
          await h.ev('window.dispatchEvent(new Event("focus"))');
          await focusAgent(h, ctx.runSleeper);
          const opened9 = await polishWaitFor(
            h,
            `(() => { try { const v = JSON.parse(localStorage.getItem("agent.runOpened") ?? "null"); return (v?.at?.[${JSON.stringify(ctx.runSleeper)}] ?? 0) > 0; } catch { return false; } })()`,
            WAIT_MS
          );
          await focusAgent(h, one);
          const back9 = await polishWaitFor(
            h,
            `(${treeState(ctx.ids)}).label === "3 asleep" && !document.querySelector(${JSON.stringify(SLEEPER_ROW)})`,
            WAIT_MS
          );
          await polishNap(SETTLE_MS);
          const s9 = await read();
          const marks9 = await marksOf(h, ctx.runSleeper);
          await shot(h, "9-opened-gathered-again");
          rec(
            "9. Opening the sleeper counts as seen: with another agent open, its folder gathers it again (`3 asleep`)",
            opened9 && back9 && !marks9.held && !marks9.running,
            JSON.stringify({ label: s9.label, opened9, marks9 })
          );
        } catch (e) {
          rec("the scenario ran to its end", false, String(e?.message ?? e));
        }
        return steps;
      },
      // best-effort, so one failed step does not strand the rest
      async teardown(h, ctx) {
        const step = async (what, fn) => {
          try {
            await fn();
          } catch (e) {
            console.error(`${NAME} teardown: ${what} failed: ${e?.message ?? e}`);
          }
        };
        if (ctx.marked) await step("clear the mark for later", () => markLater(h, false));
        if (ctx.focusEmulated) {
          await step("stop emulating the window's focus", () =>
            h.cdp("Emulation.setFocusEmulationEnabled", { enabled: false })
          );
        }
        if (ctx.openBefore != null) await step("put the group's fold back", () => asleepOpen(h, ctx.openBefore));
        if (ctx.focusBefore != null) await step("give the focus back", () => focusAgent(h, ctx.focusBefore));
        await step("close the fixture tabs", () => closeTabs(h, ctx));
        await step("go home", () => h.goto("cockpit"));
      },
    },
  ];
}
