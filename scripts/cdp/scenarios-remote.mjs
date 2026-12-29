// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Remote mode's scenarios, ported from the kael fork: remote-switch (Settings > Remote and the app bar's warning chip,
// the only thing that shows of Remote on the bar) and remote-phone (the phone page, served by cmd/remotepreview, in a phone-sized headless browser), with its
// follow-ups on the same preview: remote-phone-new (the New agent sheet), remote-phone-stream (the chat that
// draws only what changed, pages older messages in by itself and answers asks) and remote-chat-steps (the chat drawn as
// the desk's Chat draws it: folded stretches of calls, commands, chips, dividers), remote-phone-files (the chat's
// Changes and Files tabs) and remote-phone-machines (another computer's agents on the page). scenarios.mjs passes the helpers it
// keeps to itself (lookEval, polishNap, polishWaitFor) as a kit.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openPage } from "./attach.mjs";
import { captureWhatsnewShot } from "./whatsnewshot.mjs";

let lookEval, polishNap, polishWaitFor;

// --- remote-switch: Settings > Remote and the app bar's remote warning ---------------------------------------------
// The footer's Remote pill is gone (docs/superpowers/specs/2026-12-16-compact-cockpit-2-design.md section 3): off, starting
// and on show nothing on the bar, and only the tunnel being down raises the warning chip, `[data-app-alert="remote"]`
// reading "Remote down", whose click lands on Settings > Remote. Another warning that outranks it (low free RAM comes
// first, compactalert.ts) would show its own kind instead: each read carries the kind on screen.
// Step 1 reads the dev store's real status (no remote setup). The rest are fixtures set into remoteStatusAtom
// through the app's own store module; nothing reaches wavesrv but step 7's switch click, which the real
// RemoteOnCommand refuses because the dev store has no setup, and step 9's bad team, which the real
// RemoteSetupCommand refuses before storing anything. Teardown reloads the real status.
const REMOTE_PANE = `document.querySelector('[data-settings-section="remote"]')`;
const REMOTE_ALERT = `document.querySelector('[data-app-alert="remote"]')`;
const REMOTE_HOST = "arc.example.com";
const REMOTE_TUNNEL_ERROR = "failed to dial edge: connection refused";
const REMOTE_TS_HOST = "pc.tail123.ts.net";
const REMOTE_SET_UP = {
    on: false,
    team: "acme",
    aud: "aud-tag",
    email: "me@example.com",
    hostname: REMOTE_HOST,
    port: 8765,
    tunnel: "off",
    subscriptions: 0,
};
// a full host name where Setup wants the bare team name, so the real RemoteSetupCommand refuses it and stores nothing
const REMOTE_BAD_TEAM = "acme.cloudflareaccess.com";
const REMOTE_FIELDS = `(() => {
    const pane = ${REMOTE_PANE};
    const input = (id) => pane?.querySelector(\`[data-setting-row="remote.\${id}"] input\`);
    return {
        ...Object.fromEntries(["hostname", "port", "team", "aud", "email"].map((id) => [id, input(id)?.value ?? null])),
        token: input("tunneltoken")?.getAttribute("placeholder") ?? null,
    };
})()`;
const REMOTE_FIXTURES = {
    up: { ...REMOTE_SET_UP, on: true, tunnel: "up", subscriptions: 1 },
    starting: { ...REMOTE_SET_UP, on: true, tunnel: "starting" },
    down: { ...REMOTE_SET_UP, on: true, tunnel: "down", tunnelerror: REMOTE_TUNNEL_ERROR, subscriptions: 1 },
    nocloudflared: { ...REMOTE_SET_UP, cloudflaredmissing: true },
    tailscale: { ...REMOTE_SET_UP, provider: "tailscale", hostname: REMOTE_TS_HOST, on: true, tunnel: "up", subscriptions: 1 },
    off: REMOTE_SET_UP,
};
const remoteSetStatus = (h, name) =>
    lookEval(h, `
        const { globalStore } = await mod("app/store/jotaiStore.ts");
        const { remoteStatusAtom } = await mod("app/view/agents/remotestore.ts");
        globalStore.set(remoteStatusAtom, ${JSON.stringify(REMOTE_FIXTURES[name])});
        return true;
    `);
const remoteReload = (h) =>
    lookEval(h, `
        await (await mod("app/view/agents/remotestore.ts")).loadRemoteStatus();
        return true;
    `);
const REMOTE_READ = `(() => {
    const pane = ${REMOTE_PANE};
    const sw = pane?.querySelector('[role="switch"]');
    const text = (el) => (el?.textContent || "").trim();
    return {
        pane: pane != null,
        // the warning chip's remote kind, its text, and whichever kind the bar shows (null: no chip at all)
        alert: ${REMOTE_ALERT} != null,
        alertText: (${REMOTE_ALERT}?.textContent || "").trim(),
        alertKind: document.querySelector('[data-app-alert]')?.getAttribute("data-app-alert") ?? null,
        switchOn: sw?.getAttribute("aria-checked") === "true",
        switchDisabled: sw?.disabled ?? null,
        note: text(pane?.querySelector('[data-testid="remote-switch-note"]')),
        error: text(pane?.querySelector('[data-testid="remote-error"]')),
        lines: Object.fromEntries([...(pane?.querySelectorAll('[data-remote-line]') ?? [])].map((l) => [l.getAttribute("data-remote-line"), text(l)])),
    };
})()`;

const remoteSwitchScenario = {
    name: "remote-switch",
    surface: "settings",
    async arrange() {
        return {};
    },
    async assert(h) {
        const steps = [];
        const rec = (step, ok, detail) => steps.push({ step, ok, detail });
        const shot = (n) => h.shot(`cdp-shots/remote-switch-${n}.png`);
        const settle = () => polishNap(300);
        // the warning chip folds shut on a spring, so a step that expects no remote chip waits for the fold to end
        const chipGone = () => polishWaitFor(h, `${REMOTE_ALERT} == null`, 3000);

        await h.cdp("Emulation.setDeviceMetricsOverride", { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false });
        await h.goto("settings");
        await remoteReload(h);
        await h.ev(`document.querySelector('[data-section="remote"]')?.click()`);
        await polishWaitFor(h, `${REMOTE_PANE}?.querySelector('[data-remote-line]') != null`, 5000);
        await settle();
        await shot("1-unset");
        const unset = await h.ev(REMOTE_READ);
        rec(
            "1. with no setup the switch is disabled, says to run wsh remote setup, and the bar shows no remote warning",
            unset.pane && unset.switchDisabled === true && !unset.switchOn && unset.note.includes("wsh remote setup") && !unset.alert && /^Setup incomplete/.test(unset.lines.setup ?? ""),
            JSON.stringify(unset)
        );

        await remoteSetStatus(h, "up");
        await polishWaitFor(h, `${REMOTE_PANE}?.querySelector('[data-remote-line="tunnel"]')?.textContent?.trim() === "Tunnel up"`, 3000);
        await settle();
        await chipGone();
        await shot("2-up");
        const up = await h.ev(REMOTE_READ);
        rec(
            "2. on with the tunnel up: the bar shows no remote warning, and the section shows on, the address and subscribed",
            !up.alert && up.switchOn && up.switchDisabled === false && up.lines.tunnel === "Tunnel up" && up.lines.address === `https://${REMOTE_HOST}` && up.lines.phone === "Phone subscribed",
            JSON.stringify(up)
        );

        // on, the tunnel not up yet: still Settings > Remote's to show, nothing on the bar
        await remoteSetStatus(h, "starting");
        await settle();
        await chipGone();
        await shot("2b-starting");
        const starting = await h.ev(REMOTE_READ);
        rec(
            "2b. on with the tunnel still starting: the section shows on, and the bar shows no remote warning",
            starting.pane && starting.switchOn && !starting.alert,
            JSON.stringify(starting)
        );

        // the tunnel down is the one state that raises the chip, on any surface: it reads Remote down and a click on it
        // lands on Settings > Remote (what the pill's click did)
        await h.goto("agent");
        await remoteSetStatus(h, "down");
        await polishWaitFor(h, `${REMOTE_ALERT} != null`, 5000);
        await settle();
        await shot("3-chip-down");
        const chip = await h.ev(`({ text: (${REMOTE_ALERT}?.textContent || "").trim(), kind: document.querySelector('[data-app-alert]')?.getAttribute("data-app-alert") ?? null, settings: ${REMOTE_PANE} != null })`);
        await h.ev(`${REMOTE_ALERT}?.click()`);
        const opened = await polishWaitFor(h, `${REMOTE_PANE} != null`, 5000);
        await settle();
        await shot("3-chip-opens");
        const selected = await h.ev(`document.querySelector('[data-section="remote"]')?.className.includes("bg-surface-selected") ?? false`);
        rec(
            "3. with the tunnel down the warning chip on the Agent surface reads Remote down, and a click on it opens Settings > Remote",
            chip.text === "Remote down" && !chip.settings && opened && selected,
            JSON.stringify({ chip, opened, selected })
        );

        await remoteSetStatus(h, "down");
        await settle();
        await shot("4-down");
        const down = await h.ev(REMOTE_READ);
        rec(
            "4. on with the tunnel down: the section shows the down line with its error, and the warning chip reads Remote down",
            down.lines.tunnel === `Tunnel down: ${REMOTE_TUNNEL_ERROR}` && down.switchOn && down.alert && down.alertText === "Remote down",
            JSON.stringify(down)
        );

        await remoteSetStatus(h, "nocloudflared");
        await chipGone();
        await settle();
        await shot("5-no-cloudflared");
        const nocf = await h.ev(REMOTE_READ);
        rec(
            "5. set up but cloudflared missing: the switch is disabled with the winget line, and the warning chip is gone",
            nocf.switchDisabled === true && nocf.note.includes("winget install --id Cloudflare.cloudflared") && !nocf.alert && nocf.lines.setup === "Setup complete",
            JSON.stringify(nocf)
        );

        await remoteSetStatus(h, "off");
        await chipGone();
        await settle();
        await shot("6-off");
        const off = await h.ev(REMOTE_READ);
        rec("6. set up and off: the bar shows no remote warning, and the switch is off", off.pane && !off.alert && !off.switchOn, JSON.stringify(off));
        await h.ev(`${REMOTE_PANE}?.querySelector('[role="switch"]')?.click()`);
        await polishWaitFor(h, `${REMOTE_PANE}?.querySelector('[data-testid="remote-error"]') != null`, 20000);
        await settle();
        await shot("7-refused");
        const refused = await h.ev(REMOTE_READ);
        rec(
            "7. set up and off: the switch's real RemoteOnCommand refuses, and the section shows the error inline",
            refused.error !== "" && !refused.switchOn && !refused.alert,
            JSON.stringify(refused)
        );

        // step 7's refusal published the dev store's real status, so the set-up fixture goes back in
        await remoteSetStatus(h, "off");
        await settle();
        await shot("8-fields");
        const fields = await h.ev(REMOTE_FIELDS);
        rec(
            "8. set up: the setup rows show the stored values, and the token row says one is stored without showing it",
            fields.hostname === REMOTE_HOST && fields.port === "8765" && fields.team === "acme" && fields.aud === "aud-tag" && fields.email === "me@example.com" && /^Stored/.test(fields.token ?? ""),
            JSON.stringify(fields)
        );

        await h.ev(`(() => {
            const input = ${REMOTE_PANE}?.querySelector('[data-setting-row="remote.team"] input');
            if (!input) return false;
            Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(REMOTE_BAD_TEAM)});
            input.dispatchEvent(new Event("input", { bubbles: true }));
            input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
            return true;
        })()`);
        await polishWaitFor(h, `/bare team name/.test(${REMOTE_PANE}?.querySelector('[data-testid="remote-error"]')?.textContent || "")`, 10000);
        await settle();
        await shot("9-bad-team");
        const bad = await h.ev(REMOTE_READ);
        // the field keeps the refused text for correcting, so what got stored is read from wavesrv
        const stored = await lookEval(h, `
            const { RpcApi } = await mod("app/store/wshclientapi.ts");
            const { TabRpcClient } = await mod("app/store/wshrpcutil.ts");
            return (await RpcApi.RemoteStatusCommand(TabRpcClient)).team ?? "";
        `);
        rec(
            "9. a bad team goes to the real RemoteSetupCommand, which refuses it inline and stores nothing",
            /bare team name/.test(bad.error) && stored === "",
            JSON.stringify({ error: bad.error, storedTeam: stored })
        );

        await remoteSetStatus(h, "tailscale");
        await settle();
        await shot("10-tailscale");
        const ts = await h.ev(`(() => {
            const pane = ${REMOTE_PANE};
            const row = (id) => pane?.querySelector(\`[data-setting-row="remote.\${id}"]\`);
            const picked = pane?.querySelector('[data-testid="remote-provider-tailscale"]');
            return {
                picked: picked?.className.includes("bg-surface-selected") ?? false,
                tshostname: row("tshostname")?.querySelector("input")?.value ?? null,
                tslogin: row("tslogin")?.querySelector("input")?.value ?? null,
                port: row("port")?.querySelector("input")?.value ?? null,
                token: row("tunneltoken") != null,
                team: row("team") != null,
                tunnel: pane?.querySelector('[data-remote-line="tunnel"]')?.textContent?.trim() ?? "",
            };
        })()`);
        rec(
            "10. through tailscale: Tailscale is picked, the tailnet address and login show, and the Cloudflare rows are gone",
            ts.picked && ts.tshostname === REMOTE_TS_HOST && ts.tslogin === "me@example.com" && ts.port === "8765" && !ts.token && !ts.team && ts.tunnel === "Tailscale serve up",
            JSON.stringify(ts)
        );
        return steps;
    },
    async teardown(h) {
        await remoteReload(h).catch(() => {});
        await h.goto("cockpit");
    },
};

// --- remote-phone: the phone page, served by cmd/remotepreview, in a phone-sized headless browser ---------------
// Needs no dev app: the preview serves the real page and handler with fixture data and an Access check that lets
// everything through, and prints a line for each answer, subscribe and off it gets. The browser is its own
// headless Edge or Chrome on its own CDP port; its shots join the run's. Restarts reuse the first port, since the
// page's origin, service worker and last-reached time all hang on it.
const PHONE_REPO = fileURLToPath(new URL("../..", import.meta.url));
// "REMOTEPREVIEW <url>" once listening, then "REMOTEPREVIEW <what> <json>" per answer, subscribe and off
const PHONE_LINE = /^REMOTEPREVIEW (\S+)(?: (.*))?$/;
const PHONE_ENDPOINT = "https://push.example.test/arc-remote-phone";
const PHONE_WAIT_MS = 15_000;
const PHONE_GONE_TEXT = "already answered or withdrawn";
// headless chrome has no push service: the grant and the subscription are stubbed before any page script runs, and
// the grant outlives a reload as a real one would
const PHONE_GRANT_KEY = "arc-remote-phone.granted";
const PHONE_STUB = `(() => {
    Object.defineProperty(Notification, "permission", {
        configurable: true,
        get: () => (localStorage.getItem(${JSON.stringify(PHONE_GRANT_KEY)}) ? "granted" : "default"),
    });
    Notification.requestPermission = async () => {
        localStorage.setItem(${JSON.stringify(PHONE_GRANT_KEY)}, "1");
        return "granted";
    };
    PushManager.prototype.subscribe = async () => ({
        endpoint: ${JSON.stringify(PHONE_ENDPOINT)},
        expirationTime: null,
        keys: { p256dh: "BFakeP256dhKeyForTheRemotePhoneScenario", auth: "fakeAuthSecret" },
    });
})()`;

function phoneBrowserPath() {
    if (process.env.CHROME) return process.env.CHROME;
    const found = [
        "C:/Program Files/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
        "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
    ].find((p) => existsSync(p));
    if (!found) throw new Error("no Chrome or Edge found; set CHROME=<path to chrome or msedge>");
    return found;
}

// resolves once the preview prints its url; every later record line lands in ctx.records
function phoneStartPreview(ctx, fixture) {
    const args = ["--fixture", fixture, ...(ctx.port ? ["--port", String(ctx.port)] : [])];
    const child = spawn(ctx.bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    ctx.preview = child;
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    return new Promise((resolveUrl, reject) => {
        const timer = setTimeout(() => reject(new Error(`remotepreview did not start in ${PHONE_WAIT_MS}ms: ${stderr}`)), PHONE_WAIT_MS);
        let buf = "";
        child.stdout.on("data", (d) => {
            buf += d;
            let nl;
            while ((nl = buf.indexOf("\n")) >= 0) {
                const line = buf.slice(0, nl).trim();
                buf = buf.slice(nl + 1);
                const m = line.match(PHONE_LINE);
                if (!m) continue;
                if (m[1].startsWith("http")) {
                    clearTimeout(timer);
                    ctx.url = m[1];
                    ctx.port = Number(new URL(m[1]).port);
                    resolveUrl(m[1]);
                } else {
                    ctx.records.push({ what: m[1], data: m[2] ? JSON.parse(m[2]) : null });
                }
            }
        });
        child.on("exit", (code) => {
            clearTimeout(timer);
            reject(new Error(`remotepreview exited (${code}) before it listened: ${stderr}`));
        });
    });
}

async function phoneStopPreview(ctx) {
    const child = ctx.preview;
    ctx.preview = null;
    if (!child || child.exitCode != null) return;
    const exited = new Promise((r) => child.once("exit", r));
    child.kill();
    await exited;
}

async function phoneLaunchBrowser(ctx, shots) {
    const profile = join(ctx.dir, "profile");
    ctx.browser = spawn(
        phoneBrowserPath(),
        [
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--no-first-run",
            "--no-default-browser-check",
            `--user-data-dir=${profile}`,
            "--remote-debugging-port=0",
            "about:blank",
        ],
        { stdio: "ignore" }
    );
    const portFile = join(profile, "DevToolsActivePort");
    let port = 0;
    for (const start = Date.now(); !port && Date.now() - start < PHONE_WAIT_MS; await polishNap(200)) {
        if (existsSync(portFile)) port = Number(readFileSync(portFile, "utf8").split("\n")[0]);
    }
    if (!port) throw new Error(`the headless browser wrote no DevToolsActivePort in ${PHONE_WAIT_MS}ms`);
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const target = targets.find((t) => t.type === "page");
    if (!target) throw new Error(`the headless browser on :${port} has no page target`);
    const page = await openPage(target, shots);
    await page.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await page.cdp("Page.addScriptToEvaluateOnNewDocument", { source: PHONE_STUB });
    return page;
}

// a navigation or reload, then the first draw of #app
async function phoneLoad(page, url) {
    await page.ev(`(() => { window.__phoneReloading = true; location.href = ${JSON.stringify(url)}; })()`).catch(() => {});
    await polishWaitFor(page, `!window.__phoneReloading && document.querySelector("#app")?.childElementCount > 0`, PHONE_WAIT_MS);
}

// One project group's agent row as the page draws it: a wrapper (.row) holding the head (the button that carries
// data-agent-row beside its ⋯, or a muted div) and, under it, the blocks a question or a permission prompt draws; the
// notice a press left is the wrapper's own child. Inside an expression where `text` is defined.
const PHONE_ROW_READ = `const rowOf = (r) => {
        const head = r.querySelector("[data-agent-row]");
        const q = r.querySelector("[data-row-question]");
        const p = r.querySelector("[data-row-permission]");
        const answer = q?.querySelector("[data-row-answer]");
        return {
            tab: head?.dataset.agentRow ?? "",
            head: head?.tagName ?? "",
            name: text(head?.querySelector(".row-name")),
            state: head?.querySelector(".state-chip")?.dataset.state ?? "",
            chip: text(head?.querySelector(".state-chip")),
            line: text(head?.querySelector(".agent-line")),
            question: q
                ? {
                      oref: q.dataset.rowQuestion,
                      header: text(q.querySelector(".qheader")),
                      text: text(q.querySelector(".qtext")),
                      options: [...q.querySelectorAll("[data-row-option]")].map((o) => ({
                          index: o.dataset.rowOption,
                          label: [...(o.querySelector(".option-label")?.childNodes ?? [])]
                              .filter((n) => n.nodeType === 3)
                              .map((n) => n.data)
                              .join("")
                              .trim(),
                          rec: o.querySelector(".rec-mark") != null,
                          disabled: o.disabled,
                      })),
                      answer: answer ? text(answer) : "",
                      card: q.classList.contains("card"),
                  }
                : null,
            permission: p
                ? {
                      tab: p.dataset.rowPermission,
                      prompt: text(p.querySelector(".row-prompt")),
                      approve: text(p.querySelector("[data-row-approve]")),
                      deny: text(p.querySelector("[data-row-deny]")),
                      disabled: [...p.querySelectorAll("button")].some((b) => b.disabled),
                  }
                : null,
            notice: text(r.querySelector("[data-row-notice]")),
            // the head sits first in its wrapper, no block is inside it, and no button holds another
            shape:
                !!head &&
                r.firstElementChild.contains(head) &&
                [...r.querySelectorAll("[data-row-question], [data-row-permission]")].every((b) => b.parentElement === r) &&
                r.querySelectorAll("button button").length === 0,
        };
    };`;

// the row of one agent by its tab, with the project group it is in; null when no row draws it
const phoneRowRead = (tab) => `(() => {
    const text = (el) => (el?.textContent || "").trim();
    ${PHONE_ROW_READ}
    const head = document.querySelector(${JSON.stringify(`[data-agent-row="${tab}"]`)});
    const r = head?.closest(".row");
    return r ? { ...rowOf(r), group: r.closest("section[data-phone-project]")?.dataset.phoneProject ?? "" } : null;
})()`;

const PHONE_READ = `(() => {
    const text = (el) => (el?.textContent || "").trim();
    ${PHONE_ROW_READ}
    const buttons = [...document.querySelectorAll("button")].map(text);
    return {
        projects: [...document.querySelectorAll("section[data-phone-project]")].map((s) => ({
            project: s.dataset.phoneProject,
            label: s.getAttribute("aria-label"),
            heading: text(s.querySelector("h2")),
            rows: [...s.querySelectorAll(".row")].map(rowOf),
        })),
        chip: text(document.querySelector(".chip")),
        history: text(document.querySelector("[data-open-history]")),
        title: text(document.querySelector(".head h1")),
        sub: text(document.querySelector(".head-sub")),
        sections: [...document.querySelectorAll("section h2")].map(text),
        cards: [...document.querySelectorAll(".card .meta-agent")].map(text),
        held: document.querySelectorAll(".shown").length,
        notice: text(document.querySelector(".notice")),
        blank: text(document.querySelector(".blank-title")),
        notifications: buttons.includes("Turn on notifications"),
        off: buttons.includes("Turn off remote mode"),
        answering: document.querySelector(".qblock") != null,
        sent: text(document.querySelector(".sent")),
        agents: [...document.querySelectorAll("[data-agent-row]")].map((r) => ({
            tab: r.dataset.agentRow,
            tag: r.tagName,
            unopenable: r.hasAttribute("data-unopenable"),
            dot: r.querySelector(".lead-dot")?.dataset.state ?? "",
            state: r.querySelector(".state-chip")?.dataset.state ?? "",
            chip: text(r.querySelector(".state-chip")),
            project: text(r.querySelector(".meta-project")),
            line: text(r.querySelector(".agent-line")),
            menu: r.parentElement.querySelector("[data-agent-menu-open]") != null,
        })),
        asleep: [...document.querySelectorAll("[data-asleep-fold]")].map((f) => [f.dataset.asleepFold, text(f), f.getAttribute("aria-expanded")]),
        runs: [...document.querySelectorAll("[data-run-row]")].map((r) => ({
            key: r.dataset.runRow,
            expanded: r.getAttribute("aria-expanded"),
            name: text(r.querySelector(".run-name")),
            counts: text(r.querySelector(".agent-line")),
            needs: text(r.querySelector("[data-run-needs]")),
            workers: [...r.closest(".run").querySelectorAll("[data-run-worker]")].map((w) => ({ tab: w.dataset.runWorker, text: text(w) })),
        })),
        computer: (() => {
            const s = document.querySelector('section[aria-label="Computer"]');
            return s
                ? {
                      heading: text(s.querySelector("h2")),
                      buttons: [...s.querySelectorAll("[data-pc]")].map((b) => [b.dataset.pc, text(b)]),
                      error: text(s.querySelector("[data-pc-error]")),
                      state: text(s.querySelector("[data-pc-locked]")),
                      lockDisabled: s.querySelector('[data-pc="lock"]')?.disabled ?? null,
                  }
                : null;
        })(),
        foot: text(document.querySelector(".foot-text")),
    };
})()`;

// the boards' copy, verbatim
const PHONE_OFF_FOOT = "This page goes offline and the computer may sleep again. Your agents keep running.";
// fx-exited is on no list, so the page has no name for it
const PHONE_EXITED_TEXT = "The agent exited or its tab was closed. Its conversation is in History, where you can continue it.";
const PHONE_EXITED_TAB = "fx-exited";
// what the preview's fixtures say (cmd/remotepreview): the agent that never wakes, the volume key it refuses, and the long
// transcript behind fx-lab-notes (testdata/lab-notes.jsonl: 260 lines, so the 200-line backlog starts at week 15)
const PHONE_REFUSED_TEXT = "Not done: its session did not come back within 60 s.";
const PHONE_MUTE_REFUSAL = "This computer has no mute key";
const PHONE_LAB_FILE = "cmd/remotepreview/testdata/lab-notes.jsonl";
const PHONE_LAB_BACKLOG = 200;
const PHONE_LAB_FIRST = "Start a notes file for the thesis lab meeting: agenda, who presents, open questions.";
const PHONE_LAB_BACKLOG_TOP = "Add week 15's meeting to notes/lab-meeting.md: we talked about the supervisor's request for a second dataset.";
const PHONE_LAB_LINE = "Rewrote the related-work paragraph and added the two missing citations.";

const PHONE_CHAT_READ = `(() => {
    const text = (el) => (el?.textContent || "").trim();
    const q = (s) => document.querySelector(s);
    const box = q("#chat-msg");
    const stop = q("[data-chat-stop]");
    const note = q("[data-chat-note]");
    return {
        name: text(q(".chat-name")),
        state: text(q("[data-chat-state]")),
        users: [...document.querySelectorAll("[data-chat-user]")].map(text),
        actions: [...document.querySelectorAll("[data-chat-action]")].map((a) => ({
            mark: a.dataset.mark,
            verb: text(a.querySelector(".act-verb")),
            spin: a.querySelector(".spin") != null,
            target: text(a.querySelector(".act-target")),
            tail: text(a.querySelector(".act-tail")),
            live: a.classList.contains("live"),
        })),
        // a stretch of calls folds into one row (the desk's summary and time); its step rows above are drawn only while it is open
        folds: [...document.querySelectorAll("[data-chat-fold]")].map((f) => ({
            summary: text(f.querySelector("[data-fold-sentence]")),
            counts: text(f.querySelector("[data-fold-counts]")),
            time: text(f.querySelector("[data-fold-time]")),
            open: f.dataset.chatFoldOpen === "true",
        })),
        replies: [...document.querySelectorAll("[data-chat-reply]")].map(text),
        md: [...document.querySelectorAll("[data-chat-reply]")].map((r) => {
            const prose = r.cloneNode(true);
            prose.querySelectorAll("pre").forEach((p) => p.remove());
            return {
                strong: [...r.querySelectorAll("strong")].map(text),
                em: [...r.querySelectorAll("em")].map(text),
                code: [...r.querySelectorAll(":not(pre) > code")].map((c) => ({ text: text(c), mono: /mono/i.test(getComputedStyle(c).fontFamily) })),
                items: [...r.querySelectorAll("ul > li")].map(text),
                links: [...r.querySelectorAll("a")].map((a) => ({ text: text(a), href: a.getAttribute("href"), target: a.target, rel: a.rel })),
                marks: [...r.querySelectorAll("mark")].map(text),
                prose: prose.textContent,
            };
        }),
        code: [...document.querySelectorAll("[data-chat-reply] pre.reply-code")].map((p) => ({
            text: p.textContent,
            mono: /mono/i.test(getComputedStyle(p).fontFamily),
        })),
        label: text(q('label[for="chat-msg"]')),
        placeholder: box?.placeholder ?? "",
        boxDisabled: box?.disabled ?? null,
        stop: stop && !stop.hidden ? text(stop) : "",
        note: note && !note.hidden ? text(note) : "",
        permission: q("[data-chat-permission]")
            ? { tool: text(q(".perm-tool")), ask: text(q(".perm-ask")), target: text(q(".perm-target")), note: text(q(".perm-note")) }
            : null,
        approve: q("[data-chat-approve]") != null,
        deny: q("[data-chat-deny]") != null,
        error: text(q(".send-error")),
        ended: q("[data-chat-ended]") != null,
        endedTitle: text(q("[data-chat-ended] .blank-title")),
        endedText: text(q("[data-chat-ended] .blank-text")),
    };
})()`;

// Send stays disabled until an input event says the box holds text
const phoneType = (text) =>
    `(() => { const b = document.querySelector("#chat-msg"); if (!b) return false; b.value = ${JSON.stringify(text)}; b.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`;
const phoneClick = (selector) => `(() => { const b = document.querySelector(${JSON.stringify(selector)}); b?.click(); return !!b; })()`;
const phoneOpenChat = (tab) => phoneClick(`[data-agent-row="${tab}"]`);
// opens a row's ⋯ menu and waits until it holds its items
const phoneOpenMenu = async (page, tab) => {
    await page.ev(phoneClick(`[data-agent-menu-open="${tab}"]`));
    await polishWaitFor(page, `document.querySelector("[data-agent-menu] [data-menu-item]") != null`, PHONE_WAIT_MS);
    await polishNap(400);
};
const PHONE_MENU_GONE = `document.querySelector("[data-agent-menu]") == null`;
// the stream's backlog has drawn once the transcript's first message shows
const PHONE_CHAT_DRAWN = `document.querySelector("[data-chat-user]") != null`;

const phoneClickButton = (label) =>
    `(() => { const b = [...document.querySelectorAll("button")].find((x) => (x.textContent || "").trim() === ${JSON.stringify(label)}); b?.click(); return !!b; })()`;
const phoneOpenCard = (source) =>
    `(() => { const c = [...document.querySelectorAll(".card")].find((x) => x.querySelector(".meta-agent")?.textContent === ${JSON.stringify(source)}); c?.click(); return !!c; })()`;
const phonePick = (qi, oi) => `document.querySelectorAll(".qblock")[${qi}]?.querySelectorAll(".option")[${oi}]?.click()`;
const PHONE_SEND_DISABLED = `document.querySelector(".btn-primary")?.disabled ?? null`;

// The page polls /api/waiting every 10 s and again whenever it turns visible: a visibilitychange makes one at once.
// Counts the answers through a wrapper on fetch (kept for the life of the document), so this resolves once a new
// answer is in, then waits a beat for the page to draw it.
const PHONE_COUNT_WAITING = `if (!window.__waitingAnswers) {
        window.__waitingAnswers = 0;
        const real = window.fetch;
        window.fetch = (...args) => {
            const p = real.apply(window, args);
            if (String(args[0]).includes("/api/waiting")) p.then(() => window.__waitingAnswers++, () => {});
            return p;
        };
    }
    window.__waitingWas = window.__waitingAnswers;`;

async function phoneRefresh(page) {
    await page.ev(`(() => {
        ${PHONE_COUNT_WAITING}
        document.dispatchEvent(new Event("visibilitychange"));
    })()`);
    await polishWaitFor(page, `window.__waitingAnswers > window.__waitingWas`, PHONE_WAIT_MS);
    await polishNap(300);
}

// the page's REFRESH_MS (phone.js): it polls /api/waiting this often
const PHONE_REFRESH_MS = 10_000;

// Waits for the page's own poll, the next /api/waiting answer that nothing here asked for, and then a beat for it to
// draw. False when none came within a poll and a half.
async function phonePoll(page) {
    await page.ev(`(() => { ${PHONE_COUNT_WAITING} })()`);
    const polled = await polishWaitFor(page, `window.__waitingAnswers > window.__waitingWas`, PHONE_REFRESH_MS * 1.5);
    await polishNap(300);
    return polled;
}

// the rows of the chat body once two reads 300 ms apart agree: the first paint of a thin backlog pages back by itself
async function phoneChatSettled(page) {
    let last = -1;
    for (let i = 0; i < 20; i++) {
        const n = await page.ev(`document.querySelector("[data-chat-body]")?.childElementCount ?? 0`);
        if (n > 0 && n === last) return n;
        last = n;
        await polishNap(300);
    }
    return last;
}

// Opens each folded stretch of the chat drawn now, one tap apiece (a tap redraws its item, so the next is found afresh),
// and resolves with how many it opened. The step rows of a folded stretch are not drawn, so a reader of them taps first.
async function phoneOpenFolds(page) {
    for (let opened = 0; opened < 20; opened++) {
        const tapped = await page.ev(`(() => {
            const f = document.querySelector('[data-chat-fold][data-chat-fold-open="false"]');
            f?.click();
            return f != null;
        })()`);
        if (!tapped) return opened;
    }
    return 20;
}

// the byte offset the preview gives the start of the backlog: lines joined by newlines, so the first `skipped` lines'
// lengths plus one each (cmd/remotepreview lineOffsets). By default the backlog is the last 200 lines of the file; a
// tab that holds its last lines back (fx-stream) passes how many lines its first connection leaves out.
function phoneLabCursor(held = 0) {
    const lines = readFileSync(join(PHONE_REPO, PHONE_LAB_FILE), "utf8")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
    const shown = lines.length - held;
    return lines.slice(0, Math.max(0, shown - PHONE_LAB_BACKLOG)).reduce((n, l) => n + Buffer.byteLength(l) + 1, 0);
}

// the context every phone scenario runs in: the preview built once into a temp dir, its record lines, its port
function phoneArrange() {
    const dir = mkdtempSync(join(tmpdir(), "verify-remote-phone-"));
    const bin = join(dir, `remotepreview${process.platform === "win32" ? ".exe" : ""}`);
    // a built binary, not go run: killing go run on Windows leaves its child serving
    execFileSync("go", ["build", "-o", bin, "./cmd/remotepreview"], { cwd: PHONE_REPO, stdio: "pipe" });
    return { dir, bin, records: [], port: 0 };
}

async function phoneTeardown(ctx) {
    ctx.page?.close();
    await phoneStopPreview(ctx).catch(() => {});
    if (ctx.browser && ctx.browser.exitCode == null) {
        const exited = new Promise((r) => ctx.browser.once("exit", r));
        ctx.browser.kill();
        await exited;
    }
    rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

const remotePhone = {
    name: "remote-phone",
    surface: "cockpit",
    async arrange() {
        return phoneArrange();
    },
    async assert(h, ctx) {
        const steps = [];
        const rec = (step, ok, detail) => steps.push({ step, ok, detail });
        const records = (what) => ctx.records.filter((r) => r.what === what);
        const recorded = async (what, n) => {
            for (const start = Date.now(); records(what).length < n && Date.now() - start < PHONE_WAIT_MS; ) await polishNap(200);
            return records(what).length >= n;
        };

        await phoneStartPreview(ctx, "main");
        const page = (ctx.page = await phoneLaunchBrowser(ctx, h.shots));
        const shot = (n) => page.shot(`cdp-shots/remote-phone-${n}.png`);
        const shotScrolled = async (n) => {
            await page.ev(`document.querySelector(".main")?.scrollTo(0, 1e6)`);
            await polishNap(200);
            await shot(n);
            await page.ev(`document.querySelector(".main")?.scrollTo(0, 0)`);
        };
        const read = () => page.ev(PHONE_READ);
        const list = await (await fetch(`${ctx.url}api/waiting`)).json();
        const [portQ, checksQ, withdrawnQ] = list.questions;

        // 1. Main
        await phoneLoad(page, ctx.url);
        await polishWaitFor(page, `document.querySelectorAll(".card").length === 3`, PHONE_WAIT_MS);
        // the service worker must hold the shell before step 6 can draw Unreachable offline
        const sw = await page.ev(`Promise.race([
            navigator.serviceWorker.ready.then(() => caches.match("/")).then((r) => !!r),
            new Promise((r) => setTimeout(() => r(false), ${PHONE_WAIT_MS})),
        ])`);
        await polishNap(300);
        // the project groups sit under the three questions, below a phone's fold
        const projectSel = (name) => `section[data-phone-project=${JSON.stringify(name)}]`;
        await page.ev(`document.querySelector(${JSON.stringify(projectSel(list.projects[0].project))})?.scrollIntoView({ block: "end" })`);
        await polishNap(200);
        await shot("1-main");
        await page.ev(`document.querySelector(".main")?.scrollTo(0, 0)`);
        await shotScrolled("1-main-held");
        const main = await read();
        // the groups as the server sent them (/api/waiting's projects), and the page's: same order, same agents, each
        // fixture agent once and in the group of its own project
        const wantGroups = list.projects.map((g) => [g.project, g.rows.map((r) => r.agent.tab)]);
        const drawnGroups = main.projects.map((g) => [g.project, g.rows.map((r) => r.tab)]);
        const headTabs = main.projects.flatMap((g) => g.rows.map((r) => r.tab));
        const eachOnce =
            list.agents.length === 8 &&
            headTabs.length === 6 &&
            new Set(headTabs).size === headTabs.length &&
            list.agents.filter((a) => a.state !== "asleep").every((a) => main.projects.find((g) => g.project === a.project)?.rows.filter((r) => r.tab === a.tab).length === 1);
        // the h1 counts the three questions, the two held runs, siem-deploy's permission (once: the Agents roster repeats
        // it) and the run worker that waits on one; the sub-line names those two as "2 need approval" (it adds up to
        // the h1: 3 questions + 2 need approval + 2 held runs = 7)
        // main's three questions are no listed agent's, so all stay in Questions; the groups come in the server's order
        // (the group whose first row leads: siem asks approval, waveterm works, then lab-report and arc_vault idle)
        rec(
            "1. Main: the h1 counting what needs you, Questions, the project groups in the server's order with each awake agent once in its own project, the two sleeping ones folded, Held runs, Runs, Computer, the counts line, the off footer and Turn on notifications",
            main.history === "History" &&
                main.title === "7 need you" &&
                main.sub === "3 questions to answer · 2 need approval · 2 runs held" &&
                JSON.stringify(main.sections) ===
                    JSON.stringify(["Questions", ...list.projects.map((g) => g.project), "Held runs", "Runs", "Computer"]) &&
                JSON.stringify(list.projects.map((g) => g.project)) === JSON.stringify(["siem", "waveterm", "lab-report", "arc_vault"]) &&
                JSON.stringify(main.projects.map((g) => [g.heading, g.label])) ===
                    JSON.stringify(list.projects.map((g) => [g.project, g.project])) &&
                JSON.stringify(drawnGroups) === JSON.stringify(wantGroups) &&
                eachOnce &&
                main.projects.every((g) => g.rows.every((r) => r.shape && r.question == null)) &&
                list.orphans.length === 3 &&
                JSON.stringify(main.cards) === JSON.stringify(list.questions.map((q) => q.source)) &&
                JSON.stringify(main.asleep) === JSON.stringify([["waveterm", "2 asleep", "false"]]) &&
                main.held === 2 &&
                main.off &&
                main.foot === PHONE_OFF_FOOT &&
                main.notifications &&
                sw === true,
            JSON.stringify({ ...main, sw })
        );

        // 1a. The agents, each in its project's group, the working ones by name and the idle ones longest wait first. The
        // fixture's idle rows have sat 25, 12 and 6 minutes; one more minute may have passed since the preview started.
        await page.ev(`document.querySelector(${JSON.stringify(projectSel("waveterm"))})?.scrollIntoView({ block: "end" })`);
        await polishNap(200);
        await shot("1a-agents");
        await page.ev(`document.querySelector(".main")?.scrollTo(0, 0)`);
        const idleFor = (m) => new RegExp(`^idle (${m}|${m + 1})m$`);
        const agentRows = main.agents.map((a) => [a.tab, a.tag, a.unopenable, a.menu, a.dot, a.state]);
        const agentOf = (tab) => main.agents.find((a) => a.tab === tab);
        rec(
            "1a. Agents: a state dot and chip each, lab-notes' line the first sentence of its last reply, the openable rows buttons with a ⋯ beside them and codex-scan a muted row with none",
            JSON.stringify(agentRows) ===
                JSON.stringify([
                    ["fx-siem-deploy", "BUTTON", false, true, "permission", "permission"],
                    ["fx-bench-runner", "BUTTON", false, true, "working", "working"],
                    ["fx-phone-chat", "BUTTON", false, true, "working", "working"],
                    ["fx-codex-scan", "DIV", true, false, "idle", "idle"],
                    ["fx-lab-notes", "BUTTON", false, true, "idle", "idle"],
                    ["fx-vault-sync", "BUTTON", false, true, "idle", "idle"],
                ]) &&
                agentOf("fx-siem-deploy").chip === "needs approval" &&
                agentOf("fx-bench-runner").chip === "working" &&
                agentOf("fx-bench-runner").line === "Running go test ./pkg/orchestrate" &&
                idleFor(25).test(agentOf("fx-lab-notes").chip) &&
                agentOf("fx-lab-notes").line === PHONE_LAB_LINE &&
                idleFor(12).test(agentOf("fx-codex-scan").chip) &&
                agentOf("fx-codex-scan").line === "" &&
                idleFor(6).test(agentOf("fx-vault-sync").chip),
            JSON.stringify(main.agents)
        );

        // 1b. Turn on notifications
        await page.ev(phoneClickButton("Turn on notifications"));
        const subscribed = await recorded("subscribe", 1);
        await polishWaitFor(page, `![...document.querySelectorAll("button")].some((b) => /^Turn(ing)? on notifications/.test(b.textContent.trim()))`, PHONE_WAIT_MS);
        await shot("1b-notifications-on");
        const afterSub = await read();
        rec(
            "1b. tapping Turn on notifications: the preview recorded the stub's subscription and the button is gone",
            subscribed && records("subscribe")[0].data.endpoint === PHONE_ENDPOINT && !afterSub.notifications && afterSub.notice === "",
            JSON.stringify({ subscribe: records("subscribe"), notice: afterSub.notice, button: afterSub.notifications })
        );

        // 1c. Open and leave: a tap opens the agent's chat, Back lists it as it was, and neither tells the computer anything
        const written = () => ctx.records.filter((r) => r.what !== "subscribe" && r.what !== "transcript").length;
        const written0 = written();
        await page.ev(phoneOpenChat("fx-lab-notes"));
        await polishWaitFor(page, PHONE_CHAT_DRAWN, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("1c-chat");
        const labChat = await page.ev(PHONE_CHAT_READ);
        const labHash = await page.ev(`location.hash`);
        await page.ev(phoneClick('[aria-label="Back to the list"]'));
        await polishWaitFor(page, `document.querySelector('[data-agent-row="fx-lab-notes"]') != null`, PHONE_WAIT_MS);
        await polishNap(300);
        const listedAgain = await read();
        rec(
            "1c. Open: tapping lab-notes opens its chat ready to type in, Back lists it as before, and nothing was asked of the computer",
            labHash === "#agent/fx-lab-notes" &&
                labChat.name === "lab-notes" &&
                labChat.state.startsWith("lab-report · idle") &&
                labChat.users.length > 0 &&
                labChat.boxDisabled === false &&
                listedAgain.agents.find((a) => a.tab === "fx-lab-notes")?.state === "idle" &&
                written() === written0,
            JSON.stringify({ labHash, labChat: { name: labChat.name, state: labChat.state, boxDisabled: labChat.boxDisabled }, written: written() - written0 })
        );

        // 1e. the sleeping agents: the fold opens to them; a refused wake says why in the menu, and a message wakes one
        const foldSel = '[data-asleep-fold="waveterm"]';
        await page.ev(phoneClick(foldSel));
        await polishWaitFor(page, `document.querySelector('[data-agent-row="fx-push-notes"]') != null`, PHONE_WAIT_MS);
        await page.ev(`document.querySelector('${foldSel}').scrollIntoView({ block: "start" })`);
        await polishNap(200);
        await shot("1e-asleep");
        const asleepRows = (await read()).agents.filter((a) => a.state === "asleep").map((a) => a.tab);
        await phoneOpenMenu(page, "fx-refused");
        const asleepItems = await page.ev(`[...document.querySelectorAll("[data-menu-item]")].map((b) => b.dataset.menuItem)`);
        await page.ev(phoneClick('[data-menu-item="wake"]'));
        await polishWaitFor(page, `document.querySelector("[data-menu-error]") != null`, PHONE_WAIT_MS);
        await shot("1e-wake-refused");
        const wakeError = await page.ev(`document.querySelector("[data-menu-error]")?.textContent.trim() ?? ""`);
        await page.ev(phoneClick(".scrim"));
        await polishWaitFor(page, PHONE_MENU_GONE, PHONE_WAIT_MS);
        await page.ev(phoneOpenChat("fx-push-notes"));
        await polishWaitFor(page, `document.querySelector("#chat-msg") != null`, PHONE_WAIT_MS);
        await polishNap(300);
        const asleepChat = await page.ev(PHONE_CHAT_READ);
        const inputs1e = records("input").length;
        await page.ev(phoneType("send them again"));
        await page.ev(phoneClick("[data-chat-send]"));
        await polishWaitFor(page, `document.querySelector("[data-chat-pending]") != null`, PHONE_WAIT_MS);
        const waking = await page.ev(`document.querySelector("[data-chat-pending]")?.textContent ?? ""`);
        await shot("1e-waking");
        const woke = await recorded("input", inputs1e + 1);
        await polishWaitFor(page, `document.querySelector("[data-chat-state]")?.dataset.state === "working"`, PHONE_WAIT_MS);
        const wokenChat = await page.ev(PHONE_CHAT_READ);
        rec(
            "1e. Asleep: the fold opens to the two sleeping agents, their menu offers Wake, a refused wake says why in it, and a message to push-notes says it wakes it, is delivered, and the agent works",
            same(asleepRows, ["fx-refused", "fx-push-notes"]) &&
                same(asleepItems, ["rename", "wake", "close"]) &&
                wakeError === PHONE_REFUSED_TEXT &&
                asleepChat.placeholder === "Message to wake it" &&
                waking.includes("Waking it, then sending") &&
                woke &&
                same(records("input")[inputs1e].data, { tab: "fx-push-notes", action: "send", text: "send them again" }) &&
                wokenChat.state.startsWith("waveterm · working"),
            JSON.stringify({ asleepRows, asleepItems, wakeError, placeholder: asleepChat.placeholder, waking, state: wokenChat.state })
        );
        await page.ev(phoneClick('[aria-label="Back to the list"]'));
        await polishWaitFor(page, `document.querySelector('[data-agent-menu-open="fx-bench-runner"]') != null`, PHONE_WAIT_MS);

        // 1f. the ⋯ menu: Rename, Sleep with work in the background, Close
        const managed = () => records("manage").map((r) => r.data);
        await phoneOpenMenu(page, "fx-vault-sync");
        await shot("1f-menu");
        const sheet1f = await page.ev(`(() => {
            const d = document.querySelector("[data-agent-menu]");
            const items = [...d.querySelectorAll("[data-menu-item]")];
            const r = d.getBoundingClientRect();
            return {
                items: items.map((b) => b.dataset.menuItem),
                tall: Math.min(...items.map((b) => b.getBoundingClientRect().height)),
                // the sheet is as tall as what it holds
                spare: r.bottom - items.at(-1).getBoundingClientRect().bottom,
                bottom: Math.round(innerHeight - r.bottom),
            };
        })()`);
        await page.ev(phoneClick('[data-menu-item="rename"]'));
        await page.ev(`(() => { const b = document.querySelector("[data-menu-name]"); b.value = "vault keeper"; b.dispatchEvent(new Event("input", { bubbles: true })); })()`);
        await page.ev(phoneClick("[data-menu-save]"));
        const renamed = await polishWaitFor(page, `${PHONE_MENU_GONE} && document.querySelector('[data-agent-row="fx-vault-sync"] .row-name')?.textContent === "vault keeper"`, PHONE_WAIT_MS);
        await phoneOpenMenu(page, "fx-bench-runner");
        await page.ev(phoneClick('[data-menu-item="sleep"]'));
        await polishWaitFor(page, `document.querySelector("[data-menu-sleep-now]") != null`, PHONE_WAIT_MS);
        await polishNap(200);
        await shot("1f-background");
        const background = await page.ev(`document.querySelector(".menu-list")?.textContent.trim() ?? ""`);
        const asked = managed().length;
        await page.ev(phoneClick("[data-menu-sleep-now]"));
        const slept = await polishWaitFor(page, `${PHONE_MENU_GONE} && document.querySelector('${foldSel}')?.textContent.trim() === "2 asleep"`, PHONE_WAIT_MS);
        await phoneOpenMenu(page, "fx-lab-notes");
        await page.ev(phoneClick('[data-menu-item="close"]'));
        await polishWaitFor(page, `document.querySelector("[data-menu-close-now]") != null`, PHONE_WAIT_MS);
        await page.ev(phoneClick("[data-menu-close-now]"));
        const closed1f = await polishWaitFor(page, `${PHONE_MENU_GONE} && document.querySelector('[data-agent-row="fx-lab-notes"]') == null`, PHONE_WAIT_MS);
        rec(
            "1f. The ⋯ menu: a sheet as tall as its items, 44px each; Rename shows on the row, Sleep names the background work before it ends it, and Close asks, then the row goes",
            same(sheet1f.items, ["rename", "sleep", "close"]) &&
                sheet1f.tall >= 44 &&
                sheet1f.spare < 60 &&
                sheet1f.bottom === 0 &&
                renamed &&
                background === "npm run dev" &&
                asked === 1 &&
                slept &&
                closed1f &&
                same(managed(), [
                    { tab: "fx-vault-sync", act: "rename", name: "vault keeper", force: false },
                    { tab: "fx-bench-runner", act: "sleep", name: "", force: true },
                    { tab: "fx-lab-notes", act: "close", name: "", force: false },
                ]),
            JSON.stringify({ sheet1f, renamed, background, slept, closed1f, managed: managed() })
        );

        // 1g. History: the past conversations by day, one read, then continued
        await page.ev(phoneClick("[data-open-history]"));
        await polishWaitFor(page, `document.querySelectorAll("[data-history-row]").length === 4`, PHONE_WAIT_MS);
        await polishNap(200);
        await shot("1g-history");
        const days = await page.ev(`[...document.querySelectorAll(".history h2")].map((x) => x.textContent.trim())`);
        await page.ev(phoneClick("[data-history-more]"));
        const more = await polishWaitFor(page, `document.querySelectorAll("[data-history-row]").length === 5`, PHONE_WAIT_MS);
        await page.ev(phoneClick('[data-history-row$="2"]'));
        await polishWaitFor(page, PHONE_CHAT_DRAWN, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("1g-reading");
        const past = await page.ev(PHONE_CHAT_READ);
        await page.ev(phoneType("go on"));
        await page.ev(phoneClick("[data-chat-send]"));
        const resumed = await recorded("resume", 1);
        const reopened = await polishWaitFor(page, `location.hash === "#agent/fx-resumed-2" && ${PHONE_CHAT_DRAWN}`, PHONE_WAIT_MS);
        rec(
            "1g. History: the conversations under their days, Load more adds the rest, a tap reads one, and a message continues it in a new agent whose chat opens",
            days[0] === "Today" &&
                more &&
                past.replies.length > 0 &&
                past.placeholder === "Message to continue it" &&
                resumed &&
                records("resume")[0].data.text === "go on" &&
                reopened,
            JSON.stringify({ days, more, past: { name: past.name, placeholder: past.placeholder }, resume: records("resume"), hash: await page.ev(`location.hash`) })
        );
        await phoneStopPreview(ctx);
        await phoneStartPreview(ctx, "main");
        await phoneLoad(page, ctx.url);
        await polishWaitFor(page, `document.querySelectorAll(".card").length === 3`, PHONE_WAIT_MS);

        // 1d. Runs: the run row's counts and needs-you chip; a tap opens its three worker lines, a refresh keeps them
        // open, a second tap closes them
        const [run] = list.runs;
        const wantWorkers = run.workers.map((w) => ({ tab: w.tab, text: [w.label, w.line].filter(Boolean).join(" · ") }));
        const runRowSel = `[data-run-row="${run.key}"]`;
        await page.ev(`document.querySelector('${runRowSel}')?.scrollIntoView({ block: "center" })`);
        await polishNap(200);
        await shot("1d-run-closed");
        const runClosed = (await read()).runs;
        await page.ev(phoneClick(runRowSel));
        await polishWaitFor(page, `document.querySelectorAll("[data-run-worker]").length === ${wantWorkers.length}`, PHONE_WAIT_MS);
        await page.ev(`document.querySelector(".run")?.scrollIntoView({ block: "center" })`);
        await polishNap(200);
        await shot("1d-run-open");
        const runOpen = (await read()).runs;
        await phoneRefresh(page);
        const runKept = (await read()).runs;
        await page.ev(phoneClick(runRowSel));
        await polishWaitFor(page, `document.querySelectorAll("[data-run-worker]").length === 0`, PHONE_WAIT_MS);
        const runShut = (await read()).runs;
        rec(
            "1d. Runs: the run row reads 2 working · 1 needs approval with its Needs you at the desk chip, a tap opens three worker lines (label · line), a refresh keeps them, a second tap closes them",
            run.key === "dag-fx1" &&
                wantWorkers.length === 3 &&
                runClosed.length === 1 &&
                runClosed[0].key === run.key &&
                runClosed[0].name === "Phone agent list" &&
                runClosed[0].counts === "2 working · 1 needs approval" &&
                runClosed[0].needs === "Needs you at the desk" &&
                runClosed[0].expanded === "false" &&
                runClosed[0].workers.length === 0 &&
                runOpen[0]?.expanded === "true" &&
                JSON.stringify(runOpen[0].workers) === JSON.stringify(wantWorkers) &&
                runKept[0]?.expanded === "true" &&
                JSON.stringify(runKept[0].workers) === JSON.stringify(wantWorkers) &&
                runShut[0]?.expanded === "false" &&
                runShut[0].workers.length === 0,
            JSON.stringify({ runClosed, runOpen, runKept, runShut })
        );

        // 2. Answer
        await page.ev(phoneOpenCard(portQ.source));
        await polishWaitFor(page, `document.querySelector(".qblock") != null`, PHONE_WAIT_MS);
        await page.ev(`(() => { const d = document.querySelector("details.fold"); if (d) d.open = true; })()`);
        await polishNap(300);
        await shot("2-answer");
        await shotScrolled("2-answer-end");
        const pq = portQ.questions[0];
        const answer = await page.ev(`(() => {
            const text = (el) => (el?.textContent || "").trim();
            const block = document.querySelector(".qblock");
            return {
                question: text(block?.querySelector("h1")),
                fold: block?.querySelector("details.fold")?.open ?? false,
                preview: block?.querySelector(".fold-text")?.textContent ?? "",
                nums: [...(block?.querySelectorAll(".option-num") ?? [])].map(text),
                rec: [...(block?.querySelectorAll(".option") ?? [])].findIndex((o) => o.querySelector(".rec-mark")),
                own: block?.querySelector("input[type=text]") != null,
                send: text(document.querySelector(".btn-primary")),
                sendDisabled: document.querySelector(".btn-primary")?.disabled ?? null,
            };
        })()`);
        const recIndex = pq.options.findIndex((o) => /\(Recommended\)$/.test(o.label));
        rec(
            "2. Answer: the full question, the fold open on the preview, numbered rows with the recommended mark, own answer, Send",
            answer.question === pq.question &&
                answer.fold &&
                answer.preview === pq.options[recIndex].preview &&
                JSON.stringify(answer.nums) === JSON.stringify(pq.options.map((_, i) => String(i + 1))) &&
                answer.rec === recIndex &&
                answer.own &&
                answer.send === "Send answer" &&
                answer.sendDisabled === true,
            JSON.stringify(answer)
        );

        // 3. Answered
        await page.ev(phonePick(0, recIndex));
        await page.ev(phoneClickButton("Send answer"));
        await polishWaitFor(page, `document.querySelector(".sent") != null`, PHONE_WAIT_MS);
        const answered = await recorded("answer", 1);
        await polishNap(300);
        await shot("3-answered");
        const sent = await read();
        const first = records("answer")[0]?.data;
        rec(
            "3. pick and send: Answered with what was sent, and the preview recorded the answer",
            sent.sent.startsWith("Answered") &&
                sent.sent.includes(`Sent to ${portQ.source}: 8765`) &&
                answered &&
                first.oref === portQ.oref &&
                first.askid === portQ.askid &&
                JSON.stringify(first.answers) === JSON.stringify([{ selectedindexes: [recIndex] }]),
            JSON.stringify({ sent: sent.sent, record: first })
        );

        // 4. a two-question ask: Send waits for both
        await page.ev(phoneClickButton("Back to what is waiting"));
        await polishWaitFor(page, `document.querySelectorAll(".card").length === 2`, PHONE_WAIT_MS);
        await page.ev(phoneOpenCard(checksQ.source));
        await polishWaitFor(page, `document.querySelectorAll(".qblock").length === 2`, PHONE_WAIT_MS);
        await page.ev(phonePick(0, 1));
        const halfDisabled = await page.ev(PHONE_SEND_DISABLED);
        await polishNap(200);
        await shot("4-half-answered");
        await page.ev(phonePick(1, 0));
        await page.ev(phonePick(1, 2));
        const fullDisabled = await page.ev(PHONE_SEND_DISABLED);
        const multiChecked = await page.ev(
            `[...document.querySelectorAll(".qblock")[1].querySelectorAll(".option")].map((o) => o.getAttribute("aria-checked"))`
        );
        await shotScrolled("4-both-answered");
        await page.ev(phoneClickButton("Send answer"));
        await polishWaitFor(page, `document.querySelector(".sent") != null`, PHONE_WAIT_MS);
        const second = (await recorded("answer", 2)) ? records("answer")[1].data : null;
        await polishNap(300);
        await shot("4-answered");
        rec(
            "4. a two-question ask: Send stays disabled with one answered, then sends both, the second multi-select",
            halfDisabled === true &&
                fullDisabled === false &&
                JSON.stringify(multiChecked) === JSON.stringify(["true", "false", "true"]) &&
                second?.oref === checksQ.oref &&
                JSON.stringify(second?.answers) === JSON.stringify([{ selectedindexes: [1] }, { selectedindexes: [0, 2] }]),
            JSON.stringify({ halfDisabled, fullDisabled, multiChecked, record: second })
        );

        // 4b. a question answered at the desk meanwhile
        await page.ev(phoneClickButton("Back to what is waiting"));
        await polishWaitFor(page, `document.querySelectorAll(".card").length === 1`, PHONE_WAIT_MS);
        await page.ev(phoneOpenCard(withdrawnQ.source));
        await polishWaitFor(page, `document.querySelector(".qblock") != null`, PHONE_WAIT_MS);
        await page.ev(phonePick(0, 0));
        await page.ev(phoneClickButton("Send answer"));
        await polishWaitFor(page, `document.querySelector(".notice") != null && !document.querySelector(".qblock")`, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("4b-gone");
        const gone = await read();
        rec(
            "4b. the withdrawn question: the page says it was already answered or withdrawn and is back on the list",
            gone.notice.includes(PHONE_GONE_TEXT) && !gone.answering && gone.cards.length === 1 && records("answer").length === 2,
            JSON.stringify({ notice: gone.notice, cards: gone.cards, answers: records("answer").length })
        );

        // 5. Empty
        await phoneStopPreview(ctx);
        await phoneStartPreview(ctx, "empty");
        await phoneLoad(page, ctx.url);
        await polishWaitFor(page, `document.querySelector(".blank-title") != null`, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("5-empty");
        const empty = await read();
        rec(
            "5. the empty fixture: Empty with the h1 Nothing waits on you, History in the header, the Computer section and the off button",
            empty.blank === "Nothing is waiting on you." &&
                empty.title === "Nothing waits on you" &&
                empty.history === "History" &&
                empty.sub === "Nothing waiting" &&
                empty.computer?.heading === "Computer" &&
                empty.computer.state === "Unlocked" &&
                JSON.stringify(empty.computer.buttons) ===
                    JSON.stringify([
                        ["lock", "Lock"],
                        ["down", "Volume down"],
                        ["mute", "Mute"],
                        ["up", "Volume up"],
                    ]) &&
                empty.off,
            JSON.stringify(empty)
        );

        // 6. Unreachable
        await phoneStopPreview(ctx);
        await phoneLoad(page, ctx.url);
        await polishWaitFor(page, `document.querySelector(".chip-off") != null`, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("6-unreachable");
        const down = await read();
        rec(
            "6. the preview stopped and the page reloaded: Unreachable with Last reached",
            down.chip === "Not reachable" && down.sub.startsWith("Last reached") && down.blank === "arcterm is not reachable.",
            JSON.stringify(down)
        );

        // 7. turn off from the phone
        await phoneStartPreview(ctx, "main");
        await phoneLoad(page, ctx.url);
        await polishWaitFor(page, `document.querySelector("[data-open-history]") != null && document.querySelectorAll(".card").length > 0`, PHONE_WAIT_MS);
        await page.ev(phoneClickButton("Turn off remote mode"));
        await polishNap(200);
        await shot("7-confirm-off");
        await page.ev(phoneClickButton("Turn off now"));
        const off = await recorded("off", 1);
        await polishWaitFor(page, `document.querySelector(".chip-off") != null`, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("7-off");
        const after = await read();
        rec(
            "7. Turn off remote mode, confirmed: the preview recorded Off and the page shows Unreachable",
            off && after.chip === "Not reachable" && after.blank === "arcterm is not reachable.",
            JSON.stringify({ ...after, offRecords: records("off").length })
        );

        // the chats: a fresh main fixture, each chat opened from its row in its project's group
        const inputs8 = records("input").length;
        const inputs = () => records("input").slice(inputs8).map((r) => r.data);
        const chatRead = () => page.ev(PHONE_CHAT_READ);
        const restartOn = async (fixture) => {
            await phoneStopPreview(ctx);
            await phoneStartPreview(ctx, fixture);
            await phoneLoad(page, ctx.url);
            await polishWaitFor(page, `document.querySelectorAll("[data-agent-row]").length > 0`, PHONE_WAIT_MS);
        };
        const openChat = async (tab) => {
            await page.ev(phoneOpenChat(tab));
            await polishWaitFor(page, PHONE_CHAT_DRAWN, PHONE_WAIT_MS);
            await polishNap(300);
        };

        // 8. Chat: vault-sync, idle
        await restartOn("main");
        await openChat("fx-vault-sync");
        await shot("8-chat");
        // the four calls of its turn are one folded row, with no step row drawn; a tap opens them
        const folded8 = await chatRead();
        const opened8 = await phoneOpenFolds(page);
        await polishNap(200);
        await shot("8-chat-steps");
        const chat = await chatRead();
        // the first reply's markdown (vault-sync.jsonl a3) draws as elements, with no mark left as text
        const md = chat.md[0] ?? {};
        const mdOk =
            JSON.stringify(md.strong) === JSON.stringify(["stale"]) &&
            JSON.stringify(md.em) === JSON.stringify(["why"]) &&
            md.code?.length === 4 &&
            md.code[0].text === "git mv" &&
            md.code.every((c) => c.mono) &&
            md.items?.length === 3 &&
            md.items[0] === "inbox/2026-08-12 tunnel notes.md" &&
            JSON.stringify(md.links) ===
                JSON.stringify([{ text: "git mv", href: "https://git-scm.com/docs/git-mv", target: "_blank", rel: "noopener noreferrer" }]) &&
            JSON.stringify(md.marks) === JSON.stringify(["Moving them with git mv keeps their history."]) &&
            !/\*\*|`|==|\[git mv\]/.test(md.prose ?? "*");
        await page.ev(phoneType("archive the drafts folder too"));
        await page.ev(phoneClick("[data-chat-send]"));
        const sentOk = await recorded("input", inputs8 + 1);
        const cleared = await polishWaitFor(page, `document.querySelector("#chat-msg")?.value === ""`, PHONE_WAIT_MS);
        await shot("8-chat-sent");
        rec(
            "8. Chat (vault-sync, idle): the user bubble, its two stretches of calls as folded rows (no step row drawn) that a tap opens to their step lines (Searched, Read, then the two commands with git push last), the marks of the four lines settled, settled, ok, ok (pi gives a read and a grep no outcome, and a finished chat has nothing running: no · left), the reply's markdown (bold, italic, inline code, list, link, highlight; no raw marks) and its mono code block, Message vault-sync; Send is recorded",
            chat.name === "vault-sync" &&
                chat.state.startsWith("arc_vault · idle") &&
                JSON.stringify(chat.users) === JSON.stringify(["archive the inbox notes marked stale and push"]) &&
                JSON.stringify(folded8.folds.map((f) => [f.summary, f.open])) ===
                    JSON.stringify([["Read 2026-09-02 cdp ports.md and searched", false], ["Ran 2 commands", false]]) &&
                folded8.actions.length === 0 &&
                opened8 === 2 &&
                JSON.stringify(chat.folds.map((f) => f.open)) === JSON.stringify([true, true]) &&
                // a command's line has no verb: the desk shows what it was for (or the command) as the row's text
                JSON.stringify(chat.actions.map((a) => a.verb)) === JSON.stringify(["Searched", "Read", "", ""]) &&
                chat.actions[3]?.target === "git push" &&
                // pi sets an outcome only on a command: its finished read and grep are settled (an empty mark), the commands ok
                JSON.stringify(chat.actions.map((a) => a.mark)) === JSON.stringify(["settled", "settled", "ok", "ok"]) &&
                // only a call still running turns its ring
                chat.actions.every((a) => !a.spin) &&
                chat.replies.length === 2 &&
                chat.replies[1] === "Moved the 3 stale notes to archive/ and pushed. Anything else?" &&
                chat.code.length === 1 &&
                chat.code[0].text.startsWith("git mv") &&
                chat.code[0].mono &&
                mdOk &&
                chat.label === "Message vault-sync" &&
                chat.placeholder === "Message" &&
                chat.boxDisabled === false &&
                chat.stop === "" &&
                chat.permission === null &&
                sentOk &&
                cleared &&
                JSON.stringify(inputs()[0]) === JSON.stringify({ tab: "fx-vault-sync", action: "send", text: "archive the drafts folder too" }),
            JSON.stringify({ chat, folded: folded8.folds, opened8, cleared, inputs: inputs() })
        );

        // 9. ChatWorking: phone-chat
        await page.ev(`(location.hash = "#agent/fx-phone-chat", true)`);
        await polishWaitFor(page, `document.querySelector(".chat-name")?.textContent === "phone-chat" && ${PHONE_CHAT_DRAWN}`, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("9-chat-working");
        const working = await chatRead();
        await page.ev(phoneClick("[data-chat-stop]"));
        const stopped = await recorded("input", inputs8 + 2);
        const live = working.actions.at(-1);
        rec(
            "9. ChatWorking (phone-chat): working, the finished stretch folded and the live one open with its Running fold row and the command's line with its elapsed, Add to this turn and Stop in the header; Stop is recorded",
            working.state.startsWith("waveterm · working") &&
                JSON.stringify(working.folds.map((f) => [f.summary, f.open])) ===
                    JSON.stringify([
                        ["Edited handler.go, ran a command, read handler.go and searched", false],
                        ["Running node scripts/cdp/verify.mjs remote-phone", true],
                    ]) &&
                working.actions.length === 3 &&
                live?.live === true &&
                JSON.stringify(working.actions.map((a) => a.spin)) === JSON.stringify([false, false, true]) &&
                live.mark === "pending" &&
                live.target === "node scripts/cdp/verify.mjs remote-phone" &&
                /^\d+[hms]/.test(live.tail) &&
                working.label === "Add to this turn" &&
                working.placeholder === "Add to this turn" &&
                working.stop === "Stop" &&
                working.code.length === 1 &&
                stopped &&
                JSON.stringify(inputs()[1]) === JSON.stringify({ tab: "fx-phone-chat", action: "stop", text: "" }),
            JSON.stringify({ working, inputs: inputs() })
        );

        // 10. ChatPermission: siem-deploy
        await page.ev(`(location.hash = "#agent/fx-siem-deploy", true)`);
        await polishWaitFor(page, `document.querySelector("[data-chat-permission]") != null`, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("10-chat-permission");
        // the stretch is folded when the agent waits on the card: open it, so its step rows are drawn to be read
        const folded10 = await chatRead();
        const opened10 = await phoneOpenFolds(page);
        const perm = await chatRead();
        await page.ev(phoneClick("[data-chat-approve]"));
        const approved = await recorded("input", inputs8 + 3);
        // the approved agent works on and its card goes, so the deny is of a fresh one
        const worksOn = await polishWaitFor(page, `document.querySelector("[data-chat-permission]") == null && document.querySelector("[data-chat-state]")?.dataset.state === "working"`, PHONE_WAIT_MS);
        await restartOn("main");
        await page.ev(`(location.hash = "#agent/fx-siem-deploy", true)`);
        await polishWaitFor(page, `document.querySelector("[data-chat-permission]") != null`, PHONE_WAIT_MS);
        const reason = "restart it after 18:00, the night shift is still ingesting";
        await page.ev(phoneType(reason));
        await page.ev(phoneClick("[data-chat-send]"));
        const denied = await recorded("input", inputs8 + 4);
        await polishNap(200);
        await shot("10-chat-denied");
        const restartCmd = "ssh deploy@siem-236 'sudo systemctl restart ingest'";
        rec(
            "10. ChatPermission (siem-deploy): the card with Bash, the whole command, Approve and Deny, the deny box, and no step line with that command in the stretch opened above it; Approve is recorded and the agent works on, and a typed deny of a fresh card is recorded",
            perm.permission?.tool === "Bash" &&
                perm.permission.ask === "Wants to run a command" &&
                perm.permission.target === restartCmd &&
                perm.permission.note === "The agent is paused until you choose." &&
                perm.approve &&
                perm.deny &&
                // the stretch's step rows are drawn, and none of them is the command the card holds
                folded10.actions.length === 0 &&
                opened10 >= 1 &&
                perm.actions.length > 0 &&
                !perm.actions.some((a) => a.target === restartCmd) &&
                perm.placeholder === "Deny and say what to do instead" &&
                perm.label === "Deny and tell siem-deploy why" &&
                approved &&
                worksOn &&
                denied &&
                JSON.stringify(inputs().slice(2)) ===
                    JSON.stringify([
                        { tab: "fx-siem-deploy", action: "approve", text: "" },
                        { tab: "fx-siem-deploy", action: "deny", text: reason },
                    ]),
            JSON.stringify({ perm, folded: folded10.folds, opened10, inputs: inputs() })
        );

        // 11. Needs input: docs-worker, alone in the input fixture
        await restartOn("input");
        await openChat("fx-docs-worker");
        await shot("11-needs-input");
        const needs = await chatRead();
        rec(
            "11. Needs input (docs-worker): the box takes a message, no Approve or Deny, no Stop",
            needs.name === "docs-worker" &&
                needs.note === "" &&
                needs.boxDisabled === false &&
                !needs.approve &&
                !needs.deny &&
                needs.stop === "" &&
                needs.replies.length === 1,
            JSON.stringify(needs)
        );

        // 12b. ChatEnded exited: a tab whose agent exited, opened by its address
        await page.ev(`(location.hash = "#agent/${PHONE_EXITED_TAB}", true)`);
        await polishWaitFor(page, `document.querySelector("[data-chat-ended]") != null`, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("12b-ended-exited");
        const exited = await chatRead();
        rec(
            "12b. ChatEnded: #agent/fx-exited says the agent is gone and where its conversation is",
            exited.ended && exited.endedTitle === "This agent is gone" && exited.endedText === PHONE_EXITED_TEXT,
            JSON.stringify(exited)
        );

        // 13. Older messages: lab-notes' backlog is its last 200 of 260 lines, so its first message lies a page back;
        // scrolling to the top asks for that page once, and the message that was on top stays in view under it
        await restartOn("main");
        const transcript0 = records("transcript").length;
        await page.ev(phoneClick('[data-agent-row="fx-lab-notes"]'));
        await polishWaitFor(page, PHONE_CHAT_DRAWN, PHONE_WAIT_MS);
        await phoneChatSettled(page);
        await shot("13-chat-latest");
        const latest = await page.ev(`(() => {
            const body = document.querySelector("[data-chat-body]");
            return {
                users: [...document.querySelectorAll("[data-chat-user]")].map((b) => b.textContent.trim()),
                earlier: document.querySelector("[data-chat-earlier]")?.dataset.chatEarlier ?? "",
                scrollTop: body.scrollTop,
            };
        })()`);
        await page.ev(`(document.querySelector("[data-chat-body]").scrollTop = 0, true)`);
        const paged = await recorded("transcript", transcript0 + 1);
        await polishWaitFor(
            page,
            `document.querySelector("[data-chat-user]")?.textContent.trim() === ${JSON.stringify(PHONE_LAB_FIRST)} && document.querySelector("[data-chat-earlier]") == null`,
            PHONE_WAIT_MS
        );
        await phoneChatSettled(page);
        // the bubble that headed the backlog must lie wholly inside the body's viewport now
        const older = await page.ev(`(() => {
            const body = document.querySelector("[data-chat-body]");
            const box = body.getBoundingClientRect();
            const prev = [...document.querySelectorAll("[data-chat-user]")].find((b) => b.textContent.trim() === ${JSON.stringify(PHONE_LAB_BACKLOG_TOP)});
            const at = prev?.getBoundingClientRect();
            return {
                users: [...document.querySelectorAll("[data-chat-user]")].map((b) => b.textContent.trim()),
                earlier: document.querySelector("[data-chat-earlier]")?.dataset.chatEarlier ?? "",
                scrollTop: body.scrollTop,
                prevInView: !!at && at.top >= box.top - 1 && at.bottom <= box.bottom + 1,
            };
        })()`);
        await shot("13-older-messages");
        const pages = records("transcript").slice(transcript0);
        rec(
            "13. Older messages (lab-notes): the chat opens on the week 15 message, scrolling to the top records one transcript request before the backlog's cursor, the first message of the thread shows above, and the message that was on top is still in view",
            latest.users[0] === PHONE_LAB_BACKLOG_TOP &&
                !latest.users.includes(PHONE_LAB_FIRST) &&
                latest.earlier === "" &&
                latest.scrollTop > 0 &&
                paged &&
                pages.length === 1 &&
                JSON.stringify(pages[0].data) === JSON.stringify({ tab: "fx-lab-notes", before: phoneLabCursor() }) &&
                older.users[0] === PHONE_LAB_FIRST &&
                older.users.includes(PHONE_LAB_BACKLOG_TOP) &&
                older.users.length > latest.users.length &&
                older.earlier === "" &&
                older.scrollTop > 0 &&
                older.prevInView,
            JSON.stringify({ latest: { ...latest, users: latest.users.length, top: latest.users[0] }, older: { ...older, users: older.users.length, top: older.users[0] }, pages })
        );

        // 14. Computer: Lock and volume up reach the PC (the preview records them); Mute is refused and the page says
        // why under the buttons, until a later press goes through
        await page.ev(phoneClick('[aria-label="Back to the list"]'));
        await polishWaitFor(page, `document.querySelector('section[aria-label="Computer"]') != null`, PHONE_WAIT_MS);
        const [lock0, volume0] = [records("pclock").length, records("pcvolume").length];
        const pcScroll = () => page.ev(`document.querySelector('section[aria-label="Computer"]')?.scrollIntoView({ block: "center" })`);
        await pcScroll();
        await polishNap(300);
        await shot("14-computer");
        const computer = (await read()).computer;
        await page.ev(phoneClick('[data-pc="lock"]'));
        const locked = await recorded("pclock", lock0 + 1);
        await polishWaitFor(page, `document.querySelector('[data-pc-locked="true"]') != null`, PHONE_WAIT_MS);
        await pcScroll();
        await polishNap(300);
        await shot("14-computer-locked");
        const lockedView = (await read()).computer;
        await page.ev(phoneClick('[data-pc="up"]'));
        const louder = await recorded("pcvolume", volume0 + 1);
        await page.ev(phoneClick('[data-pc="mute"]'));
        await polishWaitFor(page, `document.querySelector("[data-pc-error]") != null`, PHONE_WAIT_MS);
        await pcScroll();
        await polishNap(300);
        await shot("14-computer-refused");
        const muted = (await read()).computer;
        const volumeAfterMute = records("pcvolume").length;
        await page.ev(phoneClick('[data-pc="down"]'));
        const quieter = await recorded("pcvolume", volume0 + 2);
        await polishWaitFor(page, `document.querySelector("[data-pc-error]") == null`, PHONE_WAIT_MS);
        const pcCleared = (await read()).computer;
        rec(
            "14. Computer: Unlocked beside the heading, Lock records a pclock and the page then reads Locked with the Lock button disabled, Volume up records a pcvolume up, Mute records nothing and shows its refusal under the buttons, and a later Volume down records and clears it",
            computer?.heading === "Computer" &&
                JSON.stringify(computer.buttons) ===
                    JSON.stringify([
                        ["lock", "Lock"],
                        ["down", "Volume down"],
                        ["mute", "Mute"],
                        ["up", "Volume up"],
                    ]) &&
                computer.error === "" &&
                computer.state === "Unlocked" &&
                computer.lockDisabled === false &&
                locked &&
                lockedView?.state === "Locked" &&
                JSON.stringify(lockedView.buttons[0]) === JSON.stringify(["lock", "Locked"]) &&
                lockedView.lockDisabled === true &&
                JSON.stringify(records("pclock")[lock0].data) === JSON.stringify({}) &&
                louder &&
                JSON.stringify(records("pcvolume")[volume0].data) === JSON.stringify({ step: "up" }) &&
                muted?.error === PHONE_MUTE_REFUSAL &&
                volumeAfterMute === volume0 + 1 &&
                quieter &&
                JSON.stringify(records("pcvolume")[volume0 + 1].data) === JSON.stringify({ step: "down" }) &&
                pcCleared?.error === "",
            JSON.stringify({ computer, lockedView, muted, cleared: pcCleared, locks: records("pclock"), volumes: records("pcvolume") })
        );

        // The joined fixture: main plus three asking agents that own main's three questions, and one orphan question
        // no listed agent owns. Each step counts the preview's records relative to before its press, and a press in a
        // row must not open the agent's chat: the block is no part of its head's tap.
        const before = async () => ({
            answers: records("answer").length,
            inputs: records("input").length,
            hash: await page.ev(`location.hash`),
        });
        // the address is the one it was
        const stayed = async (b) => (await page.ev(`location.hash`)) === b.hash;
        const rowNow = (tab) => page.ev(phoneRowRead(tab));
        const aim = (tab) => page.ev(`document.querySelector('[data-agent-row="${tab}"]')?.scrollIntoView({ block: "center" })`);
        const needCount = (title) => Number(/^(\d+) need/.exec(title)?.[1] ?? NaN);
        const noRecLabel = (label) => label.replace(/\s*\(Recommended\)$/, "");

        // 15. the groups, and the port question in its agent's row
        await restartOn("joined");
        await polishWaitFor(page, `document.querySelector("[data-row-question]") != null`, PHONE_WAIT_MS);
        await polishNap(300);
        const joinedList = await (await fetch(`${ctx.url}api/waiting`)).json();
        const joined = await read();
        const portRow = await rowNow("fx-remote-port");
        const wantJoined = ["waveterm", "arc_vault", "siem", "lab-report"];
        const owners = [
            ["fx-remote-port", "waveterm", portQ],
            ["fx-remote-checks", "waveterm", checksQ],
            ["fx-remote-withdrawn", "arc_vault", withdrawnQ],
        ];
        await aim("fx-remote-port");
        await polishNap(200);
        await shot("15-joined");
        rec(
            "15. Joined: Questions holds only the run worker's, the groups come in the server's order, each asking agent's row carries its own question, and the port question sits under fx-remote-port's line with its three options as buttons and no card of its own",
            JSON.stringify(joined.sections) === JSON.stringify(["Questions", ...wantJoined, "Held runs", "Runs", "Computer"]) &&
                JSON.stringify(joinedList.projects.map((g) => g.project)) === JSON.stringify(wantJoined) &&
                JSON.stringify(joined.projects.map((g) => [g.project, g.rows.map((r) => r.tab)])) ===
                    JSON.stringify(joinedList.projects.map((g) => [g.project, g.rows.map((r) => r.agent.tab)])) &&
                joinedList.questions.length === 4 &&
                joinedList.orphans.length === 1 &&
                JSON.stringify(joined.cards) === JSON.stringify(["run worker"]) &&
                joined.projects.every((g) => g.rows.every((r) => r.shape)) &&
                (await Promise.all(owners.map(([tab]) => rowNow(tab)))).every(
                    (r, i) => r?.group === owners[i][1] && r.state === "asking" && r.question?.oref === owners[i][2].oref
                ) &&
                joined.projects[0]?.rows[0]?.tab === "fx-remote-port" &&
                joined.projects[0].rows[1]?.tab === "fx-remote-checks" &&
                portRow?.head === "BUTTON" &&
                portRow.question?.header === "Port" &&
                portRow.question.text === pq.question &&
                !portRow.question.card &&
                JSON.stringify(portRow.question.options.map((o) => [o.index, o.label, o.rec, o.disabled])) ===
                    JSON.stringify(pq.options.map((o, i) => [String(i), noRecLabel(o.label), /\(Recommended\)$/.test(o.label), false])) &&
                portRow.question.answer === "",
            JSON.stringify({ sections: joined.sections, cards: joined.cards, portRow, orphans: joinedList.orphans.length })
        );

        // 16. a tap on an option answers in the row: one answer recorded, the row works on without its question
        const b16 = await before();
        const title16 = joined.title;
        await page.ev(phoneClick('[data-row-question="block:fx-remote-port"] [data-row-option="0"]'));
        const answered16 = await recorded("answer", b16.answers + 1);
        await polishWaitFor(page, `document.querySelector('[data-row-question="block:fx-remote-port"]') == null`, PHONE_WAIT_MS);
        await polishNap(300);
        await aim("fx-remote-port");
        await shot("16-answered-in-row");
        const after16 = await read();
        const portAfter = await rowNow("fx-remote-port");
        const sent16 = records("answer")[b16.answers]?.data;
        rec(
            "16. Tapping the port question's first option: the preview records one answer for it, the address stays, the row loses its question and its asking chip, and the header counts one fewer",
            answered16 &&
                records("answer").length === b16.answers + 1 &&
                sent16?.oref === portQ.oref &&
                sent16.askid === portQ.askid &&
                JSON.stringify(sent16.answers) === JSON.stringify([{ selectedindexes: [0] }]) &&
                (await stayed(b16)) &&
                portAfter?.question === null &&
                portAfter.state === "working" &&
                portAfter.group === "waveterm" &&
                portAfter.notice === "" &&
                needCount(after16.title) === needCount(title16) - 1 &&
                JSON.stringify(after16.cards) === JSON.stringify(["run worker"]),
            JSON.stringify({ record: sent16, answers: records("answer").length - b16.answers, hash: await page.ev(`location.hash`), portAfter, title: [title16, after16.title] })
        );

        // 17. a question the row cannot answer in place shows Answer, which opens the answer view
        const checksRow = await rowNow("fx-remote-checks");
        await aim("fx-remote-checks");
        await polishNap(200);
        await shot("17-answer-button");
        const b17 = await before();
        await page.ev(phoneClick('[data-row-answer="block:fx-remote-checks"]'));
        await polishWaitFor(page, `document.querySelectorAll(".qblock").length === 2`, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("17-answer-view");
        const view17 = await page.ev(`({
            hash: location.hash,
            questions: [...document.querySelectorAll(".qblock h1")].map((x) => x.textContent.trim()),
            rowBlocks: document.querySelectorAll("[data-row-question]").length,
            send: (document.querySelector(".btn-primary")?.textContent || "").trim(),
        })`);
        rec(
            "17. The checks row (two questions) shows an Answer button and no option buttons; pressing it opens the answer view with both questions, sends nothing and leaves the address",
            checksRow?.group === "waveterm" &&
                checksRow.question?.oref === checksQ.oref &&
                checksRow.question?.header === checksQ.questions[0].header &&
                checksRow.question.text === checksQ.questions[0].question &&
                checksRow.question.answer === "Answer" &&
                checksRow.question.options.length === 0 &&
                same(view17.questions, checksQ.questions.map((q) => q.question)) &&
                view17.rowBlocks === 0 &&
                view17.send === "Send answer" &&
                (await stayed(b17)) &&
                records("answer").length === b17.answers,
            JSON.stringify({ checksRow, view17, answers: records("answer").length - b17.answers })
        );
        await page.ev(phoneClickButton("Waiting"));
        await polishWaitFor(page, `document.querySelector('[data-row-answer="block:fx-remote-checks"]') != null`, PHONE_WAIT_MS);
        await polishNap(300);

        // 18. a question withdrawn at the desk: the gone notice shows in that row, and a poll leaves it there
        await aim("fx-remote-withdrawn");
        await polishNap(200);
        const b18 = await before();
        await page.ev(phoneClick('[data-row-question="block:fx-remote-withdrawn"] [data-row-option="0"]'));
        await polishWaitFor(
            page,
            `document.querySelector('[data-agent-row="fx-remote-withdrawn"]')?.closest(".row")?.querySelector("[data-row-notice]") != null`,
            PHONE_WAIT_MS
        );
        await polishNap(300);
        await aim("fx-remote-withdrawn");
        await shot("18-gone-in-row");
        const goneRow = await rowNow("fx-remote-withdrawn");
        const noticed = async () => (await read()).projects.flatMap((g) => g.rows).filter((r) => r.notice).map((r) => [r.tab, r.notice]);
        const gone18 = await noticed();
        await phoneRefresh(page);
        const kept18 = await noticed();
        rec(
            "18. The withdrawn question's option: the row says it was already answered or withdrawn and no other row does, nothing is recorded and the address stays, and a refresh keeps the line",
            goneRow?.group === "arc_vault" &&
                goneRow.notice === PHONE_ASK_GONE_TEXT &&
                same(gone18, [["fx-remote-withdrawn", PHONE_ASK_GONE_TEXT]]) &&
                same(kept18, gone18) &&
                records("answer").length === b18.answers &&
                (await stayed(b18)),
            JSON.stringify({ goneRow, gone18, kept18, answers: records("answer").length - b18.answers })
        );

        // 19. an agent in the permission state: the prompt, Approve and Deny in its row; Approve reaches the agent
        const siemRow = await rowNow("fx-siem-deploy");
        const siemLine = joinedList.agents.find((a) => a.tab === "fx-siem-deploy")?.line;
        const buttons19 = await page.ev(`({ approve: document.querySelectorAll("[data-row-approve]").length, deny: document.querySelectorAll("[data-row-deny]").length })`);
        await aim("fx-siem-deploy");
        await polishNap(200);
        const b19 = await before();
        await page.ev(phoneClick("[data-row-approve]"));
        const approved19 = await recorded("input", b19.inputs + 1);
        await polishWaitFor(page, `document.querySelector("[data-row-approve]") == null`, PHONE_WAIT_MS);
        await polishNap(300);
        await aim("fx-siem-deploy");
        await shot("19-approve-in-row");
        const siemAfter = await rowNow("fx-siem-deploy");
        const input19 = records("input")[b19.inputs]?.data;
        rec(
            "19. fx-siem-deploy's row (needs approval) shows its prompt with Approve and Deny, the only Approve and Deny on the page; Approve records one input for fx-siem-deploy and leaves the address",
            siemRow?.group === "siem" &&
                siemRow.head === "BUTTON" &&
                siemRow.state === "permission" &&
                siemRow.permission?.prompt === siemLine &&
                siemRow.permission?.approve === "Approve" &&
                siemRow.permission?.deny === "Deny" &&
                siemRow.question === null &&
                siemRow.shape &&
                buttons19.approve === 1 &&
                buttons19.deny === 1 &&
                approved19 &&
                records("input").length === b19.inputs + 1 &&
                input19?.tab === "fx-siem-deploy" &&
                input19.action === "approve" &&
                (await stayed(b19)) &&
                siemAfter?.notice === "" &&
                siemAfter.permission === null &&
                siemAfter.state === "working",
            JSON.stringify({ siemRow, buttons19, input: input19, inputs: records("input").length - b19.inputs, siemAfter })
        );

        // 20. the question no agent owns stays in Questions, a card as before
        const list20 = await (await fetch(`${ctx.url}api/waiting`)).json();
        await page.ev(`document.querySelector(".main")?.scrollTo(0, 0)`);
        await polishNap(200);
        await shot("20-orphan");
        const read20 = await read();
        const orphanCard = await page.ev(`(() => {
            const c = document.querySelector(".card");
            return {
                count: document.querySelectorAll(".card").length,
                tag: c?.tagName ?? "",
                section: c?.closest("section")?.getAttribute("aria-label") ?? "",
                inRow: c?.closest(".row") != null,
                rowBlock: document.querySelector('[data-row-question="block:fx-run-worker-ask"]') != null,
            };
        })()`);
        rec(
            "20. The run worker's question, which no listed agent owns, is the one .card, in Questions, and no row draws it",
            list20.orphans.length === 1 &&
                list20.orphans[0].oref === "block:fx-run-worker-ask" &&
                list20.orphans[0].source === "run worker" &&
                list20.questions.length === 3 &&
                orphanCard.count === 1 &&
                orphanCard.tag === "BUTTON" &&
                orphanCard.section === "Questions" &&
                !orphanCard.inRow &&
                !orphanCard.rowBlock &&
                read20.sections[0] === "Questions" &&
                JSON.stringify(read20.cards) === JSON.stringify(["run worker"]),
            JSON.stringify({ orphans: list20.orphans.map((q) => q.oref), questions: list20.questions.length, orphanCard, sections: read20.sections })
        );

        // 21. the reader's place: scrolled part way down, the page's own poll redraws the list and the offset stays
        const SCROLL_TO = 400;
        await page.ev(`document.querySelector(".main")?.scrollTo(0, ${SCROLL_TO})`);
        await polishNap(300);
        const offset0 = await page.ev(`document.querySelector(".main")?.scrollTop ?? -1`);
        await page.ev(`window.__mainBefore = document.querySelector(".main")`);
        const polled = await phonePoll(page);
        const place = await page.ev(`({
            top: document.querySelector(".main")?.scrollTop ?? -1,
            redrawn: document.querySelector(".main") !== window.__mainBefore && window.__mainBefore?.isConnected === false,
        })`);
        await shot("21-scroll-kept");
        rec(
            "21. Scrolled to a set offset, one poll later (the page's own, nothing asked for) the list was redrawn and the offset is where it was, within 2 px",
            polled && offset0 >= SCROLL_TO - 2 && place.redrawn && Math.abs(place.top - offset0) <= 2,
            JSON.stringify({ offset0, after: place.top, redrawn: place.redrawn, polled })
        );
        return steps;
    },
    async teardown(_h, ctx) {
        await phoneTeardown(ctx);
    },
};

// --- remote-phone-new: the New agent sheet ----------------------------------------------------------------------
// The same preview and phone-sized headless browser as remote-phone, on the fixtures of cmd/remotepreview that feed the
// sheet. Every fixture lists the same 13 projects (read from /api/projects, never hard-coded) and 3 models. A create
// waits 600 ms, so Starting… can be seen, then records one `newagent` line {path, goal, model}: cuscofi-app fails with
// the no-window text, template makes fx-new-late but cannot open it in time, and any other project makes fx-new-<n>,
// ready to open. Reading /api/projects records nothing, so a re-read is counted by a
// wrapper on fetch. noprojects and projectsdown wait 600 ms before every read: each starts on Loading projects….
const PHONE_NEW_GOAL = "Add a dark mode toggle to the settings page";
const PHONE_NO_WINDOW = "arcterm has no window open on the PC. Open a window there, then press Start agent again.";
const PHONE_START_FAILED = "The agent did not start.";
const PHONE_OPEN_NOTE = "The agent started, but the phone could not open it yet: it is still starting";
const PHONE_QUOTA_LINE = "5-hour window 72% used, resets at 18:40. This agent starts anyway.";
const PHONE_NO_PROJECTS = "No projects yet. Run Claude Code in a folder at the desk once, and it shows here.";
const PHONE_PROJECTS_DOWN = "arcterm is not reachable.";
const PHONE_PROJECTS_LOADING = "Loading projects…";
// the four rows the sheet shows before Show N more, newest first
const PHONE_FOLDED = ["arcterm", "cuscofi-app", "template", "oki_backend_public"];

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// what the sheet draws, whatever state it is in; every field is empty or null when its part is not there
const PHONE_SHEET_READ = `(() => {
    const text = (el) => (el?.textContent || "").trim();
    const q = (s) => document.querySelector(s);
    const filter = q("[data-new-filter]");
    const goal = q("[data-new-goal]");
    const quota = q("[data-new-quota]");
    const start = q("[data-new-start]");
    const open = q("[data-new-open]");
    return {
        sheet: q("[data-new-sheet]") != null,
        inert: q("#app")?.inert ?? null,
        rows: [...document.querySelectorAll("[data-new-project]")].map((r) => ({
            name: r.dataset.newProject,
            checked: r.getAttribute("aria-checked") === "true",
            on: r.classList.contains("on"),
        })),
        more: text(q("[data-new-more]")),
        state: q("[data-new-state]")?.dataset.newState ?? "",
        stateText: text(q("[data-new-state]")),
        retry: text(q("[data-new-retry]")),
        filterShown: filter != null && !filter.hidden,
        models: [...document.querySelectorAll("[data-new-model]")].map((b) => ({
            id: b.dataset.newModel,
            label: text(b),
            checked: b.getAttribute("aria-checked") === "true",
        })),
        caption: text(q("[data-new-caption]")),
        quota: quota && !quota.hidden ? text(quota) : "",
        goal: goal?.value ?? null,
        goalDisabled: goal?.disabled ?? null,
        start: start ? { text: text(start), disabled: start.disabled } : null,
        open: open ? { text: text(open), disabled: open.disabled } : null,
        openNote: text(q("[data-new-open-note]")),
        failure: text(q("[data-new-failure]")),
    };
})()`;
// the sheet's rows have drawn once its list is ready; a closed or still-loading sheet has none
const PHONE_SHEET_READY = `document.querySelector(".sheet-root.open [data-new-project]") != null`;
// a value typed into a field the page reads on `input`
const phoneTypeInto = (selector, value) =>
    `(() => { const b = document.querySelector(${JSON.stringify(selector)}); if (!b) return false; b.value = ${JSON.stringify(value)}; b.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`;
// + New pressed and the sheet read in the same task: its Project section starts on Loading projects… and the read sees it
const PHONE_SHEET_OPEN_AND_READ = `(() => {
    const q = (s) => document.querySelector(s);
    q("[data-new-agent]")?.click();
    return {
        sheet: q("[data-new-sheet]") != null,
        state: q("[data-new-state]")?.dataset.newState ?? "",
        text: (q("[data-new-state]")?.textContent || "").trim(),
        startDisabled: q("[data-new-start]")?.disabled ?? null,
        goalDisabled: q("[data-new-goal]")?.disabled ?? null,
    };
})()`;

// The sheet's top, once two reads 150 ms apart agree: it slides up in about 280 ms.
async function phoneSheetSettled(page) {
    let last = null;
    for (let i = 0; i < 20; i++) {
        const top = await page.ev(`document.querySelector("[data-new-sheet]")?.getBoundingClientRect().top ?? null`);
        if (top != null && top === last) return top;
        last = top;
        await polishNap(150);
    }
    return last;
}

// what the list says of itself, without the ages that tick: the same before and after a sheet that changed nothing
const phoneListSignature = (r) =>
    JSON.stringify({
        title: r.title,
        sections: r.sections,
        cards: r.cards,
        agents: r.agents.map((a) => [a.tab, a.state, a.project]),
        runs: r.runs.map((x) => [x.key, x.name, x.counts]),
    });

const remotePhoneNew = {
    name: "remote-phone-new",
    surface: "cockpit",
    async arrange() {
        return phoneArrange();
    },
    async assert(h, ctx) {
        const steps = [];
        const rec = (step, ok, detail) => steps.push({ step, ok, detail });
        const records = (what) => ctx.records.filter((r) => r.what === what);
        const recorded = async (what, n) => {
            for (const start = Date.now(); records(what).length < n && Date.now() - start < PHONE_WAIT_MS; ) await polishNap(200);
            return records(what).length >= n;
        };

        await phoneStartPreview(ctx, "main");
        const page = (ctx.page = await phoneLaunchBrowser(ctx, h.shots));
        const shot = (n) => page.shot(`cdp-shots/remote-phone-new-${n}.png`);
        const read = () => page.ev(PHONE_READ);
        const sheet = () => page.ev(PHONE_SHEET_READ);
        const names = (s) => s.rows.map((r) => r.name);
        // every fixture lists the same projects, so the paths a create carries are read from the first preview's list
        const { projects } = await (await fetch(`${ctx.url}api/projects`)).json();
        const pathOf = (name) => projects.find((p) => p.name === name)?.path ?? "";
        const MAIN_READY = `document.querySelectorAll(".card").length === 3 && document.querySelector("[data-new-agent]") != null`;
        // another fixture on the same port, the page loaded on it and its list drawn
        const restartOn = async (fixture, ready = MAIN_READY) => {
            await phoneStopPreview(ctx);
            await phoneStartPreview(ctx, fixture);
            await phoneLoad(page, ctx.url);
            await polishWaitFor(page, ready, PHONE_WAIT_MS);
            await polishNap(300);
        };
        // + New, then the sheet once its rows are in and its slide is over
        const openSheet = async () => {
            await page.ev(phoneClick("[data-new-agent]"));
            await polishWaitFor(page, PHONE_SHEET_READY, PHONE_WAIT_MS);
            await phoneSheetSettled(page);
        };

        // 1. Main: New agent after the project groups and Runs, above Computer
        await phoneLoad(page, ctx.url);
        await polishWaitFor(page, MAIN_READY, PHONE_WAIT_MS);
        await polishNap(300);
        await page.ev(`document.querySelector("[data-new-agent]")?.scrollIntoView({ block: "center" })`);
        await polishNap(200);
        await shot("1-main");
        const plus = await page.ev(`(() => {
            const text = (el) => (el?.textContent || "").trim();
            const box = (el) => (el ? (({ left, right, top, bottom }) => ({ left, right, top, bottom }))(el.getBoundingClientRect()) : null);
            const follows = (a, b) => !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
            const btn = document.querySelector("[data-new-agent]");
            const runs = document.querySelector('section[aria-label="Runs"]');
            const pc = document.querySelector('section[aria-label="Computer"]');
            const groups = [...document.querySelectorAll("section[data-phone-project]")];
            return {
                count: document.querySelectorAll("[data-new-agent]").length,
                text: text(btn),
                wide: btn?.classList.contains("btn-new") ?? false,
                link: document.querySelector(".new-link") != null,
                heading: document.querySelector(".section-head") != null,
                afterGroups: groups.length > 0 && groups.every((g) => follows(g, btn)),
                afterRuns: follows(runs, btn),
                beforeComputer: follows(btn, pc),
                runs: box(runs),
                btn: box(btn),
                pc: box(pc),
            };
        })()`);
        rec(
            "1. Main: New agent sits under the project groups and Runs and above Computer, draws as the wide New agent button (no + New link, no Agents heading to hold one), and is the only New agent button on the page",
            plus.count === 1 &&
                plus.text === "New agent" &&
                plus.wide &&
                !plus.link &&
                !plus.heading &&
                plus.afterGroups &&
                plus.afterRuns &&
                plus.beforeComputer &&
                plus.btn != null &&
                plus.runs?.bottom <= plus.btn.top + 1 &&
                plus.btn.bottom <= plus.pc?.top + 1,
            JSON.stringify(plus)
        );

        // 2. The sheet after its slide
        await openSheet();
        await shot("2-sheet");
        const s2 = await sheet();
        await page.ev(phoneTypeInto("[data-new-goal]", PHONE_NEW_GOAL));
        const typed = await sheet();
        rec(
            "2. The sheet after its slide: four rows and Show 9 more, arcterm checked, Opus picked with arcterm's saved route is Opus., Start agent disabled until a goal is typed, the list behind it inert",
            s2.sheet &&
                same(names(s2), PHONE_FOLDED) &&
                s2.rows[0].checked &&
                s2.rows[0].on &&
                s2.rows.slice(1).every((r) => !r.checked && !r.on) &&
                s2.more === "Show 9 more" &&
                s2.filterShown &&
                same(
                    s2.models.map((m) => [m.id, m.label, m.checked]),
                    [
                        ["opus", "Opus", true],
                        ["sonnet", "Sonnet", false],
                        ["haiku", "Haiku", false],
                    ]
                ) &&
                s2.caption === "arcterm's saved route is Opus." &&
                s2.quota === "" &&
                s2.start?.text === "Start agent" &&
                s2.start.disabled === true &&
                s2.inert === true &&
                typed.goal === PHONE_NEW_GOAL &&
                typed.start?.disabled === false,
            JSON.stringify({ ...s2, typedStart: typed.start })
        );
        // The What's new picture: the sheet's head as step 2 shows it (New agent, the filter and the picked project).
        // A 2:1 slice of the 390 px phone is 195 px tall, and centred on the 796 px sheet it showed only Show 9 more and
        // Goal, so it is read from the sheet's top. CHANGELOG already ships it (1.14.0), so a rerun writes it to the run's
        // out dir, not this tree's public/whatsnew (whatsnewshot.mjs shotDir).
        let picture;
        try {
            picture = await captureWhatsnewShot(page, "phone-new-agent", { selector: "[data-new-sheet]", pad: 8, align: "top", root: PHONE_REPO });
        } catch (e) {
            picture = { error: String(e?.message ?? e) };
        }
        rec("2a. The What's new picture of the sheet is captured, under 120 KB", picture.file != null, JSON.stringify(picture));

        // 3. Show 9 more: all 13 rows
        await page.ev(phoneClick("[data-new-more]"));
        await polishWaitFor(page, `document.querySelectorAll("[data-new-project]").length === ${projects.length}`, PHONE_WAIT_MS);
        await polishNap(200);
        await shot("3-all-rows");
        const s3 = await sheet();
        rec(
            "3. Show 9 more pressed: all 13 rows in the list's order, no Show more button, the pick kept",
            projects.length === 13 && same(names(s3), projects.map((p) => p.name)) && s3.more === "" && s3.rows[0].checked && s3.rows.filter((r) => r.checked).length === 1,
            JSON.stringify({ rows: names(s3), more: s3.more })
        );

        // 4. quota, filter "arc"
        await restartOn("quota");
        await openSheet();
        await page.ev(phoneTypeInto("[data-new-filter]", "arc"));
        await polishNap(300);
        await shot("4-quota-filter");
        const s4 = await sheet();
        rec(
            "4. quota fixture, filter arc: arcterm and arcterm-vault only, arcterm still picked, the 5-hour window line",
            same(names(s4), ["arcterm", "arcterm-vault"]) && s4.rows[0].checked && s4.more === "" && s4.quota === PHONE_QUOTA_LINE,
            JSON.stringify({ rows: names(s4), more: s4.more, quota: s4.quota })
        );

        // 5. a create that fails: cuscofi-app, Sonnet by its saved route
        await restartOn("main");
        await openSheet();
        const created0 = records("newagent").length;
        await page.ev(phoneClick('[data-new-project="cuscofi-app"]'));
        await page.ev(phoneTypeInto("[data-new-goal]", PHONE_NEW_GOAL));
        const s5a = await sheet();
        // Starting… is set in the press itself, before the POST answers
        const pressed = await page.ev(`(() => {
            const b = document.querySelector("[data-new-start]");
            b?.click();
            return { text: (b?.textContent || "").trim(), disabled: b?.disabled ?? null };
        })()`);
        const failedShown = await polishWaitFor(page, `document.querySelector("[data-new-failure]") != null`, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("5-failed");
        const s5 = await sheet();
        const created5 = await recorded("newagent", created0 + 1);
        rec(
            "5. cuscofi-app with a goal: Start agent reads Starting… and is disabled right after the press; then The agent did not start. with the no-window text, the goal kept, Start agent enabled again, one newagent record with model sonnet",
            s5a.rows.find((r) => r.checked)?.name === "cuscofi-app" &&
                s5a.models.find((m) => m.checked)?.id === "sonnet" &&
                pressed.text === "Starting…" &&
                pressed.disabled === true &&
                failedShown &&
                s5.failure === `${PHONE_START_FAILED} ${PHONE_NO_WINDOW}` &&
                s5.goal === PHONE_NEW_GOAL &&
                s5.start?.text === "Start agent" &&
                s5.start.disabled === false &&
                s5.sheet &&
                created5 &&
                records("newagent").length === created0 + 1 &&
                JSON.stringify(records("newagent")[created0].data) === JSON.stringify({ path: pathOf("cuscofi-app"), goal: PHONE_NEW_GOAL, model: "sonnet" }),
            JSON.stringify({ pressed, failure: s5.failure, goal: s5.goal, start: s5.start, records: records("newagent").slice(created0) })
        );

        // 6. arcterm, Sonnet, Start: the chat of fx-new-1, and Back lists it
        await page.ev(phoneClick('[data-new-project="arcterm"]'));
        await page.ev(phoneClick('[data-new-model="sonnet"]'));
        const s6a = await sheet();
        await page.ev(phoneClick("[data-new-start]"));
        await polishWaitFor(page, `location.hash === "#agent/fx-new-1" && ${PHONE_CHAT_DRAWN}`, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("6-chat");
        const chat6 = await page.ev(PHONE_CHAT_READ);
        const hash6 = await page.ev(`location.hash`);
        const sheetGone6 = await polishWaitFor(page, `document.querySelector("[data-new-sheet]") == null`, PHONE_WAIT_MS);
        await page.ev(phoneClick('[aria-label="Back to the list"]'));
        await polishWaitFor(page, `document.querySelector('[data-agent-row="fx-new-1"]') != null`, PHONE_WAIT_MS);
        await polishNap(500);
        const list6 = await read();
        rec(
            "6. arcterm, Sonnet, Start: the sheet closes into the chat of fx-new-1, the newagent record's model is sonnet, and Back lists the agent",
            s6a.models.find((m) => m.checked)?.id === "sonnet" &&
                hash6 === "#agent/fx-new-1" &&
                chat6.name === "arcterm" &&
                sheetGone6 &&
                records("newagent").length === created0 + 2 &&
                JSON.stringify(records("newagent")[created0 + 1].data) === JSON.stringify({ path: pathOf("arcterm"), goal: PHONE_NEW_GOAL, model: "sonnet" }) &&
                list6.agents.some((a) => a.tab === "fx-new-1"),
            JSON.stringify({ hash6, chat: chat6.name, created: records("newagent").slice(created0 + 1), agents: list6.agents.map((a) => a.tab) })
        );

        // 7. template: the agent starts but cannot be opened in time, so the sheet offers Open this agent
        await polishWaitFor(page, `document.querySelector("[data-new-agent]") != null`, PHONE_WAIT_MS);
        await openSheet();
        await page.ev(phoneClick('[data-new-project="template"]'));
        await page.ev(phoneTypeInto("[data-new-goal]", PHONE_NEW_GOAL));
        const created7 = records("newagent").length;
        await page.ev(phoneClick("[data-new-start]"));
        await polishWaitFor(page, `document.querySelector("[data-new-open]") != null`, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("7-open-this-agent");
        const s7 = await sheet();
        const createdOnly = records("newagent").length === created7 + 1;
        // closed and opened again, the sheet comes back to that agent instead of offering a second start
        await page.ev(phoneClick("[data-new-close]"));
        await polishWaitFor(page, `document.querySelector("[data-new-sheet]") == null`, PHONE_WAIT_MS);
        await openSheet();
        const s7b = await sheet();
        await page.ev(phoneClick("[data-new-open]"));
        await polishWaitFor(page, `location.hash === "#agent/fx-new-late" && ${PHONE_CHAT_DRAWN}`, PHONE_WAIT_MS);
        const chat7 = await page.ev(PHONE_CHAT_READ);
        rec(
            "7. template: the foot says the agent started but could not be opened yet and offers Open this agent (no Start agent), one newagent record; closed and opened again it still offers Open this agent with template and the goal; pressing it opens its chat, with no second create",
            s7.openNote === PHONE_OPEN_NOTE &&
                s7.start === null &&
                s7.open?.text === "Open this agent" &&
                s7.open.disabled === false &&
                createdOnly &&
                s7b.openNote === PHONE_OPEN_NOTE &&
                s7b.start === null &&
                s7b.open?.text === "Open this agent" &&
                s7b.rows.find((r) => r.checked)?.name === "template" &&
                s7b.goal === PHONE_NEW_GOAL &&
                JSON.stringify(records("newagent")[created7].data) === JSON.stringify({ path: pathOf("template"), goal: PHONE_NEW_GOAL, model: "" }) &&
                chat7.name === "template" &&
                records("newagent").length === created7 + 1,
            JSON.stringify({ note: s7.openNote, start: s7.start, open: s7.open, reopened: { note: s7b.openNote, start: s7b.start, open: s7b.open, goal: s7b.goal }, created: records("newagent").slice(created7), chat: chat7.name })
        );
        // back to the list, which holds fx-new-late
        await page.ev(phoneClick('[aria-label="Back to the list"]'));
        await polishWaitFor(
            page,
            `document.querySelector('[data-agent-row="fx-new-late"]') != null && document.querySelector("[data-new-agent]") != null`,
            PHONE_WAIT_MS
        );
        await polishNap(500);

        // 8. Close pressed mid-slide. The transitions run at a tenth of their speed (Animation.setPlaybackRate), so
        // the press lands part-way however busy the machine is; without that domain it lands about 150 ms in.
        const before8 = await read();
        const created8 = records("newagent").length;
        const slowed = await page.cdp("Animation.enable").then(
            () => page.cdp("Animation.setPlaybackRate", { playbackRate: 0.1 }).then(() => true),
            () => false
        );
        const mid = await page.ev(`(async () => {
            document.querySelector("[data-new-agent]").click();
            await new Promise((r) => setTimeout(r, 150));
            const dialog = document.querySelector("[data-new-sheet]");
            // how far the sheet still is below where it rests
            const lift = dialog ? new DOMMatrix(getComputedStyle(dialog).transform).m42 : null;
            document.querySelector("[data-new-close]")?.click();
            return { open: dialog != null, lift };
        })()`);
        const gone8 = await polishWaitFor(page, `document.querySelector("[data-new-sheet]") == null`, PHONE_WAIT_MS);
        if (slowed) {
            await page.cdp("Animation.setPlaybackRate", { playbackRate: 1 }).catch(() => {});
            await page.cdp("Animation.disable").catch(() => {});
        }
        await polishNap(500);
        await shot("8-closed-mid-slide");
        const after8 = await read();
        const left8 = await page.ev(
            `({ roots: document.querySelectorAll(".sheet-root").length, scrims: document.querySelectorAll("[data-new-scrim]").length, inert: document.querySelector("#app")?.inert ?? null })`
        );
        rec(
            "8. Close pressed mid-slide: the sheet, its scrim and the inert on the list are gone, the list is as it was, and nothing was created",
            mid.open &&
                (!slowed || mid.lift > 1) &&
                gone8 &&
                left8.roots === 0 &&
                left8.scrims === 0 &&
                left8.inert === false &&
                phoneListSignature(before8) === phoneListSignature(after8) &&
                records("newagent").length === created8,
            JSON.stringify({ slowed, mid, left: left8, before: phoneListSignature(before8) === phoneListSignature(after8) })
        );

        // 9. prefers-reduced-motion: reduce: Close removes the sheet in the press itself, with no transitionend to wait for
        await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
        let reduced;
        let s9;
        let closed9;
        try {
            reduced = await page.ev(`matchMedia("(prefers-reduced-motion: reduce)").matches`);
            await openSheet();
            s9 = await sheet();
            closed9 = await page.ev(`(() => {
                document.querySelector("[data-new-close]")?.click();
                return {
                    gone: document.querySelector("[data-new-sheet]") == null,
                    roots: document.querySelectorAll(".sheet-root").length,
                    inert: document.querySelector("#app")?.inert ?? null,
                };
            })()`);
            await shot("9-reduced-motion-closed");
        } finally {
            await page.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
        }
        rec(
            "9. With prefers-reduced-motion: reduce emulated, Close removes [data-new-sheet] and its scrim in the press itself, and the list is live again",
            reduced === true && s9.sheet && closed9.gone && closed9.roots === 0 && closed9.inert === false,
            JSON.stringify({ reduced, open: s9?.sheet, closed: closed9 })
        );

        // 10. noprojects: Loading projects… first (the fixture waits 600 ms), then the empty text
        await restartOn("noprojects");
        const loading10 = await page.ev(PHONE_SHEET_OPEN_AND_READ);
        const empty10 = await polishWaitFor(page, `document.querySelector('[data-new-state="empty"]') != null`, PHONE_WAIT_MS);
        await phoneSheetSettled(page);
        await page.ev(phoneTypeInto("[data-new-goal]", PHONE_NEW_GOAL));
        await shot("10-noprojects");
        const s10 = await sheet();
        rec(
            "10. noprojects: Loading projects… first, then No projects yet…, Start agent disabled in both, and the Goal box usable",
            loading10.sheet &&
                loading10.state === "loading" &&
                loading10.text === PHONE_PROJECTS_LOADING &&
                loading10.startDisabled === true &&
                loading10.goalDisabled === false &&
                empty10 &&
                s10.state === "empty" &&
                s10.stateText === PHONE_NO_PROJECTS &&
                s10.rows.length === 0 &&
                !s10.filterShown &&
                s10.goalDisabled === false &&
                s10.goal === PHONE_NEW_GOAL &&
                s10.start?.disabled === true,
            JSON.stringify({ loading10, state: s10.stateText, goal: s10.goal, start: s10.start })
        );

        // 11. projectsdown: Loading projects…, then arcterm is not reachable. and Try again, which reads /api/projects again
        await restartOn("projectsdown");
        await page.ev(`(() => {
            window.__projectReads = 0;
            const real = window.fetch;
            window.fetch = (...args) => {
                if (String(args[0]).includes("/api/projects")) window.__projectReads++;
                return real.apply(window, args);
            };
        })()`);
        const loading11 = await page.ev(PHONE_SHEET_OPEN_AND_READ);
        const failed11 = await polishWaitFor(page, `document.querySelector('[data-new-state="failed"]') != null`, PHONE_WAIT_MS);
        await phoneSheetSettled(page);
        await page.ev(phoneTypeInto("[data-new-goal]", PHONE_NEW_GOAL));
        await shot("11-projectsdown");
        const s11 = await sheet();
        const reads11 = await page.ev(`window.__projectReads`);
        const again = await page.ev(`(() => {
            document.querySelector("[data-new-retry]")?.click();
            const s = document.querySelector("[data-new-state]");
            return { state: s?.dataset.newState ?? "", text: (s?.textContent || "").trim(), reads: window.__projectReads };
        })()`);
        const failedAgain = await polishWaitFor(page, `document.querySelector('[data-new-state="failed"]') != null`, PHONE_WAIT_MS);
        rec(
            "11. projectsdown: Loading projects…, then arcterm is not reachable. with Try again and Start agent disabled; Try again reads /api/projects a second time and shows Loading projects… again",
            loading11.state === "loading" &&
                loading11.text === PHONE_PROJECTS_LOADING &&
                loading11.startDisabled === true &&
                failed11 &&
                s11.stateText === PHONE_PROJECTS_DOWN &&
                s11.retry === "Try again" &&
                s11.start?.disabled === true &&
                s11.goalDisabled === false &&
                reads11 === 1 &&
                again.state === "loading" &&
                again.text === PHONE_PROJECTS_LOADING &&
                again.reads === 2 &&
                failedAgain,
            JSON.stringify({ loading11, state: s11.stateText, retry: s11.retry, start: s11.start, reads11, again, failedAgain })
        );

        // 12. empty: New agent under the blank text, above Computer
        await restartOn("empty", `document.querySelector(".blank-title") != null`);
        await shot("12-empty");
        const empty12 = await page.ev(`(() => {
            const q = (s) => document.querySelector(s);
            const btn = q("[data-new-agent]");
            const blank = q(".blank-text");
            const pc = q('section[aria-label="Computer"]');
            const follows = (a, b) => !!a && !!b && !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
            return {
                count: document.querySelectorAll("[data-new-agent]").length,
                text: (btn?.textContent || "").trim(),
                wide: btn?.classList.contains("btn-new") ?? false,
                link: q(".new-link") != null,
                afterBlank: follows(blank, btn),
                beforeComputer: follows(btn, pc),
                blankBottom: blank?.getBoundingClientRect().bottom ?? null,
                btnTop: btn?.getBoundingClientRect().top ?? null,
                btnBottom: btn?.getBoundingClientRect().bottom ?? null,
                computerTop: pc?.getBoundingClientRect().top ?? null,
            };
        })()`);
        rec(
            "12. empty: a New agent button under the blank text and above Computer, and no + New link",
            empty12.count === 1 &&
                empty12.text === "New agent" &&
                empty12.wide &&
                !empty12.link &&
                empty12.afterBlank &&
                empty12.beforeComputer &&
                empty12.blankBottom <= empty12.btnTop + 1 &&
                empty12.btnBottom <= empty12.computerTop + 1,
            JSON.stringify(empty12)
        );
        return steps;
    },
    async teardown(_h, ctx) {
        await phoneTeardown(ctx);
    },
};

// --- remote-phone-stream: the chat that draws only what changed, and the asks answered in it ------------------------
// Fixture `chat` of cmd/remotepreview: fx-stream, an idle claude agent, whose first connection's
// backlog (the last 200 of its first 248 lines) leaves out the last 12 lines of lab-notes.jsonl and then sends them
// one per 800 ms from that first connection: 9.6 s in all. They project to user, pending action, finished action
// (which replaces the pending row), reply, ... The chat's items are the desk's: a prompt is an item, and everything the
// agent does until the next prompt (its calls and its reply) is one item that grows, so of every four lines two add an
// item (the prompt and the first call) and six come in all. Steps 1 to 3 each wait for the next appended item rather than
// for a clock, and need five of the six (about 7 s in). fx-asking and
// fx-asking-gone are agents in state asking a Token burn question; the second's answer always reports gone.
// A delivered answer is consumed, so step 8 restarts the preview to have fx-asking's question again.
const PHONE_ASK_GONE_TEXT = "That question was already answered or withdrawn, so nothing was sent.";
const PHONE_ASK_BOX = "Or answer in your own words";
const PHONE_ASK_OPTIONS = ["Allow", "Allow this turn", "Allow this session", "Don't spawn"];
const PHONE_STREAM_HELD = 12;
const PHONE_STREAM_TAB = "fx-stream";
// the chat body's item nodes: a prompt, or an agent's calls and replies up to the next prompt (one node that is drawn
// again whole as it grows), never the card, the notice or the earlier line
const PHONE_CHAT_ITEMS = `document.querySelectorAll("[data-chat-body] > [data-chat-item]")`;
const PHONE_CHAT_BODY = `document.querySelector("[data-chat-body]")`;
// how far the body's end lies below the reader
const PHONE_CHAT_GAP = `(() => { const b = ${PHONE_CHAT_BODY}; return b.scrollHeight - b.scrollTop - b.clientHeight; })()`;

// Notes in the page that the ask card read Sent (PHONE_ASK_READ's sentSeen): the preview's agent works on within 300 ms of
// its answer, which takes the card away, sooner than a poll from here would look.
const PHONE_WATCH_SENT = `(() => {
    window.__askSent = "";
    window.__askWatch?.disconnect();
    window.__askWatch = new MutationObserver(() => {
        const sent = document.querySelector("[data-chat-ask-sent]");
        if (sent) window.__askSent = sent.textContent.trim();
    });
    window.__askWatch.observe(document.body, { childList: true, subtree: true });
})()`;
// the answered agent works on: its card is gone and the box takes a message again
const PHONE_ASK_DONE = `document.querySelector("[data-chat-ask]") == null && document.querySelector("[data-chat-state]")?.dataset.state === "working"`;

const PHONE_ASK_READ = `(() => {
    const text = (el) => (el?.textContent || "").trim();
    const q = (s) => document.querySelector(s);
    const card = q("[data-chat-ask]");
    const note = q("[data-chat-note]");
    const err = q(".send-error");
    return {
        card: card != null,
        header: text(card?.querySelector(".qheader")),
        options: [...(card?.querySelectorAll("[data-chat-ask-option]") ?? [])].map((o) => ({
            label: text(o.querySelector(".option-label")),
            disabled: o.disabled,
        })),
        sent: text(card?.querySelector("[data-chat-ask-sent]")),
        note: note && !note.hidden ? text(note) : "",
        box: q("#chat-msg")?.disabled ? "" : (q("#chat-msg")?.placeholder ?? ""),
        sentSeen: window.__askSent ?? "",
        notice: text(q("[data-chat-body] .notice")),
        error: err && !err.hidden ? text(err) : "",
        state: text(q("[data-chat-state]")),
    };
})()`;

// Cuts the page off from arcterm for what it sends: a fetch that fails the way one does with no network. The
// preview and its stream stay up (the stream's own reconnects are not what step 8 looks at), and `on: false` puts the
// real fetch back. page.setOfflineMode does not exist on this handle, and a CDP network override would race the
// stream's reconnects.
const phoneOffline = (page, on) =>
    page.ev(`(() => {
        if (${on}) {
            if (!window.__realFetch) window.__realFetch = window.fetch;
            window.fetch = () => Promise.reject(new TypeError("Failed to fetch"));
        } else if (window.__realFetch) {
            window.fetch = window.__realFetch;
            window.__realFetch = null;
        }
        return true;
    })()`);

const remotePhoneStream = {
    name: "remote-phone-stream",
    surface: "cockpit",
    async arrange() {
        return phoneArrange();
    },
    async assert(h, ctx) {
        const steps = [];
        const rec = (step, ok, detail) => steps.push({ step, ok, detail });
        const records = (what) => ctx.records.filter((r) => r.what === what);
        const recorded = async (what, n) => {
            for (const start = Date.now(); records(what).length < n && Date.now() - start < PHONE_WAIT_MS; ) await polishNap(200);
            return records(what).length >= n;
        };

        await phoneStartPreview(ctx, "chat");
        const page = (ctx.page = await phoneLaunchBrowser(ctx, h.shots));
        const shot = (n) => page.shot(`cdp-shots/remote-phone-stream-${n}.png`);
        const itemCount = () => page.ev(`${PHONE_CHAT_ITEMS}.length`);
        const LIST_READY = `document.querySelector('[data-agent-row="${PHONE_STREAM_TAB}"]') != null && document.querySelectorAll("[data-agent-row]").length === 4`;
        const askRead = () => page.ev(PHONE_ASK_READ);
        const backToList = async () => {
            await page.ev(phoneClick('[aria-label="Back to the list"]'));
            await polishWaitFor(page, `document.querySelector("[data-chat-body]") == null && ${LIST_READY}`, PHONE_WAIT_MS);
            await polishNap(300);
        };
        // an asking agent's chat, once its ask card has drawn
        const openAsking = async (tab) => {
            await page.ev(phoneOpenChat(tab));
            await polishWaitFor(page, `document.querySelector("[data-chat-ask]") != null`, PHONE_WAIT_MS);
            await polishNap(300);
        };
        // an appended item: the item count one past n, within the held lines' reach
        const itemsPast = (n) => polishWaitFor(page, `${PHONE_CHAT_ITEMS}.length >= ${n}`, PHONE_WAIT_MS);

        await phoneLoad(page, ctx.url);
        await polishWaitFor(page, LIST_READY, PHONE_WAIT_MS);
        await polishNap(300);

        // 1. open fx-stream, scroll to the middle, tag every item node but the last, and let three items append
        await page.ev(phoneClick(`[data-agent-row="${PHONE_STREAM_TAB}"]`));
        await polishWaitFor(page, PHONE_CHAT_DRAWN, PHONE_WAIT_MS);
        // the last node is the one an append may replace (a pending action that finishes), so it is not tagged
        const tag = await page.ev(`(() => {
            const body = ${PHONE_CHAT_BODY};
            const items = [...${PHONE_CHAT_ITEMS}];
            body.scrollTop = Math.max(0, (body.scrollHeight - body.clientHeight) / 2);
            window.__tagged = items.slice(0, -1);
            return { items: items.length, tagged: window.__tagged.length, top: body.scrollTop, height: body.scrollHeight, view: body.clientHeight };
        })()`);
        const appended = await itemsPast(tag.items + 3);
        await shot("1-middle");
        const kept = await page.ev(`(() => {
            const body = ${PHONE_CHAT_BODY};
            return {
                connected: window.__tagged.filter((n) => n.isConnected).length,
                items: ${PHONE_CHAT_ITEMS}.length,
                top: body.scrollTop,
            };
        })()`);
        rec(
            "1. fx-stream scrolled to the middle with its item nodes tagged: after three appended items every tagged node is still in the page and the scroll position moved by at most 1 px",
            // the backlog's 200 lines are 50 prompts and 50 agent turns, 100 items
            tag.items >= 100 &&
                tag.tagged === tag.items - 1 &&
                tag.top > tag.view &&
                tag.top < tag.height - 2 * tag.view &&
                appended &&
                kept.items >= tag.items + 3 &&
                kept.connected === tag.tagged &&
                Math.abs(kept.top - tag.top) <= 1,
            JSON.stringify({ tag, kept })
        );

        // 2. at the end, an append keeps the end in view
        const end2 = await page.ev(`(() => {
            const body = ${PHONE_CHAT_BODY};
            body.scrollTop = body.scrollHeight;
            return { items: ${PHONE_CHAT_ITEMS}.length, gap: ${PHONE_CHAT_GAP} };
        })()`);
        const appended2 = await itemsPast(end2.items + 1);
        await polishNap(150);
        const gap2 = await page.ev(PHONE_CHAT_GAP);
        await shot("2-end-followed");
        rec(
            "2. at the end, an appended item keeps the end in view",
            end2.gap < 2 && appended2 && gap2 < 2,
            JSON.stringify({ before: end2, afterGap: gap2 })
        );

        // 3. a finger down at the end: an append leaves scrollTop alone; the finger lifting catches up with it
        const down3 = await page.ev(`(() => {
            const body = ${PHONE_CHAT_BODY};
            body.scrollTop = body.scrollHeight;
            body.dispatchEvent(new Event("touchstart", { bubbles: true }));
            return { items: ${PHONE_CHAT_ITEMS}.length, top: body.scrollTop, gap: ${PHONE_CHAT_GAP} };
        })()`);
        const appended3 = await itemsPast(down3.items + 1);
        const held3 = await page.ev(`({ top: ${PHONE_CHAT_BODY}.scrollTop, gap: ${PHONE_CHAT_GAP} })`);
        await shot("3-finger-down");
        const up3 = await page.ev(`(() => {
            ${PHONE_CHAT_BODY}.dispatchEvent(new Event("touchend", { bubbles: true }));
            return { top: ${PHONE_CHAT_BODY}.scrollTop, gap: ${PHONE_CHAT_GAP} };
        })()`);
        rec(
            "3. a touchstart at the end and an appended item: scrollTop is unchanged and the end lies below; the touchend brings the end back into view",
            down3.gap < 2 && appended3 && Math.abs(held3.top - down3.top) <= 1 && held3.gap > 4 && up3.gap < 2,
            JSON.stringify({ down3, held3, up3 })
        );

        // 4. half a screen from the top: one older page, and the item on top stays where it was
        const transcripts0 = records("transcript").length;
        const top4 = await page.ev(`(() => {
            const body = ${PHONE_CHAT_BODY};
            body.scrollTop = body.clientHeight / 2;
            const edge = body.getBoundingClientRect().top;
            const node = [...${PHONE_CHAT_ITEMS}].find((n) => n.getBoundingClientRect().bottom > edge);
            window.__topItem = node;
            return { top: node.getBoundingClientRect().top - edge, scrollTop: body.scrollTop, items: ${PHONE_CHAT_ITEMS}.length };
        })()`);
        const paged = await recorded("transcript", transcripts0 + 1);
        await polishWaitFor(
            page,
            `document.querySelector("[data-chat-user]")?.textContent.trim() === ${JSON.stringify(PHONE_LAB_FIRST)} && document.querySelector("[data-chat-earlier]") == null`,
            PHONE_WAIT_MS
        );
        await polishNap(600);
        await shot("4-older-page");
        const top4After = await page.ev(`(() => {
            const body = ${PHONE_CHAT_BODY};
            const edge = body.getBoundingClientRect();
            const r = window.__topItem.getBoundingClientRect();
            return {
                connected: window.__topItem.isConnected,
                top: r.top - edge.top,
                inView: r.bottom > edge.top && r.top < edge.bottom,
                scrollTop: body.scrollTop,
                items: ${PHONE_CHAT_ITEMS}.length,
            };
        })()`);
        const pages4 = records("transcript").slice(transcripts0);
        rec(
            "4. half a screen from the top: one transcript request before the backlog's cursor, the thread's first message lands above, and the item that was on top stays where it was",
            paged &&
                pages4.length === 1 &&
                JSON.stringify(pages4[0].data) === JSON.stringify({ tab: PHONE_STREAM_TAB, before: phoneLabCursor(PHONE_STREAM_HELD) }) &&
                top4After.connected &&
                top4After.inView &&
                Math.abs(top4After.top - top4.top) <= 2 &&
                top4After.items > top4.items &&
                top4After.scrollTop > top4.scrollTop,
            JSON.stringify({ top4, top4After, pages: pages4 })
        );

        // 5. fx-asking: the Token burn card in the chat
        await backToList();
        await openAsking("fx-asking");
        await shot("5-ask-card");
        const ask5 = await askRead();
        rec(
            "5. fx-asking: the card with the Token burn header and its four options, and the box taking an answer in your own words, with no note",
            ask5.card &&
                ask5.header === "Token burn" &&
                same(ask5.options.map((o) => o.label), PHONE_ASK_OPTIONS) &&
                ask5.options.every((o) => !o.disabled) &&
                ask5.sent === "" &&
                ask5.note === "" &&
                ask5.box === PHONE_ASK_BOX &&
                ask5.state.startsWith("waveterm · asking you"),
            JSON.stringify(ask5)
        );

        // 6. Allow
        const answers0 = records("answer").length;
        await page.ev(PHONE_WATCH_SENT);
        await page.ev(phoneClick('[data-chat-ask-option="0"]'));
        const answered6 = await recorded("answer", answers0 + 1);
        await polishWaitFor(page, PHONE_ASK_DONE, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("6-ask-answered");
        const ask6 = await askRead();
        const sent6 = records("answer")[answers0]?.data;
        rec(
            "6. Allow: one answer record with index 0 for block:fx-asking, the card read Sent, and it is gone once the agent works on, with the box ready for a message",
            answered6 &&
                records("answer").length === answers0 + 1 &&
                sent6?.oref === "block:fx-asking" &&
                sent6.askid === "fx-ask-burn" &&
                JSON.stringify(sent6.answers) === JSON.stringify([{ selectedindexes: [0] }]) &&
                ask6.sentSeen === "Sent" &&
                !ask6.card &&
                ask6.box === "Add to this turn" &&
                ask6.state.startsWith("waveterm · working"),
            JSON.stringify({ record: sent6, ask6 })
        );

        // 7. fx-asking-gone: answered at the desk meanwhile
        await backToList();
        await openAsking("fx-asking-gone");
        const answers7 = records("answer").length;
        await page.ev(phoneClick('[data-chat-ask-option="0"]'));
        await polishWaitFor(page, `document.querySelector("[data-chat-body] .notice") != null`, PHONE_WAIT_MS);
        await polishNap(300);
        await shot("7-ask-gone");
        const ask7 = await askRead();
        rec(
            "7. fx-asking-gone, Allow: the notice says the question was already answered or withdrawn, and nothing was recorded",
            ask7.notice === PHONE_ASK_GONE_TEXT && records("answer").length === answers7 && ask7.error === "",
            JSON.stringify({ notice: ask7.notice, error: ask7.error, answers: records("answer").length })
        );

        // 8. fx-asking again, with the page cut off from arcterm. Step 6 consumed its question, so the preview starts over.
        await backToList();
        await phoneStopPreview(ctx);
        await phoneStartPreview(ctx, "chat");
        await phoneLoad(page, ctx.url);
        await polishWaitFor(page, LIST_READY, PHONE_WAIT_MS);
        await openAsking("fx-asking");
        const answers8 = records("answer").length;
        await phoneOffline(page, true);
        let ask8;
        let ask8Back;
        try {
            await page.ev(phoneClick('[data-chat-ask-option="0"]'));
            await polishWaitFor(page, `document.querySelector(".send-error:not([hidden])") != null`, PHONE_WAIT_MS);
            await polishNap(300);
            await shot("8-ask-offline");
            ask8 = await askRead();
        } finally {
            await phoneOffline(page, false);
        }
        // back online, the same tap goes through
        await page.ev(PHONE_WATCH_SENT);
        await page.ev(phoneClick('[data-chat-ask-option="0"]'));
        const answered8 = await recorded("answer", answers8 + 1);
        await polishWaitFor(page, PHONE_ASK_DONE, PHONE_WAIT_MS);
        ask8Back = await askRead();
        rec(
            "8. fx-asking again with the page offline, Allow: the send-error line shows and the options come back; back online the same tap is recorded and the card read Sent",
            ask8.error === "Not sent: arcterm is not reachable. Try again." &&
                ask8.card &&
                ask8.options.length === 4 &&
                ask8.options.every((o) => !o.disabled) &&
                ask8.sent === "" &&
                answered8 &&
                records("answer").length === answers8 + 1 &&
                records("answer")[answers8].data?.oref === "block:fx-asking" &&
                ask8Back.sentSeen === "Sent" &&
                ask8Back.error === "",
            JSON.stringify({ offline: { error: ask8.error, options: ask8.options.length }, back: { sent: ask8Back.sentSeen, error: ask8Back.error }, answers: records("answer").slice(answers8) })
        );
        return steps;
    },
    async teardown(_h, ctx) {
        await phoneTeardown(ctx);
    },
};

// --- remote-chat-steps: the chat drawn as the desk's Chat draws it -------------------------------------------------
// Fixture `chat` of cmd/remotepreview: fx-kinds ("chat-steps"), an idle claude agent, showing
// testdata/transcript-kinds.jsonl: a prompt, a slash command, a skill, a `!` command, one working turn of 16 calls that
// folds (15 step rows: three edits, a Bash step with output, an Agent spawn), the spawn's finished-task notice, a reply,
// a message that carries a `!` command run while the agent slept (chatsleepbash.ts) and its reply, a compaction, an
// interrupt, a message Arc typed and a last reply. Its first connection's backlog leaves out the last 5
// lines (the compaction and its summary, the interrupt, Arc's message, the last reply) and sends them one per 800 ms,
// 4 s in all. Steps 1 to 5 read the first 42 lines, the fold of step 2 is opened and the reader put in place while the
// held lines are still coming, and steps 6 and 7 read what those lines did. Step 9, after them all, reads the asleep run.
const KINDS_TAB = "fx-kinds";
// the phone's screen height for this scenario: the chat before its held lines ran 280 px past its stretch's top (545 px
// tall, the stretch 265 px down) before the asleep run and its reply were added under the stretch, which only add room,
// so a body less than 280 px tall lets the stretch reach the top of the view
const KINDS_SCREEN_HEIGHT = 400;
const KINDS_PROMPT = "the phone chat shows every tool call as its own line. fold a working turn like the desk's Chat does, and keep edits to one line";
const KINDS_FOLD_TEXT = "Edited 3 files, ran a command, spawned an agent, read 6 files and searched 4 times";
const KINDS_FOLD_COUNTS = "+9 −5";
const KINDS_FOLD_TIME = "· 35s";
const KINDS_STEP_ROWS = 15;
const KINDS_BASH_CHIP = "Run the chat model tests";
const KINDS_BASH_COMMAND = "npx vitest run pkg/remotemode/web/chatmodel.test.js";
const KINDS_SUB_TYPE = "Explore";
const KINDS_SUB_DESC = "Map how the desk draws a stretch's steps";
const KINDS_BANG_COMMAND = "git log --oneline -5";
const KINDS_BANG_FIRST = "15584bf97 docs: phone chat steps spec follows the plan review";
// the `!` command run while the agent slept, and the message it rode to the agent when that message woke it
const KINDS_ASLEEP_COMMAND = "git status --short";
const KINDS_ASLEEP_NOTE = "Ran while asleep · exit 0";
const KINDS_ASLEEP_OUTPUT = ["M pkg/remotemode/web/chatmodel.test.js", "M pkg/remotemode/web/static/chat.js", "M pkg/remotemode/web/static/phone.css"];
const KINDS_ASLEEP_MESSAGE = "commit those three, then draw the fold row";
// the `!` card of the asleep run: the one with a note under its head
const KINDS_ASLEEP_CARD = `[...document.querySelectorAll("[data-chat-bang]")].find((b) => b.querySelector(".cmd-note") != null)`;
const KINDS_ARC_HEADER = "message · from lead";
const KINDS_ARC_TEXT = "The scenario reads the fold's summary and its time.";
const KINDS_LAST_REPLY = "Understood. Edits stay one line";

// the chat's own nodes: the body's items, in order
const KINDS_ITEMS = `[...${PHONE_CHAT_BODY}.children].filter((n) => n.hasAttribute("data-chat-item"))`;
const KINDS_STRETCH_ITEM = `document.querySelector("[data-chat-stretch]")?.closest("[data-chat-item]")`;

// which of the lines the preview holds back have drawn: the compaction, the interrupt, Arc's message, the last reply
const KINDS_LANDED = `(() => {
    const q = (s) => document.querySelector(s);
    return {
        compaction: q('[data-chat-divider="compaction"]') != null,
        interrupted: q('[data-chat-divider="interrupted"]') != null,
        sent: q("[data-chat-sent]") != null,
        last: [...document.querySelectorAll("[data-chat-reply]")].some((r) => r.textContent.includes(${JSON.stringify(KINDS_LAST_REPLY)})),
    };
})()`;

// the fold rows as drawn, and how many step rows and opened outputs the chat holds
const KINDS_FOLDS = `(() => {
    const text = (el) => (el?.textContent || "").trim();
    return {
        folds: [...document.querySelectorAll("[data-chat-fold]")].map((f) => ({
            open: f.dataset.chatFoldOpen === "true",
            expanded: f.getAttribute("aria-expanded"),
            summary: text(f.querySelector("[data-fold-sentence]")),
            more: text(f.querySelector(".fold-more")),
            counts: text(f.querySelector("[data-fold-counts]")).replace(/\\s+/g, " "),
            time: text(f.querySelector("[data-fold-time]")),
        })),
        steps: document.querySelectorAll("[data-chat-step]").length,
        outputs: document.querySelectorAll("[data-chat-step-output]").length,
    };
})()`;

// one step row as drawn: the line it makes, and whether anything opens under it
const KINDS_STEP_READ = `const text = (el) => (el?.textContent || "").trim();
    const stepRead = (s) => {
        const act = s.querySelector("[data-chat-action]");
        return {
            kind: s.dataset.chatStepKind,
            verb: text(act?.querySelector(".act-verb")),
            target: text(act?.querySelector(".act-target")),
            count: text(act?.querySelector(".act-count")),
            tail: text(act?.querySelector(".act-tail")).replace(/\\s+/g, " "),
            button: act?.tagName === "BUTTON",
            expanded: act?.getAttribute("aria-expanded") ?? null,
            sub: text(s.querySelector(".step-sub")),
            output: s.querySelector("[data-chat-step-output]") != null,
            height: Math.round(s.getBoundingClientRect().height * 10) / 10,
        };
    };`;

const remoteChatSteps = {
    name: "remote-chat-steps",
    surface: "cockpit",
    async arrange() {
        return phoneArrange();
    },
    async assert(h, ctx) {
        const steps = [];
        const rec = (step, ok, detail) => steps.push({ step, ok, detail });
        const records = (what) => ctx.records.filter((r) => r.what === what);
        const recorded = async (what, n) => {
            for (const start = Date.now(); records(what).length < n && Date.now() - start < PHONE_WAIT_MS; ) await polishNap(200);
            return records(what).length >= n;
        };

        await phoneStartPreview(ctx, "chat");
        const page = (ctx.page = await phoneLaunchBrowser(ctx, h.shots));
        // a short screen: the whole chat of 40 lines is less than one 844 px screen tall, so nothing in it could scroll, and
        // steps 2 and 8 need the stretch to be brought to the top of the view and then to lie above it
        await page.cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: KINDS_SCREEN_HEIGHT, deviceScaleFactor: 2, mobile: true });
        const shot = (n) => page.shot(`cdp-shots/remote-chat-steps-${n}.png`);
        // polls inside the page every 25 ms, for the steps that race the held lines (polishWaitFor looks every 250 ms)
        const soon = (expr, ms = PHONE_WAIT_MS) =>
            page.ev(`new Promise((resolve) => {
                const start = Date.now();
                const look = () => {
                    if (${expr}) resolve(true);
                    else if (Date.now() - start > ${ms}) resolve(false);
                    else setTimeout(look, 25);
                };
                look();
            })`);
        const LIST_READY = `document.querySelector('[data-agent-row="${KINDS_TAB}"]') != null && document.querySelectorAll("[data-agent-row]").length === 4`;
        const edge = `${PHONE_CHAT_BODY}.getBoundingClientRect().top`;

        await phoneLoad(page, ctx.url);
        await polishWaitFor(page, LIST_READY, PHONE_WAIT_MS);
        await polishNap(300);

        // 1. open fx-kinds: as soon as the chat draws, the stretch of 16 calls is one folded row with the desk's summary and time
        await page.ev(phoneClick(`[data-agent-row="${KINDS_TAB}"]`));
        const drawn = await soon(`document.querySelector("[data-chat-fold]") != null`);
        const fold1 = await page.ev(KINDS_FOLDS);
        const landed1 = await page.ev(KINDS_LANDED);
        const chat1 = await page.ev(PHONE_CHAT_READ);
        await shot("1-folded");
        rec(
            "1. fx-kinds opened: the chat draws one fold row for the 16 calls (the desk's summary, its +adds −dels and 35s), closed, with no step row or output drawn, and the prompt and the message that woke the agent as the bubbles",
            drawn &&
                fold1.folds.length === 1 &&
                fold1.folds[0].summary === KINDS_FOLD_TEXT &&
                fold1.folds[0].more === "" &&
                fold1.folds[0].counts === KINDS_FOLD_COUNTS &&
                fold1.folds[0].time === KINDS_FOLD_TIME &&
                !fold1.folds[0].open &&
                fold1.folds[0].expanded === "false" &&
                fold1.steps === 0 &&
                fold1.outputs === 0 &&
                same(chat1.users, [KINDS_PROMPT, KINDS_ASLEEP_MESSAGE]) &&
                chat1.actions.length === 0 &&
                chat1.name === "chat-steps",
            JSON.stringify({ drawn, fold: fold1, landed: landed1, users: chat1.users, actions: chat1.actions.length, name: chat1.name })
        );

        // 2. tap the fold: its 15 step rows draw under it and the tapped row stays where it was; an edit is one line with
        // no diff and nothing to open. The stretch's item is brought to the top of the view first, so no node above it is
        // there to hold the place instead of the tapped row.
        const prep2 = await page.ev(`(() => {
            const body = ${PHONE_CHAT_BODY};
            const item = ${KINDS_STRETCH_ITEM};
            body.scrollTop += item.getBoundingClientRect().top - ${edge};
            const first = ${KINDS_ITEMS}.find((n) => n.getBoundingClientRect().bottom > ${edge} + 1);
            return { topmost: first === item, scrollTop: body.scrollTop, items: ${KINDS_ITEMS}.length, height: body.scrollHeight, view: body.clientHeight };
        })()`);
        const tap2 = await page.ev(`(() => {
            const fold = document.querySelector("[data-chat-fold]");
            const before = fold.getBoundingClientRect().top - ${edge};
            const landed = ${KINDS_LANDED};
            fold.click();
            const after = document.querySelector("[data-chat-fold]").getBoundingClientRect().top - ${edge};
            return { before, after, landed, openedAt: Date.now() };
        })()`);
        const read2 = await page.ev(`(() => {
            ${KINDS_STEP_READ}
            const rows = [...document.querySelectorAll("[data-chat-step]")].map(stepRead);
            return { fold: ${KINDS_FOLDS}, rows };
        })()`);
        await shot("2-open");
        const edits = read2.rows.filter((r) => r.kind === "edit");
        const lines = read2.rows.filter((r) => r.kind === "read" || r.kind === "search");
        const lineHeight = Math.max(...lines.map((r) => r.height));
        rec(
            "2. tapping the fold opens its 15 step rows and the tapped row moves by at most 1 px (the stretch's item at the top of the view); an edit row is one line, not a button, with no output and no diff",
            prep2.topmost &&
                read2.fold.folds.length === 1 &&
                read2.fold.folds[0].open &&
                read2.fold.folds[0].expanded === "true" &&
                read2.fold.steps === KINDS_STEP_ROWS &&
                read2.fold.outputs === 0 &&
                Math.abs(tap2.after - tap2.before) <= 1 &&
                edits.length === 3 &&
                same(edits.map((r) => [r.verb, r.target, r.count]), [["Edited", "chat.js", "×2"], ["Edited", "phone.css", ""], ["Edited", "chatmodel.test.js", ""]]) &&
                edits.every((r) => !r.button && !r.output && /^\+\d+ −\d+$/.test(r.tail) && r.height <= lineHeight + 1) &&
                lines.length > 0,
            JSON.stringify({ prep: prep2, tap: tap2, opened: read2.fold.folds[0], steps: read2.fold.steps, edits, lineHeight, beforeFirstHeld: !tap2.landed.compaction })
        );

        // 3. the Bash step: a row to open, closed; a tap opens its command and output under it
        const bash0 = await page.ev(`(() => {
            ${KINDS_STEP_READ}
            const step = document.querySelector('[data-chat-step][data-chat-step-kind="command"]');
            return { ...stepRead(step), opens: [...document.querySelectorAll("[data-chat-step] button.act")].length };
        })()`);
        const tap3 = await page.ev(`(() => {
            const row = document.querySelector('[data-chat-step][data-chat-step-kind="command"] button.act');
            // a finger taps a row it can see: the row is 40 px below the top of the view
            ${PHONE_CHAT_BODY}.scrollTop += row.getBoundingClientRect().top - ${edge} - 40;
            const before = row.getBoundingClientRect().top - ${edge};
            row.click();
            const after = document.querySelector('[data-chat-step][data-chat-step-kind="command"] button.act').getBoundingClientRect().top - ${edge};
            const body = document.querySelector("[data-chat-step-output]");
            return {
                before,
                after,
                expanded: document.querySelector('[data-chat-step][data-chat-step-kind="command"] button.act').getAttribute("aria-expanded"),
                outputs: document.querySelectorAll("[data-chat-step-output]").length,
                command: (body?.querySelector(".step-command")?.textContent || "").trim(),
                output: (body?.querySelector(".step-output")?.textContent || "").trim(),
            };
        })()`);
        rec(
            "3. the Bash step (Run the chat model tests) is the one row that opens: a tap draws its command and output under it, and the row stays where it was",
            bash0.button &&
                bash0.target === KINDS_BASH_CHIP &&
                bash0.expanded === "false" &&
                !bash0.output &&
                bash0.opens === 1 &&
                tap3.expanded === "true" &&
                tap3.outputs === 1 &&
                tap3.command === KINDS_BASH_COMMAND &&
                /9 passed/.test(tap3.output) &&
                tap3.before >= 0 &&
                Math.abs(tap3.after - tap3.before) <= 1,
            JSON.stringify({ bash0, tap3 })
        );

        // 4. the slash command and the skill are chips, and the `!` card opens to its output when tapped
        const chips4 = await page.ev(`(() => {
            const text = (el) => (el?.textContent || "").trim();
            const chip = (kind) => {
                const c = document.querySelector('[data-chat-command="' + kind + '"]');
                return c
                    ? {
                          name: text(c.querySelector(".cmd-name")),
                          args: text(c.querySelector(".cmd-args")),
                          skill: c.querySelector(".cmd-skill") != null,
                          button: c.querySelector("button") != null,
                          bubble: c.closest("[data-chat-user]") != null || c.hasAttribute("data-chat-user"),
                      }
                    : null;
            };
            const bang = [...document.querySelectorAll("[data-chat-bang]")].find((b) => b.querySelector(".cmd-note") == null);
            return {
                command: chip("command"),
                skill: chip("skill"),
                commands: document.querySelectorAll("[data-chat-command]").length,
                bang: bang
                    ? {
                          text: text(bang.querySelector(".cmd-text")),
                          lines: text(bang.querySelector(".cmd-lines")),
                          expanded: bang.querySelector("button.cmd-head")?.getAttribute("aria-expanded") ?? null,
                          output: bang.querySelector("[data-chat-bang-output]") != null,
                      }
                    : null,
            };
        })()`);
        const tap4 = await page.ev(`(() => {
            const card = [...document.querySelectorAll("[data-chat-bang]")].find((b) => b.querySelector(".cmd-note") == null);
            const head = card.querySelector("button.cmd-head");
            ${PHONE_CHAT_BODY}.scrollTop += head.getBoundingClientRect().top - ${edge} - 40;
            const before = head.getBoundingClientRect().top - ${edge};
            head.click();
            const bang = [...document.querySelectorAll("[data-chat-bang]")].find((b) => b.querySelector(".cmd-note") == null);
            const after = bang.querySelector("button.cmd-head").getBoundingClientRect().top - ${edge};
            return {
                before,
                after,
                expanded: bang.querySelector("button.cmd-head").getAttribute("aria-expanded"),
                output: (bang.querySelector("[data-chat-bang-output] .cmd-output")?.textContent || "").split("\\n"),
            };
        })()`);
        rec(
            "4. /add-dir ../mit-obsidian and the skill /arc:ux-check are chips (not bubbles); the ! git log card (the one with no asleep note) reads 5 lines, closed, and a tap opens its five lines of output",
            chips4.command?.name === "/add-dir" &&
                chips4.command.args === "../mit-obsidian" &&
                !chips4.command.skill &&
                !chips4.command.button &&
                chips4.skill?.name === "/arc:ux-check" &&
                chips4.skill.args === "phone chat folds" &&
                chips4.skill.skill &&
                chips4.commands === 4 &&
                !chips4.command.bubble &&
                !chips4.skill.bubble &&
                chips4.bang?.text === KINDS_BANG_COMMAND &&
                chips4.bang.lines === "5 lines" &&
                chips4.bang.expanded === "false" &&
                !chips4.bang.output &&
                tap4.expanded === "true" &&
                tap4.output.length === 5 &&
                tap4.output[0] === KINDS_BANG_FIRST &&
                tap4.before >= 0 &&
                Math.abs(tap4.after - tap4.before) <= 1,
            JSON.stringify({ chips4, tap4 })
        );

        // 5. the subagent step reads its type and description, and the finished-task notice is its own row
        const sub5 = await page.ev(`(() => {
            ${KINDS_STEP_READ}
            const subs = [...document.querySelectorAll("[data-chat-subagent]")].map(stepRead);
            const notice = document.querySelector("[data-chat-notice]");
            return {
                subs,
                notice: { text: text(notice?.querySelector(".task-text")), word: text(notice?.querySelector(".task-word")), label: text(notice?.querySelector(".task-label")), status: notice?.dataset.status ?? null },
                notices: document.querySelectorAll("[data-chat-notice]").length,
            };
        })()`);
        rec(
            "5. the subagent step reads Explore with its description under it and does not open; the finished-task notice is a row of its own with its outcome",
            sub5.subs.length === 1 &&
                sub5.subs[0].kind === "subagent" &&
                sub5.subs[0].target === KINDS_SUB_TYPE &&
                sub5.subs[0].sub === KINDS_SUB_DESC &&
                !sub5.subs[0].button &&
                !sub5.subs[0].output &&
                sub5.notices === 1 &&
                sub5.notice.text === `Agent "${KINDS_SUB_DESC}" finished` &&
                sub5.notice.word === "completed" &&
                sub5.notice.label === "Task",
            JSON.stringify(sub5)
        );

        // The reader for steps 7 and 8, put in place before the held lines are all in: a node under the thumb, 120 px
        // above the end (further than STICK_PX, so the list does not follow what arrives). Its fold is the one step 2 opened.
        const reader = await page.ev(`(() => {
            const body = ${PHONE_CHAT_BODY};
            body.scrollTop = Math.max(0, body.scrollHeight - body.clientHeight - 120);
            const top = ${edge};
            const node = [...body.querySelectorAll(".fold, .step, .bubble, .cmd, .reply, .divider, .sent, .task-row")].find((n) => n.getBoundingClientRect().bottom > top + 2);
            window.__reader = node;
            window.__fold = document.querySelector("[data-chat-fold]");
            return {
                landed: ${KINDS_LANDED},
                node: node?.className ?? null,
                at: node.getBoundingClientRect().top - top,
                scrollTop: body.scrollTop,
                gap: ${PHONE_CHAT_GAP},
            };
        })()`);

        // The last held line has landed: read what the lines did to the open fold and the reader (step 7) before anything
        // moves the page, then take the page to the end, where Arc's card and the dividers are, for the shot of step 6.
        const arrived = await soon(`${KINDS_LANDED}.last`);
        const after7 = await page.ev(`(() => {
            const body = ${PHONE_CHAT_BODY};
            const node = window.__reader;
            const fold = document.querySelector("[data-chat-fold]");
            return {
                connected: node.isConnected,
                at: node.getBoundingClientRect().top - ${edge},
                foldKept: fold === window.__fold,
                open: fold?.dataset.chatFoldOpen,
                steps: document.querySelectorAll("[data-chat-step]").length,
                outputs: document.querySelectorAll("[data-chat-step-output]").length,
                gap: ${PHONE_CHAT_GAP},
                scrollTop: body.scrollTop,
            };
        })()`);
        await page.ev(`(${PHONE_CHAT_BODY}.scrollTop = ${PHONE_CHAT_BODY}.scrollHeight, true)`);
        await polishNap(300);
        await shot("6-landed");

        // 6. once the held lines have landed: Arc's message card, a compaction divider and an interrupt divider
        const read6 = await page.ev(`(() => {
            const text = (el) => (el?.textContent || "").trim();
            const sent = document.querySelector("[data-chat-sent]");
            const divider = (kind) => {
                const d = document.querySelector('[data-chat-divider="' + kind + '"]');
                return d ? text(d.querySelector(".pill")) : null;
            };
            return {
                sent: sent
                    ? {
                          from: sent.dataset.chatFrom,
                          header: text(sent.querySelector(".sent-header")),
                          tab: text(sent.querySelector(".sent-tab")),
                          origin: text(sent.querySelector(".sent-from")),
                          body: text(sent.querySelector(".reply")),
                          bubble: sent.closest("[data-chat-user]") != null || sent.hasAttribute("data-chat-user"),
                      }
                    : null,
                sents: document.querySelectorAll("[data-chat-sent]").length,
                compaction: divider("compaction"),
                interrupted: divider("interrupted"),
                dividers: document.querySelectorAll("[data-chat-divider]").length,
                users: [...document.querySelectorAll("[data-chat-user]")].map(text),
                replies: [...document.querySelectorAll("[data-chat-reply]")].map(text),
                landed: ${KINDS_LANDED},
            };
        })()`);
        rec(
            "6. the held lines landed: Arc's message card (header, the sender's tab, its text; not a bubble), a Compacted divider with its tokens and trigger, an Interrupted divider, and the last reply",
            arrived &&
                read6.sent?.from === "cockpit" &&
                read6.sent.header === KINDS_ARC_HEADER &&
                read6.sent.tab === "fx-lead" &&
                read6.sent.origin === "from the cockpit" &&
                read6.sent.body.includes(KINDS_ARC_TEXT) &&
                !read6.sent.bubble &&
                read6.sents === 1 &&
                /^Compacted · .*tokens · auto$/.test(read6.compaction ?? "") &&
                read6.interrupted === "Interrupted" &&
                read6.dividers === 2 &&
                same(read6.users, [KINDS_PROMPT, KINDS_ASLEEP_MESSAGE]) &&
                read6.replies.at(-1)?.startsWith(KINDS_LAST_REPLY),
            JSON.stringify(read6)
        );

        // 7. what the held lines did to the open fold and the reader (read above, as the last of them landed)
        rec(
            "7. the fold opened in step 2, before the last held line landed, is still open with its 15 rows and its opened command once the lines have landed, and the node under the reader, put 120 px above the end first, moved by at most 1 px",
            tap2.landed.last === false &&
                reader.landed.last === false &&
                reader.gap > 48 &&
                after7.open === "true" &&
                after7.steps === KINDS_STEP_ROWS &&
                after7.outputs === 1 &&
                after7.connected &&
                Math.abs(after7.at - reader.at) <= 1 &&
                after7.gap > reader.gap,
            JSON.stringify({ openedWith: tap2.landed, readerSetWith: reader.landed, reader, after: after7 })
        );

        // 8. the reader scrolled below the stretch, which lies above the view: closing and opening its fold keeps the node under the reader
        const toggle = () =>
            page.ev(`(() => {
                const reader = window.__reader;
                const before = reader.getBoundingClientRect().top - ${edge};
                const fold = document.querySelector("[data-chat-fold]");
                const foldAbove = fold.getBoundingClientRect().bottom <= ${edge};
                fold.click();
                const now = document.querySelector("[data-chat-fold]");
                return {
                    foldAbove,
                    connected: reader.isConnected,
                    shift: reader.getBoundingClientRect().top - ${edge} - before,
                    open: now.dataset.chatFoldOpen,
                    steps: document.querySelectorAll("[data-chat-step]").length,
                };
            })()`);
        const prep8 = await page.ev(`(() => {
            const body = ${PHONE_CHAT_BODY};
            const item = ${KINDS_STRETCH_ITEM};
            const next = item.nextElementSibling;
            body.scrollTop += next.getBoundingClientRect().top - ${edge};
            const first = ${KINDS_ITEMS}.find((n) => n.getBoundingClientRect().bottom > ${edge} + 1);
            window.__reader = first;
            return { below: item.getBoundingClientRect().bottom <= ${edge} + 1, topmost: first === next, scrollTop: body.scrollTop, view: body.clientHeight, gap: ${PHONE_CHAT_GAP} };
        })()`);
        const close8 = await toggle();
        await polishNap(100);
        const reopen8 = await toggle();
        await shot("8-reopened");
        rec(
            "8. with the reader below the stretch, which is off the top of the view, closing its fold and opening it again moves the node under the reader by at most 1 px each time",
            prep8.below &&
                prep8.topmost &&
                close8.foldAbove &&
                close8.connected &&
                close8.open === "false" &&
                close8.steps === 0 &&
                Math.abs(close8.shift) <= 1 &&
                reopen8.connected &&
                reopen8.open === "true" &&
                reopen8.steps === KINDS_STEP_ROWS &&
                Math.abs(reopen8.shift) <= 1,
            JSON.stringify({ prep8, close8, reopen8 })
        );

        // 9. the `!` command run while the agent slept: its own card, right in front of the message it rode, with the run's
        // note under its head; closed, and a tap opens its output with the card staying where it was
        const read9 = await page.ev(`(() => {
            const text = (el) => (el?.textContent || "").trim();
            const card = ${KINDS_ASLEEP_CARD};
            const item = card?.closest("[data-chat-item]");
            const next = item?.nextElementSibling;
            return card
                ? {
                      bangs: document.querySelectorAll("[data-chat-bang]").length,
                      item: item?.dataset.chatItem ?? null,
                      text: text(card.querySelector(".cmd-text")),
                      note: text(card.querySelector(".cmd-note")),
                      lines: text(card.querySelector(".cmd-lines")),
                      failed: card.classList.contains("failed"),
                      expanded: card.querySelector("button.cmd-head")?.getAttribute("aria-expanded") ?? null,
                      output: card.querySelector("[data-chat-bang-output]") != null,
                      bubble: card.closest("[data-chat-user]") != null,
                      rode: next?.dataset.chatItem === "you" ? text(next.querySelector("[data-chat-user]")) : null,
                  }
                : null;
        })()`);
        const tap9 = await page.ev(`(() => {
            const head = ${KINDS_ASLEEP_CARD}.querySelector("button.cmd-head");
            ${PHONE_CHAT_BODY}.scrollTop += head.getBoundingClientRect().top - ${edge} - 40;
            const before = head.getBoundingClientRect().top - ${edge};
            head.click();
            const card = ${KINDS_ASLEEP_CARD};
            return {
                before,
                after: card.querySelector("button.cmd-head").getBoundingClientRect().top - ${edge},
                expanded: card.querySelector("button.cmd-head").getAttribute("aria-expanded"),
                output: (card.querySelector("[data-chat-bang-output] .cmd-output")?.textContent || "").split("\\n").map((l) => l.trim()),
            };
        })()`);
        await polishNap(200);
        await shot("9-asleep");
        rec(
            "9. the ! git status run while the agent slept is its own card (not a bubble) in front of the message it rode, reading Ran while asleep · exit 0 and 3 lines, closed; a tap opens its three lines and the card stays where it was",
            read9?.bangs === 2 &&
                read9.item === "you" &&
                read9.text === KINDS_ASLEEP_COMMAND &&
                read9.note === KINDS_ASLEEP_NOTE &&
                read9.lines === "3 lines" &&
                !read9.failed &&
                read9.expanded === "false" &&
                !read9.output &&
                !read9.bubble &&
                read9.rode === KINDS_ASLEEP_MESSAGE &&
                tap9.expanded === "true" &&
                same(tap9.output, KINDS_ASLEEP_OUTPUT) &&
                tap9.before >= 0 &&
                Math.abs(tap9.after - tap9.before) <= 1,
            JSON.stringify({ read9, tap9 })
        );
        return steps;
    },
    async teardown(_h, ctx) {
        await phoneTeardown(ctx);
    },
};

// --- remote-phone-files: the Changes and Files tabs of the phone's chat ------------------------------------------
// The same preview and phone-sized headless browser on the main fixture, whose agents work in the folder of
// cmd/remotepreview/files.go. The preview records every read of it (`read` lines), so the steps can say that a tab
// reads only when it is opened, and one level at a time.
const PHONE_FILES_READ = `(() => {
    const text = (el) => (el?.textContent || "").trim();
    const shown = (el) => el != null && el.getClientRects().length > 0;
    const pane = [...document.querySelectorAll("[data-chat-pane]")].find(shown);
    const box = document.querySelector("#chat-msg");
    const body = pane?.querySelector("[data-file-body]");
    return {
        tabs: [...document.querySelectorAll("[data-chat-tab]")].map((t) => [text(t), t.getAttribute("aria-selected")]),
        pane: pane?.dataset.chatPane ?? "",
        chat: shown(document.querySelector("[data-chat-body]")),
        composer: shown(box),
        header: [shown(document.querySelector("[data-chat-menu]")), shown(document.querySelector("[data-chat-stop]"))],
        line: text(pane?.querySelector("[data-files-line]")),
        error: text(pane?.querySelector("[data-files-error]")),
        changes: [...(pane?.querySelectorAll("[data-change-row]") ?? [])].map((r) => [
            text(r.querySelector(".file-name")),
            text(r.querySelector(".file-where")),
            text(r.querySelector(".file-counts")),
            r.getAttribute("aria-expanded"),
        ]),
        diffs: [...(pane?.querySelectorAll("[data-change-diff]") ?? [])].map((d) => ({
            path: d.dataset.changeDiff,
            // under its own row: the row is what comes right before it
            under: d.previousElementSibling?.dataset.changeRow ?? "",
            at: [...d.querySelectorAll(".diff-at")].map(text),
            rows: [...d.querySelectorAll(".diff-row")].map((r) => (r.dataset.sign ?? " ") + r.querySelector(".diff-text").textContent),
            coloured: d.querySelectorAll(".diff-text > .text-syntax-keyword").length,
            note: text(d.querySelector(".blank-text")),
        })),
        up: text(pane?.querySelector("[data-files-up] .file-where")),
        rows: [...(pane?.querySelectorAll("[data-folder-row], [data-file-row]") ?? [])].map(
            (r) => text(r) + (r.dataset.folderRow != null ? "/" : "")
        ),
        note: text(pane?.querySelector("[data-folder-note], [data-file-note]")),
        file: body ? { path: body.dataset.fileBody, lines: body.textContent.split("\\n").length, text: body.textContent.slice(0, 200), coloured: body.querySelectorAll(".text-syntax-keyword").length } : null,
        more: text(pane?.querySelector("[data-files-more]")),
        // a press target under 44 px, or text under 10.5 px, on the pane or the tabs
        small: [...document.querySelectorAll("[data-chat-tab], [data-chat-pane] button")]
            .filter(shown)
            .filter((b) => b.getBoundingClientRect().height < 44)
            .map(text),
        tiny: [...(pane?.querySelectorAll("*") ?? [])].filter((e) => e.childElementCount === 0 && text(e) && parseFloat(getComputedStyle(e).fontSize) < 10.5).length,
        wide: pane ? pane.scrollWidth - pane.clientWidth : 0,
    };
})()`;

const remotePhoneFiles = {
    name: "remote-phone-files",
    surface: "cockpit",
    async arrange() {
        return phoneArrange();
    },
    async assert(h, ctx) {
        const steps = [];
        const rec = (step, ok, detail) => steps.push({ step, ok, detail: JSON.stringify(detail) });
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        const reads = () => ctx.records.filter((r) => r.what === "read").map((r) => `${r.data.what} ${r.data.path}`.trim());

        await phoneStartPreview(ctx, "main");
        const page = (ctx.page = await phoneLaunchBrowser(ctx, h.shots));
        const shot = (n) => page.shot(`cdp-shots/remote-phone-files-${n}.png`);
        const read = () => page.ev(PHONE_FILES_READ);
        const until = (expr) => polishWaitFor(page, expr, PHONE_WAIT_MS);
        const tap = async (selector, ready) => {
            await page.ev(phoneClick(selector));
            await until(ready);
            await polishNap(200);
        };
        const tab = (key) => `[data-chat-tab="${key}"]`;
        const has = (selector) => `document.querySelector('${selector}') != null`;
        const lineIs = (text) => `document.querySelector('[data-chat-pane]:not([hidden]) [data-files-line]')?.textContent === ${JSON.stringify(text)} && document.querySelector('[data-chat-pane]:not([hidden]) [data-files-refresh]')?.disabled === false`;
        const openAgent = async (agent) => {
            await page.ev(`(location.hash = "#agent/${agent}", true)`);
            await until(`document.querySelector("[data-chat-state]") != null && ${PHONE_CHAT_DRAWN}`);
            await polishNap(300);
        };
        await phoneLoad(page, ctx.url);
        await openAgent("fx-phone-chat");

        // 1. the chat as before, with two tabs beside it that have read nothing
        const chat1 = await read();
        await shot("1-chat");
        rec(
            "1. A chat opens on Chat with Changes and Files beside it, the composer under it, and nothing read of the folder",
            same(chat1.tabs, [["Chat", "true"], ["Changes", "false"], ["Files", "false"]]) && chat1.chat && chat1.composer && chat1.pane === "" && reads().length === 0,
            { chat1, reads: reads() }
        );

        // 2. Changes
        await tap(tab("changes"), lineIs("main · 3 files not committed"));
        const ch2 = await read();
        await shot("2-changes");
        rec(
            "2. Changes: the line, a row per file with its folder and counts, one read; the menu and Stop stay, the composer goes",
            ch2.pane === "changes" &&
                !ch2.chat &&
                !ch2.composer &&
                same(ch2.header, [true, true]) &&
                same(ch2.changes, [
                    ["handler.go", "pkg/remotemode", "+4 −2", "false"],
                    ["icon.png", "web · binary", "", "false"],
                    ["phone-notes.md", "docs · new", "+2 −0", "false"],
                ]) &&
                same(reads(), ["changes"]),
            { ch2, reads: reads() }
        );

        // 3. a tap opens that file's diff under its row, coloured; another closes it
        await tap('[data-change-row="pkg/remotemode/handler.go"]', `document.querySelectorAll(".diff-text > .text-syntax-keyword").length > 0`);
        const ch3 = await read();
        await shot("3-diff");
        const d3 = ch3.diffs[0];
        // the What's new picture: the file's row and the head of its open diff
        let picture;
        try {
            picture = await captureWhatsnewShot(page, "phone-changes", { selector: '[data-chat-pane="changes"] .file-item', pad: 0, align: "top", root: PHONE_REPO });
        } catch (e) {
            picture = { error: String(e?.message ?? e) };
        }
        rec("3a. The What's new picture of Changes is captured, under 120 KB", picture.file != null, picture);
        await tap('[data-change-row="pkg/remotemode/handler.go"]', `document.querySelector("[data-change-diff]") == null`);
        const closed3 = await read();
        rec(
            "3. A tap on handler.go opens its diff alone under its row, both hunks with the line they start at, in colour; a second tap closes it",
            ch3.diffs.length === 1 &&
                d3.under === "pkg/remotemode/handler.go" &&
                same(d3.at, ["Line 90", "Line 255"]) &&
                d3.rows.includes("-var remoteStreamHeartbeat = 100 * time.Second") &&
                d3.rows.includes("+var remoteStreamHeartbeat = 25 * time.Second") &&
                d3.rows.includes("+\tdefer beat.Stop()") &&
                d3.coloured > 0 &&
                same(reads(), ["changes", "diff pkg/remotemode/handler.go"]) &&
                closed3.diffs.length === 0,
            { diffs: ch3.diffs, reads: reads() }
        );

        // 4. a binary file says so
        await tap('[data-change-row="web/icon.png"]', `document.querySelector("[data-change-diff] .blank-text")?.textContent === "Binary file."`);
        const ch4 = await read();
        rec("4. A binary file's diff says it is one", ch4.diffs.length === 1 && ch4.diffs[0].note === "Binary file.", ch4.diffs);

        // 5. Files: the top of the folder
        const reads5 = reads().length;
        await tap(tab("files"), has("[data-folder-row]"));
        const fl5 = await read();
        await shot("5-files");
        rec(
            "5. Files: the agent's folder, folders first, then files, with what git ignores counted and no Up; one read of one level",
            fl5.pane === "files" &&
                !fl5.composer &&
                same(fl5.rows, ["docs/", "pkg/", "web/", ".gitignore", "README.md"]) &&
                fl5.note === "2 entries git ignores are not listed." &&
                fl5.up === "" &&
                same(reads().slice(reads5), ["folder"]),
            { fl5, reads: reads().slice(reads5) }
        );

        // 6. down two folders to a file, and up again
        await tap('[data-folder-row="pkg"]', has('[data-folder-row="pkg/remotemode"]'));
        await tap('[data-folder-row="pkg/remotemode"]', has('[data-file-row="pkg/remotemode/handler.go"]'));
        const fl6 = await read();
        await shot("6-folder");
        await tap('[data-file-row="pkg/remotemode/handler.go"]', `document.querySelectorAll("[data-file-body] .text-syntax-keyword").length > 0`);
        const file6 = await read();
        await shot("6-file");
        await tap("[data-files-up]", has('[data-file-row="pkg/remotemode/handler.go"]'));
        const back6 = await read();
        await tap("[data-files-up]", has('[data-folder-row="pkg/remotemode"]'));
        await tap("[data-files-up]", has('[data-folder-row="pkg"]'));
        const top6 = await read();
        rec(
            "6. Folders open one at a time with their path and an Up row; a file shows its text in colour; Up goes back to its folder and on to the top",
            fl6.line === "pkg/remotemode" &&
                fl6.up === "pkg" &&
                same(fl6.rows, ["handler.go", "handler_test.go"]) &&
                file6.line === "pkg/remotemode/handler.go" &&
                file6.file?.text.startsWith("package remotemode") &&
                file6.file.coloured > 0 &&
                file6.up === "pkg/remotemode" &&
                same(back6.rows, fl6.rows) &&
                same(top6.rows, fl5.rows) &&
                top6.up === "",
            { fl6, file6, back: back6.rows, top: top6.rows }
        );

        // 7. a long file, cut until asked for
        await tap('[data-folder-row="docs"]', has('[data-file-row="docs/long.txt"]'));
        await tap('[data-file-row="docs/long.txt"]', has("[data-file-body]"));
        const long7 = await read();
        await tap("[data-files-more]", `document.querySelector("[data-files-more]") == null`);
        const all7 = await read();
        rec(
            "7. A file of 1200 lines shows its first 1000, then the rest when asked",
            long7.file?.lines === 1000 && long7.more === "Show 200 more lines" && all7.file?.lines === 1200,
            { long7: long7.file, more: long7.more, all: all7.file?.lines }
        );

        // 8. from halfway up a long chat to Files and back: the chat where it was left, and no read made by a clock
        await openAgent("fx-lab-notes");
        const place = await page.ev(`(() => { const b = ${PHONE_CHAT_BODY}; b.scrollTop = Math.round((b.scrollHeight - b.clientHeight) / 2); return b.scrollTop; })()`);
        await tap(tab("files"), has("[data-folder-row]"));
        const reads8 = reads().length;
        await tap(tab("chat"), `document.querySelector("#chat-msg")?.getClientRects().length > 0`);
        const chat8 = await read();
        const top8 = await page.ev(`${PHONE_CHAT_BODY}.scrollTop`);
        await polishNap(2500);
        rec(
            "8. Chat again, left halfway up: its place and the composer are as they were, and nothing was read meanwhile",
            place > 500 && chat8.chat && chat8.composer && chat8.pane === "" && Math.abs(top8 - place) <= 1 && reads().length === reads8,
            { place, top8, reads: reads().length - reads8 }
        );

        // 9. every press is a finger's size, no text is under 10.5 px and no pane scrolls sideways
        const all = { ch2, ch3, fl5, fl6, file6, long7 };
        rec(
            "9. Every tab, row and button is at least 44 px tall, no text under 10.5 px, no pane wider than the phone",
            Object.values(all).every((r) => r.small.length === 0 && r.tiny === 0 && r.wide <= 0),
            Object.fromEntries(Object.entries(all).map(([k, r]) => [k, [r.small, r.tiny, r.wide]]))
        );

        // 10. nothing uncommitted, and a folder that cannot be read
        await openAgent("fx-vault-sync");
        await tap(tab("changes"), lineIs("main · nothing uncommitted"));
        const clean = await read();
        await openAgent("fx-siem-deploy");
        await tap(tab("files"), has("[data-files-error]"));
        const refused = await read();
        await shot("10-refused");
        rec(
            "10. A clean checkout says nothing is uncommitted, and a folder that cannot be read says why",
            clean.changes.length === 0 && refused.error === "Not loaded: its folder is not known yet." && refused.rows.length === 0,
            { line: clean.line, changes: clean.changes, error: refused.error }
        );
        return steps;
    },
    async teardown(_h, ctx) {
        await phoneTeardown(ctx);
    },
};

// --- remote-phone-machines: another computer's agents on the same page --------------------------------------------
// Fixture `machines` of cmd/remotepreview: this computer is a Mac with one agent, and winbox, on Windows, is the main
// fixture. winbox does not answer the first ask for its list. What reaches it is recorded as "winbox:<what>".
const PHONE_MACHINES_READ = `(() => {
    const text = (el) => (el?.textContent || "").trim();
    return {
        title: text(document.querySelector(".head h1")),
        sub: text(document.querySelector(".head-sub")),
        headHistory: document.querySelector(".head [data-open-history]") != null,
        machines: [...document.querySelectorAll("[data-machine]")].map((m) => ({
            name: m.dataset.machine,
            title: text(m.querySelector(".machine-title")),
            where: text(m.querySelector(".machine-where")),
            history: m.querySelector("[data-open-history]")?.getAttribute("href") ?? "",
            down: text(m.querySelector("[data-machine-down] .blank-text")),
            retry: text(m.querySelector("[data-machine-retry]")),
            projects: [...m.querySelectorAll("[data-phone-project]")].map((p) => [p.dataset.phoneProject, p.querySelectorAll("[data-agent-row]").length, text(p.querySelector("[data-asleep-fold]"))]),
            agents: [...m.querySelectorAll("[data-agent-row]")].map((r) => r.dataset.agentRow),
            sections: [...m.querySelectorAll("section h2")].map(text),
            cards: [...m.querySelectorAll(".card .meta-agent")].map(text),
        })),
        newAgent: text(document.querySelector("[data-new-agent]")),
        computer: document.querySelectorAll('section[aria-label="Computer"]').length,
        small: [...document.querySelectorAll("[data-machine] :is(button, a)")].filter((b) => b.getClientRects().length > 0 && b.getBoundingClientRect().height < 44).map(text),
        wide: (() => { const m = document.querySelector(".main"); return m ? m.scrollWidth - m.clientWidth : 0; })(),
    };
})()`;

const remotePhoneMachines = {
    name: "remote-phone-machines",
    surface: "cockpit",
    async arrange() {
        return phoneArrange();
    },
    async assert(h, ctx) {
        const steps = [];
        const rec = (step, ok, detail) => steps.push({ step, ok, detail: JSON.stringify(detail) });
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        const records = (what) => ctx.records.filter((r) => r.what === what).map((r) => r.data);
        const recorded = async (what, n = 1) => {
            for (const start = Date.now(); records(what).length < n && Date.now() - start < PHONE_WAIT_MS; ) await polishNap(200);
            return records(what).length >= n;
        };

        await phoneStartPreview(ctx, "machines");
        const page = (ctx.page = await phoneLaunchBrowser(ctx, h.shots));
        const shot = (n) => page.shot(`cdp-shots/remote-phone-machines-${n}.png`);
        const read = () => page.ev(PHONE_MACHINES_READ);
        const until = (expr) => polishWaitFor(page, expr, PHONE_WAIT_MS);
        const other = (selector) => `[data-machine="winbox"] ${selector}`;
        const there = (selector) => `document.querySelector('${selector}') != null`;
        const top = (selector) => page.ev(`document.querySelector('${selector}')?.scrollIntoView({ block: "start" })`);
        const back = async () => {
            await page.ev(phoneClick('[aria-label="Back to the list"]'));
            await until(there('[data-agent-row="fx-vault-sync"]'));
            await polishNap(300);
        };

        // 1. the other computer is asleep: it says so, and this one's list is whole
        await phoneLoad(page, ctx.url);
        await until(there("[data-machine-retry]:not([disabled])"));
        await polishNap(300);
        const down = await read();
        await shot("1-down");
        const [self1, other1] = down.machines;
        rec(
            "1. A group per machine: this Mac with its agent, and Windows saying it is not reachable, with Try again",
            down.machines.length === 2 &&
                same([self1.name, self1.title, self1.where], ["", "Mac", "this page runs here"]) &&
                same(self1.agents, ["fx-docs-worker"]) &&
                same([other1.name, other1.title, other1.where], ["winbox", "Windows", "over Tailscale"]) &&
                other1.down === "Not reachable. It may be asleep, or arcterm is closed there." &&
                other1.retry === "Try again" &&
                other1.agents.length === 0 &&
                down.title === "1 needs you" &&
                down.newAgent === "New agent on Mac" &&
                down.computer === 1,
            down
        );

        // 2. Try again: its list, with its projects, its sleeping agents folded, its questions and runs
        await page.ev(phoneClick("[data-machine-retry]"));
        await until(there(other('[data-agent-row="fx-vault-sync"]')));
        await polishNap(300);
        const up = await read();
        await shot("2-both");
        // the What's new picture: an agent of this Mac, and Windows under it
        let picture;
        try {
            picture = await captureWhatsnewShot(page, "phone-two-computers", { selector: '[data-machine="winbox"] .machine-head', pad: 16, root: PHONE_REPO });
        } catch (e) {
            picture = { error: String(e?.message ?? e) };
        }
        rec("2a. The What's new picture of both is captured, under 120 KB", picture.file != null, picture);
        await top('[data-machine="winbox"]');
        await polishNap(200);
        await shot("2-windows");
        const [self2, other2] = up.machines;
        rec(
            "2. Try again brings its list: questions, projects with the sleeping agents folded, held runs and runs; the header counts both, and each machine has its own History",
            same(self2, self1) &&
                other2.down === "" &&
                other2.agents.length === 6 &&
                other2.projects.some(([p, , fold]) => p === "waveterm" && fold === "2 asleep") &&
                other2.cards.length === 3 &&
                other2.sections.includes("Questions") &&
                other2.sections.includes("Held runs") &&
                other2.sections.includes("Runs") &&
                up.title === "8 need you" &&
                !up.headHistory &&
                same([self2.history, other2.history], ["#history", "#m/winbox/history"]),
            up
        );

        // 3. a press in a row goes to the row's machine
        await page.ev(phoneClick(other('[data-row-permission="fx-siem-deploy"] [data-row-approve]')));
        const approved = await recorded("winbox:input");
        await until(`document.querySelector('${other('[data-agent-row="fx-siem-deploy"] .state-chip')}')?.dataset.state === "working"`);
        const after3 = await read();
        rec(
            "3. Approve on a row of Windows reaches Windows alone, and the row and the count follow at once",
            approved && same(records("winbox:input"), [{ tab: "fx-siem-deploy", action: "approve", text: "" }]) && records("input").length === 0 && after3.title === "7 need you",
            { got: ctx.records, title: after3.title }
        );

        // 4. an agent of it opens as one of this machine does: read, write, Changes
        await page.ev(phoneClick(other('[data-agent-row="fx-vault-sync"]')));
        await until(PHONE_CHAT_DRAWN);
        await polishNap(300);
        const chat = await page.ev(PHONE_CHAT_READ);
        const hash = await page.ev("location.hash");
        await shot("4-chat");
        await page.ev(phoneType("archive the drafts too"));
        await page.ev(phoneClick("[data-chat-send]"));
        const sent = await recorded("winbox:input", 2);
        await page.ev(phoneClick('[data-chat-tab="changes"]'));
        await until(`document.querySelector("[data-files-line]")?.textContent === "main · nothing uncommitted"`);
        rec(
            "4. Its agent opens at #m/winbox/agent/…, the header saying Windows; a message and the Changes tab reach it there",
            hash === "#m/winbox/agent/fx-vault-sync" &&
                chat.state.startsWith("Windows · arc_vault · idle") &&
                chat.users.length > 0 &&
                sent &&
                same(records("winbox:input")[1], { tab: "fx-vault-sync", action: "send", text: "archive the drafts too" }) &&
                same(records("winbox:read"), [{ tab: "fx-vault-sync", what: "changes", path: "" }]) &&
                records("read").length === 0,
            { hash, state: chat.state, got: ctx.records }
        );

        // 5. the same address after a reload
        await phoneLoad(page, `${ctx.url}?again#m/winbox/agent/fx-lab-notes`);
        await until(PHONE_CHAT_DRAWN);
        await polishNap(300);
        const deep = await page.ev(PHONE_CHAT_READ);
        rec("5. Its address opened by itself shows the same chat", deep.name === "lab-notes" && deep.state.includes("lab-report") && deep.users.length > 0, { name: deep.name, state: deep.state });
        await back();

        // 6. a question of it, on the answer page
        await page.ev(phoneClick(other(".card")));
        await until(there(".qblock"));
        const blocks = await page.ev(`document.querySelectorAll(".qblock").length`);
        for (let i = 0; i < blocks; i++) await page.ev(phonePick(i, 0));
        await page.ev(phoneClickButton("Send answer"));
        const answered = await recorded("winbox:answer");
        await until(there(".sent"));
        rec("6. A question of Windows is answered there", answered && records("answer").length === 0, records("winbox:answer"));
        await page.ev(phoneClickButton("Back to what is waiting"));
        await until(there(other('[data-agent-row="fx-vault-sync"]')));

        // 7. its agent's menu
        await phoneOpenMenu(page, "fx-vault-sync");
        await page.ev(phoneClick('[data-menu-item="sleep"]'));
        const slept = await recorded("winbox:manage");
        await until(`document.querySelector('${other('[data-phone-project="arc_vault"] [data-asleep-fold]')}')?.textContent === "1 asleep"`);
        const after7 = await read();
        rec(
            "7. Sleep in its menu reaches it, and the agent folds under its project there",
            slept && records("winbox:manage")[0].act === "sleep" && records("manage").length === 0 && after7.machines[1].projects.some(([p, rows, fold]) => p === "arc_vault" && rows === 0 && fold === "1 asleep"),
            { got: records("winbox:manage"), projects: after7.machines[1].projects }
        );

        // 8. its History, and the way back
        await page.ev(`document.querySelector('${other("[data-open-history]")}')?.click()`);
        await until(there("[data-history-row]"));
        const hist = await page.ev(`({ head: document.querySelector(".history-head")?.textContent, rows: document.querySelectorAll("[data-history-row]").length })`);
        await shot("8-history");
        await page.ev(`document.querySelectorAll("[data-history-row]")[1]?.click()`);
        await until(PHONE_CHAT_DRAWN);
        const pastHash = await page.ev("location.hash");
        await page.ev(phoneClick('[aria-label="Back to the list"]'));
        await until(there("[data-history-row]"));
        const backHash = await page.ev("location.hash");
        rec(
            "8. History of Windows says so, a conversation in it opens to read, and Back returns to it",
            hist.head === "History · Windows" && hist.rows > 1 && pastHash.startsWith("#m/winbox/session/") && backHash === "#m/winbox/history",
            { hist, pastHash, backHash }
        );
        rec("9. Every button of a machine's group is a finger's size, and nothing is wider than the phone", [down, up].every((r) => r.small.length === 0 && r.wide <= 0), [down, up].map((r) => [r.small, r.wide]));
        return steps;
    },
    async teardown(_h, ctx) {
        await phoneTeardown(ctx);
    },
};

// --- remote-hand: Hand to phone in the Agent header's ⋯ menu (its More submenu), and the On phone pill ---------------------------
// A dev roster (devMockAgentsAtom) holds one plain claude agent. Its block is not a real one, so the pane's start error
// is cleared once it has tried. Step 2 sets a handed-over status into remoteStatusAtom; step 3 picks Hand to phone
// against the real RemoteHandCommand, which refuses: the dev store has no remote setup, and the tab is no live agent.
const HAND_ID = "fx-remote-hand";
const HAND_BLOCK = "fx-blk-remote-hand";
const HAND_HEADER = `document.querySelector("[data-agent-header]")`;
const HAND_PILL = `${HAND_HEADER}?.querySelector("[data-hand-to-phone]")`;
const HAND_MENU_ITEM = `document.querySelector("[data-more-hand-to-phone]")`;
const HAND_TOAST = `[...document.querySelectorAll("[data-notification-toast]")].find((t) => (t.textContent || "").includes("Couldn't hand the agent to the phone"))`;
// the hand-over waits up to the switch's 15 s timeout before it fails
const HAND_REFUSE_MS = 20000;
const HAND_FIND_MODEL = `
    const agentsModel = () => {
        const nav = document.querySelector("nav");
        const key = nav && Object.keys(nav).find((k) => k.startsWith("__reactFiber$"));
        for (let f = key ? nav[key] : null; f; f = f.return) {
            if (f.memoizedProps?.model?.pendingLaunchesAtom) return f.memoizedProps.model;
        }
        throw new Error("no AgentsViewModel above the nav rail");
    };
`;
const handRoster = (roster) =>
    `${HAND_FIND_MODEL}
    const { globalStore } = await mod("app/store/jotaiStore.ts");
    const { devMockAgentsAtom } = await mod("app/view/agents/devmock.ts");
    globalStore.set(devMockAgentsAtom, ${JSON.stringify(roster)});
    if (${roster != null}) {
        const { setChatMode } = await mod("app/view/agents/chatmodestore.ts");
        setChatMode(${JSON.stringify(HAND_ID)}, "terminal");
        const model = agentsModel();
        globalStore.set(model.focusIdAtom, ${JSON.stringify(HAND_ID)});
        globalStore.set(model.surfaceAtom, "agent");
    }
    return true;`;
const handStatus = (h, status) =>
    lookEval(h, `
        const { globalStore } = await mod("app/store/jotaiStore.ts");
        const { remoteStatusAtom } = await mod("app/view/agents/remotestore.ts");
        globalStore.set(remoteStatusAtom, ${JSON.stringify(status)});
        return true;
    `);
const handReload = (h) =>
    lookEval(h, `
        await (await mod("app/view/agents/remotestore.ts")).loadRemoteStatus();
        return true;
    `);
const handOpenMore = async (h) => {
    const at = await h.ev(`(() => {
        const r = ${HAND_HEADER}?.querySelector("[data-agent-header-more]")?.getBoundingClientRect();
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    })()`);
    if (at == null) return false;
    for (const type of ["mousePressed", "mouseReleased"]) {
        await h.cdp("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
    }
    // Hand to phone is a row of the menu's More submenu (agentheadermenu.ts), which opens when the pointer is on its row
    const more = await polishWaitFor(h, `!!document.querySelector('[data-context-menu] [data-header-menu="more"]')`, 3000);
    if (more) {
        const row = await h.ev(`(() => {
            const r = document.querySelector('[data-context-menu] [data-header-menu="more"]')?.getBoundingClientRect();
            return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
        })()`);
        if (row != null) {
            await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: row.x - 6, y: row.y });
            await h.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: row.x, y: row.y });
        }
    }
    return polishWaitFor(h, `${HAND_MENU_ITEM} != null`, 3000);
};
const handCloseMenu = async (h) => {
    for (const type of ["keyDown", "keyUp"]) {
        await h.cdp("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    }
};
const HAND_READ = `(() => {
    const pill = ${HAND_PILL};
    const item = ${HAND_MENU_ITEM};
    return {
        header: ${HAND_HEADER} != null,
        pill: pill != null,
        pillText: (pill?.textContent || "").trim(),
        pillPressed: pill?.getAttribute("aria-pressed") ?? null,
        pillLabel: pill?.getAttribute("aria-label") ?? null,
        item: item != null,
        itemText: (item?.textContent || "").replace(/\\s+/g, " ").trim(),
    };
})()`;

const remoteHand = {
    name: "remote-hand",
    surface: "agent",
    async arrange(h) {
        const ctx = {};
        try {
            await h.goto("agent");
            await lookEval(
                h,
                handRoster([
                    {
                        id: HAND_ID,
                        name: "phone candidate",
                        project: "waveterm",
                        task: "phone candidate",
                        state: "idle",
                        agent: "claude",
                        model: "opus",
                        idleSince: Date.now() - 60_000,
                        blockId: HAND_BLOCK,
                    },
                ])
            );
            await polishWaitFor(h, `(${HAND_HEADER}?.textContent || "").includes("phone candidate")`, 8000);
            // the fixture block is not a real one: clear the start error the pane raises, as agent-header-redesign does
            await polishWaitFor(h, `!!${HAND_HEADER}?.querySelector("[data-agent-start-error]")`, 3000);
            await lookEval(
                h,
                `const { globalStore } = await mod("app/store/jotaiStore.ts");
                const { getStartErrorAtom } = await mod("app/view/agents/agentcontrollerstore.ts");
                globalStore.set(getStartErrorAtom(${JSON.stringify(HAND_BLOCK)}), undefined);
                return true;`
            );
            await handReload(h);
            await polishNap(400);
        } catch (e) {
            ctx.arrangeError = String(e?.message ?? e);
        }
        return ctx;
    },
    async assert(h, ctx) {
        const steps = [];
        const rec = (step, ok, detail) => steps.push({ step, ok, detail });
        const shot = (n) => h.shot(`cdp-shots/remote-hand-${n}.png`);

        const opened = await handOpenMore(h);
        await polishNap(200);
        await shot("1-more-menu");
        const idle = await h.ev(HAND_READ);
        rec(
            "1. a plain claude agent's header has no On phone pill, and its More menu offers Hand to phone",
            ctx.arrangeError == null && opened && idle.header && !idle.pill && idle.itemText.startsWith("Hand to phone"),
            ctx.arrangeError ?? JSON.stringify(idle)
        );
        await handCloseMenu(h);

        await handStatus(h, { on: true, tunnel: "up", subscriptions: 0, hostname: "arc.example.com", handed: [HAND_ID] });
        await polishWaitFor(h, `${HAND_PILL} != null`, 3000);
        await polishNap(300);
        await shot("2-on-phone");
        const handed = await h.ev(HAND_READ);
        const reopened = await handOpenMore(h);
        const handedMenu = await h.ev(HAND_READ);
        await handCloseMenu(h);
        rec(
            "2. handed over: the header shows On phone · Take back (the icon alone in a narrow header), pressed, and More offers Take back from the phone",
            handed.pill && ["On phone · Take back", ""].includes(handed.pillText) && handed.pillLabel === "Take back from the phone" && handed.pillPressed === "true" && reopened && handedMenu.itemText.startsWith("Take back from the phone"),
            JSON.stringify({ handed, menu: handedMenu.itemText })
        );

        await handReload(h);
        await polishWaitFor(h, `${HAND_PILL} == null`, 3000);
        await handOpenMore(h);
        await h.ev(`${HAND_MENU_ITEM}?.click()`);
        const toasted = await polishWaitFor(h, `${HAND_TOAST} != null`, HAND_REFUSE_MS);
        await polishNap(300);
        await shot("3-refused");
        const toast = await h.ev(`(${HAND_TOAST}?.textContent || "").trim()`);
        const after = await h.ev(HAND_READ);
        rec(
            "3. the real hand-over refuses: an error toast says why, and no On phone pill shows",
            toasted && toast.length > "Couldn't hand the agent to the phone".length && !after.pill,
            JSON.stringify({ toasted, toast, ...after })
        );
        return steps;
    },
    async teardown(h) {
        await handCloseMenu(h).catch(() => {});
        await handReload(h).catch(() => {});
        await lookEval(h, handRoster(null)).catch(() => {});
        await h.goto("cockpit");
    },
};

export default function remoteScenarios(kit) {
    ({ lookEval, polishNap, polishWaitFor } = kit);
    return [remoteSwitchScenario, remotePhone, remotePhoneNew, remotePhoneStream, remoteChatSteps, remotePhoneFiles, remotePhoneMachines, remoteHand];
}
