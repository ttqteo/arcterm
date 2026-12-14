// nav-rail-labels: the nav rail's "Show labels" choice (docs/superpowers/specs/2026-12-14-nav-rail-compact-design.md;
// frontend/app/view/agents/navrail.tsx, navrailstore.ts, navrailwidth.ts navRailNarrow). At a 1600px window the rail is
// 78px with a label under each icon; a right-click on its empty space opens one checkable item, Show labels; turning it
// off leaves a 56px rail of icons, each still named by its aria-label and title. A right-click on an item opens the same
// menu, unchecked now. Labels off holds at a narrow window and again once the window is wide. Settings → Appearance →
// Nav rail shows the same choice off, with the changed dot; its Toggle puts the labels back. The choice is the
// localStorage key navrail.labels: arrange starts from the default (on), teardown puts back what the app held before.
// kit is scenarios.mjs's RT_KIT (polishWaitFor, polishNap, ahReload).

const NAME = "nav-rail-labels";
const KEY = "navrail.labels";
const WIDE = { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false };
const NARROW = { ...WIDE, width: 800 };

const MENU_ITEM = `document.querySelector('[data-context-menu] [data-menu-item="Show labels"]')`;
const ROW = `document.querySelector('[data-settings-section="appearance"] [data-setting-card="navrail"] [data-setting-row="navrail.labels"]')`;

// the rail's width, and per button whether its visible text carries its name (a label under the icon) and whether it
// still names itself for a pointer and a screen reader
const RAIL = `(() => {
    const nav = document.querySelector("nav[data-nav-rail]");
    if (!nav) return null;
    const buttons = [...nav.querySelectorAll("button")].map((b) => {
        const name = b.getAttribute("aria-label") ?? "";
        return { name, labelled: name !== "" && (b.textContent ?? "").includes(name), titled: (b.getAttribute("title") ?? "") !== "" };
    });
    return {
        width: Math.round(nav.getBoundingClientRect().width),
        buttons: buttons.length,
        labelled: buttons.filter((b) => b.labelled).map((b) => b.name),
        unnamed: buttons.filter((b) => b.name === "" || !b.titled).length,
    };
})()`;

// the open menu's rows, and whether Show labels carries its check
const MENU = `(() => {
    const menu = document.querySelector("[data-context-menu]");
    if (!menu) return null;
    const item = menu.querySelector('[data-menu-item="Show labels"]');
    return {
        rows: [...menu.querySelectorAll("[data-menu-item]")].map((r) => r.getAttribute("data-menu-item")),
        checked: item ? item.querySelector("svg") != null : null,
    };
})()`;

// a right-click at the middle of `selector`'s box, as the person's would land
const rightClick = (selector) => `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 2 }));
    return true;
})()`;

const closeMenu = `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`;

export default function (kit) {
    const { polishWaitFor, polishNap, ahReload } = kit;
    return [
        {
            name: NAME,
            surface: "cockpit",
            async arrange(h) {
                const ctx = {};
                try {
                    ctx.prev = await h.ev(`localStorage.getItem(${JSON.stringify(KEY)})`);
                    // the default, as a fresh install has it; the atom reads storage once, so a stored value needs a reload
                    if (ctx.prev != null) {
                        await h.ev(`localStorage.removeItem(${JSON.stringify(KEY)})`);
                        if (!(await ahReload(h))) throw new Error("the page did not come back after the reload");
                    }
                    await h.cdp("Emulation.setDeviceMetricsOverride", WIDE);
                    ctx.sized = true;
                    await h.goto("cockpit");
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) =>
                    steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec("0. a 1600px window with the labels at their default", false, ctx.arrangeError);
                    return steps;
                }
                const widthIs = (px) => polishWaitFor(h, `(${RAIL})?.width === ${px}`, 4000);
                try {
                    await widthIs(78);
                    const before = await h.ev(RAIL);
                    await h.shot(`cdp-shots/${NAME}-1-labels.png`);
                    rec(
                        "1. at a 1600px window the rail is 78px with a label under each icon",
                        before?.width === 78 && before.labelled.includes("Cockpit") && before.labelled.includes("Settings"),
                        before
                    );

                    // the spacer between the pinned apps and Note: the rail's own empty space
                    await h.ev(rightClick("nav[data-nav-rail] > div.flex-1"));
                    await polishWaitFor(h, `${MENU_ITEM} != null`, 3000);
                    const menuOn = await h.ev(MENU);
                    await h.shot(`cdp-shots/${NAME}-2-menu.png`);
                    rec(
                        "2. a right-click on the rail's empty space opens one item, Show labels, checked",
                        menuOn != null && menuOn.rows.length === 1 && menuOn.rows[0] === "Show labels" && menuOn.checked === true,
                        menuOn
                    );

                    await h.ev(`${MENU_ITEM}?.click()`);
                    const snapped = await widthIs(56);
                    const off = await h.ev(RAIL);
                    const stored = await h.ev(`localStorage.getItem(${JSON.stringify(KEY)})`);
                    await h.shot(`cdp-shots/${NAME}-3-icons.png`);
                    rec(
                        "3. Show labels off: the rail is 56px of icons with no label, every item still named by its aria-label and title, and navrail.labels is stored false",
                        snapped && off?.labelled.length === 0 && off.unnamed === 0 && off.buttons === before?.buttons && stored === "false",
                        { off, stored, buttonsBefore: before?.buttons }
                    );

                    // an item takes the same menu: any part of the rail but a pinned app, whose own menu stops the event
                    await h.ev(rightClick('nav[data-nav-rail] button[aria-label="Cockpit"]'));
                    await polishWaitFor(h, `${MENU_ITEM} != null`, 3000);
                    const menuOff = await h.ev(MENU);
                    await h.ev(closeMenu);
                    const closed = await polishWaitFor(h, `document.querySelector("[data-context-menu]") == null`, 3000);
                    rec(
                        "4. a right-click on an item (Cockpit) opens the same menu, Show labels unchecked now; Escape shuts it",
                        menuOff != null && menuOff.rows.length === 1 && menuOff.checked === false && closed,
                        { menuOff, closed }
                    );

                    // icons only at every width: a narrow window, then wide again, never brings the labels back
                    await h.cdp("Emulation.setDeviceMetricsOverride", NARROW);
                    await polishNap(400);
                    const narrow = await h.ev(RAIL);
                    await h.cdp("Emulation.setDeviceMetricsOverride", WIDE);
                    await polishNap(400);
                    const wideAgain = await h.ev(RAIL);
                    rec(
                        "5. with the labels off the rail stays 56px of icons at an 800px window and again back at 1600px",
                        narrow?.width === 56 && narrow.labelled.length === 0 && wideAgain?.width === 56 && wideAgain.labelled.length === 0,
                        { narrow, wideAgain }
                    );

                    await h.goto("settings");
                    await h.ev(`document.querySelector('button[data-section="appearance"]')?.click()`);
                    const cardUp = await polishWaitFor(h, `${ROW} != null`, 5000);
                    await h.ev(`${ROW}?.scrollIntoView({ block: "center" })`);
                    await polishNap(300);
                    const card = await h.ev(`(() => {
                        const row = ${ROW};
                        const card = row?.closest("section");
                        return row && {
                            label: card?.firstElementChild?.textContent?.trim() ?? null,
                            title: row.querySelector(".font-medium")?.textContent?.trim() ?? null,
                            checked: row.querySelector('[role="switch"]')?.getAttribute("aria-checked") ?? null,
                            changed: row.querySelector('[title="Changed from the default"]') != null,
                        };
                    })()`);
                    const onSettings = await h.ev(RAIL);
                    await h.shot(`cdp-shots/${NAME}-4-settings.png`);
                    rec(
                        "6. Settings → Appearance has a Nav rail card with a Show labels Toggle, off and marked changed, beside the 56px rail",
                        cardUp && card?.label === "Nav rail" && card.title === "Show labels" && card.checked === "false" && card.changed && onSettings?.width === 56,
                        { card, rail: onSettings?.width }
                    );

                    await h.ev(`${ROW}?.querySelector('[role="switch"]')?.click()`);
                    const back = await widthIs(78);
                    const after = await h.ev(RAIL);
                    const row = await h.ev(`(() => {
                        const row = ${ROW};
                        return row && {
                            checked: row.querySelector('[role="switch"]')?.getAttribute("aria-checked") ?? null,
                            changed: row.querySelector('[title="Changed from the default"]') != null,
                        };
                    })()`);
                    const storedOn = await h.ev(`localStorage.getItem(${JSON.stringify(KEY)})`);
                    await h.shot(`cdp-shots/${NAME}-5-labels-back.png`);
                    rec(
                        "7. the Toggle puts the labels back: the rail is 78px with its labels, the Toggle on, no changed dot, navrail.labels stored true",
                        back && after?.labelled.includes("Settings") && row?.checked === "true" && row.changed === false && storedOn === "true",
                        { after, row, storedOn }
                    );
                } catch (e) {
                    rec("the steps ran to the end", false, String(e?.message ?? e));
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
                await step("shut a menu left open", () => h.ev(closeMenu));
                await step("restore the choice", async () => {
                    const now = await h.ev(`localStorage.getItem(${JSON.stringify(KEY)})`);
                    if (now === (ctx.prev ?? null)) return;
                    await h.ev(
                        ctx.prev == null
                            ? `localStorage.removeItem(${JSON.stringify(KEY)})`
                            : `localStorage.setItem(${JSON.stringify(KEY)}, ${JSON.stringify(ctx.prev)})`
                    );
                    // the atom read storage at boot: a reload makes it read the restored value, unless it already
                    // holds it (no stored value is the default, on, which step 7 left)
                    if (!(ctx.prev == null && now === "true")) await ahReload(h);
                });
                if (ctx.sized) await step("restore the viewport", () => h.cdp("Emulation.clearDeviceMetricsOverride"));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
