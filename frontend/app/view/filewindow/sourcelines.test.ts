import { describe, expect, it } from "vitest";
import { sourceLines } from "./sourcelines";

const text = (line: { t: string }[]) => line.map((tk) => tk.t).join("");

describe("sourceLines", () => {
    it("colours a .ts file by its grammar", () => {
        const lines = sourceLines("const answer = 42; // done\nexport function f() {}\n", "src/a.ts");
        expect(lines.map(text)).toEqual(["const answer = 42; // done", "export function f() {}"]);
        const classes = new Set(lines.flat().map((tk) => tk.cls));
        expect(classes.has("text-syntax-keyword")).toBe(true);
        expect(classes.has("text-syntax-number")).toBe(true);
        expect(classes.has("text-syntax-comment")).toBe(true);
        expect(lines[0].length).toBeGreaterThan(1);
    });

    it("reads the language from the extension, any case, and a few file names", () => {
        const py = sourceLines("def f():\n    return 1\n", "tool/run.PY");
        expect(py[0].some((tk) => tk.t === "def" && tk.cls === "text-syntax-keyword")).toBe(true);
        const sh = sourceLines("echo hi\n", ".bashrc");
        expect(sh[0].length).toBeGreaterThan(0);
        expect(text(sh[0])).toBe("echo hi");
    });

    it("finds a grammar for the usual extensions", () => {
        const samples: [string, string][] = [
            ["a.tsx", "const a = <div>1</div>;"],
            ["a.js", "const a = 1;"],
            ["a.go", "func main() { return }"],
            ["a.rs", "fn main() { let a = 1; }"],
            ["a.py", "def f(): return 1"],
            ["a.sh", "if true; then echo 1; fi"],
            ["a.yml", "key: 'value'"],
            ["a.json", '{"a": 1}'],
            ["a.css", "a { color: red; }"],
            ["a.html", "<p class='x'>hi</p>"],
            ["a.md", "# Title"],
            ["a.toml", "[table]\nkey = 1"],
        ];
        for (const [path, code] of samples) {
            const coloured = sourceLines(code, path)
                .flat()
                .some((tk) => tk.cls !== "text-syntax-ident");
            expect(coloured, path).toBe(true);
        }
    });

    it("splits \\r\\n lines as \\n, with no \\r left in a token", () => {
        const crlf = sourceLines("const a = 1;\r\nconst b = 2;\r\n", "x.ts");
        const lf = sourceLines("const a = 1;\nconst b = 2;\n", "x.ts");
        expect(crlf).toEqual(lf);
        expect(crlf.flat().some((tk) => tk.t.includes("\r"))).toBe(false);
        expect(crlf).toHaveLength(2);
    });

    it("keeps a blank line a line, and drops only the empty line after the last newline", () => {
        const lines = sourceLines("a\n\nb\n", "x.ts");
        expect(lines).toHaveLength(3);
        // a blank line still holds a token, so its row keeps its height
        expect(lines[1].length).toBe(1);
        expect(sourceLines("a\n\n\n", "x.ts")).toHaveLength(3);
        expect(sourceLines("a", "x.ts")).toHaveLength(1);
        expect(sourceLines("", "x.ts")).toHaveLength(1);
    });

    it("leaves a file past 300 KB plain: one token a line", () => {
        const row = "const value = 'text'; // a comment to colour\n";
        const big = row.repeat(Math.ceil((400 * 1024) / row.length));
        expect(big.length).toBeGreaterThan(400 * 1024);
        const lines = sourceLines(big, "big.ts");
        expect(lines).toHaveLength(Math.ceil((400 * 1024) / row.length));
        expect(lines.every((l) => l.length === 1)).toBe(true);
        expect(text(lines[0])).toBe(row.trimEnd());
        expect(lines[0][0].cls).not.toMatch(/keyword|string|number|comment/);
        // a plain CRLF file splits the same way
        expect(sourceLines(big.replace(/\n/g, "\r\n"), "big.ts")).toEqual(lines);
    });

    it("colours a file right under the limit", () => {
        const row = "const value = 1;\n";
        const lines = sourceLines(row.repeat(Math.floor((300 * 1024) / row.length)), "ok.ts");
        expect(lines[0].length).toBeGreaterThan(1);
    });

    it("shows a text file with no grammar as plain lines", () => {
        for (const path of ["notes.txt", "run.log", "LICENSE"]) {
            const lines = sourceLines('He said "no" 3 times\nsecond\n', path);
            expect(lines.map(text), path).toEqual(['He said "no" 3 times', "second"]);
            expect(
                lines.every((l) => l.length === 1),
                path
            ).toBe(true);
        }
    });
});
