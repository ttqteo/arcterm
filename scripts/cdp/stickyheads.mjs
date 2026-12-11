// A check verify.mjs runs after every scenario: each sticky row that sits below the pinned prompt band (a code block's
// head, codeblock.tsx; an opened step row, chatstepsview.tsx: the ones whose inline top reads --pinned-prompt-h) must
// stick to the transcript's scroller. A box between them that clips with overflow-hidden or scrolls becomes the row's
// scroller instead, and the row then pins the band's height down inside that box, over its own first line
// (2026-12-11: a folded message opening with a code block, the btw card, the pair rows). overflow-clip clips without it.
//
// The transcript's scroller is the nearest ancestor that scrolls vertically and holds a [data-user-prompt] (the band pins
// one of those); a row with no such ancestor has no band over it and is skipped.

/** Runs in the page: the rows checked and the ones stuck to a box inside the transcript, each named by its box. */
export const STICKY_PROBE = `(() => {
    const free = (v) => v === "visible" || v === "clip";
    const name = (el) => {
        const cls = typeof el.className === "string" ? el.className.trim().split(/\\s+/).slice(0, 6).join(".") : "";
        const data = [...el.attributes].filter((a) => a.name.startsWith("data-")).map((a) => a.name).slice(0, 3);
        return el.tagName.toLowerCase() + (cls ? "." + cls : "") + (data.length ? "[" + data.join("][") + "]" : "");
    };
    const rows = [...document.querySelectorAll('[style*="--pinned-prompt-h"]')].filter(
        (el) => getComputedStyle(el).position === "sticky" && el.getClientRects().length > 0
    );
    let checked = 0;
    const bad = [];
    for (const row of rows) {
        let box = null;
        let transcript = null;
        for (let p = row.parentElement; p != null; p = p.parentElement) {
            const s = getComputedStyle(p);
            if (box == null && !(free(s.overflowX) && free(s.overflowY))) box = p;
            if ((s.overflowY === "auto" || s.overflowY === "scroll") && p.querySelector("[data-user-prompt]")) {
                transcript = p;
                break;
            }
        }
        if (transcript == null) continue;
        checked++;
        if (box !== transcript) {
            const s = getComputedStyle(box);
            bad.push({ row: name(row), box: name(box), overflow: s.overflowX + " " + s.overflowY });
        }
    }
    return { checked, bad: bad.slice(0, 5), more: Math.max(0, bad.length - 5) };
})()`;

/** The step verify.mjs adds to a scenario, or null when no sticky row sat under a transcript at its end. A row caught
 *  mid-animation (a row arriving clips with overflow-hidden while it grows) is read again once before it fails. */
export async function stickyHeadsStep(h, nap) {
    let got = await h.ev(STICKY_PROBE).catch(() => null);
    if (got != null && got.bad.length > 0) {
        await nap(800);
        got = (await h.ev(STICKY_PROBE).catch(() => null)) ?? got;
    }
    if (got == null || got.checked === 0) {
        return null;
    }
    return {
        step: `sticky rows (code heads, step rows) stick to the transcript, not to a box inside it (${got.checked} checked)`,
        ok: got.bad.length === 0,
        detail: JSON.stringify(got),
    };
}
