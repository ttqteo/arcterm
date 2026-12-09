# Gom memory lint về một chỗ: badge Setup và Fix all bằng claude headless

Brainstorm: `.superpowers/brainstorm/memory-lint-one-place/brainstorm.json` (2026-12-09).
Thay phần trong arcterm của `docs/superpowers/specs/2026-12-02-memory-lint-card-design.md`.

## Ý định

Hôm nay mỗi agent mở trong arcterm đều có một thẻ Memory lint trong Chat. Năm agent cùng một project nghĩa là năm thẻ
giống nhau. Từ nay Chat không còn thẻ nào. Lỗi memory chỉ hiện ở một chỗ có số đếm, và một nút sửa chúng bằng claude
headless.

## Hôm nay chạy thế nào

- `claude/arc-mod/hooks/register.ts` `lintMemoryDir` (dòng 976) chạy ở `session.start` của mọi session tương tác trong
  arcterm. Nó đọc thư mục memory của project và chạy `lintMemory` (`claude/arc-mod/hooks/memlint-core.ts`). Nó bỏ những
  lỗi đã snooze (`~/.arc/memlint-snooze.json`), rồi append một system notice (`memlintNotice`). Chat vẽ notice đó thành
  thẻ (`frontend/app/view/agents/memlintcardview.tsx`, `memlintcard.ts`) và bật một toast. Fix gõ danh sách lỗi vào
  agent. Ba nút Snooze ghi qua `WriteMemlintSnoozeCommand` (`pkg/memlintsnooze`).
- Ngoài arcterm (không có `WAVETERM_BLOCKID`/`WAVETERM_JWT`), mod append một dòng type user (`lintContext`) để model
  đọc trước prompt đầu (`register.ts:1004-1015`).
- Tab Memory ở Setup (`pkg/memhygiene`, `frontend/app/view/agents/memorystore.ts`, `setupmemory.tsx`) đã quét mọi
  project có trong registry Projects (`memroots.RegistryProjects`). `evidence.go` đã cảnh báo ba loại lỗi: memory không
  có trong index (`:88`), dòng index trỏ tới file đã mất (`:94`), memory nhắc một file đã mất (`:255`). `review.go`
  biến mỗi cảnh báo thành một mục Review.
- Nav rail đã có badge trên mục Setup đếm số project có memory cần duyệt (`navrail.tsx:216`, `memoryToReviewAtom` =
  `projectsToReview`, `memorymodel.ts:170`). Tab Memory hiện `· N` (`setupsurface.tsx:200`).
- `StartSweep` (`pkg/memhygiene/sweep.go`) check các project tới hạn lúc khởi động và mỗi giờ sau đó. Mỗi project tới
  hạn một lần mỗi tuần (`NextCheckAt`, `check.go` `checkInterval`). Một lần check có gọi judge (model). Khi judge lỗi,
  `check.go:104` lưu những gì code tìm được qua `ReviewChanges(..., judged=false)`.
- memhygiene gọi model headless qua `pkg/consult`, không cho tool (`model.go` `modelSpec`, `modelNoTools`). Các thay
  đổi routine (trim, delete, merge, add to index) tự áp dụng sau mỗi check, có backup và `UndoBatch` (`auto.go`).
- Có hai luật mod bắt mà memhygiene chưa có: memory thiếu `name:` trong frontmatter (`memlint-core.ts:94`) và
  `` `task X` `` không còn trong `Taskfile.yml` (`:109`). Luật thứ ba của mod, `[[link]]` không trỏ tới memory nào
  (`:98`), bị bỏ: quy ước memory của Claude Code cho phép link đó, vì nó đánh dấu thứ đáng viết sau.

## Thiết kế

### Chat không còn thẻ memory lint

Trong arcterm, `lintMemoryDir` không append notice và không bật toast nữa. Không agent nào có thẻ. Một transcript cũ
còn notice `memlintNotice` thì Chat bỏ dòng đó đi, không vẽ gì.

### Nút có số đếm là badge Setup có sẵn

Không thêm nút mới. Badge Setup trên nav rail và `· N` trên tab Memory là chỗ đếm duy nhất. Lỗi lint vào memhygiene
dưới dạng evidence cảnh báo, nên chúng thành mục Review và được đếm như mọi thứ khác cần duyệt.

1. **Hai luật mới trong evidence của memhygiene**, mỗi luật một cảnh báo (`evidenceToneWarn`) trên memory đó:
   - thiếu `name:` trong frontmatter;
   - `` `task X` `` mà `Taskfile.yml` ở đường dẫn project (`r.Path` của registry) không còn. Project không có
     `Taskfile.yml` thì bỏ qua luật này.
   Chữ của cảnh báo theo cách viết của các cảnh báo hiện có. Test trong `evidence_test.go`.

   **Agent's call:** các luật lint (hai luật mới cùng ba cảnh báo đã có: không có trong index `:88`, dòng index trỏ file đã mất
   `:94`, file đã mất `:255`) luôn ra mục Review,
   kể cả sau một lần check có judge. `review.go:75` được sửa cho các luật này. Chỉ khi một change khác đang chờ trên
   memory đó thì mới không ra Review. Nhờ vậy số đếm không lên xuống theo nhịp check: lượt chỉ-code và lượt có judge
   cho ra cùng một tập mục Review lint.
2. **Một lượt check chỉ chạy code** (không gọi judge) cho một project. Lượt này dựng lại inventory và evidence, rồi gộp
   các mục Review dựa trên cảnh báo vào state, **không xoá** change mà lần judge trước đã đề xuất. Lượt chỉ-code giữ
   đúng tập change của judge và chỉ thêm, bớt mục Review lint theo cảnh báo hiện tại (cùng quy tắc với lượt có judge,
   theo Agent's call ở trên). Nó không đổi `NextCheckAt`, và không chạy khi
   project đang `Checking`. Xong thì publish `memhygiene:update` như mọi lần ghi state.
3. **Lượt chỉ-code chạy khi một session bắt đầu ở một project đã đăng ký.** wavesrv cần biết session nào bắt đầu ở cwd
   nào (builder chọn đường: hook SessionStart đã gọi `wsh`, hoặc mod gọi `wsh` trong `lintMemoryDir`). Nhiều agent mở
   cùng project cùng lúc chỉ ra một lượt (debounce). Theo dõi thư mục memory đổi là tuỳ chọn, chỉ làm nếu rẻ.

### Tắt một cảnh báo sai

Snooze không còn. Bấm **Still true** trên một mục Review lint là cách tắt nó, và quyết định này giữ tới khi file đổi.
memhygiene ghi quyết định kèm sha (fingerprint) của memory lúc bấm. Lượt check sau thấy cùng cảnh báo trên cùng nội
dung thì không tạo lại mục Review. Memory đổi nội dung thì xét lại từ đầu. Như vậy một false positive (một
`` `task X` `` nhắc để nói task đã bị bỏ, chẳng hạn) không làm badge sáng mãi.

### Fix all bằng claude headless

- Tab Memory có nút **Fix all** trên mỗi project đang có lỗi lint (memory có cảnh báo từ các luật lint ở trên). Arc không tự sửa khi bạn chưa bấm.
- Bấm Fix all là **một** lượt model headless qua `pkg/consult` (`modelSpec`, không tool, như judge), với danh sách lỗi
  và nội dung các memory liên quan cùng `MEMORY.md`. Model trả về, theo một định dạng builder đặt: nội dung mới của
  từng file cần sửa, file cần xoá, và nội dung mới của `MEMORY.md`.
- memhygiene **ghi ngay**, giữ backup và ghi một batch có **Undo** trong tab Memory, như batch routine trong
  `auto.go`. Không mở agent tương tác nào. Một file đã đổi trên đĩa từ lúc gọi model thì không ghi, và báo ra như
  apply hiện nay báo.
- Model lỗi hoặc trả sai định dạng thì không ghi gì, và tab Memory hiện lỗi như các lỗi check khác.
- **Agent's call:** Fix all chỉ nhận các luật lint. Cảnh báo khác (dòng quá cuối file `evidence.go:268`, commit không có
  trên nhánh `:370`, cũ quá 30 ngày) vẫn là Review như hôm nay. Vì vậy một project chỉ có những cảnh báo đó vẫn có số
  đếm nhưng không có Fix all.
- **Agent's call:** memory trong thư mục dùng chung (`SharedWith`, `discover.go:178`) được xử lý như memhygiene hiện
  làm cho thư mục đó: project dùng chung chưa có Review nào (check đề xuất split), nên chưa có mục Review lint và chưa
  có Fix all cho tới khi split xong (xem Builder's decision 3). Fix all không bao giờ ghi, xoá hay sửa `MEMORY.md` trong thư mục dùng chung,
  giống `auto.go:14`.
- **Agent's call:** memory đang có change khác chờ (trim, merge, delete, move vào doc) thì Fix all bỏ qua và không gửi
  cho model, như `ReviewChanges` bỏ memory đã có change ("taken"). Không change nào của judge bị đụng.
- Xong thì chạy một lượt check chỉ-code để số đếm cập nhật.

### Chỉ project đã đăng ký

Trong arcterm chỉ project có trong registry Projects được lint. Thư mục chưa đăng ký không được lint nữa; đăng ký nó
vào Projects thì có.

Session ở worktree hay ở thư mục con của một project đã đăng ký kích hoạt lượt check chỉ-code của **project cha**.
Worktree có thể được nhận ra qua slug (`slug--...`, như `discoverTranscriptDirs` ở `discover.go:160`) hoặc qua
`git rev-parse --git-common-dir`, tuỳ builder. Thư mục memory riêng của worktree, nếu có, không được lint.

### Ngoài arcterm giữ nguyên

Khi claude chạy ngoài arcterm, mod giữ nguyên hành vi hôm nay: `lintMemory` rồi append `lintContext` cho model đọc
(`register.ts:1004-1015`). Chỉ nhánh trong arcterm bị bỏ.

### Dọn code thẻ cũ

Housekeeping nghĩa là xoá. Grep mọi import (cả `import type` và re-export) trước khi xoá một file.

- `register.ts`: nhánh thẻ trong `lintMemoryDir` (`snoozeTextOf`, `unsnoozed`, `shouldShowCard`, `memlintNotice`). Cái
  gì trong `memlint-core.ts` chỉ còn phục vụ thẻ hoặc snooze thì xoá cùng test của nó. `lintMemory` và `lintContext`
  vẫn dùng cho ngoài arcterm.
- Frontend: `memlintcard.ts`, `memlintcard.test.ts`, `memlintcardview.tsx`, và chỗ Chat nhận notice
  (`transcriptprojection.ts`, `chatmodel.ts`, `chatconversation.tsx`, `compacttranscript.tsx`, `narrationtimeline.tsx`,
  `agentsviewmodel.ts`, keybinding liên quan trong `bindings.ts` cùng `docs/keyboard-shortcuts.md`). Chỗ nhận notice
  chuyển thành bỏ qua dòng đó.
- Go: `pkg/memlintsnooze`, `pkg/wshrpc/wshrpctypes_memlint.go`, `pkg/wshrpc/wshserver/wshserver_memlint.go` cùng test,
  bỏ khỏi interface tổng trong `wshrpctypes.go`, rồi chạy `task generate`. Không sửa tay file sinh ra.
- `pkg/remotemode/web` (`chat.js`, `projectors.js`, `chatstepsmodel.js` cùng test): phần vẽ thẻ memlint.
- File `~/.arc/memlint-snooze.json` để nguyên trên đĩa; không ai đọc nó nữa.

## Kiểm

- Go: test cho hai luật mới (`evidence_test.go`), cho lượt check chỉ-code giữ change của judge, và cho Fix all (ghi,
  backup, Undo, file đổi trên đĩa, model trả sai định dạng) với model giả.
- `npx vitest run` cho các test frontend còn lại sau khi xoá; `task check:ts`.
- CDP: một scenario mở một agent ở project có memory lỗi. Scenario kiểm Chat không có thẻ memory lint, badge Setup có
  số, và tab Memory hiện Fix all.
- `claude plugin validate claude/arc-mod`.

## CHANGELOG

Một dòng `Changed`: thẻ memory lint không còn hiện trong Chat của từng agent. Lỗi memory được đếm ở badge Setup, và tab
Memory có Fix all sửa chúng bằng claude headless, có Undo.

## Để lại cho builder

- Lượt check chỉ-code gộp với state của lần judge trước thế nào để không mất change của judge.
- wavesrv biết session bắt đầu ở project nào bằng đường nào, và debounce ra sao.
- Prompt và định dạng trả về của Fix all.
- Luật `task` đọc `Taskfile.yml` ở đường dẫn project.

## Builder's decisions (2026-12-09)

Each call the spec left open, and why.

1. **A lint warning names its rule on the wire.** `MemEvidence` gains `Rule` (`json:"rule,omitempty"`): `unindexed`
   (`evidence.go:88`), `dead-index-link` (`:94`), `file-gone` (`:255`), `no-name` and `task-gone`. Every other warning
   leaves it empty. Why: the Review rule, Fix all and the frontend all have to tell lint warnings from the others, and
   matching on warning text would break when the wording changes.
2. **A Review a lint rule raised is marked.** `MemChange` gains `Lint bool` (`json:"lint,omitempty"`), true on a Review
   whose memory has at least one warning with `Rule` set. `ReviewChanges` always raises one for such a memory, judged
   or not, unless another pending change takes the memory or the Still-true record below holds it. Its `Note` says
   Still true holds until the file changes. Why: Fix all, its count and the code-only merge all select on this one
   flag.
3. **The code-only pass touches only open Reviews, matched by memory.** `QuickCheck(project)`
   (`pkg/memhygiene/quick.go`) runs `Discover` (it reads `SharedWith` and `Skip` from there, not from the state),
   re-reads the inventory and evidence, and computes the fresh Reviews with `ReviewChanges(..., judged=true, ...)`
   against the state's other pending changes. In one `Update`, for each memory:
   - Fresh Review with the same `Id` as an open Review in the state (a stale Review and a lint Review of one memory at
     one hash share their `Id`): update that Review in place (`Lint`, `Evidence`, `Effect`, `Note`, `Verdict`) and keep
     its `AskReason`, `AskError` and `AskedAt`.
   - Fresh Review with a different `Id` (the file changed): it replaces the memory's open Review.
   - No fresh Review: an open `Lint` Review is removed, and an open non-`Lint` Review stays.

   The case where the lint warnings go but the memory is still stale therefore keeps one Review with `Lint=false`. The
   judge's changes, decided changes, agent proposals, `Seen`, `NextCheckAt` and `CheckedAt` stay as they are. The pass
   does nothing on a project that is `Checking` or `Fixing`, unregistered, skipped by discovery, or sharing its folder.
   The full check's `checkMerge` also drops an open `Lint` Review that its fresh set lacks, even when the memory's file
   is unchanged. Unindexed and dead-index-link warnings clear when `MEMORY.md` changes, which a Review's `Files` does
   not cover. Why: the spec requires that the judge's changes survive and that both passes give the same lint set.
   Matching by memory keeps one Review per memory. Spec change: the section "Fix all bằng claude headless" said memory
   in a shared folder is still linted with Reviews, "như memhygiene hiện làm". memhygiene today raises no Reviews for a
   project that shares its folder (its check proposes the split), so that is what stays: such a project gets no lint
   Reviews and no Fix all until the split.
4. **Still true on a lint Review is recorded per memory.** `State` gains
   `LintKept map[string]LintKeep` (`json:"lintkept"`), keyed by the memory's lowercased absolute path, with
   `LintKeep{Sha256 string; Warns []string}`. `Sha256` is the file's hash after Still true has written it, and `Warns`
   is its lint warnings as `rule + "\x00" + code`. A memory whose hash matches and whose current lint warnings are all
   in `Warns` gets no lint Review. A new warning on the same content, or any change to the file, raises it again.
   Undo of that Still true deletes the entry. Why: Still true rewrites the file (the `modified:` date), so the hash
   taken before the press would never match again.
5. **wavesrv learns of a session start from the hook it already gets.** The agent-hook `SessionStart` report
   (`baseds.AgentStatusData`, `Hook == AgentHook_SessionStart`, with `Cwd`) reaches `publishEvent`
   (`pkg/wshrpc/wshserver/wshserver.go`), as a `wps.WaveEvent` whose `Data` is ReUnmarshalled into
   `baseds.AgentStatusData`, as `outOfTurnStatus` does. That function calls `memhygiene.NoteSessionStart(cwd)`, which
   returns at once: the mapping, the git call included, runs in its goroutine, so `publishEvent` never waits on git.
   The mod and wsh need no new command. `NoteSessionStart` maps the cwd to a registered project: first the registry path that equals
   it or is the longest parent of it (cleaned, case-insensitive, matching at a separator). Failing that, the parent of
   `git rev-parse --git-common-dir` run in the cwd, which is the main checkout of a worktree, is matched the same
   way. One timer per project runs `QuickCheck` 3 s after the first start. Starts inside that window add nothing, so
   five agents opened together give one pass. There is no watching of the memory folder: YAGNI, since every session
   start and every Fix all already re-lints. Why: it is cheap, it needs no new wire path, and it is testable through
   the `registryFn` seam.
6. **The `task` rule reads `<r.Path>/Taskfile.yml`.** It is a Go port of `taskNames` (task names at 4-space indent,
   and their `aliases`, inline or listed) and of `referencedTasks` (`` `task X` `` or `` `! task X` `` in backticks;
   a glob like `task build:*` is skipped). No Taskfile means the rule is skipped.
7. **Fix all runs in the background, like Ask.** The new wshrpc command `FixMemoryLintCommand({project})` starts it
   and returns at once. `MemHygieneProject` gains `Fixing *MemAsk` (`json:"fixing,omitempty"`, `ChangeId` empty)
   while it runs. Starting is refused while the project is `Checking`, an ask is live, a fix already runs, it shares
   its folder, has no open `Lint` Review, or discovery skips it (its path or memory folder is missing). These are
   checked before it returns, so the tab shows the refusal. `entryBegin` and `StartAsk` refuse while `Fixing`, and
   `sweepClearStale` clears a stale `Fixing` the way it clears `Checking`. A failure lands in `LastError`, which the
   tab already shows.
8. **What Fix all sends, and what it must get back.** It sends one model call (`runModel`, no tools). The prompt
   holds: every memory of an open `Lint` Review that no other pending change takes, with its whole text and its lint
   warnings; `MEMORY.md` in full; `inv.DeadLinks`; and, when a `task-gone` warning is listed, the Taskfile's task
   names. The rules it gives the model: fix only the listed problems; keep each memory's meaning; add a missing
   `name:` from the file name; add a missing memory to `MEMORY.md` in the index's own line format; drop index lines
   that link missing files; reword or drop a gone path or task, never invent one; delete a memory only when it is a
   clear duplicate. The reply must be one JSON object:
   `{"files":[{"name":"x.md","body":"<whole new file>"}],"delete":["y.md"],"index":"<whole new MEMORY.md>"|null}`.
   A name outside the memories sent, a name with a path separator, an empty body, a file both written and deleted, or
   anything that is not that JSON fails the fix: nothing is written and the reason lands in `LastError`.
9. **One Fix all is one change, applied all or nothing.** The reply becomes one `MemChange` of kind `fix`, whose
   `Op.Writes []MemWrite{Name, Body, Remove}` is relative to `Op.Folder`. `Files` lists every file it writes or
   deletes, `MEMORY.md` included, with the hash each had when the prompt was built. `Op.Memories` lists the memory
   files it writes or deletes. It goes through `Apply`, so it gets a backup and conflict detection. A file changed
   since then writes nothing, and the fix change is **not stored**. Instead `LastError` reads `Fix all wrote
   nothing: <file> changed while the model ran; press Fix all again`, and the lint Reviews stay as they were. Spec
   change: the spec said to report it "như apply hiện nay báo", a stored conflict. A stored conflict on a stale model
   reply would stay pending and keep the badge lit, and the only way out (applying it again) would write the stale
   reply. Reporting it the way a failed check is reported, and leaving the Reviews in place, keeps Fix all one press
   from done. An applied fix is recorded as a `MemBatch` with `Kind: "fix"`, which the
   tab's batch strip shows with Undo. Undo of a fix change, from the batch or alone, removes the change from the
   state instead of reopening it, and then runs `QuickCheck`. A fix never counts as pending once applied. Why: a
   partial write could leave `MEMORY.md` disagreeing with the files, and one change keeps Undo a single step.
10. **The old notice is dropped where it is parsed.** `memlint-core.ts` keeps `parseMemlintNotice`, and its test
    builds the notice text inline. `transcriptprojection.ts` skips a record that parses, so every view downstream
    loses its `memlint` kind. `memlintNotice`, `shouldShowCard`, `memlintFixPrompt` and the snooze helpers are deleted
    with their tests. `lintMemory`, `lintContext`, `shouldReport`, `parseMemory`, `referencedPaths`,
    `referencedTasks` and `taskNames` stay for outside arcterm. `projectors.js` is regenerated with
    `node scripts/sync-remote-web.mjs`.
11. **`bindings.ts` and `docs/keyboard-shortcuts.md` need no edit.** They hold no memory-lint binding: the card bound
    no keys.
12. **CDP:** `chat-memlint-gone` (rewritten in `scripts/cdp/scenarios-chat-memlint.mjs`) shows that an old notice in a
    live agent's transcript draws nothing in Chat. `setup-memory-lint` (new, registered in `scenarios.mjs`, with
    fixtures in `memory-fixtures.mjs`) shows the Setup badge counting a project with an open lint Review, Fix all on
    that project, the Fixing state, a press of Fix all that the backend refuses at once (no model call), and a fix
    batch's own strip with Undo, shot through its fold. Final does not click Fix all against a real model. The tab's
    routine strip (`autoBatch`) skips a `fix` batch, which gets a strip of its own.
