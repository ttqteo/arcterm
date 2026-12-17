// jarvis-preload: the first Jarvis open after a launch draws its content at once, because the shell loads the briefing
// in the background (briefingstore.ts preloadBriefing). A reload stands in for the launch: it empties the page's
// snapshot. An observer records whether the Brief ever drew its loading blocks, which a screenshot after the open cannot
// show. Step 1 opens before the preload and must see them, so step 2's "never drawn" is a real reading.

const nap = (ms) => new Promise((r) => setTimeout(r, ms));
// BRIEFING_PRELOAD_DELAY_MS plus room for the load itself
const PRELOAD_MS = 5000 + 5000;

const WATCH = `(() => {
    window.__briefSkeleton = false;
    const look = () => {
        if (document.querySelector('[data-jarvis-brief-state="loading"]')) window.__briefSkeleton = true;
    };
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true });
    look();
})()`;

const openJarvis = async (h) => {
    await h.ev(WATCH);
    await h.goto("jarvis");
    let content = false;
    for (let waited = 0; waited < 10_000 && !content; waited += 200) {
        content = await h.ev(`document.querySelector('[data-jarvis-brief-columns]') != null`);
        if (!content) await nap(200);
    }
    return { content, skeleton: await h.ev(`window.__briefSkeleton`) };
};

const jarvisPreload = {
    name: "jarvis-preload",
    surface: "cockpit",
    async arrange() {
        return {};
    },
    async assert(h) {
        const steps = [];
        await h.goto("cockpit");
        await h.reload();
        const early = await openJarvis(h);
        steps.push({
            step: "1 opened right after a launch, before the preload: the loading blocks, then the content",
            ok: early.content && early.skeleton,
            detail: JSON.stringify(early),
        });
        await h.goto("cockpit");
        await h.reload();
        await nap(PRELOAD_MS);
        const later = await openJarvis(h);
        steps.push({
            step: "2 opened after the preload: the content, and the loading blocks never drawn",
            ok: later.content && !later.skeleton,
            detail: JSON.stringify(later),
        });
        await h.shot("cdp-shots/jarvis-preload.png");
        return steps;
    },
    async teardown(h) {
        await h.goto("cockpit");
    },
};

export default [jarvisPreload];
