# Gom nhóm agent trong rail: dải phân cách, pinned ghim cố định

Spec từ brainstorm `gom-nhom-agent` (2026-12-08). Board: `.superpowers/design/sidebar-grouping/project/Sidebar.dc.html`.

## Vì sao làm

Khi mở nhiều agent cùng lúc, rail thành một danh sách dài không có mốc, nên agent cần người lại trôi mất
giữa những agent khác. Rail phải tự gom các agent cùng loại hoặc cùng việc lại thành khối có dải phân
cách, để nhìn một cái là biết đang có mấy mảng việc chạy song song.

## Rail hôm nay xếp thế nào

Rail có hai chế độ (`treeorder.ts` `TreeMode`): Flat (mặc định, `appearance.treemode`) và By project. Flat bỏ
folder, xếp mọi mục theo thứ tự người đặt, gom người ngủ của mọi folder vào một dòng "N asleep", rồi tới
terminal (`flatlist.ts` `flatTree`, `sidebarRows`). Dải phân cách đã là một loại hàng sẵn có —
`{ kind: "divider", project }` trong `agentsidebarmodel.ts:360` — nhưng hiện chỉ dùng một lần, để tách agent
khỏi terminal, và `flatTree` còn bỏ qua mọi divider khác khi dựng danh sách phẳng.

Ghim lưu ở `session:pins` trên workspace (session id → lúc ghim), khoá theo session chứ không theo tab, nên
đóng agent rồi mở lại phiên vẫn giữ ghim (`pinmodel.ts`). Agent được ghim lên đầu folder của nó cùng với mọi
thứ lồng dưới (`pinAgentRows`), và không bị gộp vào nhóm ngủ (`sleeperIds`). Hiện **không có giới hạn số ghim**
ở bất kỳ đâu trong mã. Cả rail chỉ có một vùng cuộn duy nhất (`agenttree.tsx:4861`,
`min-h-0 flex-1 overflow-y-auto`), nên khối ghim trôi mất khi danh sách dài.

Cửa sổ Sidecar đã gom agent theo trạng thái với thứ tự cố định: asking, working, review, idle, asleep
(`frontend/app/cockpit/sidecarsnapshot.ts:115` `STATE_ORDER`, sắp ở dòng 128), chốt bởi council 2026-11-17.

Một agent bị gom vào hàng "N asleep" 5 phút sau khi nó ngủ (`agentsidebarmodel.ts:604` `ASLEEP_GATHER_MS`,
`sleeperIds` ở dòng 617). Luật đã chừa sẵn: agent đang hỏi (`sleeping.asking`), đánh thức hỏng (`wakeFailed`),
bị crash đặt ngủ (`crashed`), đang thức dậy (`waking`), đã ghim (`pinned`), và agent có run vừa kết thúc sau
lần người dùng mở nó gần nhất (`runs.held`) — cái cuối ở lại cho tới khi người dùng mở, bao lâu cũng được.
**Không có trường hợp nào cho "còn lượt chưa đọc"**: hàng gộp chỉ cộng số lượt chưa đọc của những agent nó
giấu (`agentsidebarmodel.ts:384`).

## Quyết định

### 1. Gom theo tín hiệu nào

Rail cắt thành khối bằng dải phân cách có nhãn và số đếm. Hai loại khối **neo cứng**, không cần đoán:

- các agent cùng một initiative (`AgentVM.effortId`) là một khối;
- lead cùng các worker của một run (`runId`, `parentTabId`) là một khối.

Những agent còn lại được một lượt model nhỏ đọc tên phiên (`AgentVM.task`) và dòng hoạt động
(`AgentVM.activity`) rồi xếp vào cụm, nhãn cụm do model đặt. Nhãn nhớ theo session id, như ghim đang lưu ở
`session:pins`, nên đóng agent rồi mở lại phiên vẫn giữ khối; lượt xếp chỉ chạy lại khi có agent mới mở hoặc
tên phiên đổi, **không chạy mỗi lần rail vẽ lại**. Lượt gọi đi qua `consult.HeadlessSpecForTier`, **đúng như mọi tính năng AI nền khác** (gatekeeper, recall,
gardener, pi titles), nên nó chạy bằng runtime đặt ở `headless:runtime` — mặc định openrouter
(`consult.go:434-455`) — và cắt ở 10 giây. Không đi đường `chatsuggest.RunClaude`, vốn ghim cứng runtime claude
với `callTimeout` 60 s (`chatsuggest.go:51,294`); con số 5 giây trong bản đầu của spec là số phía mod của
chatsuggest (council 2026-11-19) và không áp cho đường này. Hệ quả phải dựng cho đúng: khi chưa có khoá
Headless AI, **tính năng xếp cụm phải nói ra rằng nó không chạy** — một dòng trong khối "Khác" dẫn tới Settings —
chứ không im lặng để mọi agent không neo cứng rơi vào đó. Lỗi một lượt gọi thì agent nằm ở khối chưa phân loại,
rail không đứng chờ.

Một khối phải có **ít nhất 2 agent**: agent không vào được khối nào đủ hai cái thì rơi vào khối "Khác" ở cuối,
ngay trên hàng đang ngủ, nên không có dải phân cách nào chỉ dẫn vào một hàng duy nhất. Rail luôn cắt khối,
không có ngưỡng số agent nào.

Nhãn cụm viết theo ngôn ngữ của những tên phiên trong cụm, nên một cụm toàn phiên tiếng Việt được nhãn tiếng Việt.

### 2. Tự gom bằng tay

Dù rail tự gom theo cách nào, người dùng vẫn tự gom được bằng tay. Kéo một agent sang khối khác là **đè lên
lựa chọn của máy**, và khối đó giữ nguyên cho tới khi họ đổi lại — kể cả khi agent ngủ rồi mở lại, như ghim
đang giữ theo session id (`pinmodel.ts`). Đặt lại tên khối và gộp hai khối cũng là thao tác tay. Lượt xếp sau
không được xếp lại một agent đã kéo tay.

### 3. Dải phân cách trông thế nào

Một hàng mảnh, không phải một hàng agent: biểu tượng nhỏ cho biết khối đến từ đâu (tia cho nhãn model đặt, thư
mục cho project hay worktree), tên khối ở cỡ 11 px đậm vừa màu `secondary`, số agent trong khối màu `ink-faint`,
rồi một đường kẻ 1 px màu `border` chạy nốt bề ngang còn lại. Không viết hoa toàn bộ, không nền, không viền hộp
— chỉ một bậc tông và một đường kẻ, như rail đang tách agent khỏi terminal hôm nay.

### 4. Thứ tự các khối

Khối nào chứa agent đang hỏi thì lên đầu danh sách, ngay dưới khối ghim. Nhiều khối cùng có agent đang hỏi thì
khối chứa agent chờ lâu nhất đứng trước, đúng luật Sidecar đang dùng (`sidecarsnapshot.ts` `STATE_ORDER`,
`blockedMs`). Trả lời xong, khối tụt về chỗ cũ. Mọi khối còn lại giữ thứ tự kéo thả (`treeorder.ts`
`applyOrder`), và bên trong một khối thứ tự cũng là thứ tự người dùng đặt. Khối "Khác" luôn ở cuối, trên hàng
đang ngủ, kể cả khi nó chứa agent đang hỏi — agent đó vẫn được dải phân cách của "Khác" đánh dấu nhưng không
kéo cả khối lên.

### 5. Pinned ghim cố định, phần dưới cuộn

Khối ghim đứng yên ở đầu rail và không cuộn theo; phần agent còn lại cuộn trong vùng riêng bên dưới. Khối ghim
có nền riêng và đường kẻ dưới (board). Hôm nay cả rail chỉ có một vùng cuộn duy nhất (`agenttree.tsx:4861`).

### 6. Ghim được bao nhiêu cái

Ghim nhiều nhất **5** agent. Dòng tiêu đề của khối ghi số đã ghim trên trần (`3 / 5`), nên lúc nào cũng biết
còn mấy chỗ; ghim cái thứ 6 bị từ chối kèm gợi ý bỏ ghim cái cũ nhất. Bên cạnh đó khối ghim **không bao giờ cao
quá một phần ba chiều cao rail**: trên cửa sổ thấp, 5 hàng không vừa thì khối dừng ở trần đó
và tự cuộn trong nó, phần cuộn bên dưới không bị nuốt. Trên rail cao chừng 700 px thì 5 hàng khoảng 212 px,
vừa đúng một phần ba, nên hai luật hiếm khi đá nhau.

Hôm nay mã không giới hạn số ghim, nên lúc bản mới về một người có thể đang ghim nhiều hơn 5. **Không cắt bớt**:
ghim cũ ở nguyên, dòng tiêu đề ghi thẳng `8 / 5` và mọi lần ghim thêm bị từ chối cho tới khi họ tự bỏ xuống
dưới 5. Con số vượt trần tự nói ra việc phải dọn, không cần thông báo nào. Trong lúc đó luật một phần ba là thứ
giữ rail dùng được: khối ghim 8 hàng dừng ở trần đó và cuộn trong chính nó.

### 7. Nhóm asleep

Hàng gộp "N đang ngủ" vẫn nằm ở đáy rail như hôm nay. Thêm **một điều kiện nữa vào `sleeperIds`**
(`agentsidebarmodel.ts:617`), ngay cạnh luật `runs.held` đã làm đúng kiểu này: agent **còn lượt chưa đọc, hoặc
đang có đánh dấu, thì không bị quét vào hàng gộp** dù đã ngủ quá 5 phút — nó ở lại khối việc của nó cho tới khi
người dùng mở nó ra. Mở xong, lượt chưa đọc hết, nó theo luật 5 phút như mọi agent khác. Hàng gộp vẫn cộng số
lượt chưa đọc của những agent nó giấu, nhưng con số đó từ giờ chỉ còn là của những agent không thuộc diện trên.

### 8. Chỗ của khối việc giữa các chế độ rail

`appearance.treemode` nhận thêm một giá trị, thành ba chế độ: **Theo việc**, **Phẳng**, **Theo project**.

- **Theo việc** là mặc định mới, thay chỗ Flat đang mặc định hôm nay.
- **Phẳng** giữ nguyên hành vi Flat hiện tại: không folder, không khối, thứ tự kéo thả chạy trên cả danh sách.
- **Theo project** giữ nguyên folder theo project và **không** cắt tiếp thành khối việc.

Hệ quả của việc có khối: thứ tự kéo thả chỉ còn chạy bên trong một khối, không còn trên cả danh sách
(`treeorder.ts` `applyOrder`, `flatlist.ts` `ordered`).

## Chốt sau builder check

### Khối run và thứ tự ưu tiên của hai neo cứng (Agent's call)

Một run đã là **một mục** trong danh sách: `buildAgentTree` lồng worker dưới lead ở `rowDepth > 0` và
`treeorder.ts treeItemKey` cho cả cụm một khoá `run:<runId>`. Cách lồng sẵn đó **đứng thay cho khối run**: run
không có dải phân cách riêng. Luật "ít nhất 2" đếm **mục, không đếm agent**, nên một run dù có 5 worker vẫn là
1 mục. Lead chưa có worker nào cũng là một mục bình thường. Khi một run sinh ra từ initiative thì lead và worker
cùng mang `effortId` đó: **initiative thắng** — cả cụm run nằm trong khối initiative, vẫn lồng nguyên như cũ.
Hệ quả cho người dựng: việc cắt khối làm ở tầng mục trong `flatlist.ts`, không thêm loại hàng mới vào
`ProjectTreeRow`.

### Ghim và khối (Agent's call)

Thành viên của khối được tính **trước** khi `flatTree` nhấc các mục đã ghim lên đầu. Một agent được ghim vẫn
đếm cho khối cũ của nó, nên ghim hay bỏ ghim không bao giờ làm một khối tan ra. Agent đang hỏi mà đã được ghim
thì nó đã ở trên cùng rồi, nên khối cũ của nó **không** được kéo lên theo: luật §4 chỉ xét agent đang hỏi còn
nằm trong khối.

### Những mục không phải agent (Agent's call)

Council, board, queued plan, starting run, parked launch và split **nằm ngoài việc cắt khối**: chúng giữ đúng
chỗ và thứ tự như hôm nay, phía trên dải phân cách đầu tiên; service và terminal vẫn ở cuối sau dải phân cách
đã có. Một board là **một mục** cùng với mọi bubble của nó — không bao giờ xé bubble sang khối khác. Một split
đếm là 1 mục.

### Sidecar không nằm trong phạm vi (Agent's call)

Sidecar không vẽ rail: nó vẽ orbit/HUD từ `sidecarsnapshot.ts`, và chữ "pinned" của nó là cửa sổ luôn trên
cùng (`sidecarlayout.ts`), không liên quan `session:pins`. Câu "trong Sidecar" ở §6 đã bỏ; Sidecar không đổi gì.

### Nhãn do model đặt là đóng băng (Agent's call)

Lượt xếp **chỉ đặt khối cho agent chưa có khối**. Một agent đã được xếp — bởi model hay bởi tay — thì lượt sau
không đụng vào, kể cả khi tên phiên đổi (ai-title đè lên `launchTitle` ngay sau khi mở là chuyện thường). Nhờ
vậy rail không xếp lại dưới mắt người dùng giữa lúc đang làm. Muốn xếp lại thì kéo tay, hoặc đổi tên khối.

### Thứ tự khối lưu riêng (Agent's call)

Thứ tự khối là một danh sách khoá khối **lưu riêng**, không suy ra từ `agent.tree.order`. Kéo một agent lên đầu
khối của nó chỉ đổi thứ tự trong khối, không kéo cả khối lên. Kéo chính dải phân cách mới là đổi thứ tự khối.

### Khối ghim và vùng cuộn thứ hai chỉ ở hai chế độ phẳng (Agent's call)

Khối ghim đứng yên và vùng cuộn thứ hai áp cho **Theo việc** và **Phẳng** — hai chế độ không có folder. **Theo
project** giữ nguyên hành vi hôm nay: ghim nhấc lên đầu từng folder (`orderFolders`), không có khối ghim ở đầu
rail. Trần 5 là trần **toàn cục**, đếm trên cả workspace ở mọi chế độ; con số `3 / 5` chỉ hiện trên khối ghim,
nên Theo project không hiện nó.

### Tín hiệu "còn lượt chưa đọc" (Agent's call)

Đúng con số mà hàng "N đang ngủ" đang cộng hôm nay (`unreadagents.ts` và store của nó), truyền vào `sleeperIds`
như một tập mới bên cạnh `pinned` và `runs`. "Đánh dấu" là `session:later` (`latermodel.ts`). Luật chỉ xét agent
thường ở tầng trên cùng, đúng như `sleeperIds` đang xét. Miễn trừ này **không có hạn**: một agent ngủ với một
lượt chưa đọc mà không bao giờ mở sẽ giữ hàng của nó mãi — đúng theo khuôn `runs.held` mà spec đã dẫn.

## Để lại cho người dựng

Câu lệnh gửi cho lượt xếp và model cụ thể (haiku là mặc định hợp lý, nhưng đó là lựa chọn của người dựng);
khoá meta nào trên workspace giữ nhãn cụm và lựa chọn kéo tay, đặt cạnh `session:pins`; độ trễ gom các agent
mới mở trong vài giây thành một lượt gọi thay vì mỗi cái một lượt; đo một phần ba rail bằng `ResizeObserver`
hay bằng CSS `max-height`; và chuyện đổi mặc định `appearance.treemode` cho người đang dùng — giữ nguyên Flat
cho ai đã tự đặt, chỉ đổi cho ai chưa động vào.
