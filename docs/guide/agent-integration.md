# Tích hợp agent: hook, mod và `wsh`

arcterm không thay CLI agent của bạn; nó cài vài mảnh nhỏ vào cấu hình của từng harness để agent **báo về** cockpit (trạng thái, usage, câu hỏi) và **điều khiển** cockpit (bắt đầu run, mở một surface, cập nhật initiative) qua CLI `wsh` đi kèm. Trang này nói arcterm cài gì, ở đâu, và agent dùng `wsh` thế nào.

Các trang liên quan: [Bắt đầu](getting-started.md), [Agent](agent.md), [Usage](usage.md), [Setup](setup.md) (instructions và skills dùng chung), [Orchestrator → CLI](orchestrator.md#cli).

## arcterm cài gì

Mỗi lần mở, app chạy `wsh install-agent-hooks`. Lệnh này làm mới các tích hợp dưới thư mục home của bạn, tất cả trỏ vào một bản `wsh` cố định ở `~/.arc/bin/` (không dựa vào `PATH`):

| Harness | Cài vào đâu | Làm gì |
|---|---|---|
| Claude Code | hook trong `~/.claude/settings.json`; mod `~/.arc/claude-mod` và `~/.arc/claude-view-mod`, liệt kê trong `env.CLAUDE_CODE_PLUGIN_DIRS`; `cleanupPeriodDays` là 90 trong `~/.claude/settings.json` (Claude Code giữ transcript 90 ngày thay vì 30; chỉ ghi khi bạn chưa đặt giá trị riêng) | Trạng thái, tên phiên, usage, câu hỏi trên thẻ, chặn lệnh nguy hiểm, hàng đợi lệnh nặng |
| pi | extension của pi (và theme `arc`) | Trạng thái, câu hỏi, usage, hàng đợi lệnh nặng |
| OpenCode | plugin trạng thái | Trạng thái trên rail |
| Antigravity | khóa `arcterm` trong `~/.gemini/config/hooks.json` | Xem [Antigravity](#antigravity-agy) |
| Codex | handler `wsh codex-hook` trong `~/.codex/hooks.json` | Xem [Codex](#codex) |

Các tích hợp chỉ hoạt động bên trong terminal của arcterm: chúng cần biến môi trường mà arcterm đặt cho terminal của nó, nên chạy `claude` hay `pi` ở terminal khác thì không có gì thay đổi. Khóa lạ trong file cấu hình được giữ nguyên; file hỏng được báo lỗi và để yên.

Muốn một phiên dev không động vào các file này, đặt `ARC_DEV_NO_GLOBAL_INSTALL=1` trước `task dev`; phiên đó dùng vault riêng trong thư mục data của nó và không đồng bộ steering hay skill vào các harness. Agent không hiện trạng thái thì xem `waveapp.log` rồi chạy lại `wsh install-agent-hooks` trong một terminal của arcterm.

## Trạng thái, tên và usage

- **Trạng thái** (`working`, `idle`, `asking`, chờ quyền) đến từ hook vòng đời của harness, qua `wsh agent-hook` (Claude), `wsh agy-hook` (Antigravity), `wsh codex-hook` (Codex) hoặc extension của pi. Agent đang làm mà terminal im quá 3 phút thì hàng của nó đọc `hung · no output Nm` (chỉ claude).
- **Tên phiên** trên sidebar là tiêu đề Claude Code tự đặt (`ai-title`), đi cùng sự kiện trạng thái. Đổi tên tay luôn thắng và không bị ghi đè.
- **Usage** (thanh context, chi phí phiên, quota 5 giờ và tuần): với Claude Code 2.1.287 trở lên, mod Claude báo qua `wsh agentstatus --usage` mỗi khi context, quota hay chi phí đổi; `statusLine` của bạn để nguyên. Bản cũ hơn thì arcterm bọc `statusLine.command` trong `wsh statusline`, chạy lệnh gốc của bạn với cùng stdin. Quota của tài khoản Claude khi không có phiên nào chạy do backend tự hỏi Anthropic (tối đa 5 phút một lần), xem [Usage](usage.md).

## Mod Claude

`claude/arc-mod` trong repo là một plugin Claude Code mà mọi phiên `claude` trong arcterm đều nạp. Nó:

- **Đưa câu hỏi lên cockpit.** `AskUserQuestion` dạng lựa chọn hiện thành thẻ trên Cockpit (và Jarvis, popup của con vật) bên cạnh hộp thoại của chính Claude; trả lời ở đâu cũng được. Câu hỏi dạng gõ chữ hay số để nguyên cho hộp thoại của Claude.
- **Báo trạng thái và usage**, kể cả lượt kết thúc không có câu trả lời (ngắt, lỗi API) mà Claude không chạy hook `Stop`.
- **Nhận lệnh từ cockpit**: prompt gửi từ cockpit (ví dụ composer của Jarvis, hay `wsh agents send`) vào phiên, nối vào lượt đang chạy khi được yêu cầu, hoặc yêu cầu compact.
- **Chặn một số lệnh shell**, bất kể prompt nói gì. Ví dụ dừng app bằng tên tiến trình (`taskkill /IM wave-tauri.exe`): bản dev và arcterm đã cài dùng chung tên, nên lệnh đó giết luôn arcterm đang chạy phiên này cùng mọi agent khác. Dừng theo PID thì được.
- **Hàng đợi lệnh nặng**: trước mỗi lệnh shell nó gọi `wsh jobslot`. Lệnh nặng (build, typecheck, cả bộ test, `npm install`) chờ đến lượt trong hàng đợi chung của wavesrv và giữ chỗ trong lúc chạy; bạn bấm **Skip** ở popover Jobs thì agent nhận "Not run: …" và nên tiếp tục mà báo là đã bỏ qua. Xem [Usage → Hàng đợi lệnh nặng](usage.md#hàng-đợi-lệnh-nặng). pi và Antigravity đi qua cùng hàng đợi.

`claude/arc-view-mod` là mod thứ hai, chỉ để vẽ các hàng transcript của prompt mà mod arc gửi vào. `claude/skim-mod` không được arcterm cài: Claude đánh dấu vài câu cần đọc trong một câu trả lời dài, mod tô sáng chúng, làm mờ phần còn lại, và `/skim` bật hoặc tắt việc làm mờ. Mod này được publish riêng ở [ttqteo/claude-skim](https://github.com/ttqteo/claude-skim). Kiểm tra mod bằng `claude plugin validate claude/arc-mod`.

## Codex

Codex báo trạng thái lên rail (working, idle, **chờ quyền** khi Codex hỏi duyệt một lệnh), kèm model, tên phiên (prompt đầu tiên) và việc đang làm (`running …`, `editing …`); sau khi arcterm khởi động lại, agent Codex đang chạy tự mở lại vào đúng phiên bằng `codex resume <id>`.

- **Cài gì**: khi có `~/.codex/`, arcterm thêm một handler `wsh codex-hook` vào `~/.codex/hooks.json` cho `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PermissionRequest`, `PostToolUse`, `Stop`, `Interrupt`, `PreCompact` và `PostCompact`. Hook của công cụ khác giữ nguyên chỗ: handler của arcterm được nối vào cuối mỗi event, hoặc ghi đè đúng chỗ cũ của nó.
- **Lần đầu: trust hook.** Codex chỉ chạy hook người dùng sau khi bạn duyệt nó. Mở `codex` trong một terminal của arcterm, gõ `/hooks` và trust các handler `codex-hook`. Lệnh hook không đổi giữa các lần cập nhật nên chỉ cần làm một lần; chưa trust thì Codex vẫn chạy bình thường, chỉ là rail không có trạng thái.
- **Chỉ báo, không chặn**: hook không in gì và luôn thoát 0, nên không đổi hành vi của Codex. Ngoài terminal của arcterm (kể cả app Codex desktop, dùng chung file này) nó không làm gì. Một `codex exec` chạy lồng trong block của agent khác không ghi đè trạng thái của agent đó.
- **Chưa có**: trả lời hộp duyệt quyền từ cockpit, và hàng đợi lệnh nặng (kể cả cho worker của run).
- **Run**: Codex làm worker của task trong plan, không bao giờ làm lead hay reviewer. Worker chạy với hai cờ bypass nên không cần trust hook trước; xem [Chọn route và model](orchestrator.md#chọn-route-và-model).

## Antigravity (agy)

Antigravity (`agy`) là một harness như Claude Code và pi: trạng thái trên rail, câu hỏi trên thẻ cockpit, mở và resume, Conversation History, token, và làm worker của task trong plan.

- **Cài gì**: khi có `~/.gemini/antigravity-cli/`, khóa `arcterm` trong `~/.gemini/config/hooks.json` đăng ký `PreInvocation`, `PreToolUse`, `PostToolUse` và `Stop`, mỗi cái gọi `wsh agy-hook <Event>`. Steering vào `~/.gemini/config/AGENTS.md`, skills vào `~/.gemini/config/skills/` (app desktop Antigravity đọc cùng thư mục, có chủ ý).
- **Lần đầu**: chạy `agy` một lần trong terminal trước. Phần onboarding và điều khoản có một đồng ý chia sẻ dữ liệu mà chỉ bạn quyết; arcterm không tự làm. Agent chưa qua bước này không báo trạng thái, và worker của run ở trạng thái đó bị coi là stall sau 5 phút chưa có token đầu tiên.
- **Câu hỏi**: `ask_question` của agy được trả lời trên thẻ cockpit; ngoài arcterm hook trả lời trung tính và agy hỏi trong UI của nó.
- **Rail không thấy được**: hộp xin quyền của agy (không có hook, nên không có trạng thái "chờ quyền"; worker của run chạy với `--dangerously-skip-permissions`), kích thước context (không có thanh context), và chi phí (token đếm được, chi phí hiện $0).
- **Run**: agy chỉ làm task của plan, không bao giờ làm lead hay reviewer.

## `wsh` cho agent

Agent chạy trong terminal của arcterm có `wsh` và dùng nó để nói chuyện với cockpit. Các nhóm lệnh chính:

| Lệnh | Dùng để |
|---|---|
| `wsh ask` | Hỏi người dùng một câu (có lựa chọn) và đợi câu trả lời trên cockpit |
| `wsh notify [tiêu đề]` | Gửi một thông báo (toast **Message**) |
| `wsh runs …` | `start`, `list`, `show`, `answer`, `cancel`, `land`, `ack`, `attention` |
| `wsh agents …` | `list` các tab agent, `send` tin cho một tab, `read` câu trả lời, `wait` đến khi một tab ngừng làm việc |
| `wsh ui …` | `reveal <address>` mở một run, terminal agent, record hay surface; `state` đọc người dùng đang nhìn gì; `actions` / `do` chạy một hành động của cockpit |
| `wsh protect -- <lệnh>` | Chạy một job dài với mọi lệnh nặng khác trong hàng đợi chờ đến khi nó thoát ([Giữ máy cho một job dài](usage.md#giữ-máy-cho-một-job-dài-wsh-protect)) |
| `wsh effort …` | Tạo và cập nhật initiative và chunk; `wsh effort chunk add … --proposed` đề xuất một chunk để bạn chấp nhận hoặc bỏ ([bên dưới](#đề-xuất-chunk)) |
| `wsh sessionideas …` | `list` các ý mà lượt quét phiên cũ tìm ra (`--json` để máy đọc), `keep <id> [--label "…"]` đặt một ý thành chunk `pending` trên initiative của nó hoặc thành ý mới, `drop <id>` bỏ nó; xem [Jarvis → From your sessions](jarvis.md#from-your-sessions-ý-còn-bỏ-ngỏ-trong-các-phiên-cũ) |
| `wsh jarvis dag …`, `wsh jarvis complete` | Trong terminal của lead hoặc worker: điều khiển DAG của run, kết thúc run hay task |

Lệnh run và DAG đầy đủ: [Orchestrator → CLI](orchestrator.md#cli). `wsh <lệnh> --help` in cú pháp của từng lệnh.

### Điều khiển run và agent khác

Từ bất kỳ terminal nào trong project:

```sh
wsh runs start "Thêm phân trang cho /orders"            # run Quick hoặc theo profile
wsh runs start --plan /abs/path/plan.md                  # run orchestrator từ một plan file
wsh runs route                                           # route lead / workers / reviewers mà run mới sẽ dùng, và nguồn của chúng
wsh runs route --worker-runtime claude --worker-model sonnet   # lưu mặc định workers cho project này (--global: mọi project)
wsh runs show <run-id>                                   # trạng thái, commit, usage, task, kết quả
wsh runs attention                                       # việc đang chờ người dùng
wsh agents list                                          # các tab agent đang chạy
wsh agents send <tab> "…"                                # nhắn cho một agent
wsh agents read <tab>                                    # đọc câu trả lời của nó
wsh agents wait <tab>                                    # chờ đến khi nó ngừng làm việc
wsh read <id>                                            # đọc thứ một id trỏ tới: agent, run, council, cặp judge, phiên cũ, initiative
```

**Nhắc tới một id để agent đọc.** Viết "đọc agent 5065bd8c rồi …", "council:0c28170c" hay một uuid trong prompt: hook của
arc mod đính thêm một dòng bảo agent đọc nó bằng `wsh read <id>` trước khi làm. `wsh read` tự nhận id là gì (hash trần,
hoặc `agent:` / `run:` / `council:` / `pair:` / `session:` / `effort:`) và in vài lượt cuối của agent, trạng thái run,
report và cả phần thảo luận của council, toàn bộ cuộc trò chuyện của một cặp agent làm việc và judge cùng phần đã chốt,
đã hỏi và còn mở (cặp đang chạy, đã kết thúc hay đồng bộ từ máy khác đều đọc được), hay chunk của initiative; một hash khớp
nhiều thứ thì nó liệt kê để chọn bằng `kind:id`. Đọc
không gửi gì sang agent hay council đó. Một hash trần đứng một mình (không có chữ agent/run/council… trước nó) không tính,
vì nó cũng có thể là commit. Trong ô chat, `@` rồi gõ `agent`, `run`, `council` hay vài chữ của tên liệt kê các agent đang
chạy, run và council của project phía trên danh sách file; chọn một mục thì ô nhập ghi `agent:<id>`. Prompt **bắt đầu**
bằng `@<tab id>` thì khác: nó được gửi thẳng sang tab đó.

Một run mà phiên agent bắt đầu bằng `wsh runs start` ghi lại phiên đó: header của run trên surface Agent có link `↰ <phiên>` và run sheet có dòng **started from**, cả khi chạy lẫn khi đã xong; header của phiên có link `↳` ngược về các run nó đã bắt đầu. `wsh runs start` không hỏi lại route: nó lấy route từ profile ([Jarvis → Profile](jarvis.md#profile-mặc-định-của-run-và-nguyên-tắc)) trừ khi bạn truyền cờ, nên xem `wsh runs route` trước khi chạy run tốn kém.

### Đề xuất chunk

Chunk agent tự thêm (phạm vi nó tìm ra, một cách chia việc nó gợi ý, cả một plan cho một ý tưởng) thì thêm bằng `--proposed`, không thêm thẳng:

```sh
wsh effort chunk add <initiative> "Cache the parsed feed" --stage "Cache layer" --proposed
```

Chunk `proposed` **không tính** vào `done/total` (kể cả dòng đầu của `wsh effort show`), và `wsh effort advance` không bao giờ bắt đầu nó. Nó hiện trên rail của agent, ở mục **Plan to review** của tab **Initiative**, ở hàng initiative trong Jarvis (`N proposed`) và thành một mục **plan** trong **Waiting on you**; bạn chấp nhận (thành `pending`), đổi tên hoặc bỏ từng chunk ([Agent → Plan to review](agent.md#plan-to-review-trên-rail)). Skill `effort-tracking` dạy agent quy tắc này: đề xuất những gì không ai yêu cầu, rồi dừng và nói rằng đã đề xuất. **Accept all and continue** gõ `Plan accepted, start with <chunk đầu>` vào terminal của agent để nó tiếp tục.

## Skills đi kèm

arcterm mang theo vài skill dạy agent dùng `wsh` và quy ước của cockpit. Mỗi lần launch agent, chúng được chép vào thư mục skills dùng chung rồi chiếu vào thư mục skills của từng harness ([Setup](setup.md)); sửa bản trong `skills/` của repo, không sửa bản đã chép.

| Skill | Dạy agent |
|---|---|
| `arc:runs` | Bắt đầu, theo dõi, hủy run; xem việc đang chờ người dùng; nhắn cho một agent khác |
| `arc:cockpit` | Cho người dùng xem một run, terminal, record hay surface; đọc họ đang nhìn gì |
| `arc:initiatives` | Theo dõi việc lớn bằng initiative và chunk (`wsh effort`), và đề xuất chunk mới bằng `--proposed` thay vì thêm thẳng |
| `arc:doc-review` | Xin người dùng review một bản sửa tài liệu (`.tex`, `.md`) rồi dừng |
| `arc:handoff` | Khi một plan viết xong, hỏi cách thực hiện bằng `AskUserQuestion` (Arc engine, Arc engine queued, inline, subagent-driven) thay vì hai lựa chọn của `writing-plans`; sau mỗi lần review, viết một khối `arc-review` để Chat vẽ kết quả thành thẻ verdict |
| `arc:design` | Làm mockup `.dc.html` nhiều artboard trong thư mục nháp bị gitignore; vẽ mỗi phương án UI thành một board thay vì ASCII |
| `arc:brainstorm` | Giữ trạng thái brainstorm trong `.superpowers/brainstorm/<chủ đề>/brainstorm.json` để arcterm hiện pane [Brainstorm](brainstorm.md) cạnh terminal |
| `arc:conductor` | Conductor của một initiative tự chạy ([Jarvis → Run autonomously](jarvis.md#run-autonomously-initiative-tự-chạy)): kickoff với bạn, chia chunk, giao từng chunk cho worker hoặc run orchestrator, trả lời worker, ghi mỗi quyết định thành ghi chú chunk |
| `arc:council` | Đề nghị một [Council](council.md) kèm chi phí ước tính khi cuộc trò chuyện có câu hỏi thật sự còn bỏ ngỏ, và chỉ mở khi bạn đồng ý; mở ngay khi bạn bảo; tóm tắt báo cáo khi xong |
| `arc:detach` | Chạy dev server, database hay watcher bằng `wsh detach` để nó sống tiếp khi terminal đóng hay arcterm khởi động lại |
| `arc:learn` | Ghi lại lời sửa hay lời dặn lặp lại của bạn (`wsh learn note`) để nó thành một luật bạn duyệt |
| `arc:notes` | Viết một ghi chú khi bạn bảo "note lại" (`wsh note add`); ghi chú nằm trong Search → Notes |
| `arc:research` | Giữ [sổ thí nghiệm](research.md) `.arc/research.yaml`: ký quy tắc hay đọc kết quả thì thêm hoặc sửa mục trong cùng commit; trích quy tắc nguyên văn, không sửa đoạn đã ký |
| `arc:steps` | Với việc từ ba bước trở lên, viết các bước thành một khối `arc-steps` trong câu trả lời và viết lại cả khối mỗi khi một bước đổi, để Chat hiện kế hoạch thành checklist; Chat chỉ vẽ khối này cho agent Claude Code |
| `arc:grill-me` | Chỉ khi bạn gõ `/arc:grill-me` (hoặc bảo "grill tôi đi"): agent phỏng vấn ngược, hỏi theo đợt về một ý còn lỏng cho tới khi hết giả định chưa nói ra, không ghi lại gì; agent không bao giờ tự với tới skill này |
| `arc:visual` | Khi một biểu đồ, hình minh họa, widget tương tác, quiz hay bản phác UI nhỏ giải thích tốt hơn chữ, viết một file HTML dưới `~/.arc/visuals` và nêu nó trong khối `arc-visual` để Chat vẽ ngay trong cuộc trò chuyện; Chat chỉ vẽ khối này cho agent Claude Code |

Với Claude Code, các skill này nằm trong arc mod (`~/.arc/claude-mod/skills/`, kèm luật bạn đã duyệt qua `wsh learn`) nên hiện tên `arc:<skill>`; harness khác (codex, pi…) đọc chúng từ vault với tên không có prefix (`runs`, `cockpit`, `initiatives`, `conductor`, `doc-review`, `handoff`, `design`, `brainstorm`, `council`, `detach`, `learn`, `notes`, `research`, `steps`, `visual`, `grill-me`).

## Xem thêm

- [Orchestrator](orchestrator.md) — lead, worker và `wsh jarvis dag`.
- [Usage](usage.md) — quota, token, hàng đợi lệnh nặng.
- `docs/agents/` — ghi chú kỹ thuật (tiếng Anh) về usage reporting, tên phiên tự động và Antigravity.
