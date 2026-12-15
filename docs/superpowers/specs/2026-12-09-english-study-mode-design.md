# Chế độ study English

Một chế độ luyện tiếng Anh ngay trong việc hằng ngày với agent: agent trả lời bằng tiếng Anh dễ rồi khó dần, câu bạn
gửi được sửa theo văn phong dân văn phòng (không quá lịch sự), reply có bản đọc nhanh để bắt kịp, từ đáng học tự vào
sổ để ôn, và mỗi ngày một bài gõ câu trả lời phỏng vấn. Không có mic, ghi âm hay chép lời.

**Prototype:** `.superpowers/design/english-study-mode/project/Chat.dc.html`

Các board khác trên cùng canvas: `Toggle.dc.html` (nút English only), `Study.dc.html` (ô Study trên rail),
`Dashboard.dc.html` và `Words.dc.html` (surface Study).

## Vì sao

Chỗ yếu chính của người dùng là tiếng Anh nói và viết trong phỏng vấn (EPAM phỏng vấn 100% tiếng Anh, NAVER cho apply
lại từ 20/02/2027, hồ sơ PhD cần IELTS/TOEFL và phải trình bày bằng tiếng Anh). Người dùng đã chat với agent cả ngày
bằng tiếng Việt; chế độ này biến mỗi tin nhắn thành một bài luyện nhỏ mà không làm chậm việc.

## Nút English only

- Một nút chung cho mọi agent Claude **mà người dùng chat** (mở và gõ vào). Không áp cho agent của run
  (`ARC_RUN_AGENT`), ghế council, việc Jarvis chạy (builder check, judge…) và lane Background: chúng không nhận dòng
  tiếng Anh, reply của chúng không có bản sửa, tóm tắt hay nhặt từ, và không vào số liệu thứ Hai (builder question 1).
  Nhãn nằm ở hàng dưới ô chat, cạnh model và quyền, và ghi rõ
  **all agents**: `English only · all agents` kèm mức hiện tại (`Easy`). Tắt thì là chữ trơn `English: off`. Bấm ở
  agent nào cũng bật/tắt cho tất cả, có hiệu lực **từ tin nhắn kế tiếp**.
- Khi bật, chữ gợi ý trong ô chat đổi sang tiếng Anh (`Write to [agent] in English. Stuck? Vietnamese is fine.`), và
  trong cuộc chat có một dòng mảnh đánh dấu chỗ bật/tắt (`English only on · Easy`).
- Không đoán theo ngôn ngữ gõ: nút quyết định tất cả.
- Ngoại lệ duy nhất là project bị loại (2026-12-10, `wsh study project off <thư mục>`): agent nào có một thư mục trong
  đường dẫn trùng tên đó (không phân biệt hoa thường) được coi như nút tắt, không có dòng ngữ cảnh, bản sửa hay tóm
  tắt. Danh sách nằm trong `state.json` của vault (`offProjects`, theo tên thư mục để khớp mọi máy). Nhãn ở agent đó
  là `English: off in <project>`; bấm vào thì đưa project trở lại. Lý do: việc luận văn cần lập luận dài mà mức Easy
  cắt câu dưới 15 từ.
- Chống trôi về tiếng Việt: khi nút tắt quá 3 ngày, ô Study trên rail có chấm nhắc, và tab Today mở bằng một dòng mời
  bật lại (`Turn it back on` / `Not this week`).
- Board: `Toggle.dc.html`.

## Khi nút bật: tin bạn gửi

Mỗi tin bạn gửi được sửa tự động; tin vẫn đi ngay, bản sửa đến sau khoảng 1-2 giây, trong một khung viền mảnh ngay
dưới bong bóng, căn phải theo bong bóng (board `Chat.dc.html`, mục 1-4):

- **Câu tiếng Anh có lỗi:** `Better` (cả tin viết lại tự nhiên, kiểu dân văn phòng), `Fix` (1-3 lỗi chính: chỗ sai
  gạch ngang, cách đúng, một câu lý do ngắn bằng tiếng Việt), `Also` (một cách nói khác, thân mật hơn kiểu Slack hoặc
  gọn hơn).
- **Câu đã ổn:** vẫn có phản hồi: dòng `Good` khen đúng chỗ bạn dùng từ hay, cộng `Also`.
- **Câu tiếng Việt** (lúc bí): `In EN` (câu đó nói bằng tiếng Anh) và `Also`.
- **Đang sửa:** một dòng mờ `Checking your English`. Lượt sửa hỏng hay quá giờ: dòng đó biến mất, không báo lỗi.
- **Bài dán** (một đoạn `<pasted_content>` dài, `chatpastes.ts`): không bị sửa, vì không phải câu bạn viết; phần bạn
  tự gõ quanh nó vẫn được sửa. Dưới tin là thẻ **Reading**: câu bạn gõ đã sửa, 5-10 từ đáng học trong bài (tự vào
  sổ, ghi `added to Notebook`), và hai dòng gập In short / Tóm tắt tiếng Việt của bài. Board: `Chat.dc.html` mục 7.

## Khi nút bật: reply của agent

- Agent viết tiếng Anh theo mức hiện tại: lúc đầu câu ngắn, từ thông dụng, tránh thành ngữ; từ kỹ thuật luôn giữ
  nguyên. Mức tăng dần (mục Mức).
- Dưới mỗi reply có hai dòng **gập sẵn**, bấm mới mở: `In short` (2-3 câu tiếng Anh rất đơn giản) và `Tóm tắt tiếng
  Việt` (2-3 câu). Gập sẵn để người dùng đọc tiếng Anh trước, rồi mới mở ra đối chiếu, nhất là khi agent hỏi quyết
  định (xoá, merge, chọn cách làm). Board: `Chat.dc.html` mục 5-6.
  *(2026-12-15: bỏ hai dòng này. Dưới reply chỉ còn Listen, tắt được ở Settings → Appearance → Chat; cuộc gọi cho reply
  chỉ còn lấy từ đáng học.)*
- Từ đáng học trong reply (kỹ thuật và văn phòng: flaky, regression, rollback, workaround, edge case, trade-off, out
  of scope, heads-up, blocker…) được tự nhặt vào sổ, mỗi từ kèm chính câu trong reply làm ví dụ.

## Lệnh /study

Muốn học kỹ một bài: gõ `/study` rồi dán bài. Agent dạy bài đó: giải thích từ và cụm khó, hỏi 3 câu kiểm hiểu; người
dùng trả lời bằng tiếng Anh và được sửa như mọi tin. `/study` dùng model chính và ngữ cảnh của agent (khác với bản sửa
và tóm tắt, đi bằng haiku). Nó là một skill nằm trong `skills/` (nguồn), cài qua arc mod.

## Mức

- Mỗi thứ Hai đầu tuần, arcterm tự đánh giá lại mức theo log tuần trước: lỗi trong bản sửa câu, số lần mở Tóm tắt
  tiếng Việt, số từ tra. Rồi lên, giữ hoặc xuống một mức. Nếu arcterm không mở hôm thứ Hai, chạy ở lần mở đầu tiên sau
  đó.
- Người dùng vẫn chỉnh tay được (`Keep Easy` / `Change level` trên bản tổng kết).
- Mức hiện tại hiện trên nhãn nút và trên surface Study.

## Ô Study trên rail

Một tab Study trên rail của Agent surface (rộng như các tab hẹp, 300px), hai tab con (board `Study.dc.html`):

- **Today:** bài gõ hằng ngày. Ba đề mỗi ngày: giới thiệu bản thân, một bài STAR, một chủ đề kỹ thuật (giải thích
  luận văn trong 2 phút hoặc một chủ đề SIEM). Nội dung lấy từ ghi chú của người dùng (CV, các bài STAR, thẻ SIEM),
  xoay vòng; mỗi đề ghi nó lấy từ file nào. Người dùng gõ câu trả lời bằng tiếng Anh, bấm Check, nhận bản sửa (như phần
  sửa câu) và một bản ngắn gọn **Read this aloud** để tự đọc to, có nút `Listen` đọc to bằng giọng của Quick translate
  (`translatespeech.ts`). Rail hiện một chấm nhắc đến khi xong bài trong ngày. Không mở agent nào: mỗi câu trả lời là
  một lượt gọi haiku.
- **Notebook:** sổ luôn mở, thêm dần mỗi ngày: từ tự nhặt từ reply và bài dán (kèm câu gốc), từ người dùng tự tra,
  và lỗi lặp lại (kèm số lần). Nút ôn thẻ. Trống (tuần đầu): một dòng nói từ đến từ đâu.

  *Agent's call:* "tự tra" là một từ hoặc cụm tiếng Anh dịch qua Quick translate (`translatestore.ts`), tính cả khi
  nút English only tắt; Quick translate có thêm nút Add to notebook cho lượt tra đó. Không làm thao tác chọn-từ-xem-nghĩa
  mới trong Chat (câu 9 không chọn nó). Lượt tra đi vào sổ (tag `looked up`) và vào đếm "số từ tra" của lượt thứ Hai.

## Surface Study

Một surface mới trên thanh surface bên trái, cạnh Usage (`surfaceorder.ts`), hai tab:

- **Overview** (board `Dashboard.dc.html`): bản tổng kết thứ Hai ở đầu (mức cũ sang mới và lý do, lỗi lặp nhiều nhất
  tuần, 10 từ đáng giữ, nút ôn); bốn ô số (tỉ lệ tin của bạn bằng tiếng Anh, lỗi mỗi tin, số lần mở tóm tắt tiếng
  Việt trên số reply, số ngày luyện trong tuần); hai biểu đồ một trục, mỗi cái một chuỗi (lỗi mỗi tin theo tuần, mức
  theo tuần); bảng lỗi lặp; danh sách tổng kết cũ. Nút chọn khoảng 4 tuần / 12 tuần / All.
- **Words** (board `Words.dc.html`): danh sách từ (tìm, lọc All/Due/New/Learning/Known), mỗi từ kèm nghĩa tiếng Việt,
  câu gốc từ chat, độ nhớ 4 nấc và ngày ôn kế tiếp. Bên phải là thẻ ôn cách quãng: điền chỗ trống trong chính câu gốc,
  gợi ý tiếng Việt, rồi hiện đáp án (phiên âm, từ loại, cách dùng khác) và chấm Again / Hard / Good / Easy (phím 1-4,
  Space để hiện). Từ người dùng tự dùng đúng trong tin của mình tính là một lần nhớ.

Bản tổng kết thứ Hai rút từ sổ và mở ở đầu Overview.

## Cách nó chạy

- **Dòng dặn agent:** khi nút bật, dòng ngữ cảnh về mức tiếng Anh đi qua hook `UserPromptSubmit` mà
  `wsh install-agent-hooks` đã cài (`cmd/wsh/cmd/wshcmd-installhooks.go`, `wsh agent-hook` trả `additionalContext`).
  Nhờ vậy nút có hiệu lực từ tin kế tiếp, kể cả khi không có mod hoặc khi plugin khác chặn hook của mod (trong phiên
  brainstorm này một plugin đã làm hook `prompt.compose` của arc và skim bị bỏ qua).
- **Bản sửa, tóm tắt, nhặt từ, thẻ Reading:** arc-mod gọi haiku ngay trong claude của agent, theo khuôn của gợi ý
  reply (`claude/arc-mod/hooks/suggest-core.ts`, `pkg/chatsuggest/hook.go` Begin/End/Await; khoảng 1-1,5 giây). Agent
  không có arc mod, hoặc mod không trả kịp, thì wavesrv chạy claude headless làm thay (như `pkg/chatsuggest`). Bản sửa
  và tóm tắt **không** đi vào ngữ cảnh của agent.
- **Bài hằng ngày và lượt thứ Hai:** wavesrv gọi haiku headless; không mở agent.
- **Giao diện:** ô Study, bản sửa, tóm tắt và thẻ Reading trong Chat, surface Study là code arcterm (frontend không có
  cơ chế plugin cho giao diện).

## Không chặn flow chính

Nút tắt: hook không thêm gì, mod không gọi gì, Chat không vẽ thêm gì. Nút bật: agent chỉ nhận thêm một dòng ngữ cảnh
mỗi lượt. Bản sửa và tóm tắt chạy song song, không bắt tin gửi đi hay reply phải chờ; lượt gọi nào hỏng hay quá giờ
thì phần đó không hiện, agent không bị ảnh hưởng.

## Lưu ở đâu

- Không có gì của chế độ này nằm trong code hay repo arcterm ngoài chính tính năng.
- Sổ từ, lịch ôn, log lỗi, mức hiện tại và các bản tổng kết lưu trong vault (`~/.waveterm/vault`, một thư mục
  `study/`), nên đồng bộ sang máy khác khi vault có remote.
- Thư mục ghi chú phỏng vấn là cài đặt của **từng máy** (đường dẫn khác giữa Windows và Mac), không vào vault hay repo.
  Arcterm đọc `.md` và `.tex` trong đó để ra đề; PDF sau, nếu cần.

  *Agent's call:* không bắt người dùng theo quy ước tên file. Arcterm tách mỗi file thành đơn vị theo heading (một bài
  STAR, một thẻ SIEM, một mục giới thiệu), rồi haiku gắn loại cho từng đơn vị: intro, STAR hoặc technical. Chỉ mục
  (ID ổn định = file + heading, loại, lần dùng cuối) cache trên máy cạnh cài đặt thư mục, và làm lại cho file nào đổi
  mtime. Xoay vòng chọn đơn vị lâu chưa dùng nhất của mỗi loại; đề ghi file và heading nó lấy từ.
- Chỉ nội dung cần sửa, tóm tắt hay ra đề được gửi tới model (haiku), như mọi tin chat với agent.
- *Agent's call:* bản sửa, hai tóm tắt và thẻ Reading của từng tin được giữ **trên máy** (không vào vault), khoá theo
  session và tin nhắn, như skim mod giữ highlight theo hash. Chúng hiện lại khi Chat mount lại, khi mở lại app và khi
  mở cuộc trò chuyện cũ từ Library; máy khác không có. Vault chỉ nhận phần rút ra: mục sổ, log lỗi, bộ đếm (số lần
  mở Tóm tắt tiếng Việt, số reply) và các bản tổng kết.

## Để builder quyết

Theo `DESIGN.md` và các board: kích thước, khoảng cách và chuyển động của bản sửa, thẻ Reading, hai dòng tóm tắt, ô
Study, surface Study. Thang mức (số mức, mô tả mỗi mức cho dòng ngữ cảnh) và ngưỡng lên, xuống ở lượt thứ Hai. Lịch ôn
cách quãng (khoảng cách theo Again/Hard/Good/Easy). Prompt haiku cho sửa câu, cách nói tiếng Việt sang tiếng Anh, tóm
tắt, nhặt từ, thẻ Reading và ra đề. Nội dung bài dạy của skill `/study`. Định dạng file trong `study/` của vault. Ngưỡng
coi một đoạn là bài dán dài.

## Builder decisions (lead, 2026-12-09)

The calls the section above left open, and the shapes the parallel tasks share. Each with why. Written in English for
the workers who build it.

### One record per message, one owner: `pkg/study` in wavesrv

- **wavesrv owns every study fact; the hook, the mod and Chat only ask it.** The toggle, the level, the notes and the
  notebook all live behind `StudyCommands` RPCs. Why: three processes (the `wsh` hook, the arc mod inside claude, the
  cockpit) take part in each message, and one owner is the only way their views agree. No state file is read directly
  by `wsh` or the mod.
- **A message is named by `chatsuggest.ReplyKey(text)`** (whitespace folded, last 400 runes, sha256, first 12 bytes as
  hex), exposed as `study.Key`, with a TS twin `studyKey` in `frontend/app/view/study/studykey.ts`. Both carry the same
  test vectors: `"  can you check why\n the build is fail  "` → `5fc69d406541256e014eb640`, `"ok merge vào main đi"` →
  `6d01cf9a5107ba9476928840`. Why: the key already exists and is how the mod's answer meets Chat's ask; a second
  algorithm would be one more thing to keep in step. A note is stored under (session id, key, kind); two identical
  messages in one session share a note, which is the same correction anyway.
- **Who is eligible** (gets the context line, corrections and summaries, and counts in the Monday numbers): a Claude
  agent in an arcterm block (`WAVETERM_BLOCKID` set, `reportsToBlock` true), not nested (`agentobserve.NestedSession`),
  not a run's agent (`ARC_RUN_AGENT` unset; in the mod, not `isEngineTree`). Council seats, Jarvis jobs and the
  Background lane run outside a block and so are out already. The composer toggle shows on every Claude agent's Chat
  except a run agent's.

### The flow of one message

```mermaid
sequenceDiagram
    participant P as Person (Chat composer)
    participant H as wsh agent-hook (UserPromptSubmit, sync)
    participant M as arc mod (in the agent's claude)
    participant S as wavesrv pkg/study
    participant C as Chat
    P->>H: prompt
    H->>S: StudyPrompt{block, session, prompt}
    S-->>H: context line ("" when off / not eligible); records mark + pending note
    M->>S: wsh study begin {kind:user, session, text}
    S-->>M: {key, system, prompt} or nothing
    M->>M: $.model.complete (haiku, low effort, 5 s cut)
    M->>S: wsh study end --key (answer | --failed)
    S->>S: parse, store note (machine), words + mistakes + counters (vault)
    S-->>C: event study:changed {part:notes, session}
    C->>S: StudyNotes{session} (and StudyNoteAsk for a note still pending after the wait)
```

- **The context line** goes out from the synchronous `UserPromptSubmit` `agent-hook` (already installed, not async) as
  `hookSpecificOutput.additionalContext`, from `StudyPromptCommand`'s answer, with a 2 s RPC timeout; any error prints
  nothing. The hook prints it **after** its status publish, as its last act, on stdout only. Why: the spec wants it to
  work when another plugin skips the mod's hooks.
- **The record is made by whichever comes first**, the hook's `StudyPrompt` or the mod's `begin`: both are idempotent
  "ensure the record" calls keyed by (session, key). Why: Claude Code gives no order between a command hook and a
  plugin hook.
- **The toggle line in Chat** is a field of the note, `mark`: `"on:<Level>"` on the first study message after the
  toggle went on (or the level changed), `"off"` on the first message sent while off in a session that had study
  messages (a record of kind `mark` with no correction). Why: Chat items carry no timestamps, so the line must ride on a
  message Chat can find by key.
- **The reply's note** is begun by the mod at `turn.complete` (beside `suggestReplies`, not awaited) when the session's
  last prompt was a study message; kind `reply`, keyed by the final answer.
- **Fallback**: Chat asks `StudyNoteAsk` for a study message whose note is still `pending` 6 s after Chat first drew it
  (or has none, for a reply that follows a study message). wavesrv waits for the mod as `chatsuggest.Hooks` does (2 s to
  begin, 10 s to end), else runs headless claude on haiku (`consult`, the `chatsuggest.RunClaude` way, its own system
  prompt), at most 2 at once. A failed or late call stores `state: failed` and Chat draws nothing. Why: the mod path is
  the common one (1-1.5 s, no new process); headless costs ~470 MB and 3-4 s, so it runs only for what someone is
  looking at.
- **What never enters the agent's context:** notes, summaries, the Reading card. The mod uses `$.model.complete` only;
  it appends nothing to the session.

### Model calls (haiku, low effort)

One call per message, returning a small line-tagged format (not JSON, which haiku breaks more often under a token cap):

- **user** (`kind: user`): the answer is one of three shapes. `BETTER:` / `FIX: wrong => right | why-in-Vietnamese |
  kind` (1-3) / `ALSO:` for English with mistakes; `GOOD:` / `ALSO:` for English that is fine; `INEN:` / `ALSO:` for
  Vietnamese. `kind` is a short English label of the mistake pattern ("past tense in stories", "is + verb", "missing
  the"), which the mistake log groups by. A message that is only a command (`/x`, `! x`) or under 3 words is not sent.
- **reading** (`kind: reading`, a message holding a long paste): `OWN:` the person's typed part corrected (or `INEN:`),
  `WORD: word | vi | pos | ipa | sentence-from-the-paste` (5-10), `SHORT:` (2-3 very simple English sentences), `VI:`
  (2-3 Vietnamese sentences). A long paste is a `<pasted_content>` block of 80 words or more; the paste itself is never
  corrected.
- **reply** (`kind: reply`): `SHORT:`, `VI:`, and `WORD:` lines (0-5) for words worth learning (technical and office
  words: flaky, regression, rollback, heads-up, blocker…), each with the reply's own sentence.
- The words a reply or paste yields go into the notebook automatically (`Source` reply / paste); a word already there
  only gains the newer sentence if it had none.
- **Monday re-evaluation does not call a model.** The level move and its reason are a rule over counters, and the reason
  sentence is a Vietnamese template naming the numbers that moved. Deviation from the spec's "wavesrv gọi haiku
  headless" for the Monday turn: a rule is cheaper, testable and explains itself; the daily practice still uses haiku.

### Levels and the Monday rule

- Four levels, `Easy`, `Medium`, `Hard`, `Native` (the Dashboard board's chart). Start at `Easy`. Context lines:
  - Easy: "The person is practicing English (level Easy). Reply in plain English: short sentences (under 15 words),
    common words, no idioms. Keep technical terms as they are. If they write Vietnamese, still reply in English. Do not
    correct their English yourself; arcterm does that."
  - Medium: same frame, "sentences up to about 20 words; common office phrases (heads-up, trade-off, out of scope) are
    welcome; no rare idioms".
  - Hard: "natural workplace English, as a senior colleague writes on Slack; idioms are fine".
  - Native: "write as you would to a fluent English speaker".
- Over last week (Monday to Sunday, local time): E = study messages in English, M = mistakes in them, R = study
  replies, V = Vietnamese summaries opened, L = lookups. Fewer than 10 study messages: keep, reason "too few messages".
  Up one level when M/E ≤ 0.5 and V/R ≤ 0.2 and L/R ≤ 0.2; down one when M/E ≥ 1.5 or V/R ≥ 0.6; else keep.
  *(2026-12-15: the summaries under a reply are gone, so V is no longer counted and the rule reads up when M/E ≤ 0.5
  and L/R ≤ 0.2, down when M/E ≥ 1.5; a week with no English message keeps the level.)* Runs at
  the first `StudyState` call on or after Monday 00:00 whose week has no recap yet (so a closed Monday runs at the next
  open), and does nothing when that week's `recaps/YYYY-Www.json` already exists, so two machines whose vault has
  not synced `state.json` yet do not move the level twice. A manual level change (`Keep <old>` / `Change level`) is just `StudySet{level}`.

### Spaced review

- Strength 0-3: New (never reviewed), Learning (reviewed, strength < 3), Known (strength 3).
- Grades, from interval `iv` days: Again → due in 10 minutes, strength −1 (floor 0); Hard → `max(1, iv×1.2)`, strength
  kept; Good → `iv==0 ? 4 : iv×2.5`, strength +1 (cap 3); Easy → `iv==0 ? 10 : iv×4`, strength 3. (A new card then shows
  "Again today · Hard 1 day · Good 4 days · Easy 10 days", the Words board.)
- A notebook word the person writes in an English study message that no `FIX` marks wrong counts as a Good review, at
  most once a day per word, tagged `you wrote it`.

### Vault files (`<vault>/study/`) and machine files

Vault (syncs): `state.json` (englishOnly, level, levelSince, changedAt, offSince, snoozeUntil, lastRecapWeek),
`words.json` (the notebook: one array), `mistakes/YYYY-MM.jsonl` (one line per FIX: ts,
kind, wrong, right), `days/YYYY-MM-DD.json` (that day's counters: study messages, English messages, mistakes, replies,
vi opened, short opened, lookups, practice done), `recaps/YYYY-Www.json`, `today/YYYY-MM-DD.json` (that day's three
practice items and answers). Why: per-day and per-month files keep two machines from fighting over one growing file;
the notebook is one file because a review rewrites a word anyway. Writes are whole-file, temp then rename.

Machine (`<wave data dir>/study/`, never the vault): `notes/<session>.json` (the notes of one session),
`interview-index.json` (the notes-folder index). The notes folder itself is the per-machine setting
`study:notesdir`, listed in `machineLocalKeys` (`pkg/wconfig/vaultlayer.go`) so it is never written to the vault layer.

### Daily practice

- Three items a day: **intro** ("Introduce yourself in about one minute."), **star** and **technical**. With a notes
  folder, star and technical each take the least recently used unit of their type; one headless haiku call a day writes
  both questions from the two units. Without a folder, they come from a built-in list of 10 generic questions each, and
  Today shows "Pick your interview notes folder" (a folder picker).
- Index: each `.md` / `.tex` file split at headings (`#`…`###`, `\section`, `\subsection`); a unit's id is
  `relpath#heading`; units of new or changed files (mtime) are tagged intro / star / technical by one batched haiku call.
- **Check** is one haiku call: `FIX:` lines (as above) and `ALOUD:` (a short spoken version, at most 60 words). The
  item is done once checked. Three done: the rail dot goes and Today shows "Done for today. Most common slip: <top
  kind today>."
- **Listen** uses `translatespeech.ts` `speak(text, "en")`.

### Lookups

Every Quick translate result whose source is an English word or phrase of 1-4 words counts one lookup (`StudyCount
{event: lookup}`, sent once per result; wavesrv counts every such call, so a word looked up twice counts twice), toggle
on or off. **Add to notebook** shows on such a result and adds the word with the Vietnamese
it got, tagged `looked up`. Why: the spec counts lookups toward the Monday rule, but filling the notebook with every
lookup would bury the words chosen on purpose.

### UI calls

- The rail Study tab is always there for a Claude agent, fixed at the rail's 300px (`wideTabOf` → null), last in the
  strip; its dot shows while today's practice is not done or the nudge is on.
- The Study surface sits after Usage on the rail; its chord is appended last (`SURFACE_ORDER` gains `study` at the end,
  Ctrl+8), so no existing digit moves; leader `g e` opens it (`g s` is Conversation History).
- Words keys: `1`-`4` grade, `Space` shows the answer, active only on the Words tab with no text field focused.
- The correction box, Reading card and summary rows follow the boards; motion per DESIGN.md (a 150 ms fade-in when a
  note arrives; the `Checking your English` line fades out; folds open with the existing `Fold`).
- The composer placeholder when on: `Write to <agent> in English. Stuck? Vietnamese is fine.`
