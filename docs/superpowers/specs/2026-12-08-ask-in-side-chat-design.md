# Ask in side chat ở right rail

> **2026-12-15:** hai quyết định dưới đây bị thay bởi `2026-12-15-btw-side-chat-design.md`: transcript cắt 4.000 ký tự thành fork của session (sonnet chỉ còn khi không có fork), và một thread mỗi agent thành một chat mỗi câu hỏi.

Hỏi riêng về một đoạn đang đọc trong Chat, ở một tab của right rail, mà agent chính không nhận thêm
message nào.

**Prototype:** `.superpowers/design/rail-ask-side-chat/project/AskTab.dc.html`

## Side chat để làm gì

Bôi đen một đoạn trong Chat rồi mở side chat ở right rail với đoạn đó làm ngữ cảnh. Hỏi đáp diễn ra ở
rail; agent chính không nhận thêm message nào, kể cả khi nó đang chạy dở một lượt.

## Side chat biết gì

Đoạn bôi đen đứng đầu prompt, kèm các lượt gần nhất của chính agent đang mở, cắt theo cap sẵn có của
consult. Side chat không đọc file trong project và không sửa gì.

*Agent's call:* phần transcript gửi kèm được lấy lại mới ở **mỗi** câu hỏi, không đóng băng ở câu đầu — agent vẫn
chạy trong lúc bạn hỏi, nên câu thứ ba phải thấy được việc nó vừa làm. Mọi đoạn trích trong thread đi kèm theo đúng
thứ tự trong thread, không chỉ đoạn mới nhất.

"Các lượt gần nhất" là **cuộc trò chuyện như Chat vẽ ra**, không phải file transcript thô. Frontend đọc transcript
(`transcriptcache.ts`) và đẩy các lượt đã cắt sang wavesrv, đúng cách chatsuggest đang làm
(`pkg/wshrpc/wshserver/wshserver_chatsuggest.go:77`). Hệ quả: mọi runtime đều có Hỏi riêng, không riêng Claude, và
không phải viết bộ đọc transcript mới trong Go. Đổi lại, tool result chỉ có ở dạng Chat tóm tắt, nên câu hỏi về chi
tiết bên trong một tool call sẽ trả lời hụt — builder ghi giới hạn đó vào system prompt để side chat nói thẳng khi
nó không thấy đủ.

`consult.BuildPrompt` cắt theo `[]waveobj.ChannelMessage`, một shape của channel chứ không phải lượt của agent, nên
bộ cắt không dùng lại nguyên: builder viết một bộ cắt cùng cap (20 lượt / 4000 ký tự làm điểm xuất phát) cho shape
lượt của Chat.

## Side chat chạy bằng gì

Mỗi câu hỏi là một lời gọi `claude -p` mới theo đúng shape của chatsuggest: không tool, không MCP,
không settings, không giữ phiên. arcterm giữ thread của side chat và gửi lại nó cùng đoạn bôi đen và
transcript đã cắt bằng bộ cắt của consult. Không có phiên resume, không có tiến trình sống lâu.

*Agent's call:* wavesrv giữ lời gọi, store và bắn event; rail chỉ subscribe. Câu trả lời phải chảy tiếp khi người
dùng chuyển sang tab rail khác, mà pane rail thì unmount khi đổi tab, nên không làm RPC streaming do frontend giữ.

*Agent's call:* side chat dùng chung một limiter 2 lời gọi cùng lúc, như `chatsuggest`. Một câu phải chờ chỗ hiện
"Đang chờ chỗ" chứ không đếm "Đang trả lời · 0 s", vì số giây đứng yên đọc như treo. Tính năng này vào dòng
"RAM watch" của `docs/open-issues.md`: mỗi lời gọi sống giữ ~470 MB.

*Agent's call:* không token gate và không `jobslot` — không tính năng headless nào tương đương trong repo lấy cả hai.

Judge (một phiên Opus riêng) đã cân 7 cách chạy và loại:

- **Nhờ arc mod của chính agent gọi** — trái với quyết định agent chính không nhận thêm message nào, và
  đường mod không chạy khi agent đang trả lời (27/27 lượt, council 2026-11-19).
- **Fork phiên của chính agent** — fork mang cả ngữ cảnh agent, trái với quyết định transcript cắt theo cap.
- **Một tiến trình claude sống lâu qua stdin streaming** — giữ ~470 MB mỗi side chat chỉ để tiết kiệm
  3-5 s khởi động, và repo chưa chỗ nào dùng `--input-format stream-json`.
- **Gọi thẳng API (openrouter)** — nằm ngoài subscription claude.ai, cần key và tiền riêng.
- **Phiên headless resume kiểu board drawer** — phiên resume và TTL 1h chỉ đáng khi ngữ cảnh lên tới
  76k-116k token, còn side chat chỉ vài nghìn.
- **Agent block ẩn (blockcontroller)** — dùng lại cả bộ máy agent cho một hộp hỏi đáp vài nghìn token.

## Một side chat sống bao lâu

Mỗi agent có đúng một side chat, sống tới khi agent đóng. Bôi đen một đoạn mới thì đoạn đó vào thread
đang có như một message mới, không mở thread khác và không có danh sách thread.

## Mở side chat bằng gì

Cách duy nhất để mở là từ menu bôi đen: bôi đen một đoạn trong Chat, menu có thêm mục Hỏi riêng với
phím tắt `a` bên cạnh `q` (Reply) và `c` (Copy). Tab Hỏi riêng của rail xuất hiện từ lần hỏi đầu và ở
lại tới khi agent đóng. Không có nút mở side chat rỗng, không thêm gì vào tab strip khi chưa hỏi lần nào.

*Agent's call:* bấm `a` mở tab ngay, với đoạn trích hiện trên ô nhập và con trỏ nằm sẵn trong ô — nhưng chưa ghi gì
ra store. Thread chỉ được tạo khi câu hỏi đầu được gửi, nên bấm `a` rồi đổi ý và restart arcterm thì không còn tab
nào. Bôi đen đoạn khác trước khi gửi thì đoạn trích đang chờ bị thay, mỗi lúc chỉ có một đoạn chờ. Bấm `a` trong
lúc câu trả lời đang chảy thì đoạn trích mới nằm chờ trên ô nhập đang khóa, và gửi được ngay khi câu trả lời xong.

## Side chat nằm đâu trong rail

Side chat là một tab của right rail, đúng kiểu các tab điều kiện đã có (Council, Brainstorm, Initiative,
Decided): tab chỉ hiện khi agent có side chat, và khi mở thì thân rail là cuộc trò chuyện thay cho Agent
details. Không mở rộng rail, không chia đôi rail, không đè overlay — rail giữ nguyên 300px và cách chuyển
qua lại là tab strip đã có.

## Chạy trên model nào

Side chat luôn chạy sonnet, không đổi theo agent và không cho chọn trong pane. Cùng mức với chatjudge và
boarddrawer, hai chỗ khác trong repo cũng phải đọc rồi cân nhắc.

## Làm gì với câu trả lời

Câu trả lời không mang nút nào. Bôi đen một đoạn của nó thì hiện đúng thanh nổi Chat đã có (`QuoteMenu`, mount lên
pane như chat của council làm): `↩` (phím `q`) đưa đoạn đó vào ô chat của agent dưới dạng trích dẫn, sau những gì đang
có trong ô, để bạn sửa rồi tự gửi; `c` chép nó. Không có mục Hỏi riêng trên thanh này — pane không phải Chat. Side chat
không bao giờ tự gửi gì cho agent.

*Đã đổi 2026-12-08, sau lần dùng thật:* bản đầu có đúng một nút "Into the chat box" chèn **cả** câu trả lời. Thứ người
dùng muốn bảo agent làm thường là một câu trong đó, không phải cả bài, nên nút bị bỏ và thay bằng cử chỉ bôi đen vốn đã
có trong Chat.

## Lúc đang hỏi và lúc hỏng

consult đã stream từng event về (`emit func` trong `consult.Run`), nên câu trả lời chảy ra dần thay vì hiện
một lần sau 5-7 giây, kèm một dòng "Đang trả lời" với chấm xanh và số giây. Tab Hỏi riêng đeo một chấm xanh
trên icon khi đang chạy, để bạn chuyển sang tab khác vẫn biết. Không có nút Dừng.

*Builder's call (2026-12-08, sửa spec):* `consult.Run` stream theo **event**, mà claude chỉ bắn một event
`assistant` chứa cả câu trả lời khi nó xong (`claudeParseLine` đọc đúng event đó), nên như hôm nay câu trả lời vẫn
hiện một lần sau 5-7 giây. Đo thật ngày 2026-12-08: thêm cờ `--include-partial-messages` thì claude bắn thêm
`stream_event` → `content_block_delta` → `text_delta`, mỗi delta vài chữ, và chữ chảy ra thật. Vậy nên side chat
gọi với cờ đó, `pkg/consult` học đọc delta (một trường riêng, không cộng vào text của event `assistant`), còn câu
trả lời cuối cùng vẫn lấy từ event `result` như mọi lời gọi claude khác. `thinking_delta` bị bỏ qua.

Hỏng thì một dòng đỏ nói đúng chuyện gì xảy ra và làm gì tiếp ("claude thoát trước khi trả lời. Hỏi lại ở ô
dưới; nếu vẫn hỏng thì agent này đang hết hạn mức"), không có nút Thử lại — hỏi lại chính là gõ lại ở ô nhập.
Câu báo hạn mức này đứng được: lời gọi chạy trên chính tài khoản Claude của agent, nên hạn mức nó chạm đúng là hạn
mức của agent.

*Agent's call:* câu đang chờ chỗ trong limiter hiện "Đang chờ chỗ" thay cho đồng hồ, rồi mới chuyển sang
"Đang trả lời · N s" khi lời gọi thật sự bắt đầu.

## Sống qua restart hay không

Thread nằm trong một file store riêng, khóa theo agent, theo đúng shape store của chatjudge
(`pkg/chatjudge/store.go`) — không thêm waveobj type nên không cần migration SQL. Mở arcterm lại thì tab Hỏi
riêng vẫn đó với nguyên cuộc trò chuyện; thread chỉ mất khi agent biến mất.

*Agent's call:* thread khóa theo block id của agent (như `BlockId` của chatjudge), file JSON ghi nguyên vẹn qua
temp rồi rename. Một lượt đang dở lúc wavesrv tắt thì mở lại thành lỗi, đúng cách `chatjudge.OpenStore` làm.

Lời gọi chạy trên **tài khoản Claude của chính agent**, đọc từ block meta `agent:claudeaccount`
(`claudeaccount.PickedLaunchEnv` / `ProjectLaunchEnv`, `pkg/blockcontroller/blockcontroller.go:610-652`), không phải
tài khoản đang active như chatjudge và chatsuggest. Tiền của side chat vì thế rơi vào đúng đồng hồ 5 giờ mà bạn đang
nhìn ở agent đó, và câu báo lỗi hạn mức nói đúng sự thật. Đổi lại, `consult.CallOpts` phải nhận env theo từng lời gọi
và `consult.Run` phải ghép nó vào `spec.Env` — một thay đổi trong `pkg/consult` mà mọi caller khác đều thấy, nên nó
phải tương thích ngược (không có env thì chạy y như hôm nay).

*Builder's call (2026-12-08, sửa spec):* "tài khoản Claude của chính agent" chỉ đúng tới chỗ agent đó **có** một tài
khoản Claude. Lời gọi luôn là `claude`, kể cả khi agent là codex hay pi, nên env lấy theo đúng thứ tự
`makeSwapToken` dùng: pick trên block (`agent:claudeaccount`), rồi tài khoản Claude của project chứa cwd. Agent
Claude luôn có cái thứ nhất; agent codex/pi trong một project có khai tài khoản Claude thì lấy cái thứ hai; agent
codex/pi trong project không khai gì thì rơi về tài khoản đang active, y như chatjudge và chatsuggest. Chỉ ở trường
hợp cuối câu "tiền rơi vào đúng đồng hồ của agent này" và câu báo hạn mức là nói về tài khoản active chứ không phải
của agent — mà đó cũng là nơi tiền thật sự rơi vào, nên câu báo vẫn chỉ đúng chỗ. Chỗ đọc env ghi lại nguyên nhận
xét này.

## Những gì đã có trong arcterm

Bôi đen text trong Chat đã có sẵn một menu: nút ↩ Reply (phím `q`), Copy (phím `c`), và chuột phải cho Save as
idea / Save for later / Add note (`frontend/app/view/agents/chatquotemenu.tsx`). Đây là chỗ thêm mục Hỏi riêng.

Fork from here đã cắt transcript tại một item và mở hẳn một agent mới ở tab riêng, chỉ cho Claude có transcript
`.jsonl` (`frontend/app/view/agents/chatfork.ts`, `ForkAgentSessionCommand` ở wavesrv).

Right rail hiện là Agent details rail, rộng 300px, gồm session block (context + spend), Needs you, Verify, rồi
các list subagents / changed files / artifacts / uploads / servers / background tasks, và run; thứ tự và tab
strip do `planAgentRail` và `planRailStats` quyết định (`frontend/app/view/agents/agentrailsections.ts`,
`agentdetailsrail.tsx`).

`pkg/consult` chạy một CLI agent headless (`claude -p`, `codex exec`) và stream từng event về, đã dùng cho
"ask @runtime" ở Channels, cho chatsuggest và chatjudge (`pkg/consult/consult.go`). `pkg/boarddrawer` đi xa hơn:
nó giữ một phiên headless read-only nhiều lượt bằng `--session-id` / `--resume`, chỉ cho Read/Grep/Glob, có tool
guard fail-closed (`pkg/boarddrawer/runner.go`).

## Rail đã có sẵn một cái chat

`RailTab` (`frontend/app/view/agents/agentrailtabs.ts:24-33`) đã có `overview`, `tree`, `changes`, `decided`,
`transcript`, `council`, `brainstorm`, `initiative`, `file`, `summary`. `RailHas` nói tab nào chỉ hiện khi agent
có thứ đó: council, brainstorm, initiative, decided, tree, transcript.

Tab Council là tiền lệ sát nhất: thân rail trở thành chat của council (`RailCouncilPane`,
`agentdetailsrail.tsx:149-150`), thiết kế trên canvas `rail-council-chat` board B, và tab chỉ có mặt khi agent đã
mở một council. Nghĩa là arcterm đã có chỗ cho "một cuộc trò chuyện trong rail 300px".

## Giá và độ trễ của một lời gọi headless

Đo ngày 2026-11-18 cho chatsuggest: claude headless không tool, không MCP, không settings, cwd rỗng tốn ~1,9k
token trước khi trả lời, so với 10-15k cho `claude -p` trần. Mỗi lời gọi 5-7 s, trong đó 3-5 s chỉ là claude khởi
động, và giữ ~470 MB lúc chạy (`pkg/chatsuggest/chatsuggest.go`).

boarddrawer đổi cache TTL từ 5m của consult sang 1h vì người dùng nghỉ giữa các câu: trên một cuộc trò chuyện dài,
4/12 lần nghỉ quá 5 phút và mỗi lần ghi lại 76k-116k token, chiếm 82% lượng cache write của cả cuộc
(`pkg/boarddrawer/runner.go:40-42`).

## Left to the builder

- Cap chính xác cho transcript gửi kèm: consult đang để 20 message / 4000 ký tự, builder đo lại xem có đủ cho câu
  hỏi kiểu "sao nó chọn cách đó" không, và cắt đoạn bôi đen quá dài ở đâu.
- System prompt của side chat: nói rõ nó chỉ đọc và trả lời, không đề nghị sửa gì, trả lời ngắn vì pane rộng 300px.
- Có cho dừng giữa chừng không: mockup đang không vẽ nút Dừng, builder quyết sau khi thấy 5-7 giây thật trong app.
- Dọn store: thread của agent đã biến mất phải bị xóa, như chatjudge cắt theo `MaxRecords`.
- Phím `a` trong menu bôi đen: kiểm có đụng binding nào đang sống không (`bindings.ts`), và cập nhật
  `docs/keyboard-shortcuts.md`.
- Effort của sonnet: chatsuggest dùng `--effort low` cho việc ngắn; builder đo xem side chat có cần nghĩ không.
- Một dòng CHANGELOG dưới Added, và một scenario CDP cho tab Hỏi riêng (ba trạng thái của board: đang hỏi, đã trả
  lời, lỗi).
- Tiền: mỗi câu là một lời gọi sonnet tính vào đồng hồ 5 giờ; builder ghi role riêng trong `waveapp.log` như
  chatjudge làm, để đếm được.
