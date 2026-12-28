// Runs at document start in every frame of the main window (main.rs), and acts only in an agent's page frame, named
// arc-page-<agentId>: a clicked link to an outside address opens in the default browser and the page stays where it is.
// The CSP's frame-src would only show a blocked page there, and WebKit checks it before the host is asked about the
// navigation, so the host never hears such a click. window.open reaches main.rs's on_new_window.
/* global window, addEventListener, removeEventListener, queueMicrotask */
(() => {
    // the cockpit's own page and a frame nested in a page or an app are not a page frame, whatever their name
    if (window === window.top || window.parent !== window.top || !window.name.startsWith("arc-page-")) {
        return;
    }
    const own = ["localhost", "127.0.0.1"];
    const open = (e) => {
        if (!e.isTrusted || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) {
            return;
        }
        const link = e.composedPath().find((el) => el.localName === "a" || el.localName === "area");
        const outside = link?.protocol === "https:" || (link?.protocol === "http:" && !own.includes(link.hostname));
        if (outside) {
            e.preventDefault();
            window.open(link.href);
        }
    };
    // added during the capture pass, so it runs after every handler the page has, those on window included
    addEventListener(
        "click",
        (event) => {
            removeEventListener("click", open);
            addEventListener("click", open);
            // a click the page stops never gets back to window. The microtask runs right after the page's handler returns,
            // while the click is still being dispatched, so the link can still be read and the click still cancelled; open
            // leaves a cancelled click alone, so a link does not open twice
            for (const name of ["stopPropagation", "stopImmediatePropagation"]) {
                const stop = event[name];
                event[name] = function () {
                    stop.call(this);
                    queueMicrotask(() => open(event));
                };
            }
        },
        true
    );
})();
