// palette-calc: a sum typed in the palette's All scope answers itself (frontend/app/cockpit/palette-calc.ts). The steps:
//   1. "216+50" leads with a Calculate group whose one row is "= 266", selected, with the launch block below it.
//   2. Enter copies "266" and closes the palette. Headless Chrome has no clipboard grant, so the page's
//      navigator.clipboard.writeText is wrapped for the step: the text it was given is recorded and it resolves.
//   3. "1.13.0" (a version, not a sum) shows no Calculate group.
//
// kit: openPalette, polishWaitFor, polishNap, skipStep from scenarios.mjs.

const NAME = "palette-calc";
const PALETTE_INPUT = `document.querySelector('input[data-palette-input]')`;
const PALETTE = `${PALETTE_INPUT}?.closest('[role="dialog"]')`;
const READ = `(() => {
    const flat = (el) => (el?.textContent ?? "").replace(/\\s+/g, " ").trim();
    const d = ${PALETTE};
    if (!d) return null;
    const list = d.querySelector('[role="listbox"][aria-label="Results"]');
    return {
        labels: [...(list?.children ?? [])].map((g) => flat(g.firstElementChild)),
        rows: [...(list?.querySelectorAll("button[data-idx]") ?? [])].map((b) => ({
            key: b.getAttribute("data-palette-key"),
            text: flat(b),
            selected: b.getAttribute("aria-selected") === "true",
        })),
    };
})()`;
const enterKey = `(() => {
    const el = ${PALETTE_INPUT};
    if (!el) return false;
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    return true;
})()`;
const CLIP_INSTALL = `(() => {
    const c = navigator.clipboard;
    if (!c || window.__calcClipOrig) return !!c;
    window.__calcClipOrig = c.writeText.bind(c);
    window.__calcClip = [];
    c.writeText = (t) => { window.__calcClip.push(t); return Promise.resolve(); };
    return true;
})()`;
const CLIP_REMOVE = `(() => {
    if (window.__calcClipOrig) { navigator.clipboard.writeText = window.__calcClipOrig; delete window.__calcClipOrig; }
    return true;
})()`;

export default function paletteCalcScenarios({ openPalette, polishWaitFor, polishNap, skipStep }) {
    async function until(h, want, ms = 4000) {
        const start = Date.now();
        let r = null;
        do {
            r = await h.ev(READ).catch(() => null);
            if (r != null && want(r)) return { ...r, ok: true };
            await polishNap(150);
        } while (Date.now() - start < ms);
        return { ...(r ?? {}), ok: false };
    }
    // replaces whatever the field holds with text, through the input's own events
    const typeQuery = async (h, text) => {
        await h.ev(`(() => {
            const el = ${PALETTE_INPUT};
            el.focus();
            el.select();
            return true;
        })()`);
        await h.cdp("Input.insertText", { text });
    };

    const scenario = {
        name: NAME,
        surface: "agent",
        async arrange() {
            return {};
        },
        async assert(h) {
            const steps = [];
            const rec = (step, ok, detail) =>
                steps.push({ step, ok, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });

            if (!(await openPalette(h))) return [skipStep(NAME, "could not verify: the palette did not open")];
            await polishWaitFor(h, `document.activeElement === ${PALETTE_INPUT}`, 2000);

            await typeQuery(h, "216+50");
            const sum = await until(h, (r) => r.rows[0]?.key === "calc");
            await h.shot("cdp-shots/palette-calc-1-sum.png");
            const first = sum.rows?.[0];
            rec(
                "1. 216+50 leads with Calculate: one selected row '= 266' showing the sum, the launch block below",
                sum.ok &&
                    sum.labels[0] === "Calculate" &&
                    first?.selected === true &&
                    /= 266/.test(first?.text ?? "") &&
                    /216\+50/.test(first?.text ?? "") &&
                    sum.labels.some((l) => /^Start in/.test(l)),
                { labels: sum.labels, first }
            );

            const hooked = await h.ev(CLIP_INSTALL);
            await h.ev(enterKey);
            const closed = await polishWaitFor(h, `!${PALETTE_INPUT}`, 2000);
            const copied = await h.ev(`window.__calcClip ?? null`);
            rec("2. Enter copies 266 and closes the palette", hooked && closed && copied?.[0] === "266", {
                hooked,
                closed,
                copied,
            });
            await h.ev(CLIP_REMOVE);

            if (!(await openPalette(h))) return [...steps, skipStep(NAME, "could not reopen the palette")];
            await polishWaitFor(h, `document.activeElement === ${PALETTE_INPUT}`, 2000);
            await typeQuery(h, "1.13.0");
            const ver = await until(h, (r) => r.labels.length > 0);
            await h.shot("cdp-shots/palette-calc-2-version.png");
            rec("3. 1.13.0 is not a sum: no Calculate group", ver.ok && !ver.labels.includes("Calculate"), {
                labels: ver.labels,
            });
            return steps;
        },
        async teardown(h) {
            await h.ev(CLIP_REMOVE).catch(() => {});
            await h
                .ev(
                    `${PALETTE_INPUT} ? (document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })), true) : false`
                )
                .catch(() => {});
        },
    };
    return [scenario];
}
