import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { highlightBuildOptions } from "../../../scripts/sync-remote-web.mjs";

const TASKFILE = new URL("../../../Taskfile.yml", import.meta.url);

it("the committed highlight bundle is current", async () => {
    const out = await build({ ...highlightBuildOptions(), write: false });
    expect(out.outputFiles).toHaveLength(1);
    expect(out.outputFiles[0].text).toBe(readFileSync(new URL("./static/highlight.js", import.meta.url), "utf8"));
});

it("sync:remoteweb lists every bundled module of the repo as a source", async () => {
    const { metafile } = await build({ ...highlightBuildOptions(), write: false, metafile: true });
    const sources = parse(readFileSync(TASKFILE, "utf8")).tasks["sync:remoteweb"].sources;
    const inRepo = Object.keys(metafile.inputs).filter((p) => !p.includes("node_modules/") && !p.startsWith(".."));
    expect(inRepo.length).toBeGreaterThan(1);
    expect(inRepo.filter((p) => !sources.includes(p))).toEqual([]);
});
