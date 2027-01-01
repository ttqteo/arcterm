# Agent

**Agent** là nơi bạn làm việc trực tiếp với từng agent: terminal thật của agent (Claude Code, Codex, OpenCode, Pi hoặc Antigravity) nằm ở giữa, danh sách agent và các cuộc hội thoại cũ nằm bên trái, thông tin về phiên làm việc (context, token, file đã đổi, server…) nằm bên phải. Đây không phải bản tường thuật transcript mà là chính TUI của agent, nên bạn gõ, bấm phím và trả lời câu hỏi y như khi chạy nó trong một cửa sổ terminal riêng.

Cockpit cho bạn cái nhìn tổng quan ([Cockpit](cockpit.md)); Agent là nơi bạn đi sâu vào một agent. Các trang liên quan: [Orchestrator](orchestrator.md) (run, worker, lead), [Diff](diff.md) (review thay đổi), [Code](code.md), [Usage](usage.md), [Setup](setup.md) và [Phím tắt](../keyboard-shortcuts.md).

> `Ctrl` trong trang này là phím chuẩn trên Windows; trên macOS các phím của app dùng `Cmd` thay `Ctrl` (`Cmd+N`, `Cmd+Enter`…). `Ctrl+Tab` và `Ctrl+C` luôn là Control.

## Bố cục

```
┌─────────────────┬──────────────────────────────────────────────┬──────────────────┐
│ Sidebar (248px) │ App bar: ● tên ⋯ … trạng thái · model · [◫ ▭]│ Rail chi tiết    │
│                 │                                              │ (tab Overview,   │
│ Conversation    │                                              │  Files, File)    │
│ History         │                                              │                  │
│ project ▾       │      Terminal của agent (hoặc lưới 2x2)       │ Status / Needs   │
│  ├ agent        │                                              │ you / Subagents  │
│  └ terminal     │                                              │ Files changed    │
│ Conversations   │                                              │ Servers …        │
└─────────────────┴──────────────────────────────────────────────┴──────────────────┘
```

![Surface Agent: sidebar với một thư mục mỗi project và No folder ở cuối, Chat của agent đang chọn ở giữa, rail chi tiết bên phải với các file đã đổi](images/agent-overview.png)

Surface Agent là surface duy nhất arcterm **giữ nguyên trong nền** khi bạn chuyển đi nơi khác, nên terminal đang chạy không bị dựng lại hay vẽ lại; các surface còn lại bị gỡ khỏi màn hình mỗi khi bạn chuyển đi.

## Mở Agent

- Bấm **Agent** trên nav rail, hoặc `Ctrl+3`, hoặc `Ctrl+G` rồi `a`.
- Từ Cockpit: `t` hoặc `Enter` trên một thẻ, hoặc nút terminal của thẻ.
- Từ bất kỳ đâu: `Ctrl+P`, gõ tên agent hoặc terminal, `Enter`.

Khi chưa có terminal nào, trung tâm hiện màn **No terminal running** với nút **Launch new terminal** (mở hộp thoại **New agent**), nút **Conversation History** (mở trang [Library](#library)), và danh sách **Recent sessions** (bấm một dòng để resume nó).

Nếu bạn đang chọn một project ở app bar mà agent đang xem thuộc project khác, ở đầu terminal có dòng `Showing <project của agent> · project is <project đã chọn>` với nút **Show the project** để quay lại project đã chọn.

## Khởi chạy agent mới

### Mở hộp thoại

| Cách | Kết quả |
|---|---|
| `Ctrl+N` | Hộp thoại **New agent** (mở ở hàng agent) |
| `Ctrl+Shift+R` | Hộp thoại **New run** (mở ở hàng run) |
| Nút **+ New** ở app bar | Mở theo lựa chọn lần trước |
| `Ctrl+P` → **Start** → *New agent…* | Như `Ctrl+N` |
| **Split ›** trong menu `⋯` của header (hoặc nút **Split**, nếu bạn bật nó ở Settings) → **New agent…** | Như `Ctrl+N` |

Cùng một hộp thoại dùng cho agent, terminal, run và tool. Bên phải là danh sách **Project**, mỗi project một hàng (hàng **No folder** nằm riêng ở cuối); bên trái là một **thẻ** chứa ô việc cần làm (**Task**, hay **Goal** của một run), hàng nút của thẻ, và nút **Launch** nằm ngay trong thẻ, như ô chat. Dưới thẻ là các chip **Agent** (các harness, kèm **Terminal**) và, dưới nữa, **Resume…**, một đường kẻ rồi các cách khởi chạy khác: **Quick run**, **Orchestrate**, **Tool** (mở lazygit, yazi, btop… trong một project; xem [Tools](#tools)) và **Council**. Phần Run — mục tiêu, plan file, số worker, model — được mô tả ở [Orchestrator](orchestrator.md).

![Hộp thoại New agent: danh sách Project ở bên phải; bên trái là thẻ Task với hàng nút có nút +, nhãn model và effort (ví dụ Opus 5.5 High) và nút Launch agent; dưới thẻ là các chip agent (Claude Code, Codex, … Terminal) và hàng Resume…, Quick run, Orchestrate, Tool, Council](images/agent-launcher.png)

### Làm thế nào

1. Nhấn `Ctrl+N`. Focus nằm sẵn trong ô **Task** của thẻ (Terminal, Tool và Council không có ô này: focus nằm ở danh sách **Project**).
2. Gõ việc cần làm (không bắt buộc): nội dung này được gửi làm prompt đầu tiên. Để trống thì chỉ mở phiên.
3. Chọn thứ cần mở: bấm một chip dưới thẻ, hoặc nhấn `Alt+1`–`Alt+9` ngay trong ô Task (phím của từng chip nằm trong tooltip). Harness chưa cài CLI thì không có chip; **Terminal** luôn có.
4. Chọn project: `Tab` sang danh sách **Project** rồi `↑` / `↓`, nhấn số `1`–`9`, hoặc gõ `/` để tìm theo tên. Project dùng gần nhất nằm đầu danh sách (*last used first*); danh sách chỉ hiện tối đa chín project đang dùng (cộng project đang chọn), phần còn lại nằm sau hàng *N more*, bấm vào đó mở ô tìm.
5. Nhấn `Enter` trong ô Task (`Shift+Enter` xuống dòng), `Ctrl+Enter` từ bất cứ đâu trong hộp thoại, hoặc bấm **Launch agent**.

Agent mới xuất hiện trong sidebar. Có **Task** thì nó chạy nền: bạn ở lại agent đang xem, và một toast **Started “…”** có nút **Open** để mở nó (hoặc bấm hàng của nó). Để trống **Task** thì agent mới được chọn (arcterm chuyển sang surface Agent nếu bạn đang ở surface khác); con trỏ gõ phím nằm sẵn trong terminal của nó, gõ được ngay mà không cần bấm vào. Chưa có agent nào đang xem thì agent mới luôn được mở.

Khi harness đã chọn có phiên gần đây trong project đó, hàng dưới thẻ có **Resume…** (`Alt+R`; project chưa có phiên của agent này thì nút mờ, tooltip ghi *No session of this agent here yet*). Bấm vào thì danh sách phiên thay chỗ danh sách Project ở bên phải, **New session** đứng đầu, và với Claude Code, vài tin nhắn cuối của phiên đang chọn hiện phía trên thẻ như một đoạn chat (cuộn lên để đọc thêm). Thẻ lúc này hỏi *Write the next message, or leave it empty* và có nút **Back** cùng **Resume agent** (`Enter`) để chạy tiếp phiên; không có công tắc worktree, vì phiên cũ giữ thư mục của nó. Agent và project hiện ở hàng tiêu đề: bấm một trong hai, **Back**, `Alt+←`, hay `←` từ danh sách phiên để quay lại danh sách Project. Chỉ muốn đọc lại thì các tin nhắn cuối đã hiện sẵn phía trên thẻ, không chạy lại agent nên không tốn token.

Chưa có project nào? Danh sách **Project** hiện *No projects yet* và nút **Register a project**, thẻ ghi *Pick a project* và **Launch** mờ cho tới khi bạn chọn **No folder** hoặc đăng ký một project; bạn cũng có thể dùng **New project** ở bộ chọn project (xem [Cockpit](cockpit.md#bộ-chọn-project)).

Muốn hỏi đáp mà không gắn với project nào? Hàng **No folder** ở cuối danh sách **Project**, dưới một đường kẻ mỏng (phím `0`; chỉ có khi chọn **Claude Code**, **Terminal** hoặc một Tool) mở agent trong một thư mục trống riêng, `~/.arc/no-folder`, giống "No folder" của Claude Desktop. arcterm tạo thư mục này và đánh dấu trust sẵn trong `~/.claude.json`, nên Claude Code không hỏi trust mỗi lần như khi chạy ở thư mục home (Claude Code không bao giờ lưu trust cho home). Claude Code ở đây chạy như trong mọi project, dùng các cờ bạn chọn. Mọi phiên No folder dùng chung thư mục đó, nên danh sách phiên liệt kê và resume được chúng. No folder không có worktree, không bao giờ là lựa chọn mặc định, và không chen vào danh sách *last used first*. Một phiên cũ chạy ở Home, khi resume, vẫn giữ ask-only.

### Chọn harness

| Hàng | Lệnh khởi động | Flag có sẵn trong **Add a flag** |
|---|---|---|
| **Claude Code** | `claude` | `--dangerously-skip-permissions`, `--verbose`, `--continue`, `--print`, `--ide`, `--debug`, `--no-color` |
| **Codex** | `codex` | `--full-auto`, `--dangerously-bypass-approvals`, `--quiet`, `--search`, `--json` |
| **OpenCode** | `opencode` | `--auto`, `--pure`, `-c` |
| **Pi** | `pi` | — |
| **Antigravity** | `agy` | `--dangerously-skip-permissions`, `--continue`, `--sandbox` |
| **Terminal** | shell mặc định | — (không có task, không có flag) |

Hàng nào có CLI chưa cài sẽ bị ẩn, và số phím tắt dồn theo các hàng còn lại. arcterm bọc các CLI này chứ không thay thế chúng: bạn cần cài và đăng nhập CLI mình định dùng. Danh sách harness đã cài và nút cập nhật nằm ở **Settings → About** ([Settings](settings.md)).

### Task, Command, Flag, worktree

- **Task** — ô ở đầu thẻ (*What should the agent do?*): prompt đầu tiên (với Antigravity nó được gửi qua `-i`). Rê chuột vào ô để đọc gợi ý đầy đủ: `Shift+Enter` xuống dòng, dán hoặc thả file vào, `@` nhắc tên file, `/` gọi lệnh (Claude Code). Terminal không có task: thẻ chỉ nói nó mở một shell trơn.
- **Nút `+`** — ở đầu hàng nút của thẻ, mở một menu: **Attach files** (`Ctrl+U` không cần mở menu), **Add a flag**, **Worktree** và **Show command**. Chọn **Worktree** hay **Show command** thì menu đóng để bạn thấy hàng vừa mở trong thẻ; cái nào đang bật có dấu ✓. Hàng nào agent không dùng được thì không có trong menu. `Esc` đóng danh sách cờ trước, rồi menu, rồi hộp thoại.
- **Command** — **Show command** trong menu `+` mở một dải lệnh khởi động ngay dưới ô Task, sửa tay được (Terminal luôn hiện sẵn dải này). Mỗi harness nhớ lệnh bạn đã sửa cho tới khi bạn khởi chạy.
- **Flag** — **Add a flag** trong menu `+` mở danh sách cờ bên cạnh menu: bấm các cờ ở bảng trên để bật (bấm không đóng danh sách); mỗi cờ đã bật hiện thành một chip có nút `×` trong thẻ. Ô **Remember these flags for the next agent** giữ các cờ cho lần sau.
- **Model và effort** (Claude Code) — nhãn cạnh nút **Launch agent**, ví dụ `Opus 5.5 High` (model màu đậm, effort màu mờ). Bấm để mở menu: các model (`1`–`4`, rồi **More models**) và effort (Low, Med, High, Extra, Max). Chưa chọn gì thì nhãn ghi đúng điều lần khởi chạy sẽ dùng: model mà `~/.claude/settings.json` ghi, với effort đã lưu cho model đó (khi resume thì là model mà phiên đã chạy); không có model nào trong file thì ghi *Claude Code decides*. Chọn trong menu không đóng menu, chỉ áp dụng cho lần này, và chỉ thêm `--model` / `--effort` khi khác điều trên. `Alt+M` đổi model mà không cần mở menu.
- **Account** (Claude Code) — khi có nhiều hơn một tài khoản Claude, nhãn tài khoản (ví dụ `👤 work`) đứng ngay trước nhãn model. Nhãn hiện đủ tên khi hàng nút còn chỗ; khi chật thì nó bị cắt trước nhãn model (rê chuột để đọc đủ). Bấm để mở danh sách tài khoản; chọn một cái thì danh sách đóng và lần khởi chạy này chạy trên tài khoản đó.
- **Isolated git worktree** — bật **Worktree** trong menu `+` thì hàng **Branch** hiện trong thẻ và agent chạy trong một git worktree riêng thay vì thư mục project. Ô nhánh gõ được, mũi tên ở cuối ô mở danh sách nhánh; dòng bên cạnh nói rõ điều sẽ xảy ra: tạo nhánh mới `<nhánh>-agent` từ nhánh hiện tại, hay checkout nhánh có sẵn vào worktree, hay tạo nhánh mới từ HEAD. Có cho mọi harness trừ Terminal, và không có khi resume hay với **No folder**.
- Nếu RAM trống không đủ chứa thêm một agent, thẻ cảnh báo trên một dòng riêng phía trên hàng nút (`X GB free of Y GB. Another agent (~Z GB) may make the machine lag.`) nhưng vẫn cho khởi chạy. Khi máy đang bận (bộ nhớ căng hoặc CPU cao), hàng nút ghi chữ vàng `CPU busy` (hoặc `RAM high`) cạnh nút, nhưng **Launch agent** vẫn khởi chạy agent ngay; rê chuột lên chữ đó để đọc lý do.

Cạnh nút **Launch** có một dòng mờ nói điều còn thiếu (`Pick a project`; một run thì `Write the goal`). Một lỗi khi khởi chạy hiện ở dòng riêng phía trên hàng nút và giữ nguyên nội dung bạn đã gõ.

### Phím trong hộp thoại

| Phím | Tác dụng |
|---|---|
| `1`–`9` | Chọn hàng thứ n của danh sách đang focus (Project hay phiên). Khi menu model đang mở, `1`–`4` chọn model và menu vẫn mở |
| `Alt+1`–`Alt+9` | Từ các danh sách và ô Task (hoặc Goal): chọn chip agent, rồi Quick run, Orchestrate, Tool, Council. Không dùng được trong ô một dòng (lệnh, nhánh, ô tìm, đường dẫn plan), nơi `Option`+số gõ ra một ký tự trên Mac; `Alt+R` và `Alt+M` bên dưới cũng vậy |
| `0` | Trong danh sách Project: No folder |
| `↑` / `↓` | Đi lên / xuống trong danh sách đang focus |
| `←` / `→` | Có Tool đang chọn: `←` từ danh sách Project sang danh sách tool, `→` quay lại. Ở danh sách phiên, `←` về danh sách Project |
| Gõ chữ | Ở danh sách Project hay phiên: chữ đầu tiên chuyển focus sang ô Task (hoặc Goal) kèm chữ đó; chọn thứ không có ô nhập (Terminal, Tool, Council) thì lọc Project theo tên (`Backspace` rút ngắn) |
| `/` | Mở ô tìm của danh sách Project (hoặc danh sách phiên của Claude Code, Pi) |
| `Tab` / `Shift+Tab` | Đi qua các điểm dừng theo thứ tự hộp thoại vẽ, rồi quay vòng: các ô của thẻ từ trên xuống (ô Task hoặc Goal, ô nhánh khi bật Worktree, ô lệnh khi mở Command), các hàng dưới thẻ của một run (chọn model, Approvals, Workers at once, When và danh sách After), rồi danh sách bên phải (Project, hoặc các phiên ở bước Resume). Nên với agent mới, `Tab` từ ô Task chỉ sang danh sách Project khi ô nhánh và ô lệnh đều đang đóng. Terminal có danh sách Project và ô lệnh; Tool có danh sách tool, **All tools in Setup** và danh sách Project; ô tìm đang mở nằm trước danh sách của nó. Nút trong thẻ, nhãn model, chip agent và hàng route dành cho chuột (chip agent có `Alt+số`) |
| `Alt+R` / `Alt+←` | Mở bước Resume trên phiên mới nhất / quay lại từ bước Resume |
| `Alt+M` | Đổi model của Claude Code lần lượt theo các hàng của menu |
| `Enter` | Khởi chạy, từ ô Task, một danh sách hay ô một dòng (`Shift+Enter` xuống dòng trong ô Task) |
| `Ctrl+Enter` | Khởi chạy từ bất cứ đâu trong hộp thoại |
| `Esc` | Đóng danh sách cờ / nhánh, menu model, ô tìm hoặc bộ lọc đang mở trước, rồi mới đóng hộp thoại |

Đóng hộp thoại (kể cả bấm ra ngoài) **giữ lại** những gì bạn đã gõ; lần mở sau hiện `· draft restored` kèm nút **Clear**. Nội dung chỉ giữ trong bộ nhớ, mất khi tắt app.

## Terminal ở giữa

Header của agent là **một hàng trên app bar**, nên Chat và terminal được trọn chiều cao bên dưới; khi chia ô thì header chuyển vào ô đang focus (một hàng 36 px). Bên trái hàng có chấm trạng thái, biểu tượng lead (chỉ với lead của một run), **tên** (rê chuột để thấy tên đầy đủ và harness) và nút `⋯`. Bên phải, theo thứ tự và mỗi thứ chỉ hiện khi áp dụng:

- nút màu cam **Spec review** / **Plan review** khi agent đang xin duyệt (xem [bên dưới](#duyệt-tài-liệu-do-agent-yêu-cầu)); chip **N to review** khi agent đã đề xuất chunk chờ bạn quyết ([Plan to review](#plan-to-review-trên-rail)); **Verify**, các server agent để lại, **Ship** (`Alt+S`), **On phone** và **Pair**; nút **✓ Close · N tok** khi agent trông như đã xong;
- một dòng chữ xám `trạng thái · model · context` (`working`, `idle`, `asking`, `asleep`…; context đổi màu khi đầy, `asking` giữ màu hổ phách, `failed to start: <lỗi>` màu đỏ);
- nút chuyển **Chat | Terminal**, cộng **Canvas** và **Review** khi agent có, và **Brainstorm** lúc nó đang mở ở giữa hoặc khi fullscreen (bình thường nó là tab của rail), mỗi nút chỉ là biểu tượng (tên và phím ở tooltip), nút đang chọn có nền xám;
- **Split**, **Float** và toàn màn hình nếu bạn bật chúng ở Settings → Appearance → Agent header (mặc định cả ba tắt, chúng vẫn nằm trong menu `⋯`).

Cửa sổ hẹp thì hàng nhường chỗ theo thứ tự: dưới 720 px tên model rút còn họ của nó và ba nút trên vào menu `⋯`; rồi chữ của nút thành biểu tượng; rồi tên bị cắt (còn 120 px); rồi model và context rời hàng; rồi **Verify** và server chỉ còn dấu. Trạng thái, các nút cần bạn, nút chuyển và `⋯` không bao giờ rời hàng. Khi tab Overview của rail đang mở, model và context ở trong rail nên hàng bỏ chúng.

Project, initiative và run **không còn nằm trên header** mà ở menu `⋯` (hoặc chuột phải vào header), tối đa chín dòng, ba nhóm:

1. **Nơi agent làm việc**: tiêu đề là tên project; dòng initiative (tên và `done/total`, bấm mở [tab Initiative](#tab-initiative) trên rail; agent chưa gắn thì dòng **Link to an initiative…** với phím `i`, xem [Link to initiative](#link-to-initiative)); dòng run (một run thì mở nó; nhiều run thì là menu con có các mục *This run*, *Started from*, *Started runs*, rồi **Close the finished runs** và **Hide the finished runs**; worker thì là **Go to the lead**).
2. **Hành động**: **Interrupt turn** khi agent đang chạy hoặc hỏi (khi nó rảnh và có việc git chưa đẩy thì là **Ship**), **Fork**, **Split ›**, **Open a tool…**, **View ›** (**Fullscreen**, **Float window**, **Show details** / **Hide details**) và **More ›** (**Commit only**, **Hand to phone**, **Redraw terminal**, **Close brainstorm**, rồi **Delete** màu đỏ, chỉ với agent Claude không thuộc run: đóng agent rồi chuyển hội thoại vào thùng rác).
3. **Close**, một mình ở cuối.

Khi agent đang thức dậy hoặc đi ngủ, menu vẫn mở: nhóm đầu dùng được, các dòng sau tắt. Worker đã xong hay phiên không có terminal cũng có `⋯` với nhóm đầu mà thôi. Một **terminal thường** đứng một mình không có header này: nó giữ hàng riêng của nó.

Bấm vào terminal để gõ cho agent. Nhấn `Shift+Esc` để trả focus về sidebar (khi đó `j`/`k`, `d`, `f`… lại là phím điều khiển). Ngoài ra:

| Việc | Cách làm |
|---|---|
| Toàn màn hình terminal | `f` hoặc `F11` (`F11` dùng được cả khi đang gõ trong terminal); `Esc` thoát toàn màn hình |
| Thu cửa sổ thành ô nổi (Float) | **Float window** trong menu `…` của header hoặc `Shift+F`: cửa sổ thu lại chỉ còn terminal của agent đang chọn, một thanh tiêu đề ghi tên, trạng thái, model và context của agent (header của agent ẩn đi), và một gờ dưới đáy cho Sprout đi lại kèm số việc đang chờ, bên trái gờ có tab cố định **Translate** (mở panel Translate phủ lên terminal, cũng là panel nút **Translate** trên nav rail mở: gõ hoặc dán văn bản là bản dịch hiện bên dưới, mặc định từ tiếng Anh sang tiếng Việt, chọn cặp ngôn ngữ khác hoặc bấm ⇄ để đảo; một từ đơn thì có thêm phiên âm và từ loại; `Esc`, bấm lại tab hay `Ctrl+Shift+D` để về terminal, chữ vẫn còn lần mở sau; không cần cài gì); nó luôn nằm trên các app khác ngay khi bật (nút ghim trên thanh tắt điều đó). Các tab trên gờ (sau Translate) đổi sang terminal khác: mỗi tab một dòng cấp trên cùng của cây Agent, nên một run chỉ là một tab (lead của nó; run mất lead thì một tab mang tên run, mở worker đang cần bạn), rồi đến các terminal thường; không đủ chỗ thì phần còn lại vào **+N**. Chuột phải một tab chọn **Pin tab** để ghim: tab ghim đứng đầu theo thứ tự ghim, có dấu ghim và không bao giờ bị đẩy vào **+N**; **Unpin tab** bỏ ghim, menu **+N** cũng có **Pin**. Thoát bằng nút trên thanh, `Shift+F`, hoặc thoát toàn màn hình; cửa sổ trở lại kích thước cũ, lần Float sau mở lại đúng chỗ lần trước. Nút **Sprout** trên thanh (hoặc nút minimize, nút vàng hay `⌘M` trên macOS) thu cửa sổ vào Sprout ngay chỗ nó đứng, xem [Con vật Jarvis](cockpit.md#con-vật-jarvis) |
| Terminal bị vỡ chữ, chồng dòng hoặc lệch cột | **Redraw terminal** trong menu `…` của header (hoặc menu chuột phải): vẽ lại terminal và cho agent tự vẽ lại toàn màn hình ở đúng kích thước, phiên vẫn chạy tiếp, không mất gì |
| Ngắt lượt đang chạy | **Interrupt turn** trong menu header, hoặc `Esc` trong terminal, hoặc nút **Stop** trong khối Status của rail |
| Chuyển sang agent hoặc terminal khác | Giữ `Ctrl`, bấm `Tab`: một thanh hiện giữa màn hình với các agent và terminal, mới dùng gần đây nhất đứng đầu; bấm `Tab` tiếp (hoặc `Shift+Tab` để lùi) rồi thả `Ctrl` để mở cái đang chọn, `Esc` để ở lại. Bấm nhanh `Ctrl+Tab` thì quay về tab vừa xem, không hiện thanh. Dùng được cả khi con trỏ đang ở trong terminal (gõ phím theo sang terminal mới), cả khi Float hay toàn màn hình; trên macOS `Option+Tab` cũng được |
| Mở file/đường dẫn in ra trong terminal | `Ctrl+click` trên đường dẫn: mở ở tab **Files** của rail; trong một terminal thường thì mở ở [Code](code.md) |
| Dán ảnh / thả file | Dán ảnh hoặc thả file lên terminal: đường dẫn được gõ vào prompt của agent; xem mục Uploads ở rail. Kéo từ tab [Files](#tab-files) của rail thì gõ `@đường/dẫn` |

Hình ảnh trong terminal (Sixel, iTerm inline image, như `imgcat`, `chafa`) được vẽ tại chỗ.

### Terminal thường và tool ở giữa

Một terminal thường hoặc một [tool](#tools) là **ngang hàng với agent**: chọn nó (trong cây, bằng `j` / `k`, `Ctrl+Tab` hay `Ctrl+P`) thì nó chiếm trung tâm như một agent, chứ không tự mở thành panel dưới agent như trước. Bấm nhanh `Ctrl+Tab` đưa bạn về tab vừa xem, nên đi từ agent sang lazygit rồi về chỉ tốn một phím. Terminal giữ nguyên khi bạn đổi qua lại: TUI của nó không bị dựng lại hay vẽ lại. Terminal thường không có rail chi tiết.

Header của nó là một hàng gọn, thay cho header của agent:

- biểu tượng (của tool, hoặc biểu tượng terminal), **tên** (tên tool khi nó chạy một tool; không thì lệnh gần nhất, hoặc "Terminal 2" nếu chưa chạy lệnh nào), chip thư mục khi terminal không chạy ở gốc project (thường là worktree của một agent), rồi `project`.
- bên phải: nút **Open beside `<agent>`** (thành một ô cạnh agent xem trước đó, mà `Ctrl`+`Tab` quay lại; ẩn khi agent đã có ô hoặc lưới đầy); nút **Move to the panel** (xuống [panel dưới agent](#panel-terminal), mờ khi không có agent nào đang chạy); nút `×` đóng, có hỏi xác nhận.

`Esc`, mũi tên và các phím `Ctrl` đi thẳng vào tool; các chord của app (`Ctrl+P`, `Ctrl+Tab`, `Ctrl+Shift+O`…) vẫn dùng được từ bên trong như ở mọi terminal. `Shift+Esc` trả focus về sidebar.

Khi một agent land nhánh và worktree của nó bị xóa, terminal nào đang chạy trong worktree đó hiện một thẻ phủ lên màn hình cuối của nó: **This terminal's folder was removed**, nút chính **Reopen in `<project>`** (mở lại terminal ở gốc project) và **Close terminal**. Hàng của nó trong cây ghi `removed` và gạch ngang chip thư mục.

## Sidebar

Cột trái 248 px chỉ có **cây project** (không có tiêu đề), cuộn được. Bộ chọn project ở app bar lọc cây theo project. Không còn mục **Terminals** riêng ở đáy: terminal nằm trong cây, cạnh agent của project. Hội thoại đã kết thúc, Canvas gallery và Councils không nằm ở sidebar mà ở trang **Library** (`Ctrl+7`, xem [Library](#library)).

### Cây project — agent và terminal

Mỗi project là một **thư mục**: mũi tên hoặc biểu tượng thư mục gấp/mở nó, còn bấm tên thì mở **Overview** của project
(xem [Overview của project](#overview-của-project)). Biểu tượng thư mục ghi số mục đang chờ bạn trong Jarvis (gate, run
chờ xác nhận hay land, escalation) thuộc project đó. Chuột phải thư mục: **New agent…** (hộp New với project đã chọn sẵn)
và **Open overview**. Trong thư mục là các hàng agent, một **đường kẻ mảnh**, rồi các **terminal và tool** của project, cái dùng gần nhất lên trước. Terminal là hàng ngang hàng với agent: chọn nó (bấm, `j` / `k`, `Ctrl+Tab`, `Ctrl+P`) thì nó chiếm trung tâm, xem [Terminal thường và tool ở giữa](#terminal-thường-và-tool-ở-giữa). Thư mục đang gấp ghi nó chứa gì, ví dụ `2 agents · 1 terminal`.

- Terminal thuộc project mà thư mục hiện tại của nó nằm trong (`cd` sang project khác thì nó chuyển thư mục theo), không thì project của tab đã mở nó. **Home** là thư mục cuối, chứa terminal và tool không thuộc project nào (btop chẳng hạn); agent không có project nằm ở thư mục `ungrouped` riêng.
- Mỗi project có [split](#lưới-terminal-2x2) từ hai ô trở lên (cả split đã lưu của project không hiện trên màn hình) có **một hàng split** trong thư mục của nó, ở chỗ hàng trên cùng trong các ô (hoặc đầu thư mục khi không ô nào có hàng hiện). Các ô rời hàng riêng của mình vào hàng split, xếp như lưới trên màn hình. Mỗi ô chỉ có biểu tượng trạng thái, tên, chấm `asking` hoặc số chưa đọc, chữ số `Alt` khi giữ `Alt`, và `×` khi rê chuột (bỏ ô khỏi split, agent vẫn chạy). Split đang hiện có viền accent và ô đang focus được tô như hàng đang chọn; split đã lưu của project khác có viền thường. Bấm một ô để focus nó; chuột phải mở menu của chính hàng đó (có **Remove from split** và **End split**); kéo ô thả lên lưới như kéo hàng. `j` / `k` và `Alt`+số đi qua các ô theo thứ tự đọc.
- Chọn một project ở app bar thì thư mục biến mất, danh sách phẳng (agent, đường kẻ, terminal), và một dòng `N in other projects · M asking` cho biết agent ở project khác (bấm để xem tất cả project).

Mỗi hàng agent: biểu tượng harness và **tên** ở dòng trên; dòng dưới là model, nhánh git (chỉ khi khác `main`), chip subagent, rồi các dấu hiệu:

| Dấu hiệu | Nghĩa |
|---|---|
| Chấm nhấp nháy | Đang làm; chấm xám: đã xong |
| `asking` (cam) | Đang hỏi bạn |
| `review` | Đang xin duyệt Spec/Plan/Doc; bấm để mở review |
| Số trong vòng tròn màu accent | Số lượt đã xong mà bạn chưa đọc (`9+` là tối đa). Tên đậm. Chỉ tính agent cấp trên, không tính worker của run |
| Chip `1/3` (cam) | Agent dừng ở một phần trong mạch trình bày nhiều phần ("Phần 1/3") và đang chờ bạn trả lời; giữ cho tới khi bạn trả lời |
| **✓ Close** | Lượt cuối của agent kết thúc bằng một git commit và bạn đã đọc; bấm để đóng (có hỏi xác nhận). Chỉ với agent Claude không thuộc run |
| Mặt trăng và `sleeping 2h` | Agent đang ngủ: tiến trình đã dừng để trả RAM, nhưng hàng và hội thoại vẫn còn. Terminal của nó có thẻ **Wake**; gửi tin cho nó cũng đánh thức nó. Một agent ngủ không có **✓ Close** |
| Token và tuổi | Tổng token của phiên và thời gian từ lần hoạt động cuối |

Thao tác trên hàng:

- Bấm: chọn agent và hiện terminal của nó. Bấm hai lần vào hàng lead hoặc hàng có subagent: gấp/mở worker hoặc subagent.
- Chuột phải: **Rename** (sửa tại chỗ, `Enter` lưu, `Esc` hủy), **Pin to top**, **Mark for later** (đánh dấu để quay lại; hội thoại đứng đầu project cho tới khi bạn chọn **Done**), **Mark as unread**, **Move to block**, **Open in split**, **Sleep**, **More ›**, và **Close** ở cuối. Trong **More ›** có **Duplicate** (mở tab mới chạy lại cùng agent ở cùng thư mục), **Copy name**, **Copy id** (id trần, dán vào tin nhắn để nói với một agent về agent khác) và **Delete** (agent Claude không thuộc run).
- Chọn nhiều agent: rê chuột lên một hàng thì dấu trạng thái của nó thành ô tick; tick ô (hoặc `Ctrl`+click, `Shift`+click
  để chọn một dải) là vào chế độ chọn. Khi đó mọi hàng hiện ô tick, bấm thường vào hàng là chọn/bỏ chọn, và thanh ở đỉnh cây
  đếm số agent đã chọn với **Discuss together** (mở [Council](council.md) với các agent đó được xếp ghế), **Pair: worker +
  judge** (đúng hai agent) và **Close**. **Done** hoặc `Esc` thoát chế độ chọn. Chuột phải một agent đã chọn vẫn có các mục đó.
- Kéo hàng thả lên một ô terminal để chia lưới (xem [Lưới terminal](#lưới-terminal-2x2)).
- Chip **N subagents** gấp/mở subagent của agent; bấm một subagent để xem phần bên trong của nó thay cho terminal cha (`Esc` hoặc "back to <agent>" để quay lại).

### Worker nằm dưới lead

Run orchestrator được vẽ như một nhóm: hàng của **lead** (biểu tượng sơ đồ) có dòng dưới gồm chip `N workers` (gấp/mở), tiến độ (vd. `3/7 done`) và một thanh mảnh chia theo từng task. Bên dưới là các **worker** theo task: tên task, trạng thái, câu hỏi nếu có; task đã xong gấp vào dòng `N done`, task chưa chạy vào `N queued`. Run đã land ghi **✓ landed**. Bấm một worker để xem terminal của nó; worker đã xong mở transcript chỉ-đọc của nó.

Một run mà lead đã đóng nhưng worker còn tab hiện thành một hàng *run* riêng (chuột phải: **Open run**, **Close run**). Run do một agent khởi động bằng `wsh runs start` giữ chỗ của nó trong cây; menu `⋯` của lead (hay của agent run Quick) có dòng *Started from* về agent đó, mở terminal khi agent còn sống và transcript khi đã kết thúc ("a closed session", mờ, khi không tìm được nữa). Chiều ngược lại, menu `⋯` của agent đã khởi động run có dòng run: một run thì mở run sheet, nhiều run thì là menu con `N runs · k active` để chọn run, run còn chạy lên trước, kèm **Close the finished runs** và **Hide the finished runs**. Chi tiết run: [Orchestrator](orchestrator.md). Một agent cũng có thể tự khởi động worker không phải run, nằm dưới nó cùng cách này: xem [Worker của agent](#worker-của-agent).

### Hội thoại đã kết thúc không nằm ở sidebar

Cây project chỉ liệt kê cái đang sống. Các hội thoại đã kết thúc, Canvas gallery và danh sách Councils nằm ở trang **Library** (xem [Library](#library)); sidebar không còn hàng **Conversation History**, **Canvas gallery**, **Councils** hay mục **Conversations**.

### Hàng terminal và tool

Các shell thường và [tool](#tools) (không phải agent) nằm dưới đường kẻ của thư mục project. Mỗi hàng: biểu tượng (của tool, hoặc biểu tượng terminal), **tên**, chip thư mục khi terminal không chạy ở gốc project, và các dấu hiệu:

| Dấu hiệu | Nghĩa |
|---|---|
| Tên | Tên tool khi nó chạy một tool; không thì lệnh gần nhất terminal chạy (`task dev`), hoặc "Terminal 2" nếu chưa chạy lệnh nào |
| Chấm nhấp nháy | Shell đang chạy một lệnh (dev server, build); không có chấm khi đã về prompt |
| `panel` | Nó đang hiện ở panel dưới agent (terminal là một ô của split thì nằm trong hàng split, không có hàng riêng) |
| `installing` / `install failed` | Terminal cài tool từ thư viện ("Install glow") đang chạy, hoặc đã thoát lỗi và được giữ lại cùng output |
| `removed` | Thư mục nó chạy đã bị xóa (worktree của agent đã land); chip thư mục bị gạch ngang |

Thao tác trên hàng:

- Bấm: chọn terminal và đưa nó vào trung tâm. Kéo hàng thả lên lưới để cho nó một ô. Có phím số `Alt+1`–`9` như hàng agent.
- Chuột phải: **Open in split**, **Move to the panel**, **Rename**, **Duplicate**, **Copy name**, **Close terminal**.

### Agent ở máy khác

Khi bật `wsh peer on` ở cả hai máy, cuối danh sách có một khối cho mỗi máy khác của bạn trên tailnet.

- **Cây:** mỗi project một thư mục gập được. Worker của run nằm dưới lead, run của conductor nằm dưới conductor, agent do agent khác mở nằm dưới agent đó. Thư mục đang gập vẫn hiện agent đang hỏi bạn, đang chạy, có lượt chưa đọc, được ghim hoặc đang mở. Mỗi thư mục hiện 5 agent ngủ gần nhất và mọi agent ngủ có lượt chưa đọc, phần còn lại ở **Show N more asleep**.
- **Tự cập nhật:** máy kia tự gửi mỗi thay đổi, kể cả khi khối đang gập. Agent làm xong một lượt mà bạn chưa xem thì hiện số chưa đọc. Máy kia tắt hoặc ngủ thì khối ghi `offline` và tự nối lại.
- **Ghim và đánh dấu:** agent được ghim ở máy kia đứng đầu thư mục, kể cả khi ngủ hoặc khi thư mục đang gập. Agent đánh dấu **Later** có dải màu hổ phách ở góc hàng, bấm vào dải để bỏ dấu. Chuột phải để **Pin to top**, **Unpin**, **Mark for later** hoặc **Done**: thay đổi được lưu ở máy kia nên hai máy luôn giống nhau. Mỗi máy ghim tối đa 5 agent.
- **Đóng agent ngủ:** rê chuột lên hàng rồi bấm ×. Arc luôn hỏi lại trước, vì từ máy này không mở lại được agent đó.
- **Trang của agent:** bấm một hàng để đọc hội thoại, cuộn lên để đọc tin cũ hơn, gõ vào ô dưới để gửi prompt. Agent đang hỏi thì trả lời ngay trong trang.
- **Copy, ghim và danh sách prompt:** rê chuột lên một tin để thấy **Copy**, **Pin** và thời gian gửi, hoặc chuột phải lên tin. Thanh ở đầu trang ghi số tin đã ghim và vị trí prompt đang đọc (`4/5`): bấm vào từng số để xem danh sách và nhảy tới tin. Tin ghim ở xa thì trang tự đọc ngược tới đó. Ghim ở trang này chỉ lưu trên máy bạn đang dùng, Chat ở máy kia không thấy.
- **Đang làm:** vừa gửi là prompt hiện ngay trong trang với một dòng **Working** cho tới khi xong lượt, như Chat ở máy này (agent đang ngủ thì ghi **Waking…** trong lúc thức dậy). Gửi lúc agent đang bận thì prompt mờ đi cho tới khi nó đọc. Gửi lỗi thì prompt quay lại ô nhập. Trang hiện dần điều agent nói và câu trả lời đang viết; rê chuột lên dòng **Working** để xem lệnh hoặc file nó đang dùng. Xong lượt thì trang chỉ giữ câu trả lời. Phần hiện dần chỉ có ở agent Claude, và máy đó cần cùng phiên bản.
- **Xin quyền:** trang hiện lệnh hoặc file agent muốn dùng, với **Allow** (chỉ lần này) và **Deny** (dừng lượt đó). Menu duyệt plan, công cụ MCP và Artifact có lựa chọn riêng nên chỉ cho phép được ở terminal bên máy đó.
- **Mở agent mới:** bấm **+** trên khối, gõ việc cần làm, chọn project và model rồi bấm **Start**. Chỉ chọn được project máy đó đã biết, và agent là Claude. Trang của nó mở ra khi nó chạy; máy kia phải đang mở cửa sổ arcterm.
- **Rail bên phải:** chỉ để đọc, có hai tab. **Changes** là các file agent đó đã đổi, bấm một file để xem diff. **Files** là cây file trong thư mục của agent, bấm một file để đọc nội dung (tới 512 KB; ảnh và file nhị phân chỉ hiện dung lượng). Mục bị gitignore hiện mờ, và thư mục bị ignore chỉ được đọc khi bạn mở nó. Nút **Download** trên file lưu một bản vào Downloads của máy này (tới 10 MB, không ghi đè file cùng tên). Rail tự đọc lại khi agent bắt đầu hoặc xong một lượt; đang giữa lượt thì bấm **Refresh**.
- **Đường dẫn trong câu trả lời:** đường dẫn tới file nằm trong thư mục của agent bấm được, mở ra ở tab **Files**, đúng dòng nếu có ghi số dòng. Đường dẫn ở ngoài thư mục đó chỉ là chữ.
- **Đọc lỗi:** mạng rớt giữa chừng thì trang ghi máy kia không trả lời, có nút **Read again**, và tự đọc lại khi máy kia có tín hiệu trở lại.
- **Máy còn bản cũ:** khối chỉ đọc khi bạn mở nó hoặc bấm nút refresh, và trang luôn có nút **Read again**.

### Review the sidebar

Khi sidebar chất nhiều agent, **Review** đi qua từng agent một lượt: một model đọc từng cái, viết vài câu tóm tắt nó đã làm gì và còn gì, gợi ý **Close** hay **Keep**, rồi bạn xác nhận hoặc đổi từng cái và đóng hết các cái đã chọn bằng một nút. Mở nó từ panel **Sidebar**: bấm nửa phải của nút project / kiểu danh sách trên app bar (chỉ có trên Agent), rồi **Review sidebar** ở chân panel; trang review mở ở giữa (sidebar không đổi). Panel đó cũng là chỗ chọn **Group by** (Work, None, Project), **Auto sort**, các trường một hàng agent hiện (**Row shows**: Model, Branch, RAM, Tokens, Age) và hiện lại app đã ẩn. Khi trang đang hiện, nút ở chân panel đọc **Close review**; nó, **Cancel** hoặc `Esc` thoát mà không đổi gì. Cũng mở được từ palette bằng lệnh **Review the sidebar** (lệnh này không có phím tắt, vì mỗi lần mở có thể gọi model).

- **Ai nằm trong trang:** mọi agent trong sidebar, kể cả agent đang làm hoặc đang hỏi, agent đang ngủ và agent ở lane Background. Terminal thường, session của run (lead, worker, reviewer) và agent đã dismiss thì không. Khi app bar đang chọn một project, trang chỉ đọc agent của project đó, nên **Close N** không bao giờ đụng tới agent mà sidebar đang ẩn. Không có agent nào thì trang ghi `No agents to review.`
- **Mỗi hàng:** tên agent, `project · trạng thái · tuổi`, đoạn tóm tắt, và công tắc **Close / Keep** đặt sẵn theo gợi ý. Hàng nằm trong nhóm theo *gợi ý*, không theo công tắc, nên bật công tắc không làm hàng nhảy đi: **Suggested to close**, **Suggested to keep**, **Still reading** (model chưa trả lời, tóm tắt ghi `Reading…`) và **Kept earlier, no new turn** (gấp lại, bấm tiêu đề để mở). Tên hàng mờ đi khi nó đang đặt Close.
- **Ai gợi ý:** luật đi trước: agent đang hỏi hoặc đang làm thì Keep; agent rảnh, lượt cuối kết thúc bằng một git commit và bạn đã đọc thì Close (cùng điều kiện với nút ✓ ở sidebar). Chỗ luật không chắc thì haiku đọc phần cuối hội thoại và gợi ý. Chỉ agent Claude được đọc: agent codex hay pi mặc định Keep và ghi `No summary: only Claude agents are read for now.`; agent chưa có hội thoại ghi `No conversation yet.`; đọc lỗi thì ghi `Could not read this agent.` và để Keep. Kết quả được nhớ theo kích thước hội thoại, nên mở lại trang chỉ đọc lại agent có lượt mới. **Read again** ở đầu trang đọc lại cả những cái lỗi và thêm agent mới xuất hiện từ lúc mở trang.
- **Đóng agent đang bận:** đặt Close cho agent đang làm hoặc đang hỏi thì chân trang báo ngay trước khi bấm (`<tên> is still working and will be stopped.` hoặc `<tên> is asking you; its question will be dropped.`); **Close N** đóng nó cùng các agent khác, không hỏi lại.
- **Close N agents** (nút chính ở chân trang, `Close nothing` khi chưa chọn cái nào) đóng các hàng đặt Close, rồi đánh dấu giữ các hàng còn lại ở Keep: lần review sau chúng nằm trong **Kept earlier** và không bị đọc lại cho tới khi có lượt mới. Hàng đóng lỗi thì ở lại với dòng lỗi dưới nó và trang không thoát. Hội thoại đã đóng vẫn còn ở History. **Cancel**, `Esc` và rời trang không đánh dấu gì.
- **Mở một agent từ trang** (bấm tên hàng) hoặc từ sidebar thì Review giữ nguyên các lựa chọn của bạn, nút kiểu danh sách trên app bar có thêm một chấm, và nút ở chân panel Sidebar đổi thành **Back to review** để quay lại.

## Lưới terminal (2x2)

Có thể xem tới **bốn** ô cùng lúc, mỗi ô là một agent **hoặc một terminal / tool** (một shell, lazygit cạnh agent đang sửa code).

### Làm thế nào

1. Thêm ô: kéo hàng của một agent hoặc terminal đang chạy từ sidebar thả lên terminal; hoặc chuột phải hàng → **Open in split**; hoặc **Split ›** trong menu `⋯` của header (hay nút **Split**, nếu bạn bật nó) → chọn agent trong danh sách *Show beside this agent*; hoặc `Ctrl+P` → agent hay terminal → `→` → **Open in split**. Từ header của một terminal ở giữa, nút **Open beside `<agent>`** đặt agent đó cạnh terminal; từ thanh của [panel](#panel-terminal), nút **Open in split** cho terminal một ô cạnh agent.
2. Khi thả, vùng giữa ô thay thế (hoặc đổi chỗ) cái đang ở ô đó; một phần tư mép ngoài chèn vào trước/sau ô.
3. Mỗi ô có thanh tiêu đề: kéo thanh để đổi chỗ ô; `×` bỏ ô khỏi lưới (agent hay terminal vẫn chạy).
4. Bấm vào một ô để focus nó; header và rail chi tiết đi theo ô đang focus (ô terminal thì header là header gọn của terminal, có nút **Move to the panel**; ô terminal không được focus chỉ có thanh tiêu đề thường). **Close split** (trong menu Split) đưa lưới về một ô; `f` (toàn màn hình) chỉ tạm hiện mỗi ô đang focus.

Cách các ô xếp: 1 ô chiếm cả vùng, 2 ô cạnh nhau, 3 ô là hai ô trên và một ô trải ngang bên dưới, 4 ô là lưới 2x2. Lưới được lưu lại và còn nguyên sau khi mở lại app. Canvas, review, phần bên trong subagent, Conversation History, và transcript của phiên đã kết thúc hoặc của worker đã xong mỗi thứ hiện thay cho lưới; lưới trở lại như cũ khi bạn rời đi. Terminal chọn từ cây thì không thay cả lưới mà vào một ô, theo quy tắc dưới đây.

Khi chuyển giữa các agent và terminal bằng phím (thanh `Ctrl+Tab`, `j`/`k`…) hay chọn trong cây: nếu cái đó đã có ô thì ô đó được focus; nếu chưa thì nó hiện một mình còn split giữ nguyên. Vậy từ một split [A, B] đang ở A, chọn terminal T thì T hiện một mình; bấm nhanh `Ctrl+Tab` về A thì [A, B] trở lại (hoặc bấm hàng split trong sidebar). Mở split mới (kéo thả, **Open in split**) từ một tab đang hiện một mình thì split mới thay split cũ của project.

![Lưới 2x2 với bốn agent của một project, ô đang focus có viền accent, mỗi ô có thanh tiêu đề kèm nút Chat | Terminal và nút ×; sidebar gộp bốn ô thành một hàng split](images/agent-grid.png)

## Panel terminal

Panel là chỗ bạn **chuyển** một terminal tới, không phải nơi chọn nó dẫn tới: một shell nhỏ (dev server, `git status`) nằm ngay dưới agent mà không chiếm trung tâm. Có hai đường vào: nút **Move to the panel** ở header của terminal đang ở giữa (hoặc trong menu chuột phải của hàng terminal), và một tool có **Shows: In the panel** (hoặc `Shift+Enter` trong [Open a tool](#open-a-tool-chọn-nhanh)). Panel cần có một agent ở trên nó; hàng terminal trong cây ghi `panel`. Chọn terminal đang ở panel thì nó rời panel và vào trung tâm.

- Kéo mép trên của panel để đổi chiều cao (từ 120 px tới 60% cột; bấm đúp mép để về 260 px). Nút phóng to (hoặc bấm đúp thanh tiêu đề) cho nó cả vùng, bấm lại để thu về. `×` ẩn panel mà shell vẫn chạy; terminal vẫn nằm trong cây. Nút **Open in split** trên thanh panel cho terminal một ô cạnh agent.
- **Gấp thành một dải.** Nút mũi tên xuống trên thanh panel, hoặc `` Ctrl+` `` (`` Cmd+` `` trên macOS), gấp panel thành một dải cao 32 px dưới agent: tên terminal, chấm xanh khi nó đang chạy một lệnh, và **dòng output mới nhất** của nó (với một TUI thì thường là thanh phím của nó, với shell là prompt). Bấm dải, nút mũi tên lên, hoặc `` Ctrl+` `` lần nữa để mở panel lại. Dòng output chỉ hiện sau khi terminal đã được dựng, tức ngay sau nửa giây đầu. Panel đang gấp không bao giờ phóng to. `` Ctrl+` `` chỉ có tác dụng khi có terminal trong panel; không thì phím đó là của terminal.

## Tools

Một **tool** là một chương trình TUI như lazygit, yazi hay btop. arcterm không dựng lại những việc đó bằng React: nó cho bạn một thư viện để cài, rồi mở tool đúng thư mục trong một terminal thường. Hàng của nó nằm trong cây của project, mang tên và biểu tượng của tool; thoát tool thì terminal quay về prompt của shell ở cùng thư mục, và hàng đổi tên thành lệnh gần nhất như mọi terminal.

Mỗi tool có hai thiết lập:

| Thiết lập | Lựa chọn |
|---|---|
| **Opens in** | **The agent's folder** (mặc định: worktree của agent đang focus nếu có, không thì gốc project), **Project root**, **Home**. Không có agent nào đang focus thì tool mở ở gốc project (hoặc Home) |
| **Shows** | **In the centre** (mặc định) hoặc **In the panel** ([panel dưới agent](#panel-terminal)) |

### Thư viện: Setup → Tools

Tab thứ ba của [Setup](setup.md), sau Instructions và Skills (`Ctrl+G` rồi `.`). Mỗi lần mở tab, arcterm đọc lại xem tool nào đã có trên máy.

- **Cột trái**: ô **Find a tool**; danh sách theo nhóm **Git**, **Files**, **System**, **Containers**, **Docs and data**, **Yours**, mỗi hàng ghi trạng thái (`installed`, `not installed`, `installing`, `install failed`; tool của bạn thì `on PATH` hoặc `not on PATH`); nút **Add your own tool**. Có mười tool dựng sẵn: lazygit, gitui, yazi, broot, btop, lazydocker, k9s, glow, visidata và translate-shell.
- **Cột phải**, cho tool đang chọn: mô tả, nút **Open `<tool>`** (mở ở thư mục của agent đang focus; không có khi tool chưa có trên PATH), các dòng **Opens in**, **Shows**, **In Open a tool** (bật thì tool được xếp lên đầu danh sách của [Open a tool](#open-a-tool-chọn-nhanh); mặc định lazygit, yazi và btop; chỉ lưu trên máy này) và **Command** (kèm `found at <đường dẫn>` hoặc `not found on PATH`); mục **Install**; mục **Open now** liệt kê các terminal đang chạy tool này (project và nút **Show**). Đổi **Opens in** hay **Shows** của một tool dựng sẵn thì ghi đè nó, và dòng *Changed from the built-in* có nút **Reset to default**.

**Cài đặt.** Nút **Install** chạy lệnh của hệ điều hành (winget trên Windows, brew trên macOS) trong một terminal riêng tên `Install <tool>`, ở project bạn đang đứng (hoặc Home). Hàng của nó ghi `installing`; arcterm không cài ngầm và không có trình quản lý gói của riêng mình, nên bạn đọc được output. Cài xong (exit 0) terminal tự đóng và trạng thái được đọc lại; nếu lỗi, terminal ở lại cùng output, hàng ghi `install failed`, và thư viện có **Open output** và **Try again**. Tool đã cài có nút **Update**. Tool không có lệnh cài cho hệ điều hành này (visidata trên Windows) chỉ ghi vậy.

> arcterm đọc `PATH` một lần, lúc khởi động. Tool vừa cài xong có thể vẫn ghi `not found on PATH` cho tới khi bạn khởi động lại arcterm; thư viện nhắc điều đó ngay trên tool.

**Tool của riêng bạn.** **Add your own tool** mở một biểu mẫu: tên, lệnh, **Opens in**, **Shows** và lệnh cài (không bắt buộc). Tool được lưu vào `tools.json` trong thư mục `config`, cạnh `settings.json` (đổi tay file cũng được, arcterm đọc lại khi file đổi), và nằm ở nhóm **Yours**. Một tool của bạn không có trên `PATH` thì ghi `not on PATH` kèm nút **Edit** ở thư viện và ở Open a tool, và không bao giờ mở ra một terminal lỗi. Biểu mẫu chỉ kiểm tra `PATH` khi bạn lưu; sau đó dòng **Command** của tool ghi `found at …`.

**Ứng dụng (tool có trang).** Tool khai một trang (một URL localhost, hoặc cổng `auto`) là một **ứng dụng**: arcterm giữ server của nó, và nó chỉ chạy khi bạn dùng nó trong arcterm. Mở nó (**Open** trên trang của tool, hay bấm nó trên nav rail) thì nó khởi động; rời khỏi nó thì một phút sau nó ngủ, trừ khi nó còn đang làm việc (một câu trả lời của chat, một script nó đã khởi động), khi đó arcterm chờ thêm một phút rồi hỏi lại. Setup → Tools là nơi quản lý ứng dụng, dù nó đang chạy hay ngủ. Trang của tool có thêm:
- **Status**: cổng và tuổi khi nó chạy, `sleeping · starts when opened` khi nó ngủ, hoặc lý do khi nó crash hay cổng bị chiếm; **Stop** (dừng ngay, kể cả khi đang làm việc) và **Restart** khi nó chạy. Stop không được nhớ: lần mở sau nó vẫn khởi động.
- **Keep running**: cho ứng dụng có việc riêng theo giờ. Nó khởi động cùng arcterm và không bao giờ ngủ.
- **On the rail**: ghim ứng dụng lên [nav rail](cockpit.md#ứng-dụng-ghim-trên-rail) (tối đa ba, dưới Diff), dù nó đang ngủ.

Cây Agent chỉ liệt kê một ứng dụng khi nó đang chạy hoặc gặp sự cố (và khi hàng của nó đang được chọn), nên ứng dụng đang ngủ không giữ một hàng, và thư mục project chỉ chứa nó thì không hiện. Popover **Servers** (command palette → **Servers**) cho biết server của ứng dụng là `app · <tên>`.

### Open a tool (chọn nhanh)

Hộp thoại kiểu palette để mở tool ngay, trong thư mục của agent đang focus. Mở bằng:

- `Ctrl+Shift+O` (`Cmd+Shift+O` trên macOS), từ bất kỳ đâu, kể cả khi đang gõ trong terminal.
- **Open a tool…** trong menu `…` trên header của agent (chỉ agent đang có terminal).
- `Ctrl+P` → **Open a tool…**.

Dòng đầu hộp thoại nói tool sẽ mở ở đâu (`Opens in fix-login's worktree`, `Opens in arcterm`, `Opens in Home`). Bên dưới là các nhóm **Installed** (tool ghim ở trên), **Not installed** (chỉ hai tool để gợi ý; khi bạn gõ lọc thì hiện mọi tool khớp) và **Yours**.

| Phím | Tác dụng |
|---|---|
| Gõ chữ | Lọc theo tên |
| `↑` / `↓` | Di chuyển |
| `Enter` | Mở trong trung tâm |
| `Shift+Enter` | Mở trong panel |
| `Ctrl+Enter` (`⌘+Enter` trên Mac) | Mở thành một ô split ngay dưới agent đang xem; split đã đủ 4 ô thì tool mở ở trung tâm |
| `Ctrl+I` | Cài tool chưa cài (tool dựng sẵn) |
| `Esc` | Đóng |

Tool chưa cài, đang cài hay lỗi trả lời bằng một dòng ngay trong hộp thoại (`lazygit is not installed. Press Ctrl I to install it.`) thay vì không làm gì. **Edit tools in settings** (và nút **Edit** trên hàng của tool bạn thêm) mở Setup → Tools tại tool đó. Tool của bạn chưa có trên `PATH` chỉ có **Edit**; cài nó từ Setup → Tools, nếu bạn đã khai lệnh cài.

### Hàng Tool trong hộp thoại New

Khi không có agent nào đang focus (Open a tool luôn đi theo agent đang focus), hộp thoại `Ctrl+N` cũng mở được tool trong một project. Hàng dưới thẻ có thêm tuyến **Tool** (sau **Quick run** và **Orchestrate**, trước **Council**), nên các chip agent giữ nguyên phím `Alt+số` của chúng.

- Chọn **Tool** thì thẻ chứa danh sách **Tool** ở bên trái: các chữ `a`–`z` chọn trong đó, `→` từ danh sách Project (hoặc `Tab`) sang đó và `←` quay lại. Tool đã cài trước (ghim lên đầu), rồi tool của bạn, rồi một hai tool chưa cài, và **All tools in Setup** ở cuối. Bên phải là tên tool, nó làm gì, nó chạy ở đâu (gốc project; worktree của một agent thì dùng **Open a tool…** trong menu `…` của agent đó) và lệnh nó gõ. Danh sách đang đọc hay đọc lỗi thì chính danh sách ghi *Reading the tool list…* hay lỗi, và nút chính mờ.
- Thẻ không có Task, Flag hay công tắc worktree. Một tool chạy trong thư mục riêng của nó (một app đã ghim) làm mờ danh sách **Project** với dòng *Not used: <tool> runs in its own folder.* **Project** và **No folder** dùng như với Terminal.
- Tiêu đề hộp thoại đổi theo tuyến đã chọn (**Open a tool**) và nút chính ghi tên tool (**Open lazygit**); tool chưa có trên `PATH` thì nút chính mờ và dòng mờ cạnh nút nói lý do.
- Tool mở ra chiếm trung tâm và nằm trong thư mục của project ở cây, như khi mở từ chỗ khác. Nút **+ New** ở app bar giữ nguyên; tooltip của nó là *New agent, terminal, run or tool*.

## Overview của project

Bấm tên một thư mục project trong cây (hoặc chuột phải → **Open overview**) để mở trang tổng quan của project ở giữa:

- **Needs you**: những gì trong project đang chờ bạn; từ ba mục cùng loại trở lên thì gấp thành một hàng.
- **Running now**: các run của project, worker được đếm như trong cây.
- **Research**: chỉ có khi project có `.arc/research.yaml`. Số thí nghiệm, số câu nói quá ở lần kiểm bài báo gần nhất,
  kết quả đã cũ hay chưa, và **Open the ledger**. Xem [Research](research.md).
- **Branches**: các commit mới nhất của mọi branch vẽ trên đồ thị commit, thay đổi chưa commit nằm trên cùng.
- **Activity**: lịch hoạt động cả năm theo màu của theme (`Tab` vào lưới, `←` / `→` đổi tuần, `↑` / `↓` đổi ngày).
- **History**: các phiên, council và run, có tìm kiếm (`/`) và tải thêm khi cuộn. Mỗi phiên ghi model của nó và liệt kê các
  run và council nó đã mở ngay bên dưới. Chuột phải một phiên: mở transcript, resume, copy tiêu đề hay đường dẫn
  transcript, xóa; một run hay council: mở hoặc copy tiêu đề. Bấm một council để mở ngay tại chỗ (câu hỏi, câu trả lời,
  các hướng đầu), **Open council** để tới council đó.

## Rail chi tiết bên phải

Rail có các tab theo thứ tự: **Overview**, **Files** (file đang mở cạnh cây thư mục làm việc của agent; có khi agent có thư mục hoặc đang mở một file; kéo file hay thư mục từ Explorer/Finder thả vào cây để copy vào thư mục dưới con trỏ), **Changes** (số file đã đổi nằm cạnh biểu tượng; mọi file đã đổi với công tắc Session / Branch, các commit trên đồ thị, commit file đã tick ngay tại đó), **Transcript** (cả cuộc trò chuyện vẽ lại cạnh terminal, tải thêm khi cuộn lên; nút **Compactions** đi ngược qua từng lần compact; agent đang ngủ thì không có tab này vì hội thoại đã nằm chỗ terminal), **Council** (chỉ khi agent đã mở một council: cuộc trò chuyện của council đó), **Brainstorm** và **Initiative** (chỉ khi agent có brainstorm gắn vào / đã gắn initiative; xem [Initiative và brainstorm của agent](#initiative-và-brainstorm-của-agent)) và **Summary** (bản tóm tắt lần compact gần nhất giữ lại, mở từ dòng Compacted của Overview, đóng bằng nút ×) và cuối cùng là **Page** (biểu tượng quả địa cầu; chỉ khi agent đang mở một trang localhost; xem [Tab Page](#tab-page)). Thanh tab có thêm sáu biểu tượng đếm — **Subagents**, **Files changed**, **Artifacts**, **Uploads**, **Servers**, **Background tasks** — luôn theo đúng thứ tự đó để rail không đổi hình dạng giữa các agent; bấm một biểu tượng có số thì mở và cuộn tới mục đó. Phần thân chỉ liệt kê mục nào đang có nội dung.

Nhấn `d` (hoặc bấm mũi tên ở rail) để thu rail thành một dải 44 px hiện huy hiệu số câu hỏi đang chờ và thanh context. **Settings → General → Show details rail by default** đặt trạng thái ban đầu. Khi cửa sổ hẹp tới mức Chat còn dưới khoảng 700 px, rail tự thu lại; mở nó ở cỡ đó thì nó giữ nguyên, còn cửa sổ rộng có lựa chọn riêng. Terminal thường không có rail.

### Các mục của tab Overview

| Mục | Nội dung |
|---|---|
| **Status** | Khối đầu rail: vòng context (% và số token đang nằm trong context; chỉ có khi agent đang chạy, nên agent đang ngủ hoặc vừa khởi động lại arcterm thì hàng này ẩn cho tới lượt kế tiếp); tổng token, thanh chia theo loại token và chi phí ước tính của phiên trên cùng một hàng; dòng `project · nhánh · model`; worktree nếu có; các công cụ agent dùng nhiều (`Bash ×12`…); rồi dòng trạng thái (`idle 3m · cache 4m left`: cache là thời gian prompt cache của Claude còn lại; khi nó là `expired`, lượt kế tiếp phải ghi lại cả context) với một nút: **Resume** (gõ `continue` cho agent đang rảnh) hoặc **Stop** (ngắt lượt đang chạy). Bấm vào dòng context hoặc thanh token (có dấu ⌄ ở cuối thanh) để mở phần breakdown: nhận xét về nơi token đi vào, phần chia theo loại (token và ≈ chi phí) và, nếu phiên dùng nhiều model, phần chia theo model. Khi context đã lớn, một agent Claude đang rảnh còn có **Compact** (tóm tắt rồi tiếp tục) và **Clear** (hội thoại mới; `/resume` đưa cái cũ về) |
| **Needs you** | Chỉ trên rail của lead: các câu hỏi của run đang chờ bạn |
| **Subagents** | Từng subagent với model và trạng thái; bấm để xem bên trong |
| **Files changed** | File đã đổi trong phiên (`M`/`A`/… cùng `+N −M`). Bấm một file để mở ở tab Files dưới dạng diff so với lúc phiên bắt đầu; **View diff** mở cả surface [Diff](diff.md). Khi agent ở một branch tách từ branch mặc định, công tắc **Session / Branch vs main** chuyển sang mọi thay đổi của cả branch so với chỗ nó tách khỏi `main` (đã commit hay chưa); lúc đó **View diff** mở Diff ở chế độ so sánh `main`…branch. Với agent Claude, danh sách chỉ có file nó sửa bằng Edit hay Write; file đổi qua lệnh Bash hoặc PowerShell không nằm trong đó, nên có thêm dòng `N shell calls may have changed files…`. Agent chỉ sửa bằng lệnh thì mục này không ghi số, và **N files changed since session start** mở Diff với mọi file đã đổi từ đầu phiên, ai đổi cũng tính |
| **Artifacts** | Các board canvas của agent; bấm một dòng để mở canvas ở board đó |
| **Uploads** | Ảnh dán và file thả hoặc đính kèm cho agent. **Attach** chọn file và đưa đường dẫn vào prompt (khi chưa có file nào, biểu tượng kẹp giấy trên rail chỉ hiện ở Terminal; ở Chat thì dùng nút **+** của ô chat). Ảnh dán hiện là `Image #N` như số Claude Code ghi trong prompt; bấm để phóng to |
| **Servers** | Các tiến trình đang lắng nghe trong project của agent: cổng (bấm để mở trang ở [tab Page](#tab-page) cạnh Chat; `Ctrl`+bấm, trên Mac là `Cmd`+bấm, để mở trình duyệt), lệnh, tuổi, PID, ai khởi động (server chạy trong một terminal của arcterm hiện `terminal · <tên>`). Rê chuột để hiện **Log**, **Copy**, **Stop** (hỏi hai lần); Log của server chạy trong terminal mở terminal đó với ô tìm kiếm. Tương tự popover **Servers** của command palette nhưng chỉ cho project này ([Cockpit](cockpit.md#popover-servers)) |
| **Background tasks** | Lệnh chạy nền của agent kèm trạng thái (`running`, `completed`, `failed`, `stopped`). Bấm một dòng để mở output ở tab Files, theo dõi trực tiếp |
| **Run** / **Task** | Chỉ khi agent thuộc một run: tình hình run (lead) hoặc task của worker; xem [Orchestrator](orchestrator.md) |

![Rail chi tiết bên phải của một agent Claude: khối Status (vòng context, chi phí), thanh đếm Subagents/Artifacts/…, mục Files changed có vài file, mục Servers](images/agent-rail.png)

### Tab Files

Tab Files đặt file đang mở bên trái và cây thư mục của agent bên phải (cây rộng 250 px). Chưa mở file nào thì cạnh cây là dòng **Open files appear here**. Một agent không có cây (bên trong một subagent) thì chỉ hiện file. Trên panel của một board, chưa mở file nào thì chỉ có cây, rộng như Overview.

**Cây thư mục.** Cây file của thư mục làm việc (worktree) của agent, lấy từ git: file đã track và chưa track, file bị `.gitignore` hiện mờ (một thư mục bị ignore cả, như `node_modules/`, chỉ liệt kê khi mở ra). Thư mục không phải git repo thì cây chỉ báo vậy; repo quá lớn thì báo **Showing the first N files**. Danh sách tải lại khi bạn mở tab, khi agent đổi trạng thái (vd. hết một lượt), và khi bấm **Refresh** ở đầu cây; lỗi thì hiện nội dung lỗi cùng nút **Retry**.

- **Mở file:** bấm một file trong cây thì nó mở ở *tab xem trước* (tên in nghiêng), và bấm file khác thì file đó thay vào chính tab ấy. Bấm đúp file trong cây, hoặc bấm đúp tab xem trước, để giữ nó thành tab thường. `Enter` trên một dòng file cũng mở nó ở tab xem trước. Cây đi theo tab: đổi tab thì dòng của file đó được chọn và cây mở tới nó.
- **Chọn:** bấm thư mục thì mở/đóng nó; `Ctrl`+bấm để thêm/bớt, `Shift`+bấm để chọn cả đoạn (chỉ chọn, không mở file). `↑`/`↓` di chuyển, `←`/`→` đóng/mở thư mục, `Enter` mở thư mục hoặc mở file. `Esc` trên cây không đóng file đang mở.
- **Kéo vào terminal:** kéo file hoặc thư mục (kéo một dòng đang chọn thì kéo cả vùng chọn) thả lên terminal; đường dẫn được gõ vào prompt, chưa nhấn Enter. Trên terminal của agent nó thành `@src/util.ts`, thư mục là `@src/app/`, đường dẫn có khoảng trắng là `@"docs/my notes.md"`, tính tương đối theo thư mục của agent nhận. Trên terminal thường thì không có `@`.
- **Ghim:** file đã ghim ở Code cho đúng thư mục này hiện trong mục **Pinned** trên cây (agent trong worktree thấy pin của worktree đó, như khi mở worktree ở Code). Bấm một file ghim thì nó mở thành tab thường và cây mở tới chỗ của nó; kéo vào terminal được như một dòng của cây; `×` hoặc chuột phải → **Unpin** để bỏ ghim. Chuột phải một file trong cây → **Pin**/**Unpin**, hoặc bấm **Pin** ở đầu file đang mở. Hai bên dùng chung một danh sách, nên ghim ở đâu thì bên kia cũng thấy ngay.
- **Search / Collapse all folders:** hai nút ở đầu cây, cạnh **Refresh**. **Search** mở ô tìm trong các file ở Code; **Collapse all folders** gập mọi thư mục.

Cây mở tới đâu và vùng chọn được giữ riêng cho từng agent khi bạn đổi agent hay đổi surface.

**File đang mở.** Một file mở ở tab Files khi bạn bấm nó trong cây, bấm một file trong **Files changed**, một output trong **Background tasks**/**Servers**, hoặc một đường dẫn trong terminal hay Chat; file tự cập nhật khi thay đổi trên đĩa. Các file đang mở là một hàng tab phía trên file, tối đa 5 (tab xem trước tính là một; mở file thứ sáu thì tab mở lâu nhất đóng lại), và biểu tượng Files trên thanh tab của rail hiện số file đang mở. Mở lại một file đã có tab thì tab đó hiện lên; mở từ Chat hay **Files changed** một file đang ở tab xem trước thì tab đó thành tab thường. Bấm một link tới file markdown khác ngay trong file đang xem thì đi tiếp trong chính tab đó (tab xem trước thành tab thường), và nút Back/Forward của tab đưa bạn quay lại. Nút **×** (hoặc bấm chuột giữa) đóng một tab; đóng tab đang xem thì tab bên phải (không có thì bên trái) hiện lên; đóng tab cuối thì rail vẫn ở Files, cạnh cây. Mỗi file có công cụ tùy loại:

- File HTML: **Preview** (chính trang đó, kèm ảnh và CSS cạnh nó) / **Source**.
- `.arc/research.yaml`: **Ledger** (sổ thí nghiệm, xem [Research](research.md)) / **Source**.
- Deck Marp (file markdown có `marp: true` trong front matter): **Preview** hiện các slide xếp dọc / **Source**. Preview này không có comment và **Find**.
- File PowerPoint (`.pptx`, `.ppsx`, tới 100 MB): các slide xếp dọc, chỉ để xem, nên không có **Preview** / **Source** / **Diff**. Phía trên có số slide đang xem, nút thu phóng (hoặc `Ctrl` + lăn chuột, trên Mac là `Cmd`; bấm vào số phần trăm để về vừa khung) và **Open** để mở bằng ứng dụng mặc định của máy. Link và chọn chữ dùng được. Slide nào có phần arcterm không vẽ được thì dưới slide đó có một dòng báo. Mở lại file thì về đúng slide và mức thu phóng bạn đã để.
- File Word (`.docx`, tới 100 MB): các trang xếp dọc, chỉ để xem, nên không có **Preview** / **Source** / **Diff**. Trang hiện đúng cỡ, hoặc thu lại cho vừa khung hẹp. Nút thu phóng và **Open** giống file PowerPoint; link web mở trong trình duyệt, link trong tài liệu (như mục lục) nhảy tới chỗ của nó, và chọn chữ được. Chỗ ngắt trang có thể lệch Word vài dòng, nên số trang ở đầu và chân trang được để trống. Biểu đồ, SmartArt và đối tượng nhúng không vẽ được: khi tài liệu có chúng, thanh phía trên có một dòng báo. File `.doc` đời cũ vẫn mở bằng ứng dụng của máy.
- File markdown: **Preview** / **Source**. Bôi chọn chữ rồi nhấn `c` (hoặc bấm `+` cạnh một khối) để viết comment; khay comment gửi tất cả cho agent trong một tin nhắn (`Ctrl+Enter`) hoặc sao chép.
- File mở từ **Files changed**: thêm **Diff**, và nút **Open in Diff**.
- **Live** (output của task nền: bám theo đuôi khi nó dài ra), và các nút icon: **Outline** (mục lục của file markdown), **Wrap** (bật/tắt xuống dòng), **Pin** (ghim file vào mục **Pinned** của cây và của Code; chỉ có khi file nằm trong thư mục của agent; ghim rồi thì icon tô đặc màu accent), **Open in Code**.

Header của file trải hết chiều ngang rail và kết thúc bằng nút **Hide file tree**, ẩn hoặc hiện cây (`Ctrl`+`Shift`+`Y`, trên Mac cũng là `Ctrl`). Đó là một lựa chọn chung cho mọi agent và board, được nhớ qua các lần khởi động. Khi rail hẹp tới mức file còn dưới 360 px thì cây tự ẩn và nút bị tắt.

Tab Files có độ rộng riêng (mặc định 780 px); kéo mép của rail (**Resize panel**) để đổi, độ rộng đó được nhớ riêng, không ảnh hưởng các tab khác. `Esc` đóng file đang xem (hoặc hủy comment đang viết). Phím `←`/`→`/`Home`/`End` chuyển giữa các file khi hàng tab file đang focus.

### Tab Page

Trang của một dev server đang chạy, mở ngay cạnh Chat, để bạn xem nó trong lúc agent sửa. Mỗi agent có một trang riêng; đổi agent thì trang đổi theo.

**Mở trang.**

- Bấm một cổng trong mục **Servers** trên rail, hoặc bấm một link `http://localhost:<cổng>` hay `http://127.0.0.1:<cổng>` trong **Chat** của agent (đường dẫn trong link được giữ nguyên). Rail tự mở nếu đang gập, và tab **Page** lên trước. Bấm cổng hay link khác thì trang đó thay trang cũ.
- `Ctrl`+bấm (trên Mac là `Cmd`+bấm) vào cổng hoặc link thì mở trình duyệt, không mở tab. Rê chuột lên cổng hay link thấy cả hai cách.
- Các nơi khác vẫn mở trình duyệt như cũ: link trong terminal, cổng trong [popover Servers ở footer](cockpit.md#popover-servers), và link trong markdown không phải Chat của agent.

**Đầu tab** có ô địa chỉ, **Back**, **Forward**, **Reload** và **Open in browser**. `Ctrl+R` khi con trỏ đang ở trong trang chỉ tải lại trang.

- Sửa địa chỉ rồi nhấn `Enter` để tới đó; `Esc` trả địa chỉ thật về. Gõ `/docs` thì giữ nguyên cổng, gõ `localhost:4321/docs` không cần `http://`.
- Chỉ trang http trên `localhost` hoặc `127.0.0.1` hiện được trong tab. Địa chỉ khác bạn gõ, hay link ra ngoài bạn bấm trong trang, mở ở trình duyệt và trang trong tab đứng yên. Trang tự chuyển ra ngoài (redirect hoặc script) thì bị chặn; **Reload** đưa bạn về địa chỉ localhost cuối cùng.
- Trên Windows ô địa chỉ đi theo trang khi bạn bấm link trong đó. Trên Mac nó hiện địa chỉ bạn mở lần cuối, và **Reload** tải lại địa chỉ đó.

**Chấm trước địa chỉ** xanh khi server trả lời, xám khi không (rê chuột lên để đọc bằng chữ). Server dừng thì trang vẫn ở đó; server chạy lại thì trang tự tải lại đúng địa chỉ. Nếu mở một trang mà chưa có gì trả lời, tab hiện một thẻ với **Try again** và **Open in browser**, và trang tự mở khi cổng trả lời. Trang từ chối bị nhúng khung (`X-Frame-Options`, `frame-ancestors`) sẽ hiện trắng và arcterm không biết được; dùng **Open in browser**.

**Trang được giữ bao lâu.** Trang khuất khỏi màn hình được giữ một phút rồi bị bỏ; khi bạn quay lại nó tải lại (trên Windows ở địa chỉ đang xem, trên Mac ở địa chỉ mở lần cuối). Đóng tab bằng nút × hoặc chuột giữa, hay đóng agent, thì trang bị bỏ ngay. Khởi động lại arcterm thì các trang đều đóng. Tab có độ rộng riêng, như tab App.

## Initiative và brainstorm của agent

Một phiên làm việc trên một initiative (xem [Jarvis → Initiatives](jarvis.md#initiatives)), hoặc có một brainstorm gắn vào, thì rail có thêm tab cho nó, nên bạn xem và quyết định mọi thứ ngay tại agent, không phải sang Jarvis. Hai tab **Brainstorm** và **Initiative** chỉ có khi agent có thứ đó; chúng không là tab rail mở sẵn (ngoại lệ duy nhất: câu hỏi thiết kế đầu tiên của một brainstorm tự mở rail ở **Brainstorm**, một lần cho mỗi brainstorm), và khi thứ đó không còn (brainstorm gỡ ra, initiative bỏ gắn) thì rail về **Overview**. Chat bắt đầu ngay dưới header của agent: không có dải nào chen giữa header và cuộc trò chuyện.

### Tab Initiative

Có khi agent đã gắn initiative. Mở nó bằng dòng initiative (tên và `done/total`) trong menu `⋯` của header (ở Chat lẫn Terminal; bấm thì ô của agent nhận focus và rail hiện ra nếu đang ẩn), bằng phím `i`, hoặc bằng chip **N to review**. Mở theo những cách đó thì tab nhận focus luôn, nên phím của nó dùng được ngay. `i` khi tab đang hiện đưa rail về tab trước đó.

- **Đầu tab**: tên initiative và **Open in Jarvis ↗** (mở initiative trong tấm chi tiết của Jarvis); `↳ <initiative cha>` nếu là initiative con, project và trạng thái (`agent open`, `at work`, `blocked`, `paused`, `done`); thanh chunk với `done/total`; rồi chunk agent này đang làm, kèm **Mark done** (`m`).
- Agent chưa giữ chunk nào thì dòng cuối đọc `No chunk for this agent`, kèm **Pick a chunk…**: con trỏ tới chunk đầu tiên có **Work on this** (mở cả danh sách nếu chunk đó nằm ngoài các hàng đang hiện). Chunk của agent là chunk chưa xong mà agent này giữ, và không gì khác: chunk `active` của initiative không thay thế cho nó.
- Thân tab có ba mục, mỗi mục gập / mở khi bấm vào tiêu đề của nó:
  - **Chunks**: chunk agent vừa làm xong, chunk của chính agent này (nhãn `this agent`), hai chunk kế tiếp (`next`), và chunk agent khác đang giữ (nhãn ghi tên agent đó, hoặc `an agent` / `a run`). **All chunks (N)** mở cả kế hoạch theo thứ tự. Bấm một chunk (hoặc `↑` / `↓` rồi `Enter`) mở menu nhỏ: đổi trạng thái sang `pending`, `active`, `blocked`, `deferred` hay `skipped`, hoặc **Rename**.
  - **Plan to review**: chỉ khi còn chunk agent đề xuất, xem [bên dưới](#plan-to-review-trên-rail).
  - **Latest note on N**, kèm tuổi của ghi chú: ghi chú mới nhất của chunk đang làm (`No note on N yet` khi chưa có), và **Add note** (`n`; gõ ghi chú rồi `Enter`, `Esc` hủy).
- Đang tải thì tab đọc `Loading the initiative…`; đọc lỗi thì `This initiative could not be read.` kèm lý do và **Retry**.

**Đổi chunk của agent.** Mỗi chunk chưa xong mà chưa ai giữ có nút **Work on this** (hiện khi rê chuột, và trên con trỏ bàn phím; phím `w`). Nó khác **Work on** của Jarvis, nút mở một agent mới: nút này chuyển chính agent đang mở từ chunk hiện tại sang chunk được chọn: chunk được chọn thành `active`, chunk cũ về `pending` nếu nó đang `active` và không ai khác giữ. Chunk đã xong của agent vẫn giữ nguyên. Nếu việc gắn thất bại, chunk cũ được gắn lại và tab hiện lý do. Agent được báo ngay khi ô chat trống: Arc gửi `Go on with this chunk.` với dòng `initiative: switched you to chunk <n> <nhãn> (effort:<id>)` đi trước, và hội thoại vẽ tin đó thành một divider **Chunk <n> · <nhãn>** với dòng nhỏ `Moved to chunk <n> · sent by arcterm` thay cho bong bóng. Khi ô chat đang có bản nháp, hoặc agent đang ngủ, dòng `initiative: switched …` chờ đi trước tin nhắn thường kế tiếp của bạn (không hiện trong bong bóng; đổi nhiều lần trước khi gửi thì chỉ lần cuối được gửi), và một dòng có khung trên ô chat đọc `Switched to chunk <n> <nhãn>. The agent is told with your next message.`; ✕ bỏ dòng đó mà không hoàn tác việc đổi. Tin nhắn nào mang dòng chuyển chunk cũng có divider **Chunk <n> · <nhãn>** phía trên.

**Mark done** (`m`, hoặc chip `done:` trên ô chat) đánh dấu chunk xong, chunk kế tiếp thành `active`, và agent được gắn luôn vào chunk đó nếu chưa ai giữ nó, nên agent vẫn có chunk sau Mark done. Chip `go on with: <nhãn>` đổi sang chunk đó rồi gửi chữ của chip như thường.

Phím trong tab (khi focus ở trong nó, các phím đơn của Agent nhường cho nó): `m` **Mark done**, `n` **Add note**, `w` **Work on this** ở hàng con trỏ, `↑` / `↓` chuyển con trỏ qua các hàng, `Enter` mở menu trạng thái / **Rename** của hàng (trong menu `↑` / `↓` chọn, `Enter` áp dụng, `Esc` đóng), `i` về tab trước đó, `Esc` trả focus về ô chat.

### Plan to review trên rail

Khi agent đề xuất chunk cho initiative của nó (`wsh effort chunk add --proposed`, xem [Tích hợp agent](agent-integration.md#skills-đi-kèm)), tab **Initiative** có mục **Plan to review**, số chunk chờ ghi màu hổ phách và biểu tượng của tab mang một chấm hổ phách. Chunk đề xuất **chưa tính vào tiến độ** (`done/total`) cho tới khi bạn chấp nhận. Mục này ẩn khi bạn đang xem bên trong một subagent.

- Mỗi chunk chờ là một dòng: chấm hổ phách, nhãn (cắt bớt nếu dài), ✓ **Accept** (chunk thành `pending` và bắt đầu được tính) và ✕ **Drop** (xóa chunk), luôn hiện, không cần rê chuột.
- Mỗi lúc chỉ một hàng mở: hàng đầu tiên, cho tới khi bạn bấm vào nhãn của hàng khác (bấm lại vào hàng đang mở để gập nó). Hàng mở hiện đủ nhãn, stage và ghi chú mới nhất, chip priority (bấm để đổi mức), rồi **Rename** (sửa tại chỗ; `Enter` lưu, `Esc` hủy; nhãn trùng một chunk đã có bị từ chối và lý do hiện dưới các nút), **Accept** và **Drop**. Chấp nhận hay bỏ hàng đang mở thì hàng chờ kế tiếp mở ra.
- Hàng vừa quyết định thu về một dòng, đọc `accepted · now pending` hoặc `dropped`, kèm **Undo**, cho tới khi rail đọc lại initiative (khi agent đổi trạng thái, hoặc khi rail mở lại). **Undo** đưa chunk về `proposed`; một chunk đã bị xóa quay lại đúng chỗ cũ, cùng stage.
- Dưới các hàng: **Accept all and continue** chấp nhận hết rồi gõ `Plan accepted, start with <chunk đầu>` vào terminal của agent (rê chuột lên nút để xem đủ câu sẽ gửi); **Accept all** chấp nhận mà không gửi gì; **Drop all**, chữ nhỏ ở bên phải dòng chú thích dưới các nút, xóa hết các chunk đang chờ. Khi chỉ còn một chunk chờ, hai nút đầu đọc **Accept and continue** và **Accept**, và không có **Drop all** (nút ✕ của hàng làm việc đó). Hết chunk chờ thì mục rời tab.

Cùng những chunk đó hiện ở Jarvis: hàng của initiative ghi `N proposed`, mở ra có nhóm **Proposed** với cùng ba nút ([Jarvis → Initiatives](jarvis.md#initiatives)), và **Waiting on you** có một mục `plan` cho mỗi initiative còn chunk chờ. Trên Brief, mục đó mở agent đã đề xuất khi agent còn mở, không thì mở initiative.

Chip **N to review** trên header (màu hổ phách) báo có chunk chờ ngay cả khi rail đang ở tab khác hoặc gập lại; bấm nó mở tab **Initiative** với **Plan to review** mở sẵn và cuộn tới.

Ở chế độ Chat, cùng những chunk đó hiện thành card **Plan to review · N proposed** ở cuối hội thoại, ngay dưới reply đã đề xuất chúng, kèm chấm hổ phách **Waiting on you**. Card ghi tên initiative ở dòng đầu, và mỗi hàng hiện đủ nhãn cùng ba nút ✓ **Accept**, ✎ **Rename**, ✕ **Drop** (cột Chat đủ rộng nên không gập hàng như rail); các nút dưới hàng giống trên rail. Quyết định ở card hiện ngay trên rail, chip header và Jarvis, và ngược lại. Quyết định xong hết thì card đọc `all decided` và giữ **Undo** cho tới khi agent đổi trạng thái; lúc đó initiative được đọc lại và card rời khỏi Chat.

### Tab Brainstorm

Có khi agent có một brainstorm gắn vào (`brainstorm.json`), suốt lúc brainstorm còn gắn (đang hỏi, đã xong, builder check, run đã chạy), có câu hỏi đang mở hay không. Tab **rộng** (600 px, hoặc rộng nhất mà cột Chat còn đủ chỗ), có tay kéo riêng ở mép trái, và nhớ độ rộng riêng, tách với các tab khác. Thân tab đổi theo giai đoạn của brainstorm:

- **Agent đang hỏi các câu hỏi thiết kế** (một câu hỏi, judge đang cân các cách, hoặc agent đang viết): tab là nơi bạn trả lời, còn giữa vẫn là Chat hay terminal, không có pane Brainstorm chen vào. Câu hỏi nằm trên cùng, kèm ưu/nhược và lựa chọn của judge; lúc judge cân thì tab hiện các cách đang được cân cùng dòng trạng thái của judge, lúc agent viết thì hiện ghi chú đang làm. Dưới câu hỏi, ghim ở đáy tab và tự cuộn (cao tối đa 45% tab), có hai phần gập: **Decided so far** (mở sẵn) và **Boards** (gập sẵn; liệt kê board của phần đang hỏi, phần đó không có thì liệt kê mọi board). Trạng thái gập nhớ theo từng agent, qua cả lúc đổi tab. Câu hỏi đầu tiên của một brainstorm tự mở rail ở tab này, một lần cho mỗi brainstorm (agent chưa được focus thì rail mở khi bạn focus nó); sau đó tab bạn chọn và việc bạn đóng rail được giữ nguyên.
- **Mở bản thiết kế từ tab.** Link của một phần, link ghi chú mới và **Open the design** mở bản thiết kế ở giữa, phủ lên Chat, với hàng của phần đó mở sẵn; rail vẫn ở bên phải và vẫn giữ câu hỏi. Lúc đó nút quay lại của pane đọc **Close the design**, và `Esc` làm cùng việc: Chat hay terminal trở lại, câu hỏi còn nguyên trong tab. Cột Boards và Decided của riêng bản thiết kế nằm cạnh nó, và một board mở từ tab hiện lớn trong hộp thoại phủ lên bản thiết kế.
- **Bản thiết kế đã xong** (hết câu hỏi) mà giữa chưa mở nó: nút **Review the design** (mở view **Brainstorm** ở giữa) nằm trên dòng thời gian.
- **Các lúc còn lại** (đang đọc file, builder check, run, agent đã thoát, lỗi, file bị gỡ): tab là dòng thời gian dưới đây. Builder check và review của nó vẫn mở ở giữa như trước.
- **Phím trong tab.** `Ctrl`+`Shift`+`B`, `b` (ở chỗ một chữ cái trần là phím tắt, nên không phải trong Chat) và chip của agent trong cây đều mở tab và đặt focus vào nó. Công tắc Chat · Terminal trên header không có **Brainstorm**, vì tab đã giữ nó; nó chỉ vào công tắc khi brainstorm đang mở ở giữa (để bạn quay lại Chat), và khi fullscreen, lúc không có rail, nếu agent không còn hỏi. Khi focus ở trong tab: `a`–`d` focus câu trả lời tương ứng (`Enter` gửi); `b` chọn B nếu B là một câu trả lời, nếu không thì mở bản thiết kế ở giữa (xong rồi thì mở review); `]` / `[` mở board đầu / cuối của phần Boards; `Esc` trả focus về ô Chat (đang mở bản thiết kế phủ lên Chat thì đóng nó trước); `Tab` đi qua các phần gập và chip. `Alt`+`C` bỏ qua Brainstorm lúc agent còn đang hỏi, vì tab đã giữ nó.
- **Đầu tab** (khi tab không đang hỏi): tên brainstorm, **Open** (`b`, mở view **Brainstorm** của agent), và một dòng: trạng thái của agent · `Decided N` · `M boards`.
- **Thân tab là một dòng thời gian**: các quyết định của bạn theo thứ tự của bản thiết kế, đánh số từ 1, nối bằng một vạch dọc. Mỗi hàng có tên (đậm), một câu tóm tắt (tối đa hai dòng), và bên dưới là chip của từng board minh họa phần đó. Board của những phần chưa quyết nằm sau dòng thời gian, dưới nhãn `Open parts`. Chưa có quyết định nào thì tab đọc `Nothing decided yet`; chưa đọc xong file thì `Reading brainstorm.json…`; đọc lỗi thì hiện lỗi.
- **Board mới.** Một board là **mới** khi tên nó có trong `brainstorm.json` mà bạn chưa thấy: chip của nó mang nhãn `new`, số của quyết định chứa nó được tô màu accent kèm `new` cạnh tên, và biểu tượng của tab mang một chấm accent. Biểu tượng Brainstorm trên thanh của một ô trong split mang cùng chấm đó, nên ô không được focus vẫn báo có board mới (khi agent đang hỏi bạn, chỉ có chấm hổ phách); nút **Brainstorm** trên header cũng vậy, khi công tắc có nó. Arc nhớ tên các board bạn đã thấy theo từng `brainstorm.json` (qua cả lần khởi động lại), và một brainstorm gắn lần đầu thì mọi board của nó đều mới. Arc chỉ so tên, không đọc file board, nên một board vẽ lại dưới cùng tên không tính là mới. Mở tab không đánh dấu board nào là đã thấy; mở một board, hoặc mở view **Brainstorm**, thì có.
- **Mở một board.** Bấm chip của board mở nó lớn trong một hộp thoại phủ lên ô của agent (trên Chat hay terminal đều được): `←` / `→` đi qua các board theo thứ tự của dòng thời gian, `b` mở Brainstorm (bản thiết kế, hay tab khi agent còn đang hỏi), `Esc` đóng. Tab không tải trang board nào cho tới khi bạn mở một board, nên không tốn RAM dù có nhiều ô; phần **Boards** gập cũng không tải gì.

### Link to initiative

Agent chưa gắn initiative có dòng **Link to an initiative…** (phím `i`) trong menu `⋯` của header, cả ở Chat lẫn Terminal, hoặc bấm `i`. Picker mở ngay dưới nút `⋯`, và `Esc` trả focus về nút đó. Gắn xong, dòng đó thành dòng initiative trong menu, rail có tab **Initiative** và `i` mở nó. Picker liệt kê initiative cùng project, các project khác sau một dòng đếm; gõ vào ô **Find an initiative** để lọc, `↑` / `↓` chọn, `Enter` gắn, `Esc` đóng.

- Chọn một initiative thì phiên được gắn vào nó, và agent được gắn vào chunk `active` của nó (chưa có thì chunk `pending` đầu tiên) để chunk đó đọc là việc của agent.
- **+ New initiative from this session** tạo một ý tưởng đặt tên theo agent và gắn phiên vào đó; ý tưởng chưa có chunk nên chưa gắn chunk nào.

Worker của run không có nút này vì nó đã có task của nó, và terminal thường cũng không (nó không phải một phiên).

## Trả lời câu hỏi của agent

Một agent đang hỏi hiện màu cam trong sidebar, thành thẻ trên Cockpit (và cộng vào huy hiệu của mục **Cockpit** ở nav rail), và có mặt trong `Ctrl+P` → **Needs you**. Bạn trả lời được ở bất kỳ chỗ nào sau, kết quả như nhau:

| Ở đâu | Cách |
|---|---|
| Terminal của agent | Dùng picker của chính TUI (`↑`/`↓`, `Enter`, phím số). Chọn agent đang hỏi — bằng bất kỳ cách nào — hoặc agent bạn đang xem bắt đầu hỏi thì phím gõ chuyển vào terminal của nó để picker nhận ngay `↑`/`↓`/`Enter`/số thay vì di chuyển trong sidebar. `Shift+Esc` trả về sidebar |
| Thẻ trên [Cockpit](cockpit.md#trả-lời-câu-hỏi-của-agent-ngay-trên-thẻ) | Bấm lựa chọn hoặc `1`–`9` rồi `Enter` |
| Palette `Ctrl+P` → **Needs you** (`n:`) | Chọn dòng, nhấn `1`–`9` |
| Popup của con vật Jarvis (`Ctrl+G` `w`) | `1`–`9` cho câu hỏi một lựa chọn |

Một lệnh nặng (build, typecheck, cả bộ test, `npm install`) chờ đến lượt trong hàng đợi lệnh nặng; transcript của agent ghi chỗ của nó. Xem [Usage → Hàng đợi lệnh nặng](usage.md#hàng-đợi-lệnh-nặng).

## Duyệt tài liệu do agent yêu cầu

Agent xin bạn duyệt một tài liệu bằng một câu hỏi mang header riêng, và header quyết định nó hiện ra ở đâu:

| Header của câu hỏi | Hiện ra | Ai hỏi, khi nào |
|---|---|---|
| **Spec review** | Hộp phủ lên surface đang xem ([Jarvis → Hộp Spec review và Plan review](jarvis.md#hộp-spec-review-và-plan-review)) | Lead của run, một lần, để bạn duyệt spec trước khi nó viết plan |
| **Plan review** | Hộp đó | Lead của run, khi plan hỏng review hai vòng ([Orchestrator → Review plan](orchestrator.md#review-plan)) |
| **Doc review** | Tab **Review**, thay cho terminal ở trung tâm | Agent bất kỳ vừa sửa một file `.md`, `.tex` hoặc một board canvas, theo skill `doc-review` |
| Header khác | Câu hỏi thường ([Trả lời câu hỏi của agent](#trả-lời-câu-hỏi-của-agent)) | |

Câu hỏi chỉ thành review khi header là đúng một trong ba tên trên (không phân biệt hoa thường) **và** dòng đầu của câu hỏi là đường dẫn tới file. Khác đi thì nó là câu hỏi thường, dù nội dung nói về một tài liệu: ví dụ lead đặt header `Spec edits` để liệt kê những chỗ nó định sửa trong spec sau một plan review hỏng. File chưa đổi nên cũng chưa có gì để xem trong review; muốn xem các sửa đổi đó dưới dạng diff, chọn **Type something** và bảo nó sửa spec trước rồi xin **Doc review** file đó.

Hộp và tab Review cho bạn xem hai thứ khác nhau. Hộp (Spec/Plan review) hiện **toàn bộ** tài liệu để bạn duyệt nó như một văn bản, không có diff. Tab Review (Doc review) hiện **những gì agent vừa đổi**.

- Nút màu cam ở header và nhãn `review` trên hàng sidebar mở lại hộp khi bạn đã đóng; `Esc` chỉ ẩn hộp, câu hỏi vẫn chờ.
- Review tự mở một lần cho mỗi câu hỏi, chỉ khi bạn đang ở agent đó và không đang gõ. Chuyển qua lại giữa Terminal và Review bằng nút chuyển ở header hoặc phím `r`.

### Tab Review (Doc review)

Tab Review hiện bản so sánh theo câu những gì agent đã đổi, comment ngay cạnh đoạn văn, và khay **Approve** / **Request changes** gửi một câu trả lời duy nhất. Với file `.tex`, thêm tab **PDF** (dịch nền) bên cạnh **Changes**.

- **Đầu trang**: câu hỏi của agent, rồi mỗi mục nó liệt kê một chip. Chip có mũi tên ↓ dẫn tới một mục của tài liệu: bấm để cuộn tới đó. Chip khớp một mục khi nó mở đầu bằng số mục (`§5.2`, `5.`), khi chữ của nó chứa nguyên tên một heading, hoặc khi phần trước dấu `:` nằm trọn trong tên một heading (`New in Go: …` dẫn tới "What is new in Go"). Chip không có mũi tên thì không khớp mục nào.
- **Sections** (cột phải, dưới **Your comments**): mọi heading của tài liệu, bấm để nhảy tới. Mục đang gộp trong một dòng `unchanged` thì Review mở cả file rồi mới cuộn. Ẩn khi khung Review quá hẹp.
- **Màu xanh** là câu được thêm, chữ gạch là câu bị xóa, so với một bản gốc. Góc phải toolbar nói bản gốc là gì: `against <commit>, session start` (file lúc phiên agent bắt đầu), `against HEAD`, `new file`, hoặc `against what you reviewed at <giờ>`. File chưa có lúc phiên bắt đầu thì bản gốc rỗng, nên cả trang xanh. Sau **Request changes**, vòng sau so với bản bạn vừa xem, nên chỉ những gì agent sửa theo comment của bạn được tô. `+N` / `−N` đếm **câu**: trên toolbar cho cả file, cạnh heading cho mục đó.
- **Unchanged**: các mục không đổi gộp thành một dòng; **Whole file** (hoặc **Show whole file**) hiện tất cả, và đoạn bạn đang đọc vẫn ở nguyên chỗ.
- **Bảng** trong file `.md` và `.tex` vẽ thành bảng, mỗi hàng tính như một câu: ô đổi chỉ đánh dấu chữ đã đổi, hàng thêm có nền xanh, hàng bị xóa có nền đỏ và chữ gạch. Chọn chữ trong một hàng rồi bấm `c` để comment vào hàng đó.
- **Macro trong file `.tex`** không có tham số (`\numCases`) hiện bằng tên của nó, vì giá trị thường nằm ở file khác. Đổi sang macro khác thì được đánh dấu như đổi chữ. Giá trị của macro đổi thì Review không biết: xem ở tab **PDF**.
- **link changed** cạnh một link: chữ giữ nguyên nhưng địa chỉ đã đổi. Rê chuột lên nhãn để xem địa chỉ cũ và mới.
- **source changed** cạnh `[Figure: …]` hoặc `[Table: …]` của file `.tex`: phần đổi nằm ở thứ Review không vẽ, như file ảnh hay ghi chú dưới bảng. Xem nó ở tab **PDF** hoặc trong Diff.
- **Chỗ đang đọc** được giữ khi bạn sang terminal, tab PDF, agent khác hay trang khác rồi quay lại. Agent xin duyệt lại (vòng sau) thì Review mở từ đầu trang, vì những chỗ được đánh dấu đã khác.
- **Ảnh**: `![mô tả](đường dẫn)` trong file `.md` vẽ ngay trong Review, với đường dẫn tương đối (tính từ file) hoặc tuyệt đối tới một file png, jpg, gif, webp hoặc svg tới 5 MB. Ảnh mới có dòng `+ image · …` và viền xanh, ảnh bị xóa có `− image · …`. Ảnh từ web (`https://…`) không tải: Review hiện mô tả và đường dẫn thay cho ảnh. Board canvas là file `.dc.html`, không phải ảnh: muốn đưa một board vào tài liệu thì xuất nó thành PNG rồi link file đó (thư mục canvas có sẵn `thumb.png`, ảnh xem trước cả canvas). `.superpowers/` không được commit, nên ảnh để ở đó chỉ hiện trên máy này; ảnh cần đi cùng tài liệu thì để cạnh tài liệu và commit cùng nó.

| Phím (trong Review) | Tác dụng |
|---|---|
| `r` | Về terminal |
| `[` / `]` | Tab trước / sau (Changes, PDF) |
| `c` | Comment vào đoạn đang chọn |
| `e` | Đề xuất sửa: mở nguồn của đoạn đó để bạn sửa; file không bị đổi, agent nhận `Edit: replace "…" with "…"` |
| `Ctrl+Enter` | **Approve** khi chưa có comment hay ghi chú; **Request changes** khi đã có. Trong khung comment đang viết thì thêm comment |

Skill `doc-review` đi kèm arcterm dạy agent khi nào nên xin duyệt một bài viết.

## Canvas

Agent dùng skill arc:design có thể đính kèm một **canvas** — các board `.dc.html` — vào chính nó. Khi có canvas, header có nút chuyển **Terminal | Canvas**; `c` chuyển qua lại, `[` / `]` đổi board, `m` đánh dấu các vùng của board, `Ctrl+Enter` gửi các dấu cho agent. Canvas thay terminal nhưng sidebar, header và rail vẫn giữ nguyên. Các board hiện ở mục **Artifacts** của rail.

Trong Chat, lượt nào vẽ board hoặc mở canvas cho bạn thì kết thúc bằng một thẻ **Canvas** có hình của các board: bấm vào hình để xem lớn, **Open in Canvas** để sang view Canvas. Nếu agent đang gắn với một canvas khác thì thẻ chỉ có tên, không có hình.

### Thư viện canvas

Mọi canvas mà agent đã vẽ trong các project của bạn nằm ở **Library → Canvases**: mở Library (`Ctrl+7`) rồi bấm tab **Canvases** (hoặc phím `2`), hoặc `Ctrl+G` `v`. Mỗi canvas là một thẻ có ảnh xem trước (chụp một lần, khi bạn mở board của nó lần đầu), xếp mới nhất trước theo Today / Yesterday / Earlier; `/` tìm theo tên topic, board và project, `↑` `↓` `←` `→` chọn thẻ, `Enter` mở.

Mở một canvas thì xem từng board một: `←` `→` hoặc `[` `]` đổi board, `Esc` về lưới. Viewer không gắn với agent nào nên không có đánh dấu hay Send; muốn sửa canvas cùng một agent thì mở nó từ nhóm **Canvases** của agent đó trong palette `Ctrl+P`.

**Clean up** (nút ở đầu lưới) biến lưới thành các ô tick: canvas không đổi từ 30 ngày trở lên được tick sẵn, nhóm còn lại thì chưa. `Space` tick hoặc bỏ tick thẻ đang chọn, **Untick all** bỏ hết, **Move to trash** chuyển các thẻ đã tick vào `~/.arc/trash`, nơi chúng nằm 7 ngày rồi mới bị xóa hẳn; `Esc` thoát mà không làm gì. Đây là chỗ duy nhất trong thư viện xóa canvas.

Canvas được giữ lại: agent không xóa canvas khi tính năng của nó đã ship, trừ khi bạn bật **Agents delete a canvas when its feature ships** ở Settings → Storage → Auto-clean. Cũng ở Storage, thẻ **Design canvases** cho biết dung lượng và số canvas, với nút **Open the gallery**.

## Library

**Library** là một trang riêng cho những gì đã qua, tách khỏi những gì đang sống ở sidebar Agent. Mở nó bằng hàng **Library** (thứ năm trên nav rail), `Ctrl+7`, hoặc `Ctrl+G` rồi `l`. Dải tab ở đầu trang có ba tab, bấm hoặc bấm phím `1` `2` `3`:

| Tab | Nội dung |
|---|---|
| **Conversations** | [Conversation History](#conversation-history-và-phiên-đã-kết-thúc): danh sách mọi phiên đã kết thúc và chi tiết của phiên đang chọn. `Ctrl+G` `s` mở thẳng tab này. |
| **Canvases** | [Thư viện canvas](#thư-viện-canvas). `Ctrl+G` `v` mở thẳng tab này. |
| **Councils** | Danh sách mọi council, kể cả những council đã đóng mà cây không còn liệt kê. Một council đã rời cây mở ngay trong Library, dưới nút **Back**; `Ctrl+G` `o` mở thẳng tab này. |

Tab đang xem được nhớ khi bạn sang trang khác. Một phiên hoặc run được mở từ ngoài Library (từ Usage, Jarvis, Overview của project, hay hộp thoại New agent) hiện ở giữa trang, trọn chiều rộng, không có danh sách bên cạnh; nút **Back** hoặc `Esc` đưa bạn về trang đã mở nó. Một council còn trong sidebar (đang chạy, đang chờ bạn, được ghim, vừa kết thúc trong vòng một ngày, hoặc chưa đọc) vẫn mở ở giữa trang Agent như trước, và Resume một council luôn đưa bạn về Agent.

## Conversation History và phiên đã kết thúc

### Làm thế nào

- Mở **Conversation History**: tab **Conversations** của Library (`Ctrl+7`, hoặc `Ctrl+G` `s`, hoặc nút **Conversation History** ở màn *No terminal running*).
- Đọc một phiên đã kết thúc: bấm thẻ của nó trong danh sách. Transcript hiện ở cột phải; **Activity | Transcript** chuyển giữa dòng sự kiện và bản chép lời.
- **Resume** một phiên: bấm **Resume →** (hoặc chuột phải hàng → **Resume**, hoặc `Enter` khi hàng đang chọn trong History). arcterm mở một agent mới trong cùng project và nối lại đúng phiên đó: `claude --resume <id>`, `codex resume <id>`, `opencode -s <id>`, `pi --session <đường dẫn>`, hoặc `agy --conversation <id>`.
- Rời Library: `Esc` (không có gì đang mở trong nó) đưa bạn về trang đã đưa bạn tới đây, hoặc về Cockpit nếu bạn vào bằng nav rail, `Ctrl+7` hay `Ctrl+G` `l`.

**Conversation History** là danh sách toàn bộ phiên của mọi project, kể cả project chưa thêm vào arcterm. Cột trái 380 px có tiêu đề, số phiên `live`, và bộ lọc **All | Live | Needs you | Done**; mục ghim **All activity** là dòng thời gian gộp của mọi phiên. Phiên xếp nhóm **Live now**, **Today**, **Earlier**. Một run là **một** mục (chọn thành viên của nó ở cột phải). Phiên đang chạy có nút **Jump →** thay cho Resume. Bộ chọn project ở app bar chỉ thu hẹp sidebar, không thu hẹp History. `j` / `k` đưa con trỏ qua danh sách, `1` `2` `3` chuyển tab.

<!-- shot: agent-history.png | Conversation History: cột trái có bộ lọc All/Live/Needs you/Done, các nhóm Live now/Today/Earlier, cột phải là chi tiết một phiên với nút Resume → | Scenario CDP `agent-history` (scripts/cdp/scenarios.mjs) dựng sẵn các phiên đã kết thúc và một run; vào bằng `Ctrl+G` `s`, selector `[data-agent-history]` -->

### Xóa một phiên

Với phiên Claude đã kết thúc: chuột phải hàng → **Delete session**, hoặc nút thùng rác ở header của phiên, hoặc `Ctrl+P` → hành động của phiên. Transcript được chuyển vào `~/.arc/trash` và bị xóa hẳn sau 7 ngày; phiên không còn trong `claude --resume`. Phiên của các harness khác không xóa được ở đây.

## Worker của agent

Một agent (claude hoặc pi) chạy `wsh agents start "<prompt>"` để có một **worker**: một agent thật, có tab và terminal riêng, bạn xem, gõ vào, dừng hay đóng được như mọi agent, và nằm dưới agent đã khởi động nó (agent **cha**). Worker không phải run: không có nhánh, review, báo cáo hay land, và không tính vào `runs:maxactive`. Nó nhận prompt làm lượt đầu; agent cha giao lượt tiếp bằng `wsh agents send`, đọc câu trả lời bằng `wsh agents read` hoặc `wsh agents wait`. Worker của run (lead, worker, reviewer) là chuyện khác, xem [Worker nằm dưới lead](#worker-nằm-dưới-lead).

- **Khởi chạy.** Harness và model theo agent cha, thư mục là của agent cha; `--harness` (claude hoặc pi), `--model`, `--effort` (chỉ claude có, một trong `low`, `medium`, `high`, `xhigh`, `max`; mức khác bị từ chối ngay, pi từ chối mọi mức) và `--cwd` đổi từng thứ. `--worktree` cho worker một nhánh mới `worker/<8 ký tự đầu của tab cha>-<n>` trong một worktree riêng, tách từ HEAD của agent cha; arcterm không merge gì, agent cha tự merge hoặc xóa nhánh. `--permission-mode` nhận `skip` hoặc `ask`, mặc định theo agent cha và không bao giờ lỏng hơn: cha claude chạy với `--dangerously-skip-permissions` là `skip`, còn lại là `ask`. pi không bao giờ hỏi quyền trước khi chạy tool, nên cha pi là `skip` (trừ khi nó được mở với `--tools`, `--no-tools` hay `--no-builtin-tools`, lúc đó là `ask`). pi không có chế độ hỏi quyền, nên một worker pi mà lẽ ra phải là `ask` (cha `ask`, hoặc `--permission-mode ask`) bị từ chối: nó sẽ chạy tool không hỏi, tức là nhiều quyền hơn cha; lời từ chối bảo start một worker claude (`--harness claude`). Cha `skip` vẫn start được worker pi.
- **Effort.** Effort của worker đặt lúc khởi chạy (`--effort`). Agent cha không đổi được effort của một worker đang chạy: `wsh agents send <tab> "/effort max"` bị từ chối và không gửi gì, vì một agent không bao giờ chạy lệnh trong phiên của agent khác. Bạn đổi được bằng menu effort trong Chat của worker, hoặc gõ `/effort` trong tab của nó; mức đó được giữ qua sleep, wake, và khi arcterm khởi động lại hay cập nhật.
- **Cổng Token burn.** Mỗi lần start hỏi cổng trước khi mở bất cứ gì; thẻ **Token burn** ghi việc đó là "start a worker". Các lần start của cùng một agent trong 10 giây trước cũng tính vào **Agents started together** ([Settings](settings.md#runs--limits), mặc định 3), nên ba lần start liền một hơi thì hiện thẻ. Bạn từ chối thì không mở gì và agent cha đọc lý do; cổng hỏng không chặn, worker vẫn mở. Gửi tin cho một worker đang ngủ không hỏi: đó là việc đã được cho phép.
- **Nằm dưới agent cha.** Cây project vẽ worker một bậc dưới agent cha, như một run Quick nằm dưới agent đã khởi động nó; worker của worker thụt thêm một bậc, không giới hạn độ sâu. Agent cha đã mất, agent của run hay một bên của cặp thì worker nằm ở cấp trên cùng.
- **Thông báo.** Khi worker rảnh sau một lượt agent cha giao, agent cha nhận đúng một dòng: `Worker <tab> ("<tên>") is idle after the turn you gave it. Read its answer: wsh agents read <tab>`. Dòng này chờ khi agent cha đang làm hoặc đang hỏi, đi ở lần rảnh kế và không bao giờ đi hai lần; nó còn sau khi arcterm khởi động lại. Agent cha đang ngủ thì được đánh thức để nhận nó khi **Tell the session that started a run** (`runs:wakeorigin`) bật; tắt thì dòng chờ tới khi agent cha tự thức. Worker bị tắt giữa lượt (process thoát) thì dòng nói nó đã dừng: `Worker <tab> ("<tên>") stopped before the turn you gave it ended: its process exited. Read what it wrote: wsh agents read <tab>`. Lượt bạn tự gõ vào worker không gửi gì, một `/compact` gõ vào worker pi cũng không, worker dừng ở một câu hỏi hay xin quyền cũng không (nó hiện ở cockpit như agent bất kỳ), và worker còn worker con đang chạy hay một brainstorm check còn đang đọc thì chờ tới khi xong.
- **Ngủ.** Worker nhận thông báo xong thì ngủ ngay, bằng đường **Sleep** của bạn (agent claude được compact trước nếu đáng). Worker rảnh mà không nợ thông báo nào (sau một lượt bạn gõ) ngủ sau **5 phút** rảnh, đúng thời gian cache prompt còn sống, và việc này không phụ thuộc **Sleep idle agents**. Không ngủ khi nó còn worker con đang chạy. Một tin gửi tới (`wsh agents send` hay ô soạn) đánh thức nó như mọi agent ngủ.
- **Đóng.** `wsh agents close <tab>` đóng một worker của chính agent đó khi nó rảnh hoặc ngủ, và in `closed worker <tab>`; worker đang làm, đang hỏi bạn hay không phải của agent đó thì bị từ chối kèm lý do. Hội thoại ở lại [Library](#library). Bạn đóng một worker như mọi tab. Worker ngủ **một giờ** sau thông báo mà không có tin nào từ đó thì tự đóng; worker bạn đã gõ vào là của bạn, không tự đóng. Một agent cũng tự đóng được tab của chính nó khi bạn bảo nó đóng: `wsh agents close --self`, không hỏi lại. Agent Claude kết thúc hội thoại (tool EndConversation) cũng tự đóng tab theo cách đó. `Ctrl`+`Shift`+`T` mở lại nó. Một worker đóng cũng rời chunk initiative nó được gắn (`wsh effort chunk attach --agent`): chunk giữ trạng thái và có một ghi chú tách.
- **Mồ côi.** Agent cha mất khi tab của nó không còn (đóng app không đóng tab nên không làm ai mồ côi; cha là worker đang ngủ cũng chưa mất). Worker còn nợ thông báo thì làm hết lượt đang chạy, rồi câu trả lời thành một mục chờ bạn ở Jarvis (Needs you, Brief, palette): tên worker, **its parent ended** và dòng đầu của câu trả lời, trên một dòng (`<tên>: its parent ended. <dòng đầu>`); dòng phụ bên cạnh là `Worker <8 ký tự đầu của tab>`. Mục thuộc project của thư mục worker làm việc, nên bộ lọc project vẫn hiện nó khi tab worker đã ngủ. Bấm hàng để mở tab của worker, **Acknowledge** để xóa mục. Mục tính từ dấu trên worker nên còn sau khi khởi động lại, và biến mất khi tab đóng; worker rồi ngủ và nằm ở cấp trên cùng, không tự đóng trước khi bạn Acknowledge. Sau Acknowledge, worker ngủ **một giờ** mà không có lượt nào bạn gõ vào thì tự đóng. Lượt bạn gõ vào không tạo mục.
- **Từ chối ngay, không mở gì.** Một agent của run (lead, worker, reviewer, stage) không start được worker: run giao việc qua plan, nên việc đó phải thành một task trong plan, vì engine merge và xóa cây của run. Thiếu RAM trống cho thêm một session claude (con số arcterm đã học từ worker của project, không có thì 1 GB): lời từ chối ghi còn bao nhiêu và worker cần bao nhiêu, không chờ và không xếp hàng. `--permission-mode` lỏng hơn agent cha. Một worker pi lẽ ra phải là `ask`. Cổng Token burn không cho chạy.
- **Khởi động lại.** Worker đang giữa lượt khi arcterm tắt trở lại như mọi agent; worker ngủ vẫn ngủ, thông báo còn nợ vẫn còn nợ.

## Đóng và khôi phục agent

- **Close (đóng):** nút `×` ở header, **Close** trong menu chuột phải, `Cmd+Shift+W` trên macOS hoặc `Ctrl+Shift+W` trên Windows (như đóng một tab; dùng được cả khi đang gõ trong terminal), nút **✓ Close** (ở dòng sidebar và ở header, kèm số token) khi agent đã commit xong, hoặc **Stop** trong panel **Consumers**. Chỉ hỏi trước khi agent đang làm, khi run của nó còn agent mở, hoặc khi đó là terminal; agent dừng nhưng hội thoại vẫn nằm trong History. Muốn xoá hẳn thì chọn **More › Delete**: hội thoại vào `~/.arc/trash` và bị xoá sau 7 ngày. Lỡ tay đóng thì `Ctrl+Shift+T` (`Cmd+Shift+T` trên macOS) mở lại agent vừa đóng, như mở lại tab trong trình duyệt: hội thoại quay về sidebar ở trạng thái ngủ (codex thì resume luôn), bấm Wake hoặc gửi tin nhắn để chạy tiếp. Chỉ nhớ 5 agent đóng gần nhất, và quên hết khi khởi động lại arcterm; cũ hơn thì mở từ Conversation History. Terminal thường dùng **Close terminal**, và cũng đóng được bằng phím đó. `Ctrl+C` luôn đi thẳng vào terminal.
- **Đóng lead của run có worker:** hộp thoại hỏi **Close run** (đóng tất cả) hay **Close lead only** (worker vẫn chạy).
- **Đánh thức agent đang rảnh:** nút **Resume** trong khối Status của rail gõ `continue` vào terminal.
- **Sau khi tắt hoặc cập nhật app:** các agent claude, codex, opencode, pi và agy đang chạy lúc đó tự mở lại, mỗi cái vào phiên của nó, mà không phải mở từng cái từ lịch sử. Agent chưa báo phiên của nó lên cockpit (ví dụ Codex khi hook chưa được trust) không tự mở lại; hãy mở từ **Conversations**. Lượt đang dở của một agent bị cắt lúc app tắt, nên nó thường ngồi ở trạng thái rảnh sau khi mở lại; dùng **Resume** trong khối Status của rail để bảo nó tiếp tục. Worker của run được khôi phục theo run, xem [Orchestrator](orchestrator.md).

## Phím trên Agent

Phím đơn (`j`, `k`, `d`, `f`, `r`, `c`, `Esc`…) chỉ có tác dụng khi bạn không đang gõ trong ô nhập hoặc terminal (dùng `Shift+Esc` để rời terminal). Các chord có `Ctrl` hoặc `F11` dùng được cả khi đang gõ trong terminal.

| Phím | Tác dụng |
|---|---|
| `j` / `k` (hoặc `↓` / `↑`, `→` / `←`) | Hàng kế tiếp / trước trong cây project: agent và terminal, theo thứ tự cây |
| `Alt+1`–`9` | Hàng thứ n của cây (agent và terminal), từ trên xuống; giữ `Alt` một lúc để thấy số trên từng hàng |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Thanh chuyển tab: giữ `Ctrl`, `Tab` / `Shift+Tab` chọn, thả `Ctrl` để mở (dùng được cả trong terminal). Bấm nhanh để quay về tab vừa xem |
| `Ctrl+Shift+O` | Open a tool: mở lazygit, yazi, btop… trong thư mục của agent đang focus (dùng được cả trong terminal) |
| `` Ctrl+` `` | Gấp panel terminal thành dải / mở lại (chỉ khi có terminal trong panel) |
| `d` | Bật/tắt rail chi tiết |
| `i` | Initiative của agent: mở tab **Initiative** của rail (hiện rail nếu đang ẩn), hoặc khi tab đó đang hiện thì về tab trước đó; agent chưa gắn initiative thì mở picker **Link to initiative**. Trong tab: `m` **Mark done**, `n` **Add note**, `w` **Work on this**, `↑` / `↓` chọn chunk, `Enter` mở menu chunk, `Esc` về ô chat |
| `f` / `F11` | Toàn màn hình terminal (`F11` dùng được trong terminal) |
| `Shift+F` | Bật/tắt Float |
| `Ctrl+Shift+D` (`⌘⇧D` trên Mac) | Mở panel **Translate** bên cạnh nav rail (nút **Translate** nằm trên **Setup**), bấm lại để đóng; gõ hoặc dán văn bản là bản dịch hiện bên dưới, mặc định từ tiếng Anh sang tiếng Việt; vừa copy một từ hay một câu ngắn thì dưới ô hiện chip **Paste**, bấm vào hoặc `Tab` để dán và dịch luôn (link, đường dẫn, tên file, lệnh, code, số và ảnh thì không gợi ý); `Esc` hoặc bấm ra ngoài để đóng (dùng được cả trong terminal) |
| `r` | Mở review của agent (Spec/Plan review hoặc Doc review) / về lại terminal |
| `c` | Hiện canvas của agent / về terminal |
| `Esc` | Về Cockpit; thoát toàn màn hình trước; từ History hoặc transcript thì về terminal; trong subagent thì về agent cha |
| `Shift+Esc` | Từ trong terminal trả focus về sidebar |
| `Cmd+Shift+W` (macOS) / `Ctrl+Shift+W` (Windows) | Đóng agent hoặc terminal đang focus, có hỏi xác nhận (dùng được cả trong terminal; trên Windows `Ctrl+W` vẫn là xóa một từ trong terminal) |
| `Cmd+Shift+T` (macOS) / `Ctrl+Shift+T` (Windows) | Mở lại agent vừa đóng, ở trạng thái ngủ (tối đa 5 agent gần nhất; dùng được cả trong terminal) |
| `Ctrl+N` / `Ctrl+Shift+R` | Hộp thoại New agent / New run |
| `Ctrl+7` / `Ctrl+G` `l` | Mở Library |
| `Ctrl+G` `s` | Mở Conversation History (tab Conversations của Library) |

`Ctrl+P`, `Ctrl+N`, `Ctrl+G`, `Ctrl+M` (`⌘` trên Mac) dùng được cả khi đang gõ trong terminal. `Ctrl+J` (What's waiting) cũng vậy; trong terminal xuống dòng bằng `Shift+Enter`. Chỉ đóng agent cần thêm `Shift` (`Ctrl+Shift+W`, `⌘⇧W` trên Mac), vì `Ctrl+W` là xóa một từ trong terminal.

Khi History hoặc transcript của phiên đã kết thúc đang phủ lên terminal, các phím tác động lên agent đang focus (`j`/`k`, `d`, `f`, `r`, `c`…) tạm nhường; trong History `j`/`k` di chuyển con trỏ trong danh sách, `Enter` nhảy tới phiên đang chạy hoặc resume phiên đã kết thúc. Toàn bộ phím: [Phím tắt](../keyboard-shortcuts.md).

## Xem thêm

- [Cockpit](cockpit.md) — theo dõi cả đội agent, trả lời nhanh trên thẻ.
- [Orchestrator](orchestrator.md) — run, DAG, lead và worker.
- [Diff](diff.md), [Code](code.md) — xem và sửa thay đổi của agent.
- [Usage](usage.md) — token và chi phí.
- [Setup](setup.md) — instructions và skills dùng chung; thư viện tool nằm ở tab Tools (xem [Tools](#tools) ở trên).
- [Agent integration](agent-integration.md) — hook và `wsh` cho agent.
