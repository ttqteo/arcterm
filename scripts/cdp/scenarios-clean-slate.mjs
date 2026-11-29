// clean-slate: the one switch that stops every agent, end to end on the app's own store (docs/guide/cockpit.md "Dừng mọi
// agent một lần"; frontend/app/cockpit/cleanslate*.ts(x), pkg/wshrpc/wshserver/wshserver_cleanslate*.go).
// Mod+Shift+Backspace counts what it would stop and asks; Enter stops (here a store with no agent or run, so the stop
// holds the job queue and nothing else); the report opens on its own and lists the held queue; a second press with the
// report up opens nothing; the Needs you row reads Clean Slate with Resume and Open, and a double click on Open stacks
// no second report; Resume on the row ends it: the row leaves, the record is gone and the queue is released.
// It runs a real stop, so only on a store of its own: final-verify's (ARC_DEV_DATA_DIR) or a browser app's. Its
// teardown resumes whatever is left and releases the queue.

const NAME = "clean-slate";
const RPC = { timeout: 120_000 };
const ON_MAC = process.platform === "darwin";
// Input.dispatchKeyEvent's modifiers bitmask: Alt=1, Ctrl=2, Meta=4, Shift=8
const MOD_SHIFT = (ON_MAC ? 4 : 2) | 8;

const nap = (h, ms) => h.ev(`new Promise((r) => setTimeout(r, ${ms}))`);

// polls fn (a page expression) until it is truthy, up to ms; resolves to its last value
async function waitFor(h, expr, ms = 8_000) {
    const until = Date.now() + ms;
    let v = await h.ev(expr);
    while (!v && Date.now() < until) {
        await nap(h, 150);
        v = await h.ev(expr);
    }
    return v;
}

async function key(h, key, code, vk, modifiers = 0) {
    for (const type of ["rawKeyDown", "keyUp"]) {
        await h.cdp("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, modifiers });
    }
}

const pressStop = (h) => key(h, "Backspace", "Backspace", 8, MOD_SHIFT);
const pressEnter = (h) => key(h, "Enter", "Enter", 13);

const DIALOGS = `document.querySelectorAll('[role="dialog"]').length`;
const CONFIRM_TEXT = `(() => {
    const d = [...document.querySelectorAll('[role="dialog"]')].find((x) => /Stop everything/.test(x.textContent || ""));
    return d ? d.textContent : "";
})()`;
// the report once it has read the record: its Stopped section is drawn (before that it says it is reading)
const REPORT_LOADED = `(() => { const r = document.querySelector("[data-clean-slate-report]"); return r && r.querySelector('[data-clean-slate-section="stopped"]') ? r.textContent : ""; })()`;
const ROW = `document.querySelector('[data-needs-you-row="clean-slate"]')`;

async function heldSetting(h) {
    const full = await h.rpc("getfullconfig", null);
    return full?.settings?.["jobs:hold"] === true;
}

async function endAnyCleanSlate(h) {
    if ((await h.rpc("cleanslateget", null, RPC)) != null) {
        await h.rpc("cleanslateresume", null, RPC);
    }
}

export const cleanSlate = {
    name: NAME,
    surface: "cockpit",
    async arrange(h) {
        const ctx = {};
        try {
            await endAnyCleanSlate(h);
            await h.rpc("setconfig", { "jobs:hold": false });
            ctx.heldBefore = await heldSetting(h);
            // a fresh page: a dialog left up by an earlier scenario would hold the chord back (it yields to a modal)
            await h.reload();
        } catch (e) {
            ctx.arrangeError = String(e?.message ?? e);
        }
        return ctx;
    },
    async assert(h, ctx) {
        const steps = [];
        const rec = (step, ok, detail) => steps.push({ step, ok, detail });
        if (ctx.arrangeError != null) {
            rec("1. the store starts with no Clean Slate", false, ctx.arrangeError);
            return steps;
        }
        await h.goto("cockpit");
        await nap(h, 600);

        // 1. the chord opens the confirm, counted: this store runs nothing, so it says only the queue is held
        await pressStop(h);
        const confirm = await waitFor(h, CONFIRM_TEXT);
        rec(
            "1. Mod+Shift+Backspace opens the confirm with what it would stop",
            /Clean Slate/.test(confirm) && /No run or agent is running/.test(confirm) && /Services keep running/.test(confirm),
            confirm.slice(0, 240)
        );
        await h.shot(`cdp-shots/${NAME}-1-confirm.png`);

        // 2. Enter stops, and the report opens on its own with the held queue in it
        await pressEnter(h);
        const report = await waitFor(h, REPORT_LOADED, 30_000);
        rec(
            "2. Enter stops; the report opens by itself and lists the held job queue",
            /Job queue held/.test(report) && /0 runs paused, 0 agents asleep/.test(report) && (await heldSetting(h)),
            report.slice(0, 240)
        );
        await h.shot(`cdp-shots/${NAME}-2-report.png`);
        // What's new's picture of the report; a failure to take it is no failure of the feature
        try {
            if (/Job queue held/.test(report)) await h.whatsnewShot("clean-slate", { selector: "[data-clean-slate-report]" });
        } catch (e) {
            console.error(`${NAME}: what's new picture: ${e?.message ?? e}`);
        }

        // 3. with the report up, the chord opens nothing: no confirm stacks on it
        await pressStop(h);
        await nap(h, 900);
        const dialogs = await h.ev(DIALOGS);
        rec("3. the chord with the report up opens no second dialog", dialogs === 1, `dialogs=${dialogs}`);

        // 4. Escape closes the report; the Needs you row reads Clean Slate, with Resume and Open
        await key(h, "Escape", "Escape", 27);
        const closed = await waitFor(h, `!document.querySelector("[data-clean-slate-report]")`, 4_000);
        const row = await waitFor(
            h,
            `(() => { const r = ${ROW}; return r ? r.textContent : ""; })()`,
            15_000
        );
        const acts = await h.ev(`(() => {
            const r = ${ROW};
            if (!r) return null;
            const act = r.querySelector('[data-needs-you-act="resume-cleanslate"]');
            const open = r.querySelector('[data-needs-you-open="cleanslate"]');
            return { act: act ? act.textContent : null, open: open ? open.textContent : null };
        })()`);
        rec(
            "4. Escape closes the report, and Needs you has the Clean Slate row with Resume and Open",
            closed && /Clean Slate/.test(row) && acts?.act === "Resume" && acts?.open === "Open",
            JSON.stringify({ closed, row: row.slice(0, 120), acts })
        );
        await h.shot(`cdp-shots/${NAME}-4-row.png`);

        // 5. a double click on Open stacks no second report
        await h.ev(`(() => { const b = ${ROW}?.querySelector('[data-needs-you-open="cleanslate"]'); b?.click(); b?.click(); })()`);
        const reopened = await waitFor(h, REPORT_LOADED, 6_000);
        await nap(h, 400);
        const stacked = await h.ev(DIALOGS);
        rec("5. Open on the row reopens the report, once", /Job queue held/.test(reopened) && stacked === 1, `dialogs=${stacked}`);
        await key(h, "Escape", "Escape", 27);
        await waitFor(h, `!document.querySelector("[data-clean-slate-report]")`, 4_000);

        // 6. Resume on the row ends it: the row leaves, the record is gone, the queue is released
        await h.ev(`${ROW}?.querySelector('[data-needs-you-act="resume-cleanslate"]')?.click()`);
        const gone = await waitFor(h, `!${ROW}`, 30_000);
        const rec6 = await h.rpc("cleanslateget", null, RPC);
        const held = await heldSetting(h);
        rec(
            "6. Resume on the row ends the Clean Slate and releases the queue",
            gone && rec6 == null && !held,
            JSON.stringify({ gone, record: rec6 != null, held })
        );
        await h.shot(`cdp-shots/${NAME}-6-resumed.png`);
        return steps;
    },
    async teardown(h, ctx) {
        try {
            await h.ev(`(() => { for (let i = 0; i < 4; i++) document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); })()`);
            await endAnyCleanSlate(h);
            if (!ctx.heldBefore) await h.rpc("setconfig", { "jobs:hold": false });
        } catch (e) {
            console.error(`${NAME} teardown: ${e?.message ?? e}`);
        }
    },
};
