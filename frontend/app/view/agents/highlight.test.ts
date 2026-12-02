import { describe, expect, it } from "vitest";
import { highlightCode, highlightLine, isPlainLang } from "./highlight";

describe("highlightLine", () => {
    it("classifies keyword, ident, punctuation and string", () => {
        expect(highlightLine('const x = "hi";')).toEqual([
            { t: "const", cls: "text-syntax-keyword" },
            { t: " ", cls: "text-syntax-ident" },
            { t: "x", cls: "text-syntax-ident" },
            { t: " ", cls: "text-syntax-ident" },
            { t: "=", cls: "text-syntax-punct" },
            { t: " ", cls: "text-syntax-ident" },
            { t: '"hi"', cls: "text-syntax-string" },
            { t: ";", cls: "text-syntax-punct" },
        ]);
    });

    it("classifies numbers and line comments", () => {
        expect(highlightLine("return 42; // done")).toEqual([
            { t: "return", cls: "text-syntax-keyword" },
            { t: " ", cls: "text-syntax-ident" },
            { t: "42", cls: "text-syntax-number" },
            { t: ";", cls: "text-syntax-punct" },
            { t: " ", cls: "text-syntax-ident" },
            { t: "// done", cls: "text-syntax-comment" },
        ]);
    });

    it("never returns an empty token list (blank line yields one space)", () => {
        expect(highlightLine("")).toEqual([{ t: " ", cls: "text-syntax-ident" }]);
    });

    it("keeps a word with non-ASCII letters whole, not split into punctuation", () => {
        expect(highlightLine("Kiểm tra")).toEqual([
            { t: "Kiểm", cls: "text-syntax-ident" },
            { t: " ", cls: "text-syntax-ident" },
            { t: "tra", cls: "text-syntax-ident" },
        ]);
    });

    it("never drops a character (a digit glued to a letter used to vanish)", () => {
        for (const line of ["0x1F", "1st pass", "Ưu tiên 2: §res-why → L381"]) {
            expect(
                highlightLine(line)
                    .map((tk) => tk.t)
                    .join("")
            ).toBe(line);
        }
    });
});

describe("isPlainLang", () => {
    it("treats an untagged fence and the prose languages as plain text", () => {
        for (const lang of [undefined, "", "text", "txt", "plain", "plaintext", "md", "markdown", "Markdown"]) {
            expect(isPlainLang(lang), String(lang)).toBe(true);
        }
    });

    it("highlights a tagged code language", () => {
        for (const lang of ["ts", "go", "bash", "json"]) {
            expect(isPlainLang(lang), lang).toBe(false);
        }
    });
});

describe("highlightCode", () => {
    const cls = (line: { t: string; cls: string }[], t: string) => line.find((tk) => tk.t === t)?.cls;

    it("colours Python by its grammar: def, a docstring across lines, a # comment, a call", () => {
        const code = 'def f(x):\n    """one\n    two"""\n    return g(x)  # done';
        const lines = highlightCode(code, "python");
        expect(lines).toHaveLength(4);
        expect(cls(lines[0], "def")).toBe("text-syntax-keyword");
        expect(cls(lines[0], "f")).toBe("text-syntax-function");
        expect(lines[1].some((tk) => tk.cls === "text-syntax-string" && tk.t.includes("one"))).toBe(true);
        expect(lines[2].some((tk) => tk.cls === "text-syntax-string" && tk.t.includes("two"))).toBe(true);
        expect(cls(lines[3], "g")).toBe("text-syntax-function");
        expect(cls(lines[3], "# done")).toBe("text-syntax-comment");
    });

    it("keeps every character and one token list per line", () => {
        const code = 'const a = {\n  "k": [1, 2],\n}\n\nfoo.bar(a)';
        for (const lang of ["ts", "json", "go", "nosuchlang", undefined]) {
            const lines = highlightCode(code, lang);
            expect(lines.map((l) => l.map((tk) => tk.t).join("")).join("\n"), String(lang)).toBe(
                code.replace("\n\n", "\n \n")
            );
        }
    });

    it("falls back to the line pass for a language highlight.js does not know", () => {
        expect(highlightCode("return x", "nosuchlang")).toEqual([highlightLine("return x")]);
    });
});
