# Memory lint thành card riêng, snooze được

Brainstorm: `.superpowers/brainstorm/memory-lint-card/brainstorm.json` (2026-12-02).

## Ý định

Các nhắc của memory lint không còn nằm trong câu trả lời của Claude. Chúng lên một card riêng trong Chat, và người
dùng snooze được card đó một thời gian.

## Hôm nay chạy thế nào

- `claude/arc-mod/hooks/register.ts` `lintMemoryDir` chạy ở `session.start`, ở mọi nơi Claude chạy (trong arcterm hay
  không). Nó lint thư mục auto-memory của project bằng `claude/arc-mod/hooks/memlint-core.ts`. Khi số vấn đề vượt
  `QUIET_MAX = 3` (`shouldReport`), nó `$.session.append` một dòng **type user** chứa `lintContext(dir, problems)`. Dòng
  này dặn Claude nhắc ngắn trong reply đầu và đề nghị sửa. Mod cũng bật toast `arc: memory lint found N issue(s); Claude
  will list them`.
- Chat không xử lý riêng dòng `[arc memory lint]`, nên lint chỉ đến người dùng qua reply của Claude.
- Đã có tiền lệ cho card. `/btw` append một dòng **type system** mà model không đọc (`btwNotice`,
  `claude/arc-mod/hooks/btw-core.ts`). TUI vẽ dòng đó mờ; `frontend/app/view/agents/transcriptprojection.ts:723` đọc lại
  bằng `parseBtwNotice` và đưa vào Chat như một entry. Frontend import thẳng core của mod.
- Đã có tiền lệ cho snooze: `frontend/app/view/agents/foldpause.ts`, dùng cho Sprout trong ngày, nên không dùng lại.

## Thiết kế

### Claude không đọc lint (trong arcterm)

Trong arcterm (`WAVETERM_BLOCKID` và `WAVETERM_JWT` có mặt; mod đã tính `active` đúng như vậy), lint thành một notice
type system mà model không đọc, giống `/btw`. Claude không biết gì về lint và reply đầu không còn đoạn nhắc. Claude chỉ
nhận danh sách khi người dùng bấm **Sửa** trên card.

Notice có header riêng ở dòng đầu, theo cách `HEAD` của `btw-core.ts`, rồi đến thư mục memory và từng vấn đề trên một
dòng. Hàm tạo và hàm parse (`memlintNotice`, `parseMemlintNotice`) nằm trong `memlint-core.ts`, có test, và frontend
import chúng như với `parseBtwNotice`.

Toast trong arcterm đổi lời: không còn "Claude will list them" mà nói lint đang ở trong Chat.

### Ngoài arcterm giữ như cũ

Ngoài arcterm không có Chat để vẽ card. Mod giữ đúng cách hôm nay: dòng type user với `lintContext`, Claude nhắc trong
reply đầu, ngưỡng `QUIET_MAX = 3`. Snooze không áp dụng ở đó.

### Ngưỡng

- Trong arcterm: có từ 1 vấn đề trở lên, sau khi trừ những gì đang snooze, là có card.
- Ngoài arcterm: giữ `> 3` như hôm nay.

### Card

Chat vẽ card ở chỗ notice nằm trong transcript (đầu phiên), cùng họ với card `/btw`.

- **Tiêu đề:** `Memory lint · N vấn đề`, cùng thư mục memory.
- **Thân:** danh sách vấn đề, gập lại sau 5 dòng nếu dài hơn.
- **Chân:** nút **Sửa** và ba nút snooze **1 ngày**, **7 ngày**, **Không nhắc lại**.
- **Sửa** gửi một prompt cho agent của phiên qua đường Chat đang dùng để gửi prompt. Prompt chứa danh sách và câu dặn của
  `lintContext`: xóa memory là việc của người dùng, trừ khi nó trùng rõ ràng.
- Sau khi bấm, card thu lại còn một dòng, nói đã gửi hoặc đã snooze đến khi nào, kèm nút hoàn tác. Hoàn tác một snooze
  là xóa bản ghi snooze đó. Hoàn tác Sửa thì không có, vì prompt đã đi.
- Chỉ card **mới nhất của phiên đang sống** có đủ bốn nút. Mọi card khác vẽ thu gọn, chỉ đọc, và mở ra thì xem được
  danh sách: card trong transcript cũ (Library, phiên đã kết thúc), và notice cũ hơn trong cùng phiên (mod reload hay
  resume sẽ append lại notice). Card vì vậy cần biết phiên của nó có đang sống không và nó có phải notice mới nhất không.
- **Card biết mình đã được bấm từ đâu.** Snooze được đọc từ file snooze qua lệnh đọc (dưới). Nếu danh sách của card khớp
  một bản ghi còn hạn, card thu gọn thành "đã snooze đến …". Điều này đúng cả khi snooze được bấm từ một phiên khác cùng
  project. "Đã gửi" nằm trong một atom jotai theo phiên: nó sống qua việc đổi surface, nhưng mất khi mở lại app, và lúc
  đó card hiện đủ nút trở lại.

### Snooze

- Một nút cho cả card. Bản ghi snooze khóa theo thư mục memory, tức theo project.
- Bản ghi nhớ danh sách vấn đề lúc bấm (chuỗi vấn đề, chính là output của `lintMemory`) và hạn: 1 ngày, 7 ngày, hoặc
  `null` cho **Không nhắc lại**.
- Đầu phiên, trong lúc còn hạn, mod bỏ những vấn đề nằm trong một bản ghi còn hạn. Card chỉ hiện nếu còn ít nhất một vấn
  đề **chưa** có trong danh sách đó. Card hiện ra thì hiện **mọi** vấn đề còn lại sau khi lọc, tức chỉ phần mới.
- "Không nhắc lại" im những vấn đề đang có trên card mãi mãi. Vấn đề mới vẫn hiện.
- Bản ghi đã hết hạn bị bỏ khi đọc.
- Nơi lưu (Agent's call): file JSON `~/.arc/memlint-snooze.json`, khóa theo đường dẫn tuyệt đối của thư mục memory. Chat
  đọc và ghi file này qua hai lệnh wshrpc mới trong wavesrv: đọc (các bản ghi còn hạn) và ghi (thêm, hoặc xóa khi hoàn tác). Mod đọc file bằng `$.fs` lúc `session.start`: không gọi wsh ở
  lối khởi động, và không có wavesrv thì coi như không có snooze. Lệnh mới chạy `task generate`.

### Kiểm thử

- `memlint-core.test.ts`: dựng và parse notice, lọc theo snooze (còn hạn, hết hạn, `null`, vấn đề mới lọt qua), và hai
  ngưỡng.
- Test cho phần projection của notice, đặt cạnh các test projection đã có.
- Test Go cho lệnh ghi snooze: ghi, hoàn tác, file hỏng thì bắt đầu lại từ rỗng.
- Một scenario CDP vẽ card từ một transcript fixture có notice, chụp cả trạng thái đầy đủ lẫn trạng thái thu gọn sau khi
  snooze.

### CHANGELOG

Thêm một dòng dưới `Changed`: memory lint giờ là card trong Chat, có Sửa và snooze, Claude không còn nhắc lint trong reply
đầu.

## Builder's calls (plan stage, 2026-12-02)

Decisions the spec left open, made by the planning agent of an autonomous run, each with why.

1. **Labels are English.** Title `Memory lint · N issues` (`1 issue`), buttons **Fix**, **1 day**, **7 days**,
   **Don't remind again**; collapsed rows `Sent to Claude`, `Snoozed until <date>`, `Silenced for good`, each with
   **Undo** where the spec allows one. Why: the cockpit's UI is English throughout (no other Chat card is Vietnamese);
   the spec's Vietnamese labels are the brainstorm's language, not a UI locale.
2. **Notice format.** A system row (as `/btw`'s): first line `[arc memory lint] <dir>`, then one `- <problem>` line per
   problem. `parseMemlintNotice` is only run on system records; the outside-arcterm row is a user record that starts with
   `[arc memory lint] At session start`, so the two never read as each other. Problems are single-line strings
   (`lintMemory`'s output), so a line per problem round-trips exactly.
3. **Inside arcterm, a non-interactive session gets no lint.** A `claude -p` an agent runs inherits `WAVETERM_BLOCKID`
   (register.ts already gates the cockpit stream on `isInteractive` for that reason): no Chat draws its transcript, and
   today's user row only cost such a run tokens and a stray mention. Outside arcterm nothing changes.
4. **Snooze file shape.** `~/.arc/memlint-snooze.json` is
   `{ "<memory dir>": [ { "id": "<hex>", "problems": ["…"], "until": <unix ms> | null, "at": <unix ms> } ] }`.
   A dir holds several records: a **Don't remind again** on today's issues and a later **7 days** on new ones must both
   hold, so one record per dir would lose the first. The key is the notice's dir string verbatim (the mod's
   `memoryDir` spelling): the mod, the card and the file then agree with no path normalization. `until: null` is
   **Don't remind again**; a record with `until <= now` is expired and dropped when read.
5. **Matching.** The mod drops every problem that is in any live record, and shows the card when ≥ 1 is left. A card
   counts as snoozed when every one of its problems is in one live record (the record it collapses to, and the one Undo
   removes).
6. **Two wshrpc commands.** `ReadMemlintSnoozeCommand({dir}) → MemlintSnooze[]` (the dir's live records) and
   `WriteMemlintSnoozeCommand({dir, op: "add"|"remove", problems, until, id}) → MemlintSnooze[]` (the dir's live
   records after the write). wavesrv assigns the id. A missing or corrupt file reads as empty (a corrupt one is logged
   and overwritten by the next write); writes are atomic (temp file + rename) behind a mutex.
7. **Frontend state.** The dir's live records sit in a jotai atom family keyed by dir: loaded by Read when a card of that
   dir first mounts, replaced by each Write's answer, so every card of the project agrees. "Sent" is an atom family
   keyed by agent id holding the key of the notice Fix was pressed on, so a newer notice (reload, resume) is not marked
   sent.
8. **Live and newest.** A card is actionable when Chat was given a live agent (`agent` and `model` both passed to
   `ChatConversation`), that agent has neither exited (`ChatConversation`'s existing `exited`) nor gone to sleep (`agent.sleeping == null`:
   `exited` is false for a sleeping agent by design), and its
   notice is the last memlint notice of the entries (`chatItems` marks it `newest`, inside the marker's item so the kept
   drawing of an older card is redrawn when a newer notice lands). Every other card is the read-only collapsed row that expands to its list; a snoozed
   read-only card shows its "Snoozed until" row without Undo.
9. **Fix.** The prompt is `memlintFixPrompt(dir, problems)` in `memlint-core.ts`, sharing the list format and the
   deletion caveat with `lintContext` (one source for both wordings), sent with `submitToAgent(agent.blockId, prompt)`,
   the one path Chat's cards use to type into an agent. A failed send toasts and leaves the card with its four buttons.
10. **Snooze lengths.** 1 day = now + 24 h, 7 days = now + 7 × 24 h, Don't remind again = `null`.
11. **Terminal-side views** (`compacttranscript.tsx`, `narrationtimeline.tsx`) drop the memlint item: Claude Code's TUI
    draws the notice itself as a dim row, and those views have no card.
12. **Toast in arcterm:** `arc: memory lint found N issue(s); see the card in Chat`.
13. **Fold:** more than 5 problems shows the first 5 and a `Show N more` toggle.
