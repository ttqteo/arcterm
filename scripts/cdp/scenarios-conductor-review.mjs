// conductor-review: the review item of an initiative that finished on its own branch, and its Merge (docs/superpowers/
// specs/2026-12-05-kael-sync-conductor-landing-design.md, "The review item" and "The final Merge is a land"). kit is
// scenarios.mjs's JARVIS_KIT.
//
// Two initiatives of its own, made through effortcreate (three chunks, all done) and deleted in teardown, each given a
// conductor record through effortconductorseed (the dev app's fixture door; nothing here starts a conductor, opens a branch
// or launches an agent, AGENTS.md: a real agent costs tokens): finished, landing on a branch, with a diff size.
//   - "review": main merged into the branch two hours ago, no hold. The Waiting list, the strip, the palette and the peek
//     show it, and the Merge is pressed on the Waiting list, in the peek and on its band;
//   - "held": never synced, with the hold a Merge left on the record (MergeHold). Its band shows the reason under Merge.
// EffortMergeCommand is replaced in the page (council/fixtures.mjs stubRpc), so no land runs and the server's records are
// never touched: the scenario reads what the page sent it (rpcCalls) and what the page drew.
//   1. the review item in the Brief's Waiting list shows the branch, the chunk count, the diff size, Merge and Report, and
//      its kind chip reads "review";
//   2. the Cockpit's Needs-you strip shows it, as "Initiative to review", with Merge and Report;
//   3. the command palette's Needs-you scope lists it, in its Reviews group, as a review;
//   4. the creature's peek shows it with Merge and Report;
//   5. Merge asks first, naming the initiative and the checkout (Cancel calls nothing); confirmed, it calls
//      EffortMergeCommand once, with the initiative's oid;
//   6. a held answer (stubbed) shows its reason in the Brief's feedback;
//   7. the held initiative's band shows the reason under Merge, the branch's line ("Lands on <branch>, main not merged in
//      yet") and the word "review", and the Brief's row for it says "review" too;
//   8. the peek's Merge asks first and, confirmed, calls EffortMergeCommand once more, with the initiative's oid;
//   9. the band's Merge asks first, naming the base branch ("into main"), and, confirmed, calls EffortMergeCommand once
//      more, with the initiative's oid; the band names when main was last merged in ("main merged in 2h ago").
// The Sidecar's rows (the Sidecar is a second window this driver does not attach to) are covered by sidecarneeds.test.ts.
// The review item itself is raised by the server (pkg/jarvis/attentioninitiative.go), which lands beside this one: the
// Final runs after every task has.

import * as AC from "./agent-page-fixtures.mjs";
import { waitFor } from "./attach.mjs";
import { rpcCalls, stubRpc, unstubRpc } from "./council/fixtures.mjs";

const NAME = "conductor-review";
const PROJECT = "verify-conductor-review";
const T_REVIEW = "verify-conductor-review to merge";
const T_HELD = "verify-conductor-review held";
const CHUNKS = ["review-chunk-a", "review-chunk-b", "review-chunk-c"];
const DIFFSTAT = "4 files changed, 120 insertions(+), 3 deletions(-)";
const BASE = "main";
const REPORT = "verify-conductor-review: every chunk landed on the branch\n\nWhat landed: all three chunks.\n";
const HOLD = "Verify failed on the merged result: go test ./pkg/conductor";
const STUB_HOLD = "a run is landing in verify-conductor-review; Merge again once it has";
const MERGE = "EffortMergeCommand";

const q = (s) => JSON.stringify(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const branchOf = (oid) => `wave/init-${oid.slice(0, 8)}`;

// the Brief's Waiting list: its queue rows (with Show all open) and the strip's head line, which holds the one item that
// waits when no more do
const WAITING_ROWS = `[...document.querySelectorAll('[data-jarvis-waiting-strip] [data-jarvis-brief-row="queue"]')]`;
// the row naming the initiative: a queue row's second line is the item's why and then its source, the initiative's title
const briefRow = (title) => `${WAITING_ROWS}.find((r) => r.innerText.includes(${q(title)}))`;
const SHOW_ALL = `document.querySelector('[data-jarvis-strip-show-all="shut"]')?.click()`;
const STRIP_ROW = (key) => `document.querySelector('[data-cockpit-needs-you] [data-needs-you-row=${q(key)}]')`;

// the Merge's confirm (ConfirmModal, a ConfirmDialog in the modal shell), found by the sentence it asks: the sheet and the
// peek are dialogs too, and each draws a Merge button of its own, so the button is looked for inside the confirm only
const ASK_TAIL = "Check and Verify run on the merged result first.";
const askCheckout = (title) => `Merge ${title} into the project's checkout? ${ASK_TAIL}`;
const askBase = (title) => `Merge ${title} into ${BASE}? ${ASK_TAIL}`;
const confirmText = () => `(document.body.innerText ?? "").replace(/\\s+/g, " ")`;
const confirmDialog = (ask) =>
    `[...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].find((d) => (d.textContent ?? "").replace(/\\s+/g, " ").includes(${q(ask)}))`;
// DialogButton draws a key hint (<kbd>Esc</kbd>, <kbd>Enter</kbd>) inside the button, so the label is read from a clone with
// its kbd removed, and matched whole: Merge must not match a button that only begins with the word
const confirmButton = (ask, label) => `(() => {
    const d = ${confirmDialog(ask)};
    const bare = (b) => {
        const c = b.cloneNode(true);
        c.querySelectorAll("kbd").forEach((k) => k.remove());
        return c.textContent.trim();
    };
    return d ? [...d.querySelectorAll("button")].find((b) => bare(b) === ${q(label)}) : undefined;
})()`;

const SHEET = '[data-jarvis-brief-sheet="effort"]';
const BAND = `${SHEET} [data-conductor-band]`;
// a card or a list row, whichever the Brief draws the initiative as
const rowSel = (oid) =>
    `document.querySelector(${q(`[data-jarvis-card="effort:${oid}"], [data-jarvis-initiative-row="effort:${oid}"]`)})`;

export default function (kit) {
    const { makeTab, closeTabs } = AC.tabFixtures({ waveService: kit.waveService });

    // the attention list as the server holds it now, read through the app's own store (its poll is every 10 s)
    const refreshAttention = (h) =>
        AC.agentPage(h, `const m = await mod("app/view/agents/attentionstore.ts"); await m.loadAttention(); return true;`).catch(
            () => false
        );
    // a wait asks for the list itself, so none is longer than its own call
    async function until(h, expr, ms = 15_000) {
        for (const end = Date.now() + ms; ; ) {
            await refreshAttention(h);
            if (await h.ev(expr).catch(() => false)) return true;
            if (Date.now() >= end) return false;
            await sleep(400);
        }
    }
    // a wait that does not touch the attention list: for the band, whose own reads must not be disturbed
    const untilPage = (h, expr, ms = 10_000) => waitFor((e) => h.ev(e), expr, ms);
    const itemOf = (h, kind, oid) =>
        AC.agentPage(
            h,
            `const m = await mod("app/view/agents/attentionstore.ts");
            await m.loadAttention();
            return globalStore.get(m.attentionAtom).find((a) => a.kind === ${q(kind)} && a.oref === ${q("effort:" + oid)}) ?? null;`
        );

    const seed = (h, oid, conductor) => h.rpc("effortconductorseed", { effortoid: oid, ...(conductor ? { conductor } : {}) });
    // finished on its own branch, the hand-off's fields and a diff size: what the server's Reviewing reads
    const record = (ctx, oid, over) => ({
        tab: ctx.tab.tabId,
        harness: "claude",
        landing: "branch",
        baseline: CHUNKS.length,
        handoffts: Date.now() - 4 * 3_600_000,
        planned: CHUNKS,
        finished: true,
        report: REPORT,
        branch: branchOf(oid),
        basebranch: BASE,
        basecommit: "0123456789abcdef0123456789abcdef01234567",
        diffstat: DIFFSTAT,
        ...over,
    });

    // the Brief's row for an initiative, read in one pass: its text and its buttons
    const readBrief = (h, title) =>
        h.ev(`(() => {
            ${SHOW_ALL};
            const row = ${briefRow(title)};
            if (!row) return null;
            return {
                // the row's kind chip, the first span the row draws (briefrowviews.tsx WaitingRow)
                word: (row.querySelector("span")?.textContent ?? "").trim(),
                text: row.innerText.replace(/\\s+/g, " ").trim(),
                acts: [...row.querySelectorAll("[data-jarvis-queue-act]")].map((b) => b.dataset.jarvisQueueAct + ":" + b.textContent.trim()),
            };
        })()`);
    // "clicked", or "no button" when the row has none of that kind
    const pressBrief = (h, title, act) =>
        h.ev(`(() => {
            ${SHOW_ALL};
            const b = ${briefRow(title)}?.querySelector('[data-jarvis-queue-act=${q(act)}]');
            if (!b) return "no button";
            b.click();
            return "clicked";
        })()`);
    const inBrief = (h, title) => until(h, `(() => { ${SHOW_ALL}; return !!${briefRow(title)}; })()`);

    async function openBrief(h) {
        await h.goto("jarvis");
        await sleep(300);
    }

    // the creature's peek, opened from the Cockpit's cards (as conductor-waiting opens it)
    async function openPeek(h) {
        await h.goto("cockpit");
        await AC.agentPage(h, `const O = await mod("app/view/agents/officestore.ts"); globalStore.set(O.cockpitViewAtom, "cards"); return true;`);
        await sleep(500);
        if (!(await h.ev(`!!document.querySelector("[data-pet-peek]")`))) {
            await h.ev(`document.querySelector('[aria-label="Jarvis condition"]')?.click()`);
        }
        return until(h, `!!document.querySelector("[data-pet-peek]")`, 8_000);
    }
    async function closePeek(h) {
        await h.ev(`document.querySelector("[data-pet-peek-backdrop]")?.click()`);
        return until(h, `!document.querySelector("[data-pet-peek]")`, 4_000);
    }

    // The Merge's confirm closed without answering it: its Cancel when it has one, else Escape, then waits for the sentence
    // to leave, so a step that failed on it leaves no modal over the steps after it.
    async function closeConfirm(h, ask) {
        await h.ev(`(() => {
            const b = ${confirmButton(ask, "Cancel")};
            if (b) b.click();
            else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }));
        })()`);
        await until(h, `!${confirmText()}.includes(${q(ask)})`, 4_000);
    }

    // The Merge's confirm answered: waits for the sentence `ask`, then presses its Merge (or Cancel). Null once it went
    // through; else why not, for the step's detail (the confirm is closed first when it could not be answered).
    async function answerConfirm(h, ask, label = "Merge") {
        const asked = await until(h, `${confirmText()}.includes(${q(ask)})`, 6_000);
        if (!asked) return `no confirm asking "${ask}"`;
        const clicked = await h.ev(`(() => {
            const b = ${confirmButton(ask, label)};
            if (!b) return false;
            b.click();
            return true;
        })()`);
        if (!clicked) {
            await closeConfirm(h, ask);
            return `the confirm has no ${label} button`;
        }
        await until(h, `!${confirmText()}.includes(${q(ask)})`, 4_000);
        return null;
    }

    // the page's recorded EffortMergeCommand calls (council/fixtures.mjs), as the oids the page sent
    const mergeCalls = async (h) => (await rpcCalls(h, MERGE)).map((c) => c?.data?.effortoid ?? null);

    // What the document holds of the initiative's sheet. A sheet that is still leaving is one more `[data-jarvis-brief-sheet]`,
    // so the sheet counts as the initiative's only once it is the only one, its header holds the initiative's title and it
    // draws a chunk row and a band.
    const sheetRead = (title) => `(() => {
        const sheets = document.querySelectorAll(${q(SHEET)});
        const s = sheets.length === 1 ? sheets[0] : null;
        return {
            sheets: sheets.length,
            title: (s?.querySelector("[data-jarvis-initiative-sheet-title]")?.textContent ?? "").trim(),
            chunk: s?.querySelector("[data-jarvis-tracker-chunk]") != null,
            phase: s?.querySelector("[data-conductor-band]")?.getAttribute("data-conductor-band") ?? null,
            want: ${q(title)},
        };
    })()`;
    // the initiative `title` (key `oid`) opened in the sheet with its plan and band drawn. Null once it is; else what the
    // document held instead, for the step's detail.
    async function openSheet(h, oid, title) {
        await h.goto("jarvis");
        await untilPage(h, `typeof window.__openAddress === "function"`, 5_000);
        await h.ev(`window.__openAddress(${q("effort:" + oid)})`);
        const ready = `(() => {
            const r = ${sheetRead(title)};
            return r.sheets === 1 && r.title === r.want && r.chunk && r.phase !== null;
        })()`;
        if (await untilPage(h, ready)) return null;
        const held = await h.ev(sheetRead(title)).catch((e) => `unread: ${String(e?.message ?? e)}`);
        return `the sheet of "${title}" did not draw its plan and band (the page holds ${JSON.stringify(held)})`;
    }
    async function closeSheet(h) {
        await h.ev(`(() => {
            const s = document.querySelector('[data-jarvis-brief-sheet]');
            const b = s && [...s.querySelectorAll('button')].find((b) => /^Close/.test(b.getAttribute('aria-label') ?? ''));
            b?.click();
            return !!b;
        })()`);
        return untilPage(h, `!document.querySelector('[data-jarvis-brief-sheet]')`, 5_000);
    }
    // what the band draws, read in one pass
    const readBand = (h) =>
        h.ev(`(() => {
            const band = document.querySelector(${q(BAND)});
            if (!band) return null;
            const t = (el) => (el?.innerText ?? "").replace(/\\s+/g, " ").trim();
            return {
                phase: band.getAttribute("data-conductor-band"),
                word: t(band.querySelector("[data-conductor-word]")),
                lands: t(band.querySelector("[data-conductor-lands]")),
                controls: [...band.querySelectorAll("[data-conductor-control]")].map((b) => b.getAttribute("data-conductor-control") + ":" + b.textContent.trim()),
                hold: t(band.querySelector("[data-conductor-hold]")),
                refusal: t(band.querySelector("[data-conductor-refusal]")),
            };
        })()`);
    // the row the Brief draws, its list's "+N more" opened when the row sits behind it
    async function findRow(h, oid) {
        for (let attempt = 0; attempt < 2; attempt++) {
            if (await untilPage(h, `!!${rowSel(oid)}`, attempt === 0 ? 8_000 : 4_000)) return true;
            await h.ev(`document.querySelector('[data-jarvis-initiatives-more="more"]')?.click()`);
        }
        return false;
    }
    // what the Brief's row (or card) says of an initiative
    const readRow = async (h, oid) =>
        !(await findRow(h, oid))
            ? null
            : h.ev(`(() => {
            const el = ${rowSel(oid)};
            if (!el) return null;
            const t = (e) => (e?.innerText ?? "").replace(/\\s+/g, " ").trim();
            return { word: t(el.querySelector("[data-jarvis-conductor-word], [data-jarvis-card-status]")) };
        })()`);

    const scenario = {
        name: NAME,
        surface: "jarvis",

        async arrange(h) {
            const ctx = { oids: {} };
            await h.goto("jarvis");
            try {
                // a run that stopped half way left these behind
                const left = (await h.rpc("effortlist", {}))?.efforts ?? [];
                for (const e of left.filter((x) => [T_REVIEW, T_HELD].includes(x.title))) {
                    const oid = e.oref.replace(/^effort:/, "");
                    await seed(h, oid).catch(() => {});
                    await h.rpc("effortdelete", { effortoid: oid }).catch(() => {});
                }
                const make = async (key, title) => {
                    const made = await h.rpc("effortcreate", { title, project: PROJECT, chunks: CHUNKS.map((label) => ({ label })) });
                    ctx.oids[key] = made.effortoid;
                    // the chunks done before the record goes in: a conductor's record makes the server owe it a note for
                    // what the person edits
                    await h.rpc("effortmutate", {
                        effortoid: made.effortoid,
                        ops: CHUNKS.map((chunk) => ({ op: "setChunkStatus", chunk, status: "done" })),
                        author: "you",
                    });
                };
                await make("review", T_REVIEW);
                await make("held", T_HELD);
                // a real tab, with nothing running in it: the records name it as their conductor's
                ctx.tab = await makeTab(h, ctx, { label: PROJECT });
                await seed(h, ctx.oids.review, record(ctx, ctx.oids.review, { syncedts: Date.now() - 2 * 3_600_000 }));
                // never synced (no SyncedTs), and the last Merge held
                await seed(h, ctx.oids.held, record(ctx, ctx.oids.held, { mergehold: HOLD }));
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },

        async assert(h, ctx) {
            if (ctx.arrangeError != null) {
                return [{ step: "0. two finished initiatives on a branch, their conductor records and a tab were made", ok: false, detail: ctx.arrangeError }];
            }
            const steps = [];
            const step = async (name, run) => {
                try {
                    const r = await run();
                    steps.push({ step: name, ok: r.ok === true, detail: typeof r.detail === "string" ? r.detail : JSON.stringify(r.detail) });
                } catch (e) {
                    steps.push({ step: name, ok: false, detail: `the step threw: ${String(e?.message ?? e)}` });
                }
            };
            await kit.briefViewport(h, 1600, 1000);
            const { oids } = ctx;
            const branch = branchOf(oids.review);
            let reviewKey = "";

            await step("1. the review item in the Brief's Waiting list shows the branch, the chunk count, the diff size, the word review, Merge and Report", async () => {
                await openBrief(h);
                const shown = await inBrief(h, T_REVIEW);
                await kit.briefNap(300);
                const row = shown ? await readBrief(h, T_REVIEW) : null;
                await h.shot(`cdp-shots/${NAME}-1-waiting.png`);
                const item = await itemOf(h, "initiative-review", oids.review);
                reviewKey = item?.key ?? "";
                const problems = [];
                if (row == null) problems.push("no Waiting row names the initiative");
                else {
                    if (!row.text.includes(branch)) problems.push(`the row lacks the branch "${branch}"`);
                    if (!row.text.includes(`${CHUNKS.length} chunks`)) problems.push(`the row lacks "${CHUNKS.length} chunks"`);
                    if (!row.text.includes(DIFFSTAT)) problems.push(`the row lacks the diff size "${DIFFSTAT}"`);
                    if (row.word !== "review") problems.push(`the row's kind chip reads "${row.word}", want review`);
                    if (row.acts.join("|") !== "conductor-merge:Merge|open:Report") problems.push(`buttons ${row.acts.join("|")}`);
                }
                if (reviewKey === "") problems.push("the server raised no initiative-review item for the initiative");
                return { ok: problems.length === 0, detail: problems.join("; ") || JSON.stringify({ key: reviewKey, word: row?.word, row }) };
            });

            await step("2. the Cockpit's Needs-you strip shows the review item with Merge and Report", async () => {
                await h.goto("cockpit");
                const shown = await until(h, `!!${STRIP_ROW(reviewKey)}`, 20_000);
                const row = shown
                    ? await h.ev(`(() => {
                          const r = ${STRIP_ROW(reviewKey)};
                          return {
                              text: r.innerText.replace(/\\s+/g, " ").trim(),
                              acts: [...r.querySelectorAll("[data-strip-act]")].map((b) => b.dataset.stripAct + ":" + b.textContent.trim()),
                          };
                      })()`)
                    : null;
                await h.shot(`cdp-shots/${NAME}-2-strip.png`);
                const problems = [];
                if (row == null) problems.push("the strip has no row for the review item");
                else {
                    if (!row.text.includes("Initiative to review")) problems.push("the row does not read Initiative to review");
                    if (!row.text.includes(T_REVIEW)) problems.push("the row does not name the initiative");
                    if (!row.text.includes(branch)) problems.push(`the row lacks the branch "${branch}"`);
                    if (row.acts.join("|") !== "conductor-merge:Merge|open:Report") problems.push(`buttons ${row.acts.join("|")}`);
                }
                return { ok: problems.length === 0, detail: problems.join("; ") || JSON.stringify(row) };
            });

            await step("3. the command palette's Needs-you scope lists the review item under Reviews", async () => {
                const opened = await kit.openPalette(h);
                if (!opened) return { ok: false, detail: "Ctrl+P opened no palette" };
                await h.ev(`document.querySelector('[data-palette-scope="needs"]')?.click()`);
                const rowSel = `document.querySelector(${q(`[data-palette-key="needs:${reviewKey}"]`)})`;
                const listed = await until(h, `!!${rowSel}`, 10_000);
                const row = listed
                    ? await h.ev(`(() => {
                          const r = ${rowSel};
                          return { text: r.innerText.replace(/\\s+/g, " ").trim(), page: (r.closest('[role="dialog"]')?.innerText ?? "").replace(/\\s+/g, " ") };
                      })()`)
                    : null;
                await h.shot(`cdp-shots/${NAME}-3-palette.png`);
                await h.ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }))`);
                const problems = [];
                if (row == null) problems.push("the Needs-you scope lists no row for the review item");
                else {
                    if (!row.text.includes(T_REVIEW)) problems.push("the row does not name the initiative");
                    if (!row.text.includes(branch)) problems.push(`the row lacks the branch "${branch}"`);
                    if (!/review/i.test(row.text)) problems.push("the row's status is not review");
                    // the group's heading may be drawn upper-case
                    if (!/reviews\s*·/i.test(row.page)) problems.push("no Reviews group in the scope");
                }
                return { ok: problems.length === 0, detail: problems.join("; ") || JSON.stringify(row?.text) };
            });

            await step("4. the creature's peek shows the review item with Merge and Report", async () => {
                const peeked = await openPeek(h);
                if (!peeked) return { ok: false, detail: "the peek did not open" };
                const rowSel = `document.querySelector(${q(`[data-pet-row="${reviewKey}"]`)})`;
                const listed = await until(h, `!!${rowSel}`, 20_000);
                const row = listed
                    ? await h.ev(`(() => {
                          const r = ${rowSel};
                          return {
                              text: r.innerText.replace(/\\s+/g, " ").trim(),
                              // the peek draws its button and its links in an order of its own: read them sorted
                              acts: [...r.querySelectorAll("[data-pet-act]")].map((b) => b.textContent.trim()).sort(),
                          };
                      })()`)
                    : null;
                await h.shot(`cdp-shots/${NAME}-4-peek.png`);
                const problems = [];
                if (row == null) problems.push("the peek has no row for the review item");
                else {
                    if (!row.text.includes(T_REVIEW)) problems.push("the row does not name the initiative");
                    if (!row.text.includes(branch)) problems.push(`the row lacks the branch "${branch}"`);
                    if (row.acts.join("|") !== "Merge|Report") problems.push(`buttons ${row.acts.join("|")}`);
                }
                await closePeek(h);
                return { ok: problems.length === 0, detail: problems.join("; ") || JSON.stringify(row) };
            });

            // from here on nothing reaches the server's Merge: the page's EffortMergeCommand is a stand-in that answers landed
            await stubRpc(h, [MERGE], { [MERGE]: { value: { state: "landed", commit: "0123456789abcdef" } } });

            await step("5. Merge asks first, and confirmed calls EffortMergeCommand once with the initiative's oid", async () => {
                await openBrief(h);
                if (!(await inBrief(h, T_REVIEW))) return { ok: false, detail: "the review item is not in the Waiting list" };
                const pressed = await pressBrief(h, T_REVIEW, "conductor-merge");
                const cancelled = await answerConfirm(h, askCheckout(T_REVIEW), "Cancel");
                await h.shot(`cdp-shots/${NAME}-5-asks.png`);
                // a merge that went through anyway would show a moment later
                await sleep(500);
                const afterCancel = await mergeCalls(h);
                const pressedAgain = await pressBrief(h, T_REVIEW, "conductor-merge");
                const confirmed = await answerConfirm(h, askCheckout(T_REVIEW));
                await sleep(500);
                const calls = await mergeCalls(h);
                const problems = [];
                if (pressed === "no button" || pressedAgain === "no button") problems.push("the row has no Merge to press");
                if (cancelled != null) problems.push(cancelled);
                if (afterCancel.length !== 0) problems.push(`Cancel called EffortMergeCommand ${afterCancel.length} time(s)`);
                if (confirmed != null) problems.push(confirmed);
                if (calls.length !== 1) problems.push(`EffortMergeCommand was called ${calls.length} time(s), want 1`);
                else if (calls[0] !== oids.review) problems.push(`it was called with "${calls[0]}", want the initiative's oid "${oids.review}"`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `calls ${JSON.stringify(calls)}` };
            });

            await step("6. a held answer shows its reason in the Brief's feedback", async () => {
                await stubRpc(h, [MERGE], { [MERGE]: { value: { state: "held", reason: STUB_HOLD } } });
                await openBrief(h);
                if (!(await inBrief(h, T_REVIEW))) return { ok: false, detail: "the review item is not in the Waiting list" };
                const pressed = await pressBrief(h, T_REVIEW, "conductor-merge");
                const confirmed = await answerConfirm(h, askCheckout(T_REVIEW));
                const shown = await until(h, `${confirmText()}.includes(${q(`Merge held: ${STUB_HOLD}`)})`, 8_000);
                await h.shot(`cdp-shots/${NAME}-6-held.png`);
                const calls = await mergeCalls(h);
                const problems = [];
                if (pressed === "no button") problems.push("the row has no Merge to press");
                if (confirmed != null) problems.push(confirmed);
                if (!shown) problems.push(`the feedback does not say "Merge held: ${STUB_HOLD}"`);
                if (calls.length !== 2) problems.push(`EffortMergeCommand was called ${calls.length} time(s) in all, want 2`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `feedback shows the reason; calls ${JSON.stringify(calls)}` };
            });

            await step("7. a record seeded with a hold shows the reason on the band under Merge, the branch's line and the word review", async () => {
                const heldBranch = branchOf(oids.held);
                const failed = await openSheet(h, oids.held, T_HELD);
                if (failed != null) return { ok: false, detail: failed };
                const band = await readBand(h);
                await h.shot(`cdp-shots/${NAME}-7-band-held.png`);
                await closeSheet(h);
                const row = await readRow(h, oids.held);
                const problems = [];
                if (band == null) problems.push("the sheet draws no band");
                else {
                    if (band.word !== "review") problems.push(`the band's word is "${band.word}", want review`);
                    if (band.controls.join("|") !== "merge:Merge") problems.push(`controls ${band.controls.join("|")}`);
                    if (!band.hold.includes(HOLD)) problems.push(`the band's hold is "${band.hold}", want it to say "${HOLD}"`);
                    if (band.lands !== `Lands on ${heldBranch}, main not merged in yet`) problems.push(`the branch's line is "${band.lands}"`);
                }
                if (row == null) problems.push("the Brief draws no row or card for the held initiative");
                else if (row.word !== "review") problems.push(`the row's word is "${row.word}", want review`);
                return { ok: problems.length === 0, detail: problems.join("; ") || JSON.stringify({ band, row }) };
            });

            await step("8. the peek's Merge asks first and, confirmed, calls EffortMergeCommand once more with the initiative's oid", async () => {
                const before = await mergeCalls(h);
                const peeked = await openPeek(h);
                if (!peeked) return { ok: false, detail: "the peek did not open" };
                const actSel = `document.querySelector(${q(`[data-pet-row="${reviewKey}"] [data-pet-act="${reviewKey}:merge"]`)})`;
                const listed = await until(h, `!!${actSel}`, 20_000);
                if (!listed) {
                    await closePeek(h);
                    return { ok: false, detail: "the peek has no Merge on the review item" };
                }
                await h.ev(`${actSel}.click()`);
                const confirmed = await answerConfirm(h, askCheckout(T_REVIEW));
                await h.shot(`cdp-shots/${NAME}-8-peek-merge.png`);
                await sleep(500);
                const after = await mergeCalls(h);
                await closePeek(h);
                const problems = [];
                if (confirmed != null) problems.push(confirmed);
                if (after.length !== before.length + 1) problems.push(`EffortMergeCommand was called ${after.length - before.length} time(s), want 1`);
                else if (after[after.length - 1] !== oids.review) problems.push(`it was called with "${after[after.length - 1]}", want the initiative's oid "${oids.review}"`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `calls ${JSON.stringify(after)}` };
            });

            await step("9. the band's Merge asks first, naming the base branch, and, confirmed, calls EffortMergeCommand once more with the initiative's oid", async () => {
                const before = await mergeCalls(h);
                const failed = await openSheet(h, oids.review, T_REVIEW);
                if (failed != null) return { ok: false, detail: failed };
                const band = await readBand(h);
                const pressed = await h.ev(`(() => {
                    const b = document.querySelector(${q(`${BAND} [data-conductor-control="merge"]`)});
                    if (!b) return false;
                    b.click();
                    return true;
                })()`);
                const confirmed = pressed ? await answerConfirm(h, askBase(T_REVIEW)) : "the band has no Merge to press";
                await h.shot(`cdp-shots/${NAME}-9-band-merge.png`);
                await sleep(500);
                const after = await mergeCalls(h);
                await closeSheet(h);
                const problems = [];
                if (band?.controls.join("|") !== "merge:Merge") problems.push(`controls ${band?.controls.join("|")}`);
                if (!/main merged in 2h ago/.test(band?.lands ?? "")) problems.push(`the branch's line is "${band?.lands}", want it to say when main was merged in`);
                if (!(band?.lands ?? "").startsWith(`Lands on ${branch}, `)) problems.push(`the branch's line does not name the branch "${branch}"`);
                if (confirmed != null) problems.push(confirmed);
                if (after.length !== before.length + 1) problems.push(`EffortMergeCommand was called ${after.length - before.length} time(s), want 1`);
                else if (after[after.length - 1] !== oids.review) problems.push(`it was called with "${after[after.length - 1]}", want the initiative's oid "${oids.review}"`);
                return { ok: problems.length === 0, detail: problems.join("; ") || `calls ${JSON.stringify(after)}` };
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
            await step("put the commands back", () => unstubRpc(h));
            await step("close the palette", () =>
                h.ev(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true }))`)
            );
            await step("close the peek", () => h.ev(`document.querySelector("[data-pet-peek-backdrop]")?.click()`));
            await step("close the sheet", () => closeSheet(h));
            await step("clear the viewport", () => h.cdp("Emulation.clearDeviceMetricsOverride"));
            // the records first: a seeded conductor must not outlive its initiative's deletion
            for (const oid of Object.values(ctx.oids ?? {})) {
                await step("clear a conductor record", () => seed(h, oid, null));
            }
            await step("close the tab", () => closeTabs(h, ctx));
            for (const oid of Object.values(ctx.oids ?? {})) {
                await step("delete an initiative", () => h.rpc("effortdelete", { effortoid: oid }));
            }
            await step("reload onto the live app", () => kit.briefReload(h));
        },
    };

    return [scenario];
}
