// A dry run of the two research scenarios, with no app: every expression they hand the page is compiled, so a syntax
// slip fails here and not half way through a Final.
import { rmSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import scenarios, { seed } from "./scenarios-research-ledger.mjs";

const page = vi.hoisted(() => ({ handle: null }));
// research-window drives a second window, which it gets from attachByUrl
vi.mock("./attach.mjs", async (original) => ({ ...(await original()), attachByUrl: async () => page.handle }));

// what every read of the page answers: truthy, callable, iterable and itself under any name. Not a thenable, or
// awaiting it would never end
const ANY = new Proxy(() => {}, {
    get: (_, key) => {
        if (key === "then") return undefined;
        if (key === Symbol.toPrimitive) return () => "";
        if (key === Symbol.iterator) return function* () {};
        return ANY;
    },
    apply: () => ANY,
});

const LEDGER_STEPS = [
    "loading", "ledger", "keys", "unsigned", "pending", "entry-error", "rule-open", "rule-changed", "limit-from",
    "register-problem", "edited", "read-failed", "broken", "empty", "missing", "never", "start-refused", "checking",
    "stopped", "reported", "open-in-paper", "ignore", "ignore-failed", "stale", "board", "clean", "paper-missing",
    "failed", "many-papers", "source", "diff-switch", "narrow", "wide", "card", "card-broken", "no-card", "code", "code-side",
]; // prettier-ignore
const WINDOW_STEPS = ["window", "window-check", "window-open-in-paper"];

describe("the research scenarios", () => {
    let base;
    let ctx;
    let broken;

    beforeAll(() => {
        base = mkdtempSync(join(tmpdir(), "vrt-"));
        ctx = { ...seed(base), base, projects: [], stubFile: join(base, "stub.json") };
        broken = [];
        page.handle = {
            ev: async (expr) => {
                try {
                    new vm.Script(expr);
                } catch (e) {
                    broken.push(`${e.message}: ${expr}`);
                    throw e;
                }
                return ANY;
            },
            cdp: async () => ANY,
            rpc: async () => ANY,
            goto: async () => {},
            shot: async () => {},
            whatsnewShot: async () => {},
            close: () => {},
        };
        vi.spyOn(globalThis, "setTimeout").mockImplementation((fn) => {
            queueMicrotask(fn);
            return 0;
        });
    });

    afterAll(() => {
        vi.restoreAllMocks();
        rmSync(base, { recursive: true, force: true });
    });

    it.each([
        ["research-ledger", LEDGER_STEPS],
        ["research-window", WINDOW_STEPS],
    ])("%s compiles every expression and reaches every step", async (name, names) => {
        const scenario = scenarios({}).find((s) => s.name === name);
        const steps = await scenario.assert(page.handle, { ...ctx });

        expect(broken).toEqual([]);
        expect(steps.map((s) => s.step)).toEqual(names);
        // a step that threw never reached the expressions after the throw
        const threw = steps.flatMap((s) => s.checks.filter((c) => c.name === "the step ran to the end"));
        expect(threw).toEqual([]);
    });
});
