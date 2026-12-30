# Research: sổ thí nghiệm và kiểm bài báo

Project làm nghiên cứu thì giữ được một **sổ thí nghiệm** (ledger): mỗi thí nghiệm có kết luận, các giới hạn đi kèm, và
quy tắc chốt trước khi chạy nếu có. Từ sổ đó, arcterm kiểm được **câu nào trong bài báo nói quá** những gì thí nghiệm cho
phép.

Sổ là một file trong repo: `.arc/research.yaml`. Project có file này thì có sổ, không có thì không hiện gì. Repo và git
vẫn là nguồn; arcterm không giữ cơ sở dữ liệu nghiên cứu nào. Thí nghiệm không cần preregistration.

## Mở sổ

Mở `.arc/research.yaml` ở tab Files của rail, cửa sổ file, [Code](code.md) hay cột bên cạnh của Code thì thấy sổ
(**Ledger**). Công tắc **Ledger** / **Source** đưa về nội dung YAML; mở file tại một dòng thì vào thẳng **Source**. File
được đọc lại khi nó, hay một file nó trỏ tới, đổi trên đĩa.

[Overview của project](agent.md#overview-của-project) có thêm thẻ **Research**: số thí nghiệm, số câu nói quá ở lần kiểm
gần nhất, **Out of date** nếu kết quả đã cũ, và **Open the ledger**. File hỏng thì thẻ nói vậy.

## Sổ hiện gì

- **Danh sách** thí nghiệm, mới nhất trước: id, tên, kết quả (Met, Not met, Described only, hoặc chưa có kết quả với
  quy tắc đã ký hay còn nháp), ngày của bước gần nhất. Mục có lỗi báo ngay trên hàng của nó, các mục khác vẫn hiện
  bình thường. Dưới danh sách là các heading trong file đăng ký (`registers`) chưa có mục nào trong sổ.
- **Thí nghiệm đang chọn**:
  - mục đã ký: commit ký, và quy tắc **còn như lúc ký hay đã đổi**. Đổi thì xem được cả hai bản. Không tìm thấy commit
    hay đoạn văn thì ghi là không so được, không bao giờ coi là đạt;
  - mục không có chữ ký: ghi rõ giới hạn được viết **sau khi đã thấy kết quả**, để không lẫn hai loại;
  - mỗi câu hỏi một hàng: câu hỏi, quy tắc trích nguyên văn (nếu có), kết luận và số;
  - câu được viết, câu không được viết, các giới hạn (kể cả giới hạn do thí nghiệm khác đặt lên, bấm để sang đó);
  - kết luận nguyên văn, để bạn tự đối chiếu với chữ "đạt" hay "không đạt" mà agent đã ghi;
  - các câu trong bài báo dựa vào thí nghiệm này.

## Viết sổ

Thường bạn không tự viết. Trong project đã có sổ, skill `arc:research` dặn agent thêm hoặc sửa mục **trong cùng commit**
với quy tắc hay kết quả. Project chưa có sổ thì bảo agent lập.

File chỉ **trỏ** tới chỗ viết kết luận và quy tắc (một đoạn trong file, hoặc message của một commit); arcterm hiện đúng
chữ tìm được ở đó.

```yaml
experiments:
  - id: "12.41"
    title: "Đo lại trên bộ dữ liệu thứ hai"
    signed: 7be03d1c2            # commit lúc ký quy tắc
    rule: { file: results/PREREG.md, section: "12.41", part: "1" }
    questions:
      - { ask: "Cách xếp hạng mới hơn cách cũ", result: not_met, numbers: "p 0,31" }
    limits:
      - { text: "Chỉ thấy ở bộ dữ liệu thứ nhất", applies_to: ["12.40"] }
    conclusion: { file: results/PREREG.md, section: "12.41", part: "22" }
papers:
  - paper/draft.html
registers:
  - file: results/PREREG.md
    heading: '^### (12\.\d+)'
```

- `result`: `pending`, `met`, `not_met` hoặc `described`. Mục mà mọi câu hỏi còn `pending` thì chưa cần kết luận và giới
  hạn.
- Con trỏ: `{ commit }`, `{ file }`, `{ file, section }`, `{ file, section, part }` hoặc `{ file, quote }`. Nó phải nằm
  trong project, và trỏ đúng một chỗ: không thấy, hoặc thấy hai chỗ, là lỗi.
- Câu `rule` và `allowed` ghi dưới một câu hỏi là trích dẫn: arcterm tìm nó trong đoạn quy tắc trước khi hiện.
- `applies_to` làm một giới hạn hiện cả trên các thí nghiệm được nêu tên.

Đủ mọi trường: xem skill [`research`](../../skills/research/SKILL.md).

## Kiểm bài báo

Mỗi file trong `papers` (`.html`, `.htm`, `.tex`, `.md`) có một dòng **Paper check** ở đầu sổ. Bấm **Check the paper**
thì một phiên Claude mới, chỉ được đọc file, đọc cả bài cùng mọi mục trong sổ. Nó không bao giờ tự chạy, và dùng quota
của bạn. **Stop** dừng giữa chừng. Đã có kết quả thì nút là **Check the paper again**.

Kết quả là các câu **nói quá** điều một thí nghiệm cho phép, hoặc **thiếu một giới hạn** phải đi kèm. Mỗi câu hiện cạnh
đúng quy tắc hay giới hạn nó bị đối chiếu, kèm điều còn thiếu.

- **Open in paper** mở bài ở Source, đúng dòng của câu đó.
- **Ignore** giấu câu đó, và lần kiểm sau không báo lại. Ignore gắn với **cặp** câu và quy tắc (hay giới hạn): sửa câu,
  hoặc quy tắc hay giới hạn đó đổi, thì nó được báo lại; cùng câu ấy bị đối chiếu với giới hạn khác vẫn báo.
- **Out of date**: bài báo, sổ, hoặc một đoạn sổ trỏ tới đã khác so với lúc kiểm. Kết quả cũ vẫn hiện cho tới khi bạn
  kiểm lại.
- Dòng bên cạnh kết quả nói phần **chưa được kiểm**: câu trích không tìm thấy trong bài (bị bỏ), mục đang lỗi, và với
  `.tex` là các file nạp bằng `\input` / `\include`. Lần kiểm chỉ đọc đúng file được liệt kê, nên liệt kê từng chương
  trong `papers`.
- Lần kiểm lỗi hay bị dừng thì giữ nguyên kết quả trước.

Kết quả và các Ignore nằm trong dữ liệu của arcterm trên máy này, không vào repo.

**Phép kiểm có thể sai cả hai chiều**: bỏ sót câu nói quá, hoặc báo một câu không sai, và chưa ai đo tần suất. Khi
không có gì, arcterm chỉ nói không câu nào bị báo, không nói bài đúng. Đọc câu trích cạnh quy tắc rồi tự quyết.
