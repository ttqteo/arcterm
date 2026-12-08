# Menu của khối trong rail: tạo khối mới, nút chế độ gom trong app bar

Spec từ brainstorm `rail-block-menu` (2026-12-08). Board:
`.superpowers/design/rail-block-menu/project/Menu.dc.html`.

**Phụ thuộc:** spec này xây tiếp lên nhánh `wave/4771e0ec-e8ad-4b9f-8b75-6e2b4d498024` của run 4771e0ec
(spec `2026-12-08-gom-nhom-agent-design.md`). Lúc viết spec này run đó còn đang chạy (10/11 task) và **chưa
land**. Phải đợi nó land vào `main` rồi mới bắt đầu, nếu không mọi đường dẫn mã dưới đây chưa tồn tại.

## Vì sao làm

Phần gom nhóm run 4771e0ec dựng chỉ cho đổi tên và gộp khối. Phải tự thêm được một dải phân cách, tức là tự
tạo một khối của riêng mình, và chỗ bật tắt cách gom phải nằm ngay trong tầm tay chứ không phải vào Settings —
như nút mũi tên của thanh tab dọc trong Edge mở ra "Turn off vertical tabs".

## Run 4771e0ec đã dựng được gì

Trên nhánh của nó: kéo một agent sang khối khác ghi một hand place và lượt model sau không đụng vào nó nữa
(`agentblocks.ts` `placeInBlock`, `railblocks.ts` `itemDropPlan`); chuột phải lên dải phân cách cho **Rename**
và **Merge into…**, nhưng **chỉ trên khối nhãn** (`agenttree.tsx:5402` gắn `onMenu` khi `isLabelBlock`, menu
dựng ở 5635-5649); kéo chính dải phân cách để đổi thứ tự khối (`agentblocks.ts` `moveBlock`). **Không có hành
động nào tạo khối mới.** Chế độ gom nằm ở Settings → Appearance → Agent sidebar → "Agent list", ba giá trị
`work | flat | project`, nhãn **By work / Flat / By project**, mặc định `work`
(`settingsmodel.ts:367-370`, `treeviewstore.ts`).

Luật chặn: một khối phải có ít nhất 2 mục, không đủ thì các mục rơi vào khối "Khác"; `cutBlocks` còn bỏ luôn
một khối mà mọi mục đều đã được ghim, vì dải phân cách của nó không dẫn vào hàng nào.

## Quyết định

### 1. Nút đôi trong app bar

App bar nhận một **nút đôi dính liền, chia đôi bằng một vạch**, đặt đúng chỗ bộ lọc project đang đứng.

- **Nửa trái** vẫn là bộ lọc project như hôm nay, không đổi gì.
- **Nửa phải** mở ba lựa chọn, cái đang dùng có dấu tích. Icon của nó là **khung panel có cột trái** — cùng chữ
  hình VS Code và Edge dùng cho thanh bên — nên nút tự nói nó đang chỉnh sidebar chứ không phải chỗ khác. Bên
  cạnh icon là **tên chế độ đang dùng**, nên đọc được cả hai thứ mà không phải bấm hay rê chuột. Cả nút đôi
  rộng chừng 205 px.

App bar là của cả cửa sổ chứ không riêng surface Agent, nên **nút chỉ hiện khi đang ở surface Agent**. Đổi lại,
khi đã tắt gom và rail không còn dải phân cách nào thì nút vẫn ở đó để bật lại — điều mà menu trên dải phân
cách không làm được.

Menu chuột phải của dải phân cách **giữ nguyên như run đã dựng**: Rename và Merge into…, và **chỉ mở trên khối
nhãn**. Khối initiative và khối "Khác" không có menu, vì không có place nào nằm sau chúng để dời (`refile`,
`agentblocks.ts`). Yêu cầu "mở được trên mọi khối" trong bản đầu của spec này là thứ còn sót lại từ lúc "Khối
mới…" còn định nằm ở menu đó; §3 đã chuyển nó sang menu hàng agent, nên yêu cầu đó không còn lý do và đã bỏ.
Phần này vì vậy **không phải viết gì thêm**.

### 2. Tên ba chế độ

- **By work** và **By project** giữ nguyên tên.
- Chế độ không gom: **nút không hiện chữ nào** — chỉ còn khung panel, và icon **bỏ luôn hai vạch nhóm bên
  trong**, nên chính hình vẽ nói rằng không có gì đang được gom. Nút lúc đó co lại còn phần icon và mũi tên.
- Hai chỗ vẫn phải có chữ, vì một dòng menu trống thì không bấm được và trình đọc màn hình không đọc ra gì:
  **dòng thứ ba trong menu của nút**, và **hàng Settings → Agent list**. Ở hai chỗ đó nó mang tên
  **"No grouping"**, thay cho "Flat" mà run đã dựng. Tooltip của nút ghi `Agent list: no grouping`.
- **Giá trị lưu vẫn là `"flat"`**, không đổi: chỉ chuỗi hiển thị đổi.

Ghi chú đã cân nhắc và bỏ qua: "By work" trùng nhãn một lens của surface Usage (`usagesurface.tsx:116`,
`{ key: "work", label: "By work" }`). Giữ nguyên, vì cả hai đều nghĩa là gom theo việc nên dùng chung một từ
còn làm app nhất quán hơn.

### 3. Tạo khối mới

Menu chuột phải của hàng agent nhận một mục **"Chuyển sang khối →"**. Submenu liệt kê mọi khối đang có, và cuối
danh sách là **"Khối mới…"**: chọn nó thì một ô nhập tên mở ngay tại chỗ, gõ xong là agent vừa bấm vào khối
mới. Đó là một hand place (`placeInBlock` với `by: "hand"`), nên lượt model sau không xếp lại nó. Chỗ bấm này
cũng thay cho việc kéo thả khi muốn chuyển agent sang khối có sẵn — hôm nay chỉ kéo thả mới làm được.

**Luật "khối phải có ít nhất 2 mục" được miễn cho khối do tay tạo**, nên một khối tự đặt tên tồn tại kể cả khi
mới có một agent, và rail từ đó có thể có khối một hàng.

Hệ quả: **"Khối mới…" không nằm trên menu dải phân cách**, vì menu đó không biết agent nào phải vào khối mới.

### 4. Đổi và tắt chế độ gom

Không có mục "Tắt gom nhóm" riêng: chế độ không gom chính là tắt gom, vì nó bỏ mọi dải phân cách và trả rail về
danh sách phẳng như trước. Nửa phải của nút đôi ghi vào đúng chỗ Settings đang ghi (`agent.tree.mode`,
`treeviewstore.ts` `treeModeAtom`) nên hai nơi luôn nói cùng một thứ.

## Chốt sau builder check

### Chỉ nửa phải ẩn khi rời surface Agent (Agent's call)

Nửa trái là `ProjectSwitcher variant="bar"`, hôm nay hiện trên **mọi** surface và đọc theo surface
(`projectControlCopy`, `projectswitcher.tsx`); Code và Library boards đều đọc `projectFilterAtom`. Ẩn cả nút đôi
là làm mất bộ lọc project khỏi app bar ở những surface đó — một bước lùi spec không hề đòi. Vậy **chỉ nửa phải
ẩn**; nửa trái phải vẽ được ở hai dạng: nửa trái của nút đôi (bo góc một bên, có vạch chia) khi ở surface
Agent, và nút đứng một mình (bo góc cả hai bên, không vạch) ở nơi khác. Con số "≈205 px" chỉ đúng cho dạng nút
đôi.

### "Khối do tay tạo" là khối được ghi nhận, không phải suy ra (Agent's call)

Không dùng `source === "hand"` để suy: `refile` đóng dấu "hand" cho cả đổi tên và gộp, nên khối nào người chạm
vào cũng thành được miễn, và rail mọc ra những khối một hàng từ thao tác chẳng ai bảo là "khối mới". Thay vào
đó **ghi nhận**: chỉ khối sinh ra qua "Khối mới…" mới được miễn luật hai mục, và khoá khối đó được lưu lại
thành một danh sách bên cạnh `session:groups`. Một khoá rời danh sách khi không còn place nào trỏ vào nó (sau
`prunePlaces`, hoặc khi agent cuối cùng bị chuyển sang khối khác).

### "Chuyển sang khối →" chỉ hiện ở By work (Agent's call)

Ở No grouping và By project rail không cắt khối, nên submenu không có gì để liệt kê và một hand place ghi ở đó
là vô hình cho tới khi đổi chế độ. Mục này **ẩn hẳn ngoài By work**. Không hiện riêng "Khối mới…", và tuyệt
đối không tự đổi chế độ rail thay người dùng: chế độ là thứ họ vừa chọn. Menu hàng agent vì vậy đọc
`treeModeAtom`.

### Khối tay mà mọi mục đều đã ghim thì không vẽ dải phân cách rỗng (Agent's call)

Giữ đúng luật hôm nay của `cutBlocks`: một dải phân cách không bao giờ dẫn vào chỗ không có hàng nào. Khối đó
**không vẽ**, nhưng place của nó vẫn còn (mục đã ghim vẫn được đếm), nên nó vẫn nằm trong submenu "Chuyển sang
khối →" và hiện lại ngay khi một agent của nó được bỏ ghim. Không thêm trạng thái dải phân cách rỗng, không
thêm luật thả mới trong `blockDropTarget`.

## Để lại cho người dựng

"Chuyển sang khối →" nằm ở đâu trong menu hàng agent và có hiện trên mọi loại hàng hay chỉ hàng agent thường; ô
nhập tên khối dùng lại `RenameBox` (`rowrename.tsx`) hay một ô riêng; ngoại lệ cho luật hai mục cài vào
`cutBlocks` thế nào để một khối tay vẫn sống khi mọi mục của nó đã được ghim; nút trong app bar ẩn hiện theo
surface bằng atom nào; và bề rộng nút khi tên chế độ đổi — để nó co giãn hay chừa sẵn chỗ cho tên dài nhất.

## Chốt khi lập plan (lead của run, tự quyết vì không có người ở cockpit)

- **Chữ trong app là tiếng Anh**, như run 4771e0ec đã dựng (Rename, Merge into…): "Chuyển sang khối →" là
  **"Move to block"** (một mục có submenu), "Khối mới…" là **"New block…"**, ô nhập có placeholder "Name the new
  block". Spec viết tiếng Việt để bàn, app không có bản tiếng Việt.
- **Danh sách khối tay nằm trên workspace, khoá `session:handblocks`** (`string[]` khoá khối), cạnh
  `session:groups`, ghi cùng một `SetMetaCommand` với places nên hai thứ không bao giờ lệch nhau. Mỗi lần ghi places,
  danh sách được lọc còn những khoá mà ít nhất một place (sau `prunePlaces`) trỏ vào: đó là luật "rời danh sách"
  của spec, gói trong một chỗ (`writePlaces`).
- **Đổi tên một khối tay giữ dấu tay cho tên mới** (danh sách đổi khoá như `renameInOrder`), nếu không một khối một
  hàng vừa đổi tên sẽ rơi vào Other. **Gộp thì không chuyển dấu**: khối đích giữ tư cách của nó.
- **Một tên trùng một khối đã có** chỉ là chuyển agent vào khối đó (place tay), và khoá vẫn được ghi vào danh sách
  tay: người đã gọi tên khối đó ra, nên nó được sống kể cả khi chỉ còn một hàng.
- **Khối mới đứng ở thứ tự khối ngay trước khối agent vừa rời** (`moveBlock(order, newKey, fromKey, shown)`), từ
  Other thì đứng cuối (trước Other): nó hiện gần chỗ người vừa bấm, không nhảy lên đầu rail như một khoá chưa có
  thứ tự.
- **Submenu "Move to block" liệt kê mọi khối By work cắt ra khi không ẩn mục ghim nào** (một khối tay mà mọi mục đều
  ghim vẫn có mặt), theo thứ tự rail vẽ, Other ở cuối nếu có (chọn nó là đưa agent ra khỏi khối bằng tay). Khối
  agent đang ở là một mục radio đã chọn và không bấm được. Sau một vạch là "New block…". Mục chỉ có ở hàng dùng
  `agentRowMenuItems` (agent thường và lead của run), không ở hàng worker/stage; agent chưa có transcript (không có
  session id) thấy mục bị tắt với lý do.
- **Ô nhập tên khối mới là ô tên khối sẵn có (`BlockRenameBox`) gom thành một ô dùng chung**, đặt trong một hàng
  dáng dải phân cách ngay trên hàng agent, đi qua `renamingRowAtom` (id riêng `newblock:<agent id>`) để Escape và
  việc mở một ô đổi tên khác đóng nó. Enter hoặc blur có chữ thì tạo, Escape hoặc rỗng thì thôi.
- **Nút đôi**: nửa phải là một nút mở popover (`PopoverReveal`, như bộ lọc project), không phải context menu, để hai
  nửa mở cùng một kiểu. Icon là SVG riêng 14 px: khung panel có cột trái, khi có gom thêm hai vạch ngắn trong cột
  trái; No grouping bỏ hai vạch. **Bề rộng co theo chữ**, không chừa chỗ: nửa trái không nhúc nhích, chỉ mép phải của
  nút dời, và ô tìm kiếm giữa app bar tự co giãn. Ẩn hiện theo `model.surfaceAtom` (surface `agent`).
- **Một nguồn cho tên ba chế độ**: một module thuần (`treemodes.ts`) giữ id, nhãn và tooltip; Settings và nút đều
  đọc nó.
- Board `Menu.dc.html` còn vẽ "Flat": spec thắng board ở chỗ đó ("No grouping" trong menu, không chữ trên nút).
