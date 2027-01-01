# Cockpit và khung ứng dụng

**Cockpit** là surface tổng quan của arcterm: mọi agent đang chạy hiện thành các thẻ, bạn nhìn một lượt là biết cái nào đang làm, cái nào đang chờ bạn trả lời, cái nào vừa xong. Từ đó bạn trả lời câu hỏi, nhắn thêm một câu, mở terminal hoặc đẩy một agent xuống nền mà không phải rời màn hình.

Trang này gồm hai phần:

1. **Màn Cockpit** — dải tab trạng thái, dải **Needs you**, lưới thẻ, rail **Events** và các phím triage.
2. **Khung ứng dụng** — những thứ luôn có mặt ở mọi surface: app bar (chọn project, **+ New**, CPU và RAM của máy, quota của từng provider, chip cảnh báo khi có gì đó không ổn), nav rail bên trái, thông báo, con vật Jarvis và command palette (nơi có **Servers**, báo lỗi, phím tắt và số phiên bản). Cửa sổ rộng từ 1536 px có thêm footer, nơi có gợi ý phím và **Servers**; hẹp hơn thì gọn lại ([Cửa sổ rộng và hẹp](#cửa-sổ-rộng-và-hẹp)).

Các trang liên quan: [Agent](agent.md) (terminal thật của từng agent), [Jarvis](jarvis.md) (brief, run, initiative), [Orchestrator](orchestrator.md) (thẻ của một run), [Usage](usage.md) (thống kê token), [Settings](settings.md), và danh sách đầy đủ ở [Phím tắt](../keyboard-shortcuts.md).

> Trong trang này `Ctrl` là phím chuẩn trên Windows; trên macOS các phím của app dùng `Cmd` thay cho `Ctrl` (ví dụ `Cmd+P`). `Ctrl+Tab` và `Ctrl+C` luôn là Control.

## Bố cục chung

```
┌───────────────────────────────────────────────────────────────────────────┐
│ App bar:  arcterm / <project ▾>     quota 5h · [ ! cảnh báo ] · [ + New ] │
├──────┬──────────────────────────────────────────────────────┬─────────────┤
│ Nav  │  Surface đang mở                                     │  Rail       │
│ rail │  (Cockpit: tab, Needs you, lưới thẻ)                 │  (Events)   │
└──────┴──────────────────────────────────────────────────────┴─────────────┘
```

Giữa app bar để trống trên Cockpit (kéo để di chuyển cửa sổ; `Ctrl+P` mở palette; trên surface Agent chỗ đó là header của agent đang chọn) và đáy cửa sổ là footer khi cửa sổ rộng, hoặc mép của surface khi hẹp. Hình trên là cửa sổ hẹp.

![Toàn cảnh Cockpit với app bar, nav rail, bốn tab trạng thái, vài thẻ agent (một thẻ đang hỏi) và rail Events bên phải; ảnh chụp trước khi dải gợi ý phím ở đáy bị bỏ, nay đáy cửa sổ không còn dải nào](images/cockpit-overview.png)

## Mở Cockpit

- Bấm **Cockpit** ở đầu nav rail, hoặc `Ctrl+1`, hoặc `Ctrl+G` rồi `c`.
- Từ Jarvis, Usage, Code hoặc Diff, `Esc` (khi không đang gõ) đưa bạn về Cockpit. Từ Agent, `Esc` cũng về Cockpit (xem [Agent](agent.md)).
- Khi mở app, arcterm vào lại surface bạn dùng lần trước. Đổi ở **Settings → General → Startup surface** (mặc định **Last opened**; nếu không đọc được thì vào Cockpit).

## Đọc màn Cockpit

Từ trên xuống dưới:

1. **Hàng tiêu đề** — chữ *Cockpit*, bốn tab trạng thái có số đếm, nút chọn project, nút **Live only**.
2. **Dải Needs you** — chỉ hiện khi có việc chờ bạn mà không phải là một thẻ.
3. **Lưới thẻ** — mỗi agent thường hoặc mỗi run orchestrator là một thẻ.
4. **Các mục gấp** dưới lưới — **Backgrounded**, **Idle**, **Background**.
5. **Rail Events** ở bên phải.

Khi chưa có agent nào, Cockpit hiện màn "No agents running" với nút **New terminal agent** (`Ctrl+N`); `Ctrl+P` mở palette. Lúc app vừa khởi động và roster chưa đọc xong, lưới hiện khung xương thay cho thẻ.

### Bốn tab trạng thái

| Tab | Số đếm là | Khi bấm |
|---|---|---|
| **need you** (màu vàng) | Số agent đang chờ bạn trả lời hoặc duyệt (kể cả worker của run đang hỏi). Không tính câu hỏi đã được tự động trả lời. | Lưới chỉ còn thẻ đang hỏi; thẻ run hiện khi trong run có gì chờ bạn |
| **working** | Số agent đang làm | Lưới chỉ còn thẻ đang làm (thẻ run: run đang chạy) |
| **ready for review** | Số thẻ đã xong: agent vừa xong (còn thẻ đầy đủ, xem "Idle" bên dưới) và run đã kết thúc | Lưới chỉ còn thẻ đã xong |
| **live** | Số agent đang có thẻ (không tính agent ở **Backgrounded** hay **Idle**) | Về lại toàn bộ |

Bấm lại tab đang chọn để quay về **live**. Số đếm theo project đang chọn và theo **Live only**, nhưng không đổi khi bạn đổi tab.

Một agent chưa có gì để hiển thị (vừa mở, chưa gửi prompt, chưa có dòng transcript nào) chưa có thẻ và chưa được tính vào các số này. Terminal của nó vẫn có trong [Agent](agent.md).

### Lọc theo project và Live only

- Nút project ở bên phải hàng tiêu đề dùng chung trạng thái với bộ chọn project ở app bar. Chọn một project thì lưới, dải **Needs you** và các mục gấp chỉ còn project đó; sidebar của Agent cũng thu hẹp theo.
- **Live only** ẩn các agent đã xong khỏi lưới và ẩn mục **Idle**. Nút sáng viền xanh khi đang bật.

### Thẻ agent

Thẻ của một agent thường (không thuộc run) có, từ trên xuống:

| Phần | Ý nghĩa |
|---|---|
| Đầu thẻ | Chấm trạng thái, logo harness, tên, chip project. Bên phải: chip **N subagents** (rê chuột để xem từng subagent, bấm để mở), chip `+N −M` (số dòng thêm/xóa, bấm để review ở Diff), nút terminal (`t`), nút đưa xuống nền (`b`). |
| Dải "Waiting on you" | Chỉ khi agent đang hỏi. Câu hỏi hiện đậm ngay dưới dải. Câu hỏi nhiều phần thì có tab cho từng phần. |
| Dải "Finished" | Chỉ khi agent vừa xong: tuổi của lần xong, nút **Review changes** (nếu có thay đổi) và **Open**. |
| Thân thẻ | Dòng hoạt động hiện tại khi đang làm, rồi diễn biến gần đây (lời agent, các lệnh đã chạy). Chip tiến độ (vd. `3/5 tasks`) mở danh sách việc của agent. |
| Khung trả lời | Khi agent hỏi: các lựa chọn đánh số `1`–`9`, ô "or type your own answer…". |
| Dòng nhắn | `message <tên>…` với phím `R`: mở ô soạn để nhắn thêm cho agent mà không rời Cockpit. |

Chuột phải vào thẻ mở menu: **Open**, **Open terminal**, **Review changes**, **Move to background**, **More ›** (**Copy name**, **Copy id**, **Delete** với agent Claude không thuộc run), **Close**.

Một agent Claude đang làm mà terminal im lặng từ 3 phút trở lên được coi là treo: dòng hoạt động đổi thành `quiet · no output Nm` kèm nút **Nudge** (gõ `continue` vào terminal của nó).

![Thẻ của agent đang hỏi: dải "Waiting on you", câu hỏi, các lựa chọn đánh số 1-3 và ô "or type your own answer…"](images/cockpit-ask-card.png)

### Thẻ run

Một run orchestrator chỉ có **một** thẻ, ở vị trí của lead; worker của run là các dòng task bên trong thẻ, không phải thẻ riêng. Thẻ có trạng thái của lead, thanh tiến độ các task, nút mở DAG, ô chỉnh số worker chạy song song, và ngăn **Done · N** gom các task đã xong. Câu hỏi của một worker được trả lời ngay trong dòng task của nó. Cách làm việc với run: xem [Orchestrator](orchestrator.md).

Sắp xếp lưới: khi có cả thẻ run và thẻ agent thường, thẻ run xếp ở cột trái và agent thường ở cột phải; chỉ có một loại thì chia luân phiên giữa các cột (vùng lưới rộng từ 1340 px thì có 3 cột thay vì 2). Thẻ giữ chỗ khi trạng thái đổi (từ working sang asking không làm thẻ nhảy), và thẻ đang hỏi được cao hơn để đọc câu hỏi.

### Dải Needs you

Những việc chờ bạn mà không phải câu hỏi của một agent (câu hỏi đã là thẻ rồi) hiện thành các dòng ở đầu Cockpit, mỗi dòng có nút bấm ngay tại chỗ:

| Loại dòng | Nút chính | Ghi chú |
|---|---|---|
| **Review task** | **Approve** | Cổng duyệt của một task trong DAG |
| **Blocked task** | **Retry** (khi chạy lại được), không thì **Open** | Task thất bại hoặc bị chặn |
| **Run to confirm** | **Accept** | Run đã xong nhưng có phần chưa được kiểm chứng; đọc lý do trong dòng rồi mới xác nhận |
| **Run to land** | **Land again** | Lần land trước bị giữ lại; lý do nằm cạnh dòng |
| **Escalation** | **Open** | Worker chuyển câu hỏi lên bạn; mở thẻ của agent đang hỏi |

Mỗi dòng còn có nguồn (run/agent), nội dung, lý do và thời gian chờ. Nút **Open** đưa bạn tới run hoặc thẻ liên quan. Dải ẩn khi không có gì chờ, và theo project đang chọn. Số trên mục **Cockpit** ở nav rail đếm cả những dòng này lẫn các câu hỏi đang là thẻ.

<!-- shot: cockpit-needs-you.png | Dải "Needs you" ở đầu Cockpit với ít nhất một dòng có nút bấm (Escalation + Open, hoặc Review task + Approve nếu dựng được run có cổng duyệt) | Scenario CDP `cockpit-needs-you-cross-channel` (scripts/cdp/scenarios.mjs) arrange sẵn một Escalation; dòng Review task cần một run có gate (xem arrange của `dag-lifecycle`). Selector `[data-cockpit-needs-you]` -->

### Các mục gấp dưới lưới

| Mục | Chứa gì | Thao tác |
|---|---|---|
| **Backgrounded** (*still running*) | Agent bạn đã đẩy xuống nền bằng `b`; vẫn chạy bình thường | Bấm một dòng để **Restore to working** |
| **Idle** | Agent đã xong quá 5 phút, hoặc bạn đã bấm gỡ thẻ; mỗi dòng có ô nhắn nhanh | Bấm dòng để mở terminal |
| **Background** | Phiên `claude --bg` / `claude agents` chạy tách rời mà arcterm không có terminal cho | **Attach** mở nó vào một terminal mới; `×` bỏ khỏi danh sách (transcript giữ nguyên) |

Cả ba gấp lại theo mặc định. Một agent vừa xong giữ nguyên thẻ đầy đủ trong 5 phút để bạn trả lời, sau đó mới chuyển xuống **Idle**. Một agent đang hỏi không bao giờ ở dưới nền: nếu bạn đã đẩy nó xuống mà nó bắt đầu hỏi, thẻ tự hiện lại.

### Văn phòng (Office)

Nút **Cards | Office** cạnh **Live only** (hoặc phím `o`) đổi lưới thẻ thành một văn phòng nhìn từ trên cao. Văn
phòng vẽ đúng các agent và run của lưới, theo cùng tab, project và **Live only**; chỉ khác cách vẽ. Agent idle quá
Finished window (mục **Idle** dưới lưới) ngồi ở phòng chờ, nên trong Office mục Idle không hiện nữa.

Văn phòng vẽ bằng pixel art nhìn từ trên xuống: trong giờ làm thì sáng, ngoài giờ (tối, đêm, cuối tuần) thì dịu lại;
mỗi người nhận ra nhờ kiểu tóc, và sếp (bạn) đội mũ. Phòng không ai làm việc thì tắt đèn.

- **Một tòa nhà nhiều tầng**: mỗi **tầng** là đúng một màn hình, bốn phòng quanh **sảnh**; chỉ khi cửa sổ thấp hơn 676 px thì
  tầng mới cuộn, phòng không co lại. Mỗi project là **một phòng**: bàn của các agent xếp hàng ở trên (mỗi agent một
  bàn, quay mặt ra phía bạn), mỗi run là **một bàn họp** ở dải cuối phòng, lead ngồi đầu bàn, worker ngồi quanh, màn
  hình nhỏ trên bàn là DAG của run, dưới bàn ghi `tên run · số task xong of tổng`. Agent và run không có project ở
  phòng **Home**; slot chưa có phòng là một phòng tối `Empty room`.
- **Phòng chứa được bao nhiêu thì theo cỡ của Office**: 1.050 × 650 được 3 bàn agent và 2 bàn họp, 1.600 × 1.000 được
  10 bàn và 3 bàn họp. Phần không vừa gom vào một chip `+3 agents · +1 run` ở góc phải tên phòng (vàng, mở đầu bằng
  `!` khi ai trong đó đang hỏi): `↵` ở chip liệt kê họ, `↵` ở một dòng mở thẻ của người đó cạnh chip. Ai ngồi ở bàn thì
  ngồi yên: đổi trạng thái không chuyển ai từ bàn vào chip.
- **Sảnh** ở giữa mỗi tầng có phòng chờ (TV, sofa, máy cà phê) của tầng đó: agent idle quá Finished window ra máy cà
  phê, sau 10 phút thì lên sofa. Phòng chờ có 5 chỗ (3 ghế sofa, 2 chỗ đứng); ai tới sau khi hết chỗ thì dòng `+N in the
  lounge` đếm, bàn của họ vẫn trống. Dưới phòng chờ là **bảng tin Needs you**, giống nhau ở mọi tầng và liệt kê những dòng
  Needs you của cả tòa nhà, nên trả lời được mà không cần đi thang. Cuối sảnh là **thang máy**.
- **Thang máy**: `PageUp` / `PageDown` lên / xuống một tầng ở bất cứ đâu trên tầng. Hoặc đi tới cửa thang (hay bấm vào
  cửa, hay `m` → **Lift**) rồi `↵` để mở bảng thang: mỗi tầng một nút tròn (G, 1, 2…) kèm dấu `! N` vàng khi tầng đó
  có câu hỏi và tên các project trong đó; `↑` `↓` chọn, `↵` đi, `Esc` ở lại. Cửa thang đóng lại, kim chỉ tầng nhích
  từng nấc, cửa mở ra ở tầng mới và sếp bước ra cạnh thang. Cạnh cửa thang có dòng vàng `▲ 1 on 2` cho mỗi tầng khác
  đang có câu hỏi; `n` tới một câu hỏi ở tầng khác thì tự đi thang rồi đi bộ tới đó. Tắt animation hay bật giảm
  chuyển động thì tầng đổi ngay, không có cửa.
- **Sắp xếp phòng**: đứng trong một phòng, `g` (hay `m` → **Move this room**) nhấc cả phòng lên. `←` `↑` `↓` `→`
  chọn slot đích trên tầng (phòng ở đó đổi chỗ với phòng bạn mang, slot trống thì nhận luôn); `PageUp` / `PageDown` chở
  phòng sang tầng khác, qua tầng trên cùng thì đích là **+ New floor**, còn tầng đã đủ 4 phòng thì nút ghi `Floor full`
  và đích vẫn là các slot để đổi chỗ; `↵` đặt xuống, `Esc` (hay `g` lần nữa) trả về chỗ cũ. Bằng chuột: kéo phòng bằng
  **tiêu đề** của nó (qua 4 px mới tính là kéo, nên bấm vẫn chỉ là chọn): thả vào một slot để đổi chỗ, hoặc thả vào nút
  một tầng trên bảng thang (tự mở khi kéo) để phòng vào slot trống đầu tiên của tầng đó; nút của tầng đủ phòng không
  nhận. `m` → **Arrange automatically** xếp lại: Home trước, rồi các project theo tên, từ G lên. Cách xếp lưu theo
  từng người dùng nên còn nguyên khi mở lại.
- **Chỉ thứ cần bạn mới nổi**: dưới bàn là tên agent; chữ trạng thái chỉ hiện **Needs you** (vàng, kèm dấu `!`) và
  **done**. Phòng không ai làm thì tắt đèn. Rê chuột lên bàn để xem trạng thái đầy đủ.
- **Bạn là sếp, chơi như game Pokémon**: `←` `↑` `↓` `→` để đi (tường chặn, cửa đi qua được), `j` / `k` tới bàn kế,
  `n` hiện lối đi chấm chấm tới câu hỏi kế tiếp trong một giây rồi đi tới đó. Đứng ở bàn nào thì trên đầu người đó có
  `↵ Talk` (hay `↵ Answer` nếu đang hỏi): bấm `↵` mở **hộp thoại** ở mép văn phòng, chứa điều agent nói, câu hỏi, các
  bước gần nhất và số liệu của nó, kèm menu ▶ bên phải. `↑` `↓` chọn, `↵` làm, `Esc` lùi một bước: hộp thoại có các
  câu trả lời rồi **Send**, hay **Open**, **Reply**, **Terminal**, **Diff**, **Send to background**; ở bàn họp của run
  thêm **Adjust**; ở ghế worker là các nút của task đó. **Open** (hay `f`) mở thẻ đầy đủ trong một panel khung game bên
  phải văn phòng; nếu panel che bàn đang đứng thì văn phòng trượt sang trái cho thấy bàn. Nút ở góc panel đổi rộng /
  hẹp; `f` hay `Esc` đóng panel, về hộp thoại. **Terminal** sang surface Agent, mở terminal của agent (ở bàn họp là
  của lead).
  `1`–`9`, `r`, `t`, `b` vẫn dùng được như trước. Bấm vào bàn, bàn họp hay thang máy cũng mở hộp thoại.
- **Văn phòng chiếm hết màn**: không còn tiêu đề Cockpit; số đếm (need you, working…), Cards | Office, project và
  **Live only** nằm trong thanh HUD trong văn phòng. Dưới văn phòng chỉ còn một dòng nhỏ với `m menu` và event mới nhất (Cards không có dòng nào ở đáy); rail Events ẩn trong
  Office. `m` mở **menu văn phòng** (như START): next Needs you, bảng tin, bàn kế / trước, **Lift**, **Move this room**,
  **Arrange automatically**, **Events** (hiện rail), **Background** (khi có agent ở nền), Cards view, và danh sách phím.
  Hai mục **Backgrounded** và **Background** không phòng nào vẽ, nên trong Office chúng ẩn dưới tòa nhà; `m` →
  **Background** (kèm số) hiện chúng lại, **Hide background** ẩn đi.
- **Giờ làm và năng lượng**: ngoài giờ làm (mặc định 9–18, và cả cuối tuần) văn phòng tối lại, ai idle đã về nhà, ai
  còn làm có đèn bàn. Quota 5 giờ từ 70 % thì có người ngáp, từ 90 % thì có cà phê trên bàn; quota reset thì mọi
  người vươn vai. `⚡` trên thanh HUD là năng lượng còn lại: 100 % trừ phần quota đã dùng (dùng 4 % thì hiện
  `⚡ 96 %`), còn 10 % trở xuống thì chuyển màu vàng.
- **Settings → Jarvis & Office → Office** tắt animation và đổi giờ làm. Văn phòng tốn bao nhiêu thì xem ở **panel
  Consumers** (command palette → **Usage & RAM**): dòng **Office** cho biết JS của văn phòng, số người, ảnh sprite và DOM node, kèm nút tắt
  animation.

## Làm thế nào…

### Trả lời câu hỏi của agent ngay trên thẻ

1. `n` nhảy tới thẻ đang hỏi kế tiếp (hoặc `j`/`k` tới thẻ bạn muốn).
2. Bấm vào một lựa chọn, hoặc nhấn phím số `1`–`9`. Với câu hỏi chọn một đáp án, bấm chuột gửi luôn; phím số chỉ chọn, bạn xác nhận bằng `Enter`.
3. Câu hỏi nhiều đáp án (multi-select) thì chọn các đáp án rồi `Enter`.
4. Câu hỏi nhiều phần: `h`/`l` (hoặc `←`/`→`) chuyển phần. Khi mọi phần đã có đáp án, `Enter` (hoặc bấm đáp án của phần cuối) gửi cả bộ. Dòng gợi ý dưới câu hỏi cho biết đã trả lời `N/M` phần và còn cần `Enter` không.
5. Muốn trả lời bằng chữ: gõ vào ô "or type your own answer…" rồi `Enter`. Gõ chữ sẽ bỏ lựa chọn đã chọn và ngược lại.

Với yêu cầu duyệt tài liệu (**Spec review**, **Plan review**, **Doc review**) thẻ chỉ hiện tóm tắt và nút **Review**; bạn duyệt trong [Agent](agent.md#duyệt-tài-liệu-do-agent-yêu-cầu).

### Nhắn thêm cho một agent

1. Đưa con trỏ tới thẻ (`j`/`k`) và nhấn `r`, hoặc bấm vào dòng `message <tên>…`.
2. Gõ nội dung, `Enter` gửi. `Esc` đóng ô soạn và trả phím về lưới.

`r` không làm gì khi thẻ đang có câu hỏi cần trả lời (hãy trả lời nó trước).

### Đẩy một agent xuống nền, rồi lấy lại

1. Chọn thẻ và nhấn `b` (hoặc nút mũi tên xuống ở đầu thẻ).
2. Thẻ biến mất khỏi lưới và nằm trong **Backgrounded**; agent vẫn chạy.
3. Bấm dòng của nó trong **Backgrounded** để đưa lại.

Với agent đã xong, cùng nút đó **gỡ thẻ** xuống mục **Idle** thay vì đẩy xuống nền. Lead của một run đẩy xuống nền thì cả thẻ run đi theo, cho tới khi trong run có gì cần bạn.

### Mở terminal hoặc review thay đổi của một agent

- `t` hoặc nút terminal trên thẻ: sang surface [Agent](agent.md) và chọn agent đó.
- `Enter` trên thẻ không có câu hỏi cũng làm như vậy.
- Chip `+N −M` hoặc **Review changes**: mở thay đổi của agent trong [Diff](diff.md).
- `Space`: xem nhanh agent (peek) trong popup của Jarvis mà không rời Cockpit.

### Xử lý một mục trong Needs you

Bấm nút trên dòng (**Approve**, **Retry**, **Accept**, **Land again**). Nút bị khóa trong lúc lệnh đang chạy để không gửi hai lần; kết quả hiện ở một toast. **Open** đưa bạn tới nơi cần quyết định (thẻ của agent hoặc run sheet trong Jarvis).

### Dừng mọi agent một lần (Clean Slate)

Bấm `Ctrl+Shift+Backspace` (`Cmd+Shift+Backspace` trên Mac), hoặc chọn **Clean Slate: stop every agent** trong Search → Commands. Một hộp xác nhận đếm trước những gì sẽ dừng (bao nhiêu run, bao nhiêu agent, mấy agent đang hỏi bạn); Enter là dừng. Trong terminal, `wsh cleanslate stop` làm cùng việc đó; agent nào chạy lệnh này thì phải thêm `--yes`, chỉ khi bạn bảo nó làm. Clean Slate dừng:

- Mọi run cấp cao nhất đang chạy được tạm dừng như khi bạn bấm Pause, không bao giờ bị hủy. Run mà Arc đã tạm dừng (vì RAM hay giới hạn dùng) được giữ dừng cho bạn, nên không tự chạy lại.
- Mọi agent ngoài run được cho ngủ. Agent đang làm được gửi Esc trước để cắt lượt của nó. Agent đang hỏi hoặc đang chờ quyền thì ngủ mà không bị Esc, câu hỏi của nó vẫn giữ cho bạn trả lời.
- Hàng đợi lệnh nặng bị giữ (`wsh jobs hold`): không lệnh nào đang chờ được bắt đầu, lệnh đang chạy thì chạy nốt.
- Service (dev server, database) vẫn chạy.

Agent gõ lệnh này thì vẫn thức, vì nó đang chờ kết quả. Báo cáo gồm: những gì đã dừng và RAM được trả lại, mỗi checkout hay worktree của agent hoặc run đã dừng mà còn file chưa commit (đường dẫn, branch, số file), và những gì còn chạy hoặc không dừng được kèm lý do. `wsh cleanslate show` in lại báo cáo đó.

`wsh cleanslate resume` đưa mọi thứ trở lại theo đúng thứ tự đã dừng: các run trước, rồi các agent. Agent ngủ trong lúc đang hỏi được báo những gì bạn đã trả lời trong lúc nó ngủ. Hàng đợi được thả ra nếu chính Clean Slate đã giữ nó (một hold có từ trước là của bạn, nên vẫn giữ). Run bạn đã tự Resume hay agent bạn đã tự Wake thì được bỏ qua. Cái gì không đưa lại được thì được liệt kê kèm lý do và vẫn nằm trong Clean Slate, nên chạy `resume` lần nữa sẽ thử lại đúng những cái đó. Dừng xong, báo cáo tự mở. Sau đó một dòng **Clean Slate** đứng đầu Needs you (cả trong Brief, Sidecar và popup của Jarvis) cho tới khi bạn Resume: bấm vào dòng là mở lại báo cáo, nút **Resume** trên dòng hay ở chân báo cáo đưa mọi thứ trở lại. Resume chưa đưa lại được hết thì dòng vẫn ở đó, đếm những gì còn dừng.

## Phím trên Cockpit

Các phím này chỉ có tác dụng khi không đang gõ trong ô nhập.

| Phím | Tác dụng |
|---|---|
| `j` / `k` (hoặc `↓` / `↑`) | Thẻ hoặc dòng task kế tiếp / trước |
| `h` / `l` (hoặc `←` / `→`) | Sang cột bên kia; với câu hỏi nhiều phần thì chuyển phần |
| `n` | Nhảy tới câu hỏi kế tiếp |
| `1`–`9` | Chọn đáp án; trên dòng task của run thì chạy hành động của dòng (hoặc trả lời câu hỏi của worker) |
| `Enter` | Gửi câu trả lời đã chọn, không thì mở agent; trên dòng task thì mở worker |
| `r` | Nhắn thêm cho agent |
| `t` | Mở terminal của agent |
| `b` | Đẩy xuống nền / gỡ thẻ đã xong |
| `Space` | Peek agent trong popup |
| `[` / `]` | Surface trước / sau |
| `Ctrl+G` rồi một chữ | Nhảy tới surface (xem bên dưới) |
| `?` | Mở bảng phím tắt đầy đủ (khi đang gõ: palette → **Commands** → "Keyboard shortcuts") |

Đáy Cockpit không còn dải gợi ý phím: bảng phím tắt (`?`) liệt kê đủ các phím này.

## Rail Events

Rail bên phải ghi lại mọi **thay đổi trạng thái** trong đội agent, không ghi nội dung agent nói. Mỗi dòng: loại sự kiện, tên agent hoặc run, nội dung, tuổi.

| Sự kiện | Khi nào |
|---|---|
| asked | Agent bắt đầu hỏi |
| answered | Câu hỏi được trả lời |
| finished | Agent xong lượt; run xong hoặc bị hủy |
| went quiet | Task của run bị đứng |
| failed | Task hoặc review thất bại, lead không dậy được, engine kẹt |
| you told | Bạn nhắn cho một task |
| landed | Một task đã land |

Sự kiện mới nằm dưới nhãn **New** kèm chấm xanh; **Mark all read** chuyển chúng xuống **Earlier**. Nhiều sự kiện của cùng một run gộp thành một dòng (`+N more from <run>`, bấm để mở rộng). Bấm một dòng để nhảy tới thẻ liên quan.

Sự kiện của agent thường được suy ra từ thay đổi trạng thái trong lúc Cockpit mở, nên mất khi tải lại app; sự kiện của run là sự kiện thật do engine ghi. Rail giữ tối đa 50 dòng và có nút thu gọn (**Collapse panel**).

## App bar

Thanh trên cùng cao 38 px, luôn hiện ở mọi surface. Kéo vào chỗ trống để di chuyển cửa sổ.

| Phần | Ý nghĩa |
|---|---|
| Logo **arcterm** (kèm `(dev)` ở bản dev) | — |
| `/ <project> ▾` | **Bộ chọn project**. Xem bên dưới |
| Khoảng trống ở giữa | Chỗ kéo để di chuyển cửa sổ. Không có ô tìm kiếm: `Ctrl+P` mở command palette, và một mục tiêu cũng gõ thẳng trong palette. Trên surface **Agent**, khi có một agent đang xem, chỗ này là [header của agent](agent.md#terminal-ở-giữa): một hàng trong app bar, bắt đầu cách mép sidebar 20 px (tên và vùng trống vẫn kéo được cửa sổ, nút thì không) |
| Pill `x.y.z / a.b.c` màu cam | Chỉ hiện khi app và backend build từ hai phiên bản khác nhau (bản dev quên `task build:backend`). Rê chuột để xem lời nhắc |
| Quota | Cạnh **+ New**: logo từng provider, chữ `5h` và phần trăm đã dùng (vàng trên 60%, đỏ trên 85%). Cửa sổ rộng (từ 1536 px) có thêm thanh kèm vạch nhịp, đếm ngược và cửa sổ tuần `wk`. Bấm mở **Consumers** ở dạng Tokens |
| CPU và RAM | Bên trái quota, khi cửa sổ rộng từ 1200 px: `CPU 31%` và `RAM 88%` (phần RAM đang dùng) của cả máy. CPU chuyển vàng từ 90%, RAM chuyển vàng khi còn trống dưới 512 MB. Rê chuột để xem số GB; bấm mở **Consumers** ở dạng RAM |
| Chip **Jobs** | Bên trái CPU và RAM, khi cửa sổ rộng từ 1200 px và hàng đợi lệnh nặng có gì (`1 running`, `1 queued`); bấm mở popover **Heavy jobs** |
| Chip cảnh báo (kèm ⚠) | Chỉ ở cửa sổ dưới 1536 px. Không hiện khi mọi thứ ổn. Hiện đúng một chip khi remote, RAM và hàng đợi lệnh nặng (hai thứ này chỉ dưới 1200 px), cửa sổ tuần của một provider ngoài Claude, Arc hoặc server không có chủ báo. Xem bên dưới |
| **+ New** | Mở hộp thoại tạo agent / run. Xem [Agent](agent.md#khởi-chạy-agent-mới) |
| Nút cửa sổ (Windows) | Thu nhỏ, phóng to, đóng. Trên macOS dùng đèn giao thông gốc của hệ điều hành |

Trên surface **Agent** với sidebar đang mở, app bar thành hai cột: phần trái rộng bằng nav rail cộng cây Agent, cùng nền và đường viền phải của sidebar (tên project quá dài thì bị cắt bằng dấu ba chấm bên trong), phần còn lại cùng nền với Chat và không có đường kẻ bên dưới khi header agent đang ở trong. Gập cây Agent thì app bar là một khối với một vạch mảnh trước header. Các surface khác giữ app bar như cũ. Dưới 1536 px quota chỉ còn cửa sổ 5 giờ và có thêm chip cảnh báo; dưới 1200 px chip Jobs, CPU và RAM cũng rời app bar, và các nút bỏ bớt chữ (Review, chế độ của danh sách). Quota 5 giờ chỉ hiện khi đã có số liệu. Nút của app bar không còn chip phím (`Ctrl+N` và các phím khác nằm trong tooltip của từng nút).

### Bộ chọn project

`/ <project> ▾` đặt phạm vi project cho cả app. Nhãn đổi theo surface:

- Trên **Cockpit** và **Agent**: tên project (hoặc *All projects*), là **bộ lọc** — các thẻ và sidebar chỉ còn project đó.
- Trên các surface khác (Jarvis, Diff, Code): `Default · <project>`, là project mặc định; surface giữ target bạn chọn rõ ràng.
- Trên Usage, Setup, Settings: cũng `Default · …`, nhưng surface không lọc theo project.

Danh sách thả xuống ("Switch project") có *All projects* kèm tổng số agent, rồi từng project với chấm vàng nếu có agent đang hỏi, số agent đang hỏi và số agent. Rê chuột vào một dòng thì hiện biểu tượng thùng rác; bấm rồi xác nhận `Remove?` sẽ bỏ project khỏi arcterm (file và run của project không bị đụng tới). Dưới cùng là **New project**: tìm trong danh sách project Claude Code đã từng làm việc (chỉ thư mục là project: có `.git` hoặc file như `package.json`, `pom.xml`, `pyproject.toml`; session mở ở thư mục con được tính cho repo chứa nó). Khi gõ, mục **Found on disk** bên dưới còn tìm các project trên ổ đĩa quanh những thư mục chứa project của bạn, cho folder Claude Code chưa từng mở. Hoặc bấm **Choose a folder…** để nhập tên và đường dẫn (**Browse…** mở hộp chọn thư mục), rồi **Create project**.

### Quota 5 giờ

Mỗi provider có số đo 5 giờ (Claude, Codex, OpenCode, Pi, Antigravity) hiện logo, chữ `5h` mờ và phần trăm đã dùng, gọn như trên gờ Float. Chi tiết:

- Màu số theo mức đã dùng: thường, chuyển cam khi quá 60%, đỏ khi quá 85%.
- Cửa sổ tuần (`wk`) hiện thành thanh khi cửa sổ arcterm rộng từ 1536 px. Ở cửa sổ hẹp nó không hiện lúc bình thường: với Claude, dải cảnh báo trên ô nhập của Chat đã nhắc khi gần giới hạn tuần (kèm đổi tài khoản và tạm hoãn); với provider khác, chip cảnh báo hiện khi cửa sổ tuần quá 85%.
- Rê chuột để xem "Token use by agent": mọi cửa sổ 5 giờ và tuần của từng provider, dòng `5h` kèm đếm ngược tới lúc reset (`1h55`); với Claude có thêm số token đã dùng và lúc reset của cửa sổ tuần.
- Quota Claude là của tài khoản Claude đang chọn trong **Settings → Agents**; đổi tài khoản thì số đọc lại ngay.

Muốn xem biểu đồ và phân tích chi tiết: [Usage](usage.md).

### Chip cảnh báo

Một chip duy nhất, chỉ hiện khi có điều gì cần bạn, và trượt vào / ra theo lò xo (**+ New** và Sidecar nhường chỗ rồi dịch lại). Khi nhiều cảnh báo cùng đúng, chip hiện cái nặng nhất theo thứ tự dưới đây; tooltip liệt kê mọi cảnh báo đang đúng, mỗi dòng một cái. Chip bấm được và mở nơi xử lý:

| Cảnh báo | Chip ghi | Bấm mở |
|---|---|---|
| RAM trống dưới 512 MB (cửa sổ dưới 1200 px; rộng hơn thì số RAM trên app bar chuyển vàng) | `0.4 GB free` | **Consumers** ở dạng RAM |
| Remote đang bật mà tunnel down | `Remote down` (tooltip có lỗi của tunnel) | **Settings → Remote** |
| Hàng đợi lệnh nặng: có lệnh chờ quá 5 phút, hoặc chỉ có lệnh chạy ngoài hàng đợi | `Jobs waiting 12m`, `2 jobs ran unqueued` | Popover **Jobs** |
| Cửa sổ tuần quá 85% của provider ngoài Claude (Codex…) | logo provider, `wk 92%` | **Consumers** ở dạng Tokens |
| Hàng đợi lệnh nặng đang bị giữ hoặc pause | `Jobs held · 2 queued`, `Jobs paused 42m` | Popover **Jobs** |
| Arc dùng nhiều CPU hoặc RAM | `Arc 62% CPU`, `Arc 3.1 GB` | **Consumers** ở dạng RAM |
| Server đang lắng nghe mà không ai giữ | `1 server no owner`, `2 servers no owner` | Popover **Servers** |

Hai cảnh báo của hàng đợi lệnh nặng cũng chỉ thành chip này ở cửa sổ dưới 1200 px; rộng hơn thì chip **Jobs** tự báo.

Cửa sổ 5 giờ không bao giờ làm chip hiện: số `5h` trên app bar tự chuyển đỏ. CPU của máy và quota đang ở mức vàng cũng không.

### Panel Consumers

Bấm số quota 5 giờ hoặc ô CPU và RAM (hoặc chip cảnh báo khi nó báo RAM, Arc hay cửa sổ tuần) để mở panel **Consumers** treo ngay dưới nút bạn bấm; mở từ command palette (**Usage & RAM**) thì panel treo dưới số quota 5 giờ (số này luôn hiện), hoặc ở đầu phải của app bar khi không có số nào trên màn hình. Panel liệt kê mọi agent đang chạy, worker của run nằm dưới nhóm `Run <id>`. Nút chuyển **RAM** / **Tokens** ở đầu panel đổi cách xem; thứ tự dòng được xếp lúc mở và giữ nguyên khi panel còn mở.

| Chế độ | Đầu panel | Mỗi dòng | Cuối panel |
|---|---|---|---|
| **RAM** | `<trống> GB free of <tổng> GB` | RAM của agent | Mục *arcterm*: Interface, Server, Host, Terminals, **Agents** (RAM của mọi agent cộng lại) và **Total, with agents** (mọi thứ arcterm chạy, kể cả agent) |
| **Tokens** | `Tokens, last 10 min · 5h quota N%` | Token và chi phí ước tính trong 10 phút gần nhất (không tính cache read) | — |

Mỗi dòng có chấm trạng thái, tên (bấm để mở agent), project, model và hai nút:

- **Stop** — kết thúc phiên của agent (có hỏi xác nhận). Với worker của run, task bị dừng và **không** được thử lại: các task sau nó chờ đến khi bạn **Retry** hoặc **Skip** trong run.
- **→ Sonnet** — chỉ với agent Claude đang chạy Opus: gõ `/model sonnet`. Nếu agent đang giữa một lượt thì đổi có hiệu lực từ lượt sau.
- **Sleep** — chỉ với agent Claude, pi hoặc Antigravity đang rảnh, không thuộc run: dừng tiến trình để trả RAM mà vẫn giữ hàng và hội thoại (hỏi trước nếu nó còn việc chạy nền). Agent đang ngủ nằm trong nhóm **Sleeping** cuối panel, với nút **Wake**.

Biểu tượng cảnh báo ở chế độ Tokens đánh dấu agent đốt nhiều nhất khi vượt 500.000 token trong cửa sổ. **Open Usage** ở chân panel chuyển sang surface Usage. `Esc` hoặc bấm ra ngoài để đóng. Panel đọc lại mỗi 5 giây; nếu một lần đọc thất bại, danh sách mờ đi kèm dòng "Couldn't read usage".

![Panel Consumers ở chế độ RAM (ảnh từ lúc nó còn treo dưới chip RAM, nay đã bỏ): các agent kèm RAM, nút Stop/→ Sonnet, phần arcterm và Total, with agents](images/cockpit-consumers.png)

#### Trên Windows: CPU và lệnh đang chạy

Trên Windows, arcterm đọc được từng tiến trình mà agent khởi chạy, nên panel gọn hơn và có thêm CPU:

- **Đầu panel một dòng:** `6.2 GB free · arcterm 5.9 GB · 4% CPU · 5h 62% · Usage →`. `arcterm` là RAM mà arcterm giữ (tiến trình của nó cộng mọi agent) và CPU nó dùng, tính trên tổng mọi nhân như Task Manager (4% trên máy 12 luồng ≈ nửa nhân); CPU hiện sau 2–4 giây đầu. Rê chuột lên "free" để xem RAM của app khác và tổng RAM. Phần arcterm chuyển vàng kèm `high CPU` / `high memory` khi Arc dùng nhiều, và chip cảnh báo trên app bar cũng hiện `Arc …` kèm ⚠.
- **Mỗi agent một dòng:** tên, rồi lệnh nặng nhất nó đang chạy bằng chữ mờ (`git log --all -p`, đã bỏ các lớp shell bọc ngoài), CPU, RAM và chi phí 10 phút. Model và số token nằm trong tooltip của dòng. CPU ghi `–` trong 2–4 giây đầu, tới khi có mẫu thứ hai.
- **Nút ⋯ cuối dòng** gom mọi thao tác: **Kill** lệnh đang chạy (hỏi trước; agent vẫn chạy tiếp, kết quả ghi ngay dưới dòng), **Switch to Sonnet**, **Sleep**, **Stop agent** / **Stop worker**. Agent đang ngủ có nút **Wake**.
- Không có phần *arcterm* ở chân panel.

## Nav rail bên trái

Tám mục, chia ba nhóm:

| Nhóm | Mục | Phím nhảy |
|---|---|---|
| Dùng hằng ngày | **Cockpit**, **Jarvis**, **Agent**, **Usage**, **Library** | `Ctrl+1` … `Ctrl+4`, và `Ctrl+7` cho Library |
| Công cụ | **Code**, **Diff** | `Ctrl+5` … `Ctrl+6` |
| Đáy rail | **Setup**, **Settings** | `Ctrl+G` `.` và `Ctrl+G` `,` (không có `Ctrl+số`) |

Library nằm thứ năm trên rail nhưng là `Ctrl+7`: số hiện trên rail khi bạn giữ `Ctrl` là phím thật sự chạy.

Phím `Ctrl+G` rồi: `c` Cockpit, `j` Jarvis, `a` Agent, `l` Library, `s` Conversation History, `u` Usage, `b` Code, `f` Diff, `.` Setup, `,` Settings, `p` Search, `w` việc đang chờ (popup của Jarvis). `[` và `]` đi lùi/tiến qua các surface.

Các huy hiệu trên rail:

| Mục | Huy hiệu |
|---|---|
| **Cockpit** | Số việc đang chờ bạn (câu hỏi, cổng duyệt, task bị chặn, run cần xác nhận hoặc land). Màu vàng |
| **Agent** | Số agent có lượt đã xong mà bạn chưa đọc (màu accent; chỉ tính agent cấp trên, không tính worker của run). Khi bạn đang ở surface khác, còn có chấm xanh nhấp nháy cùng số agent đang làm; rê chuột để đọc bằng chữ |

Trên macOS, tổng huy hiệu Agent và Cockpit cũng hiện trên biểu tượng Dock. Khi cửa sổ hẹp hơn 900 px, rail thu thành cột biểu tượng không có nhãn.

### Ứng dụng ghim trên rail

Dưới **Diff**, sau một vạch chia thứ hai, rail giữ tối đa ba service (tool có trang, như dashboard hay dev server) mà bạn ghim. Bấm vào một cái để mở nó thành surface riêng: header của service ở trên, trang lấp đầy phần còn lại. Đó vẫn là khung trang mà Agent hiện, nên chuyển qua lại không tải lại trang. Service đang ngủ sẽ thức khi surface của nó hiện: trong lúc nó khởi động, surface hiện một thẻ chờ. Khi service crash, cổng bị chiếm hay không có trang, surface hiện một thẻ với nút chính **Restart** và **Open its log**. **Log** trên header mở log của nó ở Agent.

Một ứng dụng chỉ chạy khi bạn dùng nó trong arcterm: rời khỏi nó (sang surface khác, hoặc sang tab khác ở trung tâm) thì một phút sau nó ngủ, và mở lại là nó khởi động lại. arcterm không bao giờ cắt ngang việc đang làm: nếu trong cây tiến trình của ứng dụng còn thứ gì nó khởi động sau khi trang đã trả lời (một câu trả lời của chat, một script) thì arcterm chờ thêm một phút rồi hỏi lại, cho tới khi xong mới cho ngủ. Ứng dụng có việc riêng theo giờ thì bật **Keep running** ở Setup → Tools: nó khởi động cùng arcterm và không bao giờ ngủ.

arcterm không thấy tab Chrome hay Safari, nên ứng dụng mở ở trình duyệt ngoài vẫn ngủ sau một phút, trừ khi ứng dụng tự báo. Thêm vào mục của nó trong `tools.json` khoá `"viewers_url": "/api/viewers"` (một đường dẫn trên chính server của trang), trả về `{"viewers": N}` là số tab ngoài arcterm đang mở trang. Hết phút, arcterm hỏi đường dẫn đó: N lớn hơn 0 thì chờ thêm một phút rồi hỏi lại; 0, lỗi hay không trả lời trong 1,5 giây thì ngủ như thường. Khung trang bên trong arcterm không nên được đếm. Ứng dụng đã ngủ thì tab ngoài không đánh thức nó.

- **Ghim / bỏ ghim:** công tắc **On the rail** ở Setup → Tools, trên trang của tool (xem [Thư viện: Setup → Tools](agent.md#thư-viện-setup--tools)), dùng được cả khi service đang ngủ. Cũng ghim được từ menu chuột phải của hàng service trong cây Agent (**Pin to the rail** / **Unpin from the rail**); hàng đó chỉ có khi service đang chạy hoặc gặp sự cố. Khi rail đã đủ ba, công tắc và mục ghim bị mờ và giải thích lý do. Nút **Unpin** trên header, hoặc menu chuột phải của chính mục trên rail (**Unpin from the rail**, **Move up**, **Move down**), cũng bỏ ghim được. Bỏ ghim ứng dụng đang mở sẽ đưa bạn về Agent với đúng service đó.
- **Menu chuột phải trên rail** còn có các mục của hàng service trong cây: **Stop**, **Restart**, **Open in the browser**, **Keep running**, **Edit in Setup → Tools**, và **Show in the Agent tree** khi bạn đã ẩn nó.
- **Ứng dụng đã ẩn:** **Hide** ở hàng service đưa nó ra khỏi cây Agent. Mở bảng **Sidebar** của danh sách (biểu tượng thanh trượt cạnh bộ lọc project trên thanh trên cùng): phần **Also in the list** có một công tắc cho mỗi ứng dụng đã ẩn, bật nó để hiện lại. Mở ứng dụng từ rail, hay bấm **Show in the Agent tree** ở Setup → Tools, cũng đưa hàng trở lại.
- **Máy khác:** cũng trong **Also in the list**, mỗi máy khác của bạn trên tailnet có một công tắc. Tắt công tắc thì khối agent của máy đó biến khỏi cuối danh sách Agent, bật lại thì nó trở về ở dạng gập. Phần này chỉ có khi có máy khác hoặc ứng dụng đã ẩn.
- **Gập danh sách Agent:** biểu tượng khung bên trái cạnh đó, hoặc `Ctrl`+`\`, gập danh sách thành một dải hẹp và mở lại, ngay lập tức.
- **Chấm trên biểu tượng:** đỏ khi service crash hoặc đang thử lại, vàng khi cổng bị chiếm hoặc không có trang. Rê chuột để đọc trạng thái.
- **Đổi biểu tượng:** mục **Change icon…** trong menu chuột phải của mục trên rail mở một bảng chọn cạnh rail: 18 biểu tượng, **Page favicon** (biểu tượng chính trang đó khai báo trong `<link rel="icon">`, hoặc `/favicon.ico`), **First letter** (chữ cái đầu của tên) và **Default icon** (biểu tượng cửa sổ). Favicon chỉ đọc được khi ứng dụng đang chạy; trang không có favicon thì dòng đó bị mờ và ghi rõ lý do. Mũi tên di chuyển trong bảng, Enter chọn, Esc đóng.
- Ứng dụng ghim không có phím `Ctrl+số`. Danh sách ghim nằm trong trình duyệt của app (localStorage `apps.rail`), không phải trong `tools.json`; biểu tượng đã chọn và favicon đã đọc cũng vậy (`apps.rail.icons`, `apps.rail.favicons`), nên favicon vẫn hiện khi ứng dụng đang ngủ. Service bị xoá khỏi `tools.json` sẽ biến khỏi rail.

## Cửa sổ rộng và hẹp

Mốc là 1536 px CSS (khoảng 1690 px thật ở mức zoom mặc định 1.1), đổi ngay khi bạn kéo cửa sổ qua mốc.

- **Rộng**: đáy cửa sổ có footer, app bar có quota đủ của từng provider: thanh `5h` kèm đếm ngược và thanh `wk`. Bên trái footer là gợi ý phím của surface đang mở, danh sách phím khi bạn giữ `Ctrl` hay `Alt`, và các phím tiếp theo sau `Ctrl+G` (thiếu chỗ thì gợi ý phím nhường trước). Bên phải là Remote, **Servers**, nút báo lỗi, nút `?` và số phiên bản. Chip **Jobs**, CPU, RAM và quota ở app bar, không lặp lại dưới này.
- **Hẹp**: không có footer, app bar còn chip **Jobs**, CPU, RAM, quota 5 giờ và chip cảnh báo. Dưới 1200 px thì chip **Jobs**, CPU và RAM cũng ẩn; CPU và RAM khi đó hiện trên dải chi tiết của agent lúc nó gập. Mọi phím vẫn chạy như cũ; khi giữ `Ctrl`, chỉ có số hàng trên nav rail và cây Agent.

Ở cửa sổ hẹp, những thứ của footer nằm ở đây (các lệnh palette dùng được ở mọi độ rộng):

| Ở footer | Cửa sổ hẹp |
|---|---|
| Chip **Servers** | Command palette → **Servers** (popover bên dưới); `N no owner` hiện trên chip cảnh báo |
| Nút báo lỗi | Command palette → **Báo lỗi arcterm**, hoặc `Ctrl+Alt+R`; hộp báo lỗi treo dưới đầu phải của app bar (cửa sổ rộng: trên nút báo lỗi) |
| Nút `?` | `?` khi không đang gõ; khi đang gõ thì palette → **Commands** → "Keyboard shortcuts" |
| Số phiên bản (`v0.15.6`) | Command palette → **About arcterm**: hàng ghi `v<phiên bản>`, chọn nó mở What's new |
| Chip Remote | **Settings → Remote** cho trạng thái bật, tắt, đang khởi động; tunnel down thì hiện trên chip cảnh báo |
| Con vật Jarvis đi trên mép footer | Đi dọc mép dưới của cửa sổ |

### Popover Servers

Mở bằng command palette (**Servers**), bằng chip **Servers** ở footer (cửa sổ rộng), hoặc bằng chip cảnh báo khi nó báo `N no owner`. Từ palette, popover treo ở chip nào đang hiện, nếu không có thì ở đầu phải của app bar. Popover **Servers on this machine** cho biết bao nhiêu server đang lắng nghe cổng **bên trong các repo của bạn**, và đóng Consumers hay Jobs nếu đang mở. Số `N no owner` (màu cam) đếm các server mà không ai giữ. Popover chưa có gì cho tới khi có lần đọc đầu tiên; sau một lần đọc hỏng nó vẫn giữ các dòng đọc được lần cuối.

Popover liệt kê mọi tiến trình đang lắng nghe trên máy, nhóm theo repo (nhóm có server *no owner* lên đầu), các tiến trình ngoài repo gấp trong dòng **Other (N)**. Popover đọc mỗi 3 giây khi mở và 15 giây khi đóng.

Mỗi dòng gồm: các cổng (bấm để mở `http://localhost:<cổng>` trong trình duyệt; khác với mục **Servers** trên rail của một agent, ở đó bấm cổng mở [tab Page](agent.md#tab-page) cạnh Chat), lệnh đang chạy, tuổi, `PID`, và nhãn *ai giữ nó*:

| Nhãn | Nghĩa |
|---|---|
| `<harness> · <tên agent>` | Một agent đã khởi động nó; bấm để mở agent |
| `terminal · <tên>` | Một terminal trong arcterm |
| `app · <tên>` | Server của một ứng dụng (service) mà arcterm đang giữ; bấm để mở ứng dụng. **Stop** dừng đúng service đó (nó ngủ tới lần mở sau), không chỉ giết tiến trình |
| Tên ứng dụng | Một app khác (vd. Docker) hoặc server mà launcher đã thoát |
| **no owner** (cam) | Vẫn chạy nhưng không agent, terminal hay app nào giữ — thường là server bị bỏ quên |

Rê chuột (hoặc focus) vào một dòng để hiện ba nút: **Log** (mở output của lệnh nền đã khởi động server, theo dõi trực tiếp, khi server do một agent khởi động bằng lệnh nền; với server chạy trong một terminal của arcterm, Log mở chính terminal đó với ô tìm kiếm đã mở và focus, Esc đóng ô tìm kiếm và trả bạn về terminal), **Copy** (PID và lệnh) và **Stop**. Stop hỏi hai lần (bấm lần một đổi thành `Stop?`, bấm lần hai mới dừng) và dừng cả những gì tiến trình đó đã khởi động.

![Popover "Servers on this machine", nhóm theo repo, mỗi dòng có cổng, PID và nhãn chủ (mở từ chip Servers ở footer)](images/cockpit-servers-popover.png)

### Phiên bản

Số phiên bản (`v0.15.6`) không còn nằm ở góc cửa sổ: command palette có lệnh **About arcterm**, hàng của nó ghi `v<phiên bản>` (không ghi gì khi chưa biết phiên bản) và chọn nó mở What's new. Pill màu cam trên app bar chỉ hiện khi app và backend lệch phiên bản.

## Command palette (`Ctrl+P`)

Một lớp phủ tìm kiếm duy nhất, mở bằng `Ctrl+P` hoặc `Ctrl+G` `p`; app bar không có ô tìm kiếm. Trên Code, nó mở ở phạm vi **Files** (thay cho trình tìm file).

Palette có các phạm vi (scope) hiện thành chip; `Tab` / `Shift+Tab` đổi phạm vi. Gõ tiền tố ở đầu ô khi đang ở **All** để thu hẹp ngay:

| Scope | Tiền tố | Tìm gì |
|---|---|---|
| **All** | — | Mọi thứ trừ file |
| **Needs you** | `n:` | Việc đang chờ bạn; trả lời câu hỏi tại chỗ bằng `1`–`9` |
| **Go to** | `g:` | Các surface |
| **Agents** | `a:` (hoặc `@`) | Agent đang chạy |
| **Runs** | `r:` | Run |
| **Sessions** | `s:` (hoặc `/`) | Phiên đã kết thúc để Resume |
| **Records** | `re:` | Record và initiative |
| **Projects** | `p:` (hoặc `#`) | Đổi project, hoặc `<project> <mục tiêu>` để bắt đầu mục tiêu trong project đó |
| **Files** | `f:` | File; `đường-dẫn:123` nhảy tới dòng |
| **Commands** | `c:` (hoặc `>`) | Mọi lệnh có phím tắt, cộng thêm **New project**, **Switch theme…**, **Usage & RAM**, **Jobs**, **Servers** và **About arcterm** |

Khi ô trống, palette hiện vài mục **Needs you**, nhóm **Start** (*New run…*, *New agent…*, *New initiative…*), **Recent** và **Go to**. `→` (khi con trỏ ở cuối ô) trên một dòng agent/run/session/project mở danh sách hành động của nó — ví dụ **Open in split** cho agent. Gõ một động từ như "cancel" thì liệt kê *Cancel run · <run>* cho từng run hủy được.

Nếu chữ bạn gõ không trùng với thứ nào, palette hiểu đó là một **mục tiêu**: hàng cuối **Start "…" as a goal** mở hộp **New run** với mục tiêu đã điền (**Quick** hoặc **Orchestrate**; `Ctrl+Enter` chọn Orchestrate), hoặc gửi câu hỏi một lần cho `claude` / `pi` (**Ask**). Project được xác nhận trong hộp thoại trước khi có gì chạy.

`?` (khi không đang gõ) mở bảng **phím tắt** có ô lọc; khi đang gõ trong terminal, vào palette → **Commands** → "Keyboard shortcuts".

## Thông báo

arcterm báo khi một agent cần bạn hoặc vừa xong lượt, ở bất kỳ surface nào:

- **Bong bóng của con vật Jarvis** khi arcterm đang ở phía trước và có việc cần bạn: câu hỏi của agent (dạng `<tên agent>: <câu hỏi>`) hoặc việc chờ quyết định như cổng duyệt hay task bị chặn. Bong bóng đứng 15 giây, và đứng yên khi con trỏ ở trên nó; bấm vào để mở popup và trả lời ngay tại đó. Tin do agent gửi bằng `wsh notify` cũng hiện ở đây.
- **Toast** ở góc phải dưới khi một agent vừa xong lượt (**Finished**), với tên agent, project và logo harness. Bấm vào toast để mở agent; `×` đóng mà không mở. Toast nằm yên khi con trỏ đang ở trên nó và biến mất sau 6 giây. Ở chế độ Float và khi đã thu vào Sprout, con vật nói thay toast: mọi việc trên, kể cả **Finished** và lời xin quyền của agent, hiện thành bong bóng của nó; khi đã thu vào Sprout, bong bóng hiện cả lúc bạn đang ở app khác, và việc cần bạn vẫn có thêm thông báo hệ thống (phòng khi Sprout đang ở Space khác). Không có toast hay bong bóng cho agent bạn đang nhìn.
- **Thông báo hệ điều hành** khi arcterm ở nền, tiêu đề dạng `[<project>] Finished: <agent>` (hoặc `Needs you: <agent>`); bấm vào để mở agent (trên Windows và macOS). Thông báo "xong" kèm câu đầu tiên của câu trả lời cuối của agent (tối đa 80 ký tự).
- Một loạt sự kiện đến cùng lúc được gộp thành một thông báo tóm tắt.

Bật/tắt ở **Settings → General → Notifications**: **OS notifications**, **In-app toasts**, **When an agent finishes** (tắt thì chỉ báo khi agent cần bạn; worker của run không bao giờ báo "xong"). Xem [Settings](settings.md).

## Con vật Jarvis

Một con vật pixel nhỏ đi trên footer, hoặc dọc mép dưới của cửa sổ khi cửa sổ hẹp, trên mọi surface. Nó là cách nhìn nhanh việc đang chờ bạn: nét mặt và tư thế đổi theo tình hình, nhưng không bao giờ hiện số (số nằm ở huy hiệu của nav rail).

- Bấm vào nó, `⌘J` (`Ctrl+J` trên Windows, ngoài terminal), hoặc `⌘G` rồi `w` (`Ctrl+G` trên Windows), để mở popup **việc đang chờ**. Giữ riêng `⌘` thì con vật hiện chữ `J` ở góc dưới bên phải. Trong popup: duyệt, retry, accept, land again hoặc trả lời câu hỏi một lựa chọn bằng `1`–`9` ngay tại đó; `Space` xem trước nơi nút **Open** sẽ dẫn tới; `Esc` đóng.
- Ở chế độ **Float**, con vật đi trên một gờ dưới đáy cửa sổ, không bao giờ đứng lên dấu nhắc của terminal, kèm chip
  số việc đang chờ, và chấm "…" cùng số agent đang chạy cạnh đầu nó; bấm vào nó mở cùng popup. Bên trái gờ là các tab
  để chuyển Float sang agent khác hoặc một terminal thường (quá năm tab thì **+N** mở danh sách còn lại); `Ctrl+Tab` /
  `Ctrl+Shift+Tab` đi qua hết các tab, cả khi đang gõ trong terminal; chấm của agent đang chạy hay đang hỏi thì nhấp
  nháy. Đầu bên phải gờ là usage của gói: cửa sổ 5 giờ của mỗi provider và thời gian còn lại, rê chuột để xem cửa sổ
  tuần. Con vật đi trong phần gờ ở giữa.
- **Thu vào Sprout:** nút **Sprout** trên app bar hoặc trên thanh Float, nút minimize (nút vàng trên macOS), hay `⌘M`
  (`Ctrl+M` trên Windows, chạy cả khi đang gõ trong terminal) thu cả cửa sổ vào con vật ngay chỗ nó đang đứng. Nó bay
  trên mọi app, đeo dấu và số việc đang chờ, chấm "…" cùng số agent đang chạy, kéo đi đâu cũng được; trên macOS nó đi
  theo bạn sang mọi Space, kể cả cạnh một app toàn màn hình. **Bấm vào nó** (hoặc `⌘M` lần nữa) để về đúng chế độ
  trước khi thu, đầy đủ hay Float, đúng khung cũ. Để chuột yên trên nó một chút thì hiện thẻ: mọi agent và trạng thái
  (bấm một agent để mở Float trên agent đó), dòng **Ask Jarvis** (kèm số việc đang chờ) mở chat (hàng chờ và ô **Ask
  Jarvis**, `Esc` để thu lại), và **Restore**. Chỉ lướt chuột qua thì không hiện gì. Điều nó nói và câu trả lời đến lúc
  chat đang thu hiện thành bong bóng cạnh nó, nhường chỗ cho thẻ khi bạn rê chuột lên. Bấm icon arcterm trên taskbar
  (Dock trên macOS), hay rời sang app khác rồi Alt+Tab (`⌘Tab`) về arcterm, cũng đưa cửa sổ về, kể cả khi không thấy
  con vật đâu: trên Windows nó mở Full, maximized, dù đã thu từ cỡ nào; trên macOS nó về đúng cỡ lúc thu.
  Muốn nút minimize về Dock (taskbar trên Windows) như thường: **Settings → Jarvis & Office → Folding → Minimize**.
  Sprout thu về góc dưới phải màn hình, hoặc về chỗ bạn kéo nó tới lần trước. Muốn chọn góc khác (trên trái, trên
  phải, dưới trái, dưới phải): chuột phải nút **Sprout** trên app bar → **Fold to**, hoặc **Settings → Jarvis & Office →
  Folding → Fold to**; đang thu thì Sprout chuyển sang góc đó ngay.
  Muốn cửa sổ tự thu vào Sprout khi bạn chuyển sang một app che gần hết arcterm (từ 80% trở lên: maximize, fullscreen
  hay một cửa sổ to đè lên; app nằm cạnh, ở màn hình khác, chụp màn hình hay khoá máy thì không thu) và tự mở ra khi
  bạn quay lại arcterm (Alt+Tab, taskbar, bấm vào cửa sổ): chuột phải nút **Sprout** trên app bar → **Fold when you
  leave arcterm**, hoặc **Settings → Jarvis & Office → Folding**.
- Popup cũng là nơi **peek** hiển thị: `Space` trên một thẻ/hàng, hoặc giữ `Ctrl` rồi bấm một liên kết (`Cmd`+bấm trên macOS), mở run, agent, record hay initiative trong popup mà không đổi lựa chọn ở surface bên dưới. `Backspace` về màn đầu của popup, `Enter` mở mục đó đúng chỗ của nó.
- Đổi nhân vật (Sprout hoặc Minion một mắt) và trang phục (áo cờ, cầm cờ hoặc tắt) ở **Settings → Jarvis & Office**.

Chi tiết các hành động và cách con vật "nói" nằm ở [Jarvis](jarvis.md).

## Xem thêm

- [Agent](agent.md) — terminal của từng agent, sidebar, grid, rail chi tiết, lịch sử hội thoại.
- [Orchestrator](orchestrator.md) — run, DAG và thẻ run.
- [Jarvis](jarvis.md) — brief, initiative, popup việc chờ.
- [Settings](settings.md) — startup surface, thông báo, giao diện.
- [Phím tắt](../keyboard-shortcuts.md) — toàn bộ phím.
