// chat-table: a markdown table in a Chat reply plans its column widths (frontend/app/view/agents/tablecolumns.ts,
// chattable.tsx). One fixture Claude agent over a real tab, whose transcript (a temp file) holds one finished turn that
// answers with two tables: a ranking of three agents with a short rank column, a middle one and two long prose columns
// (the reply that showed the bug, where the browser's layout squeezed the last column to a word a line), and a short
// two-column table that fits on one line a cell.
// Checked: the wide table gets a planned colgroup, fits its panel, keeps its rank column on one line, gives its last
// column a fair share and comes out shorter than the browser's own layout of the same cells at the same width; at a
// narrow panel each prose column keeps its minimum and the table scrolls in its wrap; the short table keeps the
// browser's layout. Nothing runs and nothing is written into ~/.claude/projects.
// kit is scenarios.mjs's RT_KIT (polishWaitFor, polishNap, waveService).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as AC from "./agent-page-fixtures.mjs";

const NAME = "chat-table";
const AGENT_NAME = "ranks three agents";
const SESSION = "chat-table";
const WAIT_MS = 15_000;
const NARROW = 460;

const REPLY = [
    "Mình chấm cả ba bằng cách đối chiếu chéo: bản nào tính lại được từ dữ liệu, số nào hai bản độc lập ra trùng nhau.",
    "",
    "| Hạng | Agent | Điểm mạnh | Điểm yếu |",
    "|---|---|---|---|",
    "| 1 | Desktop **Opus 5 Max** (`8a428d14`), file `analysis_151_gap.{md,json}` | Trước khi phân tích, nó dựng lại điểm vận hành bằng chính `budget_curve.py` (46/67, 56/98) và khớp summary. Nó đọc bản `_v2`, tính lại từng số của `_v2`, nhận 4 phát hiện của `_v2` và tự sửa chỗ mình nói quá (\"harness chính xác hơn\": 0,821 so với 0,793, chỉ chênh 2,8 điểm). Nó có thứ hai bản kia không có: tách 60 lần dừng sớm thành 48 đúng và 12 hỏng (ra trần 46→56), và so từng byte `tools.py` của 8 candidate §18. | Nó ghi vào đúng tên file chung, nên xoá mất bản của arcterm. |",
    "| 2 | Desktop **Opus 5.5 xhigh** (`615d2500`), file `_v2` | Nó tìm ra cơ chế của gap: đường cong phẳng sau 32k, nửa sau ngốn 46% token; mỗi lần submit tốn khoảng 4 lần direct; probe ăn 40–50% token của cmd-inj. Nó có kết quả quan trọng nhất của cả đợt: tách McNemar theo độ tin của bản vá. Nhóm `blocked_clean` cho p=0,070, nhóm pocgen chưa replay cho p=0,001. Đây là threat to validity phải viết vào paper. Script nằm trong repo (`harnesspov/scripts/study_analysis_151_gap.py`), chạy lại được. Nó còn chỉ đúng ba lỗi của bản arcterm. | Không tách được dừng sớm đúng và hỏng. Memo `_v2.md` chưa nằm trong commit. |",
    "| 3 | **arcterm** (Gap harness vs direct đợt §16) | Kết luận chính đúng: gap nằm ở chỗ chạm tier-1, không ở độ chính xác. Xong nhanh nhất. | Q2 sai đơn vị. Nó đếm 117 ca direct chạm tier-1 trên cả 6 phát, không cắt ở 64k (direct trung bình 76,6k, có ca 265k token). Ở mốc 64k, hai bản kia cùng ra **98**, và histogram chương sai lệch theo. Nó cũng không chạy lại script nào, chỉ đọc summary, nên hai số ở Q4 lệch với bản `_v2` mà không ai biết. |",
    "",
    "Tóm lại:",
    "",
    "| Bản | Dùng |",
    "|---|---|",
    "| `analysis_151_gap.md` | có |",
    "| `_v2.md` | tham khảo |",
].join("\n");

const layerOf = (id) => `document.querySelector('[data-agent-chat="${id}"]')`;

// the reply's tables as drawn, and what the browser's own layout would make of the first at the same width
const seen = (id) => `(() => {
    const blocks = [...(${layerOf(id)}?.querySelectorAll('[data-md-block="table"]') ?? [])];
    const autoHeight = (table, width) => {
        const box = document.createElement("div");
        box.className = table.closest(".agent-md")?.className ?? "agent-md";
        box.style.cssText = "position:absolute;left:-10000px;top:0;width:" + width + "px";
        const wrap = document.createElement("div");
        wrap.className = "agent-table-wrap";
        const clone = table.cloneNode(true);
        clone.removeAttribute("style");
        clone.querySelector("colgroup")?.remove();
        wrap.appendChild(clone);
        box.appendChild(wrap);
        document.body.appendChild(box);
        const h = clone.getBoundingClientRect().height;
        box.remove();
        return h;
    };
    return blocks.map((b) => {
        const wrap = b.querySelector(".agent-table-wrap");
        const table = b.querySelector("table");
        const md = b.parentElement;
        const heads = [...table.querySelectorAll("thead th")];
        const lineHeight = parseFloat(getComputedStyle(table.querySelector("td")).lineHeight);
        const firstCol = [...table.querySelectorAll("tbody tr")].map((tr) => tr.cells[0]);
        return {
            cols: table.querySelectorAll("colgroup col").length,
            widths: heads.map((th) => Math.round(th.getBoundingClientRect().width)),
            tableWidth: Math.round(table.getBoundingClientRect().width),
            tableHeight: Math.round(table.getBoundingClientRect().height),
            boxWidth: md.clientWidth,
            scrolls: wrap.scrollWidth > wrap.clientWidth + 1,
            // a one-line cell: its text's own rects all sit on one line
            firstColOneLine: firstCol.every((td) => {
                const r = document.createRange();
                r.selectNodeContents(td);
                const tops = new Set([...r.getClientRects()].map((x) => Math.round(x.top)));
                return tops.size <= 1;
            }),
            lineHeight,
            autoHeight: Math.round(autoHeight(table, md.clientWidth)),
        };
    });
})()`;

function writeFixture(dir) {
    const at = (agoMs) => ({ cwd: dir, ts: new Date(Date.now() - agoMs).toISOString() });
    const path = AC.writeTranscript(dir, SESSION, [
        AC.userText("cả 3 agent đã chạy xong, đánh giá chất lượng", at(5 * 60_000)),
        AC.assistantText(REPLY, at(3 * 60_000)),
    ]);
    return { path };
}

export default function (kit) {
    const { polishWaitFor, polishNap } = kit;
    const { makeTab, closeTabs } = AC.tabFixtures(kit);

    const roster = (ctx) => [
        {
            id: ctx.id,
            name: AGENT_NAME,
            project: "fx-chat-table",
            task: "",
            state: "idle",
            idleSince: Date.now() - 30_000,
            agent: "claude",
            model: "opus",
            blockId: ctx.blockId,
            transcriptPath: ctx.path,
        },
    ];

    return [
        {
            name: NAME,
            surface: "agent",
            async arrange(h) {
                const ctx = { dir: mkdtempSync(join(tmpdir(), "verify-chat-table-")) };
                try {
                    Object.assign(ctx, writeFixture(ctx.dir));
                    await h.goto("agent");
                    const { tabId, blockId } = await makeTab(h, ctx, { label: AGENT_NAME });
                    ctx.id = tabId;
                    ctx.blockId = blockId;
                    await AC.setRoster(h, roster(ctx));
                    await AC.agentPage(h, `const M = await mod("app/view/agents/chatmodestore.ts"); M.setChatMode(${JSON.stringify(tabId)}, "chat"); return true;`);
                    await AC.focusAgent(h, tabId);
                } catch (e) {
                    ctx.arrangeError = String(e?.message ?? e);
                }
                return ctx;
            },
            async assert(h, ctx) {
                const steps = [];
                const rec = (step, ok, detail) => steps.push({ step, ok: ok === true, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
                if (ctx.arrangeError != null) {
                    rec(`${NAME}: arrange`, false, ctx.arrangeError);
                    return steps;
                }
                const id = ctx.id;
                const until = (cond) => polishWaitFor(h, `((s) => ${cond})(${seen(id)})`, WAIT_MS);
                const run = async (name, fn) => {
                    try {
                        await fn(name);
                    } catch (e) {
                        rec(name, false, `the step threw: ${String(e?.message ?? e)}`);
                    }
                };
                const narrow = (px) =>
                    h.ev(`(() => { const md = ${layerOf(id)}?.querySelector('[data-md-block="table"]')?.parentElement; if (md) md.style.maxWidth = ${px == null ? '""' : `"${px}px"`}; return !!md; })()`);

                await run("1. wide", async (name) => {
                    const ok = await until(`s.length === 2 && s[0].cols === 4`);
                    await h.ev(`${layerOf(id)}?.querySelector('[data-md-block="table"]')?.scrollIntoView({ block: "start" })`);
                    await polishNap(500);
                    const [t] = await h.ev(seen(id));
                    await h.shot("cdp-shots/chat-table-1-wide.png");
                    rec(
                        `${name}: the ranking table plans its 4 columns, fits its panel, keeps the rank on one line, gives the last column at least a fifth of the width, and is shorter than the browser's own layout`,
                        ok &&
                            t.tableWidth <= t.boxWidth + 1 &&
                            !t.scrolls &&
                            t.firstColOneLine &&
                            t.widths[3] >= t.tableWidth / 5 &&
                            t.tableHeight < t.autoHeight,
                        t
                    );
                });

                await run("2. narrow", async (name) => {
                    await narrow(NARROW);
                    const ok = await until(`s[0].boxWidth <= ${NARROW} && s[0].cols === 4`);
                    await polishNap(500);
                    const [t] = await h.ev(seen(id));
                    await h.shot("cdp-shots/chat-table-2-narrow.png");
                    rec(
                        `${name}: at a ${NARROW}px panel the prose columns keep 140px of text each and the table scrolls inside its wrap`,
                        ok && t.widths[2] >= 140 + 24 && t.widths[3] >= 140 + 24 && t.scrolls,
                        t
                    );
                    await narrow(null);
                    await until(`s[0].boxWidth > ${NARROW}`);
                });

                await run("3. short", async (name) => {
                    const s = await h.ev(seen(id));
                    const t = s[1];
                    rec(`${name}: the short table keeps the browser's layout, no planned columns`, t != null && t.cols === 0 && !t.scrolls, t);
                });
                return steps;
            },
            async teardown(h, ctx) {
                const step = async (what, fn) => {
                    try {
                        await fn();
                    } catch (e) {
                        console.error(`${NAME} teardown: ${what} failed: ${e?.message ?? e}`);
                    }
                };
                await step("restore the roster", () => AC.restoreRoster(h));
                await step("drop the focus", () => AC.agentPage(h, `globalStore.set(agentsModel().focusIdAtom, undefined); return true;`));
                await step("close the fixture tab", () => closeTabs(h, ctx));
                await step("remove the fixture transcript", () => rmSync(ctx.dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }));
                await step("go home", () => h.goto("cockpit"));
            },
        },
    ];
}
