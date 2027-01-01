// agent-rail-meters: the folded agent rail's meters (railmeters.tsx). An idle claude agent with its rail folded, the Claude
// quota pinned to 5h 9% and weekly 98% in the saved readings; CPU and RAM are the machine's own (the capacity poll). In a
// window under 1200 CSS px the strip draws CPU and RAM, a rule, then 5h and 7d, each labelled with a number and no "%", the weekly one red; no context
// gauge is left in it; the app bar leaves the Claude quota to the strip. A short window drops CPU and RAM and keeps 5h and
// 7d. From 1200 the app bar has the CPU and RAM box and the strip keeps 5h and 7d alone. Opening the rail takes the meters
// away and gives the app bar its quota back. kit is scenarios.mjs's RT_KIT.

import { agentPage, focusAgent, restoreRoster, setRoster, tabFixtures } from "./agent-page-fixtures.mjs";

const NAME = "agent-rail-meters";
const AGENT_NAME = "rail meters";
const WAIT_MS = 10_000;
// under 1200 CSS px at any zoom from 1 up (widewindow.ts FIGURES_BAR_PX)
const TALL = { width: 1180, height: 950, deviceScaleFactor: 1, mobile: false };
// past it at the app's 1.1 zoom (1364 CSS px)
const WITH_BOX = { width: 1500, height: 950, deviceScaleFactor: 1, mobile: false };
// too short for all four under the strip's icons (312px of room, railmeters.tsx), tall enough for 5h and 7d
const SHORT = { width: 1180, height: 600, deviceScaleFactor: 1, mobile: false };

// the saved Claude reading, under the active account's own key (boot moves claude:default there, and drops the rest)
const pinQuota = (h) =>
    agentPage(
        h,
        `const { savedRateLimitsAtom, activeClaudeKeyAtom } = await mod("app/view/agents/ratelimitstore.ts");
        const now = Date.now(), sec = Math.floor(now / 1000);
        globalStore.set(savedRateLimitsAtom, {
            [globalStore.get(activeClaudeKeyAtom)]: {
                fivehourpct: 9, fivehourreset: sec + 3 * 3600, weekpct: 98, weekreset: sec + 2 * 24 * 3600, capturedAt: now,
            },
        });
        return true;`
    );

// the quota commands answered with nothing, so the account's real reading does not replace the pinned one; the client that
// was there is kept to put back
const QUOTA_MOCK_KEY = "__arcRailMetersQuotaMock";
const mockQuota = (h) =>
    agentPage(
        h,
        `const { RpcApi } = await mod("app/store/wshclientapi.ts");
        if (!RpcApi || typeof RpcApi.setMockRpcClient !== "function") throw new Error("no RpcApi.setMockRpcClient to answer the quota with");
        if (!window.${QUOTA_MOCK_KEY}) {
            const prev = RpcApi.mockClient ?? null;
            RpcApi.setMockRpcClient({
                mockWshRpcCall(client, command, data, opts) {
                    if (command === "getclaudequota" || command === "refreshclaudequota") return Promise.resolve({});
                    return prev ? prev.mockWshRpcCall(client, command, data, opts) : client.wshRpcCall(command, data, opts);
                },
                mockWshRpcStream(client, command, data, opts) {
                    return prev ? prev.mockWshRpcStream(client, command, data, opts) : client.wshRpcStream(command, data, opts);
                },
            });
            window.${QUOTA_MOCK_KEY} = { api: RpcApi, prev };
        }
        return true;`
    );
const unmockQuota = (h) =>
    h.ev(`(() => {
        const m = window.${QUOTA_MOCK_KEY};
        if (!m) return "absent";
        m.api.setMockRpcClient(m.prev);
        delete window.${QUOTA_MOCK_KEY};
        return "restored";
    })()`);

const RAIL = 'aside[aria-label="Agent details"]';

// what the strip draws: each meter's key, label, number, level and tip, the groups' display, and the expand control's text
const readStrip = `(() => {
    const rail = document.querySelector(${JSON.stringify(RAIL)});
    const box = rail?.querySelector("[data-rail-meters]");
    if (!box) return { meters: false };
    const group = (g) => box.querySelector('[data-rail-meter-group="' + g + '"]');
    const shown = (el) => el != null && getComputedStyle(el).display !== "none";
    const boxRect = box.getBoundingClientRect();
    const meters = [...box.querySelectorAll("[data-rail-meter]")].map((m) => {
        const r = m.getBoundingClientRect();
        return {
            key: m.getAttribute("data-rail-meter"),
            text: m.innerText.replace(/\\s+/g, " ").trim(),
            level: m.getAttribute("data-level"),
            tip: m.getAttribute("title"),
            visible: r.height > 0 && r.bottom <= boxRect.bottom + 0.5,
        };
    });
    const expand = rail.querySelector('button[aria-label="Agent details"], button[aria-label="Expand panel"]');
    return {
        meters,
        machineShown: shown(group("machine")),
        quotaShown: shown(group("quota")),
        expandText: expand?.innerText ?? null,
    };
})()`;

const barUsage = `(() => {
    const u = document.querySelector("[data-app-bar] [data-app-usage]");
    return u ? u.innerText.replace(/\\s+/g, " ").trim() : null;
})()`;

export default function (kit) {
    const { polishWaitFor } = kit;
    const { makeTab, closeTabs } = tabFixtures(kit);

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = {};
                try {
                    await h.cdp("Emulation.setDeviceMetricsOverride", TALL);
                    await h.goto("agent");
                    const { tabId, blockId } = await makeTab(h, ctx, { label: AGENT_NAME });
                    ctx.tabId = tabId;
                    ctx.prev = await agentPage(
                        h,
                        `const R = await mod("app/view/agents/railstore.ts");
                        const Q = await mod("app/view/agents/ratelimitstore.ts");
                        const prev = { visible: globalStore.get(R.railVisibleAtom), saved: globalStore.get(Q.savedRateLimitsAtom) };
                        globalStore.set(R.railVisibleAtom, false);
                        return prev;`
                    );
                    await setRoster(h, [
                        {
                            id: tabId,
                            name: AGENT_NAME,
                            project: "waveterm",
                            task: "read the meters",
                            state: "idle",
                            agent: "claude",
                            model: "opus",
                            idleSince: Date.now() - 30_000,
                            blockId,
                        },
                    ]);
                    await focusAgent(h, tabId);
                    await mockQuota(h);
                    await pinQuota(h);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok, detail });
                if (ctx.arrangeError != null) {
                    rec("arrange the fixture agent with its rail folded", false, ctx.arrangeError);
                    return steps;
                }
                try {
                    // 1. the four meters, two groups, labelled, no "%", the weekly one red; no context gauge on the expand control
                    await pinQuota(h);
                    await polishWaitFor(
                        h,
                        `(() => { const s = ${readStrip}; return !!s.meters && s.meters.some((m) => m.key === "7d") && s.meters.some((m) => m.key === "ram"); })()`,
                        WAIT_MS
                    );
                    const s1 = await h.ev(readStrip);
                    await h.shot("cdp-shots/agent-rail-meters-1-folded.png");
                    const by = Object.fromEntries((s1.meters || []).map((m) => [m.key, m]));
                    const keys = (s1.meters || []).map((m) => m.key);
                    const numbered = (m, label) => m != null && new RegExp(`^${label} \\d{1,3}$`).test(m.text);
                    rec(
                        "1. the folded rail draws CPU and RAM, then 5h and 7d, each a label and a number with no %; 7d at 98 is red with \"Weekly 98% · resets …\" on hover, 5h at 9 grey; the expand control draws no context percent",
                        s1.machineShown &&
                            s1.quotaShown &&
                            JSON.stringify(keys.filter((k) => k !== "cpu")) === JSON.stringify(["ram", "5h", "7d"]) &&
                            (by.cpu == null || numbered(by.cpu, "CPU")) &&
                            numbered(by.ram, "RAM") &&
                            by["5h"]?.text === "5h 9" &&
                            by["5h"]?.level === "ok" &&
                            by["7d"]?.text === "7d 98" &&
                            by["7d"]?.level === "hot" &&
                            /^Weekly 98% · resets /.test(by["7d"]?.tip ?? "") &&
                            /^RAM \d+% · [\d.]+ of [\d.]+ GB$/.test(by.ram?.tip ?? "") &&
                            !(s1.expandText ?? "").includes("%"),
                        JSON.stringify(s1)
                    );

                    // 2. the app bar leaves the Claude quota to the strip
                    const bar2 = await h.ev(barUsage);
                    rec("2. with the meters in the folded rail the app bar draws no Claude 5h figure", bar2 == null, JSON.stringify({ bar: bar2 }));

                    // 3. a short window drops CPU and RAM first and keeps 5h and 7d whole
                    await h.cdp("Emulation.setDeviceMetricsOverride", SHORT);
                    await polishWaitFor(h, `(${readStrip}).machineShown === false`, WAIT_MS);
                    const s3 = await h.ev(readStrip);
                    await h.shot("cdp-shots/agent-rail-meters-2-short.png");
                    const quota3 = (s3.meters || []).filter((m) => m.key === "5h" || m.key === "7d");
                    rec(
                        `3. at ${SHORT.height}px tall CPU and RAM are hidden and 5h and 7d still show whole`,
                        s3.machineShown === false && quota3.length === 2 && quota3.every((m) => m.visible),
                        JSON.stringify(s3)
                    );

                    // 4. with room for the bar's own box the strip leaves CPU and RAM to it
                    await h.cdp("Emulation.setDeviceMetricsOverride", WITH_BOX);
                    await agentPage(
                        h,
                        `const R = await mod("app/view/agents/railstore.ts");
                        globalStore.set(R.railVisibleAtom, false);
                        return true;`
                    );
                    await polishWaitFor(h, `!!document.querySelector("[data-app-bar] [data-app-machine]")`, WAIT_MS);
                    const sBox = await h.ev(readStrip);
                    const box = await h.ev(`document.querySelector("[data-app-bar] [data-app-machine]")?.innerText.replace(/\\s+/g, " ").trim() ?? null`);
                    await h.shot("cdp-shots/agent-rail-meters-3-box.png");
                    rec(
                        "4. from 1200 CSS px the app bar draws CPU and RAM and the folded rail only 5h and 7d",
                        /RAM \d+%/.test(box ?? "") && JSON.stringify((sBox.meters || []).map((m) => m.key)) === JSON.stringify(["5h", "7d"]),
                        JSON.stringify({ box, strip: sBox })
                    );
                    await h.cdp("Emulation.setDeviceMetricsOverride", TALL);

                    // 5. the open rail is unchanged: no meters, and the app bar has its quota back
                    await agentPage(
                        h,
                        `const R = await mod("app/view/agents/railstore.ts");
                        globalStore.set(R.railVisibleAtom, true);
                        return true;`
                    );
                    await pinQuota(h);
                    await polishWaitFor(h, `${barUsage} != null`, WAIT_MS);
                    const metersOpen = await h.ev(`!!document.querySelector(${JSON.stringify(RAIL)} + " [data-rail-meters]")`);
                    const barOpen = await h.ev(barUsage);
                    await h.shot("cdp-shots/agent-rail-meters-4-open.png");
                    rec(
                        "5. with the rail open there are no meters in it and the app bar shows the 5h figure again",
                        !metersOpen && /5h\s*9%/.test(barOpen ?? ""),
                        JSON.stringify({ meters: metersOpen, bar: barOpen })
                    );
                } catch (e) {
                    rec("the scenario ran to its end", false, String(e?.message ?? e));
                }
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
                if (ctx.prev !== undefined) {
                    await step("restore the rail and the saved readings", () =>
                        agentPage(
                            h,
                            `const R = await mod("app/view/agents/railstore.ts");
                            const Q = await mod("app/view/agents/ratelimitstore.ts");
                            globalStore.set(R.railVisibleAtom, ${JSON.stringify(ctx.prev?.visible ?? true)});
                            globalStore.set(Q.savedRateLimitsAtom, ${JSON.stringify(ctx.prev?.saved ?? {})});
                            return true;`
                        )
                    );
                }
                await step("put back the quota client", () => unmockQuota(h));
                await step("restore the roster", () => restoreRoster(h));
                await step("close the fixture tab", () => closeTabs(h, ctx));
                await step("clear the window size", () => h.cdp("Emulation.clearDeviceMetricsOverride"));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
