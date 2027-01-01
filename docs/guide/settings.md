# Settings

**Settings** gom mọi tùy chọn của arcterm vào chín trang, xếp theo thứ họ thay đổi: **General**, **Appearance**, **Agents**, **Runs & limits**, **Terminal**, **Background AI**, **Jarvis & Office**, **Storage & sync**, và **About** nằm riêng ở chân danh sách. Trang này chỉ cách làm những việc thường gặp (đổi tài khoản Claude, chọn model cho run, giới hạn số run và lệnh nặng chạy cùng lúc, bật cờ khởi chạy, đổi theme, cấu hình AI nền) rồi liệt kê từng trang.

Mở bằng nút **Settings** ở đáy nav rail, hoặc `Ctrl+G` rồi `,`. Settings không có phím số `Ctrl+1`…`Ctrl+7` và không lọc theo project.

## Cách Settings hoạt động

- **Ghi ngay.** Không có nút Save: công tắc, lựa chọn và bộ chỉnh số ghi khi bạn đổi; ô văn bản ghi khi bạn rời ô hoặc nhấn `Enter`.
- **Mỗi mục là một thẻ** gồm tiêu đề, một dòng mô tả, và điều khiển. Rê chuột vào một mục để thấy **khóa cấu hình** của nó (ví dụ `notify:os`); bấm vào để chép. Tooltip nói giá trị nằm ở đâu: `synced in settings.json` hoặc `stored on this machine only`.
- **Dấu thay đổi.** Mục khác giá trị mặc định có chấm accent và nút **Revert to default**. Cạnh tên mỗi trang ở cột trái có số mục đã đổi, và đầu trang có nút **Reset section** đưa cả trang về mặc định.
- **Tìm kiếm.** Ô **Search settings** ở đầu cột trái lọc theo tiêu đề, mô tả và khóa cấu hình, trên mọi trang; chỉ những trang còn kết quả mới hiện.
- Cấu hình dạng `synced` nằm trong `settings.json` ở thư mục `config` (xem [Bắt đầu](getting-started.md#dữ-liệu-cấu-hình-và-log)); `Revert` xóa khóa đó để mặc định của app có hiệu lực lại.

<!-- shot: settings-agents.png | Trang Agents: thẻ Claude account (hàng Default với tag /login và hai thanh 5h/Week, một hàng tài khoản token với menu ⋯), thẻ GitHub accounts (hàng Default và các tài khoản gắn với thư mục), thẻ Sleep idle agents, thẻ Launch flags với tab runtime | Mở Settings (`Ctrl+G` `,`), bấm `[data-section="agents"]`. Tài khoản token cần thêm thật qua **+ Add account**; thẻ Launch flags là `[data-flag-tabs]`. Scenario CDP `settings-pages` đi qua cả chín trang -->

## Làm thế nào

### Đổi tài khoản Claude, hoặc thêm một tài khoản

Trang **Agents**, thẻ **Claude account**. Mỗi tài khoản là một dòng: tên, nhãn (`/login` cho tài khoản Default bạn đăng nhập bằng `claude`, `token` cho tài khoản thêm bằng token), email nếu có, và mức dùng 5 giờ / tuần dưới dạng thanh (chuyển sang màu cảnh báo từ 80%) kèm `12m ago`. Tài khoản chưa dùng ghi "Not used yet".

1. **Đổi tài khoản**: bấm dòng của tài khoản đó. Dòng được chọn có dấu ✓ và ghi "new agents use this": từ đây agent mới và các meter quota theo tài khoản này.
2. Nếu đang có agent Claude chạy trên tài khoản khác, hộp thoại **Resume agents on <tên>?** hiện ra. Agent đang rảnh (idle) được chọn sẵn; agent đang làm ghi "working — resume after this turn", agent đang hỏi ghi "asking — resuming drops the question". Bấm **Resume selected** để mở lại chúng trên tài khoản mới trong cùng session; không chọn thì chúng giữ tài khoản cũ đến khi kết thúc.
3. **Thêm tài khoản**: bấm **+ Add account**. Hộp thoại mở một terminal nhỏ chạy `claude setup-token`; đăng nhập trên trình duyệt bằng tài khoản cần thêm, arcterm tự nhận token từ terminal. Đã có token sẵn thì bấm **Have a token already? Paste it**, dán token (bắt đầu bằng `sk-ant-oat`) rồi **Save**. arcterm hỏi Claude xem token có được chấp nhận không và từ chối token bị từ chối.
4. Bước cuối đặt **Name** và, nếu arcterm đã biết các email, **Same account as** (xem dưới). Bấm **Done**. Token mới chưa được chọn: bạn bấm vào dòng của nó khi muốn dùng.
5. Menu **⋯** của một tài khoản token: **Rename**; **Same account as…** (chọn một email arcterm đã thấy, **Other email…**, hoặc **None**: nối tài khoản token với tài khoản `/login` cùng email để chúng dùng chung số quota và không bị đếm là hai); **Remove** (xóa token khỏi máy sau khi hỏi; nếu đang chọn thì agent mới quay về tài khoản `/login`).
6. Menu **⋯** của tài khoản `/login`: **Rename** đặt tên riêng, email vẫn hiện bên cạnh; **Use the email as name** bỏ tên đó. Tên đi theo email, nên khi `/login` sang tài khoản khác thì tài khoản mới hiện email của nó.

**Tài khoản riêng cho một project**: **+ Project account** gắn một tài khoản cho một project. Agent và terminal mở trong project đó dùng tài khoản này, council và lệnh AI nền chạy trong thư mục đó cũng vậy; các project khác vẫn dùng tài khoản đang được chọn. Footer của hộp New ghi tên tài khoản mà lần khởi chạy sẽ dùng.

Quota Claude là của tài khoản đang chọn. Tài khoản thêm bằng token không đọc được quota khi không có session chạy; số của nó có sau khi một session của nó báo về.

### Gắn tài khoản GitHub với thư mục

Trang **Agents**, thẻ **GitHub accounts**, ngay dưới Claude account. Dùng khi một máy có hai tài khoản GitHub (cá nhân và công việc): mỗi tài khoản gắn với một hay nhiều thư mục gốc, và mọi repo nằm dưới thư mục đó commit bằng tên và email của tài khoản ấy, push bằng token của nó, ở bất kỳ nơi nào git chạy (terminal của arcterm, terminal khác, IDE), kể cả khi arcterm đang đóng. Ngoài các thư mục gốc, git vẫn dùng danh tính và credential helper của máy như trước; thẻ gọi đó là dòng **Default**.

Thẻ viết một khối có đánh dấu vào `~/.gitconfig` (mỗi thư mục là một `includeIf`) và một file `~/.gitconfig-<login>` cho mỗi tài khoản. Token nằm trong kho credential của hệ điều hành (Keychain trên Mac, Credential Manager trên Windows), không nằm trong arcterm hay trong repo. Mỗi máy giữ danh sách riêng; không có gì đồng bộ qua vault.

1. **Thêm tài khoản**: bấm **+ Add account**, nhập login GitHub và dán token (classic hoặc fine-grained; token fine-grained chỉ phủ một chủ sở hữu, nên tài khoản push vào repo của một tổ chức cần token classic hoặc token tạo cho tổ chức đó). **Check token** hỏi GitHub token này của ai và từ chối nếu bị từ chối hoặc không đúng login. Bước sau hỏi email commit (điền sẵn email công khai của GitHub), thư mục gốc đầu tiên (ô đường dẫn hoặc **Browse…**) và, với tài khoản đầu tiên, login mà git dùng ở mọi thư mục khác. **Save** ghi cấu hình và lưu token.
2. **Mỗi dòng** ghi login, tên và email commit, thư mục (hoặc **No folder** khi tài khoản chưa có thư mục), trạng thái token và số repo dưới các thư mục đó (dấu `—` trong lúc đang quét). Trạng thái token là **Token saved**, **Token refused by GitHub**, **No token saved** hoặc **Couldn't reach GitHub** (máy offline không bị đọc là token bị từ chối); thẻ kiểm tra mỗi lần mở, không kiểm tra nền.
3. Menu **⋯** của một tài khoản: **Rename** (tên commit; login không đổi được), **Change email**, **Replace token** (kiểm tra token mới như lúc thêm), **Add folder**, **Remove folder** (một dòng cho mỗi thư mục) và **Remove account** (xóa token khỏi kho credential và file `~/.gitconfig-<login>`; bị từ chối khi đó là login mặc định). **+ Add folder** ở chân thẻ làm như **Add folder**: có từ hai tài khoản thì hỏi chọn tài khoản trước. Thư mục phải là đường dẫn tuyệt đối đang tồn tại và không được nằm trong, hay chứa, thư mục của tài khoản khác.
4. Menu **⋯** của dòng **Default** có **Change default login**: login mà git dùng ở các thư mục ngoài mọi thư mục gốc. arcterm không bao giờ đổi `user.name` hay `user.email` toàn cục.
5. **Sửa token nằm trong remote URL**: nếu repo dưới một thư mục có token trong URL remote (`https://<token>@github.com/...`, hiện ra trong `git remote -v` và transcript của agent), dải cảnh báo dưới dòng tài khoản đếm chúng, kèm repo tự đặt tên hoặc email riêng. Nút trong dải mở danh sách mọi repo sẽ bị đổi, mỗi dòng có ô tick: dòng token và dòng `~/.git-credentials` (các dòng github.com giữ token dưới dạng văn bản thường) được tick sẵn; dòng danh tính để trống, vì repo có thể đặt danh tính riêng có chủ ý. Bỏ tick dòng nào thì để nguyên dòng đó, rồi bấm **Fix N items**: arcterm sao lưu từng file trước khi sửa. Mỗi dòng báo kết quả riêng; dòng lỗi hiện màu lỗi, hộp thoại ở lại và những dòng còn lại vẫn được sửa. Nút chỉ bật khi tài khoản đã có token trong kho credential và GitHub chấp nhận token đó, để việc gỡ token khỏi URL không làm lần push kế tiếp hỏng.

Bản sao lưu nằm trong thư mục dữ liệu của arcterm (`git-accounts-backup/`, giữ 20 lần gần nhất). Thẻ không viết lại các commit cũ đã đi với email sai, không đụng SSH key và chỉ hỗ trợ github.com.

### Chọn model cho run mới

Trang **Runs & limits**, thẻ **Runs**, mục **Run route** ("Harness and resolved model for new runs"). Bấm bộ chọn, chọn harness (chỉ những harness làm được lead của run: Claude Code và pi) và model. Chọn lại đúng harness đang dùng giữ nguyên model; đổi harness thì bỏ model vì model thuộc về harness. Đây là route mặc định: một project có thể có route riêng, và hộp thoại **New** cho chọn lại từng lần.

Muốn xem lead và worker của một run mới sẽ dùng model nào, hoặc đặt mặc định cho worker, dùng `wsh runs route` (xem [Tích hợp agent](agent-integration.md#điều-khiển-run-và-agent-khác)).

### Bật cờ khởi chạy cho agent

Trang **Agents**, thẻ **Launch flags**. Hàng tab trên cùng chọn runtime cần sửa (Claude, Codex, OpenCode, Pi, Antigravity); bật các cờ muốn thêm vào lệnh khi khởi chạy agent đó (ví dụ Claude có `--dangerously-skip-permissions`, `--verbose`, `--continue`). Pi không có cờ nào.

Mặc định các cờ được xóa sau mỗi lần khởi chạy. Bật **Remember flags** để dùng lại các cờ đã chọn cho mọi agent mới. Cờ bạn bật hiện thành thẻ ở ô **Command** của hộp thoại **New** và có thể bỏ riêng từng cờ ở đó.

### Đổi theme, font và màu

Trang **Appearance**: bấm một preset trong thẻ **Theme**; các màu khác được tính lại từ preset đó. Thẻ **Colors** chỉnh bốn màu vai trò (**Accent**, **Working / accept**, **Asking / attention**, **Blocked / reject**) bằng bảng màu hoặc ô chọn hex, nhưng chỉ khi bạn muốn lệch khỏi preset. Revert từng màu để quay về màu của preset.

### Đổi nơi đặt vault hoặc bật đồng bộ vault

Trang **Storage & sync**, thẻ **Vault & sync** (thẻ đầu trang).

1. **Vault path**: nhập đường dẫn hoặc bấm biểu tượng thư mục để chọn. Thư mục phải tồn tại; để trống thì dùng vault mặc định (`~/.waveterm/vault`). Đường dẫn không hợp lệ bị từ chối với thông báo lỗi.
2. **Sync remote**: nhập một git remote riêng tư (`git@host:you/vault.git`) để vault, initiative, các cài đặt di động, vai và nhóm council của bạn (`councilroles.json`) và số ornament của cây thông Noel ở lobby giống nhau trên mọi máy (cách bạn treo ornament vẫn riêng từng máy). Để trống thì tắt đồng bộ. Dòng trạng thái ở chân thẻ cho biết `Sync off — git not found`, `Sync off — no remote`, `Syncing…`, `Last synced 3m ago`, `Sync failed: …`, kèm số bản xung đột (`conflict copies`) và effort lỗi.

Cũng làm được bằng lệnh: `wsh vault remote [url]`, `wsh vault sync`, `wsh vault status`.

### Trả lời câu hỏi của agent từ Telegram

Trang **General**, thẻ **Notifications**, hàng **Telegram**. Khi một agent dừng ở một câu hỏi (ask), arcterm gửi câu hỏi đó tới chat Telegram bạn đã ghép; bạn bấm một lựa chọn hoặc trả lời bằng vài chữ, agent chạy tiếp. Telegram đi qua cùng đường trả lời mà bảng hỏi trong cockpit dùng.

1. Trong Telegram, nhắn `@BotFather`, gửi `/newbot` và làm theo; BotFather trả một token.
2. Dán token vào ô **Bot token from @BotFather** rồi Enter. Token nằm trong kho bí mật của hệ điều hành, không bao giờ hiện lại; hàng chỉ ghi có token hay chưa, và có liên kết **Remove token** để xóa.
3. Bật công tắc. arcterm hỏi Telegram đúng một lần xem token có dùng được không: dòng trạng thái đi từ `Checking the token…` tới `@<bot> · not paired`. Token sai thì dòng đó đổi thành `Token rejected by Telegram`. Nếu mạng lỗi (Telegram không trả lời), dòng hiện lỗi đó và arcterm hỏi lại khi bạn đổi một cài đặt hay bấm Pair, nếu không thì sau 1 phút, rồi giãn dần tới 30 phút.
4. Bấm **Pair**. Hàng hiện một mã 6 số, dùng được khoảng 10 phút. Trong 10 phút đó arcterm kết nối với Telegram dù đang ở chế độ nào, để nhận `/start`.
5. Trong Telegram, gửi `/start <mã>` cho bot. Hàng đổi thành `Paired with <tên chat> · …` và bot trả lời "Paired. Agent questions will arrive here.". Chỉ chat đã ghép được trả lời; tin nhắn của chat khác bị bỏ qua.

#### Khi nào arcterm kết nối

arcterm **không** hỏi Telegram liên tục. Nó chỉ kết nối khi cả hai điều sau cùng đúng: đang trong **khoảng thời gian bạn cho phép**, và **có một câu hỏi đang mở** (chờ quá 8 giây). Hết câu hỏi, hoặc hết khoảng thời gian cho phép, nó ngắt; không có gì để làm thì không gửi một yêu cầu nào tới Telegram. Ngoại lệ là hai việc nó tự làm trong mọi chế độ: một lần kiểm tra token (khi bật công tắc hoặc đổi token) và kết nối trong lúc mã ghép cặp còn hiệu lực.

Khi đã có token và công tắc bật, hàng có thêm mục **Connect** với ba chế độ:

- **Manual** (mặc định): chỉ cho phép khi bạn bật tạm. Ở dòng **On for**, bấm `1h`, `2h` hoặc `4h`, hoặc gõ số giờ riêng (0,25 đến 24) rồi bấm **Start**. Dòng hiện `On until <giờ>` cùng nút **Turn off now**. Hết giờ hoặc bấm **Turn off now** thì dòng trạng thái là `Off — turn it on for a while`.
- **Schedule**: cho phép theo lịch hằng tuần, theo giờ máy. Chọn các ngày (Mon…Sun) và giờ **từ** / **đến**; nút **Office hours** đặt Thứ Hai đến Thứ Sáu, 08:00–17:30. Giờ **đến** không sau giờ **từ** thì khoảng đó chạy qua nửa đêm (`Runs past midnight`). Ngoài lịch, dòng trạng thái là `Off until <giờ>`; **On for** vẫn dùng được để bật thêm ngoài lịch.
- **Always**: lúc nào cũng cho phép; **On for** không còn.

Câu hỏi đã gửi mà khoảng thời gian cho phép kết thúc trước khi bạn trả lời: tin nhắn được sửa thành `— Telegram is off until <giờ>` (hoặc `— Telegram is off; answer in arcterm` nếu không có gì sẽ bật lại), và câu hỏi được gửi lại khi tới giờ cho phép nếu nó vẫn còn mở.

Dòng trạng thái cho biết arcterm đang ở đâu:

| Dòng trạng thái | Nghĩa |
|---|---|
| `Paired with <chat> · Off until Mon 08:00` / `Off — turn it on for a while` | Đã ghép, nhưng ngoài thời gian cho phép: không kết nối. |
| `Paired with <chat> · connects only when an agent asks` | Trong thời gian cho phép, đang chờ một câu hỏi. |
| `Paired with <chat> · Connected · 1 question open` | Đang kết nối, `n` câu hỏi đang chờ trả lời ở Telegram. |

Sau đó, mỗi câu hỏi tới như một tin nhắn có tên agent, nội dung câu hỏi và các lựa chọn là nút:

- **Bấm một nút** để trả lời ngay; tin nhắn đổi thành `✓ <lựa chọn>` và mất nút. Câu hỏi chọn nhiều lựa chọn hiện nút bật/tắt và nút **Send**.
- **Reply** (trả lời có trích dẫn) vào tin nhắn để trả lời bằng chữ của bạn.
- Một ask có nhiều câu hỏi được gửi từng câu một, và các câu trả lời chỉ gửi đi cùng lúc sau câu cuối, như bảng hỏi trong cockpit.
- Câu đã được trả lời ở nơi khác (trong app, bởi Gatekeeper, bởi lead của run, hoặc agent đã đi tiếp) thì tin nhắn đổi thành `✓ Answered in arcterm`.
- Một ask chờ chưa tới 8 giây thì chưa gửi, để câu mà Gatekeeper trả lời trong vài giây không tới điện thoại bạn.

Chỉ **nội dung câu hỏi** được gửi: không có transcript, không có nội dung file, không có đầu vào của công cụ. Telegram **không** làm được gì khác: không gửi prompt, không bắt đầu hay dừng agent hay run, không đọc transcript. Nó chỉ trả lời những câu hỏi đang chờ.

**Unpair** (hiện ở dòng trạng thái khi đã ghép) xóa chat đã ghép; bot ngừng gửi cho tới khi bạn ghép lại. Tắt công tắc cũng ngừng gửi. Trạng thái bật/tắt, chat đã ghép và thời gian cho phép (chế độ, lịch, **On for**) chỉ lưu trên máy này, không đồng bộ qua vault.

### Cho AI nền chạy

Một số tính năng của arcterm tự gọi model nền (phân loại session, tóm tắt liên tục, "volunteer judge", đặt tên session pi). Chúng cần một runtime ở trang **Background AI**:

1. Thẻ **Runtime**: chọn **OpenRouter** (mặc định khi để trống) hoặc một harness đã cài (mỗi dòng ghi `installed` / `not installed`).
2. Chọn OpenRouter thì ở thẻ **OpenRouter** dán **OpenRouter API key** vào ô bí mật rồi Enter. Khóa nằm trong kho bí mật của hệ điều hành, không bao giờ hiện lại; ô ghi "Key stored" và có nút **Clear**. Chưa có khóa thì thẻ cảnh báo "background AI features stay off until a key is stored".
3. **Cheap model**: model OpenRouter dùng cho các việc trên (chỉ có tác dụng với OpenRouter).

### Cập nhật Claude Code và các harness khác

Trang **About**, thẻ **Coding agents** liệt kê mỗi harness đã cài với phiên bản. Khi có bản mới hơn, dòng đó có nhãn "N available" và nút **Update** chạy lệnh cập nhật của chính harness. Các session đang mở giữ bản cũ đến khi khởi động lại. Công tắc **Check for harness updates** (mặc định bật) cho arcterm hỏi npm mỗi 6 giờ và nhắc một lần khi có bản mới.

## Các trang

### General

| Thẻ | Mục | Ghi chú |
|---|---|---|
| **Startup** | **Startup surface** | Surface mở khi khởi động. **Last opened** (mặc định) mở lại surface bạn rời; hoặc Cockpit, Jarvis, Usage, Code, Diff. |
| | **Show details rail by default** | Rail chi tiết của từng agent trên Agent (file đổi, artifact, upload, terminal). |
| **Menu bar** | **Menu bar icon** (`app:tray`) | Biểu tượng của arcterm cạnh đồng hồ: việc gấp đang chờ bạn trên máy này, bộ nhớ, CPU và đĩa, một cú bấm là mở. |
| | **Free memory beside the icon** (`app:traymemory`) | Dung lượng RAM còn trống, như thẻ Memory của popover đọc, cạnh biểu tượng (trên macOS), hoặc trong tooltip của biểu tượng khay (nơi khác). Theo kịp trong 10 giây. Trên macOS, số này chuyển đỏ khi áp lực bộ nhớ ở mức critical; tắt mục này thì một chấm đỏ thay nó. |
| | **CPU beside the icon** (`app:traycpu`, chỉ macOS) | Cả máy đang bận bao nhiêu phần trăm, cùng số với CPU trên app bar, đứng trước dung lượng RAM: `38% · 1.1 GB`. Cả hai đổi cùng lúc, mỗi 5 giây một lần đo. |
| **Notifications** | **OS notifications** (`notify:os`) | Thông báo hệ thống khi arcterm ở nền; bấm vào mở agent. |
| | **In-app toasts** (`notify:toast`) | Toast khi arcterm ở trước, trừ khi bạn đang nhìn đúng agent đó. |
| | **When an agent finishes** (`notify:reply`) | Báo cả khi agent xong một lượt, không chỉ khi nó cần bạn. Worker của run không bao giờ báo. |
| | **Telegram** (`telegram:enabled`) | Gửi câu hỏi đang chờ của agent tới Telegram của bạn để trả lời ngay ở đó. Xem [Trả lời câu hỏi của agent từ Telegram](#trả-lời-câu-hỏi-của-agent-từ-telegram). Mặc định tắt. |

Ba công tắc thông báo đầu mặc định bật; **Telegram** mặc định tắt.

### Appearance

| Thẻ | Mục | Ghi chú |
|---|---|---|
| **Theme** | Preset | Claude (mặc định), Graphite, Midnight, Slate, Carbon, Nocturne, One Dark, Monokai, Spider (bảng màu Claude với accent đỏ). |
| **Colors** | **Accent**, **Working / accept**, **Asking / attention**, **Blocked / reject** | Ghi đè màu vai trò; Accent có bảng màu sẵn và ô hex tùy ý. |
| **Fonts** | **Interface font** | Inter (mặc định), Hanken Grotesk, System UI. |
| | **Code font** | JetBrains Mono (mặc định), Hack, Fira Code. |
| **Agent sidebar** | **Model**, **Branch**, **Tokens**, **Age** | Những gì dòng thứ hai của một agent trong sidebar hiện; mặc định bật hết. Tắt một mục chỉ ẩn nó khỏi hàng, rail vẫn có. Lưu trên máy này. |

### Agents

Gồm bốn thẻ: **Claude account**, **GitHub accounts**, **Sleep idle agents** và **Launch flags**. Cách dùng của hai thẻ tài khoản ở phần "Làm thế nào" bên trên.

**Sleep idle agents** (bật sẵn, 30 phút): agent rảnh quá số phút này thì ngủ, tức tiến trình dừng để trả RAM nhưng hàng và hội thoại vẫn còn; **Wake**, hoặc một tin gửi tới nó, cho nó làm tiếp từ chỗ cũ. Khi RAM thiếu, agent rảnh lâu nhất ngủ sớm hơn. Agent Claude rảnh mà tiến trình của nó đã phình quá 1.5 GB thì ngủ sau một phút rảnh, không đợi hết số phút (Claude Code có lúc tự ngốn CPU khi rảnh và RAM lớn dần mãi). Không bao giờ ngủ: agent bạn đang xem (kể cả khi bạn chuyển sang cửa sổ khác mà nó vẫn hiện trên Agent), agent của run, agent còn việc chạy nền.

**Compact before the cache goes cold** (bật sẵn, từ 100k token): agent Claude có context lớn được compact lúc prompt cache còn nóng: ngay trước khi ngủ, hoặc, nếu nó không ngủ, khi nó rảnh và cache chỉ còn 5 phút. Lượt đánh thức nó sau đó chỉ đọc bản tóm tắt thay vì ghi lại cả cuộc hội thoại với giá gấp đôi input. Bấm Sleep trên agent như vậy thì nó compact trước, rồi ngủ khi bản tóm tắt xong. Lệnh compact đi qua kênh của Claude mod, không gõ vào ô nhập, nên chữ bạn đang gõ dở không bị đụng tới; agent không có kênh đó thì không bị compact. Claude Code từ chối compact lúc đó thì lệnh bị bỏ chứ không xếp hàng chờ (xếp hàng, nó chạy trước tin kế tiếp bạn gửi và tin đó mất), và agent ngủ không compact sau 10 phút. Tin bạn gửi agent trong lúc nó chờ compact để ngủ thì huỷ giấc ngủ đó, và thời gian rảnh của agent tính lại từ tin ấy. **When context is over** đặt ngưỡng (bước 25k).

### Runs & limits

Route mà run mới đi, bao nhiêu thứ chạy cùng lúc, và khi nào một lần spawn tốn kém phải hỏi bạn trước. Các mục có mặc định riêng, nên để trống thì không có chấm thay đổi; cột Mặc định là giá trị arcterm dùng khi bạn chưa đặt.

| Thẻ | Mục | Mặc định | Ghi chú |
|---|---|---|---|
| **Runs** | **Run route** | | Harness và model cho run mới. Xem "Chọn model cho run mới". |
| | **Active runs at once** (`runs:maxactive`) | 3 | Run xếp hàng chờ khi đã có từng này run đang chạy. 0 là không giới hạn. Bước 1, từ 0 đến 10. |
| | **Tell the session that started a run** (`runs:wakeorigin`) | Bật | Nhắn session đã bắt đầu run khi run land, để nó nhận kết quả. Cũng đánh thức một agent đang ngủ để nó nhận thông báo "worker rảnh" của worker nó khởi động (`wsh agents start`, xem [Worker của agent](agent.md#worker-của-agent)). Tắt thì không có tin nào gửi cho session đó khi run land, và thông báo của worker chỉ đi khi agent cha đang thức và rảnh, còn agent cha ngủ thì nó chờ. |
| **While work runs** | **Keep the Mac awake** (`power:keepawake`) | Bật | Khi một agent đang làm, một run đang chạy hay một lệnh nặng đang chạy, máy không ngủ lúc rảnh. Màn hình vẫn tắt; khi dùng pin thì buông dưới 20%. |
| | **Heavy jobs** (`jobs:mode` + `jobs:slots`) | Auto | Build, typecheck và cả bộ test xếp hàng chờ lượt. **Auto** cho một lệnh chạy khi RAM còn đủ và CPU còn chỗ (tối đa một lệnh nặng cho mỗi 6 luồng CPU); **1**–**4** giới hạn số lệnh chạy cùng lúc; **Off** không bao giờ chờ. Ghi đúng những gì popover **Jobs** ghi: Auto → `jobs:mode: "auto"`, Off → `"off"`, một số → `jobs:mode: "slots"` kèm `jobs:slots`. |
| **Token burn** | **Ask before a costly spawn** (`tokengate:enabled`) | Bật | Một lần gọi `Agent`, `Task` hay `Workflow` mà vượt một kiểm tra bên dưới thì chờ thẻ **Token burn** cho bạn đồng ý. Tắt thì năm ngưỡng dưới mờ đi. |
| | **A spawn's share of the 5-hour window** (`tokengate:sharepct`) | 10% | Hỏi khi một lần spawn tốn chừng này cửa sổ 5 giờ. Bước 5%. |
| | **5-hour window used** (`tokengate:windowpct`) | 70% | Hỏi khi cửa sổ 5 giờ đã dùng chừng này. Bước 5%. |
| | **Agents started together** (`tokengate:agents`) | 3 | Hỏi khi một lần gọi khởi chạy chừng này agent. Worker tính vào: mỗi lần `wsh agents start` là một agent, cộng các lần start của cùng agent đó trong 10 giây trước. |
| | **Week used** (`tokengate:weekpct`) | 80% | Hỏi khi cửa sổ tuần đã dùng chừng này. Bước 5%. |
| | **The asking session's share** (`tokengate:sessionpct`) | 25% | Hỏi khi session đang hỏi đã dùng chừng này cửa sổ 5 giờ. Bước 5%. |

Chân thẻ **Token burn** ghi "0 turns a check off.": đặt một ngưỡng là 0 thì kiểm tra đó tắt. Chi tiết các kiểm tra ở cuối trang này.

### Terminal

Áp dụng cho mọi terminal của agent và shell.

| Thẻ | Mục | Mặc định |
|---|---|---|
| **Text** | **Terminal font** (JetBrains Mono, Hack, Fira Code) | JetBrains Mono |
| | **Font size** (px) | 14 |
| **Cursor** | **Cursor style**: Block, Bar, Underline | Bar |
| | **Cursor blink** | Bật |
| **Behavior** | **Scrollback** (số dòng lịch sử mỗi terminal, bước 250) | 1000 nếu chưa đặt |
| | **Copy on select** (bôi đen là copy luôn) | Tắt: bôi đen chỉ để đánh dấu chỗ đang đọc; copy bằng `Ctrl+C` khi đang có vùng bôi đen (`⌘C` trên Mac), không có vùng bôi đen thì `Ctrl+C` vẫn là interrupt |

### Background AI

| Thẻ | Mục | Ghi chú |
|---|---|---|
| **Runtime** | Chọn runtime | OpenRouter hoặc harness đã cài. Để trống là OpenRouter. |
| **OpenRouter** | **OpenRouter API key**, **Cheap model** | Khóa lưu trong kho bí mật của hệ điều hành. Ô **Cheap model** gợi ý ví dụ `deepseek/deepseek-v4-flash`; bị khóa khi runtime không phải OpenRouter. |

### Jarvis & Office

Ba thẻ: **Jarvis**, **Folding** và **Office**.

| Thẻ | Mục | Ghi chú |
|---|---|---|
| **Jarvis** | **Character** | **Sprout** (mặc định), **Minion** hoặc **Spider-Man**: con vật đi dọc mép dưới cửa sổ, con Sprout thu nhỏ của Float và dấu trên thanh Float đều vẽ theo nhân vật này. Dấu và trang phục giống nhau cho cả ba. Spider-Man mặc bộ Homecoming khi làm việc và là Peter Parker khi rảnh; đi nghiêng trên mép dưới cửa sổ, bắn tơ khi nói, treo trên tơ khi bị kéo, thỉnh thoảng bò ngược và treo dưới app bar (rê chuột vào là xuống), và ngồi trên nóc nhà khi gập cửa sổ. |
| | Trang phục | **Flag shirt**, **Holds the flag** hoặc **Off**. Vào 30/4, 1/5 và 2/9 Jarvis mặc áo cờ kể cả khi tắt. |
| | **Jarvis quotes** | Bật (mặc định): thỉnh thoảng, khi không có gì chờ bạn, Jarvis nói một câu danh ngôn về lập trình. |
| **Folding** | **Minimize** (`window:minimize`) | Nút minimize (cả nút vàng và `⌘M` trên macOS) thu cửa sổ vào Sprout (`sprout`, mặc định) hay đưa xuống Dock hoặc taskbar (`dock`). Nút **Sprout** trên app bar luôn thu vào Sprout. |
| | **Fold to** | Góc màn hình Sprout thu vào: trên trái, trên phải, dưới trái hay dưới phải (mặc định). Kéo Sprout đi chỗ khác thì lần thu sau về đúng chỗ đó (hiện *Where you dragged it*) cho đến khi bạn chọn lại một góc. Lưu theo máy, không đồng bộ. Cũng có ở chuột phải nút **Sprout** trên app bar → **Fold to**. |
| | **Fold when you leave** (`window:autosprout`) | Chuyển sang một app đang maximize hay fullscreen trên cùng màn hình với arcterm và ở đó khoảng 3 giây thì cửa sổ Full tự thu vào Sprout, nổi trên app đó; cửa sổ to nhưng không maximize, hộp thoại hay popup, app nằm cạnh, ở màn hình khác, chụp màn hình hay khoá máy thì không thu (trên macOS: một cửa sổ che từ 80% arcterm). Quay lại arcterm bằng cách nào cũng được (Alt+Tab, taskbar, bấm vào cửa sổ) thì cửa sổ tự mở ra. Mặc định tắt. Không thu khi đang ở Float, khi cửa sổ đang minimize, hay khi hộp thoại của arcterm (chọn file…) đang mở. Chuột phải nút **Sprout** trên app bar để bật/tắt nhanh. |
| **Office** | **Office animation**, **Work hours** | Người trong Office của Cockpit gõ phím, đi lại và vẫy tay; tắt thì mọi người đứng yên và sếp di chuyển ngay. Ngoài giờ làm việc và cả cuối tuần, Office tối đi, người rảnh về nhà và đèn bàn bật. Lưu trên máy này. |
| | **Office jingles**, **Boss sounds**, **Office music**, **Office volume** | Âm thanh của Office khi nó đang hiện và arcterm có focus: nhạc chiptune ngắn khi task xong, run land, có việc cần bạn hay task lỗi; tiếng bước chân và tiếng bump của sếp; một vòng nhạc cho giờ làm việc và một cho ngoài giờ; âm lượng chung. Phím `s` trong Office tắt mọi âm thanh. Lưu trên máy này. |

### Storage & sync

Thẻ đầu trang là **Vault & sync** (**Vault path**, **Sync remote** và dòng trạng thái đồng bộ; xem "Đổi nơi đặt vault hoặc bật đồng bộ vault"). Phần còn lại là những gì arcterm và các agent để lại trên đĩa, và nút dọn từng phần. Dưới thẻ Vault, đầu trang ghi tổng dung lượng và phần dọn được, nút **Rescan** và giờ quét gần nhất. Lần dọn nào cũng hỏi xác nhận trước, nói rõ cái gì đi và lấy lại bao nhiêu. Thứ đang dùng không bao giờ bị xóa: mục bị bỏ qua vẫn nằm trong danh sách, lý do ghi bên cạnh.

| Thẻ | Dọn gì | Ghi chú |
|---|---|---|
| **Run worktrees** | Worktree của run đã xong, trong thư mục cây chung của engine (`%LOCALAPPDATA%rc-wt`, `~/Library/Caches/arc-wt` trên Mac) và trong `.waveterm/worktrees` của từng project. Nhánh `wave/<run>` vẫn giữ. | Không bao giờ dọn worktree của run còn chạy hoặc còn đang land, hay cây engine đang xóa dở. Worktree có thay đổi chưa commit nằm ngoài **Clean all**: nút trên chính hàng của nó xóa sau khi xác nhận rằng các thay đổi đó sẽ mất. Cây mà store của app này không có run của nó, trong `arc-wt` hay trong `.waveterm/worktrees` của một project (của bản arcterm kia, dev, bản cài hay app của một Final, vốn cùng thấy các cây này, hoặc run đã xóa), cũng chỉ xóa bằng nút trên hàng của nó, không bao giờ bằng auto-clean hay **Clean all**. |
| **Old Claude sessions** | Transcript trong `~/.claude/projects` không đổi từ 7, 30 (mặc định) hoặc 90 ngày. | Chuyển vào `~/.arc/trash`, nằm đó 7 ngày rồi mới xóa hẳn. Session đang mở trong một tab được giữ. |
| **Logs, cache and trash** | Log đã cuộn (`waveapp.1.log`), thùng rác session và cache của giao diện. | Thùng rác bị xóa hẳn ngay. Cache được xóa lần sau arcterm mở. Bản dev trên macOS không có mục cache, vì nó dùng chung cache với bản cài. |
| **Build output** | `node_modules`, `target`, `dist`, `build`, `.next`, `__pycache__` mà git bỏ qua trong các project của bạn. | Mỗi project một nút **Remove**, không có Clean all. Thư mục có file git đang theo dõi không bao giờ bị xóa. Project có agent đang làm hoặc run đang chạy bị từ chối. |
| **Design canvases** | Các canvas `.dc.html` mà agent vẽ bằng skill arc:design, trong `.superpowers/design` của từng project. | Thẻ chỉ ghi dung lượng, số canvas và nút **Open the gallery** (mở Library → Canvases), không liệt kê từng cái và không có Clean all. Canvas ở lại cho đến khi bạn dọn trong thư viện bằng **Clean up**, nơi bạn xem từng cái trước khi nó vào `~/.arc/trash`, nằm đó 7 ngày rồi mới xóa hẳn. |
| **Auto-clean** | **Clean the safe parts daily** (`storage:autoclean`, bật sẵn), **Remind me above** (`storage:nudgegb`, 2 GB), **Agents delete a canvas when its feature ships** (`storage:canvasonship`, tắt sẵn) | Mỗi ngày (lần đầu 2 phút sau khi mở app), dọn worktree của run đã xong không có thay đổi và log cuộn cũ hơn 7 ngày. Session, build output, canvas và cache chờ bạn. Khi dọn được nhiều hơn ngưỡng, một toast mở trang này, mỗi ngày tối đa một lần. Công tắc canvas không dọn gì theo lịch: agent đọc nó qua `wsh canvas policy`. Tắt thì agent giữ mọi canvas và chỉ liệt kê những cái đã ship khi bạn nhờ dọn; bật thì agent xóa canvas khi tính năng của nó đã ship. |

### About

| Thẻ | Mục | Ghi chú |
|---|---|---|
| **Versions** | **App version**, **Backend version**, **Backend build time**, **Platform** | Nếu backend khác phiên bản app, đầu thẻ cảnh báo `dist/bin` cũ: chạy `task build:backend` rồi khởi động lại. |
| **Coding agents** | Danh sách harness, **Check for harness updates** | Xem "Cập nhật Claude Code và các harness khác". |

## Những thứ nằm ngoài Settings

- **Phím tắt** cố định, không đổi được: [Phím tắt](../keyboard-shortcuts.md).
- **Instructions và skills** dùng chung cho các harness: [Setup](setup.md).
- **Thư viện tool** (lazygit, yazi, btop…) nằm ở Setup → Tools, không ở Settings: các tool bạn thêm được lưu trong `tools.json` ở thư mục `config`, cạnh `settings.json` (arcterm đọc lại khi file đổi). Danh sách tool ghim trong Open a tool chỉ lưu trên máy này. Cách dùng: [Agent → Tools](agent.md#tools).
- **Giới hạn và tiêu thụ quota**: [Usage](usage.md).
- **Cách chạy lệnh nặng** (`jobs:mode`, `jobs:slots`): lệnh nặng (build, typecheck, cả bộ test) của mọi agent và run xếp chung một hàng đợi. `jobs:mode` = `auto` (mặc định) cho chạy khi RAM còn đủ, tối đa một lệnh nặng cho mỗi 6 luồng CPU (2 trên máy 12 luồng, 1 trên máy 8 luồng); `slots` giới hạn thêm ở `jobs:slots` lệnh cùng lúc (1–4, mặc định 1); `off` tắt hàng đợi, mọi lệnh chạy ngay. `jobs:pauseuntil` (Unix ms) tắt hàng đợi đến giờ đó, do nút **Pause 1h / 4h** ghi. Trên macOS, "RAM đủ" đọc theo memory pressure của hệ điều hành; trên Windows, theo commit charge so với RAM thật. Mục **Heavy jobs** ở trang **Runs & limits** ghi đúng hai khóa này; bộ chọn **Slots** ở popover **Jobs** (command palette → **Jobs**) ghi cùng chúng (kèm **Pause 1h / 4h**, không có mục trong Settings), xem [Usage → Hàng đợi lệnh nặng](usage.md#hàng-đợi-lệnh-nặng).
- **Thẻ Token burn** (`tokengate:enabled`, `tokengate:sharepct`, `tokengate:windowpct`, `tokengate:agents`, `tokengate:weekpct`, `tokengate:sessionpct`): trước khi một agent Claude chạy `Agent`, `Task` hay `Workflow`, arcterm bật thẻ **Token burn** thành hộp thoại nổi trên mọi màn, kể cả terminal của chính agent đó (thẻ liệt kê từng subagent với model nó sẽ chạy và việc của nó; **Later** ẩn thẻ, để lại một dải trên terminal có nút **Answer** gọi lại), khi lần spawn sẽ tốn từ `tokengate:sharepct` % cửa sổ 5 giờ (mặc định 10), khi cửa sổ đã dùng từ `tokengate:windowpct` % (mặc định 70), khi cửa sổ tuần đã dùng từ `tokengate:weekpct` % (mặc định 80), khi chính session đó, tính cả subagent của nó, đã dùng từ `tokengate:sessionpct` % cửa sổ 5 giờ (mặc định 25), khi nhóm khởi chạy từ `tokengate:agents` agent cùng lúc (mặc định 3), hoặc khi đó là một Workflow. Một agent chạy `wsh agents start` cũng hỏi cổng này trước khi worker mở (thẻ ghi "start a worker"). Chi phí mỗi agent lấy từ các subagent cùng loại đã chạy xong (thẻ **Subagent cost** trong [Usage](usage.md)). Đặt một ngưỡng là `0` để tắt quy tắc đó; `tokengate:enabled` = `false` tắt hẳn thẻ. Sáu khóa này là thẻ **Token burn** của trang **Runs & limits**.
- **Repo của agent xử lý báo lỗi** (`bugreport:repo`): thư mục checkout của chính arcterm, nơi agent mà nút **Xử lý** của Jarvis mở làm việc với các báo lỗi gửi từ hộp báo lỗi (command palette → **Báo lỗi arcterm**, hoặc `Ctrl+Alt+R`). Để trống là arcterm tìm trong các project đã đăng ký một thư mục có `Taskfile.yml`, `src-tauri/` và `go.mod` của `github.com/wavetermdev/waveterm`; đã đặt mà thư mục không còn thì coi như chưa tìm thấy. Khóa này không có mục trong Settings: dòng **Không tìm thấy repo arcterm** trong Waiting on you của Jarvis có nút **Chọn thư mục…** ghi nó.
