// The ⋯ menu of a file header (frontend/app/view/code/fileheader.tsx): Code's path bar has [data-code-menu], the Agent
// panel's File tab [data-file-menu]. Wrap, Blame, Pin, Back to the top and Open in Diff are rows of it, so a scenario
// opens the menu to reach one. The menu is portaled out of the header: its rows are read on the whole document.
//
// fileMenuJs returns an expression for h.ev:
//   "click"   clicks the row (the menu closes itself), true; null when the row is not offered
//   "checked" the row's aria-checked as "true" / "false", then closes the menu; null when not offered
//   "has"     whether the row is offered, then closes the menu
//   "read"    { checked, disabled, title } of the row, then closes the menu; null when not offered
// `scopeExpr` is a JS expression for the element holding the header (`document` for Code's).

export function fileMenuJs(scopeExpr, rowSel, action) {
    const btnSel = JSON.stringify("[data-code-menu], [data-file-menu]");
    const row = JSON.stringify(rowSel);
    return `(async () => {
        const until = async (f, ms) => {
            const end = Date.now() + ms;
            while (Date.now() < end) {
                const v = f();
                if (v) return v;
                await new Promise((r) => setTimeout(r, 30));
            }
            return null;
        };
        const menuOpen = () => document.querySelector("[data-menu-item]") != null;
        const close = async () => {
            if (!menuOpen()) return;
            (document.activeElement ?? document.body).dispatchEvent(
                new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })
            );
            await until(() => !menuOpen(), 2000);
        };
        const button = (${scopeExpr})?.querySelector(${btnSel});
        if (button == null) return null;
        button.click();
        if (!(await until(menuOpen, 3000))) return null;
        const el = document.querySelector(${row});
        const action = ${JSON.stringify(action)};
        if (action === "click") {
            if (el == null) {
                await close();
                return null;
            }
            el.click();
            await until(() => !menuOpen(), 2000);
            return true;
        }
        const out =
            action === "checked"
                ? (el?.getAttribute("aria-checked") ?? null)
                : action === "read"
                  ? el == null
                      ? null
                      : {
                            checked: el.getAttribute("aria-checked"),
                            disabled: el.getAttribute("aria-disabled") === "true",
                            title: el.getAttribute("title") ?? "",
                        }
                  : el != null;
        await close();
        return out;
    })()`;
}
