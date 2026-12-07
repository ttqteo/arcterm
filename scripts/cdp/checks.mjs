// A step's conditions, each with a name, so a failed step says which of them broke and what the page showed instead of
// one false over the whole state the scenario read. Pure: no CDP, no DOM.
//
//     const c = checks();
//     c.has("head", l?.head, "2 agreed · 3 open");
//     c.eq("asks", l?.asks, ["A6"]);
//     c.is("no code block left", s.code === 0, s.code);
//     rec(`${name}: …`, c.ok, s, c.list);
//
// Each check is { name, ok, want?, got? }, want and got already written as text: a JSON value, cut at SHOW_MAX
// characters, or a phrase (`contains "…"`). report.mjs prints the failed ones under a FAIL step and writes them all
// into shots.json, and the screenshot viewer's Steps drawer leads with them.

const SHOW_MAX = 160;

/** A value as the drawer prints it: JSON, cut to SHOW_MAX characters with an ellipsis. */
export function show(v) {
    let s;
    if (v === undefined) {
        s = "undefined";
    } else {
        try {
            s = JSON.stringify(v) ?? String(v);
        } catch {
            s = String(v);
        }
    }
    return s.length > SHOW_MAX ? `${s.slice(0, SHOW_MAX - 1)}…` : s;
}

function same(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
}

export function checks() {
    const list = [];
    const add = (name, ok, want, got, hasGot) => {
        const held = ok === true;
        list.push({ name, ok: held, ...(want !== undefined ? { want } : {}), ...(hasGot ? { got: show(got) } : {}) });
        return held;
    };
    return {
        /** got equals want (as JSON). */
        eq: (name, got, want) => add(name, same(got, want), show(want), got, true),
        /** got is a string that contains part. */
        has: (name, got, part) =>
            add(name, typeof got === "string" && got.includes(part), `contains ${show(part)}`, got, true),
        /** got is an array or string holding every one of parts. */
        hasAll: (name, got, parts) =>
            add(
                name,
                got != null && typeof got.includes === "function" && parts.every((p) => got.includes(p)),
                `contains ${parts.map(show).join(", ")}`,
                got,
                true
            ),
        /** any condition; got, when given, is what the drawer shows beside it. */
        is: (name, ok, ...got) => add(name, ok, undefined, got[0], got.length > 0),
        get ok() {
            return list.every((c) => c.ok);
        },
        get list() {
            return list;
        },
    };
}
