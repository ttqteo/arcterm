# Setup: instructions và skills dùng chung

Mỗi harness đọc chỉ dẫn và skill ở một chỗ khác nhau (`~/.claude/CLAUDE.md`, `~/.pi/agent/AGENTS.md`, `~/.codex/AGENTS.md`…). Nếu bạn muốn mọi agent tuân theo cùng một bộ quy tắc, việc tự chép tay ra từng nơi rất dễ lệch. Surface **Setup** giữ **một bản duy nhất** trong vault của arcterm rồi ghi nó vào mọi harness đã cài.

Setup có bốn tab:

- **Instructions**: một tài liệu Markdown chung, được chiếu vào file chỉ dẫn của từng harness.
- **Skills**: xem skill của mọi harness cạnh nhau, đưa chúng vào vault, và sửa hoặc tạo skill dùng chung ngay trong Setup.
- **Tools**: thư viện các tool TUI (lazygit, yazi, btop…) để cài và mở đúng thư mục. Tab này không dùng vault; xem [Agent → Tools](agent.md#tools).
- **Project**: mọi file định hình Claude Code trong một project (chỉ dẫn, memory, settings, skill, `.arc/setup`), đọc ngay trong app thay vì mở terminal. Tab này chỉ đọc và không dùng vault; xem [Project](#project-file-định-hình-claude-trong-một-project).

Mở bằng nav rail (nút **Setup** ở đáy) hoặc `Ctrl+G` rồi `.`. Instructions, Skills và Tools không lọc theo project; tab Project bắt đầu ở project đang lọc trên app bar. Mỗi lần mở surface, nó đọc lại từ đĩa, nên file bạn sửa ngoài arcterm không bị hiện cũ.

![Tab Instructions: cột trái liệt kê "For every harness" và các file của từng harness với trạng thái, ở giữa trình soạn thảo Markdown có số dòng và nút Discard / Save to N harnesses, bên phải ghi chú "How saving works"](images/setup-instructions.png)

## Vault là gì

Vault là một thư mục arcterm quản lý, mặc định `~/.waveterm/vault` (đổi ở **Settings → Storage & sync → Vault & sync → Vault path**, xem [Settings](settings.md#storage--sync)). Setup dùng hai phần của nó:

| Đường dẫn trong vault | Nội dung |
|---|---|
| `steering/AGENTS.md` | Tài liệu chỉ dẫn chung (tab **Instructions**) |
| `skills/<tên-skill>/` | Mỗi thư mục con là một skill dùng chung (tab **Skills**) |

Chiều đồng bộ là một chiều: vault → harness. arcterm không đọc ngược từ harness về vault, ngoài thao tác **Manage … in arcterm** mà bạn chủ động bấm. Nó cũng không bật hay tắt skill trong cấu hình riêng của harness.

arcterm chỉ đồng bộ vào harness mà bạn **đã dùng**: thư mục cấu hình của harness (ví dụ `~/.claude`, `~/.codex`) phải đã tồn tại. Harness chưa chạy lần nào hiện là **Not set up** và bị bỏ qua; arcterm không tự tạo cấu hình cho nó.

Việc đồng bộ chạy khi bạn bấm **Save** ở tab Instructions, khi bạn bấm **Save**, **Create and edit** hoặc **Manage … in arcterm** ở tab Skills, và mỗi lần bạn khởi chạy một agent (một harness không bao giờ khởi động với vùng chỉ dẫn cũ). Có thể chạy tay: `wsh agent-sync status` (xem từng harness phản ánh gì), `wsh agent-sync sync [--dry-run]` và `wsh agent-sync adopt [--apply]`.

## Sửa instructions dùng chung

1. Mở tab **Instructions**. Mục **For every harness** (đường dẫn `vault/steering/AGENTS.md`) đã được chọn sẵn ở cột trái.
2. Sửa nội dung trong trình soạn thảo ở giữa. Khi có thay đổi chưa lưu, cột trái hiện một chấm accent, và đầu trang ghi `N lines changed`.
3. Bấm **Save to N harnesses**. N là số harness đang có mặt trên máy. Lệnh lưu ghi tài liệu vào vault rồi chiếu ngay vào từng harness.
4. Muốn bỏ thay đổi thì bấm **Discard**.

Đầu trang bên phải ghi tình hình chung: `3 harnesses up to date`, hoặc `1 of 3 harnesses out of date`, hoặc `No harnesses set up`.

### Mỗi harness nhận gì

Cột **Harness files** liệt kê file chỉ dẫn của từng harness, đường dẫn đầy đủ (rê chuột để xem) và trạng thái:

| Harness | File chỉ dẫn |
|---|---|
| pi | `~/.pi/agent/AGENTS.md` |
| Claude Code | `~/.claude/CLAUDE.md` |
| Antigravity | `~/.gemini/config/AGENTS.md` |
| Codex | `~/.codex/AGENTS.md` |
| OpenCode | `~/.config/opencode/AGENTS.md` |

| Trạng thái | Nghĩa là |
|---|---|
| **Up to date** | Vùng của arcterm trong file khớp với tài liệu chung. |
| **Out of date** | File có vùng của arcterm nhưng nội dung đã khác tài liệu chung trong vault (vùng bị sửa tay, hoặc tài liệu chung vừa đổi ngoài arcterm). Bản nháp chưa lưu không tính. Lưu lại sẽ làm mới. |
| **Not written yet** | File chưa có, chưa có vùng của arcterm, hoặc tài liệu chung đang trống. |
| **Not set up** | Harness chưa có thư mục cấu hình; mờ đi và bị bỏ qua. |

arcterm chỉ ghi trong **vùng của nó**, giữa hai dòng đánh dấu:

```
<!-- ARC-STEERING:BEGIN (generated — do not edit; managed by Arc) -->
…tài liệu chung…
<!-- ARC-STEERING:END -->
```

Mọi thứ bạn viết ngoài hai dòng này được giữ nguyên. File chưa có vùng thì vùng được thêm vào cuối. Đừng sửa bên trong vùng: lần đồng bộ sau ghi đè.

### Khi file bị đổi trong lúc bạn đang sửa

Nếu tài liệu chung trong vault bị sửa ngoài arcterm kể từ lúc bạn mở nó (chẳng hạn bởi một agent hoặc bởi đồng bộ vault giữa các máy), lúc lưu bạn thấy thông báo **Changed on disk since you opened it** cùng hai nút:

- **Reload**: lấy bản hiện có trên đĩa và bỏ phần bạn đã gõ.
- **Overwrite**: ghi đè bằng bản của bạn.

Chưa chọn thì bản nháp của bạn được giữ nguyên, không mất.

## Quản lý skills

Tab **Skills** là một ma trận: mỗi hàng là một skill, mỗi cột là một harness có thư mục skill cố định (Claude Code, Antigravity, Codex, OpenCode). Cột của harness chưa dùng có nhãn **not set up**. pi không có cột: nó đọc skill từ danh sách đường dẫn trong `settings.json` của chính nó; `wsh agent-sync status` cho biết cấu hình đó có trỏ vào skill đã đồng bộ hay không.

Dòng đầu trang ghi tình hình (`19 skills · 3 managed by arcterm`), nút **New skill**, và nút **Manage N skills in arcterm** khi còn skill nằm ngoài vault (không còn thì nút ẩn).

<!-- shot: setup-skills.png | Tab Skills: ma trận skill × harness chia nhóm (Needs a decision, Differs between harnesses, Same copy in N harnesses, Only in …, Your skills, Ships with arcterm), một hàng được chọn và cột phải hiện "Where it lives" | Mở Setup, bấm tab **Skills** (`#setup-tab-skills`); hàng là `[role="row"]` trong `[aria-label="Skills by harness"]`. Cần vài skill nằm trong `~/.claude/skills` và `~/.codex/skills` để có nhóm khác nhau; các skill của arcterm luôn có mặt ở nhóm "Ships with arcterm" -->

### Đọc ma trận

Các hàng chia nhóm, theo thứ tự:

| Nhóm | Ý nghĩa |
|---|---|
| **Needs a decision** | Cùng tên nhưng phần thân `SKILL.md` khác nhau giữa các harness; arcterm không tự chọn bản nào. |
| **Differs between harnesses** | Khác nhau ở phần đầu (frontmatter) hoặc file đi kèm; arcterm giữ một bản dùng chung và ghi lại điểm khác của từng harness. |
| **Same copy in N harnesses** | Cùng một skill bạn đã chép tay vào nhiều harness. |
| **Only in <Harness>** | Skill chỉ có ở một harness. |
| **Your skills** | Skill của bạn đã nằm trong vault, được chép vào mọi harness. Sửa được bằng **Edit**. |
| **Ships with arcterm** | Skill đi kèm arcterm (xem dưới). Chỉ đọc. |

Ô trong ma trận:

| Ô | Nghĩa |
|---|---|
| **Up to date** | Bản arcterm chép vào thư mục skill của harness (trên máy này) khớp với vault. Không có gì được đẩy lên mạng. |
| **Out of date** | Bản trong thư mục của harness cũ hơn vault; lần Save hoặc lần khởi chạy agent kế tiếp chép lại. |
| **Own copy** | Thư mục cùng tên do bạn tự tạo (không có dấu của arcterm). arcterm không đọc, ghi hay xóa nó. |
| **Only here** / **Differs** / **Body differs** / **Overrides …** | Tình trạng của skill chưa được quản lý, so với bản gốc. |
| **Kept** / **Replaced** | Sau khi bạn chọn giữ bản của một harness: bản được giữ, và bản sẽ bị thay (cất đi, xem dưới). |
| — | Harness này không có skill đó. |

Bấm một hàng để xem chi tiết ở cột phải: mô tả của skill, nơi nó nằm (đường dẫn từng bản), điểm khác, và với skill trong vault là mục **Copied into**: thư mục skill của từng harness mà arcterm chép nó vào. Skill chưa được quản lý có nút **Open in Code** mở `SKILL.md` của nó trong [Code](code.md).

### Sửa và tạo skill

- **Sửa**: chọn một skill ở nhóm **Your skills** rồi bấm **Edit** ở chân cột phải. `SKILL.md` trong vault mở ngay trong cột phải (cột rộng ra); hàng đang có bản nháp hiện chữ **edited**. **Save** ghi vào vault rồi chép sang mọi harness ngay; **Discard** bỏ bản nháp. Bản nháp còn nguyên khi bạn chọn skill khác hay chuyển surface. Nếu file bị sửa ở chỗ khác trong lúc bạn soạn, Save báo **Reload** / **Overwrite** như tab Instructions.
- **Tạo**: bấm **New skill**, nhập tên (chữ thường, số và dấu gạch nối, như `trade-check`; không trùng skill nào đã có) và mô tả (agent đọc nó để biết khi nào dùng skill), rồi **Create and edit**. arcterm tạo `<vault>/skills/<tên>/SKILL.md`, chép vào mọi harness, và mở file trong trình soạn thảo.
- Skill đi kèm arcterm không có nút Edit: mỗi lần đồng bộ arcterm ghi đè lại chúng (xem dưới).

### Đưa skill vào vault

1. Với hàng ở nhóm **Needs a decision**, chọn trong mục **When arcterm manages it** ở cột phải: **Keep <Harness>'s copy** (mọi harness sẽ nhận bản đó; các bản khác được cất đi) hoặc **Leave these copies alone** (arcterm bỏ qua skill này).
2. Bấm **Manage N skills in arcterm** ở đầu trang. N đếm các skill sẽ được chuyển; skill ở nhóm "Needs a decision" mà chưa có lựa chọn thì bị bỏ qua và nằm yên.
3. arcterm chuyển mỗi skill vào `<vault>/skills/<tên>/`, biến bản của các harness khác thành phần ghi đè riêng của từng harness, xóa các bản chép tay đó, rồi ghi lại skill vào mọi harness.

Chi tiết cần biết:

- Bản bị bỏ khi bạn chọn **Keep** không bị xóa: nó được cất ở `<vault>/skills-replaced/<harness>/<tên>/` để khôi phục bằng tay.
- Phần khác biệt của từng harness nằm trong thư mục `.arc/` của skill, không bao giờ chép sang harness: `.arc/<harness>.yaml` là các dòng frontmatter ghi đè, `.arc/<harness>/…` là file đi kèm chỉ dành cho harness đó. Thư mục `.arc/` được giữ nguyên qua các lần đồng bộ.
- Mỗi thư mục skill arcterm ghi vào harness có file dấu `.arc-managed`. Thư mục không có dấu này là của bạn và không bao giờ bị ghi hay xóa. Skill rời khỏi vault thì bản đã ghi (có dấu) bị gỡ khỏi các harness.
- Setup chỉ sửa `SKILL.md`. File đi kèm khác của skill (script, tài liệu tham khảo) thì sửa trong `<vault>/skills/<tên>/` bằng trình soạn thảo bất kỳ; lần đồng bộ kế tiếp ghi chúng vào mọi harness.

### Skills đi kèm arcterm

arcterm mang theo mười lăm skill, được đưa vào `<vault>/skills/` ở mỗi lần đồng bộ (nên chúng luôn nằm ở nhóm **Ships with arcterm**) và từ đó chiếu vào mọi harness:

| Skill | Dùng khi |
|---|---|
| `arc:runs` | Agent cần bắt đầu, xem hoặc hủy một run (`wsh runs`), hoặc nhắn một agent khác (`wsh agents`). |
| `arc:cockpit` | Agent cần cho bạn xem một thứ trong cockpit hoặc điều khiển cockpit (`wsh ui`). |
| `arc:initiatives` | Việc quá lớn cho một run; theo dõi initiative nhiều chunk (`wsh effort`). |
| `arc:doc-review` | Agent vừa sửa xong một bài báo `.tex` hoặc ghi chú Markdown và cần bạn duyệt. |
| `arc:handoff` | Agent vừa viết xong một plan và hỏi bạn muốn thực hiện thế nào, hoặc vừa nhận kết quả một lần review (Chat vẽ cả hai thành thẻ). |
| `arc:design` | Làm bản mock UI nhiều artboard (`.dc.html`) trong thư mục tạm không commit; vẽ các phương án UI thành board thay vì ASCII. |
| `arc:brainstorm` | Agent đang brainstorm một tính năng; arcterm hiện pane [Brainstorm](brainstorm.md) cạnh terminal. |
| `arc:council` | Cuộc trò chuyện có một câu hỏi còn bỏ ngỏ, hoặc bạn bảo "hỏi council" ([Council](council.md)). |
| `arc:detach` | Agent khởi động dev server, database hay watcher mà bạn còn dùng tiếp (`wsh detach`). |
| `arc:learn` | Bạn sửa agent hoặc dặn "từ giờ luôn…"; lời đó thành một luật chờ bạn duyệt (`wsh learn note`). |
| `arc:notes` | Bạn bảo agent ghi lại một điều (`wsh note add`). |
| `arc:steps` | Agent bắt đầu việc từ ba bước trở lên; Chat hiện các bước thành checklist (khối `arc-steps`; Chat chỉ vẽ nó cho agent Claude Code). |
| `arc:conductor` | Arc khởi động agent làm conductor của một initiative (nút Run autonomously, `wsh effort auto`); luật của chế độ này, từ kickoff với bạn đến báo cáo cuối. |
| `arc:ux-check` | Trước khi báo xong việc UI: soát chuyển động của mọi thay đổi trạng thái, các trạng thái ít ai mở (rỗng, lỗi, chữ dài, hẹp, bàn phím), và xem thay đổi từng khung hình trong app đang chạy. |
| `arc:grill-me` | Bạn gõ `/arc:grill-me` để agent chất vấn bạn về một ý còn lỏng, hỏi theo từng đợt cho tới khi hết giả định chưa nói ra; agent không bao giờ tự chào mời skill này. |
| `arc:visual` | Một biểu đồ, hình minh họa hay widget nhỏ giải thích tốt hơn chữ; Chat vẽ nó ngay trong cuộc trò chuyện (khối `arc-visual`; Chat chỉ vẽ nó cho agent Claude Code). |

Với Claude Code, các skill này nằm trong arc mod (`~/.arc/claude-mod/skills/`, kèm luật bạn đã duyệt qua `wsh learn`) nên hiện tên `arc:<skill>`; harness khác (codex, pi…) đọc chúng từ vault với tên không có prefix (`runs`, `cockpit`, `initiatives`, `doc-review`, `handoff`, `design`, `brainstorm`, `council`, `detach`, `learn`, `notes`, `steps`, `conductor`, `ux-check`, `visual`, `grill-me`).

Chúng dạy agent cách dùng `wsh` và các quy ước của cockpit; xem [Tích hợp agent](agent-integration.md#skills-đi-kèm).

> Mỗi lần đồng bộ, arcterm ghi đè lại các skill đi kèm bằng bản của app. Đừng sửa chúng trong vault; chỉ thư mục `.arc/` của skill được giữ. Muốn một harness thấy bản khác, đặt phần khác biệt vào `.arc/<harness>.yaml`.

## Project: file định hình Claude trong một project

Tab **Project** liệt kê mọi file Claude Code đọc khi chạy trong một project đã đăng ký, cùng hai file toàn cục cũng áp dụng cho project đó. Cột trái là danh sách project. Tab bắt đầu ở project đang lọc trên app bar, hoặc ở project đầu tiên khi bộ lọc là "all". Khi chưa có project nào, tab ghi "No projects yet".

File chia thành sáu nhóm. Nhóm trống vẫn hiện một dòng "—" mờ, để bạn thấy file đó không có chứ không phải bị bỏ sót:

| Nhóm | File |
|---|---|
| Instructions | `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md`, `AGENTS.md`. File Claude đọc (file đầu tiên có trên đĩa, theo thứ tự này) mang ghi chú "Claude reads this"; `CLAUDE.local.md` cũng mang ghi chú đó khi có |
| Memory | `~/.claude/projects/<slug>/memory/*.md`: `MEMORY.md` trước, rồi các file chia theo `type` trong frontmatter (user, feedback, project, reference, rồi other) |
| Settings | `.claude/settings.json`, `.claude/settings.local.json`, `.mcp.json`. Dòng settings ghi số hook, `.mcp.json` ghi số MCP server, file không parse được ghi "invalid JSON" |
| Skills & agents | `.claude/skills/*/SKILL.md`, `.claude/agents/*.md`, `.claude/commands/*.md` |
| Setup | `.arc/setup` |
| Global (gập sẵn) | `~/.claude/CLAUDE.md`, `~/.claude/settings.json` |

Bấm vào một file để đọc nó ở rail bên phải. File Markdown hiện kèm thẻ frontmatter; JSON và `.arc/setup` hiện nguyên văn, kể cả JSON bị hỏng. Đầu rail có đường dẫn đầy đủ và nút **Copy path**. Tab đọc lại file khi bạn mở tab, khi đổi project và khi bấm ↻ (**Read the files again**). Tab không theo dõi file, nên một file bạn sửa ngoài arcterm chỉ hiện bản mới sau lần đọc lại kế tiếp. Nếu thư mục của project không còn, tab hiện một banner thay cho danh sách.
