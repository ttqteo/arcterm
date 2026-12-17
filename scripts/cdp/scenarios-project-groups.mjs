// Scenario `project-groups`: the project switcher's display name and group (projectswitcher.tsx, projectdisplayedit.tsx,
// SetProjectDisplayCommand). Two throwaway projects are registered. A row's Edit opens the form on the project's key as
// a placeholder; a label and a new group saved there land in projects.json and the row shows the label under the group's
// heading, its key kept (1). The second project's form offers that group as a chip, and taking it (with a label of its
// own) files both under one heading, A–Z by label (2), where What's new takes its picture. Choosing the labelled project puts its label on the trigger (3), and the New agent dialog's chip names it by
// the label too, not its key (3b). Esc leaves a form without
// saving (4), and emptying both fields brings the key back and drops the heading for it (5).
//
// Registers its own projects and removes them in teardown; nothing runs.

import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checks } from "./checks.mjs";

const NAME = "project-groups";
const A = "arc-verify-pg-parser";
const B = "arc-verify-pg-portal";
const GROUP = "SIEM";
const LABEL = "Parser";
const LABEL_B = "Portal";
const WAIT_MS = 8_000;

const q = JSON.stringify;

// the New agent dialog, opened with its own key (Ctrl+N, Cmd+N on a Mac) as a person opens it
const LAUNCHER = `document.querySelector('[data-launcher]')`;
const OPEN_NEW_AGENT = `(() => {
    const mac = /Mac/.test(navigator.platform);
    document.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'n', code: 'KeyN', shiftKey: false, ctrlKey: !mac, metaKey: mac, bubbles: true,
    }));
    return true;
})()`;
// sets a field the way React reads typing: through its own prototype's value setter, then an input event
const setField = (elExpr, value) => `(() => {
    const el = ${elExpr};
    if (!el) return false;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
})()`;
// a real key, so it reaches the dialog the way a person's does; `text` for a key that types a character
const key = async (h, name, code, keyCode, text = false) => {
    for (const type of [text ? "keyDown" : "rawKeyDown", "keyUp"]) {
        await h.cdp("Input.dispatchKeyEvent", {
            type,
            key: name,
            code,
            windowsVirtualKeyCode: keyCode,
            modifiers: 0,
            ...(text && type === "keyDown" ? { text: name } : {}),
        });
    }
    await new Promise((r) => setTimeout(r, 200));
};
const escape = (h) => key(h, "Escape", "Escape", 27);

export default function (kit) {
    const { polishNap, waitForProjectInConfig } = kit;

    const until = async (fn, ms = WAIT_MS) => {
        for (let waited = 0; waited < ms; waited += 150) {
            if (await fn()) return true;
            await polishNap(150);
        }
        return false;
    };

    // what the open switcher draws for the two test projects, in order
    const list = (h) =>
        h.ev(`(() => {
            const names = ${q([A, B])};
            const out = { open: document.querySelector('[data-project-option="all"]') != null, rows: [], groups: [] };
            for (const g of document.querySelectorAll("[data-project-group]")) {
                const rows = [...g.querySelectorAll("[data-project-option]")].map((r) => r.getAttribute("data-project-option"));
                if (rows.some((n) => names.includes(n))) out.groups.push({ group: g.getAttribute("data-project-group"), rows });
            }
            for (const r of document.querySelectorAll("[data-project-option]")) {
                const name = r.getAttribute("data-project-option");
                if (!names.includes(name)) continue;
                out.rows.push({
                    name,
                    shown: r.querySelector("span.truncate")?.textContent ?? null,
                    group: r.closest("[data-project-group]")?.getAttribute("data-project-group") ?? null,
                });
            }
            out.editing = document.querySelector("[data-project-edit]")?.getAttribute("data-project-edit") ?? null;
            out.fold = document.querySelector("[data-project-edit-fold]") != null;
            return out;
        })()`);
    const config = async (h, name) => (await h.rpc("getfullconfig", null))?.projects?.[name] ?? null;
    // a switcher that was just closed stays in the page while it fades out: wait that out before reading it as open
    const openSwitcher = async (h) => {
        await polishNap(400);
        if ((await list(h)).open) return true;
        await h.ev(`document.querySelector('[data-project-switcher="bar"]')?.click()`);
        return until(async () => (await list(h)).open);
    };
    const openEdit = async (h, name) => {
        await h.ev(`document.querySelector('[data-project-edit-open=${q(name)}]')?.click()`);
        return until(async () => (await list(h)).editing === name);
    };
    // the name box is on the edit line, the group box in the fold under it
    const field = (label) => (label === "Group" ? "[data-project-edit-fold] input[aria-label=\"Group\"]" : "[data-project-edit] input[aria-label=\"Display name\"]");
    // React reads an input's value through its own setter, so the value is set as the browser would and an input event sent
    const fill = (h, label, value) =>
        h.ev(`(() => {
            const el = document.querySelector(${q(field(label))});
            if (!el) return false;
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${q(value)});
            el.dispatchEvent(new Event("input", { bubbles: true }));
            return true;
        })()`);
    // a key typed into the name box: the box holds focus as it does for a person typing in it, since the app's own key
    // bindings read the focused element before the box sees the key. Answers whether it had focus when the key went
    const press = (h, key) =>
        h.ev(`(() => {
            const el = document.querySelector('[data-project-edit] input[aria-label="Display name"]');
            if (!el) return false;
            el.focus();
            const focused = document.activeElement === el;
            el.dispatchEvent(new KeyboardEvent("keydown", { key: ${q(key)}, bubbles: true, cancelable: true }));
            return focused;
        })()`);
    // whether the name box took focus when the form opened (autoFocus), before any test step moved it
    const nameFocused = (h) =>
        h.ev(`document.activeElement === document.querySelector('[data-project-edit] input[aria-label="Display name"]')`);
    const save = (h) =>
        h.ev(`(() => {
            const b = document.querySelector('[data-project-edit] button[title^="Save"]');
            b?.click();
            return b != null;
        })()`);

    const scenario = {
        name: NAME,
        surface: "agent",

        async arrange(h) {
            const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-project-groups-")), registered: [] };
            try {
                for (const name of [A, B]) {
                    const dir = join(ctx.dir, name);
                    mkdirSync(dir);
                    await h.rpc("createproject", { name, path: dir });
                    ctx.registered.push(name);
                    await waitForProjectInConfig(h, name);
                }
                await h.goto("agent");
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },

        async assert(h, ctx) {
            const steps = [];
            const rec = (step, c, detail) =>
                steps.push({ step, ok: c.ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail), checks: c.list });
            if (ctx.arrangeError != null) {
                steps.push({ step: "0. two projects registered", ok: false, detail: ctx.arrangeError });
                return steps;
            }
            const run = async (name, fn) => {
                try {
                    await fn(name);
                } catch (e) {
                    steps.push({ step: name, ok: false, detail: `the step threw: ${String(e?.message ?? e)}` });
                }
            };
            const shot = async (name) => {
                try {
                    await h.shot(`cdp-shots/${NAME}-${name}.png`);
                } catch (e) {
                    console.error(`${NAME}: the shot ${name} failed: ${e?.message ?? e}`);
                }
            };
            const rowOf = async (name) => (await list(h)).rows.find((r) => r.name === name) ?? null;

            await run(`1. a label and a new group saved from ${A}'s Edit: shown under the heading, key kept`, async (name) => {
                const c = checks();
                c.is("switcher open", await openSwitcher(h), true);
                const before = await rowOf(A);
                c.eq("before: the key, no group", before, { name: A, shown: A, group: null });
                c.is("edit form opens", await openEdit(h, A), true);
                // the fold opens on a spring: let it settle before the picture
                await polishNap(700);
                const placeholder = await h.ev(
                    `document.querySelector('[data-project-edit] input[aria-label="Display name"]')?.placeholder ?? null`
                );
                c.eq("the key is the placeholder", placeholder, A);
                c.is("the name box has focus", await nameFocused(h), true);
                await shot("1a-form");
                c.is("label typed", await fill(h, "Display name", LABEL), true);
                c.is("group typed", await fill(h, "Group", GROUP), true);
                c.is("saved", await save(h), true);
                await until(async () => (await rowOf(A))?.group === GROUP);
                const cfg = await config(h, A);
                c.eq("projects.json label", cfg?.label ?? null, LABEL);
                c.eq("projects.json group", cfg?.group ?? null, GROUP);
                c.is("path kept", typeof cfg?.path === "string" && cfg.path.endsWith(A), cfg?.path);
                const after = await rowOf(A);
                c.eq("row", after, { name: A, shown: LABEL, group: GROUP });
                c.eq("form closed", (await list(h)).editing, null);
                await shot("1b-grouped");
                rec(name, c, { before, after, cfg });
            });

            await run(`2. ${B}'s form offers the group as a chip; taking it files both under one heading, A–Z by label`, async (name) => {
                const c = checks();
                c.is("edit form opens", await openEdit(h, B), true);
                const chip = await h.ev(`document.querySelector('[data-project-edit-group=${q(GROUP)}]') != null`);
                c.is("group chip offered", chip, true);
                await h.ev(`document.querySelector('[data-project-edit-group=${q(GROUP)}]')?.click()`);
                await polishNap(150);
                const typed = await h.ev(`document.querySelector(${q(field("Group"))})?.value ?? null`);
                c.eq("chip filled the group", typed, GROUP);
                c.is("label typed", await fill(h, "Display name", LABEL_B), true);
                c.is("saved", await save(h), true);
                await until(async () => (await rowOf(B))?.group === GROUP);
                const l = await list(h);
                c.eq("one heading with both, A–Z by label", l.groups, [{ group: GROUP, rows: [A, B] }]);
                await shot("2-both");
                await h
                    .whatsnewShot("project-groups", { selector: "[data-project-switcher-list]", version: "1.19.0", pad: 24 })
                    .catch((e) => console.log(`whatsnew shot project-groups: ${e.message}`));
                rec(name, c, l);
            });

            await run("3. choosing the labelled project puts its label on the trigger", async (name) => {
                const c = checks();
                await h.ev(`document.querySelector('[data-project-option=${q(A)}]')?.click()`);
                const ok = await until(async () =>
                    (await h.ev(`document.querySelector('[data-project-switcher="bar"]')?.textContent ?? ""`)).includes(LABEL)
                );
                const trigger = await h.ev(`document.querySelector('[data-project-switcher="bar"]')?.textContent?.trim() ?? null`);
                c.is("trigger shows the label", ok, trigger);
                c.is("switcher closed", await until(async () => !(await list(h)).open), true);
                await shot("3-trigger");
                rec(name, c, { trigger });
            });

            await run("3b. the New agent dialog's chip names the labelled project by its label, not its key", async (name) => {
                const c = checks();
                await h.ev(OPEN_NEW_AGENT);
                c.is("dialog open", await until(() => h.ev(`!!${LAUNCHER}`)), true);
                await polishNap(400);
                // the chips keep to the projects in use: the filter brings A up whatever was used lately
                // "/" on the focused Project column opens its search box, as a person opens it
                await h.ev(`${LAUNCHER}?.querySelector('[data-launcher-column="project"]')?.focus()`);
                await key(h, "/", "Slash", 191, true);
                const box = `${LAUNCHER}?.querySelector('[data-launcher-search="project"] input')`;
                c.is("filter box open", await until(() => h.ev(`!!${box}`)), true);
                c.is("key typed", await h.ev(setField(box, A)), true);
                const chips = () =>
                    h.ev(`[...(${LAUNCHER}?.querySelectorAll('[data-project-row]') ?? [])].map((r) => ({
                        name: r.getAttribute('data-project-row'),
                        text: r.textContent,
                    }))`);
                await until(async () => (await chips()).some((r) => r.name === A));
                const rows = await chips();
                const chip = rows.find((r) => r.name === A) ?? null;
                c.is("A's chip shows the label", chip?.text?.includes(LABEL) ?? false, chip);
                c.is("A's chip does not show the key", !(chip?.text ?? "").includes(A), chip);
                await shot("3b-launcher");
                for (let i = 0; i < 3 && (await h.ev(`!!${LAUNCHER}`)); i++) {
                    await escape(h);
                }
                c.is("dialog closed", await until(async () => !(await h.ev(`!!${LAUNCHER}`))), true);
                rec(name, c, rows);
            });

            await run("4. Esc leaves the form without saving", async (name) => {
                const c = checks();
                c.is("switcher open", await openSwitcher(h), true);
                c.is("edit form opens", await openEdit(h, A), true);
                await fill(h, "Display name", "Not saved");
                c.is("Esc sent to the focused name box", await press(h, "Escape"), true);
                await until(async () => (await list(h)).editing == null);
                await polishNap(300);
                c.eq("form closed", (await list(h)).editing, null);
                c.is("fold gone", await until(async () => !(await list(h)).fold), true);
                c.eq("label unchanged", (await config(h, A))?.label ?? null, LABEL);
                c.eq("row unchanged", (await rowOf(A))?.shown ?? null, LABEL);
                rec(name, c, await rowOf(A));
            });

            await run("5. emptying both fields brings the key back and takes the project out of the group", async (name) => {
                const c = checks();
                c.is("edit form opens", await openEdit(h, A), true);
                await fill(h, "Display name", "");
                await fill(h, "Group", "");
                c.is("Enter sent to the focused name box", await press(h, "Enter"), true);
                const saved = await until(async () => {
                    const p = await config(h, A);
                    return p != null && p.label == null && p.group == null && (await list(h)).editing == null;
                });
                c.is("Enter saved and closed the form", saved, true);
                await until(async () => (await rowOf(A))?.shown === A);
                const cfg = await config(h, A);
                c.eq("no label key", cfg && "label" in cfg, false);
                c.eq("no group key", cfg && "group" in cfg, false);
                c.eq("row", await rowOf(A), { name: A, shown: A, group: null });
                const l = await list(h);
                c.eq("the heading keeps the other one", l.groups, [{ group: GROUP, rows: [B] }]);
                await shot("5-cleared");
                rec(name, c, { cfg, l });
            });

            return steps;
        },

        async teardown(h, ctx) {
            const step = async (what, fn) => {
                try {
                    await fn();
                } catch (e) {
                    console.error(`${NAME} teardown: ${what} failed: ${e?.message ?? e}`);
                }
            };
            await step("scope back to all", async () => {
                await openSwitcher(h);
                await h.ev(`document.querySelector('[data-project-option="all"]')?.click()`);
            });
            for (const name of ctx.registered ?? []) {
                await step(`remove ${name}`, () => h.rpc("deleteproject", { name }));
            }
            await step("remove the folders", () => rmSync(ctx.dir, { recursive: true, force: true }));
            await step("go home", () => h.goto("cockpit"));
        },
    };

    return [scenario];
}
