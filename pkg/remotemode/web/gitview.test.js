import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { gitviewBuildOptions } from "../../../scripts/sync-remote-web.mjs";

const TASKFILE = new URL("../../../Taskfile.yml", import.meta.url);

it("the committed git parsers bundle is current, and sync:remoteweb lists its modules as sources", async () => {
    const out = await build({ ...gitviewBuildOptions(), write: false, metafile: true });
    expect(out.outputFiles).toHaveLength(1);
    expect(out.outputFiles[0].text).toBe(readFileSync(new URL("./static/gitview.js", import.meta.url), "utf8"));
    const sources = parse(readFileSync(TASKFILE, "utf8")).tasks["sync:remoteweb"].sources;
    const inputs = Object.keys(out.metafile.inputs);
    // the page's parsers are the desk's plain modules: a package here would be one the phone never needed
    expect(inputs.length).toBeGreaterThan(1);
    expect(inputs.filter((p) => !sources.includes(p))).toEqual([]);
});
