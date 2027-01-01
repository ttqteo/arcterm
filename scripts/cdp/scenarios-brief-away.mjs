// brief-away: what waits on your other machine sits under one folded line in the Brief, and no waiting count includes it
// (briefingmodel.ts splitByMachine, waitingstrip.tsx AwayStrip). kit is scenarios.mjs's JARVIS_KIT.
//
// Three initiatives of its own: one here with a blocked chunk, and two whose conductor ran on another machine, one with a
// blocked chunk (a row the Brief builds) and one finished (a row the server lists, as the nav badge counts). Their records
// go in through the dev app's fixture door (effortconductorseed); no conductor or agent is started.
//
// A store may hold waiting things of its own, so counts are compared with each other and rows are found by title.

const HERE = "verify-brief-away-here";
const AWAY_BLOCKED = "verify-brief-away-blocked";
const AWAY_DONE = "verify-brief-away-done";
const CHUNK = "Stuck";
const NEEDS = "needs: a DEV soak";
// another OS than this one's, so the row can name it (pkg/jarvis attentionmachine.go machineLabel)
const [OTHER_OS, OTHER_NAME] = process.platform === "win32" ? ["darwin", "Mac"] : ["windows", "Windows"];

const STRIP = `document.querySelector('[data-jarvis-waiting-strip]')`;
const AWAY = `document.querySelector('[data-jarvis-away-strip]')`;
const TOGGLE = `document.querySelector('[data-jarvis-away-toggle]')`;

// the counts as drawn, and where each of the scenario's initiatives is
const read = (h) =>
    h.ev(`(() => {
        const num = (s) => { const m = (s ?? '').match(/\\d+/); return m ? Number(m[0]) : 0; };
        const strip = ${STRIP};
        const away = ${AWAY};
        const awayRows = [...(away?.querySelectorAll('[data-jarvis-brief-row="queue"]') ?? [])];
        const chip = document.querySelector('[data-jarvis-brief-band="waiting"]');
        return {
            chip: chip?.innerText.trim().replace(/\\s+/g, ' ').toLowerCase() ?? null,
            strip: strip ? num(strip.querySelector('[data-jarvis-waiting-head] .tabular-nums')?.textContent) : 0,
            stripText: strip?.innerText ?? '',
            toggle: ${TOGGLE}?.innerText.trim() ?? null,
            toggleState: ${TOGGLE}?.dataset.jarvisAwayToggle ?? null,
            awayN: num(${TOGGLE}?.innerText),
            rows: awayRows.map((r) => ({
                text: r.innerText.replace(/\\s+/g, ' '),
                machine: r.querySelector('[data-jarvis-queue-machine]')?.textContent.replace('·', '').trim() ?? null,
            })),
            badge: num(document.querySelector('[data-nav-badge="jarvis"]')?.textContent),
        };
    })()`);

export default function (kit) {
    const { briefNap, briefViewport, briefReload, briefSeedInitiative, briefDeleteEfforts, polishWaitFor } = kit;
    const TITLES = [HERE, AWAY_BLOCKED, AWAY_DONE];
    const blocked = [{ op: "setChunkStatus", chunk: CHUNK, status: "blocked", note: NEEDS }];
    const elsewhere = (over) => ({
        tab: "verify-brief-away",
        harness: "claude",
        landing: "main",
        baseline: 2,
        handoffts: Date.now() - 3_600_000,
        machine: "verify-another-machine",
        machineos: OTHER_OS,
        ...over,
    });

    const scenario = {
        name: "brief-away",
        surface: "jarvis",
        async arrange(h) {
            const ctx = { ids: [] };
            try {
                for (const t of TITLES) await briefDeleteEfforts(h, t);
                ctx.here = await briefSeedInitiative(h, HERE, [CHUNK, "Next"], blocked);
                ctx.blocked = await briefSeedInitiative(h, AWAY_BLOCKED, [CHUNK, "Next"], blocked);
                ctx.done = await briefSeedInitiative(h, AWAY_DONE, ["Only"]);
                await h.rpc("effortconductorseed", { effortoid: ctx.blocked, conductor: elsewhere({}) });
                await h.rpc("effortconductorseed", {
                    effortoid: ctx.done,
                    conductor: elsewhere({ finished: true, report: "verify-brief-away: shipped over there\n" }),
                });
            } catch (e) {
                ctx.arrangeError = String(e?.message ?? e);
            }
            return ctx;
        },
        async assert(h, ctx) {
            if (ctx.arrangeError != null) {
                return [{ step: "arrange: seed the initiatives", ok: false, detail: ctx.arrangeError }];
            }
            const steps = [];
            await briefViewport(h, 1600, 1000);
            await briefReload(h);
            await h.goto("jarvis");

            // 1. folded: the line counts both, and the strip and the header count this machine's alone
            await polishWaitFor(h, `(${TOGGLE}?.innerText ?? '').match(/^\\d+/)?.[0] >= 2 && !!(${STRIP})`, 30000);
            await briefNap(400);
            const shut = await read(h);
            await h.shot("cdp-shots/brief-away-1-folded.png");
            steps.push({
                step: "1. another machine's waiting things are one folded line, and the strip and the header leave them out",
                ok:
                    /^\d+ on your other machine$/.test(shut.toggle ?? "") &&
                    shut.awayN >= 2 &&
                    shut.toggleState === "shut" &&
                    shut.rows.length === 0 &&
                    shut.strip >= 1 &&
                    shut.chip === `${shut.strip} waiting` &&
                    !shut.stripText.includes(AWAY_BLOCKED) &&
                    !shut.stripText.includes(AWAY_DONE),
                detail: JSON.stringify(shut),
            });

            // 2. a click opens the rows, each with its machine's name, and changes no count
            await h.ev(`${TOGGLE}?.click()`);
            await polishWaitFor(h, `${AWAY}?.querySelectorAll('[data-jarvis-brief-row="queue"]').length >= 2`, 8000);
            await briefNap(700);
            const open = await read(h);
            await h.shot("cdp-shots/brief-away-2-open.png");
            const ours = [AWAY_BLOCKED, AWAY_DONE].map((t) => open.rows.find((r) => r.text.includes(t)));
            steps.push({
                step: `2. opened, both rows are there and say ${OTHER_NAME}; this machine's is not among them, and the count stays`,
                ok:
                    ours.every((r) => r?.machine === OTHER_NAME) &&
                    open.rows.length === open.awayN &&
                    open.rows.every((r) => r.machine != null && !r.text.includes(HERE)) &&
                    open.chip === shut.chip,
                detail: JSON.stringify(open),
            });

            // 3. the nav badge counts the server's rows of this machine: the finished one over there adds nothing
            const items = (await h.rpc("getattention", null).catch(() => null))?.items ?? null;
            const mine = items?.filter((i) => i.kind !== "ask" && !i.elsewhere).length;
            const listed = items?.some((i) => i.effortoid === ctx.done && i.elsewhere === OTHER_NAME) ?? false;
            steps.push({
                step: "3. Jarvis's nav badge leaves it out too",
                ok: items != null && listed && open.badge === mine,
                detail: JSON.stringify({ badge: open.badge, mine, listed, items: items?.length ?? null }),
            });

            // 4. with nothing left here the header says all clear and the strip goes, while the line stays
            // settled by its own Unblock, since the Brief re-reads after its own writes and not after another client's: on
            // the strip's line when it is the only item, else on its row
            await h.ev(`document.querySelector('[data-jarvis-strip-show-all="shut"]')?.click()`);
            await briefNap(500);
            const pressed = await h.ev(`(() => {
                const strip = ${STRIP};
                const row = [...(strip?.querySelectorAll('[data-jarvis-brief-row="queue"]') ?? [])].find((r) => r.innerText.includes(${JSON.stringify(HERE)}));
                const at = row ?? (${shut.strip} === 1 ? strip?.querySelector('[data-jarvis-waiting-head]') : null);
                const b = at?.querySelector('[data-jarvis-queue-act="unblock-chunk"]');
                b?.click();
                return !!b;
            })()`);
            // the folded strip draws its first item alone, so the wait is on its count
            const left = await polishWaitFor(
                h,
                `Number(${STRIP}?.querySelector('[data-jarvis-waiting-head] .tabular-nums')?.textContent ?? 0) === ${shut.strip - 1}`,
                30000
            );
            await briefNap(500);
            const after = await read(h);
            await h.shot("cdp-shots/brief-away-3-clear.png");
            steps.push({
                step: "4. with this machine's settled its count drops, to all clear when it was the last, and the line stays",
                ok:
                    pressed &&
                    left &&
                    after.strip === shut.strip - 1 &&
                    after.chip === (after.strip === 0 ? "all clear" : `${after.strip} waiting`) &&
                    after.awayN === shut.awayN,
                detail: JSON.stringify({ pressed, left, ...after }),
            });

            // 5. a second click folds them again
            await h.ev(`${TOGGLE}?.click()`);
            const folded = await polishWaitFor(h, `${AWAY}?.querySelector('[data-jarvis-brief-row="queue"]') == null`, 8000);
            steps.push({ step: "5. a second click folds the rows", ok: folded, detail: JSON.stringify({ folded }) });
            return steps;
        },
        async teardown(h, ctx) {
            for (const id of [ctx?.here, ctx?.blocked, ctx?.done]) {
                if (id != null) await h.rpc("effortdelete", { effortoid: id }).catch(() => {});
            }
            for (const t of TITLES) await briefDeleteEfforts(h, t).catch(() => {});
        },
    };
    return [scenario];
}
