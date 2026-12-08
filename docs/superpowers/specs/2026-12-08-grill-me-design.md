# Grill me: agent chất vấn bạn

Một skill phỏng vấn ngược: bạn mang tới một ý còn lỏng, agent hỏi dồn theo đợt cho tới khi không còn
giả định nào chưa nói ra. Lấy từ `/grill-me` của aihero.dev (https://www.aihero.dev/skills-grill-me),
giữ nguyên nhịp và tinh thần stateless của nó, nối vào những thứ arcterm đã có ở hai chỗ: lúc gặp câu
phải nhìn mới trả lời được, và lúc kết.

Toàn bộ thiết kế này đẻ ra **một file `SKILL.md`**. Không SQL migration, không wshrpc, không frontend,
không `task generate`.

## Grill me là gì

Bạn mang tới một ý còn lỏng — một tính năng, một hướng sản phẩm, một quyết định, một bài viết — và
agent phỏng vấn bạn. Nó hỏi hết nhánh này sang nhánh khác và dừng khi không còn giả định nào chưa nói
ra. Kết quả là ý trong đầu bạn rõ ra, không phải một bản chấm điểm.

Hai kiểu buổi grill, cùng một cách hỏi:

- **Chốt một ý**: bạn đang định làm gì đó và cần chắc trước khi bắt tay. Buổi grill dừng khi bạn đủ
  chắc để làm.
- **Đào sâu**: bạn chỉ muốn hiểu một thứ cho tới nơi, không có gì phải quyết cuối buổi. Buổi grill vẫn
  dừng khi hết câu để hỏi, nhưng không đẩy bạn tới một lựa chọn.

Agent không chọn kiểu cho bạn ở đầu buổi; kiểu nào lộ ra trong lúc hỏi.

## Trong buổi grill, không gọi brainstorming

*Agent's call:* `SKILL.md` phải nói thẳng rằng trong suốt buổi grill, agent **không** gọi
`superpowers:brainstorming`, `superpowers:writing-plans` hay `arc:brainstorm`. Grill chính là process
skill của phiên đó.

Không có câu này thì tính năng tự huỷ: `superpowers:using-superpowers` bắt buộc gọi skill nào có dù 1%
khả năng áp dụng, process skill trước implementation skill, và mô tả của `brainstorming` là "You MUST
use this before any creative work". Người dùng mở lời bằng đúng trigger của nó ("tôi đang định làm X,
grill tôi đi"), nên việc đầu tiên agent làm sẽ là mở brainstorm và hỏi **từng câu một** — đúng cái nhịp
mà bản thiết kế này nói là thứ duy nhất phân biệt grill với brainstorm. "Phiên trắng, tắt plan mode"
không chặn được một skill mà harness bắt buộc.

Lệnh cấm này **hết hiệu lực ở chỗ kết**: khi buổi grill đã dừng và người dùng chọn bước tiếp, các skill
thường lệ áp dụng lại như bình thường.

## Grill về cái gì

Bất cứ ý nào đáng xem xét nghiêm túc. Không giới hạn ở code và không cần repo.

Gọi nó sớm, ngay khi ý còn lỏng — mơ hồ không phải lý do để chờ. Nếu đã mô tả chính xác được rồi thì
không cần grill nữa.

Mở phiên trắng, đừng grill chồng lên một plan mà agent đã viết sẵn.

## Nhịp hỏi

Theo đợt, như nguồn. Mỗi đợt quét hết **frontier** — mọi câu mà tiền đề đã được trả lời — có thể hơn
mười câu, hiện thành một danh sách đánh số. Bạn trả lời cả đợt trong một tin nhắn, đợt sau xây trên
đợt trước.

Đếm đợt, đừng đếm câu: nguồn gọi 46 câu trong 4 đợt là một buổi bình thường. Không bao giờ hỏi một câu
phụ thuộc vào câu trả lời chưa nghe. Buổi grill kết thúc khi frontier rỗng.

Nhịp này là thứ duy nhất làm grill khác brainstorm. Bỏ nó đi thì grill chỉ còn là brainstorm không
pane, tức là một bản nghèo hơn của thứ đã có.

Mặt trái có thật và chính nguồn cảnh báo: một danh sách dài dễ bị trả lời cho xong, mà một buổi grill
không có lần nào bạn phản đối là buổi không cần thiết.

## Câu phải nhìn mới trả lời được

Có loại câu hỏi mồm không ra: "một form dài hay ba trang?", "tương tác này nên cho cảm giác thế nào?".
Phải có cái để phản ứng mới trả lời được. Nguồn gọi là *ungrillable* và bảo dừng grill, dựng một bản
vứt đi bằng skill `prototype` riêng của họ, nhìn nó, rồi quay lại trả lời một dòng.

arcterm không có `prototype`, nhưng có sẵn hai thứ làm đúng việc đó, nên agent dựng luôn:

- Câu về UI: một board `arc:design` dưới `.superpowers/design/<topic>/`, bạn mở xem.
- Câu chỉ cần một hình phác: `arc:visual` viết một file HTML dưới `~/.arc/visuals`, Chat vẽ thẳng vào
  câu trả lời.

Xem xong bạn trả lời một dòng và buổi grill chạy tiếp. Một câu không trả lời nổi là dấu hiệu phải dựng
thử, không phải để đoán.

*Agent's call:* hai nhánh không ngang quyền nhau, vì `arc:design` cần một repo. Bước 3 của
`skills/design/SKILL.md` chạy `git check-ignore -q .superpowers/design` và từ chối viết cho tới khi
`.superpowers/` được ignore; ngoài repo thì lệnh đó không có câu trả lời, trong một repo lạ thì nó làm
bẩn cây của người khác. Nên:

- Trong repo có `.superpowers/` đã ignore: dùng `arc:design`.
- Ngoài repo, hoặc repo chưa ignore `.superpowers/`: chỉ `arc:visual`, vốn viết vào
  `~/.arc/visuals/` — đường tuyệt đối, không dính repo nào.

*Agent's call:* board và file visual **không** thuộc luật "buổi grill không ghi gì cả": chúng là output
của công cụ, không phải bản ghi của buổi grill. Grill cũng không xoá chúng — luật `delete-on-ship` của
`arc:design` không kích hoạt vì grill không ship gì, nên board nằm lại như file nháp trong thư mục đã
gitignore.

Chọn như vậy vì nó khớp luật đã có trong `AGENTS.md`: sắp vẽ một mockup UI hay nêu các lựa chọn khác
nhau ở UI thì dùng `arc:design`, ở bất kỳ phiên nào. Đổi lại, dựng board là một đoạn làm việc thật, có
thể vài phút, chen vào giữa buổi hỏi — nên agent phải chặt tay khi quyết câu nào đáng dựng.

## Chỗ kết của buổi grill

Buổi nào hoá ra có việc phải làm thì agent chào mời ngay trong cùng phiên: viết spec, mở brainstorm,
hay chạy một run. Buổi chỉ đào sâu thì không chào gì.

Chào mời trong chính phiên đó, không mở phiên mới: nguồn nói ngữ cảnh vừa dựng mới là thứ đáng giá.
Đây là chỗ arcterm thay `to-spec` của nguồn bằng chuỗi đã có của mình (`arc:handoff`, `arc:brainstorm`,
`wsh runs start`).

Ngoài lời mời đó, buổi grill không ghi gì cả: không file, không pane, không bản ghi.

*Agent's call:* lời mời là **văn xuôi trong câu trả lời**, không phải `AskUserQuestion`, và tuyệt đối
không mang header `Handoff`. Header đó đã được giữ chỗ: `frontend/app/view/agents/chathandoff.ts` có
`HANDOFF_HEADER = "Handoff"` và `isHandoffAsk` khớp **mọi** ask một câu mang header ấy, rồi vẽ ra thẻ
plan-handoff với bốn nhãn cố định (`Arc engine`, `Arc engine, queued`, `Inline in this session`,
`Subagent-driven`) được map ngược theo nhãn. Một ask headed `Handoff` với ba lựa chọn khác sẽ vẽ bốn
dòng, ba dòng chết.

*Agent's call:* "viết spec" không do chính buổi grill viết — chọn nó là giao sang
`superpowers:writing-plans` ngay trong phiên, và chuỗi handoff thật (kèm thẻ bốn lựa chọn của
`arc:handoff`) diễn ra ở đó. Luật "không ghi gì" chỉ phủ **đoạn hỏi**.

*Agent's call:* "mở brainstorm" thì agent mang câu trả lời của buổi grill vào làm phần đã chốt sẵn —
viết thẳng thành part `yours` với `from: "buổi grill"` — chứ không hỏi lại từ đầu. Chúng *là* câu trả
lời của chính người dùng, và lý do ở lại trong cùng phiên là để không mất ngữ cảnh đó.

## Gọi nó thế nào

Bạn gõ lệnh gọi nó. Agent **không bao giờ** tự với tới, khác hẳn `arc:council` vốn được phép chào mời.

Mở trong một phiên trắng. Tắt plan mode: plan mode đẩy agent lao vào viết plan sớm thay vì hỏi. Dùng
model tốt nhất cho việc grill — phần hiện thực sau đó thì model rẻ hơn cũng được, vì nó chủ yếu đi
theo ngữ cảnh.

Gõ lệnh giữa một phiên đã chạy dở thì **nói một dòng rồi chạy tiếp**, không chặn. Agent gọi tên thứ
đang có trong phiên có thể làm lệch buổi grill — một plan đã viết, một hướng đã chốt — nói rằng phiên
trắng sẽ sạch hơn, rồi vẫn grill.

Không có cửa chặn nào: `SKILL.md` được đọc bên trong một phiên đang chạy, ở bất kỳ mode nào, nên không
có cách nào tự đặt hai điều kiện đó, và agent không đọc được trạng thái plan mode của chính nó. Bạn vừa
gõ xong ý của mình; bắt gõ lại ở phiên khác là mất đúng cái vừa gõ.

Đổi lại, một dòng cảnh báo dễ bị lướt qua và buổi grill vẫn chạy trên ngữ cảnh đã nghiêng — người build
viết dòng đó sao cho nó nêu **cụ thể** thứ gì trong phiên có thể làm lệch, chứ không phải một câu nhắc
chung chung.

*Agent's call:* skill ship kèm một delta cho runtime không phải Claude. Mọi skill trong vault được
chiếu sang pi, Codex và OpenCode dưới tên trần, nơi không có lệnh `/` và lời hứa "không bao giờ tự với
tới" chỉ là chữ nhắm vào Claude. `pkg/agentsync/skills.go:159` đã có sẵn cơ chế:
`<skill>/.arc/<runtime>.yaml` là một mẩu frontmatter ghi đè. Người build đọc `deltaOverrides` để lấy
đúng tên runtime và viết description trơ cho từng cái.

## Chỗ đặt file

Cả hai chỗ, có thứ tự rõ ràng để không phạm luật "sửa nguồn, không sửa bản sao" của `AGENTS.md`:

- **Nguồn duy nhất**: `skills/grill-me/SKILL.md`, frontmatter `name: grill-me`, và thêm `grill-me` vào
  dòng `//go:embed` của `skills/skills.go`. Mọi lần sửa về sau đều sửa ở đây. arc mod liệt kê là
  `arc:grill-me`.
- **Bản dùng ngay**: chép y nguyên sang `~/.claude/skills/grill-me/SKILL.md`. Gõ `/grill-me` là chạy ở
  phiên sau, không phải build lại arcterm, không phải đóng agent nào.
- **Bản sao là tạm**: khi arcterm được build lại và `task install` chạy xong, arc mod đã có skill thật
  thì xoá bản dưới `~/.claude/skills/`. Để lâu thì hai file lệch nhau, và agent thấy hai skill gần trùng
  tên cùng lúc nên không biết gọi cái nào.

Cùng một tên `grill-me` ở cả hai chỗ, nên bản chép là **y nguyên thật**, không sửa một dòng nào, và
không lệch được. Bạn gõ `/grill-me` ngay bây giờ; sau khi build và `task install`, lệnh thành
`/arc:grill-me`.

Lý do tên phải khớp: tên gọi một skill lấy từ `name:` trong frontmatter, và `skills/skills_test.go` có
`frontmatterName` để ghim nó theo tên thư mục. Một bản chép y nguyên đặt trong thư mục khác tên sẽ vẫn
khai `name` cũ và vẫn được gọi bằng tên cũ.

*Agent's call:* bản chép tay không có dấu `.arc-managed` (`pkg/agentsync/skills.go:27`), nên
`pkg/agentsync` xem nó là skill harness-local chưa quản lý: nó hiện trong ma trận Skills của Setup và
**Manage N skills in arcterm** sẽ *chào mời* đưa nó vào vault. Chỉ là chào mời — từ chối là xong — nên
không đủ để bỏ nửa "dùng ngay" của thiết kế. Nhưng nhận lời thì sẽ chiếu một bản gần trùng sang mọi
harness, đứng cạnh bản thật.

*Agent's call:* việc xoá bản chép đi vào một dòng `- [ ]` trong `docs/hand-checks.md`, vì `task install`
là việc của người dùng chứ agent không chạy, nên không có mốc nào trong plan đóng được nó.

## Khác gì brainstorm và council review

**grill** — agent hỏi bạn. Không cần có sẵn gì cả, kể cả repo. Hỏi theo đợt, trong Chat, không pane.
Không đưa sẵn lựa chọn: bạn tự viết câu trả lời. Không ghi gì.

**brainstorm** — agent cũng hỏi bạn, nhưng để dựng một design giao cho engine. Từng câu một, có pane
riêng, có sẵn lựa chọn A/B/C kèm pros và cons để bấm, có judge cân các hướng, có builder check, có nút
approve mở run launcher. Ghi `brainstorm.json`, đẻ ra spec, rồi ra một run.

**council review** — bạn không trả lời gì cả. Một hội đồng expert chạy ba vòng `claude -p`, nói với
nhau về một vật thể đã có, rồi coordinator viết report. Tốn vài triệu token, có Token burn gate.

Theo thứ tự thời gian: grill (ý còn trong đầu) → brainstorm (biến ý thành spec) → council (soi cái đã
viết ra).

**Chỗ chồng lấn, nói thẳng:** grill và brainstorm trùng nhau ở đoạn đầu. Nếu buổi grill nào cũng kết
bằng spec thì nó đúng là brainstorm bản không pane. Bốn thứ giữ nó khác: hỏi theo đợt chứ không từng
câu; không có pane và không lưu gì; không đưa sẵn lựa chọn để bấm — mà chính nguồn cảnh báo rằng gật
đầu với một danh sách dài để lại cho bạn một plan bạn không thực sự quyết; và không giới hạn ở code.

## Giới hạn nguồn đặt ra, skill phải nói lại

- Tới khoảng **200 câu** thì scope có lẽ đã quá to: bảo agent chẻ việc ra rồi grill từng mảnh. Phiên
  quá dài rơi vào "dumb zone" khi context window đầy.
- Bạn làm chủ scope: phản đối câu hỏi nông, nói khi scope trôi, và trả lời "tôi không biết" khi đúng là
  không biết.
- Dấu hiệu một buổi grill có ích: bạn phản đối ít nhất một lần; các đợt sau xây trên câu trả lời đợt
  trước; bạn kết thúc ở một chỗ không ngờ; bạn bảo vệ được từng lựa chọn trước người không có mặt.

## Để lại cho người build

- **Ngôn ngữ**: viết `SKILL.md` bằng tiếng Anh, như mọi `SKILL.md` khác trong `skills/`.
- **Frontmatter `description`**: phải viết sao cho Claude **không** tự với tới. Đây là ràng buộc ngược
  với mọi skill khác trong repo, và là chỗ dễ làm hỏng nhất.
- **Tên**: thư mục `grill-me` ở cả repo lẫn bản chép, frontmatter `name: grill-me`. Cân nhắc thêm một
  case vào `skills/skills_test.go` ghim `name:` khớp tên thư mục cho skill này.
- **Một đợt bao nhiêu câu**: nguồn không ra số, chỉ nói quét hết frontier. Người build chọn cách đánh
  số và trình bày một đợt sao cho trả lời được trong một tin nhắn terminal.
- **Nếu vào repo**: thêm `grill-me` vào dòng `//go:embed` của `skills/skills.go`, và một dòng dưới `Added`
  trong `CHANGELOG.md` viết cho người dùng.

*Agent's call:* nguồn không đăng nội dung skill `grilling` nằm dưới `grill-me` và `grill-with-docs`, nên
`SKILL.md` này viết lại từ mô tả hành vi trên trang, không phải chép. `grill-with-docs` (bản có state,
ghi `GLOSSARY.md` và ADR) và `wayfinder` (việc quá lớn cho một phiên) để ngoài bản này.
