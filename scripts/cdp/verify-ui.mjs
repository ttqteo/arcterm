// `task verify:ui -- [--live] [scenario...]`. By default the scenarios run on an app of their own, started by
// final-verify.mjs from this tree: its own store, vault and ports, no hooks or skills installed. The main dev app
// (`task dev`) shares the person's vault, so a scenario that creates initiatives or writes notes showed them in the
// installed arcterm while it ran, and left them there when a teardown broke. --live (or CDP_PORT, which names an app)
// attaches to an app already running instead (verify.mjs): quicker while iterating on one scenario, and what
// motion-trace.mjs watches beside it.
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

// The script to run, its arguments and the env to add, for args as given after `--` and the caller's env.
export function verifyUiPlan(args, env = process.env) {
    const live = args.includes("--live") || Boolean(env.CDP_PORT);
    const rest = args.filter((a) => a !== "--live");
    const extra = {};
    // the agent's Verify tile offers the command it was run with again: the task, not the script it chose
    if (!env.ARC_VERIFY_COMMAND) {
        extra.ARC_VERIFY_COMMAND = `task verify:ui${args.length ? ` -- ${args.join(" ")}` : ""}`;
    }
    return { script: live ? "verify.mjs" : "final-verify.mjs", args: rest, env: extra, live };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const plan = verifyUiPlan(process.argv.slice(2));
    if (!plan.live) {
        console.log("on an app of its own (final-verify), ~90 s to boot; --live attaches to the running dev app");
    }
    const script = fileURLToPath(new URL(plan.script, import.meta.url));
    // node 20 has no global WebSocket without the flag (attach.mjs, motion-trace.mjs); later nodes take it as a no-op
    const child = spawn(process.execPath, ["--experimental-websocket", script, ...plan.args], {
        stdio: "inherit",
        env: { ...process.env, ...plan.env },
    });
    // a Ctrl+C reaches the child through the console; final-verify's watchdog stops its dev app if the child dies
    child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
}
