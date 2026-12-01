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

import { agentPage, focusAgent, tabFixtures } from "./agent-page-fixtures.mjs";

const NAME = "asleep-group";
const PROJECT = "arc-verify-asleep";
const WAIT_MS = 15_000;
// the fold's motion (foldmotion.ts: the short exit, then the fade in after FOLD_IN_DELAY) is well over before this
const SETTLE_MS = 700;
// past ASLEEP_GATHER_MS (15 minutes): one asleep for less stays a row of its folder
const SLEPT_FOR_MS = 30 * 60_000;
const shot = (h, step) => h.shot(`cdp-shots/${NAME}-${step}.png`);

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
        if (ctx.openBefore != null) await step("put the group's fold back", () => asleepOpen(h, ctx.openBefore));
        if (ctx.focusBefore != null) await step("give the focus back", () => focusAgent(h, ctx.focusBefore));
        await step("close the fixture tabs", () => closeTabs(h, ctx));
        await step("go home", () => h.goto("cockpit"));
      },
    },
  ];
}
