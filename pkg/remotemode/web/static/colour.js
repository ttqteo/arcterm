// The desk's code colouring (highlight.js) for the chat's blocks and the files, loaded when the first one is drawn: a
// page that shows no code never pays for it.

let loading = null;

/** highlight.js's exports, or null when it did not load: the code then stays plain, and the next block tries again. */
export function highlighter() {
    loading ??= import("./highlight.js").catch((e) => {
        console.warn("arc remote: code colouring did not load", e);
        loading = null;
        return null;
    });
    return loading;
}

/** One line's tokens as nodes, every token as text. */
export function tokenNodes(tokens) {
    return tokens.map((token) => {
        const span = document.createElement("span");
        span.className = token.cls;
        span.textContent = token.t;
        return span;
    });
}

/** Lines of tokens as the nodes of one block of text. */
export const lineNodes = (lines) => lines.flatMap((tokens, i) => [...(i ? ["\n"] : []), ...tokenNodes(tokens)]);
