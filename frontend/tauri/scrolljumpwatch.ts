// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Logs to waveapp.log each time a scroller jumps far without the reader moving it (no wheel, scroll key, touch or held
// pointer), with what most likely moved it: the last scrollTop / scrollTo / scrollBy on it, or scrollIntoView / focus on
// something inside it, with that call's stack; or, with no call, how the content's height changed (a clamp, or
// something above the view growing). Chat, Board and other surfaces were seen jumping up now and then (2026-12-08) with
// nothing in the log to say why; the packaged build has no CDP to watch it.

// a scroll is the reader's for this long after their wheel, scroll key or touch
const INPUT_GRACE_MS = 600;
// scroll events closer than this belong to one movement (a smooth scroll): the jump is measured from where it began
const EPISODE_GAP_MS = 400;
// a call this long before the jump may have caused it
const CALL_WINDOW_MS = 1500;
// a jump smaller than this, or than 3/4 of the view, is not logged
const MIN_JUMP_PX = 300;
// a launch writes at most this many lines
const MAX_LINES = 200;
const STACK_FRAMES = 6;
const RING = 16;

const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

/** Pure: whether a key press scrolls the view itself. */
export function isScrollKey(key: string): boolean {
    return SCROLL_KEYS.has(key);
}

/** Pure: whether a move from `from` to `to` in a view `view` px tall is far enough to log. */
export function isJump(from: number, to: number, view: number): boolean {
    return Math.abs(to - from) >= Math.max(MIN_JUMP_PX, view * 0.75);
}

/** Pure: whether a move down to `to` ends at the end of content `height` px tall: a view following its tail as it grows
 *  (a streaming reply), not a jump. */
export function followsTail(from: number, to: number, height: number, view: number): boolean {
    return to > from && height - to - view <= 8;
}

export interface JumpCause {
    what: string; // scrollTop=, scrollTo, scrollBy, scrollIntoView, focus
    target: string; // the element it was called on
    ago: number; // ms before the jump
    stack: string;
}

export interface JumpInfo {
    scroller: string;
    from: number;
    to: number;
    view: number;
    heightFrom: number;
    heightTo: number;
    cause: JumpCause | null;
    click: { target: string; ago: number } | null; // the last pointer release, if recent
}

/** Pure: the waveapp.log line for one jump. */
export function formatJump(j: JumpInfo): string {
    const d = Math.round(j.to - j.from);
    const parts = [
        `[scroll-jump] ${j.scroller} ${Math.round(j.from)}→${Math.round(j.to)} (${d > 0 ? "+" : ""}${d}px, view ${Math.round(j.view)}px, content ${Math.round(j.heightFrom)}→${Math.round(j.heightTo)}px)`,
    ];
    if (j.cause != null) {
        parts.push(`by ${j.cause.what} on ${j.cause.target} ${Math.round(j.cause.ago)}ms before`);
    } else if (j.heightTo !== j.heightFrom) {
        parts.push(`no call: content ${j.heightTo < j.heightFrom ? "shrank" : "grew"}`);
    } else {
        parts.push("no call seen");
    }
    if (j.click != null) {
        parts.push(`| click on ${j.click.target} ${Math.round(j.click.ago)}ms before`);
    }
    if (j.cause?.stack) {
        parts.push(`| ${j.cause.stack}`);
    }
    return parts.join(" ");
}

// the watcher's own frames on top of every stack it keeps: note / noteOwn, then the wrapper that called it (the bundle
// renames this file, so they are told by place, not name)
const OWN_FRAMES = 2;

/** Pure: the frames of an Error's stack that matter, the watcher's own two dropped, joined on one line. */
export function shortStack(stack: string | undefined): string {
    if (!stack) {
        return "";
    }
    return stack
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.startsWith("at "))
        .slice(OWN_FRAMES, OWN_FRAMES + STACK_FRAMES)
        .map((l) => l.slice(3).replace(/\(?(?:https?|tauri):\/\/[^/]+\//, "("))
        .join(" < ");
}

function describe(el: Element | null): string {
    if (el == null) {
        return "?";
    }
    const own = (e: Element) => {
        let s = e.tagName.toLowerCase();
        if (e.id) {
            s += `#${e.id}`;
        }
        for (const a of Array.from(e.attributes)) {
            if (a.name.startsWith("data-") || a.name === "role") {
                s += `[${a.name}${a.value && a.value.length <= 24 ? `=${a.value}` : ""}]`;
            }
        }
        const cls = typeof e.className === "string" ? e.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
        return cls ? `${s}.${cls}` : s;
    };
    // the nearest ancestor naming itself with a data- attribute says where in the app the element is
    let up = el.parentElement;
    while (up != null && !Array.from(up.attributes).some((a) => a.name.startsWith("data-"))) {
        up = up.parentElement;
    }
    return up != null ? `${own(el)} in ${own(up)}` : own(el);
}

type Call = { what: string; el: Element; at: number; err: Error };

/** Watches every scroller in the page from now on, writing each unexplained jump to `log`, up to MAX_LINES a launch. */
export function installScrollJumpWatch(log: (msg: string) => void): void {
    if (typeof window === "undefined" || typeof Element === "undefined") {
        return;
    }
    let lines = 0;
    let lastInput = -Infinity;
    let held = false;
    let lastClick: { el: Element | null; at: number } | null = null;
    // calls that move what contains their element (scrollIntoView, focus), newest last
    const ring: Call[] = [];
    // the last call that set a scroller's own position
    const own = new WeakMap<Element, Call>();
    // a scroller's position where its current movement began, and when it last moved. An Error is cheap to make: V8
    // formats its stack only when it is read
    const state = new WeakMap<
        Element,
        { rest: number; restHeight: number; last: number; lastHeight: number; at: number }
    >();

    const note = (what: string, el: Element) => {
        const call = { what, el, at: performance.now(), err: new Error() };
        ring.push(call);
        if (ring.length > RING) {
            ring.shift();
        }
    };
    const noteOwn = (what: string, el: Element) => {
        own.set(el, { what, el, at: performance.now(), err: new Error() });
    };

    const EP = Element.prototype;
    const HP = HTMLElement.prototype;
    const intoView = EP.scrollIntoView;
    EP.scrollIntoView = function (this: Element, ...args: any[]) {
        note("scrollIntoView", this);
        return (intoView as any).apply(this, args);
    };
    const focus = HP.focus;
    HP.focus = function (this: HTMLElement, opts?: FocusOptions) {
        if (opts?.preventScroll !== true) {
            note("focus", this);
        }
        return focus.call(this, opts);
    };
    for (const name of ["scrollTo", "scrollBy"] as const) {
        const orig = EP[name] as (...a: any[]) => void;
        (EP as any)[name] = function (this: Element, ...args: any[]) {
            noteOwn(name, this);
            return orig.apply(this, args);
        };
    }
    const topDesc = Object.getOwnPropertyDescriptor(EP, "scrollTop");
    if (topDesc?.set != null && topDesc.get != null) {
        const set = topDesc.set;
        Object.defineProperty(EP, "scrollTop", {
            ...topDesc,
            set(this: Element, v: number) {
                noteOwn("scrollTop=", this);
                set.call(this, v);
            },
        });
    }

    const input = () => {
        lastInput = performance.now();
    };
    window.addEventListener("wheel", input, { capture: true, passive: true });
    window.addEventListener("touchmove", input, { capture: true, passive: true });
    window.addEventListener(
        "keydown",
        (e) => {
            if (isScrollKey(e.key)) {
                input();
            }
        },
        { capture: true, passive: true }
    );
    window.addEventListener("pointerdown", () => (held = true), { capture: true, passive: true });
    window.addEventListener(
        "pointerup",
        (e) => {
            held = false;
            input(); // a scrollbar drag or a selection's autoscroll ends here
            lastClick = { el: e.target instanceof Element ? e.target : null, at: performance.now() };
        },
        { capture: true, passive: true }
    );

    const cause = (scroller: Element, now: number): JumpCause | null => {
        const mine = own.get(scroller);
        let best: Call | null = mine != null && now - mine.at <= CALL_WINDOW_MS ? mine : null;
        for (let i = ring.length - 1; i >= 0; i--) {
            const c = ring[i];
            if (now - c.at > CALL_WINDOW_MS) {
                break;
            }
            if (c.el !== scroller && scroller.contains(c.el) && (best == null || c.at > best.at)) {
                best = c;
                break;
            }
        }
        return best == null
            ? null
            : { what: best.what, target: describe(best.el), ago: now - best.at, stack: shortStack(best.err.stack) };
    };

    const onScroll = (e: Event) => {
        if (lines >= MAX_LINES) {
            return;
        }
        const t = e.target;
        const el = t instanceof Element ? t : (document.scrollingElement ?? null);
        // a terminal scrolls its own buffer as programs write to it
        if (el == null || el.closest(".xterm") != null) {
            return;
        }
        const now = performance.now();
        const top = el.scrollTop;
        const height = el.scrollHeight;
        const s = state.get(el);
        if (s == null) {
            // a scroller's first move is measured from its top: a view that opens on a place above its end (Chat's kept
            // place, its unread turns) is logged with the call that put it there; one that opens at its end follows
            // its tail and is not
            state.set(el, { rest: 0, restHeight: height, last: 0, lastHeight: height, at: -Infinity });
            return onScroll(e);
        }
        // a new movement starts where the last one came to rest
        if (now - s.at > EPISODE_GAP_MS) {
            s.rest = s.last;
            s.restHeight = s.lastHeight;
        }
        s.last = top;
        s.lastHeight = height;
        s.at = now;
        if (held || now - lastInput <= INPUT_GRACE_MS || followsTail(s.rest, top, height, el.clientHeight)) {
            s.rest = top;
            s.restHeight = height;
            return;
        }
        if (!isJump(s.rest, top, el.clientHeight)) {
            return;
        }
        const click = lastClick != null && now - lastClick.at <= CALL_WINDOW_MS ? lastClick : null;
        log(
            formatJump({
                scroller: describe(el),
                from: s.rest,
                to: top,
                view: el.clientHeight,
                heightFrom: s.restHeight,
                heightTo: height,
                cause: cause(el, now),
                click: click == null ? null : { target: describe(click.el), ago: now - click.at },
            })
        );
        s.rest = top;
        s.restHeight = height;
        if (++lines >= MAX_LINES) {
            log(`[scroll-jump] ${MAX_LINES} jumps logged, no more this launch`);
        }
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
}
