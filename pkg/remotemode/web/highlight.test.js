import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { expect, it } from "vitest";
import { highlightBuildOptions } from "../../../scripts/sync-remote-web.mjs";

it("the committed highlight bundle is current", async () => {
    const out = await build({ ...highlightBuildOptions(), write: false });
    expect(out.outputFiles).toHaveLength(1);
    expect(out.outputFiles[0].text).toBe(readFileSync(new URL("./static/highlight.js", import.meta.url), "utf8"));
});
