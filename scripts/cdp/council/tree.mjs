// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// council-tree (docs/superpowers/plans/2026-10-21-council.md, Task 13): the council rows in the Agent tree, the New
// dialog's Council row and the palette's New council… row. The fixture project holds the round2, awaiting, done and notrun
// councils and a terminal; a second registered project holds a terminal and no council, and so no council rows. Nothing
// here starts a council or calls a model: New council only opens Setup, and Remove from queue (a queued council, step 10)
// and Pin / Unpin (the Report's tab bar and a council's row in Conversations under the Council chip, step 11) have their stop and
// pin commands replaced in the page. Step 8b (docs/superpowers/specs/2026-12-10-large-answers-fixups-design.md, decision 4)
// refuses one councilget in the page, so a council that ends with no answer reaches the page as a brief list row. Steps 11d to 11f (docs/superpowers/plans/2026-11-03-council-ux.md, Task 6) check the tree rule with two
// councils placed three days back and marked opened: the pinned one drawn at its folder's top, the unpinned one off the
// tree, and Unpin from the Report taking the pinned one off too. Step 11g
// (docs/superpowers/plans/2026-11-03-council-ux-fix-1.md) does the same for a pinned, stopped council with no summary,
// whose ended time is its `updated`: Unpin from its row under the Council chip takes it off the tree. Step 11b checks the tree
// offers no Pin and that a pinned council's menu offers Unpin, 11h that Close takes an ended council off the tree, and
// 11i that Resume (on a council the tree no
// longer lists) puts it back in the tree and opens its Discussion with the box focused. A project's councils carry no
// label: they are peers of its agents.
//
// The hooks are called by councilscenarios.mjs as arrange(h, fx), assert(h, ctx, fx), teardown(h, ctx, fx). The tree is
// read as one flat list (the rows of [data-agent-active-rows] in the order they are drawn), cut at each project's folder.
//
// Steps 1 to 11 expect the four councils and no agent rows. Steps 12 on (docs/superpowers/plans/2026-10-29-council-live-agents.md,
// Task 10) put the room's two live agents in the tree (the fixture roster, writeRoomRoster, which reloads the page), seat
// them in the `room` councils and a queued one behind them, check that ArrowDown and ArrowUp skip the council rows
// (step 14b), and drive the tree's multi-select with real clicks: Ctrl+click,
// Shift+click, a plain click, the right-click menu and its Discuss together, which opens Setup with both agents seated.
// The second agent works in a second registered project (ROOM_AGENTS), so Discuss together can find its path.

import { agentPage } from "../agent-page-fixtures.mjs";
import { waitFor } from "../attach.mjs";
import {
    announceCouncil,
    arrangeCouncilProject,
    COUNCIL_ID_PREFIX,
    COUNCIL_PROJECT,
    councilFixtureId,
    loadCouncilFixture,
    openCouncil,
    openSetupFromNew,
    restoreRoomRoster,
    ROOM_AGENTS,
    rpcCalls,
    seedCouncil,
    stubRpc,
    teardownCouncilProject,
    unstubRpc,
    writeCouncil,
    writeRoomRoster,
} from "./fixtures.mjs";

export const EMPTY_PROJECT = "council-empty";

// oldest first: the tree lists them newest first, so the order they are written in is not the order they are drawn in
const SEEDED = ["notrun", "done", "awaiting", "round2"];
const TREE_ORDER = ["round2", "awaiting", "done", "notrun"];
const METAS = ["Running", "Waiting on you", "Done", "Not run"];

const ROWS_WAIT_MS = 10_000;
const UI_WAIT_MS = 5_000;
const NOTICE_SETTLE_MS = 600;
const DAY_MS = 24 * 60 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// the corner toasts whose text holds `text`, and the row's meta and unread dot, as the page shows them
const toastsWith = (text) =>
    `[...document.querySelectorAll("[data-notification-toast]")].filter((t) => (t.textContent || "").includes(${JSON.stringify(text)}))`;
const rowMeta = (id) =>
    `(document.querySelector(${JSON.stringify(`[data-council-row="${id}"] [data-council-meta]`)})?.textContent ?? "").trim()`;
const unreadDot = (id) => `!!document.querySelector(${JSON.stringify(`[data-council-row="${id}"] [data-council-unread]`)})`;

// every row of the Active tree in the order drawn, each reduced to what a step reads
const TREE_ROWS = `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    return [...document.querySelectorAll("[data-agent-active-rows] > *")].map((w) => {
        const folder = w.querySelector("[data-project-folder]");
        if (folder) return { kind: "folder", project: folder.dataset.projectFolder };
        const row = w.querySelector("[data-council-row]");
        if (row) {
            return {
                kind: "council",
                id: row.dataset.councilRow,
                feature: flat(row.querySelector("[data-council-feature]")),
                meta: flat(row.querySelector("[data-council-meta]")),
                tone: row.dataset.councilTone,
                current: row.getAttribute("aria-current") === "true",
            };
        }
        if (w.querySelector("[data-project-divider]")) return { kind: "divider" };
        if (w.querySelector("[data-agent-terminal-row]")) return { kind: "terminal" };
        return { kind: "other" };
    });
})()`;

// the rows under one project's folder, up to the next folder; null when the tree has no such folder
function folderRows(rows, project) {
    const at = rows.findIndex((r) => r.kind === "folder" && r.project === project);
    if (at < 0) return null;
    const next = rows.findIndex((r, i) => i > at && r.kind === "folder");
    return rows.slice(at + 1, next < 0 ? undefined : next);
}

// a meta's color next to the token it should be drawn in, both as the browser computes them
const metaColor = (id, token) => `(() => {
    const probe = document.createElement("span");
    probe.style.color = ${JSON.stringify(`var(--color-${token})`)};
    document.body.appendChild(probe);
    const want = getComputedStyle(probe).color;
    probe.remove();
    const meta = document.querySelector(${JSON.stringify(`[data-council-row="${id}"] [data-council-meta]`)});
    return { want, got: meta ? getComputedStyle(meta).color : null };
})()`;

const present = (selector) => `!!document.querySelector(${JSON.stringify(selector)})`;
const click = (selector) => `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    el.click();
    return true;
})()`;

// Input.dispatchMouseEvent's modifiers bitmask: Ctrl=2, Meta=4, Shift=8. The tree toggles on Ctrl or Cmd, and Control+click
// is the right click on a Mac, so the toggle is Command there
const TOGGLE_BIT = process.platform === "darwin" ? 4 : 2;
const SHIFT_BIT = 8;

// a real click (or right click) at the middle of the first element `selector` matches, with the modifiers held; false when
// it is not on screen
async function mouseOn(h, selector, { button = "left", modifiers = 0 } = {}) {
    const box = await h.ev(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        el?.scrollIntoView({ block: "nearest" });
        const r = el?.getBoundingClientRect();
        return r && r.width > 0 ? { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } : null;
    })()`);
    if (box == null) return false;
    const held = button === "right" ? 2 : 1;
    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y, modifiers });
    await h.cdp("Input.dispatchMouseEvent", {
        type: "mousePressed",
        x: box.x,
        y: box.y,
        button,
        buttons: held,
        clickCount: 1,
        modifiers,
    });
    await h.cdp("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        x: box.x,
        y: box.y,
        button,
        buttons: 0,
        clickCount: 1,
        modifiers,
    });
    return true;
}

// the pointer moved onto the middle of the first element `selector` matches, with no click; false when it is not on
// screen
async function hoverOn(h, selector) {
    const box = await h.ev(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        el?.scrollIntoView({ block: "nearest" });
        const r = el?.getBoundingClientRect();
        return r && r.width > 0 ? { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } : null;
    })()`);
    if (box == null) return false;
    await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y });
    return true;
}

// hoverOn until shown holds, hovering again at the row's current place each try: a row that moves under the pointer
// (a council just pinned climbs to its folder's top) leaves the hover on whichever row took its place
async function hoverUntil(h, selector, shown, tries = 5, ms = 1500) {
    for (let i = 0; i < tries; i++) {
        if (await hoverOn(h, selector)) {
            if (await waitFor((e) => h.ev(e), shown, ms)) return true;
        } else {
            await new Promise((r) => setTimeout(r, 200));
        }
    }
    return false;
}

// every agent and council row of the Active tree that is on screen, with its box, as the page draws it this instant
const ROW_RECTS = `(() => [...document.querySelectorAll("[data-agent-active-rows] :is([data-agent-row], [data-council-row])")].flatMap((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0
        ? [{ id: el.dataset.councilRow ?? el.dataset.agentRow, top: r.top, bottom: r.bottom }]
        : [];
}))()`;

// The tree has settled once two reads of every row's box, 100 ms apart, are equal. The rows are layout-animated, so a
// council just pinned slides to its folder's top across the rows above it: a shot or a measure taken mid-slide sees them
// cross. False when it is still moving after `ms`.
async function treeSettled(h, ms = 2_000) {
    let last = JSON.stringify(await h.ev(ROW_RECTS));
    for (const end = Date.now() + ms; Date.now() < end; ) {
        await sleep(100);
        const now = JSON.stringify(await h.ev(ROW_RECTS));
        if (now === last) return true;
        last = now;
    }
    return false;
}

// the pairs of rows (as `idA|idB`, with the pixels they share) whose vertical ranges overlap by more than 1 px
function overlappingRows(rects) {
    const pairs = [];
    for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
            const shared = Math.min(rects[i].bottom, rects[j].bottom) - Math.max(rects[i].top, rects[j].top);
            if (shared > 1) pairs.push(`${rects[i].id}|${rects[j].id}:${Math.round(shared)}px`);
        }
    }
    return pairs;
}

async function pressEscape(h) {
    for (const type of ["keyDown", "keyUp"]) {
        await h.cdp("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    }
}

// Councils (every council, the ones the tree no longer lists too) is Library's Conversations with the Council chip on, as `g o`
// opens it (showLibraryCouncils), reached from the rail. The rail clears Library's jump trail, so Escape there would go home to
// the Cockpit: the steps return to the Agent tree by its own rail item, with the chip put back off first (it is Library's own
// state, which outlives the surface)
const COUNCIL_CHIP = '[data-history-chip="council"]';
async function openCouncilsList(h) {
    await h.goto("library");
    await agentPage(
        h,
        `const L = await mod("app/view/library/librarystore.ts");
        L.showLibraryCouncils(agentsModel());
        return true;`
    );
    return waitFor(
        (e) => h.ev(e),
        `document.querySelector(${JSON.stringify(COUNCIL_CHIP)})?.getAttribute("aria-pressed") === "true" && !!document.querySelector("[data-history-list]")`,
        UI_WAIT_MS
    );
}
async function leaveCouncilsList(h) {
    await agentPage(
        h,
        `const L = await mod("app/view/library/librarystore.ts");
        globalStore.set(L.libraryConvKindsAtom, { judge: false, council: false });
        return true;`
    );
    await h.goto("agent");
}

// ArrowDown or ArrowUp through the real input pipeline. They step agents only while focus is inside the Agent tree (and
// the centre is at rest), so the caller puts the focus there first: this takes none
const ARROW_CODES = { ArrowDown: 40, ArrowUp: 38 };
async function pressArrow(h, key) {
    for (const type of ["keyDown", "keyUp"]) {
        await h.cdp("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: ARROW_CODES[key] });
    }
}

// the agent, terminal and council rows of the Active tree in the order drawn, each with its id and, for the first two,
// whether it reads as selected: the focused row has no data attribute, only the selected fill. The arrows step through
// the first two (treeNavIds); a council row is no focus target.
const NAV_ROWS = `(() => {
    const tree = document.querySelector("[data-agent-active-rows]");
    const rows = tree?.querySelectorAll("[data-agent-row], [data-agent-terminal-row], [data-council-row]") ?? [];
    return [...rows].map((r) => {
        if (r.hasAttribute("data-council-row")) return { kind: "council", id: r.dataset.councilRow };
        const terminal = r.hasAttribute("data-agent-terminal-row");
        return {
            kind: terminal ? "terminal" : "agent",
            id: terminal ? r.dataset.agentTerminalRow : r.dataset.agentRow,
            selected: r.classList.contains("bg-surface-selected"),
        };
    });
})()`;
const selectedNavId = (id) => `${NAV_ROWS}.find((r) => r.selected)?.id === ${JSON.stringify(id)}`;

// the agent rows the tree draws as picked (Ctrl/Cmd+click, Shift+click), and the right-click menu's rows, as the page shows them
const PICKED = `[...document.querySelectorAll("[data-agent-picked]")].map((e) => e.dataset.agentRow).sort()`;
const MENU_ITEMS = `[...document.querySelectorAll("[data-menu-item]")].map((e) => e.dataset.menuItem)`;
const sameIds = (got, want) => JSON.stringify([...(got ?? [])].sort()) === JSON.stringify([...want].sort());
// the `in council` tag at the end of an agent row's second line, and the row's text
const inCouncilTag = (id) =>
    `(document.querySelector(${JSON.stringify(`[data-agent-row="${id}"] [data-agent-in-council]`)})?.textContent ?? "").trim()`;

const PALETTE_INPUT = `document.querySelector('input[data-palette-input]')`;
// React reads the palette's keys off its input's own keydown, so they go there
const paletteEnter = `(() => {
    const el = ${PALETTE_INPUT};
    if (!el) return false;
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
    return true;
})()`;
const paletteType = (text) => `(() => {
    const el = ${PALETTE_INPUT};
    if (!el) return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(text)});
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
})()`;
const PALETTE_SELECTED = `(() => {
    const row = document.querySelector('input[data-palette-input]')
        ?.closest('[role="dialog"]')
        ?.querySelector('[role="listbox"][aria-label="Results"] button[data-idx][aria-selected="true"]');
    return (row?.textContent ?? "").replace(/\\s+/g, " ").trim();
})()`;

export const councilTree = {
    async arrange(h, fx) {
        // the room's second agent works in a project of its own, which has to be registered for its path to be known
        const ctx = await arrangeCouncilProject(h, fx, { extraProjects: [EMPTY_PROJECT, ROOM_AGENTS[1].project] });
        try {
            ctx.ids = {};
            // seedCouncil announces each one, so the tree (already loaded, empty) reads the list again
            for (const name of SEEDED) ctx.ids[name] = await seedCouncil(h, ctx, name);
            // best effort: the tree is mounted while the surface is hidden, so the rows can be waited for before goto, and
            // the scenario's first shot then shows them. The first step reads them again and says what is missing.
            await waitFor(
                (e) => h.ev(e),
                `document.querySelectorAll("[data-council-row]").length === ${SEEDED.length}`,
                ROWS_WAIT_MS
            );
        } catch (e) {
            await teardownCouncilProject(h, ctx).catch(() => {});
            throw e;
        }
        return ctx;
    },

    async assert(h, ctx, fx) {
        const steps = [];
        const rec = (step, ok, detail) => steps.push({ step, ok, detail });
        const expected = TREE_ORDER.map((n) => councilFixtureId(n));
        const rows = () => h.ev(TREE_ROWS);
        const until = (expr, ms = UI_WAIT_MS) => waitFor((e) => h.ev(e), expr, ms);

        await until(`document.querySelectorAll("[data-council-row]").length === ${SEEDED.length}`, ROWS_WAIT_MS);
        const all = await rows();

        // 1. the fixture project's folder
        const mine = folderRows(all, COUNCIL_PROJECT);
        const councils = (mine ?? []).filter((r) => r.kind === "council");
        const tail = (mine ?? []).slice(councils.length);
        rec(
            "1. the fixture project's folder lists four councils newest first with no label, ahead of its terminal, with no New council row",
            mine != null &&
                (mine ?? [])[0]?.kind === "council" &&
                !(mine ?? []).some((r) => r.kind === "other") &&
                councils.length === expected.length &&
                councils.every((c, i) => c.id === expected[i]) &&
                tail.every((r) => r.kind === "divider" || r.kind === "terminal") &&
                tail.some((r) => r.kind === "terminal"),
            JSON.stringify(mine)
        );

        // 2. their metas
        rec(
            "2. their metas read Running, Waiting on you, Done and Not run",
            councils.length === METAS.length && councils.every((c, i) => c.meta === METAS[i]),
            JSON.stringify(councils.map((c) => ({ id: c.id, meta: c.meta, tone: c.tone })))
        );

        // 3. the Waiting on you meta is the amber token, drawn apart from the working and muted ones
        const asking = await h.ev(metaColor(councilFixtureId("awaiting"), "asking"));
        const working = await h.ev(metaColor(councilFixtureId("round2"), "working"));
        const muted = await h.ev(metaColor(councilFixtureId("done"), "muted"));
        rec(
            "3. the Waiting on you meta is drawn in the amber token, Running in the working one and Done in the muted one",
            asking.got != null &&
                asking.got === asking.want &&
                working.got === working.want &&
                muted.got === muted.want &&
                asking.want !== working.want &&
                asking.want !== muted.want,
            JSON.stringify({ asking, working, muted })
        );

        // 4. the project with no council
        const empty = folderRows(all, EMPTY_PROJECT);
        rec(
            "4. the project with no council has no council rows: its folder holds only its terminal",
            empty != null && empty.length > 0 && empty.every((r) => r.kind === "terminal"),
            JSON.stringify(empty)
        );

        // 4b. each row reads as a chat-list row (docs/superpowers/specs/2026-11-02-council-chat-rows-design.md): two seat
        // circles overlapped in a 32px square (the first two panel seats, UX and RAM, the front one ringed), the feature,
        // and under it the state word then ` · <age>`; the Running council's picture carries the working dot
        const chat = await h.ev(`(() => {
            const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
            return ${JSON.stringify(expected)}.map((id) => {
                const row = document.querySelector('[data-council-row="' + id + '"]');
                const pic = row?.querySelector("[data-council-seats]");
                const discs = [...(pic?.querySelectorAll("[data-council-seat]") ?? [])];
                const feature = row?.querySelector("[data-council-feature]");
                const meta = row?.querySelector("[data-council-meta]");
                const age = row?.querySelector("[data-council-age]");
                return {
                    id,
                    row: row ? box(row).h : null,
                    pic: pic ? box(pic) : null,
                    seats: discs.map((d) => d.dataset.councilSeat),
                    discs: discs.map(box),
                    ring: discs.map((d) => getComputedStyle(d).boxShadow !== "none"),
                    dot: pic?.dataset.councilDot ?? null,
                    twoLines: !!feature && !!meta && box(meta).y >= box(feature).y + box(feature).h - 1,
                    age: (age?.textContent ?? "").replace(/\\s+/g, " ").trim(),
                };
            });
        })()`);
        const chatOk = (r) =>
            r.pic != null &&
            Math.round(r.pic.w) === 32 &&
            Math.round(r.pic.h) === 32 &&
            r.seats.join() === "UX,RA" &&
            r.discs.every((d) => Math.round(d.w) === 22) &&
            // the back circle sits top right, the front one bottom left, and they overlap
            r.discs[0].x > r.discs[1].x &&
            r.discs[0].y < r.discs[1].y &&
            r.discs[1].x + r.discs[1].w > r.discs[0].x &&
            r.ring[0] === false &&
            r.ring[1] === true &&
            r.twoLines &&
            /^· (<1m|\d+[mhd])$/.test(r.age) &&
            r.row >= 40 &&
            r.row <= 48;
        rec(
            "4b. each council row is a chat-list row: two overlapped seat circles (UX, RA; the front one ringed), the feature over `state · age`, about 44px tall, and the Running one's picture dotted working",
            chat.length === expected.length &&
                chat.every(chatOk) &&
                chat.every((r, i) => r.dot === (i === 0 ? "working" : null)),
            JSON.stringify(chat)
        );
        await h.shot("cdp-shots/council-tree-chat-rows.png");

        // 5. a council row opens its Discussion, and reads as selected there
        const round2 = councilFixtureId("round2");
        await h.ev(click(`[data-council-row="${round2}"]`));
        const discussion = await until(present("[data-council-discussion]"));
        const afterOpen = (folderRows(await rows(), COUNCIL_PROJECT) ?? []).filter((r) => r.kind === "council");
        rec(
            "5. clicking the Running row opens that council's Discussion",
            discussion && afterOpen.filter((c) => c.current).map((c) => c.id).join() === round2,
            JSON.stringify(afterOpen.map((c) => ({ id: c.id, current: c.current })))
        );

        // 6. New → Council → the project with no council → Set up council opens Setup there
        await h.ev(`window.__openLauncher?.("agent")`);
        await until(present("[data-launcher]"));
        await fx.openLauncherStart(h);
        await until(present('[data-start-row="council"]'));
        await h.ev(click('[data-start-row="council"]'));
        await until(present("[data-launcher-council-note]"));
        await h.shot("cdp-shots/council-tree-new-dialog.png");
        const fromNew = await openSetupFromNew(h, EMPTY_PROJECT, fx);
        rec(
            "6. the New dialog's Council row, with a project picked, reads Set up council and opens Setup",
            fromNew.ok && fromNew.label === "Set up council",
            JSON.stringify(fromNew)
        );
        await h.shot("cdp-shots/council-tree-setup-from-new.png");

        // 7. back on a council, the palette's New council… row opens Setup again
        await h.ev(click(`[data-council-row="${round2}"]`));
        const back = await until(`${present("[data-council-discussion]")} && !${present("[data-council-setup]")}`);
        const opened = await fx.openPalette(h);
        let picked = "";
        let viaPalette = false;
        if (opened) {
            await h.ev(paletteType("New council"));
            await until(`(${PALETTE_SELECTED}).startsWith("New council")`, 3000);
            picked = await h.ev(PALETTE_SELECTED);
            await h.ev(paletteEnter);
            viaPalette = await until(present("[data-council-setup]"));
        }
        rec(
            "7. the palette's New council… row (search, Enter) opens Setup",
            back && opened && picked.startsWith("New council") && viaPalette,
            JSON.stringify({ back, opened, picked, viaPalette })
        );

        // 8. a council that ends while you are on Setup: a toast, an unread dot, and the toast opens its Summary
        const away = `${COUNCIL_ID_PREFIX}ended-away`;
        await seedCouncil(h, ctx, "round2", { id: away });
        const running = await until(`${rowMeta(away)} === "Running"`);
        const onSetup = await h.ev(present("[data-council-setup]"));
        writeCouncil(ctx, "done", { id: away });
        await announceCouncil(h, ctx, away);
        const toasted = await until(`${toastsWith("Council done")}.length === 1`);
        const dotted = await until(`${unreadDot(away)} && ${rowMeta(away)} === "Done"`);
        await h.shot("cdp-shots/council-tree-ended.png");
        const clicked = await h.ev(`(() => {
            const t = ${toastsWith("Council done")}[0];
            if (!t) return false;
            t.click();
            return true;
        })()`);
        const summary = await until(present("[data-council-summary]"));
        const read = await until(`!${unreadDot(away)}`);
        rec(
            "8. a council that ends while Setup shows raises a Council done toast and an unread dot; the toast opens its Summary and clears the dot",
            running && onSetup && toasted && dotted && clicked && summary && read,
            JSON.stringify({ running, onSetup, toasted, dotted, clicked, summary, read })
        );

        // 8b. a council that ends with no answer, its summary opening with more than 1,000 runes before the line the toast
        // reads, reaches the page as a brief list row. The page's rpc client refuses every councilget for it until the page's
        // list holds its ended row, so each change event's read (the announce below, and the one wavesrv's folder watch
        // publishes for the file) fails and reloadChanged falls back to the brief list read, whose row cuts the text to 1,000
        // runes. Refusing only the first councilget is not enough: the other event's read would then put the whole council
        // in the list. A store subscription records the first row the list holds for it that says done, which is what the
        // toast's notice is drawn from. The toast's own read (councilnotifysync.tsx wholeBody) comes after that row landed,
        // so it goes through, and the toast says the line of the whole council, the one endedNotice gives for it (spec
        // 2026-12-10-large-answers-fixups, decision 4), and not the feature the cut row alone would fall to.
        const longEnd = `${COUNCIL_ID_PREFIX}ended-long`;
        const longLine = "Ship the Stage fix first.";
        // 1,800 runes of quote marks with nothing after them (lines that strip to nothing), then the line
        const longText = `${"> \n".repeat(600)}${longLine} The rest waits on a measurement.`;
        await seedCouncil(h, ctx, "round2", { id: longEnd });
        const longRunning = await until(`${rowMeta(longEnd)} === "Running"`);
        // step 8's toast, taken away by its click, is still in the page while it leaves: wait for it to go
        const noneBefore = await until(`${toastsWith("Council done")}.length === 0`);
        const watchFirstDone = `const S = await mod("app/view/agents/councilstore.ts");
            window.__councilFirstDoneOff?.();
            window.__councilFirstDone = null;
            const read = () => (globalStore.get(S.councilListAtom("")) ?? []).find((c) => c.id === ${JSON.stringify(longEnd)});
            window.__councilFirstDoneOff = globalStore.sub(S.councilListAtom(""), () => {
                const row = read();
                if (window.__councilFirstDone == null && row?.state === "done") {
                    window.__councilFirstDone = { runes: [...(row.summary?.text ?? "")].length };
                }
            });
            return true;`;
        const unwatchFirstDone = `window.__councilFirstDoneOff?.(); delete window.__councilFirstDoneOff; true`;
        const refuseUntilListed = `(() => {
            const client = window.TabRpcClient;
            if (client.__councilGetRefused) return false;
            const orig = client.wshRpcCall;
            client.__councilGetRefused = orig;
            window.__councilGetSeen = { calls: 0, refused: 0 };
            client.wshRpcCall = function (command, data, opts) {
                if (command === "councilget" && data?.id === ${JSON.stringify(longEnd)}) {
                    const seen = window.__councilGetSeen;
                    seen.calls++;
                    if (window.__councilFirstDone == null) {
                        seen.refused++;
                        return Promise.reject(new Error("cdp: councilget is refused until the list holds the ended row"));
                    }
                }
                return orig.call(this, command, data, opts);
            };
            return true;
        })()`;
        const refuseOff = `(() => {
            const client = window.TabRpcClient;
            if (!client?.__councilGetRefused) return false;
            client.wshRpcCall = client.__councilGetRefused;
            delete client.__councilGetRefused;
            return true;
        })()`;
        let longWritten = null;
        let longRow = null;
        let longFirst = null;
        let longSeen = null;
        let longBodies = [];
        let longToasted = false;
        let longDotted = false;
        let longOpened = false;
        let longRead = false;
        let wrapped = false;
        try {
            await agentPage(h, watchFirstDone);
            wrapped = await h.ev(refuseUntilListed);
            writeCouncil(ctx, "done", {
                id: longEnd,
                edit: (c) => {
                    delete c.summary.answer;
                    c.summary.text = longText;
                    longWritten = c;
                },
            });
            await announceCouncil(h, ctx, longEnd);
            longToasted = await until(`${toastsWith("Council done")}.length === 1`);
            longDotted = await until(`${unreadDot(longEnd)} && ${rowMeta(longEnd)} === "Done"`);
            // a second toast would come from the list changing again: none does
            await sleep(NOTICE_SETTLE_MS);
            longBodies = await h.ev(
                `${toastsWith("Council done")}.map((t) => (t.children[1]?.textContent ?? "").trim())`
            );
            longSeen = await h.ev(`window.__councilGetSeen ?? null`);
            // the first row the list held for it that said done: the brief row, its text cut to 1,000 runes
            longFirst = await h.ev(`window.__councilFirstDone ?? null`);
            // what the list holds for it now (a later read can have put the whole council in it)
            longRow = await agentPage(
                h,
                `const S = await mod("app/view/agents/councilstore.ts");
                const row = (globalStore.get(S.councilListAtom("")) ?? []).find((c) => c.id === ${JSON.stringify(longEnd)});
                return { state: row?.state ?? null, runes: [...(row?.summary?.text ?? "")].length };`
            );
            await h.shot("cdp-shots/council-tree-ended-long.png");
            // the toast's click opens its Summary and clears the dot, as in step 8; it also takes the toast away
            await h.ev(`(() => {
                const t = ${toastsWith("Council done")}[0];
                if (!t) return false;
                t.click();
                return true;
            })()`);
            longOpened = await until(present("[data-council-summary]"));
            longRead = await until(`!${unreadDot(longEnd)}`);
        } finally {
            await h.ev(refuseOff);
            await h.ev(unwatchFirstDone);
        }
        const longWhole = await agentPage(
            h,
            `const N = await mod("app/view/agents/councilnotify.ts");
            const next = ${JSON.stringify(longWritten)};
            return N.endedNotice({ ...next, state: "running" }, next, false);`
        );
        rec(
            "8b. a council that ends with no answer and a summary whose first line lies past 1,000 runes, reaching the page as a brief list row, raises one Council done toast whose body is that line, the one endedNotice gives for the whole council, and the toast opens its Summary",
            longRunning &&
                noneBefore &&
                wrapped === true &&
                longFirst?.runes === 1000 &&
                longSeen?.refused >= 1 &&
                longSeen.calls > longSeen.refused &&
                longToasted &&
                longDotted &&
                longBodies.length === 1 &&
                longBodies[0] === longLine &&
                longWhole?.body === longLine &&
                longBodies[0] === longWhole.body &&
                longBodies[0] !== loadCouncilFixture("round2").feature.trim() &&
                longOpened &&
                longRead,
            JSON.stringify({
                longRunning,
                noneBefore,
                wrapped,
                longFirst,
                longRow,
                longSeen,
                longToasted,
                longDotted,
                longBodies,
                longWhole,
                longOpened,
                longRead,
            })
        );

        // 9. one that ends while you are looking at it says nothing
        const seen = `${COUNCIL_ID_PREFIX}ended-seen`;
        await seedCouncil(h, ctx, "round2", { id: seen });
        await until(`${rowMeta(seen)} === "Running"`);
        await openCouncil(h, seen, "discussion");
        writeCouncil(ctx, "done", { id: seen });
        await announceCouncil(h, ctx, seen);
        const ended = await until(`${rowMeta(seen)} === "Done"`);
        await sleep(NOTICE_SETTLE_MS);
        const stray = await h.ev(`${toastsWith("Council done")}.length`);
        const dot = await h.ev(unreadDot(seen));
        rec(
            "9. a council that ends while its Discussion is open raises no toast and no dot",
            ended && stray === 0 && dot === false,
            JSON.stringify({ ended, stray, dot })
        );

        // 10. a queued council: its row names the council it waits on, and Remove from queue asks wavesrv to stop it
        const queued = `${councilFixtureId("round1")}-queued`;
        const ahead = loadCouncilFixture("round2").feature;
        await seedCouncil(h, ctx, "round1", {
            id: queued,
            edit: (c) => {
                c.state = "queued";
                c.round = 0;
                c.queuedafter = councilFixtureId("round2");
            },
        });
        const wording = `Queued · after ${ahead}`;
        const worded = await until(`${rowMeta(queued)} === ${JSON.stringify(wording)}`);
        const queuedRow = (folderRows(await rows(), COUNCIL_PROJECT) ?? []).find((r) => r.kind === "council" && r.id === queued);
        const removeOf = (id) =>
            `document.querySelector(${JSON.stringify(`[data-council-row="${id}"]`)})?.parentElement?.querySelector('[data-council-act="remove"]')`;
        // a running or waiting council offers no Remove: it offers Pin (step 11b), not this
        const offered = await h.ev(
            `${removeOf(queued)}?.title === "Remove from queue" && !${removeOf(councilFixtureId("round2"))} && !${removeOf(councilFixtureId("awaiting"))}`
        );
        await h.shot("cdp-shots/council-tree-queued.png");
        await stubRpc(h, ["CouncilStopCommand"]);
        const removed = await h.ev(`(() => {
            const el = ${removeOf(queued)};
            if (!el) return false;
            el.click();
            return true;
        })()`);
        await until(`(window.__arcCouncilStub?.calls ?? []).filter((c) => c.name === "CouncilStopCommand").length >= 1`);
        const stops = await rpcCalls(h, "CouncilStopCommand");
        await unstubRpc(h);
        rec(
            "10. a queued council reads Queued · after <the council it waits on> in the muted tone and offers one Remove from queue, which asks to stop it",
            worded &&
                queuedRow?.tone === "muted" &&
                offered &&
                removed &&
                stops.length === 1 &&
                stops[0].data?.id === queued,
            JSON.stringify({ wording, queuedRow, offered, removed, stops })
        );

        // 11a. Pin in the Report's actions menu (…): an unpinned council's row reads Pin and asks wavesrv to pin it; once
        // the pin is saved the menu's button is marked pinned and the row reads Unpin. Nothing in the Report offers Close or
        // Reopen any more.
        const doneId = councilFixtureId("done");
        await openCouncil(h, doneId, "summary");
        const menuButton = "[data-council-tabbar] [data-council-actions]";
        const pinIn = `document.querySelector("[data-council-pin]")`;
        const pinText = `(${pinIn}?.textContent ?? "").trim()`;
        await until(present(menuButton));
        await h.ev(click(menuButton));
        const unpinnedShown = await until(`${pinIn}?.dataset.councilPin === "pin" && ${pinText} === "Pin"`);
        await stubRpc(h, ["CouncilPinCommand"]);
        // a click on the row runs it and closes the menu
        await h.ev(`${pinIn}?.click()`);
        await until(`(window.__arcCouncilStub?.calls ?? []).filter((c) => c.name === "CouncilPinCommand").length >= 1`);
        const pins = await rpcCalls(h, "CouncilPinCommand");
        await unstubRpc(h);
        // what wavesrv saves for that pin
        writeCouncil(ctx, "done", { edit: (c) => (c.pinned = Date.now()) });
        await announceCouncil(h, ctx, doneId);
        // the pinned council climbs to its folder's top: wait for it to be there, then for the slide to end, before the rows
        // are measured and the shot below is taken (the first read of a tree that has not started to move would pass for settled)
        const atTop = await until(`(() => {
            const first = document.querySelector("[data-agent-active-rows] [data-council-row]");
            return first?.dataset.councilRow === ${JSON.stringify(doneId)};
        })()`);
        const settled = atTop && (await treeSettled(h));
        const rects = await h.ev(ROW_RECTS);
        const crossed = overlappingRows(rects);
        rec(
            "11a. once the pinned council has slid to its folder's top and the tree has settled, no two rows overlap by more than a pixel",
            // the councils are measured, or no pair would overlap either
            atTop && settled && rects.length >= SEEDED.length && crossed.length === 0,
            JSON.stringify({ atTop, settled, measured: rects.length, crossed })
        );
        const markedPinned = await until(`document.querySelector(${JSON.stringify(menuButton)})?.dataset.pinned === "true"`);
        await h.ev(click(menuButton));
        const pinnedShown = markedPinned && (await until(`${pinIn}?.dataset.councilPin === "pinned" && ${pinText} === "Unpin"`));
        const noClose = await h.ev(`!document.querySelector("[data-council-close]")`);
        await h.shot("cdp-shots/council-report-pinned.png");
        // the menu holds the focus, so the first Escape closes it; the second goes back to the terminal for the steps that
        // follow
        await pressEscape(h);
        await until(`!document.querySelector("[data-menu-item]")`);
        await pressEscape(h);
        rec(
            "11a. the Report's actions menu offers Pin, which asks wavesrv to pin the council, and reads Unpin once it is saved",
            unpinnedShown &&
                pins.length === 1 &&
                pins[0].data?.id === doneId &&
                pins[0].data?.pinned === true &&
                pinnedShown &&
                noClose,
            JSON.stringify({ unpinnedShown, pins, pinnedShown, noClose })
        );

        // 11b. the tree offers no Pin: a pinned council (it stays in the tree) and a running one have no hover button at
        // all, and once the pinned one is unpinned (an ended council within its day) its hover button is Close
        const actOf = (id, act) =>
            `document.querySelector(${JSON.stringify(`[data-council-row="${id}"]`)})?.parentElement?.querySelector('[data-council-act="${act}"]')`;
        const anyActOf = (id) =>
            `!!document.querySelector(${JSON.stringify(`[data-council-row="${id}"]`)})?.parentElement?.querySelector("[data-council-act]")`;
        const actShown = (id, act) => `(() => {
            const el = ${actOf(id, act)};
            return !!el && getComputedStyle(el.parentElement).opacity === "1";
        })()`;
        const runningId = councilFixtureId("round2");
        const stays = await until(present(`[data-council-row="${doneId}"]`));
        await hoverUntil(h, `[data-council-row="${doneId}"] [data-council-feature]`, "true");
        const pinnedBare = await h.ev(`!${anyActOf(doneId)}`);
        await h.shot("cdp-shots/council-tree-pinned-bare.png");
        await hoverUntil(h, `[data-council-row="${runningId}"] [data-council-feature]`, "true");
        const runningBare = await h.ev(`!${anyActOf(runningId)}`);
        const noPinInTree = await h.ev(`!document.querySelector('[data-council-act="pin"], [data-council-act="unpin"]')`);
        // the pinned council's right-click menu offers Unpin (and no Pin), which asks wavesrv to unpin it: a pinned row
        // has no Close, so without it the tree would keep the council with no way out of it here
        await mouseOn(h, `[data-council-row="${doneId}"]`, { button: "right" });
        const unpinListed = await until(`${MENU_ITEMS}.includes("Unpin")`);
        const pinnedItems = await h.ev(MENU_ITEMS);
        await h.shot("cdp-shots/council-tree-pinned-menu.png");
        await stubRpc(h, ["CouncilPinCommand"]);
        const unpinChosen = await h.ev(`(() => {
            const row = [...document.querySelectorAll("[data-menu-item]")].find((r) => r.dataset.menuItem === "Unpin");
            if (!row) return false;
            row.click();
            return true;
        })()`);
        await until(`(window.__arcCouncilStub?.calls ?? []).filter((c) => c.name === "CouncilPinCommand").length >= 1`);
        const unpins = await rpcCalls(h, "CouncilPinCommand");
        await unstubRpc(h);
        const menuUnpins =
            unpinListed &&
            !pinnedItems.includes("Pin") &&
            unpinChosen &&
            unpins.length === 1 &&
            unpins[0].data?.id === doneId &&
            unpins[0].data?.pinned === false;
        // what wavesrv saves for that unpin: the fixture as it was, for the steps that follow
        writeCouncil(ctx, "done");
        await announceCouncil(h, ctx, doneId);
        const closeOnUnpinned = await hoverUntil(
            h,
            `[data-council-row="${doneId}"] [data-council-feature]`,
            actShown(doneId, "close")
        );
        rec(
            "11b. the tree offers no Pin: a pinned council and a running one have no hover button, the pinned one's menu offers Unpin, which asks wavesrv to unpin it, and an ended one once unpinned offers Close",
            stays && pinnedBare && runningBare && noPinInTree && menuUnpins && closeOnUnpinned,
            JSON.stringify({ stays, pinnedBare, runningBare, noPinInTree, pinnedItems, unpins, closeOnUnpinned })
        );

        // 11c. Councils (Library's Conversations under the Council chip, opened from the rail) marks the pinned council's row with a pin, and the row's hover
        // button reads Unpin there (Pin on an unpinned one) and asks wavesrv to unpin it; once saved, the mark goes
        writeCouncil(ctx, "done", { edit: (c) => (c.pinned = Date.now()) });
        await announceCouncil(h, ctx, doneId);
        const historyRow = (id) => `[data-council-history-row="${id}"]`;
        const historyAct = (id, act) =>
            `document.querySelector(${JSON.stringify(`[data-council-history-item="${id}"] [data-council-history-act="${act}"]`)})`;
        const historyActShown = (id, act) => `(() => {
            const el = ${historyAct(id, act)};
            return !!el && getComputedStyle(el.parentElement).opacity === "1";
        })()`;
        const markOn = (id) =>
            `!!document.querySelector(${JSON.stringify(`${historyRow(id)}[data-council-history-pinned] [data-council-history-pin-mark]`)})`;
        const listOpened = await openCouncilsList(h);
        const listShown = await until(present(historyRow(doneId)));
        const marked = await until(markOn(doneId));
        const unmarkedOther = await h.ev(`!${markOn(runningId)}`);
        const listPinOffered = await hoverUntil(h, historyRow(runningId), historyActShown(runningId, "pin"));
        const listUnpinOffered = await hoverUntil(h, historyRow(doneId), historyActShown(doneId, "unpin"));
        const listUnpinTitle = await h.ev(`${historyAct(doneId, "unpin")}?.title ?? null`);
        await h.shot("cdp-shots/council-history-pinned.png");
        await stubRpc(h, ["CouncilPinCommand"]);
        await h.ev(`${historyAct(doneId, "unpin")}?.click()`);
        await until(`(window.__arcCouncilStub?.calls ?? []).filter((c) => c.name === "CouncilPinCommand").length >= 1`);
        const listUnpins = await rpcCalls(h, "CouncilPinCommand");
        await unstubRpc(h);
        // what wavesrv saves for that unpin: the fixture as it was
        writeCouncil(ctx, "done");
        await announceCouncil(h, ctx, doneId);
        const unmarked = await until(`${present(historyRow(doneId))} && !${markOn(doneId)}`);
        // back to the Agent tree for the steps that follow
        await leaveCouncilsList(h);
        rec(
            "11c. Councils marks a pinned council's row with a pin; the row's hover button reads Unpin there and Pin on an unpinned one, and Unpin asks wavesrv to unpin it, after which the mark goes",
            listOpened &&
                listShown &&
                marked &&
                unmarkedOther &&
                listPinOffered &&
                listUnpinOffered &&
                listUnpinTitle === "Unpin" &&
                listUnpins.length === 1 &&
                listUnpins[0].data?.id === doneId &&
                listUnpins[0].data?.pinned === false &&
                unmarked,
            JSON.stringify({
                listOpened,
                listShown,
                marked,
                unmarkedOther,
                listPinOffered,
                listUnpinOffered,
                listUnpinTitle,
                listUnpins,
                unmarked,
            })
        );

        // ---- the tree rule (docs/superpowers/plans/2026-11-03-council-ux.md, Task 6) ----
        // Two copies of the done fixture placed three days back, both marked opened now in the last-opened map (so
        // neither is unread): `old-pinned` is pinned, `old-read` is not. The tree keeps a council that is live, pinned,
        // unread or ended less than a day ago, so only the pinned one is drawn, at the top of its folder.
        const oldPinned = `${COUNCIL_ID_PREFIX}old-pinned`;
        const oldRead = `${COUNCIL_ID_PREFIX}old-read`;
        const threeDaysAgo = Date.now() - 3 * DAY_MS;
        ctx.openedBefore = await h.ev(`window.__arcCouncil.opened()`);
        await h.ev(`(() => {
            const map = window.__arcCouncil.opened();
            const now = Date.now();
            window.__arcCouncil.setOpened({
                ...map,
                opened: { ...map.opened, ${JSON.stringify(oldPinned)}: now, ${JSON.stringify(oldRead)}: now },
            });
        })()`);
        await seedCouncil(h, ctx, "done", { id: oldRead, now: threeDaysAgo });
        await seedCouncil(h, ctx, "done", { id: oldPinned, now: threeDaysAgo, edit: (c) => (c.pinned = Date.now()) });

        // 11d. the pinned council is drawn first in its folder, above the other councils, with no label between
        const pinnedDrawn = await until(present(`[data-council-row="${oldPinned}"]`), ROWS_WAIT_MS);
        const ruled = folderRows(await rows(), COUNCIL_PROJECT) ?? [];
        rec(
            "11d. a pinned council, ended three days ago, is drawn at the top of its folder, ahead of the other councils",
            pinnedDrawn &&
                ruled[0]?.kind === "council" &&
                ruled[0].id === oldPinned &&
                ruled[1]?.kind === "council" &&
                ruled.filter((r) => r.kind === "council" && r.id === oldPinned).length === 1,
            JSON.stringify(ruled.map((r) => (r.kind === "council" ? `c:${r.id}` : r.kind)))
        );
        await h.shot("cdp-shots/council-tree-pinned-top.png");

        // 11e. the unpinned one, ended three days ago and opened since, is in no folder of the tree, though Councils
        // lists it
        const readGone = await h.ev(`!${present(`[data-council-row="${oldRead}"]`)}`);
        await openCouncilsList(h);
        const readListed = await until(present(historyRow(oldRead)));
        await leaveCouncilsList(h);
        rec(
            "11e. an ended, unpinned council older than a day that was opened is not in the tree, and Councils still lists it",
            readGone && readListed,
            JSON.stringify({ readGone, readListed })
        );

        // 11f. Unpin from that pinned council's Report takes it off the tree at once. The Pin row is in the Report's actions
        // menu (…), so the menu is opened before the row is read; a click on the row closes it, so it is opened again once
        // the unpin is saved
        await openCouncil(h, oldPinned, "summary");
        await until(present(menuButton));
        await h.ev(click(menuButton));
        const reportPinned = await until(`${pinIn}?.dataset.councilPin === "pinned"`);
        await stubRpc(h, ["CouncilPinCommand"]);
        await h.ev(`${pinIn}?.click()`);
        await until(`(window.__arcCouncilStub?.calls ?? []).filter((c) => c.name === "CouncilPinCommand").length >= 1`);
        const reportUnpins = await rpcCalls(h, "CouncilPinCommand");
        await unstubRpc(h);
        // what wavesrv saves for that unpin
        writeCouncil(ctx, "done", { id: oldPinned, now: threeDaysAgo });
        await announceCouncil(h, ctx, oldPinned);
        // the menu's button is no longer marked pinned and the council has left the tree; then the menu reads Pin again
        const oldPinnedRow = present(`[data-council-row="${oldPinned}"]`);
        const savedUnpinned = await until(
            `document.querySelector(${JSON.stringify(menuButton)})?.dataset.pinned === "false" && !${oldPinnedRow}`
        );
        await h.ev(click(menuButton));
        const unpinnedGone =
            savedUnpinned && (await until(`${pinIn}?.dataset.councilPin === "pin" && !${oldPinnedRow}`));
        await h.shot("cdp-shots/council-tree-unpinned-gone.png");
        // the menu holds the focus, so the first Escape closes it; the second goes back to the terminal for the steps that
        // follow
        await pressEscape(h);
        await until(`!document.querySelector("[data-menu-item]")`);
        await pressEscape(h);
        rec(
            "11f. Unpin in the Report of a council that ended more than a day ago asks wavesrv to unpin it, and once saved the council leaves the tree",
            reportPinned &&
                reportUnpins.length === 1 &&
                reportUnpins[0].data?.id === oldPinned &&
                reportUnpins[0].data?.pinned === false &&
                unpinnedGone,
            JSON.stringify({ reportPinned, reportUnpins, savedUnpinned, unpinnedGone })
        );

        // 11g. the same rule for a council with no summary (docs/superpowers/plans/2026-11-03-council-ux-fix-1.md): its
        // ended time is its `updated`, which a pin leaves as it was. A stopped copy of the done fixture, its summary
        // dropped, placed three days back, pinned and marked opened now, is in the tree; Unpin from its row in Councils (the
        // tree offers no Pin) asks wavesrv to unpin it, and once saved (`updated` still three days back) it leaves the tree.
        const oldStopped = `${COUNCIL_ID_PREFIX}old-stopped`;
        const stoppedEdit = (pinned) => (c) => {
            c.state = "stopped";
            delete c.summary;
            c.pinned = pinned;
        };
        await h.ev(`(() => {
            const map = window.__arcCouncil.opened();
            window.__arcCouncil.setOpened({
                ...map,
                opened: { ...map.opened, ${JSON.stringify(oldStopped)}: Date.now() },
            });
        })()`);
        await seedCouncil(h, ctx, "done", { id: oldStopped, now: threeDaysAgo, edit: stoppedEdit(Date.now()) });
        const stoppedDrawn = await until(present(`[data-council-row="${oldStopped}"]`), ROWS_WAIT_MS);
        const stoppedRead = await h.ev(`!${unreadDot(oldStopped)}`);
        await openCouncilsList(h);
        await until(present(historyRow(oldStopped)));
        const stoppedUnpinOffered = await hoverUntil(h, historyRow(oldStopped), historyActShown(oldStopped, "unpin"));
        await stubRpc(h, ["CouncilPinCommand"]);
        await h.ev(`${historyAct(oldStopped, "unpin")}?.click()`);
        await until(`(window.__arcCouncilStub?.calls ?? []).filter((c) => c.name === "CouncilPinCommand").length >= 1`);
        const stoppedUnpins = await rpcCalls(h, "CouncilPinCommand");
        await unstubRpc(h);
        // what wavesrv saves for that unpin: the pin gone, `updated` as it was
        writeCouncil(ctx, "done", { id: oldStopped, now: threeDaysAgo, edit: stoppedEdit(0) });
        await announceCouncil(h, ctx, oldStopped);
        const stoppedGone = await until(`!${present(`[data-council-row="${oldStopped}"]`)}`);
        await h.shot("cdp-shots/council-tree-unpinned-stopped-gone.png");
        await leaveCouncilsList(h);
        rec(
            "11g. a pinned, stopped council with no summary, ended three days ago and opened, is in the tree; Unpin from its row in Councils asks wavesrv to unpin it, and once saved it leaves the tree",
            stoppedDrawn &&
                stoppedRead &&
                stoppedUnpinOffered &&
                stoppedUnpins.length === 1 &&
                stoppedUnpins[0].data?.id === oldStopped &&
                stoppedUnpins[0].data?.pinned === false &&
                stoppedGone,
            JSON.stringify({ stoppedDrawn, stoppedRead, stoppedUnpinOffered, stoppedUnpins, stoppedGone })
        );

        // 11h. Close: a copy of the done fixture that ended minutes ago (so the tree keeps it for the day) offers Close
        // on hover; a click takes it off the tree at once, with no call to wavesrv (the close is kept per browser), and
        // Councils still lists it
        const freshClosed = `${COUNCIL_ID_PREFIX}fresh-closed`;
        await seedCouncil(h, ctx, "done", { id: freshClosed });
        const closableDrawn = await until(present(`[data-council-row="${freshClosed}"]`), ROWS_WAIT_MS);
        const closeOffered = await hoverUntil(
            h,
            `[data-council-row="${freshClosed}"] [data-council-feature]`,
            actShown(freshClosed, "close")
        );
        const closeTitle = await h.ev(`${actOf(freshClosed, "close")}?.title ?? null`);
        await h.shot("cdp-shots/council-tree-close.png");
        await h.ev(`${actOf(freshClosed, "close")}?.click()`);
        const closedGone = await until(`!${present(`[data-council-row="${freshClosed}"]`)}`);
        const closedKept = await h.ev(`!!window.__arcCouncil.opened().closed?.[${JSON.stringify(freshClosed)}]`);
        await openCouncilsList(h);
        const closedListed = await until(present(historyRow(freshClosed)));
        await leaveCouncilsList(h);
        rec(
            "11h. an ended, unpinned council offers Close on hover; Close takes it off the tree at once and Councils still lists it",
            closableDrawn &&
                closeOffered &&
                closeTitle === "Close · Councils keeps it" &&
                closedGone &&
                closedKept &&
                closedListed,
            JSON.stringify({ closableDrawn, closeOffered, closeTitle, closedGone, closedKept, closedListed })
        );

        // 11i. Resume: `old-read` (ended three days ago and read, so off the tree since 11e) offers Resume on its row in
        // Councils, a council the tree lists (the running one) does not, and its Report's tab bar offers it beside Pin. A
        // click there puts it back in the tree (the resumed map, kept per browser), opens its Discussion with the
        // channel's box focused, and the button goes, since the tree lists it now; nothing is sent to wavesrv. Close then
        // takes it off again.
        await openCouncilsList(h);
        await until(present(historyRow(oldRead)));
        const listResumeOffered = await hoverUntil(h, historyRow(oldRead), historyActShown(oldRead, "resume"));
        const runningNoResume = await h.ev(`!${historyAct(runningId, "resume")}`);
        await h.shot("cdp-shots/council-history-resume.png");
        await leaveCouncilsList(h);
        await openCouncil(h, oldRead, "summary");
        await until(present("[data-council-tabbar] [data-council-actions]"));
        await h.ev(click("[data-council-tabbar] [data-council-actions]"));
        const headerResume = await until(present("[data-council-resume]"));
        await stubRpc(h, ["CouncilReplyCommand", "CouncilSummarizeCommand", "CouncilStartCommand"]);
        await h.ev(click("[data-council-resume]"));
        const resumedBack = await until(
            `${present(`[data-council-row="${oldRead}"]`)} && ${present("[data-council-discussion]")}`,
            ROWS_WAIT_MS
        );
        const boxFocused = await until(
            `document.activeElement === document.querySelector('[data-council-composer="channel"] [data-council-composer-input]')`
        );
        const resumedKept = await h.ev(
            `typeof window.__arcCouncil.opened().resumed?.[${JSON.stringify(oldRead)}] === "number"`
        );
        // the Discussion's actions menu offers no Resume now that the tree lists it
        await h.ev(click("[data-council-discussion] header [data-council-actions]"));
        await until(present("[data-council-pin]"));
        const resumeGone = await h.ev(`!${present("[data-council-resume]")}`);
        await pressEscape(h);
        await until(`!document.querySelector("[data-menu-item]")`);
        const resumeCalls = await h.ev(`(window.__arcCouncilStub?.calls ?? []).length`);
        await unstubRpc(h);
        await h.shot("cdp-shots/council-tree-resumed.png");
        const resumedCloseOffered = await hoverUntil(
            h,
            `[data-council-row="${oldRead}"] [data-council-feature]`,
            actShown(oldRead, "close")
        );
        await h.ev(`${actOf(oldRead, "close")}?.click()`);
        const resumedClosed = await until(`!${present(`[data-council-row="${oldRead}"]`)}`);
        rec(
            "11i. an ended council off the tree offers Resume in Councils and its Report; Resume puts it back in the tree, opens its Discussion with the box focused and runs nothing, and Close takes it off again",
            listResumeOffered &&
                runningNoResume &&
                headerResume &&
                resumedBack &&
                boxFocused &&
                resumedKept &&
                resumeGone &&
                resumeCalls === 0 &&
                resumedCloseOffered &&
                resumedClosed,
            JSON.stringify({
                listResumeOffered,
                runningNoResume,
                headerResume,
                resumedBack,
                boxFocused,
                resumedKept,
                resumeGone,
                resumeCalls,
                resumedCloseOffered,
                resumedClosed,
            })
        );

        // 11j. a council started in a folder that is no registered project (`wsh council start` in a scratch folder) is
        // listed in Home's folder, where the tree files what names no project, instead of in no folder at all
        const scratchId = `${COUNCIL_ID_PREFIX}scratch`;
        await seedCouncil(h, ctx, "done", { id: scratchId, edit: (c) => (c.project = "C:\\arc-council-scratch-folder") });
        const scratchDrawn = await until(present(`[data-council-row="${scratchId}"]`), ROWS_WAIT_MS);
        const homeRows = folderRows(await h.ev(TREE_ROWS), "~home");
        const inHome = (homeRows ?? []).some((r) => r.kind === "council" && r.id === scratchId);
        await h.shot("cdp-shots/council-tree-home.png");
        // Close takes it off again, so the steps after read the tree as before
        await hoverUntil(h, `[data-council-row="${scratchId}"] [data-council-feature]`, actShown(scratchId, "close"));
        await h.ev(`${actOf(scratchId, "close")}?.click()`);
        const scratchClosed = await until(`!${present(`[data-council-row="${scratchId}"]`)}`);
        rec(
            "11j. a council of a folder that is no registered project is listed in Home's folder",
            scratchDrawn && inHome && scratchClosed,
            JSON.stringify({ scratchDrawn, homeFolder: homeRows != null, inHome, scratchClosed })
        );

        // ---- the room's agents (steps 12 on) ----
        // The roster write reloads the page onto the Jarvis surface, so go back to Agent. The councils so far seat no agent.
        ctx.roster = await writeRoomRoster(h);
        await h.goto("agent");
        const [witness, uxaudit] = ROOM_AGENTS.map((a) => a.tabId);
        const bothAgents = [witness, uxaudit];
        const rowOf = (id) => `[data-agent-row="${id}"]`;
        const agentRowsShown = await until(`${present(rowOf(witness))} && ${present(rowOf(uxaudit))}`, ROWS_WAIT_MS);
        const calm = (await h.ev(inCouncilTag(witness))) === "" && (await h.ev(inCouncilTag(uxaudit))) === "";

        // the room (running, one held draft), the same room waiting on two held ideas, and a council queued behind the
        // running one
        const roomAwaiting = await seedCouncil(h, ctx, "room-awaiting");
        const room = await seedCouncil(h, ctx, "room");
        const behind = `${councilFixtureId("room")}-queued`;
        await seedCouncil(h, ctx, "round1", {
            id: behind,
            edit: (c) => {
                c.state = "queued";
                c.round = 0;
                c.queuedafter = room;
            },
        });

        // 12. a seated agent's row says `in council` while a council it sits in runs or waits on you, and not before
        const seatedTags = await until(
            `${inCouncilTag(witness)} === "in council" && ${inCouncilTag(uxaudit)} === "in council"`
        );
        await h.shot("cdp-shots/council-tree-in-council.png");
        rec(
            "12. the room's two agents' rows read in council once a council they sit in is running or waiting on you, and read none before",
            agentRowsShown && calm && seatedTags,
            JSON.stringify({
                agentRowsShown,
                calm,
                seatedTags,
                witness: await h.ev(inCouncilTag(witness)),
                uxaudit: await h.ev(inCouncilTag(uxaudit)),
            })
        );

        // 13. the Councils rows of the room say what waits on you, in the amber token
        const waitingTwo = await until(`${rowMeta(roomAwaiting)} === "2 drafts wait for you"`);
        const waitingOne = await until(`${rowMeta(room)} === "1 draft waits for you"`);
        const drafts = await h.ev(metaColor(roomAwaiting, "asking"));
        const draftsOne = await h.ev(metaColor(room, "asking"));
        rec(
            "13. the room waiting on two held ideas reads 2 drafts wait for you, and the running room with one held reply 1 draft waits for you, both in the amber token",
            waitingTwo &&
                waitingOne &&
                drafts.got != null &&
                drafts.got === drafts.want &&
                draftsOne.got === draftsOne.want,
            JSON.stringify({ waitingTwo, waitingOne, drafts, draftsOne })
        );

        // 14. the queued council names the council it waits on and the agent that council is waiting for
        const waiting = `Queued · after ${loadCouncilFixture("room").feature} · waiting for ${ROOM_AGENTS[0].name}`;
        const namesBoth = await until(`${rowMeta(behind)} === ${JSON.stringify(waiting)}`);
        const behindRow = (folderRows(await rows(), COUNCIL_PROJECT) ?? []).find((r) => r.kind === "council" && r.id === behind);
        rec(
            "14. a council queued behind the room reads Queued · after Rail apps · waiting for Witness synthesis, in the muted tone",
            namesBoth && behindRow?.tone === "muted",
            JSON.stringify({ waiting, behindRow })
        );

        // 14b. ArrowDown and ArrowUp step through the agent and terminal rows and skip the council rows between them.
        // The skip is treeNavIds (agentsidebarmodel.ts): it lists the ids of agent, terminal, service and split-cell rows
        // and has no case for a council row, so activeNavOrder (activenav.ts), the list the arrows' `step` (bindings.ts,
        // agent:next-down and agent:prev-up) walks with moveCursor, never holds one. The arrows step only with the centre
        // at rest and focus inside [data-agent-tree] (agentNav, inAgentTree in bindings.ts). An agent row takes no focus of
        // its own, so after the click selects Witness the focus goes to its project's folder row, the tree's tab stop (a
        // focus() call selects nothing). j and k no longer step agents (8c547fd79), so they are not pressed.
        // Witness is the one agent in its folder and the councils are drawn right under it, so ArrowDown lands on the next
        // row the tree draws that is not a council, whichever it is, and ArrowUp comes back. The expected id is read off the
        // rows the page draws, in document order.
        const centerMode = () =>
            agentPage(
                h,
                `const C = await mod("app/view/agents/agentcenter.ts");
                return globalStore.get(C.centerModeAtom);`
            );
        const inTree = `!!document.activeElement?.closest("[data-agent-tree]")`;
        const focusTree = `(() => {
            document.querySelector(${JSON.stringify(`[data-agent-tree] [data-project-folder="${ROOM_AGENTS[0].project}"]`)})?.focus();
            return ${inTree};
        })()`;
        const centerBefore = await centerMode();
        // the row's selection brings its terminal back from a council or an Overview (selectAgentRow); if the centre is
        // still not at rest after it, leaveCenter (the app's own way back) puts it there
        const clickedWitness = await mouseOn(h, rowOf(witness));
        const jkStart = await until(selectedNavId(witness));
        let centerAtRest = (await centerMode()) === "terminal";
        let leftCenter = false;
        if (!centerAtRest) {
            await agentPage(
                h,
                `const C = await mod("app/view/agents/agentcenter.ts");
                C.leaveCenter();
                return true;`
            );
            leftCenter = true;
            centerAtRest = (await centerMode()) === "terminal";
        }
        const navRows = await h.ev(NAV_ROWS);
        const witnessAt = navRows.findIndex((r) => r.id === witness);
        const councilNext = navRows[witnessAt + 1]?.kind === "council";
        const skipsTo = navRows.slice(witnessAt + 1).find((r) => r.kind !== "council");
        const focusInTree = await h.ev(focusTree);
        await pressArrow(h, "ArrowDown");
        const downMoved = skipsTo != null && (await until(selectedNavId(skipsTo.id)));
        await h.shot("cdp-shots/council-tree-jk-skip.png");
        const afterDown = (await h.ev(NAV_ROWS)).find((r) => r.selected)?.id ?? null;
        // selecting a terminal row may move the focus into that terminal: say whether it did, and put it back in the tree
        const focusKept = await h.ev(inTree);
        const focusInTreeUp = await h.ev(focusTree);
        await pressArrow(h, "ArrowUp");
        const upBack = await until(selectedNavId(witness));
        rec(
            "14b. ArrowDown from the agent whose next row is a council lands on the next agent or terminal row, skipping the councils, and ArrowUp comes back to the agent",
            clickedWitness &&
                jkStart &&
                centerAtRest &&
                witnessAt >= 0 &&
                councilNext &&
                focusInTree &&
                downMoved &&
                focusInTreeUp &&
                upBack,
            JSON.stringify({
                clickedWitness,
                jkStart,
                centerBefore,
                leftCenter,
                centerAtRest,
                order: navRows.map((r) => `${r.kind}:${r.id}`),
                councilNext,
                skipsTo,
                focusInTree,
                afterDown,
                downMoved,
                focusKept,
                focusInTreeUp,
                upBack,
            })
        );

        // 15. Ctrl/Cmd+click picks agent rows and picks a picked one off again. The focus goes to the project's terminal
        // first, so the picks start from nothing rather than from the agent the page opened on
        await h.ev(click(`[data-agent-terminal-row]`));
        const nonePicked = sameIds(await h.ev(PICKED), []);
        const toggledOn = await mouseOn(h, rowOf(witness), { modifiers: TOGGLE_BIT });
        const oneRow = sameIds(await h.ev(PICKED), [witness]);
        await mouseOn(h, rowOf(uxaudit), { modifiers: TOGGLE_BIT });
        const twoRows = sameIds(await h.ev(PICKED), bothAgents);
        await h.shot("cdp-shots/council-tree-picked.png");
        await mouseOn(h, rowOf(uxaudit), { modifiers: TOGGLE_BIT });
        const offAgain = sameIds(await h.ev(PICKED), [witness]);
        await mouseOn(h, rowOf(uxaudit), { modifiers: TOGGLE_BIT });
        const onAgain = sameIds(await h.ev(PICKED), bothAgents);
        rec(
            "15. Ctrl+click picks the two agent rows (a picked row toggles off and on again), both drawn as selected",
            toggledOn && nonePicked && oneRow && twoRows && offAgain && onAgain,
            JSON.stringify({ toggledOn, nonePicked, oneRow, twoRows, offAgain, onAgain })
        );

        // 16. Done leaves select mode (in it a plain click picks), then a plain click selects the one row; a single selected
        // agent's menu has no Discuss together. A plain click's switch waits for the agent's Chat (capped at 1.5 s,
        // focusswitch.ts)
        await h.ev(click(`[data-agent-select-done]`));
        const clickedRow = await mouseOn(h, rowOf(witness));
        const cleared = await until(`document.querySelectorAll("[data-agent-picked]").length === 0`);
        const rightClicked = await mouseOn(h, rowOf(witness), { button: "right" });
        const single = await until(`${MENU_ITEMS}.includes("Rename")`);
        const singleItems = await h.ev(MENU_ITEMS);
        await pressEscape(h);
        const menuGone = await until(`!document.querySelector("[data-menu-item]")`);
        rec(
            "16. Done leaves select mode and a plain click on an agent row then selects it alone, and the menu of that one selected agent offers no Discuss together",
            cleared && rightClicked && single && !singleItems.includes("Discuss together") && menuGone,
            JSON.stringify({ clicked: clickedRow, cleared, rightClicked, single, singleItems, menuGone })
        );

        // 17. Shift+click ranges from that last clicked row to the one clicked
        const ranged = await mouseOn(h, rowOf(uxaudit), { modifiers: SHIFT_BIT });
        const rangeRows = sameIds(await h.ev(PICKED), bothAgents);
        rec(
            "17. Shift+click on the other agent's row extends from the last clicked row, both rows drawn as selected",
            ranged && rangeRows,
            JSON.stringify({ ranged, picked: await h.ev(PICKED) })
        );

        // 18. the menu of a picked row offers Discuss together, which opens Setup with both agents seated
        await mouseOn(h, rowOf(witness), { button: "right" });
        const discussOffered = await until(`${MENU_ITEMS}.includes("Discuss together")`);
        const pickedItems = await h.ev(MENU_ITEMS);
        await h.shot("cdp-shots/council-tree-discuss-menu.png");
        const chosen = await h.ev(`(() => {
            const row = [...document.querySelectorAll("[data-menu-item]")].find((r) => r.dataset.menuItem === "Discuss together");
            if (!row) return false;
            row.click();
            return true;
        })()`);
        const setupShown = await until(present("[data-council-setup]"));
        const seatedAgents = await until(`document.querySelectorAll("[data-council-seat-agent]").length === ${bothAgents.length}`);
        const seatAgents = await h.ev(`[...document.querySelectorAll("[data-council-seat-agent]")].map((e) => e.dataset.councilSeatAgent)`);
        await h.shot("cdp-shots/council-tree-discuss-setup.png");
        rec(
            "18. the menu of a picked agent offers Discuss together, which opens council Setup with both agents in seat rows",
            discussOffered && chosen && setupShown && seatedAgents && sameIds(seatAgents, bothAgents),
            JSON.stringify({ discussOffered, pickedItems, chosen, setupShown, seatedAgents, seatAgents })
        );

        return steps;
    },

    async teardown(h, ctx) {
        // the last-opened map as it was before steps 11d to 11g marked their councils opened; their council files go
        // with the other fixtures' in teardownCouncilProject (ctx.written)
        if (ctx.openedBefore) {
            await h
                .ev(`window.__arcCouncil?.setOpened(${JSON.stringify(ctx.openedBefore)})`)
                .catch((e) => console.error(`council-tree teardown: restoring the opened map failed: ${e?.message ?? e}`));
        }
        // the roster first: putting it back reloads the page, and the fixture agents leave the tree with it
        if (ctx.roster) {
            await restoreRoomRoster(ctx.roster).catch((e) =>
                console.error(`council-tree teardown: restoring the roster failed: ${e?.message ?? e}`)
            );
        }
        await teardownCouncilProject(h, ctx);
    },
};
