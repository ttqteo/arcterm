# Mẹo học, giờ English và từ mới mỗi ngày trong Study mode

Phần thêm cho chế độ study English (`docs/superpowers/specs/2026-12-09-english-study-mode-design.md`, đã ship). Có
bốn phần: mẹo học và đọc tiếng Anh, lịch tự bật English only trong giờ làm, dòng Say khi người dùng chen tiếng Việt
vào câu tiếng Anh, và danh sách từ mới phải nhớ mỗi ngày.

## Vì sao

- Study mode đã làm theo nhiều mẹo học mà không nói ra thành lời. In short và Tóm tắt tiếng Việt gập sẵn để người
  dùng đọc tiếng Anh trước. Notebook giữ câu gốc của từ, Words ôn giãn dần, Fix giải thích lỗi bằng tiếng Việt. Còn
  thiếu hẳn: mẹo đọc câu dài, mẹo đoán nghĩa trước khi tra, bảng lỗi người Việt hay mắc (mạo từ, số nhiều, -s), và
  lịch luyện mỗi ngày.
- Nút English only rất dễ bị tắt một lần rồi quên bật lại. Chấm nhắc sau 3 ngày không đủ để kéo người dùng về.
- Khi bí một ý, người dùng đang tự Google Translate từng cụm. Làm vậy thì bộ sửa không biết người dùng định nói gì,
  và cụm vừa tra không vào sổ.
- Từ mới vào sổ là đến hạn ôn ngay, không giới hạn mỗi ngày (`frontend/app/view/study/studywords.ts`, `isDue`). Một
  ngày nhiều việc có thể dồn vài chục từ mới vào hàng đợi.

## Mẹo học tiếng Anh

Mẹo đến theo ba cách, cùng lấy từ một bộ mẹo viết sẵn trong code:

1. **Đúng lúc**, gắn vào việc đang làm: dưới Fix, trong thẻ Reading và ở thẻ ôn của Words.
2. **Tab Tips** trên surface Study, để đọc lại.
3. **Một mẹo mỗi ngày** ở đầu tab Today.

Không làm nút tách câu dài trong reply.

### Bộ mẹo

Năm mục, lời giải thích bằng tiếng Việt, ví dụ bằng tiếng Anh, nội dung theo bản mẹo đã gửi trong chat:

- **Đọc:** đọc bố cục trước (tiêu đề, câu đầu mỗi đoạn, kết luận) rồi mới đọc chi tiết. Gặp từ lạ thì đọc hết câu
  và đoán nghĩa trước, tra sau để kiểm tra. Chỉ tra từ gặp lại lần thứ hai. Gặp câu dài thì tìm chủ ngữ và động từ
  chính, gạch bớt các mệnh đề `that…` và `which…`. Đọc lại một bài hay lần hai, lần ba để để ý cách diễn đạt.
- **Học từ:** học cụm đi cùng nhau (*raise an issue*, *run into a problem*, *take effect*). Chép nguyên câu gốc. Ôn
  giãn dần sau 1 ngày, 3 ngày, 1 tuần, 1 tháng. Đặt một câu về việc của chính mình với từ vừa học.
- **Lỗi hay gặp:** bảng lỗi (bên dưới).
- **Viết và nói:** viết thẳng bằng tiếng Anh, câu ngắn cũng được. So bản sửa với bản gốc, đừng chỉ đọc bản sửa.
  Shadowing 5 đến 10 phút mỗi ngày. Khi debug, giải thích to bằng tiếng Anh: chỗ nào vấp là chỗ còn thiếu từ.
- **Lịch 20 phút mỗi ngày:** 10 phút đọc một bài thật, 5 phút ôn sổ, 5 phút viết 3 đến 5 câu về việc trong ngày rồi
  nhờ sửa.

Mỗi mẹo có một id ổn định. Mẹo dưới Fix, ở thẻ Reading và ở Today đều trỏ tới một id; bấm vào thì mở đúng mục đó
trong tab Tips.

### Loại lỗi cố định

Hôm nay `kind` của một Fix là chữ tự do do haiku viết (`pkg/study/prompts.go` userSystem, `pkg/study/practice.go`
checkSystem; lưu trong `study/mistakes/<tháng>.jsonl` của vault, `MistakeCounts` gom theo `kind`). Từ nay:

- Hai prompt dặn haiku chọn `kind` từ một danh sách cố định: mạo từ (a/the), số nhiều, -s ngôi thứ ba, thì, dịch
  từng chữ, giới từ, trật tự từ, và “khác”.
- Mỗi loại, trừ “khác”, có một mẹo và một dòng trong bảng lỗi.
- Lỗi cũ có `kind` chữ tự do thì xếp vào loại theo từ khoá. Không khớp từ khoá nào thì vào “khác”.

### Tab Tips

Tab thứ ba trên surface Study, sau Overview và Words. Tab có năm mục của bộ mẹo. Bảng lỗi xếp theo số lần người
dùng mắc mỗi loại. Mỗi dòng có cột loại lỗi, câu sai và câu đúng; câu sai là câu thật của người dùng lấy từ log lỗi.
Loại nào chưa có ví dụ thật thì dùng ví dụ mẫu:

| Lỗi | Sai | Đúng |
|---|---|---|
| Thiếu mạo từ | *I fixed bug in parser* | *I fixed a bug in the parser* |
| Thiếu số nhiều | *two test fails* | *two tests fail* |
| Thiếu `-s` ngôi thứ ba | *The hook run first* | *The hook runs first* |
| Thì quá khứ | *Yesterday it crash* | *Yesterday it crashed* |
| Dịch từng chữ | *It has many problem* | *There are many problems* |

Builder viết thêm ví dụ mẫu cho giới từ và trật tự từ.

### Mẹo dưới Fix

Khi Fix bắt một lỗi thuộc loại có mẹo, bản sửa có thêm một dòng mẹo của loại đó, dưới dòng Fix. Ba lần đầu người
dùng mắc một loại thì hiện cả dòng. Từ lần thứ tư chỉ còn chữ “tip” nhỏ cạnh lỗi, bấm vào mới mở mẹo. Số lần đã hiện
mẹo của mỗi loại được đếm và lưu (builder chọn chỗ lưu, ví dụ trong `study/` của vault, cạnh log lỗi).

### Mẹo trong thẻ Reading

Prompt thẻ Reading (`readingSystem`) có thêm một dòng `TIP:`. Haiku chọn một mẹo của mục Đọc hợp với bài dán: bài
dài thì đọc câu đầu mỗi đoạn trước; câu dài thì tìm chủ ngữ và động từ chính, kèm một câu trong bài làm ví dụ. Dòng
này đi chung lượt gọi đã có, không thêm lượt nào. `pkg/study/parse.go` đọc thêm tag `TIP`.

### Đặt câu ở thẻ ôn

Ở thẻ ôn của Words, sau khi người dùng chấm Good hoặc Easy, thẻ hiện một ô *Use it in a sentence about your work*.
Ô này bỏ qua được (phím Space hoặc chuyển thẻ). Câu gõ vào được sửa bằng cùng đường sửa câu của Chat (một lượt
haiku), và bản sửa hiện ngay dưới ô. Nếu câu dùng đúng từ đó thì tính là một lần nhớ, như spec gốc đã tính cho từ
người dùng tự dùng đúng trong tin của mình.

*Agent's call:* câu đúng ở thẻ ôn không đẩy lịch ôn của từ thêm một lần nữa, vì Good hoặc Easy vừa đẩy rồi. Nó chỉ
gắn tag `you wrote it` (`pkg/study/words.go`, `TagYouWroteIt`). Lỗi trong câu đó vào log lỗi (để bảng lỗi và mẹo
dùng), nhưng không vào bộ đếm tin nhắn, tin tiếng Anh và lỗi mỗi tin của ngày, tức các số mà lượt đánh giá mức thứ
Hai đọc. (Bài gõ ở Today hiện không ghi lỗi vào log, chỉ đếm `practice`: `pkg/study/service.go`.)

### Mẹo mỗi ngày

Một dòng ở đầu tab Today trên rail, phía trên ba đề bài gõ. Mẹo xoay vòng mỗi ngày và ưu tiên mẹo cho loại lỗi người
dùng lặp nhiều nhất trong tuần. Bấm vào thì mở đúng mục đó trong tab Tips.

## Giờ English tự bật

- English only tự bật lúc 9:00 và tự tắt lúc 18:00, thứ Hai đến thứ Sáu. Ngoài giờ người dùng vẫn bật tay được.
- Tắt trong giờ làm thì tắt đến hết khung giờ hôm nay. Ngày làm việc kế tiếp, 9:00 lại tự bật.
- Nút vẫn dùng chung giữa các máy (`study/state.json` trong vault). Lần tắt trong giờ ghi thêm `off until <ngày>`
  vào cùng file đó. Lịch của máy nào cũng không bật lại trước ngày đó, nên tắt trên một máy là mọi máy giữ tắt.
- Nhãn nút trong khung giờ: `English only · all agents · until 18:00`. Tắt trong giờ thì nhãn là
  `English: off for today`.
- Khung giờ, mặc định thứ Hai đến thứ Sáu, 9:00 đến 18:00, là cài đặt của từng máy, đặt cạnh thư mục ghi chú phỏng
  vấn. Có thể tắt hẳn cả lịch.
- Chấm nhắc khi nút tắt quá 3 ngày vẫn giữ nguyên, cho lúc lịch bị tắt.
- *Agent's call:* lịch chỉ ghi trạng thái lúc chuyển giờ (9:00 bật, 18:00 tắt), không ghi đè liên tục. Nên khi người
  dùng bật tay buổi tối hay cuối tuần, nút giữ bật đến lần chuyển giờ kế tiếp (18:00 của ngày làm việc sau). Ngoài
  khung giờ, nhãn khi bật là `English only · all agents`, không có `until`.
- Lịch chạy trong wavesrv, nên nút đổi đúng giờ kể cả khi Chat không mở. Nút vẫn là một nút chung cho mọi agent
  người dùng chat. Lịch không áp cho agent của run, ghế council, việc Jarvis chạy và lane Background, như spec gốc.

## Chen tiếng Việt vào câu tiếng Anh

Người dùng được chen một cụm tiếng Việt vào câu tiếng Anh khi bí, thay vì tự dịch. Ví dụ: *“Please clean up this
function, ý là gộp 2 hàm lại”*.

- Prompt sửa câu (`userSystem`) có thêm cách xử cho câu chủ yếu tiếng Anh mà có cụm tiếng Việt chen giữa. Cụm tiếng
  Việt được hiểu là ý người dùng muốn nói. BETTER viết cả câu bằng tiếng Anh, và mỗi cụm có thêm một dòng
  `SAY: <cụm tiếng Việt> => <cụm tiếng Anh>`.
- Trong khung bản sửa, dòng Say hiện là `“gộp 2 hàm lại” → “merge the two functions”`.
- Cụm tiếng Anh vào sổ, với câu BETTER làm câu gốc. Dòng Say không tính là lỗi: không vào log lỗi, không vào bộ đếm
  lỗi mỗi tin, không hiện mẹo dưới Fix.
- Câu toàn tiếng Việt hoặc chủ yếu tiếng Việt vẫn đi nhánh INEN như hôm nay.

## Từ mới mỗi ngày

- Mỗi ngày có một danh sách 10 từ mới phải nhớ, ở tab Today.
- Danh sách lấy từ New trong sổ trước, ưu tiên từ gặp nhiều lần. Ngày sổ không đủ thì bù bằng bộ từ soạn sẵn.
- Từ New chưa vào danh sách hôm nay thì chưa vào hàng đợi ôn; chờ đến ngày được chọn. Hàng đợi ôn của Words chỉ có
  từ mới của danh sách hôm nay, cộng các từ đã ôn đến hạn.
- *Agent's call:* danh sách của mỗi ngày được lưu trong vault (ví dụ `study/daily/<ngày>.json`), để hai máy dùng
  chung một danh sách, không mỗi máy chọn một kiểu. Một từ coi là xong khi đã được chấm lần đầu, tức là rời New. Tab
  Today hiện số từ đã xong trên 10.
- Từ trong danh sách hôm trước mà chưa ôn thì ở lại danh sách, và tính trong 10 từ của hôm nay. Hôm nay chỉ chọn
  thêm cho đủ 10, nên mỗi ngày không bao giờ quá 10 từ mới. Chấm nhắc trên rail Study sáng cho đến khi xong cả bài gõ lẫn danh sách từ.
- Bộ từ soạn sẵn là một file dữ liệu đi kèm app, không gọi model. Có ba chủ đề: văn phòng và kỹ thuật, học thuật
  (IELTS), phỏng vấn. Không có bộ bảo mật và SIEM. Bộ học thuật dựa trên danh sách từ của Academic Word List; câu ví
  dụ của mọi bộ do người soạn tự viết.
- Builder viết cả ba bộ, khoảng 150 từ mỗi bộ, tổng khoảng 450 từ. Bộ học thuật lấy các nhóm đầu của Academic Word
  List. Plan có một bước tự kiểm tra nghĩa tiếng Việt và phiên âm. Những chỗ còn nghi ngờ thì ghi vào
  `docs/hand-checks.md` để người dùng xem lại.
- Mỗi từ của bộ có nghĩa tiếng Việt, từ loại, phiên âm và một câu ví dụ. Ngày cần bù thì lấy luân phiên ba bộ, bỏ
  qua từ đã có trong sổ. Từ bù vào sổ với tag từ bộ soạn sẵn, và câu ví dụ của bộ đứng ở chỗ câu gốc.

## Không chặn flow chính

Giữ nguyên các quy tắc của spec gốc. Nút tắt thì không có mẹo, không có dòng Say và không gọi thêm gì. Mẹo dưới Fix
và mẹo mỗi ngày là nội dung có sẵn, không cần lượt gọi model. Dòng `TIP` và dòng `SAY` đi chung lượt haiku đã có. Chỉ
câu đặt ở thẻ ôn là một lượt haiku mới, và chỉ chạy khi người dùng gõ câu.

## Để builder tự quyết

- Câu chữ của từng mẹo, theo bản mẹo trong chat.
- Chỗ lưu số lần đã hiện mẹo của mỗi loại lỗi.
- Bảng từ khoá để xếp `kind` cũ vào loại mới.
- Nhãn và phím tắt của tab Tips, theo Overview và Words, ghi vào `docs/keyboard-shortcuts.md`.
- Dòng CHANGELOG.
- Scenario CDP cho tab Tips, mẹo trong Today, danh sách từ mới mỗi ngày, dòng Say và nhãn nút theo lịch.

## Builder decisions

Made by the lead of an autonomous run (nobody was asked). Each says what and why; the plan built against these
(shipped and deleted, run e0dd0e5c).

### Wire and storage

1. **All new wire fields are `omitempty`**, so the generated TS fields are optional and no existing test fixture or
   scenario stub that builds a `StudyState`, `StudyNote`, `StudyFix`, `StudyWordEntry` or `StudyMistakeCount` breaks.
   New fields: `StudyFix.Tip` (`"full"` | `"chip"` | empty), `StudyNote.Says []StudySay{vi, en}`, `StudyNote.Tip
   *StudyReadTip{id, sentence, subject, verb}`, `StudyMistakeCount.Wrong/Right` (the newest real example, split, for the
   Tips table), `StudyWordEntry.Seen` (how often the word came again) and `.Waiting` (New, not in today's list),
   `StudyState.Until` (`"18:00"` while on inside the hours), `.OffToday`, `.Hours` (the resolved setting) and `.Daily
   []StudyDailyWord{word, vi, done}`. Sources gain `say` and `list`. Why: one interface task lands every shape first,
   so the Go and frontend tasks run beside each other.
2. **Mistake kinds are fixed ids in Go** (`pkg/study/kinds.go`): `article`, `plural`, `third-s`, `tense`, `literal`,
   `preposition`, `word-order`, `other`. `CategorizeKind` maps an exact id to itself and free text by a keyword table
   (for example `missing the` → `article`, `past tense in stories` → `tense`, `is + verb` → `literal`, `subject-verb
   agreement` → `third-s`), else `other`. It runs on write and on read (`normKind`), so old rows in
   `study/mistakes/*.jsonl` group under the new kinds without rewriting the files. Why on read: the log syncs between
   machines and is append-only; a migration would race the other machine.
3. **Kind labels are English UI text** (`Articles (a/the)`, `Plurals`, `Third-person -s`, `Tense`, `Word-for-word
   translation`, `Prepositions`, `Word order`, `Other`); the tips' explanations are Vietnamese and their examples
   English. Why: the Study surface's chrome is English (Overview, Words); the spec asks for Vietnamese explanations.
   The labels exist twice, in `kinds.go` (for the Today summary line Go writes) and in `studytips.ts`, each pointing at
   the other in a comment: eight strings are cheaper than a cross-language generator.
4. **The tip counter is `<vault>/study/tips.json`** (`{"shown": {"<kind>": n}}`), beside the mistake log, so both
   machines count one person. It goes up once per message per kind (not per fix), in `settle`, before the note is
   stored; the fix's `Tip` is `full` while the count after this message is 3 or less and `chip` from the fourth.
   `other` has no tip and no count. Why decided at settle time and stored on the fix: a note redrawn later, or on the
   other machine, keeps the look it had.
5. **The tips catalogue lives only in the frontend** (`frontend/app/view/study/studytips.ts`): sections `reading`,
   `words`, `mistakes`, `writing`, `routine`; tip ids such as `read-skim`, `read-guess`, `read-second-time`,
   `read-long-sentence`, `read-reread`, `words-chunks`, `words-sentence`, `words-spaced`, `words-own-sentence`,
   `mistake-<kind>`, `write-direct`, `write-compare`, `write-shadowing`, `write-debug-aloud`, `routine-20min`. Go knows
   only the two Reading tip ids it may store (`read-skim`, `read-long-sentence`). Why: the text is never needed by a
   model or a hook, and keeping it in TS keeps it next to the three places that draw it.

### Notes: SAY and TIP lines

6. **SAY:** `userSystem` gains a fourth shape: a message mostly in English with Vietnamese phrases inside answers
   `BETTER:` (all English), one `SAY: <Vietnamese phrase as written> => <the English used in BETTER>` per phrase, `FIX:`
   lines only for mistakes in the English part, and `ALSO:`. Any SAY line makes the note verdict `fix` (with Better)
   even with no FIX. Each SAY's English goes into the notebook (source `say`, Vietnamese as its meaning, BETTER as its
   sentence) when it is at most 6 words and 60 characters; a longer one is shown but not kept. SAY lines never reach
   the mistake log, the mistakes counter or the tip counter. Why verdict fix: the box Chat draws for fix already has
   Better and rows; a new verdict would need a new box for no gain.
7. **TIP (Reading):** `readingSystem` asks for one line, `TIP: skim` for a text of several paragraphs, or `TIP:
   long-sentence | <one long sentence copied from the paste> | <its subject> | <its main verb>`. The parser maps them to
   `read-skim` and `read-long-sentence`, drops an unknown tip or a long-sentence tip whose sentence is missing, and never
   fails the note over it. The reading card draws the tip's text from the catalogue and, for long-sentence, the
   sentence with subject and verb in bold.
8. **The prompts' fixed kind list** goes into `userSystem` and `checkSystem` as the ids of decision 2, with one plain
   English hint each, so haiku answers an id and free text is the exception `CategorizeKind` still catches.

### Tips in the UI

9. **A tip under Fix:** `full` draws one line under the fix row (the tip's one-sentence Vietnamese summary and a
   `More` link that opens Tips at that row); `chip` draws a small `tip` button beside the kind that unfolds the same
   line in place. A fix whose kind is `other`, or whose `Tip` is empty (old notes), draws neither.
10. **The Tips tab** is the third pill, `Tips`, after Overview and Words, stepped with `←` / `→` like the others; no
    new shortcut, since the other two have none. Its header line reads `Five habits that make English stick`. The
    Mistakes section is a table sorted by `Total` (most repeated first); a kind with a real example shows the
    person's own wrong and right, the others the sample row, marked `example`. Deep links (`openStudyTab("tips",
    tipId)`, and the address `study` target gaining an optional `tip`) scroll the tip into view and ring it once.
11. **Tip of the day** (rail Today, above the three questions): on an even day number the tip of the kind repeated
    most this week (`Week` ≥ 2, not `other`), otherwise, and when no kind qualifies, the catalogue's tips in order by
    day number. Why alternate: the spec asks both to rotate and to prefer the person's own slip; every other day does
    both without hiding the rest of the catalogue for weeks.

### Use it in a sentence (Words review)

22. **The tip on the review card** (the spec's "ở thẻ ôn của Words"): once the answer shows, the card has one line
    from the Words section of the catalogue (`words-chunks`, `words-sentence`, `words-spaced`, `words-own-sentence`,
    picked by the card's word so one card always shows the same tip) with `More`, which opens Tips at it. The use-it
    box's hint is the `words-own-sentence` summary. Content only, no model call.
12. After Good or Easy the graded card stays, showing the box *Use it in a sentence about your work*, not focused. `W`
    or a click focuses it, `Enter` sends, `Esc` leaves the box; `Space` outside the box (or the `Next card` button)
    goes on. After the answer shows (BETTER, fix rows with tips, and `You used it right` when it counts), `Space` or
    `Enter` goes on. Why not focused: Space must still skip, as the spec says.
13. **`StudyUseItCommand {word, sentence}`** runs one headless haiku call with `userSystem` at the person's level,
    whatever the toggle (the person asked for it by typing). It answers `{verdict, better, good, fixes, used}`. `used`
    is a verdict other than `vi`, the word present as a whole word or phrase, and not inside a fix's wrong span; it adds
    the tag `you wrote it` and does not move the review. Fixes go to the mistake log and get their tip modes; no day
    counter moves.

### English hours

14. **The setting is one machine-local key, `study:hours`**: empty means `mon-fri 09:00-18:00`, `off` turns the
    schedule off, otherwise `<day>-<day> HH:MM-HH:MM` (days `mon`…`sun`). A string that does not parse is logged once
    and read as the default. The rail Today edits it beside the interview notes folder: a row `English hours: Mon–Fri
    9:00–18:00 · Change`, opening an inline editor (days: Mon–Fri, Mon–Sat, Every day; from and to in half hours; an
    `Off` switch). Why one string: one key to keep machine-local, one parser, one thing to show.
15. **The schedule loop** runs in wavesrv (`study.Service.StartSchedule`, started from `cmd/server/main-server.go`,
    skipped in a snapshot store since it writes the vault). Every minute it finds the newest start or end boundary at
    or before now, and when it is newer than the one this machine last applied (`<wave data dir>/study/schedule.json`),
    applies it once: at the start it turns English only on unless today is before `offUntil`; at the end it turns it
    off. So a machine that slept through 9:00 turns it on when it wakes, and one that slept through both boundaries
    applies only the last. A machine with no `schedule.json` (its first launch, or hours that were off until now) only
    records the newest boundary, so the first one it applies is the next: a first launch inside the hours does not turn
    English only on for someone who never used Study (decided 2026-12-20). A `schedule.json` that does not parse is not
    a first launch.
16. **`offUntil`** (`state.json`, a date) is written by a manual off (`StudySet englishonly=false`) while this
    machine is inside its hours: the next working day of its schedule. A manual on clears it. The schedule's own off
    at the end of the hours never writes it. The nudge rule is unchanged.
17. **Labels:** on and inside the hours, `English only · all agents · until 18:00` (the end of the hours); off with
    `offUntil` after today and the schedule on, `English: off for today`; otherwise the labels of today.

### Words of the day

18. **The list** is `<vault>/study/daily/<YYYY-MM-DD>.json` (`{"date", "words"}`), made by the first read of the day
    (State, Words or Overview) under a lock. Words still New from the newest earlier list carry over first; then New
    notebook words not chosen yet, by `Seen` (most first; 0 reads as 1), then oldest added; then the word lists, the
    list picked by day number among the three and the others after it, in file order, skipping words the notebook or
    the list has, accents aside (`résumé` is `resume`). Only that skip folds accents: two notebook words that differ
    only in them stay two cards with their own due dates. Never more than 10. A list word enters the notebook with source `list`, tag `word list` and the list's sentence.
19. **Waiting words:** a New word (no review yet) not in today's list is `Waiting`: not due, not counted in `Due`
    (state, Overview), not in the review queue. The Words list still shows it, with `waits for a day's list` where
    the next review would be. A word is done for the day once it is first graded. With no list file for today (a
    vault read before any Service made one, or a read that failed), nothing is waiting: every New word is due as
    before, so a missing file never hides words.
20. **The rail Today** shows `Words of the day 3/10`, the ten words with their meaning and a check for done ones, and
    `Learn them` opening the Words review. The Study rail dot stays while the practice or the day's words are not
    finished, or the nudge is up. `Learn them` opens the review on the day's words first (the ones still New, in the
    order the card shows them), then the due cards in decision 19's order; any other way into the Words tab (a tab
    click, an address, a tip link) opens decision 19's order. Only the order changes: the queue holds the same cards,
    and opening the review sends nothing to wavesrv (`2026-12-20-study-words-way-in-design.md`, decisions 5 to 10).
21. **The word lists** are `pkg/study/decks/{office,academic,interview}.json`, embedded in wavesrv (`go:embed`):
    `{"name", "title", "words": [{"word", "vi", "pos", "ipa", "sentence"}]}`, about 150 words each. The sentence
    holds the word as written (case aside), so the review card can bold it; the IPA is between slashes; no word is in
    two lists. The academic list follows the first sublists of the Academic Word List; every sentence is written by
    the builder.
