// jarvis-initiative-groups: the Brief's initiative list runs under project headings (Kael sync 12-04 chunk 14, from
// Kael's 64de0c38b/5c02da8c2 folded into main's one list: briefcards.ts groupByProject). kit is scenarios.mjs's JARVIS_KIT.
//
// Five real initiatives, made through effortcreate and deleted in teardown: two in jig-alpha, one in jig-beta, one with
// no project, and a pinned one, so the cards hold the pin alone and the four others are list rows (with no pin the
// cards fall back to the first six). The store's own pins are lifted for the run and put back in their order. The dev
// store may hold initiatives of its own: the steps read only this scenario's rows and the headings over them.
//   1. under every project the rows run under jig-alpha, jig-beta and no project headings, no project last, both
//      jig-alpha rows together, and a row under a heading does not repeat its project;
//   2. a search that keeps one project's rows draws them with no heading (a lone heading says what every row says).

const PREFIX = "JIG ";
const SEEDS = [
    // made oldest first: the list's order is newest first, so the no-project row leads it and jig-beta's sits between
    // jig-alpha's two, which the grouping must bring together
    { key: "a1", title: PREFIX + "alpha one", project: "jig-alpha" },
    { key: "b1", title: PREFIX + "beta one", project: "jig-beta" },
    { key: "a2", title: PREFIX + "alpha two", project: "jig-alpha" },
    { key: "n1", title: PREFIX + "none one", project: "" },
    { key: "pin", title: PREFIX + "pinned card", project: "jig-alpha" },
];
const HEAD_OF = { a1: "jig-alpha", a2: "jig-alpha", b1: "jig-beta", n1: "no project" };

const q = (s) => JSON.stringify(s);
const oidOf = (oref) => String(oref ?? "").replace(/^effort:/, "");
const FILTER = `document.querySelector('[data-jarvis-brief-filter]')`;

// the list in the order it is drawn: each row with the heading over it and whether it draws its project, and the headings
const readList = (h) =>
    h.ev(`(() => {
        const box = document.querySelector('[data-jarvis-initiative-rows]');
        if (!box) return null;
        const heads = [];
        const rows = [];
        let head = null;
        for (const el of box.querySelectorAll('[data-jarvis-initiative-group], [data-jarvis-initiative-row]')) {
            if (el.hasAttribute('data-jarvis-initiative-group')) {
                head = el.getAttribute('data-jarvis-initiative-group');
                heads.push(head);
            } else {
                rows.push({
                    oid: el.getAttribute('data-jarvis-initiative-row').replace(/^effort:/, ''),
                    head,
                    meta: el.querySelector('[data-jarvis-initiative-meta]')?.textContent.trim() ?? null,
                });
            }
        }
        return { heads, rows };
    })()`);

async function waitList(h, ok, ms = 10000) {
    let last = null;
    for (let waited = 0; waited < ms; waited += 300) {
        last = await readList(h).catch(() => null);
        if (last != null && ok(last)) return last;
        await new Promise((r) => setTimeout(r, 300));
    }
    return last;
}

export default function (kit) {
    const { briefNap, briefViewport, briefReload, briefDeleteEfforts } = kit;
    const pin = (h, oid, on) => h.rpc("effortpin", { effortoid: oid, pin: on });

    const setFilter = (h, text) =>
        h.ev(`(() => {
            const el = ${FILTER};
            if (!el) return false;
            const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
            set.call(el, ${q(text)});
            el.dispatchEvent(new Event("input", { bubbles: true }));
            return true;
        })()`);

    const jarvisInitiativeGroups = {
        name: "jarvis-initiative-groups",
        surface: "jarvis",
        async arrange(h) {
            const ctx = { oids: {}, liftedPins: [] };
            try {
                // a run cut short leaves its initiatives behind; start from none of them
                for (const s of SEEDS) {
                    await briefDeleteEfforts(h, s.title).catch(() => {});
                }
                // the store's own pins would take card slots: lift them, oldest first, for teardown to put back
                const efforts = (await h.rpc("effortlist", {}))?.efforts ?? [];
                ctx.liftedPins = efforts
                    .filter((e) => e.status !== "archived" && (e.pinnedts ?? 0) > 0)
                    .sort((a, b) => a.pinnedts - b.pinnedts)
                    .map((e) => oidOf(e.oref));
                for (const oid of ctx.liftedPins) {
                    await pin(h, oid, false);
                }
                for (const s of SEEDS) {
                    const made = await h.rpc("effortcreate", {
                        title: s.title,
                        ...(s.project ? { project: s.project } : {}),
                        chunks: [{ label: "One" }, { label: "Two" }],
                    });
                    ctx.oids[s.key] = made.effortoid;
                    // apart in time, so the list's newest-first order is the reverse of the seeding
                    await briefNap(40);
                }
                await pin(h, ctx.oids.pin, true);
                await briefViewport(h, 1600, 1000);
                await briefReload(h);
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },
        async assert(h, ctx) {
            const steps = [];
            const rec = (step, ok, detail) => steps.push({ step, ok, detail });
            if (ctx.arrangeError != null) {
                rec("0. five initiatives seeded, one pinned", false, ctx.arrangeError);
                return steps;
            }
            await h.goto("jarvis");
            const mine = Object.keys(HEAD_OF).map((k) => ctx.oids[k]);
            const keyOf = Object.fromEntries(Object.entries(ctx.oids).map(([k, oid]) => [oid, k]));

            // 1. grouped: the list of every project, opened past its window so every seeded row is drawn
            await waitList(h, (l) => l.rows.length > 0);
            await h.ev(`document.querySelector('[data-jarvis-initiatives-more="more"]')?.click()`);
            const grouped = await waitList(h, (l) => mine.every((oid) => l.rows.some((r) => r.oid === oid)));
            await h.ev(`document.querySelector('[data-jarvis-initiative-list]')?.scrollIntoView({ block: 'start' })`);
            await briefNap(400);
            await h.shot("cdp-shots/jarvis-initiative-groups.png");
            {
                const problems = [];
                if (grouped == null) {
                    problems.push("no initiative list drawn");
                } else {
                    const seen = grouped.rows.filter((r) => keyOf[r.oid] != null && HEAD_OF[keyOf[r.oid]] != null);
                    for (const k of Object.keys(HEAD_OF)) {
                        const row = seen.find((r) => keyOf[r.oid] === k);
                        if (row == null) problems.push(`${k} is not in the list`);
                        else if (row.head !== HEAD_OF[k]) problems.push(`${k} sits under "${row.head}", want "${HEAD_OF[k]}"`);
                        else if (row.meta != null) problems.push(`${k} repeats "${row.meta}" under its heading`);
                    }
                    const at = (k) => grouped.rows.findIndex((r) => r.oid === ctx.oids[k]);
                    if (Math.abs(at("a1") - at("a2")) !== 1) problems.push("the two jig-alpha rows are not together");
                    if (grouped.heads[grouped.heads.length - 1] !== "no project") {
                        problems.push(`the last heading is "${grouped.heads[grouped.heads.length - 1]}", want no project`);
                    }
                    if (new Set(grouped.heads).size !== grouped.heads.length) problems.push("a heading is drawn twice");
                    if (grouped.rows.some((r) => r.oid === ctx.oids.pin)) problems.push("the pinned card is repeated in the list");
                }
                rec(
                    "1. every project: the rows run under jig-alpha, jig-beta and no project headings, no project last, none repeating its project",
                    problems.length === 0,
                    problems.join("; ") || JSON.stringify(grouped)
                );
            }

            // 2. one project: a search that keeps jig-alpha's rows alone draws no heading over them
            await setFilter(h, PREFIX + "alpha");
            const alone = await waitList(
                h,
                (l) => l.rows.some((r) => r.oid === ctx.oids.a1) && !l.rows.some((r) => r.oid === ctx.oids.b1)
            );
            await briefNap(400);
            await h.shot("cdp-shots/jarvis-initiative-groups-one.png");
            {
                const mineShown = (alone?.rows ?? []).filter((r) => keyOf[r.oid] != null).map((r) => keyOf[r.oid]);
                const ok =
                    alone != null &&
                    mineShown.includes("a1") &&
                    mineShown.includes("a2") &&
                    !mineShown.includes("b1") &&
                    !mineShown.includes("n1") &&
                    alone.heads.length === 0;
                rec(
                    "2. one project: a search keeping jig-alpha's rows alone draws them with no heading",
                    ok,
                    JSON.stringify({ mineShown, heads: alone?.heads ?? null })
                );
            }
            await setFilter(h, "");
            return steps;
        },
        async teardown(h, ctx) {
            await setFilter(h, "").catch(() => {});
            for (const oid of Object.values(ctx.oids ?? {})) {
                await h.rpc("effortdelete", { effortoid: oid }).catch(() => {});
            }
            // the store's own pins back, oldest first, so their order holds
            for (const oid of ctx.liftedPins ?? []) {
                await pin(h, oid, true).catch(() => {});
                await briefNap(30);
            }
            await h.cdp("Emulation.clearDeviceMetricsOverride").catch(() => {});
            await h.goto("cockpit");
        },
    };

    return [jarvisInitiativeGroups];
}
