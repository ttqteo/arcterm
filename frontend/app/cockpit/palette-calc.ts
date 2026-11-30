// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The palette's calculator: typed text that is plain arithmetic ("216+50") gets its answer as the first
// row in All. A small recursive-descent parser, never eval. "." is the decimal point and "," a thousands
// separator that is dropped; x × * multiply, ÷ / divide, ^ raises, a trailing % divides by 100.
//
// Text with no operator is not a sum ("216", "(5)", "-3"), and neither is anything that fails to parse
// ("1.13.0", "fix 2+2"), so a goal or a name never turns into a number by accident.

export interface CalcResult {
    value: number;
    text: string; // what Copy puts on the clipboard: plain digits, "." decimal, no grouping
    display: string; // what the row shows: grouped with ","
}

type Tok = { t: "num"; v: number } | { t: "op"; v: string };

// a bare date reads as subtraction; it is far more likely a date than a sum
const DATE_RE = /^\d{4}-\d{1,2}-\d{1,2}$/;

function tokenize(src: string): Tok[] | null {
    const s = src.replace(/,/g, "");
    const out: Tok[] = [];
    let i = 0;
    while (i < s.length) {
        const c = s[i];
        if (c === " " || c === "\t") {
            i++;
            continue;
        }
        const num = /^(\d+(\.\d*)?|\.\d+)/.exec(s.slice(i));
        if (num) {
            out.push({ t: "num", v: parseFloat(num[0]) });
            i += num[0].length;
            continue;
        }
        const op =
            { x: "*", X: "*", "×": "*", "*": "*", "÷": "/", "/": "/", "+": "+", "-": "-", "−": "-" }[c] ??
            ("%^()".includes(c) ? c : null);
        if (op == null) {
            return null;
        }
        out.push({ t: "op", v: op });
        i++;
    }
    return out;
}

class Parser {
    private i = 0;
    operated = false; // saw a binary operator, ^ or %: what makes it a calculation

    constructor(private toks: Tok[]) {}

    done(): boolean {
        return this.i === this.toks.length;
    }

    private peekOp(): string | null {
        const tk = this.toks[this.i];
        return tk?.t === "op" ? tk.v : null;
    }

    // expr = term (("+" | "-") term)*
    expr(): number | null {
        let left = this.term();
        while (left != null) {
            const op = this.peekOp();
            if (op !== "+" && op !== "-") {
                break;
            }
            this.i++;
            this.operated = true;
            const right = this.term();
            if (right == null) {
                return null;
            }
            left = op === "+" ? left + right : left - right;
        }
        return left;
    }

    // term = unary (("*" | "/") unary)*
    private term(): number | null {
        let left = this.unary();
        while (left != null) {
            const op = this.peekOp();
            if (op !== "*" && op !== "/") {
                break;
            }
            this.i++;
            this.operated = true;
            const right = this.unary();
            if (right == null) {
                return null;
            }
            left = op === "*" ? left * right : left / right;
        }
        return left;
    }

    // unary = ("-" | "+") unary | power; so -2^2 is -4, as on paper
    private unary(): number | null {
        const op = this.peekOp();
        if (op === "-" || op === "+") {
            this.i++;
            const v = this.unary();
            return v == null ? null : op === "-" ? -v : v;
        }
        return this.power();
    }

    // power = postfix ("^" unary)?; right-associative, 2^3^2 is 2^9
    private power(): number | null {
        const base = this.postfix();
        if (base == null || this.peekOp() !== "^") {
            return base;
        }
        this.i++;
        this.operated = true;
        const exp = this.unary();
        return exp == null ? null : Math.pow(base, exp);
    }

    // postfix = primary "%"*
    private postfix(): number | null {
        let v = this.primary();
        while (v != null && this.peekOp() === "%") {
            this.i++;
            this.operated = true;
            v = v / 100;
        }
        return v;
    }

    // primary = number | "(" expr ")"
    private primary(): number | null {
        const tk = this.toks[this.i];
        if (tk == null) {
            return null;
        }
        if (tk.t === "num") {
            this.i++;
            return tk.v;
        }
        if (tk.v !== "(") {
            return null;
        }
        this.i++;
        const v = this.expr();
        if (v == null || this.peekOp() !== ")") {
            return null;
        }
        this.i++;
        return v;
    }
}

// 12 significant digits hides float noise (0.1+0.2) and keeps every integer a person would type
function tidy(v: number): number {
    const r = Number(v.toPrecision(12));
    return Object.is(r, -0) ? 0 : r;
}

export function evalCalc(query: string): CalcResult | null {
    const q = query.trim();
    if (q === "" || DATE_RE.test(q)) {
        return null;
    }
    const toks = tokenize(q);
    if (toks == null || toks.length === 0) {
        return null;
    }
    const p = new Parser(toks);
    const raw = p.expr();
    if (raw == null || !p.done() || !p.operated || !Number.isFinite(raw)) {
        return null;
    }
    const value = tidy(raw);
    // String() is plain digits between 1e-7 and 1e21 and exponent form outside, which grouping would spoil
    const text = String(value);
    const display = text.includes("e") ? text : value.toLocaleString("en-US", { maximumFractionDigits: 12 });
    return { value, text, display };
}
