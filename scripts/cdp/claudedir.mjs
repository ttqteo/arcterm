// Claude Code's config dir as the app under test reads it: CLAUDE_CONFIG_DIR, else ~/.claude (pkg/wavebase ClaudeDir).
// final-verify.mjs sets CLAUDE_CONFIG_DIR to a folder of its store on both the dev app and verify.mjs, so a scenario
// that seeds a transcript or a memory for the app to scan writes it where that app looks, and the app never lists or
// resumes the person's own sessions. With --live it is unset, and both sides use ~/.claude as before.
import { homedir } from "node:os";
import { join } from "node:path";

export function claudeDir(env = process.env, home = homedir()) {
    return env.CLAUDE_CONFIG_DIR || join(home, ".claude");
}
