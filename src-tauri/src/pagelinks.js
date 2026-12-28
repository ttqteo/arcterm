// Runs at document start in every frame of the main window (main.rs), and acts only in an agent's page frame, named
// arc-page-<agentId>: a clicked link to an outside address opens in the default browser and the page stays where it is.
// The CSP's frame-src would only show a blocked page there, and WebKit checks it before the host is asked about the
// navigation, so the host never hears such a click. window.open reaches main.rs's on_new_window, which cannot tell who
// asked, so the script also keeps the page from opening a window with no click or key in it.
/* global window, document, navigator, URL, addEventListener, removeEventListener, queueMicrotask */
(() => {
    // the cockpit's own page and a frame nested in a page or an app are not a page frame, whatever their name
    if (window === window.top || window.parent !== window.top || !window.name.startsWith("arc-page-")) {
        return;
    }
    const own = ["localhost", "127.0.0.1"];
    // a WebKit too old to say (before macOS 13.3) reads as active
    const noClick = () => navigator.userActivation?.isActive === false;
    const linkOf = (e) => e.composedPath().find((el) => el.localName === "a" || el.localName === "area");
    // where a link goes: an SVG link's own href is no string, and it has no protocol or hostname
    const addressOf = (link) => {
        if (typeof link?.href === "string") {
            return link;
        }
        try {
            return new URL(link.href.baseVal, document.baseURI);
        } catch {
            return null;
        }
    };
    const nativeOpen = window.open.bind(window);
    // as a browser's popup blocker does; _self, _parent and _top open no new window
    window.open = (...args) => (!noClick() || /^_(self|parent|top)$/i.test(args[1]) ? nativeOpen(...args) : null);
    const open = (e) => {
        if (!e.isTrusted || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) {
            return;
        }
        const to = addressOf(linkOf(e));
        const outside = to?.protocol === "https:" || (to?.protocol === "http:" && !own.includes(to.hostname));
        if (outside) {
            e.preventDefault();
            nativeOpen(to.href);
        }
    };
    // added during the capture pass, so it runs after every handler the page has, those on window included
    addEventListener(
        "click",
        (event) => {
            // a script's own click on a new-tab link opens a window as window.open does
            // (the attribute: an SVG link's own target is no string)
            if (!event.isTrusted && noClick() && linkOf(event)?.getAttribute("target")?.toLowerCase() === "_blank") {
                event.preventDefault();
            }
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
