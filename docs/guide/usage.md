# Usage: quota, token và RAM

Trang này nói về những chỗ arcterm cho bạn thấy agent đang tiêu gì:

- surface **Usage**: giới hạn 5 giờ và theo tuần của từng provider, lịch sử token, chi phí ước tính, và nút **Analyze** để Claude chỉ ra quota của bạn đi đâu;
- **quota** của từng provider (trên app bar ở cửa sổ hẹp, ở footer từ 1536 px), **chip cảnh báo** của cửa sổ hẹp (RAM thấp, hàng đợi lệnh nặng…) và bảng **Consumers** mở ra từ chúng, hoặc từ command palette (**Usage & RAM**);
- popover **Jobs** (palette → **Jobs**, hoặc chip cảnh báo khi hàng đợi có chuyện): các lệnh nặng (build, typecheck, cả bộ test) của mọi agent và run chờ đến lượt trong một hàng đợi chung, và popover cho thấy cái gì đang chạy, cái gì đang chờ.

Các trang liên quan: [Cockpit và khung ứng dụng](cockpit.md) (app bar, command palette), [Agent](agent.md) (thanh context và chi phí của từng agent), [Settings](settings.md) (tài khoản Claude), [Tích hợp agent](agent-integration.md) (agent báo usage về cockpit thế nào).

## Mở Usage

Bấm **Usage** trên nav rail, hoặc `Ctrl+4`, hoặc `Ctrl+G` rồi `u`. `Esc` (khi không đang gõ) về Cockpit. Surface không lọc theo project: app bar hiện `Default · <project>` chỉ để nhắc đây là project mặc định cho nơi khác, còn số liệu là của cả máy.

Surface tải lại mỗi 60 giây và bộ đếm "resets in …" chạy từng giây. Nếu một lần đọc thất bại, nó giữ số liệu cũ và hiện "Couldn’t refresh — showing the last loaded usage."

## Đọc màn Usage

<!-- shot: usage-claude-tab.png | Surface Usage ở tab Claude: dải tab nhà cung cấp, Live limits (5-hour, Weekly), bốn ô Historical, rồi hàng ba thẻ Daily / Where it goes / Models | Chạy dev app, `npm run cockpit:fixtures -- mixed` không cần; dùng scenario CDP `usage-charts` (nó nạp bucket giả vào localStorage `wave:dev-usage-buckets` và một snapshot quota `wave:ratelimits`), mở surface Usage (`Ctrl+4`) và chọn tab `[data-usage-harness="claude"]` -->

Từ trên xuống dưới:

1. **Tiêu đề** có nút chọn khoảng thời gian **7 days** / **All time** (mặc định 7 ngày; lựa chọn được giữ khi bạn đổi surface), và nhãn "N reporting" (số provider đang có số quota) khi có nhiều hơn một harness.
2. **Dải tab nhà cung cấp.**
3. Hàng **Live limits** và **Historical**.
4. Chỉ trên tab Claude: thẻ **Insights** và bảng **By session**.
5. Hàng ba thẻ: **Daily**, **Where it goes**, **Models**.

### Tab nhà cung cấp

Mỗi harness có số liệu hoặc có đọc được quota thì có một tab, sắp theo lượng token trong khoảng đang chọn (nhiều nhất đứng đầu), và tab **All** (ký hiệu Σ) ở cuối bên phải. Lúc đầu arcterm chọn tab nhiều token nhất; khi bạn bấm hoặc dùng `←`/`→` thì nó giữ lựa chọn của bạn. Nếu chỉ có một harness thì không có dải tab.

Mỗi tab ghi tên, một nhãn trạng thái và một dòng phụ:

| Thành phần | Ý nghĩa |
|---|---|
| **Live** | Một agent đang chạy báo quota ngay lúc này. |
| **Saved** | Chưa có agent nào báo; đây là lần đọc cuối được lưu, và dòng "Live limits" ghi `as of 12m ago`. |
| (không nhãn) | Provider này chưa từng báo cửa sổ quota nào (ví dụ pi, OpenCode, Antigravity). |
| Dòng phụ `5h 41% · wk 72%` | Phần trăm hai cửa sổ; nếu provider không báo cửa sổ nào thì thay bằng `1.2M tok`. |

Chọn tab nào thì mọi thứ bên dưới (ô số, biểu đồ, thẻ model) thu về harness đó. Tab **All** gộp tất cả. Vì mỗi tài khoản có quota riêng, ở tab **All** ô Live limits không lấy trung bình mà hiện cửa sổ đang gần chạm trần nhất và ghi tên provider của nó.

### Live limits

Hai ô: **5-hour** và **Weekly**. Mỗi ô có phần trăm đã dùng, thanh, và `resets in …`. Màu theo mức dùng: xanh lá đến 60%, vàng từ trên 60%, đỏ từ trên 85%.

- Trên tab Claude, ô **Weekly** có thể kèm dòng vàng `~100% by Thu 3pm`: dự đoán lúc cửa sổ tuần chạm 100% nếu bạn giữ nhịp dùng hiện tại. Dự đoán dựa trên hình dạng dùng theo thứ trong tuần từ lịch sử token đã tải, nên chỉ hiện khi nhịp hiện tại thật sự chạm trần trước lúc reset.
- Nút làm mới tròn bên phải tiêu đề **Live limits** (**Refresh usage**) đọc quota của Claude ngay, bỏ qua chu kỳ thăm dò. Nếu Anthropic đang giới hạn tần suất, nút cho biết `retry at HH:MM`.
- Nếu chưa có số nào, ô được thay bằng ghi chú "No quota reading".

Quota Claude chỉ có với gói thuê bao (Pro/Max); phiên dùng API key không báo cửa sổ nào. Các cửa sổ thuộc về **tài khoản Claude đang chọn** ([Settings → Agents](settings.md#agents)): đổi tài khoản thì Usage đổi theo. Khi không có session nào chạy, `wavesrv` tự đọc quota của tài khoản Default từ phiên đăng nhập của Claude Code, tối đa 5 phút một lần; tài khoản thêm bằng token thì chỉ có số khi một session của nó đã báo. Lần đọc cuối được lưu theo từng provider và về trống khi cửa sổ của nó đã qua.

### Historical

Bốn ô số, theo khoảng đang chọn. Đây là lịch sử bền: `wavesrv` quét transcript của các agent trên đĩa, nên số liệu có cả những session arcterm không chạy.

| Ô (7 days) | Ô (All time) | Ý nghĩa |
|---|---|---|
| **Tokens · today** | **Tokens · all time** | Ở tab **All** có dòng phụ tách theo harness. |
| **Tokens · 7 days** | **Daily avg** | Trung bình trên các ngày có hoạt động (`over N active days`). |
| **Reported cost · 7 days** | **Reported cost · all time** | Chỉ hiện khi có nguồn nào đó tự ghi chi phí; dòng phụ ghi nguồn. |
| **API-equivalent · 7 days** | **API-equivalent · all time** | `≈ $…`, kèm `N% of tokens priced`. |

> **Chi phí là ước tính, không phải hóa đơn.** "API-equivalent" nhân token với bảng giá theo triệu token được đóng gói sẵn trong app (không gọi mạng). Gói thuê bao không tính tiền theo token; con số cho bạn biết phần việc đó đáng giá bao nhiêu nếu trả theo API. "Reported cost" là con số mà chính nguồn ghi, khi nguồn có ghi.

Transcript được đọc ở: Claude `~/.claude/projects`, Codex `~/.codex/sessions`, OpenCode `~/.local/share/opencode/storage/message`, pi `~/.pi/agent/sessions`, Antigravity `~/.gemini/antigravity-cli/brain`. Các lần gọi nền của chính arcterm (tóm tắt, **Analyze**…) chạy ở chế độ print nên không bị tính vào số liệu.

### Daily, Where it goes, Models

- **Daily**: cột chồng theo ngày, mỗi harness một màu, chuyển giữa **Tokens** và **Spend**. Rê chuột lên cột để xem chi tiết; dòng cuối ghi ngày đỉnh (`peak 10-06 · 4.2M`). Ở **All time** với hơn 14 ngày có dải chọn khoảng bên dưới để thu hẹp.
- **Where it goes**: chia token và chi phí ước tính theo loại: **Cache read**, **Reasoning**, **Output**, **Cache write**, **Input** (loại nào không có thì ẩn). Dòng chú thích cho biết bao nhiêu phần trăm token là cache read, loại được tính giá rẻ hơn nhiều so với input.
- **Models**: tối đa 4 dòng cho mỗi nhà cung cấp upstream (ví dụ `anthropic`, `openai`): 3 model nhiều token nhất và một dòng `Other` gộp phần còn lại khi có hơn 4 model. Tooltip của tên model có đủ `provider/model`.

## Phân tích quota Claude bằng Analyze

Tab Claude có thêm mục **Insights**. Nó nhờ Claude đọc một bản tóm tắt chỉ chứa **con số theo từng tab** (không phải nội dung hội thoại) và nói quota đi đâu và nên đổi gì.

1. Mở tab **Claude** của Usage và chọn khoảng thời gian cần phân tích (7 days hoặc All time).
2. Chọn ngôn ngữ trả lời bằng nút **EN** / **VI** cạnh nút Analyze (setting `usage:insightslang`). Nếu thẻ đang hiện một kết quả bằng ngôn ngữ kia, bấm sẽ phân tích lại ngay bằng ngôn ngữ mới (một lần gọi Sonnet, như **Re-analyze**); chưa có kết quả thì lần **Analyze** đầu tiên dùng ngôn ngữ đó. Dòng phụ đề ghi ngôn ngữ của kết quả (`· VI`).
3. Bấm **Analyze** (hoặc `a`). Mất khoảng 30 giây; trong lúc đó thẻ ghi "Analysing…".
4. Đọc kết quả. Trên cùng là một câu tóm tắt; bên dưới là danh sách **Recoverable**: mỗi hàng là một cách sửa (context quá dài, Read quá lớn, Bash in quá nhiều, dùng Opus cho việc rõ ràng, resume tab đã nguội), xếp theo số tiền nó gỡ lại được nhiều nhất, ghi bằng % chi tiêu của khoảng thời gian (cách sửa dưới 1% bị ẩn). Chọn một hàng (click hoặc mũi tên lên/xuống) để xem ở cột phải: bằng chứng, cách sửa Claude viết, và các chip tab đứng sau nó; click chip để mở tab đó. Hàng **General tips** cuối danh sách là lời khuyên không đo từ số liệu của bạn. Các nhãn giữ tiếng Anh; chỉ phần chữ Claude viết theo ngôn ngữ đã chọn. Cửa sổ hẹp thì chip và cách sửa hiện ngay dưới hàng đang chọn. Kết quả lưu từ trước bản này vẫn hiện dạng văn bản cũ cho tới lần Re-analyze tiếp theo. Dòng phụ đề ghi giờ phân tích, khoảng thời gian và model (`analysed 14:30 · 7 days · sonnet`).
5. Muốn phân tích lại thì bấm **Re-analyze**. Nếu lần chạy lỗi, nút đổi thành **Try again** và kết quả trước (nếu có) vẫn nằm bên dưới thông báo lỗi.

<!-- shot: usage-insights-sessions.png | Tab Claude với thẻ Insights đã có kết quả (danh sách Recoverable, một hàng đang chọn với cách sửa và chip ở cột phải) và bảng By session bên dưới | Dùng scenario CDP `usage-insights-levers` (nó nạp session giả và một kết quả levers đã lưu); Usage → tab Claude, selector `[data-usage-levers]` và `[data-usage-sessions]` -->

Cần biết:

- Đây là một lần gọi `claude -p --model sonnet` và tốn quota Claude của bạn.
- Ngoài token theo loại, theo model, theo ngày, theo cỡ context, cold resume và subagent, bản tóm tắt còn đếm các **tool result quá lớn** (một kết quả hơn 20k ký tự, khoảng 5k token) theo tool, tách phần của cuộc hội thoại chính và của subagent, kèm ước tính chúng chiếm bao nhiêu phần cache write. Một kết quả như vậy (đọc cả file bằng `Read`, một lệnh in hết mọi dòng PASS) được ghi vào cache một lần rồi đọc lại ở mọi lượt sau.
- Mục "What to change" chỉ chọn trong một danh sách cách sửa có sẵn (đọc file theo đoạn, cho lệnh chỉ in lỗi, `/clear` giữa các việc, `/compact` trước khi rời máy khi cache còn nóng, chọn model từ đầu tab, chuyển quy trình riêng từ CLAUDE.md sang skill…), và chỉ khi số liệu cho thấy chỗ đó tốn.
- Kết quả được lưu trên đĩa, chỉ giữ lần mới nhất. Nó bị đánh dấu cũ khi quá 24 giờ, hoặc khi khoảng thời gian đang xem khác khoảng đã phân tích ("This analysis covers 7 days; the window shown is all time…"). Thẻ vẫn hiện kết quả cũ cùng lời nhắc phân tích lại.
- **Analyze bị giữ khi cửa sổ 5 giờ hoặc tuần của Claude đạt 95% trở lên**, để phân tích không ăn nốt phần quota cuối. Tooltip nói rõ: `Claude quota is at 96%, resets in 44m`. Bảng **By session** vẫn dùng được.
- Không có tab Claude nào trong khoảng đang chọn thì thẻ ghi "No Claude tabs yet, so there is nothing to analyse".
- Hai lần phân tích không chạy cùng lúc.

## Bảng By session

Một hàng cho mỗi tab Claude trong khoảng đang chọn, đắt nhất đứng đầu. Bảng cho thấy cái gì làm một tab tốn quota:

| Cột | Nội dung |
|---|---|
| **Tab** | Tên session (ai-title; `Untitled · <id>` nếu chưa có), chấm xanh `open` nếu tab còn mở, project, model, và các chip cảnh báo. Việc do engine chạy trong worktree hiện project là `engine run`. |
| **Share of window** | Phần chi phí của tab trong tổng chi phí Claude của khoảng đó. |
| **5h** | Phần cửa sổ quota 5 giờ tab đã dùng, tính cả subagent: phần trăm Live limits đọc được, chia theo token. `—` khi chưa đọc được quota hay giờ reset, hoặc tab không có token trong cửa sổ. |
| **Wk** | Như **5h**, cho cửa sổ tuần. Ghế Claude Team không có cửa sổ tuần nên luôn là `—`. |
| **Spend** | Chi phí ước tính. |
| **Context avg / peak** | Kích thước context trung bình và lớn nhất của các lượt chính. |
| **Cold** | Số lần *cold resume*: quay lại tab sau hơn 60 phút (cache 1 giờ đã hết) và phải ghi lại hơn 50k token cache. |
| **Subagents** | Phần chi phí đến từ subagent. |
| **Lived** | Tuổi thọ của session (`40m`, `1.5h`, `57h`). |

Các chip là phép kiểm xác định, không do model đoán:

| Chip | Điều kiện |
|---|---|
| `large context` | Context trung bình trên 200k |
| `cold resumes` | Từ 3 lần cold resume trở lên |
| `heavy subagents` | Subagent chiếm trên 50% chi phí của tab |
| `long-lived` | Sống hơn 24 giờ |

Bảng hiện 25 hàng đầu (`Top 25 of 314 · 61% of the window`); **Show all N** mở hết, **Show top 25** thu lại. Bấm một hàng (hoặc `Enter` khi con trỏ đang ở hàng đó) để mở: tab còn mở thì nhảy tới nó trong **Agent**, tab đã đóng thì mở transcript của nó.

## Thẻ Subagent cost

Dưới bảng **By session**, thẻ **Subagent cost** liệt kê chi phí các subagent đã chạy xong trong 30 ngày qua, theo loại
(`general-purpose`, `Explore`, `fork`…): số mẫu, trung bình và khoảng p25–p90, cùng dòng **All types** cho mọi loại.
Thẻ **Token burn** ước tính một lần spawn từ đúng những con số này: loại có từ 3 mẫu tính theo loại đó, còn lại theo
**All types** khi nó có từ 5 mẫu, không đủ nữa thì 1.5M mỗi agent. Dòng chưa đủ mẫu hiện mờ. Con số "about" trên thẻ
là trung vị, chi phí một subagent loại đó thường tốn (chừng một phần ba trung bình, vì vài subagent rất lớn kéo trung
bình lên); phần trăm cửa sổ và ngưỡng `tokengate:sharepct` vẫn tính theo trung bình, vì qua nhiều lần spawn cửa sổ trả
đúng trung bình. Trung vị từng loại xem bằng `wsh tokengate review`.

Mỗi lần spawn được ghi vào `~/.arc/tokengate/estimates.jsonl`. `wsh tokengate review` (mặc định 7 ngày, `--days N`)
so các ước tính đó với các subagent thực sự đã chạy: tỉ lệ thực tế ÷ con số thẻ đã nêu, tổng thực tế ÷ tổng ước tính
theo trung bình, và bao nhiêu lần rơi vào khoảng thẻ đã nêu. Một session `claude -p` không được tính: các bản ghi của nó
bị bỏ qua.

## Quota 5 giờ trên app bar và ở footer

Khi có ít nhất một cửa sổ 5 giờ đọc được, có một nút quota ở mọi độ rộng cửa sổ. Cửa sổ hẹp (dưới 1536 px): nút nằm trên app bar cạnh nút **+ New**, chỉ giữ logo, chữ **5h** mờ và phần trăm đã dùng. Từ 1536 px: app bar không còn số liệu nào và nút chuyển xuống **footer**, thành chữ thường (không khung, không thanh): `<RAM trống> GB free · <CPU>% CPU`, rồi với mỗi provider logo của nó cùng `5h <%> · <đếm ngược>` và `wk <%>`, đứng trước chip **Servers** (chip **Jobs** đứng trước RAM). Số vẫn đổi vàng và đỏ như dưới đây.

- Màu số theo mức đã dùng: màu thường đến 60%, vàng từ trên 60%, đỏ từ trên 85%.
- Ở cửa sổ hẹp, cửa sổ tuần (**wk**) không hiện lúc bình thường. Với Claude, dải cảnh báo phía trên ô nhập của Chat nhắc khi gần giới hạn tuần hoặc 5 giờ. Với provider mà dải đó không đọc (Codex và các provider khác), khi cửa sổ tuần quá 85% thì **chip cảnh báo** hiện logo provider kèm `wk 92%` ([Cockpit → Chip cảnh báo](cockpit.md#chip-cảnh-báo)).
- Rê chuột để xem "Token use by agent": mọi cửa sổ (5h và wk) của từng provider kèm phần trăm, dòng 5h có đếm ngược tới lúc reset (`1h55`); với Claude có cả token đã dùng trong cửa sổ và giờ reset của cửa sổ tuần.
- Bấm vào mở **Consumers** ở view **Tokens**; bấm vào phần RAM (ở footer, cửa sổ rộng) thì mở ở view **RAM**. Từ footer bảng mở lên phía trên.

Nút làm mới quota chỉ có ở surface Usage; số trên app bar hay footer tự cập nhật, và đổi sang tài khoản Default sẽ đọc quota ngay.

Jarvis (con vật đi dọc đáy cửa sổ) cũng phản ánh quota: nó có dáng mệt khi cửa sổ vượt 60%. Ngoài việc giữ **Analyze** ở 95%, arcterm không có cơ chế tự giữ run hay chặn agent khi quota gần cạn: các con số để bạn tự quyết.

![Phần phải của app bar ở cửa sổ rộng, ảnh chụp trước khi các số liệu chuyển xuống footer: RAM trống "N GB free" và hai thanh 5h/wk kèm vạch tiến độ](images/usage-appbar-meters.png)

## RAM và Consumers

RAM trống hiện ở footer khi cửa sổ rộng từ 1536 px, và đổi màu khi sắp hết. Ở cửa sổ hẹp nó không có chip riêng: khi RAM trống dưới 512 MB, hoặc Arc dùng nhiều CPU/RAM, **chip cảnh báo** hiện kèm dấu ⚠ (xem [Cockpit → Chip cảnh báo](cockpit.md#chip-cảnh-báo)). Tooltip của chip liệt kê mọi cảnh báo đang đúng. Muốn xem RAM bất cứ lúc nào, mở **Consumers** bằng command palette (**Usage & RAM**): đầu bảng ghi RAM trống trên tổng, các hàng ghi RAM mỗi agent. RAM ước tính mỗi worker và mỗi tác vụ nặng (đo thực hoặc mặc định), số agent đang chạy và còn chỗ cho khoảng bao nhiêu worker nữa nằm trong tooltip của chip RAM (ở footer rộng hoặc gờ chế độ Float); hộp New và các bộ chỉnh số worker cũng cảnh báo khi bạn chọn nhiều hơn RAM chứa được.

Bấm số quota trên app bar hay ở footer (view **Tokens**) hoặc chip cảnh báo khi nó báo RAM (view **RAM**), hoặc chọn **Usage & RAM** trong palette, để mở **Consumers**: bảng thả xuống ngay dưới nút bạn bấm (từ footer thì mở lên phía trên; mở từ palette thì treo ở số quota đang hiện, hoặc ở đầu phải của app bar khi không có số nào trên màn hình), liệt kê mọi agent đang chạy. `Esc` hoặc bấm ra ngoài để đóng. Bảng tự đọc lại mỗi 5 giây khi đang mở; nếu một lần đọc thất bại, nó mờ đi và ghi `Couldn't read usage · last at 14:02`.

![Bảng Consumers ở view RAM: tiêu đề "N GB free of M GB", các hàng agent (chấm trạng thái, tên, project, model, RAM, → Sonnet, Stop), nhóm "Run xxxxxxxx" cho worker, và phần arcterm (Interface, Server, Host, Terminals, Total, with agents)](images/usage-consumers-ram.png)

| | View **RAM** | View **Tokens** |
|---|---|---|
| Tiêu đề | `1.3 GB free of 16 GB` | `Tokens, last 10 min · 5h quota 62%` |
| Mỗi hàng | RAM của agent | Token và chi phí ước tính trong 10 phút gần nhất, cache read không tính |
| Cuối bảng | Phần **arcterm**: **Interface**, **Server**, **Host**, **Terminals**, **Agents** (RAM của mọi agent cộng lại), và **Total, with agents** (mọi thứ arcterm chạy, kể cả mọi agent) | — |
| Dấu ⚠ | — | Agent đốt nhiều nhất, khi quá 500.000 token trong 10 phút ("Spending fastest") |

Hai view là hai cách nhìn cùng một danh sách. Thứ tự hàng được chốt lúc bảng mở và giữ nguyên trong khi bảng còn mở, nên đổi view hoặc có số đọc mới không làm hàng nhảy. Worker của một run nằm dưới nhãn `Run <8 ký tự đầu>`; các agent bạn tự mở nằm ở nhóm đầu, không nhãn.

Mỗi hàng có:

- **tên agent**: bấm để đóng bảng và mở agent đó;
- **→ Sonnet** (chỉ với agent Claude đang chạy Opus): chuyển session sang Sonnet bằng `/model sonnet`. Nếu agent đang giữa một lượt, toast ghi rằng nó đổi từ lượt kế tiếp;
- **Stop**: kết thúc session của agent, có hỏi xác nhận (hộp thoại **Close agent** như khi bạn đóng agent thường). Với worker của run, **Stop** hỏi "Stop worker": task dừng và không được thử lại, các task phía sau chờ cho đến khi bạn **Retry** hoặc **Skip** nó trong run.

**Đóng nhiều agent một lần.** Rê chuột lên một hàng, chấm trạng thái (hoặc mặt trăng của agent đang ngủ) thành ô tick; tick một ô là ô tick hiện ở mọi hàng. Ô tick cạnh nhãn **Sleeping** chọn hết các agent đang ngủ, bấm lần nữa để bỏ chọn. Khi có hàng được tick, thanh dưới danh sách ghi `N selected` kèm **Clear** và **Close N agents**. Nếu trong đó có agent đang working, nút ghi thêm `· 1 working` và hỏi xác nhận trước; còn không thì đóng luôn. Conversation của các agent đã đóng vẫn nằm dưới **Conversations** để resume. Lead và worker của một run không có ô tick: chúng đóng cùng run.

**Open Usage** ở chân bảng đưa bạn về surface Usage.

<!-- shot: usage-consumers-tokens.png | Bảng Consumers ở view Tokens: tiêu đề kèm "5h quota", cột "tokens · $", một hàng có dấu cảnh báo "Spending fastest", nút → Sonnet ở hàng Opus | Scenario CDP `consumers-popover`; bấm `[data-usage-meters]`, bảng là `[data-consumers-panel][data-sort="tokens"]`, dấu cảnh báo `[data-consumer-burn]` -->

## Hàng đợi lệnh nặng

`go build`, `cargo`, `tsc` và cả bộ test đều ngốn RAM, nên vài run chạy chung là máy swap rồi đứng. Vì vậy mọi lệnh **nặng** xếp vào **một hàng đợi chung**, và mặc định máy tự điều phối: lệnh chạy ngay khi còn đủ RAM, chỉ phải chờ khi chạy nó sẽ đẩy máy sát mức lag. Hàng đợi nhận:

- **lệnh shell của agent** khi nó nặng. Trước mỗi lệnh, mod Claude, extension pi và hook Antigravity hỏi `wsh jobslot`: lệnh thường chạy ngay, lệnh nặng chờ đến lượt rồi giữ chỗ trong lúc chạy. Lệnh nặng Claude chạy ngầm (`run_in_background`) cũng vậy: mod đặt `wsh jobslot --hold-parent` trước nó, nên lệnh chờ đến lượt ngay trong shell chạy ngầm (vị trí trong hàng hiện ở output của lệnh), và wavesrv giữ chỗ đến khi shell đó thoát;
- **Verify** và **Final** của một run (luôn luôn), cùng **Setup** và **Check** khi lệnh của chúng nặng. Chúng xếp chung hàng với lệnh của agent.

"RAM đủ" tùy hệ điều hành:

- **macOS**: theo **memory pressure** của chính macOS (biểu đồ xanh/vàng/đỏ trong Activity Monitor), vì nó đã tính bộ nhớ nén và swap. Con số "RAM trống" trên Mac thì bỏ sót cả hai nên luôn thấp, kể cả khi máy còn chạy mượt. Xanh: lệnh chạy ngay; riêng khi một lệnh nặng mới chạy chưa được 60 giây (chưa lên tới đỉnh RAM, nên biểu đồ chưa thấy nó), lệnh sau chỉ chạy kèm nếu RAM trống đủ cho cả hai (lý do `needs 3 GB, 0.4 GB free`), không thì chờ hết 60 giây đó. Vàng: từng cái một, lệnh sau chờ đến khi không còn lệnh nặng nào chạy (lý do `memory pressure high, one at a time`). Đỏ: cũng từng cái một như vàng, lệnh mới chờ đến khi không còn lệnh nặng nào chạy (`memory pressure critical`), để agent vẫn tiến lên được thay vì đứng chờ không hạn.
- **Windows**: so **commit charge** (tổng bộ nhớ đã cấp, cột Committed trong Task Manager → Performance → Memory) với RAM thật. Dưới RAM: RAM trống phải đủ cho đỉnh RAM của lệnh cộng 512 MB chừa cho phần còn lại của máy (lý do `needs 3 GB, 1.2 GB free`). Vượt RAM, tức máy đã bắt đầu đẩy ra pagefile: lệnh chạy từng cái một (`memory pressure high, one at a time`). Từ 130% RAM trở lên mà RAM trống dưới 1/10 (trước 2026-11-19 là 1/5), lúc cả máy, kể cả Docker, bò theo ổ đĩa: vẫn từng cái một, lệnh mới chờ đến khi không còn lệnh nặng nào chạy (`memory pressure critical`). Trước đây mức này chặn hết, agent đứng chờ mãi đến khi phải bấm Pause, mà Pause lại thả mọi lệnh chạy cùng lúc.
- **Linux** (và khi không đọc được): theo luật RAM trống ở trên.

Đến trước chạy trước. Lệnh thiếu RAM chờ ở đầu hàng và tự chạy khi RAM trống lại; bạn cũng có thể duyệt cho nó chạy ngay (**Run now**) hoặc bỏ nó (**Skip**) trong popover. Một lệnh chờ bao lâu cũng được; không có hạn.

Bộ chọn **Slots** ở đầu popover bên dưới đặt cách hàng đợi cho lệnh chạy, có tác dụng ngay:

| Chọn | Lệnh đứng đầu hàng bắt đầu khi | Ghi vào |
|---|---|---|
| **Auto** (mặc định) | RAM đủ, và số lệnh nặng đang chạy ít hơn một lệnh cho mỗi 6 luồng CPU (2 trên máy 12 luồng, 1 trên máy 8 luồng) | `jobs:mode` = `auto` |
| **1–4** | số lệnh đang chạy ít hơn số đã chọn, và RAM đủ | `jobs:slots`, cùng `jobs:mode` = `slots` |
| **Off** | ngay lập tức: không lệnh nào phải chờ, kể cả khi thiếu RAM | `jobs:mode` = `off` |

Ở **Auto**, lệnh vừa bắt đầu vẫn tính đủ đỉnh RAM của nó trong 60 giây đầu (trên Windows), nên hai build lớn không cùng lúc lấy hết chỗ RAM còn trống. Auto canh cả CPU: mỗi 6 luồng CPU chạy một lệnh nặng, vì 3–4 typecheck và build cùng lúc làm máy 12 luồng giật dù RAM còn dư; lệnh tiếp theo chờ với lý do `CPU busy, 2 at a time`. Lời gọi của council (`claude -p` chờ mô hình trả lời, không tốn CPU) không tính vào giới hạn này. Muốn chặt hơn nữa, chọn **1**. Riêng lệnh e2e và smoke (`scripts/e2e.sh`, `node scripts/smoke.mjs`, `npm run smoke`, `npx playwright test`, một script npm/pnpm tên có `e2e` hay `smoke`) luôn chạy từng cái một dù RAM còn đủ, vì mỗi lệnh chạy Chromium, thường còn bật server và build frontend, nên hai lệnh cùng lúc là đầy CPU (lý do `an e2e or smoke run is running`); lệnh nặng khác vẫn chạy kèm được. Lệnh bọc trong `timeout 1500 …` cũng được nhận ra. Ở **Off**, các lệnh vẫn hiện trong popover để bạn thấy cái gì đang chạy.

Muốn tạm tắt hàng đợi, bấm **1h** hoặc **4h** ở dòng **Pause the queue for** trong popover. Trong thời gian đó mọi lệnh nặng chạy ngay như ở **Off**, chip cảnh báo ghi `Jobs paused 3h 12m`, và khi hết giờ hàng đợi tự bật lại với lựa chọn Slots cũ. **Resume** bật lại sớm. Pause ghi giờ hết hạn vào `jobs:pauseuntil` (Unix ms) trong settings của riêng máy này, không đồng bộ qua vault sang máy khác, nên vẫn còn sau khi khởi động lại app.

Khi lệnh nặng của một agent đang chờ, hàng của agent đó trong cây agent và header của nó ghi `queued #2` thay cho working; rê chuột lên để xem lệnh và lý do chờ, bấm để mở popover.

### Popover Jobs và chip cảnh báo

Khi cửa sổ rộng từ 1536 px, app bar có chip **Jobs** mỗi khi hàng đợi có gì (`1 running`, `1 · 2 queued`), bấm để mở popover. Ở cửa sổ hẹp, hàng đợi chạy bình thường thì không có gì hiện ở đó. Mở popover **Heavy jobs** bằng command palette (**Jobs**), hoặc bằng chip cảnh báo khi hàng đợi có chuyện; `Esc` hoặc bấm ra ngoài để đóng. Chip cảnh báo ([Cockpit → Chip cảnh báo](cockpit.md#chip-cảnh-báo)) hiện kèm ⚠ khi:

- có lệnh đã chờ quá 5 phút (`Jobs waiting 12m`, thường là thứ đang giữ chỗ bị kẹt), hoặc chỉ có lệnh chạy ngoài hàng đợi (`2 jobs ran unqueued`);
- hàng đợi đang bị giữ (`Jobs held · 2 queued`, ví dụ sau Clean Slate) hoặc đang pause (`Jobs paused 58m`).

Bấm chip mở popover. Chế độ Float giữ chip Jobs gọn của nó trên gờ dưới cửa sổ.

<!-- shot: usage-job-queue.png | Popover Heavy jobs mở từ command palette (Jobs): bộ chọn Slots ở đầu, một lệnh đang chạy (`task check:ts`, chấm accent) và ba lệnh đang chờ (`npm install`, `go test ./...`, `cargo build`) đánh số 2–4, mỗi hàng có RAM đỉnh kèm `est.` (các job tiêm vào chưa có số đo), thời gian chờ, nguồn và lý do `slot busy`, nút Run now / Skip | Scenario CDP `jobqueue-chip` (`task verify:ui -- jobqueue-chip`); ảnh `cdp-shots/jobqueue-chip-panel.png`, popover là `[data-job-queue-panel]` -->

Popover xếp lệnh đang chạy lên trước (lệnh chạy lâu nhất ở trên cùng), rồi hàng đợi theo thứ tự sẽ được phục vụ. Mỗi hàng có hai dòng:

| Thành phần | Ý nghĩa |
|---|---|
| Dòng đầu | Chấm accent (đang chạy) hoặc số thứ tự trong hàng; tên lệnh (`task check:ts`); đỉnh RAM hàng đợi tính cho lệnh, kèm `measured` (đo từ các lần chạy trước) hoặc `est.` (ước lượng theo bảng); thời gian đã chạy, hoặc `waiting 20s` với lệnh đang chờ. |
| Dòng thứ hai | Nguồn của lệnh: tên agent (`an agent` khi chưa biết tên), hoặc `Run 700db4 · Verify` cho một bước của run. Lệnh đang chờ có thêm lý do: `slot busy` (mọi chỗ đang bận) hoặc `needs 3 GB, 1.1 GB free` (chưa đủ RAM). |
| ↗ | Mở agent hoặc run đó. |
| **Run now** | Bắt đầu ngay, bỏ qua cả số chỗ lẫn RAM. Máy có thể swap và chậm đi. |
| **Skip** | Bỏ lệnh khỏi hàng; agent của nó nhận "Not run: …" (xem dưới). Hàng của run (Verify, Final, Setup) không có **Skip**: bỏ Verify là làm hỏng bước merge. |

Khi hàng đã trống mà popover còn mở, nó ghi "No heavy jobs running."

### Trong terminal của agent

Trong lúc chờ, transcript của agent ghi chỗ của nó:

> Queued #2 — waiting behind task check:ts (run 700db4)

Claude ghi dòng này trong transcript, pi ghi ở dòng trạng thái. Phần trong ngoặc chỉ có khi lệnh đứng trước thuộc về một run.

Nếu bạn **Skip** một lệnh, agent nhận lời nhắn "Not run: …" dặn không thử lại và ghi rõ trong báo cáo là đã bỏ qua. Vì vậy Skip là quyết định của bạn: đừng ép agent chạy lại.

### Chỗ thuộc về một tiến trình còn sống

Lệnh chạy xong, agent sập hoặc tab đóng thì chỗ được trả lại. Phòng khi một tiến trình bị bỏ quên, chỗ của một agent giữ quá 60 phút bị lấy lại; chỗ của run sống đúng bằng bước của run; chỗ của `wsh protect` giữ đến khi lệnh của nó thoát, dù bao lâu.

Antigravity và lệnh Claude chạy nền (`run_in_background`) không báo lúc lệnh xong, nên chúng chờ đến lượt rồi trả chỗ ngay: hàng đợi chỉ xếp thứ tự lúc chúng **bắt đầu**.

### Giữ máy cho một job dài: `wsh protect`

Một job dài và nhạy thời gian (một lần đo độ tin cậy chạy container Docker, một benchmark) mất CPU, RAM và đĩa mỗi khi build, typecheck hay bộ test của agent khác chạy cạnh nó, và ra các lỗi giả (timeout, crash). Chạy nó qua `wsh protect`:

```
wsh protect -- python scripts/audit_guard.py
```

- `wsh` chạy lệnh như một tiến trình con, stdin, stdout và stderr đi thẳng qua, và thoát với mã thoát của lệnh. Lệnh chạy đúng như viết, không qua shell: một pipeline thì bọc trong một shell, `wsh protect -- bash -c "a && b"`.
- Yêu cầu của nó **vượt lên trước** mọi lệnh đang chờ, rồi chờ mọi lệnh nặng **đang chạy** xong (không lệnh nào bị giết). Nó chạy rồi thì mọi lệnh nặng khác chờ, của agent lẫn bước của engine (Verify, Final, Setup nặng), với lý do `protected: <lệnh> is running`.
- Nó giữ chỗ cả khi hàng đợi **Off** hay đang **Pause**: đó là ngoại lệ duy nhất của "Off không bắt lệnh nào chờ". Lệnh kết thúc thì Off và Pause chạy lại như cũ.
- Chỗ giữ đến khi lệnh thoát; giới hạn 60 phút không áp dụng. Chạy được từ terminal bạn gõ, từ agent (cả `run_in_background`), hay dưới `wsh detach`. Hai `wsh protect` cùng lúc thì cái sau chờ cái trước.
- Chip Jobs của Float ghi `Protected` (`Protected · 2 queued`, kèm khiên), và popover xếp lệnh đó lên đầu với tag **Protected** và không có Skip. Các lệnh chờ nó vẫn có **Run now** (đẩy một lệnh qua ngay) và **Skip**.

Những gì nó **không** giữ lại:

- Lệnh nhẹ (git, đọc file, một test đơn lẻ) và các ghế council.
- Một run đang chạy vẫn khởi động worker mới: chỉ các bước xếp hàng của nó chờ.
- Việc ngoài hàng đợi của arcterm: lệnh docker bạn tự gõ, build của IDE, và `docker compose up` chạy foreground (nó chạy đến khi dừng, như một dev server).

Ngoài arcterm, hoặc khi arcterm không trả lời, lệnh vẫn chạy và `wsh` in cảnh báo ra stderr. Nếu mất kết nối giữa chừng (arcterm khởi động lại), `wsh` cảnh báo, thử lại mỗi 5 giây, rồi xin Protect lại: nó lại vượt lên trước và chờ các lệnh nặng đã bắt đầu trong lúc mất kết nối.

### Không xếp hàng, và khi hàng đợi hỏng

- Dev server (`task dev`, `tauri dev`, và `docker compose up` không có `-d`) chạy đến khi bạn dừng nó, nên không bao giờ xếp hàng.
- Lệnh bạn gõ trong một terminal không đi qua hàng đợi (không hook nào thấy chúng). Codex và OpenCode cũng không.
- Hàng đợi hỏng thì lệnh vẫn chạy: nếu `wsh jobslot` gặp lỗi (wavesrv cũ, mất kết nối), agent cứ chạy lệnh của nó. Khởi động lại wavesrv làm trống hàng và các lệnh đang chờ chạy luôn. Hàng đợi không bao giờ chặn một agent chỉ vì nó hỏng.

### Lệnh nào là nặng

Lệnh được coi là nặng, kèm ước lượng đỉnh RAM tính trên Mac Apple silicon 8 GB. Bảng này chỉ là số **dự phòng**: hàng đợi dùng nó cho một lệnh chưa được đo, còn khi đã đo thì số đo thay thế (xem "Hàng đợi tự học đỉnh RAM" bên dưới):

| Lệnh | RAM ước tính |
|---|---|
| `task tauri:build` (và `npm run build`) | 3,5 GB |
| `cargo tauri build`, `task dev`, `vite build`, `task check:ts` (và `tsc`) | 3 GB |
| `go test ./...`, `node scripts/verify.mjs` | 2,5 GB |
| `cargo build`, `cargo test`, `vitest` chạy toàn bộ, `go test pkg/orchestrate` | 2 GB |
| `docker build`, `docker buildx build`, `docker compose build`, `docker compose up -d` | 2 GB |
| `task build:backend` | 1,5 GB |
| `npm install` (và `task init`) | 1 GB |

Một file test đơn lẻ hoặc lọc theo tên (`-run`, `-t`) là nhẹ và không bao giờ xếp hàng. Lệnh docker chạy trong daemon (trên Windows và macOS là một VM), ngoài cây tiến trình mà arcterm đo, nên số trong bảng là số chúng dùng mãi, không bị số đo thay. Bảng lệnh nằm trong `pkg/memgate/memgate.go`.

### Hàng đợi tự học đỉnh RAM

Số trong bảng là một lần đo trên một máy, nên `task check:ts` tính 3 GB cả trên repo nhỏ, còn `make build` hay `gradle build` không có trong bảng thì không bao giờ xếp hàng. Vì vậy arcterm học đỉnh RAM thật của từng lệnh:

- **Đo.** Khi một lệnh Bash của agent Claude chạy, wavesrv cộng RAM của cả cây tiến trình của lệnh đó mỗi ~2 giây và giữ số lớn nhất làm đỉnh của lần chạy. Lệnh kết thúc trước lần đo đầu tiên thì không được ghi.
- **Dùng số đo.** Với mỗi cặp (lệnh, dự án), arcterm giữ đỉnh của 5 lần chạy gần nhất; lần sau hàng đợi tính **số lớn nhất trong đó × 1,2**. Lấy số lớn nhất chứ không lấy trung bình, vì tính thiếu thì máy swap, còn tính thừa chỉ chờ lâu hơn một chút. Chưa đo lần nào thì dùng số trong bảng. Dự án là thư mục git gốc của agent; worktree của một run tính về checkout chính, nên các lần chạy của run dùng lại số đã đo.
- **Lệnh ngoài bảng.** Lệnh có chương trình mà bảng không có quy tắc (`make build`, `gradle build`, `mvn package`; khóa là chương trình cùng từ đầu tiên không phải cờ) mà một lần chạy đo được **từ 1 GB trở lên** thì từ lần sau xếp hàng như lệnh trong bảng; wavesrv ghi danh sách đó vào `~/.arc/jobslot-learned.json` để `wsh jobslot` biết mà không phải hỏi từng lệnh. Lệnh học được mà 5 lần chạy gần nhất ở mọi dự án đều dưới 1 GB, hoặc 30 ngày không chạy, thì trở lại nhẹ. Dự án chưa chạy lệnh đó lần nào dùng số lớn nhất đo được ở dự án khác. Lệnh mà chương trình đã có trong bảng (`go test -run X`) giữ nguyên kết luận của bảng.
- **Lệnh trong bảng luôn xếp hàng**, dù số đo nhỏ đến đâu: ở chế độ Auto hàng đợi còn giới hạn số lệnh nặng theo CPU, mà các lệnh này ngốn nhiều CPU.
- **Popover cho biết nguồn của số.** Sau RAM của mỗi hàng là `measured` (số đo) hoặc `est.` (ước lượng theo bảng); rê chuột vào RAM để xem quy tắc và các lần chạy đã đo.
- **Không đo được.** Lệnh của pi và Antigravity không được đo (chỉ lệnh Bash của Claude Code được đo), nhưng chúng vẫn dùng số Claude đã đo cho cùng lệnh và dự án; Codex và OpenCode không đi qua hàng đợi. Lệnh ghép nhiều bước nặng (`make build && pnpm test`) không được ghi vì không chia được đỉnh của cây tiến trình; lệnh qua công cụ PowerShell và các bước Setup, Verify, Final của run vẫn dùng số trong bảng.
- **Bỏ một lần đo sai.** Một lần đo lệch hẳn (ví dụ 10,6 GB giữa các lần 1–4 GB) giữ con số của lệnh đó cao suốt 5 lần chạy tiếp theo. Chạy `wsh jobslot forget <lệnh>` trong thư mục của dự án để bỏ đỉnh lớn nhất: `<lệnh>` là tên hiện trong popover (`scripts/verify.mjs`, `task check:ts`) hoặc cả dòng lệnh. Lệnh in ra những gì đã bỏ, những gì còn giữ và con số mới. `--all` bỏ hết các đỉnh đã đo, và lần chạy sau dùng lại số trong bảng. Đừng sửa tay `jobpeaks.json`: wavesrv chỉ đọc file này lúc khởi động và ghi đè nó sau mỗi lần đo.
- **Nơi lưu.** Đỉnh nằm trong `jobpeaks.json` ở thư mục dữ liệu của app. Chỉ app đã cài hook toàn cục mới ghi `~/.arc/jobslot-learned.json`; app dev (worktree) giữ những gì nó học trong thư mục dữ liệu riêng.

Ngoài hàng đợi, arcterm cảnh báo sớm hơn: hộp thoại **New** ghi rõ khi RAM trống không đủ cho thêm một agent hay worker (vẫn cho chạy), và các bộ chỉnh số worker của run cảnh báo khi bạn chọn nhiều hơn số RAM chứa được.

## Phím tắt của Usage

| Phím | Tác dụng |
|---|---|
| `←` / `→` | Tab nhà cung cấp trước / sau (tab nhiều token nhất đứng đầu, **All** ở cuối) |
| `j` / `k` hoặc `↓` / `↑` | Trên tab Claude: di chuyển trong bảng **By session** |
| `Enter` | Trên tab Claude: mở hàng đang chọn |
| `a` | Trên tab Claude: **Analyze**. Không làm gì khi đang phân tích, không có tab Claude nào, hoặc quota ở mức 95% trở lên |
| `Esc` | Về Cockpit |

Danh sách đầy đủ ở [Phím tắt](../keyboard-shortcuts.md).
