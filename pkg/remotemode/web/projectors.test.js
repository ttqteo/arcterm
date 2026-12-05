import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { projectorsBuildOptions } from "../../../scripts/sync-remote-web.mjs";
import * as projectors from "./static/projectors.js";
import { chatItemsFor, projectFor } from "./static/projectors.js";

const COMMITTED = new URL("./static/projectors.js", import.meta.url);
const TASKFILE = new URL("../../../Taskfile.yml", import.meta.url);
const L = JSON.stringify;

const CLAUDE_LINES = [
    L({ type: "user", message: { role: "user", content: "fix the bug" } }),
    L({ type: "assistant", message: { content: [{ type: "text", text: "done" }] } }),
];
const PI_LINES = [
    L({ type: "session", version: 3, id: "s1", cwd: "/repo" }),
    L({ type: "message", id: "u", parentId: null, message: { role: "user", content: "fix the bug" } }),
    L({
        type: "message",
        id: "a",
        parentId: "u",
        message: { role: "assistant", content: [{ type: "text", text: "done" }] },
    }),
];

// What the phone page cannot load: the UI frameworks, the Tauri bridge and the cockpit's stores.
const HEAVY_PACKAGES = ["react", "react-dom", "jotai", "motion", "lucide-react"];
const STORE_DIR = "frontend/app/store/";

// "node_modules/@scope/name/x.js" is "@scope/name", "node_modules/name/x.js" is "name"; the last node_modules
// segment wins, so a nested copy reads as its own package.
function packageOf(path) {
    const at = path.lastIndexOf("node_modules/");
    if (at < 0) {
        return null;
    }
    const [first, second] = path.slice(at + "node_modules/".length).split("/");
    return first.startsWith("@") ? `${first}/${second}` : first;
}

// why a metafile input may not be in the phone bundle, or null
function heavyReason(path) {
    const pkg = packageOf(path);
    if (pkg && (HEAVY_PACKAGES.includes(pkg) || pkg.startsWith("@tauri-apps/"))) {
        return `package ${pkg}`;
    }
    if (path.startsWith(STORE_DIR)) {
        return `${STORE_DIR}`;
    }
    return null;
}

// the shortest import chain from the entry to the first input that `reason` flags, as "a -> b -> c", or null
function heavyChain(metafile, entry) {
    const { inputs } = metafile;
    const parent = new Map([[entry, null]]);
    const queue = [entry];
    while (queue.length) {
        const path = queue.shift();
        const reason = heavyReason(path);
        if (reason) {
            const chain = [];
            for (let at = path; at !== null; at = parent.get(at)) {
                chain.unshift(at);
            }
            return `${reason}: ${chain.join(" -> ")}`;
        }
        for (const imp of inputs[path]?.imports ?? []) {
            if (!parent.has(imp.path)) {
                parent.set(imp.path, path);
                queue.push(imp.path);
            }
        }
    }
    return null;
}

async function projectorsMetafile() {
    const options = projectorsBuildOptions();
    const out = await build({ ...options, write: false, metafile: true });
    return { metafile: out.metafile, entry: options.entryPoints[0] };
}

describe("projectors bundle", () => {
    it("the committed bundle is current", async () => {
        const out = await build({ ...projectorsBuildOptions(), write: false });
        expect(out.outputFiles).toHaveLength(1);
        expect(out.outputFiles[0].text).toBe(readFileSync(COMMITTED, "utf8"));
    });

    // The phone page runs the bundle with no React, no jotai and no Tauri: a desk change that pulls one into
    // chatmodel.ts's graph would ship a phone page that dies on load, so name the chain that did it.
    it("holds no UI framework, Tauri bridge or cockpit store", async () => {
        const { metafile, entry } = await projectorsMetafile();
        expect(Object.keys(metafile.inputs)).toContain(entry);
        expect(heavyChain(metafile, entry)).toBeNull();
        // and no heavy input hides outside the entry's import graph either
        expect(Object.keys(metafile.inputs).filter((p) => heavyReason(p))).toEqual([]);
    });

    it("sync:remoteweb lists every bundled module of the repo as a source", async () => {
        const { metafile } = await projectorsMetafile();
        const sources = parse(readFileSync(TASKFILE, "utf8")).tasks["sync:remoteweb"].sources;
        const inRepo = Object.keys(metafile.inputs).filter((p) => !p.includes("node_modules/") && !p.startsWith(".."));
        expect(inRepo.length).toBeGreaterThan(1);
        expect(inRepo.filter((p) => !sources.includes(p))).toEqual([]);
    });

    it("projects claude and pi lines", () => {
        const claude = projectFor("claude", CLAUDE_LINES);
        expect(claude.map((e) => e.kind)).toEqual(["user", "message"]);
        expect(claude[0].text).toBe("fix the bug");
        expect(claude[1].text).toBe("done");

        const pi = projectFor("pi", PI_LINES);
        expect(pi.map((e) => e.kind)).toEqual(["user", "message"]);
        expect(pi[1].text).toBe("done");
    });

    it("builds the desk's chat items for a claude and a pi transcript", () => {
        for (const [runtime, lines] of [
            ["claude", CLAUDE_LINES],
            ["pi", PI_LINES],
        ]) {
            const { entries, items } = chatItemsFor(runtime, lines);
            expect(entries).toEqual(projectFor(runtime, lines));
            expect(items.map((i) => i.kind)).toEqual(["you", "agent"]);
        }
    });

    it("exports the step helpers the phone draws from", () => {
        for (const name of ["groupCompact", "stepRows", "foldOf", "stepOf", "stepSummary", "stretchTime"]) {
            expect(typeof projectors[name], name).toBe("function");
        }
    });

    // the bundle is arcterm's projector: images as data URLs, and a queued prompt as a plain user entry (the
    // phone page reads neither images nor a queued flag)
    it("projects pasted images and queued messages for the phone page", () => {
        const png = { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBOR" } };
        const out = projectFor("claude", [
            L({ type: "user", message: { content: [{ type: "text", text: "look [Image #1]" }, png] } }),
            L({
                type: "attachment",
                attachment: { type: "queued_command", commandMode: "prompt", prompt: "land them" },
            }),
        ]);
        expect(out[0].images).toEqual(["data:image/png;base64,iVBOR"]);
        expect(out[1]).toMatchObject({ kind: "user", text: "land them" });
    });

    it("an unknown runtime gives no entries", () => {
        expect(projectFor("codex", [L({ type: "user", message: { content: "hi" } })])).toEqual([]);
        expect(projectFor("", [])).toEqual([]);
        expect(chatItemsFor("codex", [L({ type: "user", message: { content: "hi" } })])).toEqual({
            entries: [],
            items: [],
        });
    });
});
