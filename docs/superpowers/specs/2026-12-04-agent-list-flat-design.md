# Sidebar Agent: danh sách phẳng có thứ tự cố định, cây theo project thành tùy chọn

Ngày: 2026-12-04. Canvas: `.superpowers/design/agent-sidebar-numbers/project/`:
- `Tree.dc.html`: chế độ Flat.
- `ByProject.dc.html` và `BoardFolded.dc.html`: chế độ By project.
- `Motion-*.dc.html`: chuyển động.

Tiếp nối `2026-11-13-sidebar-declutter-design.md` (cột số thẳng hàng, 280px).

## Mục tiêu

Sidebar Agent vẫn rối dù đã có cột số thẳng hàng. Người dùng cần thấy RAM và token của từng agent, nên không bỏ số nào.
Chỗ rối là cấu trúc:
- Mỗi project tốn một dòng folder, kể cả khi folder chỉ có một agent.
- Agent ngủ hiện theo ba kiểu.
- Dòng 2 của row chỉ có số.

Thiết kế này đổi mặc định sang **danh sách phẳng (Flat)**:
- Không có folder.
- Thứ tự do người dùng đặt bằng kéo thả, row không tự đổi chỗ khi trạng thái đổi.

Cây theo project vẫn giữ, thành một lựa chọn trong Settings. Hai chế độ dùng chung một kiểu row.

Đã cân nhắc và bỏ: **xếp theo trạng thái** (asking → working → chưa đọc → idle). Row tự nhảy đi khi một agent đổi trạng
thái, nên người dùng click nhầm agent. Trạng thái đã đọc được từ glyph, badge và nền nhấp nháy của agent đang hỏi.

## Hiện nay

- `projectTree` (`agentsidebarmodel.ts:717`) dựng các row theo folder:
  - `group` cho mỗi project;
  - row của agent, run, council, board, split, plan đang chờ, run đang khởi động, agent bị giữ;
  - `asleep` (gom bởi `sleeperIds` / `gatherSleepers`, :552 / :595);
  - `divider`, rồi service và terminal.
- Board là một row trong folder. Các bubble của board nằm thụt dưới nó (`nestBubbles`, :486). Click row thì mở board
  (`BoardRow`, `agenttree.tsx`). Row board không đóng mở được.
- Dòng 2 của agent (`ParentRow`, `agenttree.tsx:1521`):
  - bên trái: model, branch không mặc định và các dòng tạm (brainstorm, run chip, job đang chờ);
  - bên phải: các cột `rowCols`.
- Kéo một agent (`agentdragstore.ts`) chỉ thả được vào ô grid hoặc lên board. Row gốc mờ còn 50% trong lúc kéo. Chưa
  có kéo để đổi thứ tự.
- Các trường của row nằm ở Settings → Appearance → Agent sidebar (`rowfields.ts`, `settingsmodel.ts:364`), lưu trong
  `agent.row.fields`.

## Thiết kế

### Setting

Settings → Appearance → Agent sidebar có thêm row **Agent list**, với hai lựa chọn **Flat** (mặc định) và **By project**.
Giá trị lưu ở `agent.tree.mode` (`"flat" | "project"`) bằng `atomWithStorage`. Đổi chế độ thì cây vẽ lại ngay, không có
hiệu ứng: danh sách dựng lại từ đầu, không row nào trượt từ chỗ cũ sang chỗ mới.

### Row (cả hai chế độ)

- **Dòng 1:** glyph trạng thái, tên, rồi badge chưa đọc, pin và ribbon "later" như hiện tại.
- **Dòng 2, bên trái, mờ:** chỗ agent nằm, rồi model và branch nếu đang bật. Chỗ nằm là:
  - chế độ Flat: `<project> › <board>`, hoặc `<project>`;
  - chế độ By project: không có gì.

  Agent nằm trong cụm board hoặc cụm run thì bỏ phần chỗ nằm, vì row cụm phía trên đã cho biết. Các dòng tạm hiện có
  vẫn thay chỗ model/branch như bây giờ, và đứng sau phần chỗ nằm. Khi chữ quá dài thì cắt phần đuôi.
- **Dòng 2, bên phải:** cột `rowCols` giữ nguyên (RAM ≥ 1 GB hiện màu cảnh báo).
- Trong chỗ nằm, tên board là link: rê chuột thì có gạch chân, click thì mở board (`openBoard`).

### Chế độ Flat

Danh sách là một chuỗi các mục. Mỗi mục là một agent đứng riêng hoặc một **cụm**. Cụm là những thứ người dùng tự nhóm:
- board cùng các bubble của nó;
- run (lead, worker, stage, done, queued như cây hiện tại);
- split.

Row đầu cụm không phải agent (row board, row run không có lead, row split) ghi project, mờ, ở bên phải. Row lead là
một row agent nên ghi chỗ nằm ở dòng 2 bên trái như mọi agent. Council, plan đang chờ, run đang khởi động và agent bị giữ là các mục riêng.

Thứ tự:
- Agent đã pin luôn ở đầu. Giữa các agent đã pin, thứ tự cũng là thứ tự thủ công: kéo thả đổi chỗ được giữa chúng.
- Các mục còn lại theo **thứ tự thủ công**. Thứ tự lưu theo id của mục (`agent.tree.order`, `atomWithStorage`, trên
  từng máy).
- Mục mới vào đầu, ngay dưới các mục đã pin.
- Mục đã đi rồi quay lại (agent được đánh thức) đứng lại chỗ cũ, nếu id của nó còn trong danh sách.
- Trạng thái đổi thì không row nào di chuyển.
- Ngoại lệ duy nhất (2026-12-13): bạn gửi tin cho một agent từ composer của arcterm (gửi thường, gửi đánh thức agent
  ngủ, trả lời câu hỏi của nó) thì mục của nó lên đầu thứ tự (`bumpAgentInTree`), nên đứng đầu block, folder hay danh
  sách; agent đã pin thì đứng đầu nhóm Pinned. Gõ thẳng vào TUI hay tin agent khác gửi qua `wsh agents send` không
  tính, vì hook không phân biệt được hai thứ đó.

Cuối danh sách:
1. Một row **"N asleep"** chung cho mọi project. Agent ngủ được gom theo quy tắc `sleeperIds` hiện có: sau 5 phút, trừ
   agent đang hỏi, đánh thức lỗi, bị crash, đã pin, hoặc run vừa xong. Row gom ribbon "later" và số chưa đọc của các
   agent bên trong. Mở ra thì có một dòng cho mỗi project kèm số agent, ribbon và badge của project đó. Mỗi dòng tự đóng
   mở. Agent ngủ đang mở trên surface đứng ngay trên row "N asleep", như `gatherSleepers` làm hiện nay.
2. Một `divider`, rồi service và terminal. Dòng 2 của mỗi row service và terminal ghi project.

Thẻ peek của cây thu gọn (`treepeekmodel.ts`) liệt kê các agent theo đúng thứ tự danh sách, trong một nhóm không có
tiêu đề project.

Bộ lọc project vẫn hoạt động: danh sách chỉ còn mục của project đó, giữ nguyên thứ tự, và chỗ nằm bỏ phần
`<project> ›`.

Ở chế độ này không còn các thao tác của folder (pin folder, đóng project, menu của folder). Muốn dùng thì chuyển sang
By project hoặc dùng bộ lọc project.

### Chế độ By project

Cây như hiện tại, với các thay đổi:
- Row mới (ở trên): dòng 2 không còn phần chỗ nằm.
- Agent ngủ gom như hiện nay: folder nào cũng gom, kể cả No folder; folder chỉ có agent ngủ thì row folder chính là
  nhóm đó (`allAsleep`), như bây giờ.
- Row board có mũi tên đóng mở.
- Kéo thả để đổi thứ tự **trong một folder**. Thứ tự dùng chung `agent.tree.order`, nên hai chế độ giữ cùng thứ tự
  tương đối.

### Kéo thả

Kéo một row hay một cụm (bắt từ row board hoặc row lead, cả khối đi theo). Chỗ thả quyết định việc xảy ra:

| Thả vào | Kết quả |
|---|---|
| Khe giữa hai mục | Đổi thứ tự. Một vạch accent 2px đánh dấu khe. |
| Row board | Agent thành bubble của board (như hiện nay). |
| Ô grid | Mở split (như hiện nay). |

Agent đã pin chỉ đổi chỗ được với các agent pin khác. Không thả được vào giữa một cụm: khe bên trong cụm không nhận.
Mọi chỗ thả đều nằm trong `agentdragstore` / `griddrop` hiện có. Phần mới chỉ là khe thả và việc ghi thứ tự.

### Mũi tên đóng mở của row board (cả hai chế độ)

- Một nút 16px ở đầu row board (⌄ khi mở, › khi thu gọn), có `aria-label`. Click phần còn lại của row vẫn mở board.
- Thu gọn: các bubble ẩn đi. Row board gom chấm xanh kèm số agent đang chạy, badge tổng lượt chưa đọc và tổng RAM.
  Bubble nào đang hỏi thì vẫn hiện bên dưới.
- Trạng thái thu gọn lưu theo board (`<project>/<boardId>`), dùng chung cho hai chế độ, trong một atom giống
  `openAsleepAtom`.

### Chuyển động

Mỗi chuyển động có một board trên canvas:

| Thay đổi | Chuyển động | Board |
|---|---|---|
| Kéo thả để đổi chỗ | Row gốc mờ còn 50% (như hiện nay); vạch khe bật tắt ngay, không fade. Thả xuống thì các row trượt vào chỗ mới bằng `layout="position"` trên `MOTION.spring`. | `Motion-Drag` |
| Đóng mở cụm board | `springReveal`; mũi tên xoay 140 ms trên Fluid ease; phần gom trên row board fade 140 ms. | `Motion-BoardFold` |
| Mở "N asleep" và từng dòng project | `springReveal`; mũi tên xoay 140 ms. | `Motion-Asleep` |
| Đổi chế độ, bộ lọc, số RAM và token, chọn bằng j/k, agent vào hoặc ra | Đứng yên, hoặc giữ như hiện nay. | `Motion-Still` |

Reduced motion: bỏ trượt và co giãn, chỉ giữ fade.

## Ngoài phạm vi

- Xếp theo trạng thái (đã bỏ, xem Mục tiêu).
- Đổi độ rộng cây (`agentTreeWidth` giữ nguyên).
- Sidecar và Cockpit.
- Kéo một agent từ project này sang project khác. Thả vào khe chỉ đổi thứ tự; project của agent là thư mục nó chạy.

## Kiểm tra

- Phần logic tách thành hàm thuần (`flatlist.ts`, `treeorder.ts`) có test kèm. Test gồm:
  - dựng danh sách Flat từ các row hiện có, gồm cụm, mục đã pin, agent ngủ và bộ lọc;
  - thứ tự thủ công: mục mới, mục quay lại, thả vào khe, agent pin, khe bên trong cụm;
  - trạng thái gom của board khi thu gọn, gồm cả bubble đang hỏi.
- Scenario CDP:
  - Flat;
  - By project;
  - row board lúc mở và lúc thu gọn;
  - "N asleep" khi mở ra;
  - thứ tự sau một lần thả.
- Chạy `arc:ux-check` trên app dev cho kéo thả và đóng mở.
